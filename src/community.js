import { buildTasks, IQ_LEVELS } from './iq.js';
import { exactStratified, pool, comparePooled, verdictOf, windowSizes, isHard, median, LIMITS } from './stats.js';

// The community baseline answers what one machine cannot: did the official side change for everybody, or is it only
// my line? People who want to post one round of per-task pass / token numbers as a comment in a GitHub discussion
// (opt-in, previewed first); a scheduled workflow (.github/workflows/community-baseline.yml) runs aggregate() over
// the comments and publishes community.json on the community-data branch; clients download that one file.
// Comments are untrusted input: parseSubmission() is the only way in, on both sides.

export const MARKER = '<!-- ccfp-community v1 -->';
export const RULES = {
  window_days: 28, // reference window for "your line vs the official submissions"
  history_days: 90, // per-day rows kept, and the span searched for a change on the official side
  min_accounts: 5, // distinct accounts before a group makes any claim
  min_rounds: 10,
  max_share: 1 / 3, // of the window's rounds that one account may contribute
  min_account_age_days: 30,
  max_lag_hours: 48, // a run may be posted at most this long after it was made
  max_edit_hours: 1, // a comment edited later than this no longer counts (history must not be rewritten)
  max_groups_per_account_day: 6,
  outlier_p: 1e-3,
  recent_min_accounts: 3
};

const PROTOCOLS = ['openai', 'responses', 'anthropic', 'gemini'];
const KEYS = ['v', 'ccfp', 'gen', 'at', 'model', 'protocol', 'effort', 'level', 'lang', 'route', 'returned', 'seed', 'tasks', 'errors'];
const isInt = (x, lo, hi) => Number.isInteger(x) && x >= lo && x <= hi;

const idCache = new Map();
export function taskIdsOf(level) {
  if (!idCache.has(level)) idCache.set(level, buildTasks(1, level).map((t) => t.id));
  return idCache.get(level);
}

export const groupKey = (e) => [e.model, e.protocol, e.effort, e.level, e.lang, e.gen].join('|');

// ---------- client side: build the comment ----------

// `round`: { seed, tasks: { id: [pass, reasoning_tokens, completion_tokens] } } taken from one iq round.
export function buildSubmission({ ccfp, gen, at, model, protocol, effort, level, lang, route, returned, seed, tasks }) {
  const errors = Object.values(tasks).filter((t) => t[0] == null).length;
  const payload = { v: 1, ccfp, gen, at, model, protocol, effort, level, lang, route, ...(route === 'official' && returned ? { returned } : {}), seed, tasks, errors };
  const head = `**ccfp community baseline** · ${model} · ${protocol} · effort ${effort} · ${level} · ${route}`;
  return { payload, body: `${MARKER}\n${head}\n\n\`\`\`json\n${JSON.stringify(payload)}\n\`\`\`\n` };
}

// ---------- both sides: strict parser (the workflow feeds it untrusted comment bodies) ----------

export function parseSubmission(body, taskIds = taskIdsOf) {
  const bad = (reason) => ({ ok: false, reason });
  if (typeof body !== 'string' || body.length > 8000) return bad('size');
  const at = body.indexOf(MARKER);
  if (at < 0) return bad('no-marker');
  const rest = body.slice(at + MARKER.length);
  const open = rest.indexOf('```json');
  if (open < 0) return bad('no-block');
  const start = rest.indexOf('\n', open);
  const end = start < 0 ? -1 : rest.indexOf('\n```', start);
  if (start < 0 || end < 0) return bad('no-block');
  const text = rest.slice(start + 1, end);
  if (text.length > 6000) return bad('size');
  let p;
  try {
    p = JSON.parse(text);
  } catch {
    return bad('json');
  }
  if (!p || typeof p !== 'object' || Array.isArray(p)) return bad('shape');
  if (Object.keys(p).some((k) => !KEYS.includes(k))) return bad('unknown-key');
  if (p.v !== 1) return bad('version');
  if (typeof p.ccfp !== 'string' || !/^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(p.ccfp)) return bad('ccfp');
  if (typeof p.gen !== 'string' || !GENERATOR.test(p.gen)) return bad('gen');
  if (typeof p.at !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/.test(p.at) || !Number.isFinite(Date.parse(p.at))) return bad('at');
  if (typeof p.model !== 'string' || !MODEL.test(p.model)) return bad('model');
  if (!PROTOCOLS.includes(p.protocol)) return bad('protocol');
  if (typeof p.effort !== 'string' || !EFFORT.test(p.effort)) return bad('effort');
  if (!IQ_LEVELS.includes(p.level)) return bad('level');
  if (p.lang !== 'zh' && p.lang !== 'en') return bad('lang');
  if (p.route !== 'official' && p.route !== 'other') return bad('route');
  if (p.returned !== undefined && (p.route !== 'official' || typeof p.returned !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,63}$/.test(p.returned))) return bad('returned');
  if (!isInt(p.seed, 1, 2 ** 31)) return bad('seed');
  if (!p.tasks || typeof p.tasks !== 'object' || Array.isArray(p.tasks)) return bad('tasks');
  const ids = taskIds(p.level);
  const got = Object.keys(p.tasks);
  if (got.length !== ids.length || ids.some((id) => !Object.hasOwn(p.tasks, id))) return bad('task-ids');
  let errors = 0;
  for (const id of ids) {
    const t = p.tasks[id];
    if (!Array.isArray(t) || t.length !== 3) return bad('task');
    if (t[0] !== 0 && t[0] !== 1 && t[0] !== null) return bad('task');
    if (t[0] === null) errors++;
    for (const x of [t[1], t[2]]) if (x !== null && !isInt(x, 0, 2000000)) return bad('task');
  }
  if (p.errors !== errors) return bad('errors');
  if (errors > Math.floor(ids.length * 0.2)) return bad('too-many-errors');
  // a clean copy with a fixed key order: nothing else from the comment travels further
  const entry = { v: 1, ccfp: p.ccfp, gen: p.gen, at: p.at, model: p.model, protocol: p.protocol, effort: p.effort, level: p.level, lang: p.lang, route: p.route, returned: p.returned ?? null, seed: p.seed, tasks: Object.fromEntries(ids.map((id) => [id, [...p.tasks[id]]])), errors };
  return { ok: true, entry };
}

// ---------- workflow side: comments -> community.json ----------

const DAY = 86400000;
const day = (ms) => new Date(ms).toISOString().slice(0, 10);

// comments: [{ body, createdAt, lastEditedAt, isMinimized, author: { __typename, login, createdAt } }] (GraphQL nodes, untrusted)
// now: Date.now() of the run; only its UTC date enters the output, so reruns on one day give the same bytes.
export function aggregate(comments, { taskIds = taskIdsOf, now, submit = null, rules = RULES }) {
  const today = day(now);
  const rejected = {};
  const reject = (r) => { rejected[r] = (rejected[r] || 0) + 1; };
  const accepted = [];
  for (const c of comments) {
    if (!c || typeof c.body !== 'string' || !c.body.includes(MARKER)) continue; // ordinary discussion, not a submission
    if (c.isMinimized) { reject('hidden'); continue; }
    const a = c.author;
    if (!a || a.__typename !== 'User' || typeof a.login !== 'string') { reject('author'); continue; }
    const created = Date.parse(c.createdAt);
    const born = Date.parse(a.createdAt);
    if (!Number.isFinite(created) || !Number.isFinite(born)) { reject('author'); continue; }
    if (created - born < rules.min_account_age_days * DAY) { reject('new-account'); continue; }
    if (c.lastEditedAt && !(Date.parse(c.lastEditedAt) - created <= rules.max_edit_hours * 3600000)) { reject('edited'); continue; }
    const r = parseSubmission(c.body, taskIds);
    if (!r.ok) { reject(r.reason); continue; }
    const ran = Date.parse(r.entry.at);
    if (ran > created + 10 * 60000 || created - ran > rules.max_lag_hours * 3600000) { reject('time'); continue; }
    accepted.push({ ...r.entry, login: a.login.toLowerCase(), created, d: day(created), key: groupKey(r.entry) });
  }
  accepted.sort((x, y) => x.created - y.created || (x.login < y.login ? -1 : 1));
  // the same run posted by several accounts: keep the earliest
  const seen = new Set();
  let entries = accepted.filter((e) => {
    const sig = `${e.key}|${e.seed}|${JSON.stringify(e.tasks)}`;
    if (seen.has(sig)) { reject('duplicate'); return false; }
    seen.add(sig);
    return true;
  });
  // one entry per account, group and UTC day (the latest); at most N groups per account and day
  const latest = new Map();
  for (const e of entries) {
    const k = `${e.login}|${e.d}|${e.key}`;
    if (latest.has(k)) reject('same-day');
    latest.set(k, e);
  }
  const perDay = new Map();
  entries = [...latest.values()].sort((x, y) => x.created - y.created).filter((e) => {
    const k = `${e.login}|${e.d}`;
    perDay.set(k, (perDay.get(k) || 0) + 1);
    if (perDay.get(k) > rules.max_groups_per_account_day) { reject('too-many-groups'); return false; }
    return true;
  });
  const cutoff = now - rules.history_days * DAY;
  entries = entries.filter((e) => e.created >= cutoff && e.d <= today);

  const byKey = new Map();
  for (const e of entries) byKey.set(e.key, [...(byKey.get(e.key) || []), e]);
  const groups = [];
  for (const [key, list] of [...byKey.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    const f = list[0];
    const ids = taskIds(f.level);
    groups.push({
      key, model: f.model, protocol: f.protocol, effort: f.effort, level: f.level, lang: f.lang, gen: f.gen,
      official: officialStats(list.filter((e) => e.route === 'official'), ids, now, rules),
      other: plainStats(list.filter((e) => e.route === 'other' && e.created >= now - rules.window_days * DAY), ids)
    });
  }
  return {
    schema: 1,
    tool: 'ccfingerprint',
    kind: 'community-baseline',
    as_of: today,
    data_through: entries.length ? new Date(Math.max(...entries.map((e) => e.created))).toISOString() : null,
    submit,
    rules,
    counts: { accepted: entries.length, rejected },
    groups
  };
}

const accountsOf = (list) => new Set(list.map((e) => e.login)).size;
function hardOf(list, ids) {
  let pass = 0;
  let n = 0;
  for (const e of list) for (const id of ids) if (isHard(id) && e.tasks[id][0] != null) { n++; pass += e.tasks[id][0]; }
  return [pass, n];
}
const plainStats = (list, ids) => ({ accounts: accountsOf(list), rounds: list.length, hard: hardOf(list, ids) });
const strataOf = (ref, win, ids) => ids.map((id) => {
  const s = { n1: 0, x1: 0, n2: 0, x2: 0 };
  for (const e of ref) if (e.tasks[id][0] != null) { s.n1++; s.x1 += e.tasks[id][0]; }
  for (const e of win) if (e.tasks[id][0] != null) { s.n2++; s.x2 += e.tasks[id][0]; }
  return s;
});
const med = (xs) => { const m = median(xs); return m == null ? null : Math.round(m); };

function officialStats(all, ids, now, rules) {
  const inWindow = all.filter((e) => e.created >= now - rules.window_days * DAY);
  // 1. no account may supply more than max_share of the window: keep each account's latest c rounds
  const per = new Map();
  for (const e of inWindow) per.set(e.login, [...(per.get(e.login) || []), e]);
  let cap = Math.max(0, ...[...per.values()].map((l) => l.length));
  const total = (c) => [...per.values()].reduce((a, l) => a + Math.min(l.length, c), 0);
  while (cap > 1 && [...per.values()].some((l) => Math.min(l.length, cap) > rules.max_share * total(cap))) cap--;
  let kept = [...per.values()].flatMap((l) => l.slice(-cap));
  // 2. drop accounts whose numbers do not fit the others (two-sided exact test). One at a time, the worst first,
  //    so that one bad account cannot make the honest ones look odd; at most a third of the accounts. If accounts
  //    still disagree after that, the group is not one population and makes no claim.
  let excluded = 0;
  let inconsistent = false;
  if (per.size >= rules.min_accounts) {
    const maxOut = Math.floor(per.size / 3);
    for (;;) {
      let worst = null;
      for (const login of new Set(kept.map((e) => e.login))) {
        const mine = kept.filter((e) => e.login === login);
        const rest = kept.filter((e) => e.login !== login);
        const p = 2 * Math.min(exactStratified(strataOf(rest, mine, ids)).p, exactStratified(strataOf(mine, rest, ids)).p);
        if (!worst || p < worst.p || (p === worst.p && login < worst.login)) worst = { login, p };
      }
      if (!worst || worst.p >= rules.outlier_p) break;
      if (excluded >= maxOut) { inconsistent = true; break; }
      excluded++;
      kept = kept.filter((e) => e.login !== worst.login);
      all = all.filter((e) => e.login !== worst.login);
    }
  }
  kept.sort((x, y) => x.created - y.created);
  const accounts = accountsOf(kept);
  const ok = !inconsistent && accounts >= rules.min_accounts && kept.length >= rules.min_rounds;
  const tasks = Object.fromEntries(ids.map((id) => {
    const vals = kept.map((e) => e.tasks[id]).filter((t) => t[0] != null);
    return [id, { n: vals.length, pass: vals.reduce((a, t) => a + t[0], 0), rt: vals.map((t) => t[1]).filter((x) => x != null), ct: vals.map((t) => t[2]).filter((x) => x != null) }];
  }));
  const seenModels = new Map(); // not a plain object: the value comes from a comment ("constructor" …)
  for (const e of kept) if (e.returned) seenModels.set(e.returned, (seenModels.get(e.returned) || 0) + 1);
  const returned = Object.fromEntries([...seenModels].sort((x, y) => (x[0] < y[0] ? -1 : 1)));
  // per-day rows over the whole history span
  const dayMap = new Map();
  for (const e of all) dayMap.set(e.d, [...(dayMap.get(e.d) || []), e]);
  const dayKeys = [...dayMap.keys()].sort();
  const days = dayKeys.map((d) => {
    const l = dayMap.get(d);
    const metric = (i) => med(l.flatMap((e) => ids.filter(isHard).map((id) => e.tasks[id][i])).filter((x) => x != null));
    return { d, accounts: accountsOf(l), rounds: l.length, hard: hardOf(l, ids), rt: metric(1), ct: metric(2) };
  });
  return {
    status: ok ? 'ok' : inconsistent ? 'inconsistent' : 'insufficient',
    accounts, rounds: kept.length, excluded_accounts: excluded,
    window: [day(now - (rules.window_days - 1) * DAY), day(now)],
    hard: hardOf(kept, ids),
    ...(ok ? { tasks, returned } : {}),
    days,
    change: ok ? officialChange(dayKeys.map((d) => dayMap.get(d)), dayKeys, ids, rules) : { verdict: 'insufficient' }
  };
}

// Did the official side change? Each UTC day with data is one "check"; the most recent k days are compared
// with all earlier days in the history span (the anchor scan without an anchor). A window only counts when both
// sides have enough accounts and no single account supplies more than half of the recent rounds.
function officialChange(dayLists, dayKeys, ids, rules) {
  const t = dayLists.length;
  let best = { verdict: 'normal' };
  let bestLevel = 0;
  for (const k of windowSizes(t)) {
    if (k === t) continue; // nothing earlier to compare with
    const recent = dayLists.slice(t - k).flat();
    const earlier = dayLists.slice(0, t - k).flat();
    const logins = [...new Set(recent.map((e) => e.login))];
    const topShare = Math.max(...logins.map((a) => recent.filter((e) => e.login === a).length)) / recent.length;
    if (logins.length < rules.recent_min_accounts || topShare > 0.5 || accountsOf(earlier) < rules.min_accounts || earlier.length < rules.min_rounds) continue;
    const row = { k, ...comparePooled(pool(earlier), pool(recent)) };
    const v = verdictOf([row]);
    if (v.level > bestLevel) {
      bestLevel = v.level;
      const why = v.reasons[0];
      best = { verdict: v.verdict, kind: why.kind, p: why.p, ratio: why.ratio ?? null, since: dayKeys[t - k], recent: { days: k, accounts: logins.length, hard: hardOf(recent, ids) }, earlier: { accounts: accountsOf(earlier), hard: hardOf(earlier, ids) } };
    }
  }
  return best;
}

// ---------- client side: my recent rounds vs the group's official reference ----------

// group: one entry of community.json `groups`; rounds: my rounds { tasks: { id: [pass, rt, ct] } } (latest check,
// or every check of the last 7 days). Returns { outcome, ... }:
//   'no-group' | 'insufficient' | 'inconsistent' | 'official-changed' | 'your-line' | 'consistent'
export function compareWithCommunity(group, rounds, limits = LIMITS) {
  if (!group) return { outcome: 'no-group' };
  const off = group.official;
  if (off.status !== 'ok') return { outcome: off.status, accounts: off.accounts, rounds: off.rounds };
  const ref = Object.fromEntries(Object.entries(off.tasks).map(([id, s]) => [id, { n: s.n, x: s.pass, rt: s.rt, ct: s.ct }]));
  const row = { k: rounds.length, ...comparePooled(ref, pool(rounds)) };
  const mine = verdictOf([row], limits);
  const changed = off.change?.verdict === 'suspect' || off.change?.verdict === 'confirmed';
  const outcome = changed ? 'official-changed' : mine.level ? 'your-line' : 'consistent';
  return { outcome, mine: mine.verdict, row, change: off.change, accounts: off.accounts, rounds: off.rounds };
}

// ---------- client side: the published file comes from the network, possibly through a mirror ----------

const count = (x) => isInt(x, 0, 1e7);
const pair = (x) => Array.isArray(x) && x.length === 2 && x.every(count) && x[0] <= x[1];
const isDay = (x) => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x);
const tokenList = (xs) => Array.isArray(xs) && xs.length <= 20000 && xs.every((x) => isInt(x, 0, 2000000));
const MODEL = /^[a-z0-9][a-z0-9.-]{1,47}$/;
const EFFORT = /^(default|[a-z]{2,10}|budget-\d{3,6})$/;
const GENERATOR = /^\d{1,3}\.[0-9a-f]{12}$/;
const THREAD = /^https:\/\/github\.com\/HoneyMeta\/ccfingerprint\/discussions\/\d+$/;

function validGroup(g) {
  if (!MODEL.test(g.model) || !PROTOCOLS.includes(g.protocol) || !EFFORT.test(g.effort) || !IQ_LEVELS.includes(g.level) || !['zh', 'en'].includes(g.lang) || !GENERATOR.test(g.gen)) return false;
  const { official: o, other } = g;
  if (g.key !== groupKey(g) || !count(other.accounts) || !count(other.rounds) || !pair(other.hard)) return false;
  if (!['ok', 'insufficient', 'inconsistent'].includes(o.status) || !count(o.accounts) || !count(o.rounds) || !pair(o.hard)) return false;
  if (o.status !== 'ok') return true;
  if (!Object.entries(o.tasks).every(([id, t]) => /^[a-z]+-L[123](-\d+)?$/.test(id) && pair([t.pass, t.n]) && tokenList(t.rt) && tokenList(t.ct))) return false;
  const c = o.change;
  if (c.verdict === 'normal' || c.verdict === 'insufficient') return true;
  return ['suspect', 'confirmed'].includes(c.verdict) && ['accuracy', 'tokens'].includes(c.kind) && Number.isFinite(c.p) && (c.kind !== 'tokens' || Number.isFinite(c.ratio))
    && isDay(c.since) && count(c.recent.accounts) && pair(c.recent.hard) && pair(c.earlier.hard);
}

// Returns the file reduced to what the client uses, without the groups that do not fit; null when it is not the file.
export function validateCommunity(data) {
  if (!data || data.schema !== 1 || data.kind !== 'community-baseline' || !Array.isArray(data.groups)) return null;
  const s = data.submit;
  const ok = (g) => {
    try {
      return validGroup(g);
    } catch {
      return false;
    }
  };
  return {
    schema: 1,
    kind: 'community-baseline',
    as_of: isDay(data.as_of) ? data.as_of : null,
    submit: s && isInt(s.number, 1, 1e7) && /^[A-Za-z0-9_=-]{4,64}$/.test(s.id) && THREAD.test(s.url) ? { number: s.number, id: s.id, url: s.url } : null,
    groups: data.groups.filter(ok)
  };
}
