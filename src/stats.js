// Statistics for `ccfp baseline` and the community baseline. Everything here is pure: counts and numbers in,
// p-values, intervals and verdicts out.

// ---------- small numeric helpers ----------

const LF = [0];
export function lfact(n) {
  for (let i = LF.length; i <= n; i++) LF.push(LF[i - 1] + Math.log(i));
  return LF[n];
}
const lchoose = (n, k) => (k < 0 || k > n ? -Infinity : lfact(n) - lfact(k) - lfact(n - k));

// Standard normal lower tail (Abramowitz-Stegun 26.2.17 on |z|, absolute error < 7.5e-8).
export function pnorm(z) {
  if (!Number.isFinite(z)) return z > 0 ? 1 : 0;
  const x = Math.abs(z);
  const t = 1 / (1 + 0.2316419 * x);
  const d = 0.3989422804014327 * Math.exp(-x * x / 2);
  const q = d * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return z >= 0 ? 1 - q : q;
}

export const median = (xs) => {
  const v = xs.filter(Number.isFinite).sort((a, b) => a - b);
  if (!v.length) return null;
  const m = v.length >> 1;
  return v.length % 2 ? v[m] : (v[m - 1] + v[m]) / 2;
};

// ---------- accuracy: exact stratified test (one-sided: the window fails more than the reference) ----------
// strata: [{ n1, x1, n2, x2 }] = reference trials / passes, window trials / passes, one entry per task id.
// Under H0 (same pass probability inside every stratum) the failures that land in the window are
// hypergeometric per stratum; the sum over strata is their convolution. p = P(sum >= observed).
// Exact for any per-task pass rates and any sample sizes; strata with no failures (or no passes) drop out.
export function exactStratified(strata) {
  let obs = 0;
  let dist = [1];
  let mean = 0;
  let variance = 0;
  for (const s of strata) {
    const { n1, x1, n2, x2 } = s;
    if (!n1 || !n2) continue;
    const N = n1 + n2;
    const F = n1 - x1 + (n2 - x2); // failures in the stratum
    const f2 = n2 - x2; // failures in the window
    obs += f2;
    mean += (n2 * F) / N;
    if (N > 1) variance += (n1 * n2 * F * (N - F)) / (N * N * (N - 1));
    const lo = Math.max(0, n2 - (N - F));
    const hi = Math.min(F, n2);
    if (hi === lo) { // degenerate: shifts the sum by a constant
      if (lo) dist = new Array(lo).fill(0).concat(dist);
      continue;
    }
    const denom = lchoose(N, n2);
    const pmf = [];
    for (let j = lo; j <= hi; j++) pmf.push(Math.exp(lchoose(F, j) + lchoose(N - F, n2 - j) - denom));
    const next = new Array(dist.length + hi).fill(0);
    for (let a = 0; a < dist.length; a++) {
      if (!dist[a]) continue;
      for (let j = 0; j < pmf.length; j++) next[a + lo + j] += dist[a] * pmf[j];
    }
    dist = next;
  }
  let p = 0;
  for (let k = obs; k < dist.length; k++) p += dist[k];
  const z = variance > 0 ? (obs - mean) / Math.sqrt(variance) : 0; // CMH z, for display only
  return { p: Math.min(1, p), z, failures: obs, expected: mean };
}

// ---------- tokens: van Elteren test (stratified Wilcoxon rank-sum, one-sided: the window is lower) ----------
// strata: [{ ref: number[], win: number[] }], one entry per task id. Midranks for ties.
export function vanElteren(strata) {
  let num = 0;
  let den = 0;
  let used = 0;
  for (const { ref, win } of strata) {
    const n1 = ref.length;
    const n2 = win.length;
    if (!n1 || !n2) continue;
    const N = n1 + n2;
    const all = new Array(N);
    for (let i = 0; i < n1; i++) all[i] = [ref[i], 0];
    for (let i = 0; i < n2; i++) all[n1 + i] = [win[i], 1];
    all.sort((a, b) => a[0] - b[0]);
    let W = 0;
    let ties = 0;
    for (let i = 0; i < N;) {
      let j = i;
      while (j + 1 < N && all[j + 1][0] === all[i][0]) j++;
      const rank = (i + j) / 2 + 1;
      const t = j - i + 1;
      if (t > 1) ties += t * t * t - t;
      for (let k = i; k <= j; k++) if (all[k][1]) W += rank;
      i = j + 1;
    }
    const E = (n2 * (N + 1)) / 2;
    const V = ((n1 * n2) / 12) * (N + 1 - (N > 1 ? ties / (N * (N - 1)) : 0));
    const w = 1 / (N + 1);
    num += w * (W - E);
    den += w * w * V;
    used++;
  }
  if (!used || den <= 0) return { p: 1, z: 0, strata: used };
  const z = num / Math.sqrt(den);
  return { p: pnorm(z), z, strata: used };
}

// Window / reference ratio of the per-task medians, median over tasks (1 = unchanged).
export function tokenRatio(strata) {
  const rs = [];
  for (const { ref, win } of strata) {
    if (!ref.length || !win.length) continue;
    rs.push((median(win) + 1) / (median(ref) + 1));
  }
  return rs.length ? median(rs) : null;
}

// ---------- effect size: difference of two proportions with Newcombe's hybrid score interval ----------
function wilson(x, n, z) {
  if (!n) return [0, 1];
  const p = x / n;
  const d = 1 + (z * z) / n;
  const c = p + (z * z) / (2 * n);
  const h = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n));
  return [Math.max(0, (c - h) / d), Math.min(1, (c + h) / d)];
}
// returns { diff, lo, hi } for p2 - p1 (window minus reference), 95% by default
export function newcombe(x1, n1, x2, n2, z = 1.959964) {
  if (!n1 || !n2) return null;
  const p1 = x1 / n1;
  const p2 = x2 / n2;
  const [l1, u1] = wilson(x1, n1, z);
  const [l2, u2] = wilson(x2, n2, z);
  const diff = p2 - p1;
  return { diff, lo: diff - Math.sqrt((p2 - l2) ** 2 + (u1 - p1) ** 2), hi: diff + Math.sqrt((u2 - p2) ** 2 + (p1 - l1) ** 2) };
}

// ---------- the scan over "most recent k checks vs everything before them" ----------

// Why a scan and not a CUSUM: a CUSUM needs the pass rate before the change as a known number. Here it is an
// estimate from the anchor, and that error does not average out over later checks. The two-sample test below
// carries the anchor's own uncertainty in every comparison.
//
// The thresholds were chosen by simulating the whole procedure (all windows, both channels, every check; a model
// passing ~90% of the hard tasks, a 10-round anchor, one 12-task round per check). Nothing changed: "suspect" in
// 1.6% and "confirmed" in 0.1% of 90-check series; 7.3% and 1.1% when the service itself wobbles from day to day.
export const LIMITS = {
  accSuspect: 2e-4,
  accConfirmed: 2e-5,
  tokSuspect: 1e-5,
  tokConfirmed: 1e-6,
  tokRatioSuspect: 0.8, // a token verdict also needs the median ratio at or below this
  tokRatioConfirmed: 0.7,
  minAnchorRounds: 6
};

export function windowSizes(t) {
  const out = [];
  for (let k = 1; k < t; k *= 2) out.push(k);
  out.push(t);
  return out;
}

// A "round" is { tasks: { [id]: [pass (1 | 0 | null = request failed), reasoning_tokens | null, completion_tokens | null] } }.
export const isHard = (id) => /-L3(-\d+)?$/.test(id);

// rounds -> { [id]: { n, x, rt: number[], ct: number[] } }
export function pool(rounds) {
  const out = {};
  for (const r of rounds) {
    for (const [id, v] of Object.entries(r.tasks)) {
      const s = (out[id] ??= { n: 0, x: 0, rt: [], ct: [] });
      if (v[0] != null) { s.n++; s.x += v[0]; }
      if (Number.isFinite(v[1])) s.rt.push(v[1]);
      if (Number.isFinite(v[2])) s.ct.push(v[2]);
    }
  }
  return out;
}

// Reasoning tokens when at least 90% of the graded trials on both sides report them, else completion tokens
// (which include the reasoning tokens on every protocol ccfp speaks).
function tokenMetric(ref, win) {
  const share = (p) => {
    const n = Object.values(p).reduce((a, s) => a + s.n, 0);
    return n ? Object.values(p).reduce((a, s) => a + s.rt.length, 0) / n : 0;
  };
  return share(ref) >= 0.9 && share(win) >= 0.9 ? 'rt' : 'ct';
}

// Two pooled samples (reference, window) -> both tests and the effect sizes.
export function comparePooled(ref, win) {
  const ids = [...new Set([...Object.keys(ref), ...Object.keys(win)])].sort();
  const metric = tokenMetric(ref, win);
  const acc = [];
  const tok = [];
  const hard = { x1: 0, n1: 0, x2: 0, n2: 0 };
  const all = { x1: 0, n1: 0, x2: 0, n2: 0 };
  for (const id of ids) {
    const a = ref[id] || { n: 0, x: 0, rt: [], ct: [] };
    const b = win[id] || { n: 0, x: 0, rt: [], ct: [] };
    acc.push({ n1: a.n, x1: a.x, n2: b.n, x2: b.x });
    tok.push({ ref: a[metric], win: b[metric] });
    for (const agg of isHard(id) ? [hard, all] : [all]) {
      agg.x1 += a.x; agg.n1 += a.n; agg.x2 += b.x; agg.n2 += b.n;
    }
  }
  const e = exactStratified(acc);
  const v = vanElteren(tok);
  return {
    acc: { p: e.p, z: e.z, hard, all, ci: newcombe(hard.x1, hard.n1, hard.x2, hard.n2) },
    tok: { metric, p: v.p, z: v.z, ratio: tokenRatio(tok), strata: v.strata }
  };
}

// anchorRounds: the rounds of the pinned anchor; checks: every later check, oldest first, each an ARRAY of rounds.
// One row per window size k: the most recent k checks against everything before them (anchor + older checks).
export function scan(anchorRounds, checks, limits = LIMITS) {
  const t = checks.length;
  const rows = windowSizes(t).map((k) => ({
    k,
    refRounds: anchorRounds.length + checks.slice(0, t - k).reduce((a, c) => a + c.length, 0),
    ...comparePooled(pool([...anchorRounds, ...checks.slice(0, t - k).flat()]), pool(checks.slice(t - k).flat()))
  }));
  return { rows, ...verdictOf(rows, limits) };
}

export function verdictOf(rows, limits = LIMITS) {
  let level = 0;
  const reasons = [];
  for (const r of rows) {
    let l = 0;
    if (r.acc.p <= limits.accConfirmed) l = 2;
    else if (r.acc.p <= limits.accSuspect) l = 1;
    if (l) reasons.push({ kind: 'accuracy', level: l, k: r.k, p: r.acc.p });
    let m = 0;
    if (r.tok.ratio != null && r.tok.p <= limits.tokConfirmed && r.tok.ratio <= limits.tokRatioConfirmed) m = 2;
    else if (r.tok.ratio != null && r.tok.p <= limits.tokSuspect && r.tok.ratio <= limits.tokRatioSuspect) m = 1;
    if (m) reasons.push({ kind: 'tokens', level: m, k: r.k, p: r.tok.p, ratio: r.tok.ratio });
    level = Math.max(level, l, m);
  }
  reasons.sort((a, b) => b.level - a.level || a.p - b.p);
  return { level, verdict: ['normal', 'suspect', 'confirmed'][level], reasons };
}
