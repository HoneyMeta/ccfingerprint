import { after, describe, it } from 'node:test';
import assert from 'node:assert';
import fs from 'fs';
import http from 'node:http';
import os from 'os';
import path from 'path';
import { createApp } from '../src/ui.js';
import { fakeEndpoint, fakeLibrary, reply } from './helpers/fake-models.js';

const KEY = 'sk-very-secret-000';
const PASTED = 'sk-pasted-secret-111';
const open = [];
after(() => Promise.all(open.map((x) => x.close())));

async function start(config, { env = { CCFP_API_KEY: KEY }, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccfp-ui-')), ...options } = {}) {
  const file = path.join(dir, 'ccfp.config.json');
  if (config) fs.writeFileSync(file, typeof config === 'string' ? config : JSON.stringify(config));
  const app = createApp({ configFile: file, env, load: async () => fakeLibrary(), wait: 1, tick: 20, ...options });
  const url = new URL(await app.listen(0));
  open.push(app);
  const call = async (path_, body, headers = {}) => {
    const res = await fetch(`${url.origin}/api/${path_}`, { method: body ? 'POST' : 'GET', headers: { 'x-ccfp-token': app.token, ...(body ? { 'content-type': 'application/json' } : {}), ...headers }, body: body && (typeof body === 'string' ? body : JSON.stringify(body)) });
    const text = await res.text();
    assert.ok(!text.includes(KEY) && !text.includes(PASTED), 'an answer contains a key');
    return { status: res.status, json: JSON.parse(text) };
  };
  const idle = async (more = () => true) => {
    for (let i = 0; i < 1500; i++) {
      const { json } = await call('state');
      if (!json.jobs.some((j) => ['queued', 'running'].includes(j.state)) && more(json)) return json;
      await new Promise((r) => setTimeout(r, 20));
    }
    throw new Error('still busy');
  };
  return { app, url, dir, file, call, idle, read: () => JSON.parse(fs.readFileSync(file, 'utf-8')) };
}
const endpoint = async (...args) => {
  const e = await fakeEndpoint(...args);
  open.push(e);
  return e;
};
// a request with a Host header of our choice (fetch does not allow that)
const raw = (url, headers) => new Promise((ok, no) => {
  http.get({ host: '127.0.0.1', port: url.port, path: '/api/state', headers }, (res) => { res.resume(); ok(res.statusCode); }).on('error', no);
});
const filesIn = (dir) => fs.readdirSync(dir, { recursive: true }).map((f) => path.join(dir, String(f))).filter((f) => fs.statSync(f).isFile());

describe('ccfp ui: who may talk to it', () => {
  it('listens on this computer only and wants the token', async () => {
    const { app, url, call } = await start();
    assert.strictEqual(app.server.address().address, '127.0.0.1');
    assert.ok(url.hash.startsWith('#t=') && url.hash.length > 30);
    assert.strictEqual((await call('state')).status, 200);
    for (const t of ['', 'x', `${app.token}x`, app.token.slice(0, -1)]) assert.strictEqual((await call('state', null, { 'x-ccfp-token': t })).status, 401);
  });
  it('refuses another host name, also with the token', async () => {
    const { app, url } = await start();
    const headers = { 'x-ccfp-token': app.token };
    assert.strictEqual(await raw(url, { ...headers, host: `localhost:${url.port}` }), 200);
    for (const host of [`evil.example.com:${url.port}`, 'evil.example.com', `127.0.0.1:${Number(url.port) + 1}`]) assert.strictEqual(await raw(url, { ...headers, host }), 403);
  });
  it('serves its three files and nothing else, with a strict policy', async () => {
    const { url } = await start();
    for (const [p, type] of [['/', /html/], ['/app.js', /javascript/], ['/app.css', /css/]]) {
      const res = await fetch(url.origin + p);
      assert.match(res.headers.get('content-type'), type);
      assert.match(res.headers.get('content-security-policy'), /default-src 'none'/);
      assert.strictEqual(res.headers.get('access-control-allow-origin'), null);
      const text = await res.text();
      assert.doesNotMatch(text, /https?:\/\/(?!www\.w3\.org|relay\.example\.com|127\.0\.0\.1)/, `${p} loads nothing from outside`);
      if (p === '/app.js') assert.doesNotMatch(text, /innerHTML|insertAdjacentHTML|outerHTML|document\.write/);
      if (p === '/') assert.doesNotMatch(text, /<script(?! type="module" src)|style=| on\w+=/);
    }
    for (const p of ['/index.html', '/../package.json', '/%2e%2e/ui.js', '/ui-state.json']) assert.strictEqual((await fetch(url.origin + p)).status, 404);
  });
  it('takes JSON only', async () => {
    const { call } = await start();
    assert.strictEqual((await call('patrol', '{}', { 'content-type': 'text/plain' })).status, 415);
    assert.strictEqual((await call('patrol', '[1]')).status, 400);
    assert.strictEqual((await call('nothing', {})).status, 404);
  });
  it('moves to the next port when one is taken', async () => {
    const { url, dir } = await start();
    const second = createApp({ configFile: path.join(dir, 'x.json'), env: {}, load: async () => fakeLibrary() });
    open.push(second);
    assert.notStrictEqual(new URL(await second.listen(Number(url.port))).port, url.port);
  });
});

describe('ccfp ui: checks', () => {
  it('checks the endpoints of the config one after another', async () => {
    const [good, bad] = [await endpoint(() => 1), await endpoint(() => 2)];
    const { call, idle, dir } = await start({ model: 'gpt-6.3-astra', endpoints: [{ name: 'a', base_url: good.base }, { name: 'b', base_url: bad.base }, { name: 'c', base_url: good.base, api_key_env: 'NONE' }] });
    let s = (await call('state')).json;
    assert.deepStrictEqual(s.endpoints.map((e) => [e.name, e.key, e.last]), [['a', 'env', null], ['b', 'env', null], ['c', 'missing', null]]);
    assert.strictEqual((await call('check', { names: ['a', 'b', 'nobody'] })).status, 200);
    s = await idle();
    assert.deepStrictEqual(s.endpoints.map((e) => e.last?.verdict || null), ['match', 'mismatch', null]);
    assert.ok(s.endpoints[0].strip.length > 800 && s.endpoints[0].recent.length === 1);
    assert.strictEqual(s.jobs[0].items[1].result.suspect.model, 'gpt-6-luna');
    const h = (await call('history?verdict=mismatch')).json;
    assert.deepStrictEqual([h.total, h.records[0].name, h.records[0].origin, h.names], [1, 'b', 'ui', ['a', 'b']]);
    const d = (await call(`detail?id=${h.records[0].id}`)).json.result;
    assert.ok(d.words.zh.head && d.words.en.head && d.rounds.length === 2 && d.rounds[0].samples[0].numbers.length > 200);
    assert.match((await call(`report?id=${h.records[0].id}&lang=en`)).json.html, /<!doctype html>[\s\S]*looks like gpt-6-luna/);
    assert.strictEqual((await call('detail?id=../../ccfp.config')).status, 404);
    for (const f of filesIn(dir)) assert.ok(!fs.readFileSync(f, 'utf-8').includes(KEY), f);
  });
  it('checks an endpoint once with a pasted key and keeps the key out of everything', async () => {
    const e = await endpoint(() => 1);
    const { call, idle, dir } = await start(null, { env: {} });
    assert.strictEqual((await call('check', { base_url: e.base, model: 'gpt-6.3-astra' })).status, 400);
    assert.strictEqual((await call('check', { base_url: 'file:///x', model: 'm', key: PASTED })).status, 400);
    const { id } = (await call('check', { base_url: e.base, model: 'gpt-6.3-astra', key: PASTED })).json;
    const s = await idle();
    assert.strictEqual(s.jobs.find((j) => j.id === id).items[0].result.verdict, 'match');
    assert.strictEqual(e.requests[0].headers.authorization, `Bearer ${PASTED}`);
    assert.deepStrictEqual([s.checks, s.config.exists], [1, false]);
    for (const f of filesIn(dir)) assert.ok(!fs.readFileSync(f, 'utf-8').includes(PASTED), f);
  });
  it('finds the tools of this computer, checks one and adds it without writing the key', async () => {
    const e = await endpoint(() => 1);
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ccfp-ui-home-'));
    const settings = (base) => fs.writeFileSync(path.join(home, 'config.toml'), `model = "gpt-6.3-astra"\nmodel_provider = "x"\n[model_providers.x]\nbase_url = "${base}"\nwire_api = "chat"\nexperimental_bearer_token = "${PASTED}"\n`);
    settings(e.base);
    const { call, idle, dir, read } = await start(null, { env: { CODEX_HOME: home, CLAUDE_CONFIG_DIR: path.join(home, 'none'), GEMINI_CLI_HOME: home } });
    const { tools } = (await call('local')).json; // `call` fails when an answer holds the key
    assert.deepStrictEqual(tools.map((t) => [t.tool, t.base_url, t.ready]), [['codex', e.base, true]]);
    assert.strictEqual((await call('check', { local: 'claude-code', model: 'm' })).status, 400);
    assert.strictEqual((await call('check', { local: 'codex', model: 'gpt-6.3-astra', base_url: 'https://evil.example' })).status, 200);
    assert.strictEqual((await idle()).jobs[0].items[0].result.verdict, 'match');
    assert.strictEqual(e.requests[0].headers.authorization, `Bearer ${PASTED}`);

    const it_ = { name: 'Codex', base_url: e.base, api: 'openai', model: 'gpt-6.3-astra', key_from: 'codex' };
    assert.strictEqual((await call('endpoint', { ...it_, key_from: 'cursor' })).status, 400);
    assert.strictEqual((await call('endpoint', it_)).status, 200);
    assert.strictEqual(read().endpoints[0].key_from, 'codex');
    const one = async () => (await call('state')).json.endpoints[0];
    assert.deepStrictEqual([(await one()).key, (await one()).key_from], ['tool', 'Codex']);
    await call('check', { names: ['Codex'] });
    assert.strictEqual((await idle()).endpoints[0].last.verdict, 'match');
    for (const f of filesIn(dir)) assert.ok(!fs.readFileSync(f, 'utf-8').includes(PASTED), f);

    // an edit keeps the source of the key; when the tool moves on, its key stays away from the old address
    await call('endpoint', { ...it_, key_from: undefined, original: 'Codex', expect: 'gpt-6-luna' });
    assert.strictEqual((await one()).key, 'tool');
    settings('https://another.example/v1');
    assert.strictEqual((await one()).key, 'missing');
    const before = e.requests.length;
    await call('check', { names: ['Codex'] });
    await idle();
    assert.strictEqual(e.requests.length, before);
    await call('endpoint', { ...it_, key_from: undefined, original: 'Codex', key: KEY });
    assert.deepStrictEqual([(await one()).key, read().endpoints[0].key_from], ['memory', undefined]);
  });
  it('can be cancelled, also while it waits', async () => {
    const e = await endpoint(() => ({ status: 503 }));
    const { call, idle } = await start({ endpoints: [{ name: 'a', base_url: e.base, model: 'gpt-6.3-astra' }] }, { wait: 5000 });
    const [one, two] = [(await call('check', { names: ['a'] })).json.id, (await call('check', { names: ['a'] })).json.id];
    await call('cancel', { id: two });
    await call('cancel', { id: one });
    const s = await idle();
    assert.deepStrictEqual([s.jobs.map((j) => j.state), s.checks], [['cancelled', 'cancelled'], 0]);
    assert.strictEqual((await call('cancel', { id: 'x' })).status, 404);
  });
  it('says so when the library cannot be loaded', async () => {
    const e = await endpoint(() => 1);
    const { call, idle } = await start({ endpoints: [{ name: 'a', base_url: e.base, model: 'gpt-6.3-astra' }] }, { load: async () => { throw new Error('下载失败 / download failed'); } });
    await call('check', { names: ['a'] });
    const s = await idle();
    assert.deepStrictEqual([s.library.status, s.jobs[0].items[0].state, e.requests.length], ['error', 'failed', 0]);
  });
  it('identifies pasted replies', async () => {
    const { call } = await start();
    const { challenges } = (await call('challenges')).json;
    assert.strictEqual(challenges.length, 3);
    const grade = (mark, model) => call('grade', { model, replies: challenges.map((c) => ({ ...c, answer: reply(mark) })) });
    assert.strictEqual((await grade(7, 'kimi-k3')).json.result.verdict, 'match');
    assert.strictEqual((await grade(7, '')).json.result.verdict, 'named');
    assert.strictEqual((await call('grade', { replies: [{ answer: ' ' }] })).status, 400);
    assert.deepStrictEqual((await call('history?name=-')).json.records.map((r) => r.origin), ['paste', 'paste']);
  });
});

describe('ccfp ui: the config file', () => {
  const base = { base_url: 'https://relay.example.com/v1', model: 'kimi-k3' };
  it('creates the file, and never writes a pasted key', async () => {
    const { call, read, file } = await start(null, { env: {} });
    assert.strictEqual((await call('endpoint', { ...base, key: PASTED })).json.name, 'relay.example.com-kimi-k3');
    assert.deepStrictEqual(read(), { endpoints: [{ name: 'relay.example.com-kimi-k3', ...base }] });
    assert.ok(!fs.readFileSync(file, 'utf-8').includes(PASTED));
    assert.strictEqual((await call('state')).json.endpoints[0].key, 'memory');
  });
  it('keeps what it does not know, in the spelling of the file', async () => {
    const { call, read } = await start({ lang: 'en', fail_under: 60, endpoints: [{ name: 'official', baseUrl: 'https://api.example.com/v1', model: 'kimi-k3' }, { name: 'b', baseUrl: 'https://b.example.com/v1', model: 'kimi-k3', baseline: 'official', iq: true, anchor: 'x' }] });
    assert.strictEqual((await call('endpoint', { original: 'b', name: 'b2', base_url: 'https://c.example.com/v1', model: 'kimi-k3', expect: 'kimi-k3', api: 'openai', identify: false })).status, 200);
    assert.deepStrictEqual(read(), { lang: 'en', fail_under: 60, endpoints: [{ name: 'official', baseUrl: 'https://api.example.com/v1', model: 'kimi-k3' }, { name: 'b2', baseUrl: 'https://c.example.com/v1', model: 'kimi-k3', baseline: 'official', iq: true, anchor: 'x', expect: 'kimi-k3', identify: false }] });
    assert.strictEqual((await call('endpoint/delete', { name: 'official' })).status, 400, 'it is a baseline');
    assert.strictEqual((await call('endpoint/delete', { name: 'b2' })).status, 200);
    assert.strictEqual((await call('endpoint/delete', { name: 'official' })).status, 200);
    assert.deepStrictEqual(read().endpoints, []);
    assert.strictEqual((await call('state')).json.config.error, null);
  });
  it('drops a pasted key when the address changes', async () => {
    const { call } = await start(null, { env: {} });
    const key = async () => (await call('state')).json.endpoints[0].key;
    await call('endpoint', { ...base, name: 'a', key: PASTED });
    await call('endpoint', { ...base, original: 'a', name: 'renamed' });
    assert.strictEqual(await key(), 'memory');
    await call('endpoint', { ...base, original: 'renamed', name: 'renamed', base_url: 'https://other.example.com/v1' });
    assert.strictEqual(await key(), 'missing');
  });
  it('refuses bad input without touching the file', async () => {
    const { call, file } = await start({ endpoints: [{ name: 'a', ...base }] });
    const before = fs.readFileSync(file, 'utf-8');
    for (const bad of [{ ...base, name: 'a' }, { ...base, base_url: 'relay.example.com' }, { ...base, base_url: `https://x/v1?key=${PASTED}` }, { ...base, base_url: `https://u:${PASTED}@x/v1` }, { base_url: base.base_url }, { ...base, api: 'soap' }, { ...base, api_key_env: 'sk-not-a-name' }, { ...base, original: 'nobody' }]) {
      const r = await call('endpoint', bad);
      assert.ok([400, 404].includes(r.status) && r.json.error.zh && r.json.error.en, JSON.stringify(bad));
    }
    assert.strictEqual(fs.readFileSync(file, 'utf-8'), before);
  });
  it('shows a broken file and does not overwrite it', async () => {
    const { call, file } = await start('{ "endpoints": [ oops');
    assert.match((await call('state')).json.config.error, /ccfp\.config\.json/);
    assert.strictEqual((await call('endpoint', base)).status, 400);
    assert.strictEqual(fs.readFileSync(file, 'utf-8'), '{ "endpoints": [ oops');
  });
});

describe('ccfp ui: schedule', () => {
  it('checks at once, plans the next round, tells the group and remembers the switch', async () => {
    const got = [];
    const hook = http.createServer(async (req, res) => { let b = ''; for await (const c of req) b += c; got.push(JSON.parse(b)); res.end('ok'); });
    await new Promise((r) => hook.listen(0, '127.0.0.1', r));
    const bad = await endpoint(() => 2);
    const env = { CCFP_API_KEY: KEY, HOOK: `http://127.0.0.1:${hook.address().port}/` };
    const config = { notify: [{ url_env: 'HOOK', type: 'json' }], endpoints: [{ name: 'a', base_url: bad.base, model: 'gpt-6.3-astra' }, { name: 'no-key', base_url: bad.base, model: 'gpt-6.3-astra', api_key_env: 'NONE' }, { name: 'out', base_url: bad.base, model: 'gpt-6.3-astra', identify: false }] };
    const one = await start(config, { env });
    assert.strictEqual((await one.call('patrol', { every: '5s' })).status, 400);
    assert.strictEqual((await one.call('state')).json.patrol.endpoints, 1);
    await one.call('patrol', { on: true, every: '1h' });
    const s = await one.idle((x) => x.checks === 1);
    const until = Date.parse(s.patrol.next_at) - Date.now();
    assert.ok(until > 3400e3 && until <= 3600e3);
    assert.strictEqual(s.jobs[0].origin, 'patrol');
    for (let i = 0; i < 100 && !got.length; i++) await new Promise((r) => setTimeout(r, 20));
    assert.match(got[0].text, /gpt-6-luna/);
    assert.ok(!JSON.stringify(got).includes(KEY));
    // a restart keeps the plan, and does not start a round early
    const two = await start(null, { env, dir: one.dir });
    const again = (await two.call('state')).json.patrol;
    assert.deepStrictEqual([again.on, again.every, again.next_at], [true, '1h', s.patrol.next_at]);
    await two.call('patrol', { on: false });
    assert.strictEqual((await two.call('state')).json.patrol.next_at, null);
    hook.closeAllConnections();
    hook.close();
  });
});
