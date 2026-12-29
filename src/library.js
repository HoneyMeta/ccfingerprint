import { loadDetector } from 'lmfpd-sdk';
import { loadVendorChanges } from './vendor-changes.js';

// The reference library of `ccfp identify`: how the known models list "random" numbers. Both the library and the scoring
// come from Dubias (https://github.com/Ikaleio/dubias, MIT) through its SDK; ccfp only reads the public files. The data
// (about 7.5 MB) is downloaded on first use, cached, and checked for a newer version once a day.

// A rising and falling sequence passes the "written by a language model" check, so the scorer lists every model it knows.
const ZIGZAG = Array.from({ length: 300 }, (_, i) => (i % 2 ? 200 + ((i * 37) % 150) : 1 + ((i * 53) % 150))).join(', ');

export async function loadLibrary({ source, cache, load = loadDetector } = {}) {
  let detector;
  try {
    detector = await load({ ...(source ? { source } : {}), ...(cache ? { cache } : {}) });
  } catch (e) {
    throw new Error(`参考库加载失败：${e.message}。首次使用需要联网下载约 7.5 MB；也可以用 --library <网址或本机目录> 指定来源 / cannot load the reference library: ${e.message}. The first use downloads about 7.5 MB; --library <url or folder> sets another source`);
  }
  const probe = detector.analyze([{ text: ZIGZAG, expected_count: 300 }]);
  const models = probe.results.map((r) => ({ id: r.model, name: r.display_name, family: r.family, family_name: r.family_name }));
  if (!models.length) throw new Error('the reference library lists no models');
  return { built_at: detector.builtAt, models, analyze: (outputs) => detector.analyze(outputs) };
}

// Pairs the scorer cannot reliably separate, measured on the 182 published test sets of known models (2026-12-28):
// besides a model and its dated re-release, only these two were taken for each other.
const NEAR_PAIRS = [['glm-5.3-flash', 'glm-5.3-flashx'], ['gemini-3.7-flash', 'gemini-3.8-flash']];
const undated = (id) => id.replace(/-\d{4}$/, '');

export function nearModels(id, models) {
  return models.map((m) => m.id).filter((other) => other !== id
    && (undated(other) === undated(id) || NEAR_PAIRS.some((p) => p.includes(id) && p.includes(other))));
}

// "gpt-6-astra/6.1-sol" is one entry for two models that share their weights: the second name is gpt-6.1-sol.
function namesOf(m) {
  const [first, ...more] = m.name.toLowerCase().split('/');
  const prefix = first.replace(/\d.*$/, '');
  return [m.id.toLowerCase(), first, ...more.map((x) => (/^\d/.test(x) ? prefix + x : x))];
}

// The spellings of one model id, from literal to stripped: "anthropic/claude-opus-5-6-20261221[1m]" → … → "claude-opus-5.6".
function spellings(modelId) {
  const out = [];
  let id = String(modelId || '').trim().toLowerCase();
  const step = (next) => {
    id = next;
    if (id && !out.includes(id)) out.push(id);
  };
  step(id);
  step(id.replace(/^.*\//, '').replace(/^(?:[a-z-]+\.)*anthropic\./, ''));
  step(id.replace(/\[[^\]]*\]$/, '').replace(/[:@].*$/, '').replace(/-v\d+$/, (v) => (/^claude/.test(id) ? '' : v)));
  step(id.replace(/_/g, '-').replace(/-(\d)-(\d)(?=-|$)/, '-$1.$2'));
  step(id.replace(/-(?:latest|20\d{6}|20\d\d-\d\d-\d\d)$/, ''));
  step(id.replace(/-(?:no-?thinking|thinking|reasoning|minimal|low|medium|high|xhigh)$/, ''));
  if (/^(?:claude|gpt)-/.test(id)) step(id.replace(/-max$/, ''));
  return out;
}

// Which library entries count as "the model that was ordered"?
// entries: the model itself; routed: what the vendor officially serves under this id now; near: cannot be told apart.
export function claimFor(modelId, models, changes = loadVendorChanges()) {
  const find = (id) => {
    for (const s of spellings(id)) {
      const hit = models.find((m) => namesOf(m).includes(s));
      if (hit) return hit;
    }
    return null;
  };
  const names = spellings(modelId);
  const own = find(modelId);
  const change = changes.changes.find((c) => c.models.some((m) => names.includes(m.toLowerCase())));
  const to = change ? find(change.to) : null;
  const routed = to && to.id !== own?.id ? to : null;
  const hits = [own, routed].filter(Boolean);
  if (!hits.length) return { id: modelId, known: false, entries: [], near: [], routed: null };
  const entries = hits.map((m) => m.id);
  return {
    id: modelId,
    known: true,
    name: hits[0].name,
    entries,
    near: [...new Set(entries.flatMap((id) => nearModels(id, models)))].filter((id) => !entries.includes(id)),
    routed: routed ? { id: routed.id, date: change.date, source: change.source } : null
  };
}

let shared = null;
const FRESH_MS = 12 * 3600 * 1000;

// One library per process; the long-running web page and `--every` look for a newer one twice a day.
export async function getLibrary(options = {}) {
  const key = JSON.stringify([options.source || null, options.cache || null]);
  if (!shared || shared.key !== key || Date.now() - shared.at > FRESH_MS) {
    const previous = shared?.key === key ? shared : null;
    const entry = { key, at: Date.now(), library: loadLibrary(options) };
    shared = entry;
    entry.library.catch(() => { if (shared === entry) shared = previous; });
  }
  return shared.library;
}
