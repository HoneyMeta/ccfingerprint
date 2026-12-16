import { describe, it } from 'node:test';
import assert from 'node:assert';
import fs from 'fs';
import http from 'node:http';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { buildSubmission, parseSubmission, aggregate, compareWithCommunity, validateCommunity, taskIdsOf, MARKER, RULES } from '../src/community.js';
import { routeOf, communityModel, submissionFrom, fetchCommunity, outcomeText, compareRounds, postWithGh } from '../src/community-client.js';
import { generatorId, runIq } from '../src/iq.js';
import { main } from '../.github/scripts/community-aggregate.mjs';
import { fakeFetch, rng } from './helpers/fake-api.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLI = path.join(ROOT, 'bin', 'ccfp.js');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ccfp-co-'));
const GEN = generatorId('quick');
const NOW = Date.parse('2026-12-16T05:00:00Z');
const DAY = 86400000;
const u = rng(42);

// one quick round: hard tasks pass with probability pHard, reasoning tokens around `tok`
function round(pHard, tok = 3000) {
  return Object.fromEntries(taskIdsOf('quick').map((id) => {
    const hard = /-L3/.test(id);
    const rt = Math.round((hard ? tok : tok / 3) * (0.6 + 0.8 * u()));
    return [id, [u() < (hard ? pHard : 0.98) ? 1 : 0, rt, rt + 40]];
  }));
}
let nextSeed = 1000;
function comment(login, daysAgo, { pHard = 0.9, tok = 3000, route = 'official', accountAgeDays = 400, hidden = false, type = 'User', ...over } = {}) {
  const created = NOW - daysAgo * DAY - 3600000;
  const { body } = buildSubmission({
    ccfp: '2.10.0', gen: GEN, at: new Date(created - 600000).toISOString(), model: 'gpt-6.1', protocol: 'openai', effort: 'high',
    level: 'quick', lang: 'zh', route, returned: 'gpt-6.1-2026-08-07', seed: nextSeed++, tasks: round(pHard, tok), ...over
  });
  return { body, createdAt: new Date(created).toISOString(), lastEditedAt: null, isMinimized: hidden, author: { __typename: type, login, createdAt: new Date(created - accountAgeDays * DAY).toISOString() } };
}
function healthy() {
  const out = [];
  for (const [i, login] of ['acct1', 'acct2', 'acct3', 'acct4', 'acct5', 'acct6'].entries()) for (let d = 1 + i; d <= 26; d += 4) out.push(comment(login, d));
  return out;
}
const mine = (n, ...args) => Array.from({ length: n }, () => ({ tasks: round(...args) }));

describe('community: submission format', () => {
  it('round-trips and carries no key, URL, prompt or answer', () => {
    const c = comment('alice', 1);
    const r = parseSubmission(c.body.replace(/\n/g, '\r\n')); // GitHub may store CRLF
    assert.ok(r.ok, r.reason);
    assert.strictEqual(r.entry.model, 'gpt-6.1');
    assert.ok(c.body.startsWith(MARKER) && c.body.length < 1200);
    assert.ok(!/https?:|sk-|base_url|endpoint/i.test(c.body));
  });

  it('refuses anything that is not exactly the schema', () => {
    const good = parseSubmission(comment('a', 1).body).entry;
    const body = (p) => `${MARKER}\n\`\`\`json\n${typeof p === 'string' ? p : JSON.stringify(p)}\n\`\`\`\n`;
    assert.ok(parseSubmission(body(good)).ok);
    const tasks = (over) => ({ ...good, tasks: { ...good.tasks, ...over } });
    const cases = [
      ['no-marker', '```json\n{}\n```'], ['no-block', `${MARKER}\nhello`], ['json', body('{not json')], ['shape', body('[1,2,3]')],
      ['unknown-key', body({ ...good, note: 'hi' })], ['version', body({ ...good, v: 2 })],
      ['model', body({ ...good, model: 'gpt-6.1"; rm -rf / #' })], ['model', body({ ...good, model: '<img src=x onerror=alert(1)>' })],
      ['gen', body({ ...good, gen: '$(curl evil)' })], ['effort', body({ ...good, effort: '${{ secrets.X }}' })],
      ['returned', body({ ...good, returned: 'a b`whoami`' })], ['returned', body({ ...good, route: 'other' })], // relays never send it
      ['task-ids', body(tasks({ 'extra-L9': [1, 1, 1] }))], ['task', body(tasks({ 'mul-L2': [2, 1, 1] }))], ['task', body(tasks({ 'mul-L2': [1, -5, 1] }))], ['task', body(tasks({ 'mul-L2': [1, 1e12, 1] }))],
      ['task-ids', body(JSON.stringify(good).replace('"tasks":{', '"tasks":{"__proto__":{"x":1},'))],
      ['errors', body({ ...good, errors: 3 })], ['seed', body({ ...good, seed: 1.5 })], ['at', body({ ...good, at: 'yesterday' })], ['size', body({ ...good, model: 'x'.repeat(9000) })]
    ];
    for (const [reason, text] of cases) assert.deepStrictEqual(parseSubmission(text), { ok: false, reason });
  });
});

describe('community: aggregation', () => {
  it('claims nothing below 5 accounts and 10 rounds', () => {
    const g = aggregate([comment('a1', 1), comment('a1', 2), comment('a2', 1), comment('a3', 3)], { now: NOW }).groups[0];
    assert.deepStrictEqual([g.official.status, g.official.tasks, g.official.change.verdict], ['insufficient', undefined, 'insufficient']);
    assert.deepStrictEqual(compareWithCommunity(g, mine(1, 0.2)), { outcome: 'insufficient', accounts: 3, rounds: 3 }); // a1's second round is over its one-third share
    assert.strictEqual(compareWithCommunity(undefined, []).outcome, 'no-group');
  });

  it('pools a healthy group, writes the same bytes all day, names nobody, and tells "your line" from "consistent"', () => {
    const cs = healthy();
    const out = aggregate(cs, { now: NOW });
    assert.strictEqual(JSON.stringify(out), JSON.stringify(aggregate([...cs].reverse(), { now: NOW + 5 * 3600000 })));
    assert.ok(!/acct\d/.test(JSON.stringify(out)));
    const g = out.groups[0];
    assert.deepStrictEqual([g.official.status, g.official.accounts, g.official.change.verdict], ['ok', 6, 'normal']);
    assert.strictEqual(compareWithCommunity(g, mine(1, 0.9)).outcome, 'consistent');
    assert.strictEqual(compareWithCommunity(g, mine(3, 0.2)).outcome, 'your-line');
    const lazy = compareWithCommunity(g, mine(3, 0.9, 1200));
    assert.deepStrictEqual([lazy.outcome, lazy.row.tok.metric], ['your-line', 'rt']);
  });

  it('several accounts dropping together is a change on the official side; one account alone never is', () => {
    const before = healthy().filter((c) => Date.parse(c.createdAt) < NOW - 5 * DAY);
    const drop = (logins) => logins.flatMap((login) => [0.2, 1.2, 2.2, 3.2].map((d) => comment(login, d, { pHard: 0.35, tok: 1500 })));
    const g = aggregate([...before, ...drop(['acct1', 'acct2', 'acct3', 'acct4'])], { now: NOW }).groups[0];
    assert.ok(['suspect', 'confirmed'].includes(g.official.change.verdict), JSON.stringify(g.official.change));
    assert.ok(g.official.change.recent.accounts >= 3);
    assert.strictEqual(compareWithCommunity(g, mine(1, 0.35)).outcome, 'official-changed');
    const alone = aggregate([...before, ...drop(['acct1'])], { now: NOW }).groups[0];
    assert.strictEqual(alone.official.change.verdict, 'normal');
  });

  it('one account cannot move a group: outliers, copies, bots, new accounts, hidden, late and edited comments', () => {
    const cs = healthy();
    for (let d = 0.3; d < 20; d++) cs.push(comment('forger', d, { pHard: 0, tok: 50 }));
    const first = cs.find((c) => c.author.login === 'forger');
    cs.push({ ...first, author: { ...first.author, login: 'parrot' }, createdAt: new Date(Date.parse(first.createdAt) + 3600000).toISOString() });
    cs.push(comment('newbie', 1, { accountAgeDays: 3, pHard: 0 }), comment('robot', 1, { type: 'Bot', pHard: 0 }), comment('spam', 1, { hidden: true, pHard: 0 }));
    cs.push({ ...comment('late', 1), createdAt: new Date(NOW + 10 * DAY).toISOString() });
    const old = comment('editor', 12, { pHard: 0 });
    cs.push({ ...old, lastEditedAt: new Date(Date.parse(old.createdAt) + 5 * DAY).toISOString() }); // rewriting history
    const typo = comment('acct1', 0.1);
    cs.push({ ...typo, lastEditedAt: new Date(Date.parse(typo.createdAt) + 60000).toISOString() }); // a quick fix is fine
    cs.push({ body: 'thanks for the tool!', createdAt: new Date(NOW).toISOString(), author: { __typename: 'User', login: 'chat', createdAt: '2020-01-01T00:00:00Z' } });
    cs.push({ body: MARKER, createdAt: new Date(NOW).toISOString(), author: null });
    const out = aggregate(cs, { now: NOW });
    const g = out.groups[0].official;
    assert.deepStrictEqual([g.status, g.excluded_accounts, g.accounts, g.change.verdict], ['ok', 1, 6, 'normal']);
    assert.ok(g.hard[0] / g.hard[1] > 0.8);
    assert.deepStrictEqual(out.counts.rejected, { duplicate: 1, 'new-account': 1, author: 2, hidden: 1, time: 1, edited: 1 });
  });

  it('two honest camps that disagree give no claim; relays are kept apart', () => {
    const camps = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].flatMap((login, i) => [1, 5, 9, 13, 17, 21].map((d) => comment(login, d + i / 10, { pHard: i < 4 ? 0.97 : 0.3 })));
    const split = aggregate(camps, { now: NOW }).groups[0];
    assert.strictEqual(split.official.status, 'inconsistent');
    assert.strictEqual(compareWithCommunity(split, mine(1, 0.9)).outcome, 'inconsistent');
    const cs = [...healthy(), ...['r1', 'r2', 'r3'].map((login) => comment(login, 2, { route: 'other', pHard: 0.1 }))];
    const g = aggregate(cs, { now: NOW }).groups[0];
    assert.deepStrictEqual([g.other.accounts, g.official.accounts], [3, 6]);
    assert.ok(g.official.hard[0] / g.official.hard[1] > 0.8);
  });

  it('a returned model named like an object property is only a key', () => {
    const cs = healthy().map((c) => ({ ...c, body: c.body.replace('gpt-6.1-2026-08-07', 'constructor') }));
    const g = aggregate(cs, { now: NOW }).groups[0];
    assert.strictEqual(g.official.returned.constructor, g.official.rounds);
  });

  it('the published file passes the client\'s own validation; damaged groups are dropped', () => {
    const out = aggregate(healthy(), { now: NOW, submit: { number: 7, id: 'D_kwDO1', url: 'https://github.com/HoneyMeta/ccfingerprint/discussions/7' } });
    assert.deepStrictEqual(out.rules, RULES);
    const v = validateCommunity(JSON.parse(JSON.stringify(out)));
    assert.deepStrictEqual([v.groups.length, v.submit.number, v.as_of], [1, 7, '2026-12-16']);
    const broken = (f) => {
      const x = JSON.parse(JSON.stringify(out));
      f(x);
      return validateCommunity(x);
    };
    assert.strictEqual(broken((x) => { x.schema = 2; }), null);
    assert.strictEqual(broken((x) => { x.groups[0].model = '<b>x</b>'; }).groups.length, 0);
    assert.strictEqual(broken((x) => { x.groups[0].official.hard = [5, 1]; }).groups.length, 0);
    assert.strictEqual(broken((x) => { delete x.groups[0].official.tasks; }).groups.length, 0);
    assert.strictEqual(broken((x) => { x.submit.url = 'https://evil.example/discussions/7'; }).submit, null);
  });
});

describe('community: client', () => {
  const file = (over = {}) => JSON.stringify({ ...aggregate(healthy(), { now: NOW, submit: { number: 7, id: 'D_kwDO1', url: 'https://github.com/HoneyMeta/ccfingerprint/discussions/7' } }), ...over });
  const server = (answers) => {
    const impl = async (url) => {
      impl.urls.push(new URL(url).host);
      const a = answers[impl.urls.length - 1] ?? answers[answers.length - 1];
      if (a === 'down') throw new Error('offline');
      return typeof a === 'number' ? { ok: false, status: a } : { ok: true, status: 200, text: async () => a };
    };
    impl.urls = [];
    return impl;
  };

  it('official hosts match exactly; models get one canonical name; unknown relay aliases stay private', () => {
    assert.deepStrictEqual(['https://api.openai.com/v1/chat/completions', 'https://api.anthropic.com/v1/messages'].map(routeOf), ['official', 'official']);
    for (const bad of ['https://api.openai.com.evil.example/v1', 'http://api.openai.com/v1', 'https://api.openai.com:8443/v1', 'https://x.openai.azure.com/openai', 'nonsense']) assert.strictEqual(routeOf(bad), 'other', bad);
    assert.strictEqual(communityModel('claude-opus-5-5-20260922', 'other'), communityModel('anthropic/claude-opus-5.5', 'official'));
    assert.match(communityModel('claude-opus-5-5', 'other'), /^claude-opus-5\.5$/);
    assert.strictEqual(communityModel('my-secret-relay-special', 'other'), null);
    assert.strictEqual(communityModel('Brand.New/Model_1', 'official'), 'brand.new-model-1');
  });

  it('builds a submission from a real iq report and refuses what would not count', async () => {
    const report = (opts = {}, state = {}) => runIq({ baseUrl: 'https://api.openai.com/v1', apiKey: 'sk-x', model: 'gpt-6.1', lang: 'en', level: 'quick', seed: 11, context: 0, reasoningEffort: 'high', retries: 0, fetchImpl: fakeFetch({ model: 'gpt-6.1-2026-08-07', ...state }), ...opts });
    const good = await report();
    const s = submissionFrom(good);
    assert.ok(!s.error, s.error);
    assert.deepStrictEqual([s.payload.route, s.payload.effort, s.payload.returned, s.payload.lang], ['official', 'high', 'gpt-6.1-2026-08-07', 'en']);
    const relay = submissionFrom(await report({ baseUrl: 'https://relay.example/v1' }));
    assert.deepStrictEqual([relay.payload.route, relay.payload.returned], ['other', undefined]);
    assert.ok(!relay.body.includes('relay.example'));
    const refused = [
      [{ kind: 'x' }, /not a ccfp iq report/], [{ ...good, source: 'sheet' }, /sheet/], [{ ...good, generator: undefined }, /no generator id/], [{ ...good, generator: '1.000000000000' }, /another task generator/],
      [await report({ maxTokens: 900 }), /--max-tokens/], [await report({}, { fail: true }), /too many failed/], [{ ...good, generated_at: new Date(Date.now() - 3 * DAY).toISOString() }, /older than 48/],
      [await report({ baseUrl: 'https://relay.example/v1', model: 'my-secret-relay-special' }), /identity table/]
    ];
    for (const [r, why] of refused) assert.match(submissionFrom(r).error || '', why);
  });

  it('fetches from GitHub, falls back to Gitee, then to a cache, and never throws', async () => {
    const dir = tmp();
    const get = (answers, over = {}) => {
      const fetchImpl = server(answers);
      return fetchCommunity({ dir, fetchImpl, now: NOW, env: {}, ...over }).then((r) => ({ ...r, hosts: fetchImpl.urls }));
    };
    const nothing = await get(['down']);
    assert.deepStrictEqual([nothing.data, nothing.hosts], [null, ['raw.githubusercontent.com', 'gitee.com']]);
    for (const bad of ['not json', '{"schema":2}', 'x'.repeat(2.2e6), 404]) assert.strictEqual((await get([bad])).data, null);
    const mirror = await get(['down', file()]);
    assert.ok(mirror.data && /gitee/.test(mirror.source));
    const cached = await get(['down'], { now: NOW + 3600000 });
    assert.deepStrictEqual([cached.hosts, cached.stale], [[], false]);
    const stale = await get(['down'], { now: NOW + 5 * 3600000 });
    assert.deepStrictEqual([stale.hosts.length, stale.stale, !!stale.data], [2, true, true]);
    assert.strictEqual((await get(['down'], { now: NOW + 8 * DAY })).data, null);
    assert.strictEqual((await get([file()], { refresh: true, now: NOW + 3600000 })).hosts.length, 1);
    const absent = path.join(dir, 'nope');
    await get([file()], { dir: absent });
    assert.ok(!fs.existsSync(absent)); // looking something up does not create a directory
  });

  it('words every outcome, always with the self-reported note', async () => {
    const meta = { endpoint: 'https://relay.example/v1/chat/completions', model: 'gpt-6.1', protocol: 'openai', effort: 'high', level: 'quick', lang: 'zh', gen: GEN };
    const ask = (rounds, m = meta, body = file(), more = {}) => compareRounds(rounds, m, { dir: tmp(), fetchImpl: server([body]), now: NOW, env: {}, ...more });
    const weak = await ask(mine(3, 0.2));
    assert.strictEqual(weak.outcome, 'your-line');
    assert.match(weak.text, /你用的这条线路上/);
    assert.match((await ask(mine(3, 0.2), { ...meta, endpoint: 'https://api.openai.com/v1/chat/completions' })).text, /你走的也是官方接口/);
    const fine = await ask(mine(2, 0.9), meta, file(), { anchor: 'confirmed' });
    assert.deepStrictEqual([fine.outcome, /录制锚点之后/.test(fine.text)], ['consistent', true]);
    assert.strictEqual((await ask(mine(1, 0.9), { ...meta, effort: 'low' })).outcome, 'no-group');
    assert.strictEqual((await ask(mine(1, 0.9), meta, 'broken')).outcome, 'unavailable');
    const change = { kind: 'accuracy', p: 3e-6, ratio: null, since: '2026-12-12', recent: { accounts: 4, hard: [20, 64] }, earlier: { hard: [130, 144] } };
    const changed = outcomeText({ outcome: 'official-changed', change });
    assert.match(changed, /2026-12-12 起也下降了（4 个账号，难题 90% → 31%/);
    for (const t of [weak.text, fine.text, changed, outcomeText({ outcome: 'insufficient', accounts: 1, rounds: 1 }), outcomeText({ outcome: 'inconsistent' })]) assert.match(t, /self-reported/);
  });

  it('posts through gh as an argument array, body intact, and reports why it could not', () => {
    const thread = { id: 'D_kwDO1' };
    const { body } = comment('a', 1);
    const seen = [];
    const gh = (results) => (cmd, args, opts) => {
      seen.push({ cmd, args, shell: opts.shell });
      return results[seen.length - 1];
    };
    const ok = postWithGh(thread, body, gh([{ status: 0 }, { status: 0 }, { status: 0, stdout: '{"data":{"addDiscussionComment":{"comment":{"url":"https://github.com/x"}}}}' }]));
    assert.deepStrictEqual(ok, { ok: true, url: 'https://github.com/x' });
    assert.ok(seen.every((c) => c.cmd === 'gh' && !c.shell));
    assert.ok(seen[2].args.includes(`body=${body}`) && seen[2].args.includes('id=D_kwDO1'));
    const tries = (results) => {
      seen.length = 0;
      return postWithGh(thread, body, gh(results));
    };
    assert.strictEqual(tries([{ status: null, error: new Error('ENOENT') }]).reason, 'no-gh');
    assert.strictEqual(tries([{ status: 0 }, { status: 1 }]).reason, 'no-login');
    assert.deepStrictEqual(tries([{ status: 0 }, { status: 0 }, { status: 1, stdout: '', stderr: 'gh: Resource not accessible\nmore' }]), { ok: false, reason: 'failed', detail: 'gh: Resource not accessible' });
  });

  it('CLI: submit sends nothing without --yes; compare lists the groups', async () => {
    const dir = tmp();
    const posts = [];
    const web = http.createServer((req, res) => {
      posts.push(`${req.method} ${req.url}`);
      res.end(file());
    });
    await new Promise((r) => web.listen(0, '127.0.0.1', r));
    const run = (...args) => new Promise((resolve) => {
      const p = spawn(process.execPath, [CLI, ...args], { cwd: dir, env: { ...process.env, CCFP_COMMUNITY_URL: `http://127.0.0.1:${web.address().port}/community.json` } });
      let out = '';
      let err = '';
      p.stdout.on('data', (d) => (out += d));
      p.stderr.on('data', (d) => (err += d));
      p.on('close', (code) => resolve({ code, out, err }));
    });
    try {
      const report = await runIq({ baseUrl: 'https://relay.example/v1', apiKey: 'k', model: 'gpt-6.1', lang: 'en', level: 'quick', seed: 11, context: 0, fetchImpl: fakeFetch({}) });
      fs.writeFileSync(path.join(dir, 'iq.json'), JSON.stringify(report));
      const s = await run('community', 'submit', 'iq.json');
      assert.strictEqual(s.code, 0, s.err);
      assert.ok(parseSubmission(s.out).ok); // stdout is the comment, ready to paste
      assert.match(s.err, /现在什么都没有发送/);
      assert.match(s.err, /discussions\/7/);
      assert.deepStrictEqual(posts, ['GET /community.json']);
      const c = await run('community', 'compare');
      assert.match(c.out, /\| gpt-6\.1 \| openai \| high \| quick \| zh \| 6 个账号/);
      assert.match((await run('community', 'compare', 'iq.json', '--lang', 'en')).out, /No community data for these parameters/);
      assert.strictEqual((await run('community', 'submit')).code, 1);
      assert.strictEqual((await run('community', 'submit', '--name', '../x')).code, 1);
    } finally {
      web.close();
    }
  });
});

describe('community: aggregation workflow', () => {
  const env = { GITHUB_REPOSITORY: 'o/r', GH_TOKEN: 't0ken', SUBMIT_DISCUSSION: '7' };
  function fakeGitHub({ category = true } = {}) {
    const all = Array.from({ length: 250 }, (_, i) => comment(`acct${i % 8}`, i % 20));
    const chat = [{ createdAt: new Date(NOW).toISOString(), isMinimized: false, body: 'How do I submit? $(rm -rf /) ${{ secrets.GITHUB_TOKEN }}', author: { __typename: 'User', login: 'curious', createdAt: '2021-01-01T00:00:00Z' } }];
    const thread = (id, number) => ({ id, number, url: `https://github.com/HoneyMeta/ccfingerprint/discussions/${number}`, closed: false });
    const impl = async (url, init) => {
      const { query, variables } = JSON.parse(init.body);
      impl.calls.push(variables);
      let repository;
      let node;
      if (query.includes('discussionCategories')) repository = { hasDiscussionsEnabled: true, discussionCategories: { nodes: [{ id: 'DIC_0', slug: 'general' }, ...(category ? [{ id: 'DIC_1', slug: 'community-baseline' }] : [])] } };
      else if (query.includes('discussions(')) repository = variables.cat === 'DIC_1' && { discussions: { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [thread('D_readme', 6), thread('D_submit', 7)] } };
      else {
        const list = variables.id === 'D_submit' ? all : chat;
        const start = Number(variables.after || 0);
        node = { comments: { pageInfo: { hasNextPage: start + 100 < list.length, endCursor: String(start + 100) }, nodes: list.slice(start, start + 100) } };
      }
      return { ok: true, status: 200, json: async () => ({ data: { repository, node } }) };
    };
    impl.calls = [];
    return impl;
  }

  it('pages through every thread, is idempotent within a day, and leaks nothing', async () => {
    const dir = tmp();
    const read = (f) => fs.readFileSync(path.join(dir, f), 'utf-8');
    const f = fakeGitHub();
    const r = await main({ env, out: path.join(dir, 'a.json'), fetchImpl: f, now: NOW });
    await main({ env, out: path.join(dir, 'b.json'), fetchImpl: f, now: NOW + 7200000 });
    assert.strictEqual(read('a.json'), read('b.json'));
    assert.strictEqual(f.calls.filter((c) => c.id === 'D_submit').length, 6); // 250 comments = 3 pages, twice
    assert.deepStrictEqual([r.submit.number, r.submit.id, r.groups.length, r.groups[0].official.accounts], [7, 'D_submit', 1, 8]);
    assert.ok(!/t0ken|acct\d|curious|rm -rf/.test(read('a.json')));
    assert.strictEqual(validateCommunity(JSON.parse(read('a.json'))).groups.length, 1);
  });

  it('publishes an empty file without the category and fails on a wrong thread number', async () => {
    const out = path.join(tmp(), 'a.json');
    const r = await main({ env, out, fetchImpl: fakeGitHub({ category: false }), now: NOW });
    assert.deepStrictEqual([r.groups.length, r.submit], [0, null]);
    await assert.rejects(main({ env: { ...env, SUBMIT_DISCUSSION: '99' }, out, fetchImpl: fakeGitHub(), now: NOW }), /not an open thread/);
  });

  it('the workflow runs on a timer only, with minimal permissions and pinned actions', () => {
    const yml = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'community-baseline.yml'), 'utf-8');
    assert.match(yml, /^permissions: \{\}$/m);
    assert.match(yml.match(/^on:\n([\s\S]*?)\n\n/m)?.[1] || yml.replace(/\r/g, '').match(/^on:\n([\s\S]*?)\n\n/m)[1], /^ {2}schedule:\n {4}- cron: .*\n {2}workflow_dispatch:$/);
    assert.ok(!/github\.event|secrets\./.test(yml));
    const uses = [...yml.matchAll(/uses: (\S+)/g)].map((m) => m[1]);
    assert.ok(uses.length && uses.every((x) => /^actions\/[a-z-]+@[0-9a-f]{40}$/.test(x)), uses.join(' '));
  });
});
