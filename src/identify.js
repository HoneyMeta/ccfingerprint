import { generateChallenges, parseNumbers } from 'lmfpd-sdk';
import { loadDataset } from './init.js';
import { claimFor, nearModels } from './library.js';
import { endpointUrl } from './probe.js';
import { callStream } from './stream.js';
import { expectedIdFormat, findIdentity, sameModel } from './verify.js';

// `ccfp identify`: which model is behind an endpoint? Ask it three times for about 300 numbers "off the top of its
// head", and compare its habits (favourite numbers, order) with a library of known models. See src/library.js.
//
// One round can be wrong: on the 182 published test sets of known models, the best candidate reached 75% in 170 sets and
// was another model in 8 of them, 3 times from another vendor. So a round that points elsewhere is repeated with new
// prompts, and a swap is reported only when two rounds point to the same other model (or the endpoint itself names it).

export const SURE = 0.75;
export const MAX_ROUNDS = 3;
const TOP = 8;
// Official Grok 4.7 adds about 1,070 input tokens of its own, so only more than that is worth a note.
const EXTRA_INPUT = 1500;

export const minimumNumbers = (n) => Math.max(80, Math.ceil(n * 0.55));
export const numbersOf = (sample) => parseNumbers(sample.answer || '').slice(0, sample.expected_count);

// ---------- one round ----------

// A check looks at its rounds again after each new one; the scorer needs up to a second per round.
const analysed = new WeakMap();
function analyse(samples, valid, library) {
  const seen = analysed.get(samples);
  if (seen?.library === library) return seen.analysis;
  const analysis = library.analyze(valid.slice(0, 3).map((s) => ({ text: numbersOf(s).join(', '), expected_count: s.expected_count })));
  analysed.set(samples, { library, analysis });
  return analysis;
}

export function scoreRound(samples, library, claim) {
  const valid = samples.filter((s) => numbersOf(s).length >= minimumNumbers(s.expected_count));
  const none = { valid: valid.length, ranking: [], top: null, kind: 'unclear' };
  if (!valid.length) return { ...none, reason: 'incomplete' };
  const a = analyse(samples, valid, library);
  if (a.decision === 'not_model') return { ...none, reason: 'program' };
  if (a.decision !== 'scored' || a.results[0]?.probability == null) {
    return { ...none, reason: 'incomplete', ranking: (a.results || []).slice(0, TOP).map((r) => ({ model: r.model, name: r.display_name, family: r.family_name, p: null })) };
  }
  const all = a.results.map((r) => ({ model: r.model, name: r.display_name, family: r.family_name, p: r.probability }));
  const sum = (ids) => all.filter((r) => ids.includes(r.model)).reduce((t, r) => t + r.p, 0);
  const top = all[0];
  const mine = claim?.known ? claim.entries : [];
  const near = claim?.known ? claim.near : [];
  const out = { valid: valid.length, top, ranking: all.slice(0, TOP), claimed: mine.length ? sum(mine) : null, all: Object.fromEntries(all.filter((r) => r.p >= 0.0005).map((r) => [r.model, Number(r.p.toFixed(4))])) };
  if (mine.includes(top.model) && sum(mine) >= SURE) return { ...out, kind: 'match' };
  if ([...mine, ...near].includes(top.model)) return sum([...mine, ...near]) >= SURE ? { ...out, kind: 'near' } : { ...out, kind: 'unclear', reason: 'low' };
  const group = [top.model, ...nearModels(top.model, library.models)].filter((id) => !mine.includes(id) && !near.includes(id));
  return sum(group) >= SURE ? { ...out, kind: 'other', group } : { ...out, kind: 'unclear', reason: 'low' };
}

// ---------- several rounds ----------

export function conclude(rounds, { claim, admitted = [] } = {}) {
  const count = (kind) => rounds.filter((r) => r.kind === kind).length;
  const others = rounds.filter((r) => r.kind === 'other');
  const votes = { rounds: rounds.length, match: count('match'), near: count('near'), other: others.length, unclear: count('unclear') };
  const best = others.map((r) => ({ round: r, n: others.filter((o) => o.group.includes(r.top.model)).length })).sort((a, b) => b.n - a.n)[0];
  const suspect = best ? { model: best.round.top.model, name: best.round.top.name, family: best.round.top.family, rounds: best.n } : null;
  if (!claim?.known) {
    if (count('other')) return { verdict: 'named', suspect, votes };
    return { verdict: 'unclear', reason: rounds.at(-1)?.reason || 'low', suspect: null, votes };
  }
  // the endpoint itself says it is the model the fingerprint points to: no need to ask again
  if (suspect && (suspect.rounds >= 2 || best.round.group.some((id) => admitted.includes(id)))) return { verdict: 'mismatch', suspect, votes };
  if (votes.match >= 2 || (votes.match && !votes.other)) return { verdict: 'match', suspect, votes };
  if (votes.near + votes.match >= 2 || (votes.near && !votes.other)) return { verdict: 'near', suspect, votes };
  if (others.length) return { verdict: 'unclear', reason: rounds.length > 1 ? 'split' : 'single', suspect, votes };
  return { verdict: 'unclear', reason: rounds.at(-1)?.reason || 'low', suspect: null, votes };
}

// Mean probability over the rounds that were scored; one round is just that round.
export function meanRanking(rounds, models) {
  const scored = rounds.filter((r) => r.all);
  if (!scored.length) return rounds.find((r) => r.ranking?.length)?.ranking || [];
  const by = new Map(models.map((m) => [m.id, m]));
  const total = {};
  for (const r of scored) for (const [id, p] of Object.entries(r.all)) total[id] = (total[id] || 0) + p / scored.length;
  return Object.entries(total).sort((a, b) => b[1] - a[1]).slice(0, TOP)
    .map(([id, p]) => ({ model: id, name: by.get(id)?.name || id, family: by.get(id)?.family_name || '', p }));
}

// ---------- what the interface itself says ----------

const wide = /[\u0e00-\u0e7f\u1100-\u11ff\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\uff00-\uffef]/g;
const mostTokens = (text) => {
  const w = (text.match(wide) || []).length;
  return 1.3 * w + 0.5 * (text.length - w) + 30;
};
const squash = (id) => String(id || '').toLowerCase().replace(/^.*\//, '').replace(/[^a-z0-9]/g, '');
const median = (list) => (list.length ? [...list].sort((a, b) => a - b)[Math.floor((list.length - 1) / 2)] : null);

// [{ id, status: ok | bad | note | none, zh, en }] from the metadata of the same requests, plus the library entries
// the returned `model` names (`admitted`) when that is not the model that was ordered.
export function readSignals({ samples, protocol, model, claim, library, dataset = loadDataset() }) {
  const metas = samples.map((s) => s.meta || {}).filter((m) => !m.error);
  if (!metas.length) return { signals: [], returned: [], admitted: [] };
  const signals = [];
  const add = (id, status, zh, en) => signals.push({ id, status, zh, en });
  const ordered = claim?.id || model;
  const returned = [...new Set(metas.map((m) => m.model).filter(Boolean))];
  const foreign = returned.filter((name) => {
    if (squash(model) === squash(name)) return false;
    const c = claimFor(name, library.models);
    if (c.known && claim?.known) return !c.entries.some((id) => claim.entries.includes(id) || claim.near.includes(id));
    return !sameModel(ordered, name, dataset);
  });
  const admitted = foreign.flatMap((name) => claimFor(name, library.models).entries);
  if (!returned.length) add('model', 'none', '接口没有返回模型名', 'the endpoint returns no model name');
  else if (foreign.length) add('model', 'bad', `接口返回的模型名是 ${foreign.join('、')}，不是 ${ordered}`, `the endpoint answers as ${foreign.join(', ')}, not ${ordered}`);
  else add('model', 'ok', `接口返回的模型名是 ${returned.join('、')}（中转可以照抄请求，只能算弱证据）`, `the endpoint answers as ${returned.join(', ')} (a relay can echo the request, so this is weak evidence)`);

  const identity = findIdentity(ordered, dataset);
  const format = expectedIdFormat(protocol, identity);
  const ids = metas.map((m) => m.id).filter(Boolean);
  if (format && ids.length) {
    const odd = ids.filter((id) => !format.re.test(String(id))).length;
    if (odd) add('id', 'note', `响应编号不是官方格式（${format.desc}），中转可能转换过协议`, `response ids are not in the official format (${format.desc}): the relay probably converts from another API`);
    else add('id', 'ok', `响应编号是官方格式（${format.desc}）`, `response ids are in the official format (${format.desc})`);
  }
  if (metas.some((m) => m.think) && /^(Claude|GPT|Gemini)/.test(identity?.label || '')) {
    add('think', 'bad', `回复里露出 <think> 标签，${identity.label} 不会这样，像开源模型`, `replies contain <think> tags, which ${identity.label} never writes; open models do`);
  }
  const extra = samples.filter((s) => Number.isFinite(s.meta?.prompt_tokens)).map((s) => Math.round(s.meta.prompt_tokens - mostTokens(s.prompt)));
  if (extra.length && Math.min(...extra) > EXTRA_INPUT) {
    const n = Math.round(Math.min(...extra) / 100) * 100;
    add('input', 'note', `每次请求多出约 ${n} 个输入 Token：线路自己加了提示词（Codex、Claude Code 类账号常见），可能影响判别`, `about ${n} extra input tokens per request: the line adds a prompt of its own (common for Codex or Claude Code accounts), which can influence the result`);
  }
  return { signals, returned, admitted };
}

function evidenceOf(verdict, signals) {
  const bad = signals.some((s) => s.status === 'bad');
  if (verdict === 'mismatch') return bad ? 'both' : 'fingerprint';
  if (verdict === 'match' || verdict === 'near') return bad ? 'conflict' : signals.some((s) => s.status === 'ok') ? 'both' : 'fingerprint';
  return bad ? 'interface' : 'none';
}

// ---------- a whole check ----------

const round4 = (x) => (x == null ? null : Number(x.toFixed(4)));

// Turn the collected rounds into the report. Also used to score a saved report or pasted replies again.
export function buildReport({ rounds, model, expect, api = null, library, lang = 'zh', source = 'api', generatedAt = new Date().toISOString(), error = null }) {
  const claim = model || expect ? claimFor(expect || model, library.models) : null;
  const scored = rounds.map((r) => ({ samples: r.samples, ...scoreRound(r.samples, library, claim) }));
  const samples = rounds.flatMap((r) => r.samples);
  const { signals, returned, admitted } = api
    ? readSignals({ samples, protocol: api.protocol, model, claim, library })
    : { signals: [], returned: [], admitted: [] };
  const result = error && !scored.some((r) => r.valid)
    ? { verdict: 'failed', suspect: null, votes: { rounds: scored.length, match: 0, near: 0, other: 0, unclear: scored.length } }
    : conclude(scored, { claim, admitted });
  const ranking = meanRanking(scored, library.models).map((r) => ({ ...r, p: round4(r.p) }));
  const metas = samples.map((s) => s.meta || {});
  const total = (key) => {
    const list = metas.map((m) => m[key]).filter(Number.isFinite);
    return list.length ? list.reduce((a, b) => a + b, 0) : null;
  };
  return {
    tool: 'ccfingerprint',
    kind: 'identify',
    source,
    lang,
    generated_at: generatedAt,
    api,
    claim,
    library: { source: 'Dubias (https://github.com/Ikaleio/dubias, MIT)', built_at: library.built_at, models: library.models.length },
    ...result,
    evidence: evidenceOf(result.verdict, signals),
    ranking,
    signals,
    returned_models: returned,
    usage: {
      requests: samples.reduce((n, s) => n + (s.asked || 1), 0),
      input: total('prompt_tokens'),
      output: total('completion_tokens'),
      reasoning: total('reasoning_tokens'),
      first_byte_ms: median(metas.map((m) => m.first_byte_ms).filter(Number.isFinite))
    },
    ...(error ? { error } : {}),
    rounds: scored.map(({ all, group, claimed, ...r }) => ({ ...r, ...(all ? { claimed: round4(claimed), top: { ...r.top, p: round4(r.top.p) }, ranking: r.ranking.map((x) => ({ ...x, p: round4(x.p) })) } : {}) }))
  };
}

export function rescore(report, library) {
  return buildReport({
    rounds: report.rounds.map((r) => ({ samples: r.samples })),
    model: report.api?.model || report.claim?.id,
    expect: report.claim?.id,
    api: report.api,
    library,
    lang: report.lang,
    source: report.source,
    generatedAt: report.generated_at,
    error: report.error || null
  });
}

// params: baseUrl, model, apiKey, protocol, expect, extra (reasoning effort …), maxTokens, timeoutMs, retries, concurrency,
// stream, rounds. `onProgress({ round, rounds, samples: [{ count, expected, state }] })` is called as numbers arrive.
export async function runIdentify(params, { library, onProgress = () => {}, signal, fetchImpl, challenges = generateChallenges } = {}) {
  const { baseUrl, model, apiKey, auth, protocol = 'openai', expect, extra, reasoningEffort = null, retries, concurrency = 3, stream = true, lang = 'zh', anyway = false } = params;
  const most = Math.min(MAX_ROUNDS, Math.max(1, params.rounds || MAX_ROUNDS));
  const url = endpointUrl(protocol, baseUrl, model);
  const claim = claimFor(expect || model, library.models);
  let endpoint = url;
  try {
    const u = new URL(url);
    endpoint = `${u.origin}${u.pathname}`; // never keep query strings (some relays put keys there)
  } catch { /* keep as given */ }
  const api = { protocol, endpoint, model, reasoning_effort: reasoningEffort };
  const base = { model, expect, api, library, lang };
  if (!claim.known && !anyway) return { ...buildReport({ ...base, rounds: [] }), verdict: 'unsupported' };

  const ask = async (challenge, show) => {
    const { answer, meta } = await callStream({
      protocol, url, apiKey, auth, model, prompt: challenge.prompt, extra, stream, retries, fetchImpl, signal,
      maxTokens: params.maxTokens || (protocol === 'anthropic' ? 8192 : undefined),
      timeoutMs: params.timeoutMs || 300000,
      wait: params.wait,
      onText: (text) => {
        const count = parseNumbers(text.replace(/\d+$/, '')).length;
        show({ count: Math.min(count, challenge.expected_count), state: 'writing' });
        return count < challenge.expected_count + 40; // some models never stop
      }
    });
    const sample = { prompt: challenge.prompt, expected_count: challenge.expected_count, answer, meta };
    sample.count = numbersOf(sample).length;
    return sample;
  };

  const rounds = [];
  let error = null;
  for (let n = 1; n <= most && !signal?.aborted; n++) {
    const set = challenges(3);
    const state = set.map((c) => ({ count: 0, expected: c.expected_count, state: 'waiting' }));
    const tell = () => onProgress({ round: n, rounds: most, samples: state.map((s) => ({ ...s })) });
    tell();
    const samples = new Array(3);
    let next = 0;
    const worker = async () => {
      while (next < 3 && !signal?.aborted) {
        const i = next++;
        const show = (s) => { Object.assign(state[i], s); tell(); };
        show({ state: 'asked' });
        let s = await ask(set[i], show);
        // a refusal or a reply cut short: once more with another prompt
        if (!s.meta.error && s.count < minimumNumbers(s.expected_count) && !signal?.aborted) {
          const [again] = challenges(1);
          show({ count: 0, expected: again.expected_count, state: 'asked' });
          s = { ...(await ask(again, show)), asked: 2 };
        }
        samples[i] = s;
        show({ count: s.count, state: s.count >= minimumNumbers(s.expected_count) ? 'done' : 'failed' });
      }
    };
    await Promise.all(Array.from({ length: Math.max(1, Math.min(3, concurrency)) }, worker));
    const got = samples.filter(Boolean);
    if (got.length) rounds.push({ samples: got });
    if (got.length && got.every((s) => s.meta.error)) {
      error = got[0].meta.error;
      break; // the endpoint is down: more prompts will not help
    }
    if (conclusive(buildReport({ ...base, rounds }))) break;
  }
  if (signal?.aborted) return { ...buildReport({ ...base, rounds }), verdict: 'cancelled' };
  return buildReport({ ...base, rounds, error });
}

const conclusive = (r) => r.verdict !== 'unclear' && r.verdict !== 'failed';
