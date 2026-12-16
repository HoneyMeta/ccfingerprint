import { describe, it } from 'node:test';
import assert from 'node:assert';
import { exactStratified, vanElteren, newcombe, pnorm, scan, windowSizes, tokenRatio, comparePooled, pool, verdictOf, LIMITS } from '../src/stats.js';
import { rng } from './helpers/fake-api.js';

const near = (a, b, tol) => assert.ok(Math.abs(a - b) <= tol, `${a} vs ${b}`);

const IDS = ['mul-L2', 'modpow-L2', 'mul-L3', 'crt-L3', 'code-L3', 'base-L3', 'knights-L3', 'sorting-L3'];
const round = (pass, tok) => ({ tasks: Object.fromEntries(IDS.map((id, i) => [id, [typeof pass === 'function' ? pass(i) : pass, tok + i, tok + i + 40]])) });

describe('stats: single tests', () => {
  it('the exact test equals Fisher\'s one-sided p for one stratum', () => {
    // reference 14 trials / 11 passes, window 10 trials / 1 pass: P(X >= 9), X ~ Hypergeometric(24, 12, 10)
    near(exactStratified([{ n1: 14, x1: 11, n2: 10, x2: 1 }]).p, 2706 / 1961256, 1e-12);
    assert.strictEqual(exactStratified([{ n1: 10, x1: 10, n2: 5, x2: 5 }]).p, 1);
    assert.strictEqual(exactStratified([{ n1: 10, x1: 5, n2: 0, x2: 0 }]).p, 1);
    assert.ok(exactStratified([{ n1: 10, x1: 9, n2: 10, x2: 9 }]).p > 0.5);
  });

  it('two strata equal brute-force enumeration; a stratum everybody passes changes nothing', () => {
    const strata = [{ n1: 6, x1: 5, n2: 4, x2: 2 }, { n1: 5, x1: 4, n2: 3, x2: 1 }];
    const C = (n, k) => {
      if (k < 0 || k > n) return 0;
      let r = 1;
      for (let i = 1; i <= k; i++) r = (r * (n - k + i)) / i;
      return r;
    };
    const pmf = ({ n1, x1, n2, x2 }) => {
      const N = n1 + n2;
      const F = N - x1 - x2;
      return (j) => (C(F, j) * C(N - F, n2 - j)) / C(N, n2);
    };
    const [f, g] = strata.map(pmf);
    let p = 0;
    for (let a = 0; a <= 4; a++) for (let b = 0; b <= 3; b++) if (a + b >= 4) p += f(a) * g(b);
    near(exactStratified(strata).p, p, 1e-12);
    near(exactStratified([...strata, { n1: 10, x1: 10, n2: 3, x2: 3 }]).p, p, 1e-12);
  });

  it('van Elteren reduces to the Wilcoxon rank-sum z for one stratum and handles ties', () => {
    const r = vanElteren([{ ref: [6, 7, 8, 9, 10], win: [1, 2, 3, 4, 5] }]);
    near(r.z, (15 - 27.5) / Math.sqrt((25 * 11) / 12), 1e-12);
    near(r.p, pnorm(r.z), 1e-12);
    assert.strictEqual(vanElteren([{ ref: [0, 0, 0], win: [0, 0] }]).p, 1);
    near(tokenRatio([{ ref: [999, 999], win: [599] }, { ref: [99], win: [59] }]), 0.6, 1e-9);
  });

  it('Newcombe interval (published example 56/70 vs 48/80) and the normal tail', () => {
    const c = newcombe(48, 80, 56, 70);
    near(c.diff, 0.2, 1e-12);
    near(c.lo, 0.0524, 5e-4);
    near(c.hi, 0.3339, 5e-4);
    near(pnorm(-1.959964), 0.025, 1e-6);
    near(pnorm(-3.719016), 1e-4, 2e-7);
  });
});

describe('stats: scan over the last k checks', () => {
  const anchor = Array.from({ length: 10 }, (_, r) => round((i) => (r === 3 && i === 5 ? 0 : 1), 3000 + r * 10));

  it('window sizes; a clean history is normal', () => {
    assert.deepStrictEqual([1, 8, 11].map(windowSizes), [[1], [1, 2, 4, 8], [1, 2, 4, 8, 11]]);
    const ok = scan(anchor, [[round(1, 3040)], [round(1, 2990)], [round((i) => (i === 2 ? 0 : 1), 3100)]]);
    assert.strictEqual(ok.verdict, 'normal');
    assert.deepStrictEqual(ok.rows.map((r) => [r.k, r.refRounds]), [[1, 12], [2, 11], [3, 10]]);
  });

  it('a collapse is confirmed by accuracy, a cut in reasoning by tokens', () => {
    const bad = scan(anchor, [[round(1, 3040)], [round((i) => (i >= 2 && i % 2 ? 0 : 1), 3000)], [round((i) => (i >= 2 ? 0 : 1), 3010), round((i) => (i >= 3 ? 0 : 1), 2990)]]);
    assert.strictEqual(bad.verdict, 'confirmed');
    assert.strictEqual(bad.reasons[0].kind, 'accuracy');
    const lazy = scan(anchor, [[round(1, 1800)], [round(1, 1750)], [round(1, 1700)]]);
    assert.strictEqual(lazy.verdict, 'confirmed');
    assert.strictEqual(lazy.reasons[0].kind, 'tokens');
    assert.ok(lazy.rows[2].tok.ratio > 0.55 && lazy.rows[2].tok.ratio < 0.62);
  });

  it('failed requests and missing token counts are skipped, not counted as failures', () => {
    const holes = scan(anchor, [[{ tasks: Object.fromEntries(IDS.map((id) => [id, [null, null, null]])) }]]);
    assert.strictEqual(holes.verdict, 'normal');
    assert.strictEqual(holes.rows[0].acc.hard.n2, 0);
    assert.strictEqual(comparePooled(pool(anchor), pool([round(1, 3000)])).tok.metric, 'rt');
    const noReasoning = { tasks: Object.fromEntries(IDS.map((id) => [id, [1, null, 500]])) };
    assert.strictEqual(comparePooled(pool(anchor), pool([noReasoning])).tok.metric, 'ct');
  });

  it('a tiny token p-value alone is not a finding: the ratio must fall too', () => {
    const row = (ratio, p) => ({ k: 1, acc: { p: 1 }, tok: { p, ratio } });
    assert.strictEqual(verdictOf([row(0.9, 1e-12)]).verdict, 'normal');
    assert.strictEqual(verdictOf([row(0.75, 1e-12)]).verdict, 'suspect');
    assert.strictEqual(verdictOf([row(0.6, 1e-12)]).verdict, 'confirmed');
  });

  it('tripwire: the documented limits, and no false alarms to speak of in a seeded simulation', () => {
    assert.deepStrictEqual(LIMITS, { accSuspect: 2e-4, accConfirmed: 2e-5, tokSuspect: 1e-5, tokConfirmed: 1e-6, tokRatioSuspect: 0.8, tokRatioConfirmed: 0.7, minAnchorRounds: 6 });
    const u = rng(7);
    const normal = () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u());
    const rates = [0.98, 0.98, 0.98, 0.98, 1, 0.98, 0.95, 0.95, 0.9, 0.85, 0.8, 0.77];
    const medians = [600, 900, 1200, 1500, 2000, 2500, 3000, 3500, 4000, 4500, 5000, 6000];
    const one = () => ({
      tasks: Object.fromEntries(rates.map((p, i) => {
        const t = Math.round(medians[i] * Math.exp(0.6 * normal()));
        return [`t${i}-L${i < 4 ? 2 : 3}`, [u() < p ? 1 : 0, t, t + 200]];
      }))
    });
    const seen = { normal: 0, suspect: 0, confirmed: 0 };
    for (let s = 0; s < 60; s++) {
      const pinned = Array.from({ length: 10 }, one);
      const checks = [];
      let worst = 'normal';
      for (let t = 0; t < 30; t++) {
        checks.push([one()]);
        const v = scan(pinned, checks).verdict;
        if (v === 'confirmed' || (v === 'suspect' && worst === 'normal')) worst = v;
      }
      seen[worst]++;
    }
    assert.ok(seen.confirmed === 0 && seen.suspect <= 2, JSON.stringify(seen));
  });
});
