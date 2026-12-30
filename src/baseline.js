import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { runIq, iqParams, generatorId, randomSeed, scoreIq, IQ_LEVELS } from './iq.js';
import { readHistory } from './history.js';
import { renderHtml } from './html.js';
import { scan, pool, comparePooled, verdictOf, pnorm, median, isHard, LIMITS } from './stats.js';
import { routeOf } from './route.js';
import { anchorChangeHint, changesFor, dayOf, loadVendorChanges } from './vendor-changes.js';

// `ccfp baseline`: pin one day's results of an endpoint as a fixed anchor and compare every later check with it.
// `ccfp iq --baseline` cannot see the official side changing for everybody (a fresh baseline is already the
// changed model), and `--history` only looks at the previous run, so a slow decline never trips it.
//
// Every round, in `pin` and in `check`, uses a fresh seed. A fixed seed would send byte-identical prompts each
// time (a relay could answer from its cache for ever) and would only ever test eight particular hard tasks.
// Fresh tasks make every graded request an independent trial, which is what the exact test in stats.js needs.

export const BASELINE_DIR = 'ccfp-baselines';
export const DEFAULT_ROUNDS = 10;
const CONTEXT_BY_LEVEL = { quick: 8000, standard: 32000, full: 100000 };
const VERSION = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '../package.json'), 'utf-8')).version;
const DEPS = { runIq, generatorId, randomSeed, version: VERSION };

// ---------- one iq report (rounds: 1) -> one compact round ----------

const tokens = (x) => (Number.isFinite(x) ? x : null);
const unique = (xs) => [...new Set(xs)].sort();

// tasks: { [id]: [1 | 0 | null (request failed), reasoning tokens | null, completion tokens | null] }
export function roundOf(report) {
  const results = report.rounds[0].results;
  const failed = (r) => !!r.meta?.error;
  const c = report.context;
  return {
    seed: report.seed,
    at: report.generated_at,
    errors: results.filter(failed).length,
    tasks: Object.fromEntries(results.map((r) => [r.id, [failed(r) ? null : r.pass ? 1 : 0, tokens(r.meta?.reasoning_tokens), tokens(r.meta?.completion_tokens)]])),
    returned: unique(results.map((r) => r.meta?.model).filter(Boolean)),
    context: c && !c.meta?.error
      ? { tokens: c.tokens, found: Object.values(c.found).filter(Boolean).length, lost: Object.keys(c.found).filter((k) => !c.found[k]), prompt_tokens: c.meta?.prompt_tokens ?? null }
      : null
  };
}

function countOf(rounds) {
  const out = { hard: [0, 0], all: [0, 0] };
  for (const [id, s] of Object.entries(pool(rounds))) {
    for (const k of isHard(id) ? ['hard', 'all'] : ['all']) {
      out[k][0] += s.x;
      out[k][1] += s.n;
    }
  }
  return out;
}
const requestsIn = (rounds) => rounds.reduce((a, r) => a + Object.keys(r.tasks).length, 0);
const errorsIn = (rounds) => rounds.reduce((a, r) => a + r.errors, 0);

// origin + path of what the user typed: no query string, no credentials
function cleanUrl(u) {
  try {
    const x = new URL(u);
    return `${x.origin}${x.pathname}`.replace(/\/+$/, '');
  } catch {
    return u;
  }
}

// ---------- the line file: a chain of anchors, oldest first; the last one is current ----------

const sortKeys = (k, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map((key) => [key, v[key]])) : v);
export const anchorId = (a) => crypto.createHash('sha256')
  .update(JSON.stringify({ params: a.params, endpoint: a.endpoint, rounds: a.rounds.map((r) => ({ seed: r.seed, tasks: r.tasks })) }, sortKeys))
  .digest('hex').slice(0, 12);

export const validName = (name) => /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(String(name || ''));
export const lineFile = (dir, name) => path.join(dir, `${name}.json`);
export const checksFile = (dir, name) => path.join(dir, `${name}.checks.jsonl`);
export const lastFile = (dir, name) => path.join(dir, `${name}.last.json`);
export const currentAnchor = (line) => line.anchors[line.anchors.length - 1];

export function loadLine(file) {
  if (!fs.existsSync(file)) return null;
  let line;
  try {
    line = JSON.parse(fs.readFileSync(file, 'utf-8'));
  } catch (e) {
    throw new Error(`${file} 不是合法 JSON / is not valid JSON: ${e.message}`);
  }
  if (line?.kind !== 'iq-baseline' || !Array.isArray(line.anchors) || !line.anchors.length) throw new Error(`${file} 不是 ccfp 锚点文件 / is not a ccfp baseline file`);
  for (const a of line.anchors) {
    if (anchorId(a) !== a.id) throw new Error(`${file}: 锚点 ${a.id} 在录制后被改动过，不能再用 / anchor ${a.id} was modified after it was pinned`);
  }
  return line;
}

export function saveLine(file, line) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(line) + '\n', 'utf-8');
}

export function addAnchor(line, name, anchor) {
  const next = line || { tool: 'ccfingerprint', kind: 'iq-baseline', version: 1, name, anchors: [] };
  const previous = next.anchors[next.anchors.length - 1];
  if (previous) previous.retired_at = anchor.pinned_at; // not part of the id
  next.anchors.push({ seq: next.anchors.length + 1, ...anchor, retired_at: null });
  return next;
}

// The new anchor against the one before it: has the endpoint itself moved since the last pin?
export function compareAnchors(older, newer) {
  const row = { k: 1, ...comparePooled(pool(older.rounds), pool(newer.rounds)) };
  return { ...row, ...verdictOf([row]) };
}

// Smallest lasting drop of the hard-task pass rate (in points) this anchor can ever flag as "suspect", however
// many checks follow: the anchor's own sampling error is the floor.
export function minDetectableDrop(anchor, limits = LIMITS) {
  const [x, n] = anchor.summary.hard;
  if (!n) return null;
  const p = Math.min(0.95, Math.max(0.05, x / n));
  let z = 2;
  while (pnorm(-z) > limits.accSuspect) z += 0.01;
  return Math.round(100 * z * Math.sqrt((p * (1 - p)) / n));
}

// ---------- pin ----------

// `rounds` runs with `n` requests each; the long-context request only in the first one.
async function collect({ params, rounds, seeds, contextTokens, onProgress }, deps) {
  const reports = [];
  const out = [];
  for (let r = 0; r < rounds; r++) {
    const report = await deps.runIq({ ...params, seed: seeds ? seeds[r] : deps.randomSeed(), rounds: 1, context: r === 0 ? contextTokens : 0, longOutput: false, effortCheck: false });
    reports.push(report);
    out.push(roundOf(report));
    onProgress?.(r + 1, rounds, out[r]);
  }
  return {
    reports,
    endpoint: reports[0].api.endpoint,
    context: out[0].context,
    returned: unique(out.flatMap((r) => r.returned)),
    rounds: out.map(({ seed, at, errors, tasks }) => ({ seed, at, errors, tasks }))
  };
}

export async function pinAnchor({ params, rounds = DEFAULT_ROUNDS, seeds, note = null, onProgress }, deps = DEPS) {
  if (rounds < LIMITS.minAnchorRounds) throw new Error(`锚点至少需要 ${LIMITS.minAnchorRounds} 轮 / an anchor needs at least ${LIMITS.minAnchorRounds} rounds`);
  const contextTokens = params.context ?? CONTEXT_BY_LEVEL[params.level];
  const got = await collect({ params, rounds, seeds, contextTokens, onProgress }, deps);
  const errors = errorsIn(got.rounds);
  const calls = requestsIn(got.rounds);
  if (errors / calls > 0.1) {
    const why = got.reports.flatMap((r) => r.rounds[0].results).find((r) => r.meta?.error)?.meta.error;
    throw new Error(`${errors}/${calls} 个请求失败，未录制锚点 / ${errors} of ${calls} requests failed, nothing pinned${why ? ` (${String(why).slice(0, 160)})` : ''}`);
  }
  const anchor = {
    id: null,
    pinned_at: got.rounds[0].at,
    ccfp: deps.version,
    base_url: cleanUrl(params.baseUrl),
    endpoint: got.endpoint,
    params: {
      protocol: params.protocol, model: params.model, level: params.level, lang: params.lang,
      reasoning_effort: params.reasoningEffort || null, thinking_budget: params.thinkingBudget || null, max_tokens: params.maxTokens || null,
      context: contextTokens, generator: deps.generatorId(params.level)
    },
    returned_models: got.returned,
    rounds: got.rounds,
    context: got.context,
    summary: { rounds, ...countOf(got.rounds), errors },
    note: note || null
  };
  anchor.id = anchorId(anchor);
  return anchor;
}

// Things about a fresh anchor the user should know before relying on it.
export function anchorWarnings(anchor) {
  const out = [];
  const perRound = anchor.rounds.map((r) => countOf([r]).hard).filter(([, n]) => n).map(([x, n]) => x / n);
  if (perRound.length && Math.max(...perRound) - Math.min(...perRound) > 0.6) {
    out.push('录制期间各轮难题正确率差别很大，接口可能在轮换后端，这个锚点不可靠 / hard-task pass rates differ widely between rounds: the endpoint may rotate backends, and this anchor is unreliable');
  }
  const [x, n] = anchor.summary.hard;
  if (n && x / n < 0.2) out.push('这个模型大部分难题都做不对，锚点只能发现推理 token 和长上下文的变化 / this model fails most hard tasks, so the anchor can only show changes in tokens and long context');
  return out;
}

// ---------- check ----------

export const LEVELS = ['normal', 'suspect', 'confirmed'];
const seriesKey = (r) => `${r.endpoint} | ${r.model}`;

// Earlier usable checks of the same anchor, endpoint and model, oldest first. The official endpoint and a relay
// checked against the same anchor are two separate series.
export const seriesOf = (history, record) => history.filter((h) => h.kind === 'iq-check' && h.usable && h.anchor === record.anchor && seriesKey(h) === seriesKey(record));

// subject: { baseUrl, apiKey, model, fetchImpl, retries, concurrency, timeoutMs }; everything else comes from the anchor.
// changes: the official version-change log (vendor-changes.js), for the hints only.
export async function checkAnchor({ line, subject, history = [], rounds = 1, seeds, limits = LIMITS, onProgress, changes = loadVendorChanges() }, deps = DEPS) {
  const anchor = currentAnchor(line);
  const p = anchor.params;
  const generator = deps.generatorId(p.level);
  if (generator !== p.generator) {
    throw new Error(`当前版本的出题器（${generator}）与锚点的（${p.generator}，ccfp ${anchor.ccfp}）不同，结果不可比：请用 --repin 重新录制，或换回 ccfp ${anchor.ccfp} / this ccfp generates other tasks (${generator}) than the anchor was pinned with (${p.generator}, ccfp ${anchor.ccfp}): pin again with --repin, or check with ccfp ${anchor.ccfp}`);
  }
  const params = {
    baseUrl: subject.baseUrl, apiKey: subject.apiKey, auth: subject.auth, model: subject.model || p.model, protocol: p.protocol, lang: p.lang, level: p.level,
    reasoningEffort: p.reasoning_effort || undefined, thinkingBudget: p.thinking_budget || undefined, maxTokens: p.max_tokens || undefined,
    fetchImpl: subject.fetchImpl, retries: subject.retries, concurrency: subject.concurrency, timeoutMs: subject.timeoutMs
  };
  const got = await collect({ params, rounds, seeds, contextTokens: p.context, onProgress }, deps);
  const errors = errorsIn(got.rounds);
  const record = {
    kind: 'iq-check',
    at: got.rounds[0].at,
    anchor: anchor.id,
    endpoint: got.endpoint,
    model: params.model,
    returned_models: got.returned,
    rounds: got.rounds.map(({ seed, tasks }) => ({ seed, tasks })),
    context: got.context,
    errors,
    usable: errors / requestsIn(got.rounds) <= 0.3
  };
  const earlier = seriesOf(history, record);
  const result = { anchor, record, earlier, checkNo: earlier.length + 1, rows: [], reasons: [], signals: [], report: got.reports[0] };
  if (!record.usable) return Object.assign(result, { level: 0, verdict: record.verdict = 'inconclusive' });

  const s = scan(anchor.rounds, [...earlier.map((h) => h.rounds), record.rounds], limits);
  result.rows = s.rows;
  result.reasons = s.reasons;
  result.signals = signalsOf(anchor, record, earlier);
  result.level = Math.max(s.level, ...result.signals.map((x) => x.level));
  result.verdict = LEVELS[result.level];
  Object.assign(record, {
    verdict: result.verdict,
    p_acc: Math.min(...s.rows.map((r) => r.acc.p)),
    p_tok: Math.min(...s.rows.map((r) => r.tok.p)),
    ratio: s.rows[s.rows.length - 1].tok.ratio,
    signals: result.signals.map((x) => x.kind),
    hard: countOf(record.rounds).hard
  });
  // read from the stored records and the shipped table only: no request is made for these
  result.comparison = officialComparison({ anchor, record, history, level: result.level }, changes);
  result.vendorChange = anchorChangeHint({ anchor, record, level: result.level, signals: result.signals, comparison: result.comparison }, changes);
  return result;
}

// ---------- the official API vs this route, from the stored checks ----------

export const OFFICIAL_WINDOW_DAYS = 7;
const DAY_MS = 86400000;

// A relay (any non-official route) is suspect or confirmed: what did the same anchor's recent checks on the vendor's own
// API say? Under one anchor the official API and a relay are two series (seriesOf), so the latest official check's
// verdict is the official side measured against the same anchor. Only checks of the last 7 days count, and none from
// before a logged version change of the model (they describe the old version).
export function officialComparison({ anchor, record, history = [], level }, table = loadVendorChanges()) {
  if (!(level >= 1) || routeOf(record.endpoint) === 'official') return null;
  const checkDay = dayOf(record.at);
  const change = changesFor([...new Set([record.model, anchor.params.model].filter(Boolean))], table).find((e) => checkDay && e.date <= checkDay);
  const windowStart = dayOf(Date.parse(record.at) - OFFICIAL_WINDOW_DAYS * DAY_MS);
  const since = change && change.date > windowStart ? change.date : windowStart;
  const end = Date.parse(record.at);
  const official = history
    .filter((h) => h.kind === 'iq-check' && h.usable && h.anchor === anchor.id && routeOf(h.endpoint) === 'official' && dayOf(h.at) >= since && Date.parse(h.at) <= end)
    .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  const latest = official[official.length - 1] || null;
  const outcome = !latest ? 'no-official-check' : latest.verdict === 'suspect' || latest.verdict === 'confirmed' ? 'official-changed' : 'only-this-route';
  return {
    outcome,
    since,
    since_change: since === change?.date ? change.date : null,
    official_checks: official.length,
    latest: latest && { at: latest.at, endpoint: latest.endpoint, model: latest.model, verdict: latest.verdict },
    anchor_route: routeOf(anchor.endpoint)
  };
}

export function comparisonText(c, name = '<name>') {
  const at = c.latest ? when(c.latest.at) : '';
  if (c.outcome === 'only-this-route') {
    return `同一锚点最近一次走官方接口的检查（${at}）正常：变化只出现在这条线路上。/ The latest check of the same anchor on the official API (${at}) is normal: the change is only on this route.`;
  }
  if (c.outcome === 'official-changed') {
    return `同一锚点最近一次走官方接口的检查（${at}）也是“${LABEL[c.latest.verdict].split(' / ')[0]}”：官方那边也变了，先在官方接口上 --repin，再拿这条线路和新锚点比。/ The latest check of the same anchor on the official API (${at}) is ${c.latest.verdict} too: the official side changed as well. \`--repin\` on the official API first, then compare this route with the new anchor.`;
  }
  const cmd = `ccfp baseline check --name ${name}${c.anchor_route === 'official' ? '' : ' --base-url <官方 base URL / official base URL>'}`;
  const span = c.since_change ? [`厂商 ${c.since_change} 换版本以来`, `since the vendor's version change on ${c.since_change}`] : [`最近 ${OFFICIAL_WINDOW_DAYS} 天`, `in the last ${OFFICIAL_WINDOW_DAYS} days`];
  return `${span[0]}没有用官方接口检查过这个锚点，分不清是官方变了还是这条线路的问题。先在官方接口上查一次：\`${cmd}\` / No check of this anchor on the official API ${span[1]}, so a change on the official side cannot be told apart from a problem with this route. Check the official API first: \`${cmd}\``;
}

// What the statistics do not cover: the model field, the long-context request, token counts that disappear.
function signalsOf(anchor, record, earlier) {
  const out = [];
  const add = (kind, level, zh, en) => out.push({ kind, level, message: `${zh} / ${en}` });
  const known = new Set([...anchor.returned_models, ...earlier.flatMap((h) => h.returned_models || [])]);
  const fresh = record.returned_models.filter((m) => !known.has(m));
  if (known.size && fresh.length) { // reported once: from the next check on the value is known
    // "the provider switched versions" only where the anchor itself is the vendor's API: a relay's anchor says nothing about the vendor
    const own = record.endpoint === anchor.endpoint && routeOf(anchor.endpoint) === 'official';
    const was = anchor.returned_models.join(', ') || '-';
    add('model-field', 1,
      `接口返回的 model 字段出现了新值 ${fresh.join(', ')}（锚点：${was}）${own ? '：官方可能换了版本，确认后可用 --repin 重新录制锚点（旧锚点会保留）' : ''}`,
      `new value in the returned model field: ${fresh.join(', ')} (anchor: ${was})${own ? ': the provider may have switched versions; pin again with --repin if so (the old anchor is kept)' : ''}`);
  }
  const a = anchor.context;
  const c = record.context;
  if (a && c && c.found < a.found) {
    const cut = a.found === 3 && c.lost.includes('A');
    add('context', cut ? 2 : 1, `长上下文只找到 ${c.found}/3（锚点 ${a.found}/3）${cut ? '，开头丢失：上下文被截断' : ''}`, `long context: ${c.found}/3 found (anchor ${a.found}/3)${cut ? ', the start is lost: the prompt was truncated' : ''}`);
  }
  if (a?.prompt_tokens != null && c?.prompt_tokens != null && c.prompt_tokens < a.prompt_tokens * 0.5) {
    add('context-tokens', 2, `同样长度的长文只计了 ${c.prompt_tokens} 个输入 token（锚点 ${a.prompt_tokens}）：提示词被截断或压缩`, `the long prompt was counted as ${c.prompt_tokens} tokens (anchor ${a.prompt_tokens}): truncated or compressed`);
  }
  const share = (rounds) => {
    const graded = rounds.flatMap((r) => Object.values(r.tasks)).filter((t) => t[0] != null);
    return graded.length ? graded.filter((t) => t[1] != null).length / graded.length : 0;
  };
  if (share(anchor.rounds) >= 0.9 && share(record.rounds) === 0) add('tokens-missing', 1, '锚点有 reasoning_tokens，这次接口没有返回', 'the anchor has reasoning_tokens, this run reports none');
  return out;
}

// Load the line, run the check, append the record and keep the raw report of its first round.
export async function checkAndRecord({ dir, name, subject, rounds, seeds, limits, onProgress }, deps = DEPS) {
  const line = loadLine(lineFile(dir, name));
  if (!line) throw new Error(`没有名为 ${name} 的锚点（${lineFile(dir, name)}），先用 ccfp baseline pin 录制 / no anchor "${name}", create it with ccfp baseline pin`);
  const anchor = currentAnchor(line);
  const result = await checkAnchor({ line, subject: { ...subject, baseUrl: subject.baseUrl || anchor.base_url }, history: readHistory(checksFile(dir, name)), rounds, seeds, limits, onProgress }, deps);
  fs.appendFileSync(checksFile(dir, name), JSON.stringify(result.record) + '\n', 'utf-8');
  fs.writeFileSync(lastFile(dir, name), JSON.stringify(result.report, null, 2), 'utf-8');
  return result;
}

// ---------- rendering ----------

const pct = ([x, n]) => (n ? `${Math.round((100 * x) / n)}%` : '-');
const ofN = ([x, n]) => `${pct([x, n])}（${x}/${n}）`;
const fmtP = (p) => (p >= 0.1 ? p.toFixed(2) : p >= 0.001 ? p.toFixed(3) : p.toExponential(1));
const points = (x) => Math.round(x * 100);
const when = (s) => String(s || '-').replace('T', ' ').slice(0, 16);
export const LABEL = { normal: '正常 / normal', suspect: '可疑 / suspect', confirmed: '确认下降 / confirmed', inconclusive: '无法判断 / inconclusive' };
const TAG = ['', '[可疑 / suspect] ', '**[确认 / confirmed]** '];

const recent = (row) => [row.acc.hard.x2, row.acc.hard.n2];
const before = (row) => [row.acc.hard.x1, row.acc.hard.n1];

function describe(reason, rows) {
  const row = rows.find((r) => r.k === reason.k);
  const all = reason.k === rows[rows.length - 1].k;
  const span = all ? (reason.k === 1 ? ['本次检查', 'this check'] : [`全部 ${reason.k} 次检查`, `all ${reason.k} checks`]) : [`最近 ${reason.k} 次检查`, `the last ${reason.k} check${reason.k > 1 ? 's' : ''}`];
  if (reason.kind === 'tokens') {
    const metric = row.tok.metric === 'rt' ? ['推理', 'reasoning'] : ['输出', 'completion'];
    return `${TAG[reason.level]}${span[0]}：${metric[0]} token 为此前的 ${points(reason.ratio)}%，p = ${fmtP(reason.p)} / ${span[1]}: ${metric[1]} tokens at ${points(reason.ratio)}% of the earlier level, p = ${fmtP(reason.p)}`;
  }
  const ci = row.acc.ci;
  const gap = ci ? [`，差 ${points(ci.diff)} 个百分点（95% 区间 ${points(ci.lo)} 到 ${points(ci.hi)}）`, `, ${points(ci.diff)} points (95% CI ${points(ci.lo)} to ${points(ci.hi)})`] : ['', ''];
  return `${TAG[reason.level]}${span[0]}：难题正确率 ${ofN(recent(row))}，此前 ${ofN(before(row))}${gap[0]}，p = ${fmtP(reason.p)} / ${span[1]}: hard tasks ${pct(recent(row))} vs ${pct(before(row))} before${gap[1]}, p = ${fmtP(reason.p)}`;
}

// At most one finding per kind: the highest level, then the smallest p (reasons are sorted that way).
const topReasons = (reasons) => ['accuracy', 'tokens'].map((kind) => reasons.find((r) => r.kind === kind)).filter(Boolean);

// Only "every check vs the anchor" is over a line and there are many checks: the checks agree with each other.
const anchorDayPattern = (res) => res.checkNo >= 8 && res.reasons.length > 0 && res.reasons.every((r) => r.k === res.checkNo);

const limitsLine = (l) => `正确率 p ≤ ${l.accSuspect} 可疑、p ≤ ${l.accConfirmed} 确认；token p ≤ ${l.tokSuspect} 且比值 ≤ ${points(l.tokRatioSuspect)}% 可疑、p ≤ ${l.tokConfirmed} 且 ≤ ${points(l.tokRatioConfirmed)}% 确认`;
const anchorTitle = (name, a) => `${name} · 锚点 / anchor #${a.seq ?? 1} ${a.id}（${String(a.pinned_at).slice(0, 10)}，${a.summary.rounds} 轮 / rounds）· ${a.params.model} · ${a.params.protocol} · ${a.params.level}${a.params.reasoning_effort ? ` · effort ${a.params.reasoning_effort}` : ''} · gen ${a.params.generator}`;

export function renderCheck(res, { name, limits = LIMITS, community = null } = {}) {
  const a = res.anchor;
  const L = ['# 锚点对比 / Anchor check', ''];
  L.push(`> ${anchorTitle(name, a)}`);
  L.push(`> 本次 / this check: ${res.record.endpoint} · ${res.record.model} · 第 ${res.checkNo} 次检查 / check no. ${res.checkNo}`, '');
  L.push(`**结论 / Verdict: ${LABEL[res.verdict]}**`, '');
  if (res.verdict === 'inconclusive') {
    L.push(`${res.record.errors} 个请求出错，本次不计入累积 / ${res.record.errors} requests failed; this check is not counted.`);
    return L.join('\n') + '\n';
  }
  const findings = [...topReasons(res.reasons).map((r) => describe(r, res.rows)), ...res.signals.map((s) => `${TAG[s.level]}${s.message}`)];
  if (findings.length) {
    L.push('## 发现 / Findings', ...findings.map((f) => `- ${f}`), '');
    if (anchorDayPattern(res)) L.push('所有检查都和锚点不同，而检查之间没有变化。如果查的是锚点自己的接口，可能是录制那天的状态和平时不一样，可以 --repin 后继续观察；如果查的是另一条线路，说明它一直低于锚点。/ Every check differs from the anchor while the checks agree with each other: on the anchor\'s own endpoint the pinning day may have been unusual (consider --repin); on another endpoint, it has been below the anchor all along.', '');
    if (res.verdict === 'suspect' && res.reasons.length) L.push(`可疑：还不能下结论，可以多跑几轮确认 / not conclusive yet, run more rounds: \`ccfp baseline check --name ${name} --rounds 5\``, '');
  }
  if (res.comparison) L.push('## 官方接口对照 / Official API vs this route', comparisonText(res.comparison, name), '');
  if (res.vendorChange) {
    const lines = res.vendorChange.message.split('\n'); // one line per logged change, then the advice
    L.push('## 官方版本变更 / Vendor version change', ...lines.slice(0, -1).map((l) => `- ${l}`), '', lines[lines.length - 1], '');
  }
  L.push('## 最近 k 次检查 对比 此前全部数据 / The last k checks vs everything before them');
  L.push('| k | 难题 最近 / hard, recent | 难题 此前 / hard, before | 差（95% 区间）/ diff (95% CI) | p 正确率 / accuracy | token 比 / ratio | p token |');
  L.push('|---|---|---|---|---|---|---|');
  res.rows.forEach((r, i) => {
    const ci = r.acc.ci;
    L.push(`| ${r.k}${i === res.rows.length - 1 ? '（全部，只和锚点比 / all, vs the anchor alone）' : ''} | ${ofN(recent(r))} | ${ofN(before(r))} | ${ci ? `${points(ci.diff)}（${points(ci.lo)}…${points(ci.hi)}）` : '-'} | ${fmtP(r.acc.p)} | ${r.tok.ratio == null ? '-' : `${points(r.tok.ratio)}%`} | ${fmtP(r.tok.p)} |`);
  });
  L.push('');
  const single = scoreIq(res.report);
  L.push(`单次检测（第一轮，不影响上面的结论）/ single-run verdict of the first round: ${single.label} · ${single.score ?? '-'}/100`, '');
  if (community) L.push('## 社区对照 / Community', community.text, '');
  const floor = minDetectableDrop(a, limits);
  L.push(`> 判定线 / thresholds: ${limitsLine(limits)}。p 是“如果什么都没变，出现这么大差距的概率”，不是“降智的概率”。/ p is the chance of a gap this large if nothing changed, not the chance of a downgrade.`);
  L.push(`> 这个锚点（难题 ${a.summary.hard.join('/')}）能发现的最小持续降幅约 ${floor} 个百分点。/ Smallest lasting drop this anchor can flag: about ${floor} points on the hard tasks.`);
  return L.join('\n') + '\n';
}

export function checkJson(res, { name, community = null } = {}) {
  return {
    tool: 'ccfingerprint',
    kind: 'baseline-check',
    name,
    anchor: { id: res.anchor.id, seq: res.anchor.seq ?? 1, pinned_at: res.anchor.pinned_at, generator: res.anchor.params.generator, hard: res.anchor.summary.hard },
    endpoint: res.record.endpoint,
    model: res.record.model,
    returned_models: res.record.returned_models,
    check_no: res.checkNo,
    verdict: res.verdict,
    errors: res.record.errors,
    reasons: res.reasons,
    signals: res.signals,
    windows: res.rows.map((r) => ({
      k: r.k, hard_recent: recent(r), hard_before: before(r), diff: r.acc.ci?.diff ?? null, ci: r.acc.ci ? [r.acc.ci.lo, r.acc.ci.hi] : null,
      p_accuracy: r.acc.p, token_metric: r.tok.metric === 'rt' ? 'reasoning' : 'completion', token_ratio: r.tok.ratio, p_tokens: r.tok.p
    })),
    official_comparison: res.comparison ? { ...res.comparison, message: comparisonText(res.comparison, name) } : null,
    vendor_change: res.vendorChange || null,
    community
  };
}

const medianTokens = (a) => median(a.rounds.flatMap((r) => Object.entries(r.tasks).filter(([id]) => isHard(id)).map(([, t]) => t[1] ?? t[2])));

export function renderLine(line, history, { last = 20 } = {}) {
  const L = [`# 锚点 / Anchor: ${line.name}`, ''];
  L.push('| # | id | 录制 / pinned | 停用 / retired | 轮数 / rounds | 难题 / hard | token 中位数 / median | 返回 model / returned |', '|---|---|---|---|---|---|---|---|');
  for (const a of line.anchors) L.push(`| ${a.seq} | ${a.id} | ${when(a.pinned_at)} | ${a.retired_at ? when(a.retired_at) : '当前 / current'} | ${a.summary.rounds} | ${ofN(a.summary.hard)} | ${medianTokens(a) ?? '-'} | ${a.returned_models.join(', ') || '-'} |`);
  L.push('');
  const cur = currentAnchor(line).params;
  L.push(`> ${cur.model} · ${cur.protocol} · ${cur.level} · ${cur.lang} · effort ${cur.reasoning_effort || '-'} · gen ${cur.generator} · ${currentAnchor(line).endpoint}`, '');
  if (line.anchors.length > 1) {
    L.push('## 相邻锚点对比 / Each anchor vs the one before', '| # | 难题 / hard | 差（95% 区间）/ diff | p 正确率 / accuracy | token 比 / ratio | p token | 结论 / verdict |', '|---|---|---|---|---|---|---|');
    for (let i = 1; i < line.anchors.length; i++) L.push(anchorRow(line.anchors[i - 1], line.anchors[i]));
    L.push('');
  }
  const series = new Map();
  for (const h of history.filter((x) => x.kind === 'iq-check')) {
    const k = `#${line.anchors.find((a) => a.id === h.anchor)?.seq ?? '?'} · ${seriesKey(h)}`;
    series.set(k, [...(series.get(k) || []), h]);
  }
  for (const [k, list] of series) {
    L.push(`## ${k}`, '| 时间 / time | 难题 / hard | token 比（累计）/ ratio | 结论 / verdict | 信号 / signals |', '|---|---|---|---|---|');
    for (const h of list.slice(-last)) L.push(`| ${when(h.at)} | ${h.hard ? ofN(h.hard) : '-'} | ${h.ratio == null ? '-' : `${points(h.ratio)}%`} | ${LABEL[h.verdict] || '-'} | ${(h.signals || []).join(', ')} |`);
    L.push('');
  }
  if (!series.size) L.push('还没有检查记录 / no checks yet', '');
  return L.join('\n');
}

function anchorRow(older, newer) {
  if (older.params.generator !== newer.params.generator || older.params.level !== newer.params.level) return `| ${newer.seq} vs ${older.seq} | ${pct(older.summary.hard)} → ${pct(newer.summary.hard)} | 题目不同，不可比 / other tasks, not comparable | | | | |`;
  const c = compareAnchors(older, newer);
  const ci = c.acc.ci;
  return `| ${newer.seq} vs ${older.seq} | ${pct(before(c))} → ${pct(recent(c))} | ${ci ? `${points(ci.diff)}（${points(ci.lo)}…${points(ci.hi)}）` : '-'} | ${fmtP(c.acc.p)} | ${c.tok.ratio == null ? '-' : `${points(c.tok.ratio)}%`} | ${fmtP(c.tok.p)} | ${LABEL[c.verdict]} |`;
}

// ---------- CLI ----------

// no score here: the HTML badge carries the verdict
export const badgeOf = (verdict) => ({ level: BADGE[verdict], text: LABEL[verdict] });
const BADGE = { normal: 'trustworthy', suspect: 'questionable', confirmed: 'untrustworthy', inconclusive: 'questionable' };

function saveHtml(file, md, title, verdict, en) {
  fs.writeFileSync(file, renderHtml(md, { title, ...(verdict ? { badge: badgeOf(verdict) } : {}) }), 'utf-8');
  console.error(en ? `Saved HTML report to ${file}` : `已保存 HTML 报告: ${file}`);
}

function fail(message) {
  console.error(message);
  process.exit(1);
}

function needName(name, en) {
  if (!validName(name)) fail(en ? 'Error: --name may contain letters, digits, ".", "_" and "-" only (64 characters at most)' : '错误: --name 只能用字母、数字、点、下划线和短横线，最多 64 个字符');
}

const positive = (v, d) => Math.max(1, parseInt(v ?? d, 10) || d);

export async function baselinePin(options) {
  const en = (options.lang || 'zh') === 'en';
  const dir = options.dir || BASELINE_DIR;
  needName(options.name, en);
  const file = lineFile(dir, options.name);
  let line = null;
  try {
    line = loadLine(file);
  } catch (e) {
    fail(`${en ? 'Error' : '错误'}: ${e.message}`);
  }
  if (line && !options.repin) fail(en ? `Error: anchor "${options.name}" already exists; add --repin to pin again (the old anchor is kept)` : `错误: 锚点 ${options.name} 已存在；要重新录制请加 --repin（旧锚点会保留）`);
  // --repin: whatever is not given again comes from the current anchor
  const old = line ? currentAnchor(line) : null;
  const opt = old
    ? {
      baseUrl: old.base_url, model: old.params.model, api: old.params.protocol, level: old.params.level, lang: old.params.lang, context: old.params.context,
      reasoningEffort: old.params.reasoning_effort ?? undefined, thinkingBudget: old.params.thinking_budget ?? undefined, maxTokens: old.params.max_tokens ?? undefined,
      ...Object.fromEntries(Object.entries(options).filter(([, v]) => v !== undefined))
    }
    : options;
  const level = opt.level || 'quick';
  if (!IQ_LEVELS.includes(level)) fail(en ? 'Error: --level must be quick, standard or full' : '错误: --level 只能是 quick、standard 或 full');
  const rounds = positive(options.rounds, DEFAULT_ROUNDS);
  if (rounds < LIMITS.minAnchorRounds) fail(en ? `Error: an anchor needs at least ${LIMITS.minAnchorRounds} rounds` : `错误: 锚点至少需要 ${LIMITS.minAnchorRounds} 轮`);
  const { error, params } = iqParams({ ...opt, level, rounds: 1 });
  if (error) fail(error);

  let anchor;
  try {
    anchor = await pinAnchor({
      params, rounds, note: options.note,
      onProgress: (i, n, r) => console.error(en ? `pinning ${i}/${n} · hard tasks ${countOf([r]).hard.join('/')}` : `锚点录制 ${i}/${n} · 本轮难题 ${countOf([r]).hard.join('/')}`)
    });
  } catch (e) {
    fail(`${en ? 'Error' : '错误'}: ${e.message}`);
  }
  line = addAnchor(line, options.name, anchor);
  saveLine(file, line);
  const floor = minDetectableDrop(anchor);
  if (options.json) {
    console.log(JSON.stringify({ tool: 'ccfingerprint', kind: 'baseline-pin', name: options.name, file, anchor: { ...currentAnchor(line), rounds: undefined }, min_detectable_drop: floor, warnings: anchorWarnings(anchor) }, null, 2));
    return anchor;
  }
  console.log(en ? `Pinned anchor #${line.anchors.length} ${anchor.id} in ${file}` : `已录制锚点 #${line.anchors.length} ${anchor.id}，保存在 ${file}`);
  console.log(en
    ? `  hard tasks ${ofN(anchor.summary.hard)} · returned model ${anchor.returned_models.join(', ') || '-'} · failed requests ${anchor.summary.errors}`
    : `  难题 ${ofN(anchor.summary.hard)} · 返回的 model：${anchor.returned_models.join(', ') || '-'} · 出错请求 ${anchor.summary.errors}`);
  console.log(en ? `  smallest lasting drop this anchor can flag: about ${floor} points on the hard tasks` : `  这个锚点能发现的最小持续降幅约 ${floor} 个百分点（难题正确率）`);
  if (rounds < 20) console.log(en ? '  to check other lines (relays) against it, 20 rounds are better: --rounds 20' : '  要拿这个锚点去查别的线路（中转），建议录 20 轮：--rounds 20');
  for (const w of anchorWarnings(anchor)) console.log(`  ⚠ ${w}`);
  if (line.anchors.length > 1) console.log(`\n${renderLine(line, []).split('\n').filter((l, i, all) => i >= all.findIndex((x) => x.startsWith('## 相邻')) && l && !l.startsWith('还没有')).join('\n')}`);
  console.log(en ? `\nNext: ccfp baseline check --name ${options.name}` : `\n以后每次运行：ccfp baseline check --name ${options.name}`);
  return anchor;
}

export async function baselineCheck(options) {
  const en = (options.lang || 'zh') === 'en';
  const dir = options.dir || BASELINE_DIR;
  needName(options.name, en);
  let result;
  let community = null;
  try {
    const line = loadLine(lineFile(dir, options.name));
    if (!line) fail(en ? `Error: no anchor "${options.name}" in ${dir}; create it with "ccfp baseline pin"` : `错误: ${dir} 里没有名为 ${options.name} 的锚点，先用 ccfp baseline pin 录制`);
    const a = currentAnchor(line);
    const { error, params } = iqParams({ ...options, baseUrl: options.baseUrl || a.base_url, model: options.model || a.params.model, api: a.params.protocol, level: a.params.level, rounds: 1 });
    if (error) fail(error);
    const rounds = positive(options.rounds, 1);
    result = await checkAndRecord({
      dir, name: options.name, rounds,
      subject: { baseUrl: params.baseUrl, model: params.model, apiKey: params.apiKey, auth: params.auth, concurrency: params.concurrency, timeoutMs: params.timeoutMs },
      onProgress: (i, n, r) => console.error(en ? `checking ${i}/${n} · hard tasks ${countOf([r]).hard.join('/')}` : `检查 ${i}/${n} · 本轮难题 ${countOf([r]).hard.join('/')}`)
    });
    if (options.community && result.record.usable) {
      const { communityForCheck } = await import('./community-client.js');
      community = await communityForCheck(result, { dir });
    }
  } catch (e) {
    fail(`${en ? 'Error' : '错误'}: ${e.message}`);
  }
  const md = renderCheck(result, { name: options.name, community });
  const out = options.output || 'ccfp-baseline.md';
  fs.writeFileSync(out, md, 'utf-8');
  if (options.html) saveHtml(options.html, md, `ccfp baseline · ${options.name}`, result.verdict, en);
  if (options.json) console.log(JSON.stringify(checkJson(result, { name: options.name, community }), null, 2));
  else {
    console.log(md);
    console.log(en ? `Saved to ${out}` : `已保存: ${out}`);
  }
  if (result.verdict === 'inconclusive' && Object.values(result.record.rounds[0].tasks).every((t) => t[0] == null)) process.exitCode = 1; // nothing was measured
  if ((options.failOnDrift && result.verdict === 'confirmed') || (options.failOnSuspect && result.level >= 1)) process.exitCode = 2;
  return result;
}

export function baselineShow(options) {
  const en = (options.lang || 'zh') === 'en';
  const dir = options.dir || BASELINE_DIR;
  const last = positive(options.last, 20);
  const names = options.name ? [options.name] : fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.json') && !f.endsWith('.last.json') && !f.startsWith('.')).map((f) => f.slice(0, -5)).sort() : [];
  if (options.name) needName(options.name, en);
  if (!names.length) fail(en ? `No anchors in ${dir}; create one with "ccfp baseline pin"` : `${dir} 里还没有锚点，先用 ccfp baseline pin 录制`);
  const lines = [];
  for (const name of names) {
    try {
      const line = loadLine(lineFile(dir, name));
      if (!line) fail(en ? `Error: no anchor "${name}" in ${dir}` : `错误: ${dir} 里没有名为 ${name} 的锚点`);
      lines.push({ name, line, history: readHistory(checksFile(dir, name)) });
    } catch (e) {
      if (options.name) fail(`${en ? 'Error' : '错误'}: ${e.message}`);
      console.error(`⚠ ${e.message}`);
    }
  }
  let md;
  if (options.name) md = renderLine(lines[0].line, lines[0].history, { last });
  else {
    md = ['# 锚点列表 / Anchors', '', '| 名称 / name | 模型 / model | 档位 / level | 锚点数 / anchors | 难题 / hard | 检查次数 / checks | 最近检查 / last check | 最近结论 / last verdict |', '|---|---|---|---|---|---|---|---|',
      ...lines.map(({ name, line, history }) => {
        const a = currentAnchor(line);
        const h = history[history.length - 1];
        return `| ${name} | ${a.params.model} | ${a.params.level} | ${line.anchors.length} | ${ofN(a.summary.hard)} | ${history.length} | ${h ? when(h.at) : '-'} | ${h ? LABEL[h.verdict] : '-'} |`;
      }), ''].join('\n');
  }
  if (options.html) saveHtml(options.html, md, `ccfp baseline${options.name ? ` · ${options.name}` : ''}`, null, en);
  if (options.json) {
    console.log(JSON.stringify({
      tool: 'ccfingerprint', kind: 'baseline-show', dir,
      lines: lines.map(({ name, line, history }) => ({ name, anchors: line.anchors.map(({ rounds, ...a }) => a), checks: history.slice(-last).map(({ rounds, ...h }) => h) }))
    }, null, 2));
  } else console.log(md);
  return lines;
}
