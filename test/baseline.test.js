import { describe, it } from 'node:test';
import assert from 'node:assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { pinAnchor, checkAnchor, addAnchor, saveLine, loadLine, renderCheck, renderLine, checkJson, compareAnchors, minDetectableDrop, anchorWarnings, validName } from '../src/baseline.js';
import { runIq, generatorId, randomSeed } from '../src/iq.js';
import { runOnce } from '../src/run.js';
import { readHistory } from '../src/history.js';
import { fakeFetch, startApi } from './helpers/fake-api.js';

const CLI = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'ccfp.js');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ccfp-bl-'));
const deps = { runIq, generatorId, randomSeed, version: '2.10.0' };
const base = { baseUrl: 'https://api.openai.com/v1', apiKey: 'sk-secret', model: 'gpt-6.1', protocol: 'openai', lang: 'en', level: 'quick', reasoningEffort: 'high' };
const MODEL = 'gpt-6.1-2026-08-07';
const pin = (state = {}, seed = 1, rounds = 10) => pinAnchor({ params: { ...base, fetchImpl: fakeFetch({ hard: 0.9, model: MODEL, ...state }, seed) }, rounds }, deps);
const check = (line, state, { seed = 1, history = [], ...subject } = {}) => checkAnchor({ line, history, subject: { baseUrl: 'https://api.openai.com/v1', apiKey: 'k', retries: 0, fetchImpl: fakeFetch({ model: MODEL, ...state }, seed), ...subject } }, deps);

// async spawn: the fake API lives in this process
function cli(args, cwd, env = {}) {
  return new Promise((resolve) => {
    const p = spawn(process.execPath, [CLI, ...args], { cwd, env: { ...process.env, CCFP_API_KEY: 'sk-cli-secret', CCFP_COMMUNITY_URL: 'http://127.0.0.1:9/none.json', ...env } });
    let out = '';
    let err = '';
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (err += d));
    p.on('close', (code) => resolve({ code, out, err }));
  });
}

describe('baseline pin', () => {
  it('records ten rounds on ten fresh seeds, one long-context request, every locked parameter, and no secret', async () => {
    const f = fakeFetch({ hard: 0.9, model: MODEL }, 1);
    const a = await pinAnchor({ params: { ...base, baseUrl: 'https://api.openai.com/v1?key=secret', fetchImpl: f }, rounds: 10 }, deps);
    assert.strictEqual(f.calls.length, 121);
    assert.strictEqual(new Set(a.rounds.map((r) => r.seed)).size, 10);
    assert.ok(f.calls.every((c) => c.body.reasoning_effort === 'high'));
    assert.deepStrictEqual(a.params, { protocol: 'openai', model: 'gpt-6.1', level: 'quick', lang: 'en', reasoning_effort: 'high', thinking_budget: null, max_tokens: null, context: 8000, generator: generatorId('quick') });
    assert.deepStrictEqual(a.returned_models, [MODEL]);
    assert.strictEqual(a.base_url, 'https://api.openai.com/v1');
    assert.strictEqual(a.context.found, 3);
    assert.deepStrictEqual([a.summary.hard[1], a.summary.all[1]], [80, 120]);
    assert.ok(!/secret|ANSWER/.test(JSON.stringify(a)));
    assert.ok(minDetectableDrop(a) >= 8 && minDetectableDrop(a) <= 16);
  });

  it('refuses too few rounds and an endpoint that keeps failing', async () => {
    await assert.rejects(pin({}, 1, 5), /at least 6 rounds/);
    await assert.rejects(pinAnchor({ params: { ...base, retries: 0, fetchImpl: fakeFetch({ fail: true }) }, rounds: 6 }, deps), /nothing pinned/);
  });

  it('warns about an anchor that cannot show much', async () => {
    assert.ok(anchorWarnings(await pin({ hard: 0.05 })).some((w) => /fails most hard tasks/.test(w)));
    assert.deepStrictEqual(anchorWarnings(await pin({ hard: 1 })), []);
  });

  it('keeps the old anchor on a re-pin and compares the two; an edited file is refused', async () => {
    const file = path.join(tmp(), 'x.json');
    const line = addAnchor(addAnchor(null, 'x', await pin()), 'x', await pin({ hard: 0.4, model: 'gpt-6.1-2026-12-01' }, 2));
    saveLine(file, line);
    const back = loadLine(file);
    assert.deepStrictEqual(back.anchors.map((a) => a.seq), [1, 2]);
    assert.strictEqual(back.anchors[0].retired_at, back.anchors[1].pinned_at);
    const c = compareAnchors(...back.anchors);
    assert.ok(c.acc.p < 1e-4 && c.verdict === 'confirmed');
    assert.match(renderLine(back, []), /2 vs 1 .*确认下降/);
    fs.writeFileSync(file, fs.readFileSync(file, 'utf-8').replace('"mul-L3":[1', '"mul-L3":[0'));
    assert.throws(() => loadLine(file), /modified after it was pinned/);
    fs.writeFileSync(file, '{"kind":"iq"}');
    assert.throws(() => loadLine(file), /not a ccfp baseline file/);
  });

  it('names are file names', () => {
    assert.ok(validName('gpt-6.1_high'));
    for (const bad of ['', '../x', 'a/b', '.hidden', 'a b', 'x'.repeat(65)]) assert.ok(!validName(bad), bad);
  });
});

describe('baseline check', () => {
  it('an unchanged endpoint stays normal; a weaker relay is its own series and ends confirmed', async () => {
    const line = addAnchor(null, 'gpt61', await pin());
    const official = [];
    for (let d = 0; d < 6; d++) {
      const r = await check(line, { hard: 0.9 }, { seed: 50 + d, history: official });
      assert.strictEqual(r.verdict, 'normal', JSON.stringify(r.reasons));
      assert.deepStrictEqual(r.signals, []);
      official.push(r.record);
    }
    const relay = [];
    let last;
    for (let d = 0; d < 8; d++) {
      last = await check(line, { hard: 0.4, tok: 1500, model: 'gpt-6.1' }, { seed: 70 + d, history: [...official, ...relay], baseUrl: 'https://relay.example/v1', model: 'gpt-6.1-fast' });
      relay.push(last.record);
    }
    assert.strictEqual(last.checkNo, 8); // the official checks are not mixed in
    assert.strictEqual(last.verdict, 'confirmed');
    assert.deepStrictEqual(relay.map((r) => r.signals.includes('model-field')), [true, ...Array(7).fill(false)]); // a new value is reported once
    const md = renderCheck(last, { name: 'gpt61' });
    assert.match(md, /确认下降 \/ confirmed/);
    assert.strictEqual(md.split('\n').filter((l) => l.startsWith('- ')).length, 2); // one finding per kind
    assert.match(md, /能发现的最小持续降幅约 \d+ 个百分点/);
    assert.deepStrictEqual(checkJson(last, { name: 'gpt61' }).windows.map((w) => w.k), [1, 2, 4, 8]);
    assert.ok(JSON.stringify(last.record).length < 1000);
  });

  it('only "suspect" suggests more rounds, only a constant gap mentions the pinning day', async () => {
    const line = addAnchor(null, 'x', await pin({ hard: 1 }));
    const r = await check(line, { hard: 1 }, { seed: 3 });
    assert.ok(!/--rounds 5|--repin/.test(renderCheck(r, { name: 'x' })));
    const as = (over) => renderCheck({ ...r, ...over }, { name: 'x' });
    const reason = (k) => ({ kind: 'accuracy', level: 1, k, p: 1e-4 });
    assert.match(as({ verdict: 'suspect', level: 1, reasons: [reason(1)] }), /--rounds 5/);
    const rows = [1, 2, 4, 8, 9].map((k) => ({ ...r.rows[0], k }));
    assert.match(as({ verdict: 'suspect', level: 1, rows, checkNo: 9, reasons: [reason(9)] }), /录制那天的状态/);
    assert.ok(!/录制那天的状态/.test(as({ verdict: 'suspect', level: 1, rows, checkNo: 9, reasons: [reason(9), reason(4)] })));
  });

  it('a truncated prompt is confirmed at the first check; missing token counts and a new model value are signals', async () => {
    const line = addAnchor(null, 'x', await pin());
    const cut = await check(line, { hard: 0.9, truncate: true });
    assert.strictEqual(cut.verdict, 'confirmed');
    assert.deepStrictEqual(cut.signals.map((s) => s.kind), ['context', 'context-tokens']);
    const odd = await check(line, { hard: 1, noReasoning: true, model: 'gpt-6.1-2027-01-01' });
    assert.deepStrictEqual(odd.signals.map((s) => s.kind), ['model-field', 'tokens-missing']);
    assert.strictEqual(odd.verdict, 'suspect');
    assert.match(odd.signals[0].message, /--repin/);
  });

  it('a failed run is inconclusive and never counted; another generator is refused', async () => {
    const line = addAnchor(null, 'x', await pin());
    const down = await check(line, { fail: true });
    assert.strictEqual(down.verdict, 'inconclusive');
    assert.match(renderCheck(down, { name: 'x' }), /not counted/);
    assert.strictEqual((await check(line, { hard: 1 }, { history: [down.record] })).checkNo, 1);
    await assert.rejects(checkAnchor({ line, subject: { baseUrl: base.baseUrl, apiKey: 'k' } }, { ...deps, generatorId: () => '1.000000000000' }), /--repin/);
  });
});

describe('ccfp baseline on the command line', () => {
  it('pin, check, show, re-pin, exit codes', async () => {
    const dir = tmp();
    const api = await startApi({ hard: 1, model: MODEL }, 5);
    const pinArgs = ['baseline', 'pin', '--name', 'gpt61', '--base-url', api.url, '--model', 'gpt-6.1', '--lang', 'en'];
    try {
      const noAnchor = await cli(['baseline', 'check', '--name', 'gpt61'], dir);
      assert.strictEqual(noAnchor.code, 1);
      assert.strictEqual((await cli([...pinArgs, '--rounds', '3'], dir)).code, 1);

      const pinned = await cli(pinArgs, dir);
      assert.strictEqual(pinned.code, 0, pinned.err);
      assert.match(pinned.out, /Pinned anchor #1/);
      assert.match(pinned.out, /--rounds 20/);
      assert.strictEqual(api.calls.length, 121);
      const again = await cli(pinArgs, dir);
      assert.strictEqual(again.code, 1);
      assert.match(again.err, /--repin/);

      // parameters come from the anchor: check has no --level or --seed
      const wrong = await cli(['baseline', 'check', '--name', 'gpt61', '--level', 'full'], dir);
      assert.strictEqual(wrong.code, 1);
      assert.match(wrong.err, /unknown option/);

      const ok = await cli(['baseline', 'check', '--name', 'gpt61', '--fail-on-suspect', '--html', 'a.html'], dir);
      assert.strictEqual(ok.code, 0, ok.err);
      assert.match(ok.out, /正常 \/ normal/);
      assert.ok(fs.existsSync(path.join(dir, 'ccfp-baseline.md')));
      assert.match(fs.readFileSync(path.join(dir, 'a.html'), 'utf-8'), /<div class="badge trustworthy"><b>正常 \/ normal<\/b><\/div>/);

      Object.assign(api.state, { hard: 0.1 });
      const soft = await cli(['baseline', 'check', '--name', 'gpt61', '--rounds', '3', '--json'], dir);
      assert.strictEqual(soft.code, 0); // a verdict alone never fails the command
      const j = JSON.parse(soft.out);
      assert.strictEqual(j.verdict, 'confirmed');
      assert.strictEqual((await cli(['baseline', 'check', '--name', 'gpt61', '--fail-on-drift'], dir)).code, 2);

      const community = await cli(['baseline', 'check', '--name', 'gpt61', '--community'], dir);
      assert.strictEqual(community.code, 0);
      assert.match(community.out, /could not be fetched/);

      const list = await cli(['baseline', 'show'], dir);
      assert.match(list.out, /\| gpt61 \| gpt-6\.1 \| quick \| 1 \|/);
      const repin = await cli(['baseline', 'pin', '--name', 'gpt61', '--repin', '--rounds', '6'], dir);
      assert.strictEqual(repin.code, 0, repin.err);
      assert.match(repin.out, /2 vs 1 .*confirmed/);
      const line = loadLine(path.join(dir, 'ccfp-baselines', 'gpt61.json'));
      assert.deepStrictEqual(line.anchors.map((a) => [a.seq, a.summary.rounds, a.params.lang]), [[1, 10, 'en'], [2, 6, 'en']]);
      const show = await cli(['baseline', 'show', '--name', 'gpt61', '--json'], dir);
      assert.strictEqual(JSON.parse(show.out).lines[0].checks.length, 4);

      Object.assign(api.state, { fail: true });
      const down = await cli(['baseline', 'check', '--name', 'gpt61', '--fail-on-suspect'], dir);
      assert.strictEqual(down.code, 1); // nothing was measured
      for (const f of fs.readdirSync(path.join(dir, 'ccfp-baselines'))) assert.ok(!fs.readFileSync(path.join(dir, 'ccfp-baselines', f), 'utf-8').includes('sk-cli-secret'), f);
    } finally {
      api.close();
    }
  });
});

describe('ccfp run with "anchor"', () => {
  it('checks the endpoint against its anchor, reports it and joins the drift list; a protocol mismatch is skipped', async () => {
    const dir = tmp();
    const file = path.join(dir, 'ccfp-baselines', 'gpt61.json');
    saveLine(file, addAnchor(null, 'gpt61', await pin({ hard: 1 })));
    const config = { endpoints: [{ name: 'relay', baseUrl: 'https://relay.example/v1', model: 'gpt-6.1', anchor: 'gpt61', quick: true, retries: 0 }] };
    const opts = (state) => ({ configDir: dir, env: { CCFP_API_KEY: 'k' }, fetchImpl: fakeFetch({ model: MODEL, ...state }, 9) });
    const r1 = await runOnce(config, opts({ hard: 1 }));
    assert.strictEqual(r1.results[0].anchor.verdict, 'normal');
    assert.match(r1.summary, /锚点对比 \/ Anchor check/);
    let r;
    for (let i = 0; i < 3; i++) r = await runOnce(config, opts({ hard: 0.05 }));
    assert.strictEqual(r.results[0].anchor.verdict, 'confirmed');
    assert.ok(r.results[0].drift.some((d) => d.kind === 'anchor' && d.strong));
    assert.ok(r.drifted);
    assert.ok(fs.existsSync(path.join(dir, 'ccfp-runs', 'relay.anchor.md')));
    assert.strictEqual(readHistory(path.join(dir, 'ccfp-baselines', 'gpt61.checks.jsonl')).length, 4);

    const logs = [];
    const other = await runOnce({ endpoints: [{ ...config.endpoints[0], api: 'responses' }, { ...config.endpoints[0], name: 'b', anchor: 'nope' }] }, { ...opts({}), log: (m) => logs.push(m) });
    assert.ok(logs.some((l) => /anchor skipped.*openai/.test(l)) || other.results[0].error, logs.join('\n'));
    assert.ok(logs.some((l) => /anchor skipped.*nope/.test(l)), logs.join('\n'));
  });
});
