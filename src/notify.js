import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

// Push messages for `ccfp run` / `ccfp watch`: a message goes out when an endpoint changed, started or stopped
// failing, or crossed fail_under. Webhook URLs carry their own token, so like API keys they live in environment
// variables and never in the config file, the output or an error message.

const HOSTS = [
  ['feishu', /(^|\.)(open\.feishu\.cn|open\.larksuite\.com)$/],
  ['dingtalk', /(^|\.)oapi\.dingtalk\.com$/],
  ['wecom', /(^|\.)qyapi\.weixin\.qq\.com$/],
  ['slack', /(^|\.)hooks\.slack\.com$/],
  ['discord', /(^|\.)(discord\.com|discordapp\.com)$/]
];
export const NOTIFY_TYPES = [...HOSTS.map(([t]) => t), 'json'];
const WHEN = ['change', 'always'];

const camel = (k) => k.replace(/[-_]([a-z])/g, (_, c) => c.toUpperCase());

// config value -> { error } or { sinks: [{ type, urlEnv, secretEnv, on }] }
export function parseNotify(value) {
  if (value == null || value === false) return { sinks: [] };
  const sinks = [];
  for (const [i, item] of (Array.isArray(value) ? value : [value]).entries()) {
    const where = Array.isArray(value) ? `notify[${i}]` : 'notify';
    const raw = typeof item === 'string' ? { urlEnv: item } : item;
    if (!raw || typeof raw !== 'object') return { error: `config ${where}: expected { "url_env": "NAME_OF_THE_VARIABLE" }` };
    const s = Object.fromEntries(Object.entries(raw).map(([k, v]) => [camel(k), v]));
    const inline = ['url', 'webhook', 'webhookUrl', 'secret', 'token', 'key', 'sign'].find((k) => s[k] != null);
    if (inline || /:\/\//.test(String(s.urlEnv ?? ''))) {
      return { error: `config ${where}: never put the webhook URL or its secret in the config file (anyone who has them can post to your group); name environment variables with "url_env" and "secret_env" instead` };
    }
    if (typeof s.urlEnv !== 'string' || !s.urlEnv.trim()) return { error: `config ${where}: "url_env" (name of the environment variable holding the webhook URL) is required` };
    if (s.type != null && !NOTIFY_TYPES.includes(s.type)) return { error: `config ${where}: type must be one of ${NOTIFY_TYPES.join(', ')}` };
    if (s.on != null && !WHEN.includes(s.on)) return { error: `config ${where}: on must be one of ${WHEN.join(', ')}` };
    const unknown = Object.keys(s).find((k) => !['type', 'urlEnv', 'secretEnv', 'on'].includes(k));
    if (unknown) return { error: `config ${where}: unknown key "${unknown}" (known: type, url_env, secret_env, on)` };
    sinks.push({ type: s.type || null, urlEnv: s.urlEnv.trim(), secretEnv: s.secretEnv || null, on: s.on || 'change' });
  }
  const twice = sinks.find((s, i) => sinks.findIndex((o) => o.urlEnv === s.urlEnv) !== i);
  if (twice) return { error: `config notify: "${twice.urlEnv}" is listed twice` };
  return { sinks };
}

const isLocal = (host) => /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|\[::1\])/.test(host);

// A configured sink plus its URL and secret from the environment; throws a message without the URL in it.
export function resolveSink(sink, env = process.env) {
  const value = env[sink.urlEnv];
  if (!value) throw new Error(`environment variable ${sink.urlEnv} is not set`);
  let url;
  try {
    url = new URL(String(value).trim());
  } catch {
    throw new Error(`${sink.urlEnv} does not hold a valid URL`);
  }
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLocal(url.hostname))) throw new Error(`${sink.urlEnv} must be an https URL`);
  const secret = sink.secretEnv ? env[sink.secretEnv] : null;
  if (sink.secretEnv && !secret) throw new Error(`environment variable ${sink.secretEnv} is not set`);
  return { ...sink, type: sink.type || HOSTS.find(([, re]) => re.test(url.hostname))?.[0] || 'json', url: url.href, secret: secret ? secret.trim() : null };
}

// ---------- what to say ----------

const clean = (s, max = 400) => {
  // eslint-disable-next-line no-control-regex
  const one = String(s ?? '').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e]+/g, ' ').replace(/\s+/g, ' ').trim();
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
};

// Reports carry "中文 / English" messages; a phone message needs only one of them. A message that does not split is kept.
export function oneLanguage(message, lang) {
  const s = String(message ?? '');
  for (const m of s.matchAll(/\s*\/ /g)) {
    const zh = s.slice(0, m.index);
    const en = s.slice(m.index + m[0].length);
    if (/[\u4e00-\u9fff]/.test(zh) && en && !/[\u4e00-\u9fff]/.test(en)) return lang === 'en' ? en : zh;
  }
  return s;
}

const VERDICT = {
  zh: { trustworthy: '可信', questionable: '存疑', untrustworthy: '不可信', normal: '正常', suspect: '可疑', confirmed: '确认下降' },
  en: { trustworthy: 'trustworthy', questionable: 'questionable', untrustworthy: 'untrustworthy', normal: 'normal', suspect: 'suspect', confirmed: 'confirmed drop' }
};

// Compare this round with what the group was last told (`known`: name -> { error, below, anchor }).
// Changes against the previous run come from the history and are reported once by nature; a failing endpoint, a score
// under the limit and an anchor verdict last for many rounds, so only their start and end are worth a message.
export function roundEvents(results, known = {}, { lang = 'zh', failUnder } = {}) {
  const en = lang === 'en';
  const word = (v) => VERDICT[en ? 'en' : 'zh'][v] || v;
  const limit = failUnder == null || failUnder === '' ? NaN : Number(failUnder);
  const events = [];
  const next = {};
  for (const r of results) {
    const was = known[r.name] || {};
    const lines = [];
    if (r.error) {
      if (!was.error) lines.push(en ? `could not be probed: ${r.error}` : `检测失败：${r.error}`);
      next[r.name] = { ...was, error: true };
      if (lines.length) events.push({ name: r.name, kind: 'failed', head: en ? 'failed' : '失败', lines: lines.map((l) => clean(l)) });
      continue;
    }
    const score = r.verdict.confidence;
    const said = was.anchor || 'normal';
    const verdict = r.anchor && r.anchor.verdict !== 'inconclusive' ? r.anchor.verdict : said;
    const now = { error: false, below: Number.isFinite(limit) && score < limit, anchor: verdict };
    const drift = r.drift.filter((d) => d.kind !== 'anchor');
    for (const d of drift) {
      const text = oneLanguage(d.message, lang);
      lines.push(`${d.strong ? (en ? '[strong] ' : '[强] ') : ''}${d.kind === 'level' ? text.replace(/[a-z]{6,}/g, word) : text}`);
    }
    if (verdict !== said) lines.push(en ? `anchor ${r.anchorName}: ${word(said)} → ${word(verdict)}` : `锚点 ${r.anchorName}：${word(said)} → ${word(verdict)}`);
    if (r.vendorChange && lines.length) lines.push(...r.vendorChange.message.split('\n').map((l) => `${en ? '[vendor version change]' : '[厂商换版本]'} ${l}`));
    const changed = lines.length > 0;
    if (now.below && !was.below) lines.push(en ? `score ${score} is below fail_under ${limit}` : `可信度 ${score}，低于设定的 ${limit}`);
    if (was.below && !now.below && Number.isFinite(limit)) lines.push(en ? `score ${score} is back above fail_under ${limit}` : `可信度回到 ${score}，不再低于 ${limit}`);
    if (was.error) lines.push(en ? 'can be probed again' : '恢复，能正常检测了');
    next[r.name] = now;
    if (lines.length) {
      const kind = changed ? 'changed' : now.below ? 'below' : 'recovered';
      events.push({ name: r.name, kind, head: `${score}/100 ${word(r.verdict.level)}`, lines: lines.map((l) => clean(l)) });
    }
  }
  return { events, next };
}

const pad = (n) => String(n).padStart(2, '0');
const stamp = (at) => {
  const d = new Date(at);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

// Plain text on purpose: it reads the same in every chat app. "ccfp" is always in it (DingTalk / Feishu keyword setting).
// `lineOf` words one endpoint in the "Others" list, `details` names the file to look at (other checks have their own).
export function roundText({ events, results, at, outDir, lang = 'zh', late = [], lineOf, details = 'summary.md' }) {
  const en = lang === 'en';
  const score = lineOf || ((r) => `${r.verdict.confidence}/100 ${VERDICT[en ? 'en' : 'zh'][r.verdict.level] || r.verdict.level}`);
  const probed = results.filter((r) => !r.error).length;
  const title = events.length
    ? (en ? `[ccfp] ${events.length} of ${results.length} endpoints need a look` : `[ccfp] ${results.length} 个端点里有 ${events.length} 个需要看一下`)
    : (en ? `[ccfp] no change, ${probed} of ${results.length} endpoints probed` : `[ccfp] 没有变化，${results.length} 个端点测完 ${probed} 个`);
  const out = [`${title} · ${stamp(at)}`];
  for (const e of events) out.push('', en ? `${clean(e.name, 80)} (${e.head})` : `${clean(e.name, 80)}（${e.head}）`, ...e.lines.map((l) => `- ${l}`));
  const rest = results.filter((r) => !events.some((e) => e.name === r.name));
  if (rest.length) {
    out.push('', en ? 'Others:' : '其它端点：');
    for (const r of rest) out.push(`- ${clean(r.name, 80)}: ${r.error ? (en ? 'still failing' : '仍然检测失败') : score(r, lang)}`);
  }
  if (late.length) out.push('', en ? 'Not delivered earlier:' : '之前没发出去的：', ...late.map((l) => `- ${l}`));
  if (outDir) out.push('', en ? `Details: ${path.basename(outDir)}/${details}` : `详情见 ${path.basename(outDir)}/${details}`);
  return out.join('\n');
}

// ---------- delivery ----------

const hmac = (key, text) => crypto.createHmac('sha256', key).update(text).digest('base64');

function fit(text, max, size = (s) => s.length) {
  if (size(text) <= max) return text;
  const chars = [...text];
  let lo = 0;
  let hi = chars.length;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (size(`${chars.slice(0, mid).join('')}\n…`) <= max) lo = mid;
    else hi = mid - 1;
  }
  return `${chars.slice(0, lo).join('')}\n…`;
}
const bytes = (s) => Buffer.byteLength(s, 'utf-8');

// { url, body } in the format each service documents. Part of the text was written by the endpoint under test (its
// model field, its name for itself), so nothing in it may mention people: Feishu reads <at …> tags, Slack <!channel>.
export function buildRequest(sink, text, { now = Date.now(), data } = {}) {
  switch (sink.type) {
    case 'feishu': {
      const body = { msg_type: 'text', content: { text: fit(text.replace(/</g, '＜'), 15000, bytes) } };
      if (!sink.secret) return { url: sink.url, body };
      const timestamp = String(Math.floor(now / 1000));
      return { url: sink.url, body: { timestamp, sign: hmac(`${timestamp}\n${sink.secret}`, ''), ...body } };
    }
    case 'dingtalk': {
      const url = new URL(sink.url);
      if (sink.secret) {
        url.searchParams.set('timestamp', String(now));
        url.searchParams.set('sign', hmac(sink.secret, `${now}\n${sink.secret}`));
      }
      return { url: url.href, body: { msgtype: 'text', text: { content: fit(text, 15000, bytes) } } };
    }
    case 'wecom':
      return { url: sink.url, body: { msgtype: 'text', text: { content: fit(text, 2048, bytes) } } };
    case 'slack':
      return { url: sink.url, body: { text: fit(text, 12000).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') } };
    case 'discord':
      return { url: sink.url, body: { content: fit(text, 2000), allowed_mentions: { parse: [] } } };
    default:
      return { url: sink.url, body: { source: 'ccfp', text, ...data } };
  }
}

// The Chinese services answer HTTP 200 with an error code in the body. Returns null when delivered.
export function replyError(type, status, bodyText) {
  if (status < 200 || status >= 300) return `HTTP ${status}${bodyText ? ` ${clean(bodyText, 160)}` : ''}`;
  if (!['feishu', 'dingtalk', 'wecom'].includes(type)) return null;
  let j;
  try {
    j = JSON.parse(bodyText);
  } catch {
    return `unexpected reply: ${clean(bodyText, 160)}`;
  }
  const code = type === 'feishu' ? j.code ?? j.StatusCode : j.errcode;
  if (code === 0) return null;
  return `${code ?? 'no code'} ${clean(j.msg ?? j.errmsg ?? j.StatusMessage ?? '', 160)}`.trim();
}

export async function send(sink, text, { fetchImpl = fetch, data, tries = 3, wait = 2000, timeoutMs = 15000 } = {}) {
  let error = '';
  for (let i = 1; i <= tries; i++) {
    const { url, body } = buildRequest(sink, text, { data });
    let again = true;
    try {
      const res = await fetchImpl(url, { method: 'POST', headers: { 'content-type': 'application/json; charset=utf-8' }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) });
      error = replyError(sink.type, res.status, await res.text());
      if (!error) return null;
      again = res.status === 429 || res.status >= 500;
    } catch (e) {
      // the message may quote the URL, the cause's code does not
      error = e.name === 'TimeoutError' ? `no reply within ${timeoutMs / 1000} s` : `network error${e.cause?.code ? ` (${e.cause.code})` : ''}`;
    }
    if (!again) break;
    if (i < tries) await new Promise((r) => setTimeout(r, wait * i));
  }
  return error;
}

function readState(file) {
  try {
    const s = JSON.parse(fs.readFileSync(file, 'utf-8'));
    return s && typeof s === 'object' && !Array.isArray(s) ? s : {};
  } catch {
    return {};
  }
}

const LATE_MAX = 30;

// How `ccfp run` / `watch` words a round; `ccfp identify` brings its own.
const PROBE = {
  file: 'notify-state.json',
  events: roundEvents,
  endpoint: (r) => ({ confidence: r.verdict.confidence, level: r.verdict.level })
};

// Tell every sink about one round. Each sink keeps its own memory in <out_dir>/notify-state.json: a message that could
// not be delivered is not forgotten but sent along with the next one.
export async function notifyRound(round, sinks, { env = process.env, fetchImpl, log = () => {}, lang = 'zh', wait, about = PROBE } = {}) {
  const en = lang === 'en';
  const file = path.join(round.outDir, about.file);
  const state = readState(file);
  let failed = 0;
  let sent = 0;
  for (const sink of sinks) {
    const mem = state[sink.urlEnv] || {};
    const late = Array.isArray(mem.undelivered) ? mem.undelivered : [];
    const { events, next } = about.events(round.results, mem.endpoints || {}, { lang, failUnder: round.settings.failUnder });
    let undelivered = late;
    if (events.length || late.length || sink.on === 'always') {
      let error;
      try {
        const text = roundText({ events, results: round.results, at: round.at, outDir: round.outDir, lang, late, lineOf: about.lineOf, details: about.details });
        const data = {
          at: round.at,
          changed: events.length > 0,
          events: events.map(({ name, kind, lines }) => ({ name, kind, messages: lines })),
          endpoints: round.results.map((r) => (r.error ? { name: r.name, error: clean(r.error) } : { name: r.name, ...about.endpoint(r) }))
        };
        error = await send(resolveSink(sink, env), text, { fetchImpl, data, wait });
      } catch (e) {
        error = e.message;
      }
      if (error) {
        failed++;
        undelivered = [...late, ...events.flatMap((e) => e.lines.map((l) => `${stamp(round.at)} ${clean(e.name, 80)}: ${l}`))].slice(-LATE_MAX);
        log(en ? `✗ notify ${sink.urlEnv}: ${error}${undelivered.length ? ' (will be sent with the next message)' : ''}` : `✗ 推送 ${sink.urlEnv} 失败：${error}${undelivered.length ? '（下次一起补发）' : ''}`);
      } else {
        sent++;
        undelivered = [];
        log(en ? `✓ notified ${sink.urlEnv}` : `✓ 已推送到 ${sink.urlEnv}`);
      }
    }
    state[sink.urlEnv] = { endpoints: { ...(mem.endpoints || {}), ...next }, undelivered };
  }
  if (sinks.length) fs.writeFileSync(file, JSON.stringify(state, null, 2), 'utf-8');
  return { sent, failed };
}

// ---------- CLI: ccfp notify, a test message ----------

export async function notifyTest(options, { env = process.env, fetchImpl } = {}) {
  const { readConfig } = await import('./run.js');
  const raw = readConfig(options.config, options.lang || 'zh');
  const lang = options.lang || raw.lang || 'zh';
  const en = lang === 'en';
  const { error, sinks } = parseNotify(raw.notify);
  if (error || !sinks.length) {
    console.error(error || (en ? 'Error: the config has no "notify" entry.' : '错误: 配置文件里没有 "notify"。'));
    process.exitCode = 1;
    return;
  }
  const text = en
    ? `[ccfp] Test message · ${stamp(Date.now())}\nNotifications work. The next one comes when an endpoint changes.`
    : `[ccfp] 测试消息 · ${stamp(Date.now())}\n推送已经配好，端点有变化时会发到这里。`;
  for (const sink of sinks) {
    let type = sink.type;
    let problem;
    try {
      const ready = resolveSink(sink, env);
      type = ready.type;
      problem = await send(ready, text, { fetchImpl, data: { test: true }, tries: 1 });
    } catch (e) {
      problem = e.message;
    }
    if (problem) process.exitCode = 1;
    console.error(problem
      ? (en ? `✗ ${sink.urlEnv}${type ? ` (${type})` : ''}: ${problem}` : `✗ ${sink.urlEnv}${type ? `（${type}）` : ''}：${problem}`)
      : (en ? `✓ ${sink.urlEnv} (${type}): sent` : `✓ ${sink.urlEnv}（${type}）：已发送`));
  }
}
