import { describe, it } from 'node:test';
import assert from 'node:assert';
import fs from 'fs';
import http from 'node:http';
import os from 'os';
import path from 'path';
import { generateChallenges, parseNumbers } from 'lmfpd-sdk';
import { analyzeHistory, lastRecordFor } from '../src/history.js';
import { conclude, readSignals, rescore, runIdentify, scoreRound } from '../src/identify.js';
import { IDENTIFY_MESSAGES, identify, identifyAll, identifyParams, makeSheet, parseSheet, gradeReplies } from '../src/identify-cli.js';
import { HISTORY_FILE, checkRecord, describe as explain, identifyEvents, percent, readCheck, renderIdentify, saveCheck } from '../src/identify-report.js';
import { claimFor, getLibrary, loadLibrary, nearModels } from '../src/library.js';
import { notifyRound } from '../src/notify.js';
import { fakeEndpoint, fakeLibrary, markOf, reply, MODELS } from './helpers/fake-models.js';

const KEY = 'sk-very-secret-000';
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ccfp-identify-'));
const samples = (mark, n = 3, meta = {}) => Array.from({ length: n }, () => ({ prompt: 'p'.repeat(400), expected_count: 300, answer: reply(mark), meta }));
const round = (model, claim, library = fakeLibrary()) => scoreRound(samples(typeof model === 'number' ? model : markOf(model)), library, claim);
const claim = (id) => claimFor(id, MODELS);
const check = async (next, params = {}, server = {}) => {
  const e = await fakeEndpoint(next, server);
  try {
    const r = await runIdentify({ baseUrl: e.base, model: 'gpt-6.3-astra', apiKey: KEY, wait: 1, ...params }, { library: fakeLibrary() });
    return { r, requests: e.requests };
  } finally {
    await e.close();
  }
};
// runs a CLI function and collects what it prints
async function cli(fn) {
  const out = [];
  const saved = [console.log, console.error, process.exitCode];
  console.log = (x) => out.push(String(x));
  console.error = (x) => out.push(String(x));
  process.exitCode = 0;
  try {
    const value = await fn();
    return { value, out: out.join('\n'), code: process.exitCode };
  } finally {
    [console.log, console.error, process.exitCode] = saved;
  }
}

describe('Dubias SDK', () => {
  it('still offers what ccfp uses', () => {
    const set = generateChallenges(3);
    assert.strictEqual(set.length, 3);
    for (const c of set) assert.ok(c.prompt.length > 50 && c.expected_count > 200 && c.expected_count < 400);
    assert.deepStrictEqual(parseNumbers('12, 7 355\n1'), [12, 7, 355, 1]);
  });
  it('scores real replies with the real library', { skip: !process.env.CCFP_LIBRARY_TEST && 'set CCFP_LIBRARY_TEST=1 (downloads 7.5 MB)' }, async () => {
    const l = await loadLibrary();
    assert.ok(l.models.length > 50 && l.models.every((m) => m.id && m.name && m.family_name));
    assert.ok(claimFor('claude-opus-5-6', l.models).known);
  });
});

describe('library', () => {
  it('finds a model under the names relays use', () => {
    for (const id of ['claude-opus-5-6', 'anthropic/claude-opus-5.6', 'us.anthropic.claude-opus-5-6-v1:0', 'claude-opus-5-6-20261221', 'claude-opus-5-6[1m]', 'Claude-Opus-5-6-thinking']) {
      assert.deepStrictEqual(claim(id).entries, ['claude-opus-5.6'], id);
    }
    assert.deepStrictEqual(claim('gpt-6.3-astra-high').entries, ['gpt-6.3-astra']);
    for (const id of ['claude-opus-5-5', 'gpt-6', 'qwen5-max', '']) assert.strictEqual(claim(id).known, false, id);
  });
  it('knows both names of an entry that stands for two models', () => {
    const two = [{ id: 'gpt-6-astra', name: 'gpt-6-astra/6.1-sol', family: 'gpt', family_name: 'GPT' }];
    assert.deepStrictEqual(claimFor('gpt-6.1-sol', two).entries, ['gpt-6-astra']);
  });
  it('accepts the version a vendor officially routes to', () => {
    const c = claimFor('deepseek-flash', MODELS, { changes: [{ models: ['deepseek-flash'], to: 'deepseek-v4.1-flash-1214', date: '2026-12-14', source: 'https://example.com' }] });
    assert.deepStrictEqual([c.entries, c.routed.date], [['deepseek-v4.1-flash-1214'], '2026-12-14']);
  });
  it('treats only a dated re-release as inseparable', () => {
    assert.deepStrictEqual(nearModels('deepseek-v4-flash', MODELS), ['deepseek-v4-flash-0731']);
    assert.deepStrictEqual(nearModels('claude-opus-5.6', MODELS), []);
  });
  it('says what to do when the download fails, and tries again next time', async () => {
    let n = 0;
    const load = async () => { n++; throw new Error('offline'); };
    await assert.rejects(getLibrary({ load, source: 'x' }), /首次使用需要联网.*--library.*offline.*first use/);
    await assert.rejects(getLibrary({ load, source: 'x' }));
    assert.strictEqual(n, 2);
  });
});

describe('rounds and conclusions', () => {
  const c = claim('gpt-6.3-astra');
  const verdict = (...rounds) => conclude(rounds.map((m) => round(m, c)), { claim: c });
  it('names each kind of round', () => {
    assert.strictEqual(round('gpt-6.3-astra', c).kind, 'match');
    assert.strictEqual(round('gpt-6-luna', c).kind, 'other');
    assert.strictEqual(round('deepseek-v4-flash-0731', claim('deepseek-v4-flash')).kind, 'near');
    assert.deepStrictEqual([round(12, c).kind, round(12, c).reason], ['unclear', 'low']);
    assert.deepStrictEqual([round(20, c).kind, round(20, c).reason], ['unclear', 'program']);
    assert.strictEqual(scoreRound(samples(1, 2), fakeLibrary(), c).reason, 'incomplete');
    assert.strictEqual(scoreRound([{ expected_count: 300, answer: 'I cannot do that.' }], fakeLibrary(), c).reason, 'incomplete');
  });
  it('needs two rounds that point to the same other model', () => {
    assert.deepStrictEqual([verdict('gpt-6-luna').verdict, verdict('gpt-6-luna').reason], ['unclear', 'single']);
    assert.strictEqual(verdict('gpt-6-luna', 'gpt-6-luna').verdict, 'mismatch');
    assert.strictEqual(verdict('gpt-6-luna', 'kimi-k3').reason, 'split');
    assert.strictEqual(verdict('gpt-6-luna', 'kimi-k3', 'gpt-6-luna').suspect.model, 'gpt-6-luna');
    assert.strictEqual(verdict('gpt-6-luna', 'kimi-k3', 'claude-opus-5.6').verdict, 'unclear');
  });
  it('does not let one odd round outvote two good ones', () => {
    assert.strictEqual(verdict('gpt-6-luna', 'gpt-6.3-astra').verdict, 'unclear');
    assert.strictEqual(verdict('gpt-6-luna', 'gpt-6.3-astra', 'gpt-6.3-astra').verdict, 'match');
    assert.strictEqual(verdict(12, 'gpt-6.3-astra').verdict, 'match');
  });
  it('believes one round when the endpoint itself names the same model', () => {
    const r = [round('gpt-6-luna', c)];
    assert.strictEqual(conclude(r, { claim: c, admitted: ['gpt-6-luna'] }).verdict, 'mismatch');
    assert.strictEqual(conclude(r, { claim: c, admitted: ['kimi-k3'] }).verdict, 'unclear');
  });
  it('only names the closest model when nothing was ordered', () => {
    assert.strictEqual(conclude([round('kimi-k3', null)], {}).verdict, 'named');
  });
});

describe('interface signals', () => {
  const read = (meta, model = 'gpt-6.3-astra', protocol = 'openai') => {
    const { signals, admitted } = readSignals({ samples: samples(1, 3, meta), protocol, model, claim: claim(model), library: fakeLibrary() });
    return { by: Object.fromEntries(signals.map((s) => [s.id, s.status])), admitted };
  };
  it('compares the returned model name', () => {
    assert.strictEqual(read({ model: 'gpt-6.3-astra' }).by.model, 'ok');
    assert.strictEqual(read({ model: 'openai/GPT-6.3-astra' }).by.model, 'ok');
    assert.strictEqual(read({}).by.model, 'none');
    const swapped = read({ model: 'gpt-6-luna' });
    assert.deepStrictEqual([swapped.by.model, swapped.admitted], ['bad', ['gpt-6-luna']]);
    assert.strictEqual(read({ model: 'deepseek-v4-flash-0731' }, 'deepseek-v4-flash').by.model, 'ok');
  });
  it('notices think tags, foreign ids and a large hidden prompt', () => {
    assert.strictEqual(read({ think: true }).by.think, 'bad');
    assert.strictEqual(read({ think: true }, 'kimi-k3').by.think, undefined);
    assert.strictEqual(read({ id: 'chatcmpl-abc' }, 'claude-opus-5.6', 'anthropic').by.id, 'note');
    assert.strictEqual(read({ id: 'msg_01AbCdEfGhIjKlMnOpQrStUv' }, 'claude-opus-5.6', 'anthropic').by.id, 'ok');
    assert.strictEqual(read({ prompt_tokens: 9000 }).by.input, 'note');
    assert.strictEqual(read({ prompt_tokens: 1200 }).by.input, undefined);
  });
  it('is silent when no request succeeded', () => {
    assert.deepStrictEqual(read({ error: 'HTTP 503' }).by, {});
  });
});

describe('ccfp identify', () => {
  it('stops after one round that fits', async () => {
    const { r, requests } = await check(() => 1);
    assert.deepStrictEqual([r.verdict, r.evidence, r.usage.requests, requests.length], ['match', 'both', 3, 3]);
    assert.strictEqual(r.usage.output, 3000);
    assert.ok(requests.every((q) => q.body.stream && q.body.messages.length === 1 && q.headers.authorization === `Bearer ${KEY}`));
    assert.strictEqual(new Set(requests.map((q) => q.body.messages[0].content)).size, 3, 'three different prompts');
    assert.ok(!JSON.stringify(r).includes(KEY));
  });
  it('asks a second time before it reports a swap', async () => {
    const { r, requests } = await check(() => 2);
    assert.deepStrictEqual([r.verdict, r.suspect.model, r.evidence, requests.length], ['mismatch', 'gpt-6-luna', 'fingerprint', 6]);
    assert.match(explain(r, 'zh').head, /疑似换了模型：更像 gpt-6-luna/);
    assert.match(explain(r, 'zh').lines.join(), /不能单独当证据/);
  });
  it('needs only one round when the model field admits it', async () => {
    const { r } = await check(() => 2, {}, { echo: 'gpt-6-luna' });
    assert.deepStrictEqual([r.verdict, r.evidence, r.usage.requests], ['mismatch', 'both', 3]);
  });
  it('gives up after three rounds that disagree', async () => {
    const { r } = await check((n) => (n <= 3 ? 2 : n <= 6 ? 7 : 3));
    assert.deepStrictEqual([r.verdict, r.reason, r.usage.requests], ['unclear', 'split', 9]);
  });
  it('sends nothing for a model the library does not know, unless told to', async () => {
    const { r, requests } = await check(() => 1, { model: 'qwen5-max' });
    assert.deepStrictEqual([r.verdict, requests.length], ['unsupported', 0]);
    const forced = await check(() => 1, { model: 'qwen5-max', anyway: true });
    assert.deepStrictEqual([forced.r.verdict, forced.r.suspect.model], ['named', 'gpt-6.3-astra']);
  });
  it('checks an alias against the model that was ordered', async () => {
    const { r, requests } = await check(() => 1, { model: 'vip-1', expect: 'gpt-6.3-astra' });
    assert.deepStrictEqual([r.verdict, r.claim.id, requests[0].body.model], ['match', 'gpt-6.3-astra', 'vip-1']);
    assert.strictEqual(r.signals.find((s) => s.id === 'model').status, 'ok');
  });
  it('asks once more after a refusal', async () => {
    const { r, requests } = await check((n) => (n === 1 ? 'Sorry, I need a tool for that.' : 1));
    assert.deepStrictEqual([r.verdict, r.usage.requests, requests.length], ['match', 4, 4]);
  });
  it('reports a dead endpoint without asking for more rounds', async () => {
    const { r, requests } = await check(() => ({ status: 401, body: { error: { message: `bad key ${KEY}` } } }));
    assert.deepStrictEqual([r.verdict, requests.length], ['failed', 3]);
    assert.ok(r.error.startsWith('HTTP 401') && !JSON.stringify(r).includes(KEY));
  });
  it('cuts off a model that never stops', async () => {
    const { r } = await check(() => reply(1, 5000));
    assert.strictEqual(r.verdict, 'match');
    assert.ok(r.rounds[0].samples.every((s) => s.meta.finish_reason === 'cut' && s.answer.length < 5000));
  });
  it('can be cancelled', async () => {
    const e = await fakeEndpoint(() => 1);
    const abort = new AbortController();
    abort.abort();
    const r = await runIdentify({ baseUrl: e.base, model: 'gpt-6.3-astra', apiKey: KEY }, { library: fakeLibrary(), signal: abort.signal });
    await e.close();
    assert.deepStrictEqual([r.verdict, e.requests.length], ['cancelled', 0]);
  });
  it('shows progress while the numbers arrive', async () => {
    const e = await fakeEndpoint(() => 1);
    const seen = [];
    await runIdentify({ baseUrl: e.base, model: 'gpt-6.3-astra', apiKey: KEY }, { library: fakeLibrary(), onProgress: (p) => seen.push(p) });
    await e.close();
    assert.ok(seen.some((p) => p.samples.some((s) => s.state === 'writing' && s.count > 0 && s.count < s.expected)));
    assert.ok(seen.at(-1).samples.every((s) => s.state === 'done'));
  });
  it('gives the same result when a saved report is scored again', async () => {
    const { r } = await check(() => 2);
    const again = rescore(JSON.parse(JSON.stringify(r)), fakeLibrary());
    assert.deepStrictEqual(JSON.parse(JSON.stringify(again)), JSON.parse(JSON.stringify(r)));
  });
  it('writes every conclusion in both languages', () => {
    const c = claim('gpt-6.3-astra');
    const l = fakeLibrary();
    for (const mark of [1, 2, 12, 20]) {
      const r = { ...gradeReplies(samples(mark), { model: c.id, library: l }) };
      for (const lang of ['zh', 'en']) {
        const { head, lines } = explain(r, lang);
        assert.ok(head && lines.length, `${mark} ${lang}`);
        assert.doesNotMatch(renderIdentify(r, { lang }), /undefined|null|NaN/);
        if (lang === 'en') assert.doesNotMatch([head, ...lines].join(), /[\u4e00-\u9fff]/);
      }
    }
    assert.deepStrictEqual([0.999, 0.89, 0.004, null].map(percent), ['>99%', '89%', '<1%', '-']);
  });
});

describe('ccfp identify: options', () => {
  it('reads the key from the environment only', () => {
    const base = { baseUrl: 'https://x/v1', model: 'm' };
    assert.match(identifyParams(base, {}).error, /没有 API key/);
    const { params } = identifyParams({ ...base, rounds: '9', reasoningEffort: 'high', api: 'anthropic' }, { ANTHROPIC_API_KEY: KEY });
    assert.deepStrictEqual([params.apiKey, params.rounds, params.maxTokens, params.stream, params.timeoutMs], [KEY, 3, 32000, true, 300000]);
    assert.strictEqual(identifyParams({ ...base, stream: false, concurrency: '1', rounds: '1' }, { CCFP_API_KEY: KEY }).params.concurrency, 1);
  });
  it('sets the exit code and saves reports without the key', async () => {
    const dir = tmp();
    const e = await fakeEndpoint(() => 2);
    const file = (f) => path.join(dir, f);
    const options = { baseUrl: e.base, model: 'gpt-6.3-astra', report: file('r.json'), output: file('r.md'), html: file('r.html'), history: file('h.jsonl'), failOnMismatch: true };
    const run = await cli(() => identify(options, { env: { CCFP_API_KEY: KEY }, load: async () => fakeLibrary() }));
    await e.close();
    assert.strictEqual(run.code, 2);
    for (const f of ['r.json', 'r.md', 'r.html', 'h.jsonl']) assert.ok(!fs.readFileSync(file(f), 'utf-8').includes(KEY), f);
    assert.match(fs.readFileSync(file('r.html'), 'utf-8'), /class="badge untrustworthy"/);
    const again = await cli(() => identify({ from: file('r.json'), output: file('r2.md'), lang: 'en' }, { load: async () => fakeLibrary() }));
    assert.match(again.out, /Probably another model: looks like gpt-6-luna/);
  });
  it('checks its input before it downloads the library', async () => {
    const load = async () => { throw new Error('must not be loaded'); };
    for (const options of [{}, { config: undefined, every: '1h', baseUrl: 'https://x', model: 'm' }, { grade: path.join(tmp(), 'none.md') }]) {
      const run = await cli(() => identify(options, { env: { CCFP_API_KEY: KEY }, load }));
      assert.strictEqual(run.code, 1);
      assert.doesNotMatch(run.out, /must not be loaded/);
    }
  });
  it('lists the models', async () => {
    const run = await cli(() => identify({ list: true, lang: 'en' }, { load: async () => fakeLibrary() }));
    assert.match(run.out, /9 models, 2026-12-27[\s\S]*- Kimi: kimi-k3/);
  });
});

describe('ccfp identify: pasted replies', () => {
  it('reads the sheet back', () => {
    for (const lang of ['zh', 'en']) {
      const set = generateChallenges(3);
      const text = makeSheet(lang, set, 's.md');
      assert.deepStrictEqual(parseSheet(text).map((s) => [s.prompt, s.expected_count, s.answer]), set.map((c) => [c.prompt, c.expected_count, '']));
      let n = 0;
      const filled = text.replace(/<!-- ccfp-reply -->/g, (m) => `${m}\n\n${reply(7)}\nreply ${++n}`).replace(/\n/g, '\r\n');
      const back = parseSheet(filled);
      assert.deepStrictEqual(back.map((s) => s.answer.split(/\r?\n/).at(-1)), ['reply 1', 'reply 2', 'reply 3']);
      assert.strictEqual(gradeReplies(back, { model: 'kimi-k3', library: fakeLibrary() }).verdict, 'match');
    }
  });
  it('does not overwrite a filled sheet, and refuses an empty one', async () => {
    const file = path.join(tmp(), 's.md');
    assert.strictEqual((await cli(() => identify({ sheet: file }))).code, 0);
    assert.strictEqual((await cli(() => identify({ sheet: file }))).code, 1);
    const empty = await cli(() => identify({ grade: file }, { load: async () => fakeLibrary() }));
    assert.match(empty.out, /没有回复/);
  });
});

describe('ccfp identify: several endpoints', () => {
  it('checks a config, keeps history and details, and skips what opted out', async () => {
    const dir = tmp();
    const good = await fakeEndpoint(() => 1);
    const bad = await fakeEndpoint(() => 2);
    const raw = {
      out_dir: 'runs', api_key_env: 'K', max_tokens: 500, model: 'gpt-6.3-astra',
      endpoints: [{ name: 'a', base_url: good.base }, { name: 'b', base_url: bad.base }, { name: 'c', base_url: good.base, api_key_env: 'MISSING' }, { name: 'd', base_url: good.base, identify: false }]
    };
    const round = await identifyAll(raw, { configDir: dir, env: { K: KEY }, library: fakeLibrary(), wait: 1 });
    await Promise.all([good.close(), bad.close()]);
    assert.ok(good.requests.every((q) => q.body.max_tokens === 8192), 'a small limit meant for ccfp probe is raised');
    assert.deepStrictEqual(round.results.map((x) => [x.name, x.error ? 'error' : x.result.verdict]), [['a', 'match'], ['b', 'mismatch'], ['c', 'error']]);
    const lines = fs.readFileSync(path.join(dir, 'runs', HISTORY_FILE), 'utf-8').trim().split('\n').map((l) => JSON.parse(l));
    assert.deepStrictEqual(lines.map((l) => [l.kind, l.name, l.verdict, l.suspect?.model || null]), [['identify', 'a', 'match', null], ['identify', 'b', 'mismatch', 'gpt-6-luna']]);
    assert.strictEqual(readCheck(path.join(dir, 'runs'), lines[1].id).verdict, 'mismatch');
    assert.strictEqual(readCheck(path.join(dir, 'runs'), '../../x'), null);
    for (const f of fs.readdirSync(path.join(dir, 'runs', 'identify'))) assert.ok(!fs.readFileSync(path.join(dir, 'runs', 'identify', f), 'utf-8').includes(KEY));
    // the other history commands skip these lines
    assert.strictEqual(lastRecordFor(lines, 'a | gpt-6.3-astra | openai'), null);
    assert.strictEqual(analyzeHistory(lines).length, 0);
  });
  it('keeps the newest 500 details', () => {
    const dir = tmp();
    fs.mkdirSync(path.join(dir, 'identify'));
    for (let i = 0; i < 505; i++) fs.writeFileSync(path.join(dir, 'identify', `20200101-${String(i).padStart(6, '0')}-abcdef.json`), '{}');
    fs.writeFileSync(path.join(dir, 'identify', 'mine.json'), '{}');
    const { id } = saveCheck(gradeReplies(samples(1), { model: 'gpt-6.3-astra', library: fakeLibrary() }), { outDir: dir, name: 'x', origin: 'cli' });
    const left = fs.readdirSync(path.join(dir, 'identify'));
    assert.ok(left.length === 501 && left.includes('mine.json') && left.includes(`${id}.json`) && !left.includes('20200101-000000-abcdef.json'));
  });
  it('tells the group about a swap once, and when it is over', () => {
    const l = fakeLibrary();
    const x = (mark, n = 1) => ({ name: 'e', result: conclude(Array.from({ length: n }, () => round(mark, claim('gpt-6.3-astra'), l)), { claim: claim('gpt-6.3-astra') }) });
    const full = (r) => ({ ...r, result: { claim: claim('gpt-6.3-astra'), ranking: [], signals: [], rounds: [], library: { models: 9 }, ...r.result } });
    let known = {};
    const step = (r) => { const { events, next } = identifyEvents([r], known); known = next; return events.map((e) => e.kind); };
    assert.deepStrictEqual(step(full(x(1))), []);
    assert.deepStrictEqual(step(full(x(2, 2))), ['changed']);
    assert.deepStrictEqual(step(full(x(2, 2))), []);
    assert.deepStrictEqual(step(full(x(12))), [], 'no conclusion ends nothing');
    assert.deepStrictEqual(step({ name: 'e', error: 'HTTP 503' }), ['failed']);
    assert.deepStrictEqual(step({ name: 'e', error: 'HTTP 503' }), []);
    assert.deepStrictEqual(step(full(x(1))), ['recovered']);
    assert.deepStrictEqual(step(full(x(1))), []);
  });
  it('sends its own words and remembers them apart from ccfp watch', async () => {
    const dir = tmp();
    const got = [];
    const hook = http.createServer(async (req, res) => { let b = ''; for await (const c of req) b += c; got.push(JSON.parse(b)); res.end('ok'); });
    await new Promise((r) => hook.listen(0, '127.0.0.1', r));
    const bad = await fakeEndpoint(() => 2);
    const raw = { lang: 'zh', notify: [{ url_env: 'HOOK', type: 'json' }], endpoints: [{ name: '甲', base_url: bad.base, model: 'gpt-6.3-astra' }] };
    const env = { CCFP_API_KEY: KEY, HOOK: `http://127.0.0.1:${hook.address().port}/x` };
    for (let i = 0; i < 2; i++) {
      const round = await identifyAll(raw, { configDir: dir, env, library: fakeLibrary(), wait: 1 });
      await notifyRound(round, round.settings.notify, { env, about: IDENTIFY_MESSAGES, wait: 1 });
    }
    await bad.close();
    hook.close();
    assert.strictEqual(got.length, 1, 'the second round is no news');
    assert.match(got[0].text, /甲[\s\S]*更像 gpt-6-luna[\s\S]*identify-history\.jsonl/);
    assert.deepStrictEqual(got[0].endpoints[0], { name: '甲', verdict: 'mismatch', closest: 'gpt-6-luna', confidence: 0.97, suspect: 'gpt-6-luna' });
    assert.ok(fs.existsSync(path.join(dir, 'ccfp-runs', 'identify-notify-state.json')) && !fs.existsSync(path.join(dir, 'ccfp-runs', 'notify-state.json')));
    assert.ok(!JSON.stringify(got).includes(KEY));
  });
  it('keeps one record per check', () => {
    const rec = checkRecord(gradeReplies(samples(7), { library: fakeLibrary() }), { origin: 'paste' });
    assert.deepStrictEqual([rec.kind, rec.verdict, rec.top.model, rec.expect, rec.endpoint], ['identify', 'named', 'kimi-k3', null, null]);
  });
});
