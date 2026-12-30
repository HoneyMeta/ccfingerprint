import { spawn } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { generateChallenges } from 'lmfpd-sdk';
import { readHistory } from './history.js';
import { renderHtml } from './html.js';
import { numbersOf, runIdentify } from './identify.js';
import { IDENTIFY_MESSAGES, gradeReplies, identifyAll, identifyParams } from './identify-cli.js';
import { HISTORY_FILE, badgeFor, describe, readCheck, renderIdentify, saveCheck } from './identify-report.js';
import { getLibrary } from './library.js';
import { TOOLS, findTools, keyFromTool } from './local.js';
import { notifyRound, resolveSink } from './notify.js';
import { PROTOCOLS, apiKeyFor } from './probe.js';
import { endpointName, loadConfig, normalizeKeys, parseInterval } from './run.js';

// `ccfp ui`: the fingerprint check as a web page on this computer. The server listens on 127.0.0.1 only, and every API
// call needs the random token from the address that was opened, so neither the network nor another web page can use it.
// API keys pasted into the page stay in this process: they are never written to a file and never sent back to the page.

const PAGE_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'ui');
const FILES = { '/': ['index.html', 'text/html'], '/app.js': ['app.js', 'text/javascript'], '/app.css': ['app.css', 'text/css'] };
const STATE_FILE = 'ui-state.json';
const MAX_BODY = 4 * 1024 * 1024;
const KEEP_JOBS = 20;
export const INTERVALS = ['30m', '1h', '3h', '6h', '12h', '1d'];

const text = (v) => (typeof v === 'string' ? v.trim() : '');
class Refused extends Error {
  constructor(status, zh, en) {
    super(en);
    this.status = status;
    this.zh = zh;
  }
}

// What the page needs of a report: the words in both languages, and numbers instead of whole replies.
export function viewOf(r, extra = {}) {
  const [a, b] = r.ranking || [];
  return {
    ...extra,
    at: r.generated_at,
    source: r.source,
    verdict: r.verdict,
    evidence: r.evidence,
    words: { zh: describe(r, 'zh'), en: describe(r, 'en') },
    claim: r.claim && { id: r.claim.id, known: r.claim.known, entries: r.claim.entries },
    api: r.api,
    suspect: r.suspect,
    votes: r.votes,
    ranking: r.ranking,
    lead: a?.p != null ? a.p - (b?.p || 0) : null,
    signals: r.signals,
    usage: r.usage,
    library: r.library,
    rounds: r.rounds.map((x) => ({
      kind: x.kind,
      top: x.top ? { name: x.top.name, p: x.top.p } : null,
      samples: x.samples.map((s) => ({ expected: s.expected_count, numbers: numbersOf(s), error: s.meta?.error || null, ms: s.meta?.latency_ms ?? null }))
    }))
  };
}

export function createApp({ configFile = 'ccfp.config.json', source, lang = 'zh', version = '', env = process.env, fetchImpl, load = getLibrary, wait, tick = 5000 } = {}) {
  const file = path.resolve(configFile);
  const dir = path.dirname(file);
  const token = crypto.randomBytes(24).toString('base64url');
  const keys = {}; // endpoint name → pasted key, in memory only
  const jobs = [];
  let working = false;
  let lib = { status: 'loading' };

  // ---------- config file ----------

  function readRaw() {
    if (!fs.existsSync(file)) return { raw: { endpoints: [] }, exists: false };
    try {
      const raw = JSON.parse(fs.readFileSync(file, 'utf-8').replace(/^\uFEFF/, ''));
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('not a JSON object');
      return { raw, exists: true };
    } catch (e) {
      return { raw: { endpoints: [] }, exists: true, error: `${path.basename(file)}: ${e.message}` };
    }
  }

  function config() {
    const { raw, exists, error } = readRaw();
    const empty = { raw, exists, error: error || null, endpoints: [], settings: { outDir: raw.out_dir || raw.outDir || 'ccfp-runs', notify: [], lang: raw.lang || lang } };
    if (error || !Array.isArray(raw.endpoints) || !raw.endpoints.length) return empty;
    const loaded = loadConfig(raw);
    if (loaded.error) return { ...empty, error: loaded.error };
    const { order } = loaded;
    return { ...empty, settings: loaded.settings, endpoints: loaded.endpoints.sort((a, b) => order.indexOf(a.name) - order.indexOf(b.name)), order };
  }

  function writeRaw(raw) {
    const checked = raw.endpoints.length ? loadConfig(raw) : {};
    if (checked.error) throw new Refused(400, checked.error, checked.error);
    fs.mkdirSync(dir, { recursive: true });
    const temp = `${file}.tmp`;
    fs.writeFileSync(temp, `${JSON.stringify(raw, null, 2)}\n`, 'utf-8');
    fs.renameSync(temp, file);
  }

  const outDirOf = (c) => path.resolve(dir, c.settings.outDir);
  const keyState = (ep) => (keys[ep.name] ? 'memory' : ep.keyFrom ? (keyFromTool(ep.keyFrom, ep.baseUrl, { env }).key ? 'tool' : 'missing') : apiKeyFor(String(ep.api || 'openai').toLowerCase(), ep.apiKeyEnv, env) ? 'env' : 'missing');

  function saveEndpoint(b) {
    const { raw, error } = readRaw();
    if (error) throw new Refused(400, `配置文件读不出来，先修好它：${error}`, `the config file cannot be read, fix it first: ${error}`);
    if (!Array.isArray(raw.endpoints)) raw.endpoints = [];
    const names = config().order || [];
    const at = b.original ? names.indexOf(b.original) : -1;
    if (b.original && at < 0) throw new Refused(404, '找不到这个端点', 'no such endpoint');
    const value = { name: text(b.name), base_url: text(b.base_url), api: text(b.api) || 'openai', model: text(b.model), expect: text(b.expect), reasoning_effort: text(b.reasoning_effort), api_key_env: text(b.api_key_env) };
    if (!/^https?:\/\/[^/]+/i.test(value.base_url)) throw new Refused(400, '接口地址要以 http:// 或 https:// 开头', 'the base URL must start with http:// or https://');
    if (/[?&][^=]*(?:key|token)=/i.test(value.base_url) || /\/\/[^/]*@/.test(value.base_url)) throw new Refused(400, '接口地址里带了 key。key 请填在下面，不会写进文件。', 'the base URL contains a key. Enter the key below instead; it is not written to the file.');
    if (!value.model) throw new Refused(400, '要填型号', 'enter a model');
    if (!PROTOCOLS.includes(value.api)) throw new Refused(400, '不支持这个协议', 'unknown protocol');
    if (b.key_from && !Object.hasOwn(TOOLS, String(b.key_from))) throw new Refused(400, '不认识这个工具', 'unknown tool');
    if (value.api_key_env && !/^[A-Za-z_][A-Za-z0-9_]*$/.test(value.api_key_env)) throw new Refused(400, '“环境变量”要填变量名，不是 key 本身', 'enter the NAME of an environment variable, not the key itself');
    if (!value.name) value.name = endpointName({ baseUrl: value.base_url, model: value.model }, raw.endpoints.length);
    if (names.some((n, i) => n === value.name && i !== at)) throw new Refused(400, `已经有叫“${value.name}”的端点`, `there is already an endpoint called "${value.name}"`);
    // keep everything the page does not know about (baseline, iq, anchor …), in whichever spelling the file uses
    const old = at >= 0 ? raw.endpoints[at] : {};
    const next = { ...old };
    for (const [k, v] of Object.entries(value)) {
      const camel = k.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
      const spelled = camel in old ? camel : k;
      const inherited = normalizeKeys(raw)[camel];
      if (v && !(k === 'api' && v === 'openai' && !(spelled in old) && !inherited)) next[spelled] = v;
      else if (!v) delete next[spelled];
    }
    // the key of a coding tool, until another source of the key is entered
    if (b.key_from) next.key_from = b.key_from;
    else if (value.api_key_env || text(b.key)) { delete next.key_from; delete next.keyFrom; }
    if (b.identify === false) next.identify = false;
    else delete next.identify;
    if (at >= 0) raw.endpoints[at] = next;
    else raw.endpoints.push(next);
    writeRaw(raw);
    if (b.original && b.original !== value.name) {
      if (keys[b.original]) keys[value.name] = keys[b.original];
      delete keys[b.original];
    }
    // a pasted key belongs to one address: do not send it to another one after an edit
    const moved = at >= 0 && normalizeKeys(old).baseUrl && normalizeKeys(old).baseUrl !== value.base_url;
    if (text(b.key)) keys[value.name] = text(b.key);
    else if (moved) delete keys[value.name];
    return value.name;
  }

  function deleteEndpoint(name) {
    const { raw } = readRaw();
    const at = (config().order || []).indexOf(name);
    if (at < 0) throw new Refused(404, '找不到这个端点', 'no such endpoint');
    if (raw.endpoints.some((e) => e.baseline === name)) throw new Refused(400, '别的端点拿它当基线，不能删', 'another endpoint uses it as its baseline');
    raw.endpoints.splice(at, 1);
    writeRaw(raw);
    delete keys[name];
  }

  // ---------- library ----------

  async function library() {
    try {
      const l = await load({ source });
      lib = { status: 'ready', built_at: l.built_at, models: l.models };
      return l;
    } catch (e) {
      lib = { status: 'error', error: e.message };
      throw e;
    }
  }

  // ---------- jobs, one after another ----------

  const queue = [];
  function addJob(job) {
    Object.assign(job, { id: crypto.randomBytes(6).toString('hex'), state: 'queued', created_at: new Date().toISOString(), abort: new AbortController() });
    jobs.push(job);
    while (jobs.length > KEEP_JOBS && ['done', 'cancelled'].includes(jobs[0].state)) jobs.shift();
    queue.push(job);
    work();
    return job;
  }

  async function work() {
    if (working) return;
    working = true;
    while (queue.length) {
      const job = queue.shift();
      try {
        if (!job.abort.signal.aborted) {
          job.state = 'running';
          await job.run(job, await library());
        }
      } catch (e) {
        for (const i of job.items) if (!['done', 'failed'].includes(i.state)) Object.assign(i, { state: 'failed', error: e.message });
      }
      delete job.run; // may hold a pasted key
      job.state = job.abort.signal.aborted ? 'cancelled' : 'done';
      job.finished_at = new Date().toISOString();
    }
    working = false;
  }

  const finishItem = (item, result, record) => Object.assign(item, { state: result.verdict === 'failed' ? 'failed' : 'done', error: result.error || null, result: viewOf(result, { id: record?.id, name: record?.name ?? null }) });

  function checkEndpoints(names, { origin = 'ui', rounds, notify = false } = {}) {
    const items = names.map((name) => ({ name, state: 'waiting' }));
    const item = (name) => items.find((i) => i.name === name);
    return addJob({
      origin,
      items,
      run: async (job, l) => {
        const c = config();
        // the endpoint may have been renamed or deleted while the job waited
        for (const i of items) if (!c.endpoints.some((e) => e.name === i.name)) Object.assign(i, { state: 'failed', error: 'no such endpoint' });
        const round = await identifyAll(c.raw, {
          configDir: dir, env, keys, library: l, fetchImpl, wait, origin, only: names, signal: job.abort.signal,
          overrides: { rounds, lang },
          onProgress: (name, p) => Object.assign(item(name), { state: 'running', progress: p }),
          onResult: (x) => (x.result ? finishItem(item(x.name), x.result, x.record) : Object.assign(item(x.name), { state: 'failed', error: x.error }))
        });
        if (round.error) throw new Error(round.error);
        if (notify && round.settings.notify.length && !job.abort.signal.aborted) {
          job.notify = await notifyRound(round, round.settings.notify, { env, fetchImpl, wait, lang: round.settings.lang, about: IDENTIFY_MESSAGES });
        }
      }
    });
  }

  function checkOnce(b) {
    const key = text(b.key);
    const tool = b.local ? findTools({ env }).find((x) => x.tool === b.local) : null;
    if (b.local && !tool?.ready) throw new Refused(400, tool ? `${tool.label}：${tool.problem.zh}` : '找不到这个工具的设置', tool ? `${tool.label}: ${tool.problem.en}` : 'no settings of this tool');
    if (!tool && !key) throw new Refused(400, '要填 API key（只用这一次，不保存）', 'enter an API key (used once, not saved)');
    const source = tool ? { baseUrl: tool.base_url, api: tool.api, keyFrom: tool.tool } : { baseUrl: text(b.base_url), api: text(b.api) || 'openai', apiKeyEnv: 'KEY' };
    const { error, params } = identifyParams({ ...source, model: text(b.model) || tool?.model, expect: text(b.expect) || undefined, reasoningEffort: text(b.reasoning_effort) || undefined, rounds: b.rounds, anyway: b.anyway === true, lang }, tool ? env : { KEY: key });
    if (error) throw new Refused(400, error, error);
    if (!/^https?:\/\//i.test(params.baseUrl)) throw new Refused(400, '接口地址要以 http:// 或 https:// 开头', 'the base URL must start with http:// or https://');
    const item = { name: null, state: 'waiting' };
    return addJob({
      origin: 'ui',
      items: [item],
      run: async (job, l) => {
        const result = await runIdentify({ ...params, wait }, { library: l, fetchImpl, signal: job.abort.signal, onProgress: (p) => Object.assign(item, { state: 'running', progress: p }) });
        if (result.verdict !== 'cancelled') finishItem(item, result, saveCheck(result, { outDir: outDirOf(config()), name: null, origin: 'ui' }));
      }
    });
  }

  function cancel(id) {
    const job = jobs.find((j) => j.id === id);
    if (!job) throw new Refused(404, '找不到这次检测', 'no such check');
    job.abort.abort();
    if (job.state === 'queued') job.state = 'cancelled';
  }

  const jobView = (j) => ({ id: j.id, origin: j.origin, state: j.state, created_at: j.created_at, finished_at: j.finished_at || null, notify: j.notify || null, items: j.items });

  // ---------- patrol ----------

  const stateFile = () => path.join(outDirOf(config()), STATE_FILE);
  let patrol = { on: false, every: '6h', next_at: null, last_at: null };
  try {
    const saved = JSON.parse(fs.readFileSync(stateFile(), 'utf-8')).patrol;
    if (INTERVALS.includes(saved?.every)) patrol = { ...patrol, ...saved, on: saved.on === true };
  } catch { /* first start */ }
  const savePatrol = () => {
    fs.mkdirSync(path.dirname(stateFile()), { recursive: true });
    fs.writeFileSync(stateFile(), JSON.stringify({ patrol }, null, 2), 'utf-8');
  };
  const patrolled = (c = config()) => c.endpoints.filter((e) => e.identify !== false && keyState(e) !== 'missing');

  function setPatrol(b) {
    if (b.every !== undefined && !INTERVALS.includes(b.every)) throw new Refused(400, '不支持这个间隔', 'unknown interval');
    const was = patrol;
    patrol = { ...patrol, every: b.every ?? patrol.every, on: b.on === undefined ? patrol.on : b.on === true };
    if (!patrol.on) patrol.next_at = null;
    // switched on: the first round starts now; only the interval changed: count from the last round
    else if (!was.on) patrol.next_at = new Date().toISOString();
    else patrol.next_at = new Date(Math.max(Date.now(), (Date.parse(was.last_at) || Date.now()) + parseInterval(patrol.every))).toISOString();
    savePatrol();
    turn();
  }

  function turn() {
    if (!patrol.on || Date.now() < Date.parse(patrol.next_at)) return;
    const names = patrolled().map((e) => e.name);
    const now = Date.now();
    patrol.next_at = new Date(now + parseInterval(patrol.every)).toISOString();
    if (names.length && !jobs.some((j) => j.origin === 'patrol' && ['queued', 'running'].includes(j.state))) {
      patrol.last_at = new Date(now).toISOString();
      checkEndpoints(names, { origin: 'patrol', notify: true });
    }
    savePatrol();
  }
  const timer = setInterval(turn, tick);
  timer.unref();

  // ---------- what the page asks for ----------

  const strips = new Map();
  function stripOf(outDir, id) {
    if (!id) return null;
    if (!strips.has(id)) {
      const r = readCheck(outDir, id);
      if (strips.size > 200) strips.clear();
      strips.set(id, r ? r.rounds.flatMap((x) => x.samples.flatMap(numbersOf)) : null);
    }
    return strips.get(id);
  }

  // the page asks every second while a check runs: read the history again only when it has grown
  let past = {};
  function records(outDir) {
    const f = path.join(outDir, HISTORY_FILE);
    const s = fs.statSync(f, { throwIfNoEntry: false });
    const seen = s ? `${f} ${s.size} ${s.mtimeMs}` : f;
    if (past.seen !== seen) past = { seen, list: s ? readHistory(f).filter((x) => x.kind === 'identify') : [] };
    return past.list;
  }

  function state() {
    const c = config();
    const outDir = outDirOf(c);
    const all = records(outDir);
    const active = jobs.filter((j) => ['queued', 'running'].includes(j.state));
    return {
      version,
      lang,
      config: { file, exists: c.exists, error: c.error },
      out_dir: outDir,
      library: lib.status === 'ready' ? { status: 'ready', built_at: lib.built_at, count: lib.models.length } : lib,
      endpoints: c.endpoints.map((e) => {
        const mine = all.filter((x) => x.name === e.name);
        const last = mine.at(-1) || null;
        return {
          name: e.name,
          base_url: e.baseUrl,
          api: String(e.api || 'openai').toLowerCase(),
          model: e.model,
          expect: e.expect || null,
          reasoning_effort: e.reasoningEffort || null,
          api_key_env: e.apiKeyEnv || null,
          key_from: e.keyFrom ? TOOLS[e.keyFrom] : null,
          identify: e.identify !== false,
          key: keyState(e),
          last,
          strip: stripOf(outDir, last?.id),
          recent: mine.slice(-12).map((x) => ({ id: x.id, at: x.at, verdict: x.verdict, top: x.top }))
        };
      }),
      jobs: [...active, ...jobs.filter((j) => !active.includes(j)).slice(-3)].map(jobView),
      patrol: { ...patrol, endpoints: patrolled(c).length, intervals: INTERVALS },
      notify: c.settings.notify.map((s) => {
        try {
          return { env: s.urlEnv, type: resolveSink(s, env).type, error: null };
        } catch (e) {
          return { env: s.urlEnv, type: s.type || null, error: { zh: env[s.urlEnv] ? e.message : `环境变量 ${s.urlEnv} 没有值`, en: e.message } };
        }
      }),
      checks: all.length
    };
  }

  function historyPage(q) {
    const name = q.get('name');
    const verdict = q.get('verdict');
    const offset = Math.max(0, parseInt(q.get('offset'), 10) || 0);
    const limit = Math.min(200, Math.max(1, parseInt(q.get('limit'), 10) || 50));
    const all = records(outDirOf(config()));
    const hits = all.filter((x) => (!name || (name === '-' ? !x.name : x.name === name)) && (!verdict || x.verdict === verdict)).reverse();
    return { total: hits.length, names: [...new Set(all.map((x) => x.name).filter(Boolean))], records: hits.slice(offset, offset + limit) };
  }

  function detail(id) {
    const r = readCheck(outDirOf(config()), String(id || ''));
    if (!r) throw new Refused(404, '这次检测的详情已经不在了（只保留最近 500 次）', 'the details of this check are gone (the newest 500 are kept)');
    return r;
  }
  const nameOf = (id) => records(outDirOf(config())).find((x) => x.id === id)?.name || null;

  const routes = {
    'GET /api/state': () => state(),
    // what the coding tools on this computer use; `key` is not part of the JSON
    'GET /api/local': () => ({ tools: findTools({ env }) }),
    'GET /api/models': async () => ({ models: (await library()).models }),
    'GET /api/challenges': () => ({ challenges: generateChallenges(3).map(({ prompt, expected_count }) => ({ prompt, expected_count })) }),
    'POST /api/grade': async (b) => {
      const samples = (Array.isArray(b.replies) ? b.replies : []).slice(0, 3)
        .map((s) => ({ prompt: String(s.prompt || ''), expected_count: Math.min(400, Math.max(1, parseInt(s.expected_count, 10) || 300)), answer: String(s.answer || ''), meta: {} }))
        .filter((s) => s.answer.trim());
      if (!samples.length) throw new Refused(400, '先把回复贴进来', 'paste the replies first');
      const result = gradeReplies(samples, { model: text(b.model) || undefined, library: await library(), lang });
      const record = saveCheck(result, { outDir: outDirOf(config()), name: null, origin: 'paste' });
      return { result: viewOf(result, { id: record.id, name: null }) };
    },
    'POST /api/check': (b) => {
      if (!Array.isArray(b.names)) return { id: checkOnce(b).id };
      const known = config().endpoints.map((e) => e.name);
      const names = b.names.filter((n) => known.includes(n));
      if (!names.length) throw new Refused(400, '没有可以检测的端点', 'no endpoint to check');
      return { id: checkEndpoints(names, { rounds: b.rounds }).id };
    },
    'POST /api/cancel': (b) => (cancel(b.id), {}),
    'POST /api/endpoint': (b) => ({ name: saveEndpoint(b) }),
    'POST /api/endpoint/delete': (b) => (deleteEndpoint(b.name), {}),
    'POST /api/patrol': (b) => (setPatrol(b), {}),
    'GET /api/history': (_, q) => historyPage(q),
    'GET /api/detail': (_, q) => ({ result: viewOf(detail(q.get('id')), { id: q.get('id'), name: nameOf(q.get('id')) }) }),
    'GET /api/report': (_, q) => {
      const r = detail(q.get('id'));
      const words = q.get('lang') === 'en' ? 'en' : 'zh';
      const name = nameOf(q.get('id'));
      return { html: renderHtml(renderIdentify(r, { lang: words, name }), { title: `ccfp identify · ${name || r.claim?.id || ''}`, badge: badgeFor(r, words), generatedAt: r.generated_at }) };
    }
  };

  // ---------- http ----------

  const same = (given) => {
    const a = Buffer.from(String(given || ''));
    const b = Buffer.from(token);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  };

  async function body(req) {
    if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) throw new Refused(415, '只接受 JSON', 'JSON only');
    const parts = [];
    let size = 0;
    for await (const c of req) {
      size += c.length;
      if (size > MAX_BODY) throw new Refused(413, '内容太长', 'too long');
      parts.push(c);
    }
    try {
      const j = JSON.parse(Buffer.concat(parts).toString('utf-8') || '{}');
      if (j && typeof j === 'object' && !Array.isArray(j)) return j;
    } catch { /* below */ }
    throw new Refused(400, 'JSON 格式不对', 'invalid JSON');
  }

  async function handle(req, res) {
    const reply = (status, type, content) => {
      res.writeHead(status, {
        'content-type': `${type}; charset=utf-8`,
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
        'referrer-policy': 'no-referrer',
        'cross-origin-resource-policy': 'same-origin',
        'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
      });
      res.end(content);
    };
    const json = (status, value) => reply(status, 'application/json', JSON.stringify(value));
    try {
      const { port } = server.address();
      // another name in Host means that a foreign web page resolved its own domain to this computer
      if (![`127.0.0.1:${port}`, `localhost:${port}`].includes(req.headers.host)) throw new Refused(403, '只能从本机打开', 'only available on this computer');
      const url = new URL(req.url, 'http://127.0.0.1');
      if (!url.pathname.startsWith('/api/')) {
        const f = FILES[url.pathname];
        if (!f || req.method !== 'GET') return reply(404, 'text/plain', 'not found');
        return reply(200, f[1], fs.readFileSync(path.join(PAGE_DIR, f[0])));
      }
      if (!same(req.headers['x-ccfp-token'])) throw new Refused(401, '链接已失效。请用终端里最新显示的地址打开。', 'This link has expired. Open the address that the terminal shows.');
      const route = routes[`${req.method} ${url.pathname}`];
      if (!route) throw new Refused(404, '没有这个接口', 'not found');
      return json(200, await route(req.method === 'POST' ? await body(req) : {}, url.searchParams));
    } catch (e) {
      const [zh, en] = e.zh ? [e.zh, e.message] : String(e.message).includes(' / ') ? String(e.message).split(' / ') : [e.message, e.message];
      return json(e.status || 500, { error: { zh, en } });
    }
  }

  const server = http.createServer(handle);
  library().catch(() => {});

  return {
    server,
    token,
    file,
    async listen(port = 7321, more = 10) {
      for (let p = port; ; p++) {
        try {
          await new Promise((ok, no) => {
            server.once('error', no);
            server.listen(p, '127.0.0.1', () => { server.off('error', no); ok(); });
          });
          return `http://127.0.0.1:${server.address().port}/#t=${token}`;
        } catch (e) {
          if (!['EADDRINUSE', 'EACCES'].includes(e.code) || p >= port + more) throw e;
        }
      }
    },
    async close() {
      clearInterval(timer);
      for (const j of jobs) j.abort.abort();
      server.closeAllConnections();
      await new Promise((r) => server.close(r));
    }
  };
}

function openBrowser(url) {
  const [cmd, args] = process.platform === 'win32' ? ['rundll32', ['url.dll,FileProtocolHandler', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  const child = spawn(cmd, args, { stdio: 'ignore', detached: true });
  child.on('error', () => {});
  child.unref();
}

export async function ui(options) {
  const en = options.lang === 'en';
  const port = parseInt(options.port, 10);
  if (!(port >= 0 && port < 65536)) {
    console.error(en ? 'Error: --port must be a number between 0 and 65535' : '错误: --port 要是 0 到 65535 的数字');
    process.exitCode = 1;
    return null;
  }
  const { version } = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf-8'));
  const app = createApp({ configFile: options.config, source: options.library, lang: en ? 'en' : 'zh', version });
  let url;
  try {
    url = await app.listen(port);
  } catch (e) {
    console.error(en ? `Error: cannot open port ${port}: ${e.message}` : `错误: 端口 ${port} 打不开：${e.message}`);
    process.exitCode = 1;
    return null;
  }
  console.log(en
    ? `ccfp ui is running at\n  ${url}\nOnly this computer can open it. Keep this window open; Ctrl+C stops it, and the scheduled checks with it.`
    : `ccfp ui 已启动：\n  ${url}\n只有这台电脑能打开。这个窗口不要关；按 Ctrl+C 停止，自动巡检也会一起停。`);
  if (options.open !== false) openBrowser(url);
  return app;
}
