import { describe, it } from 'node:test';
import assert from 'node:assert';
import crypto from 'node:crypto';
import http from 'node:http';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { parseNotify, resolveSink, oneLanguage, roundEvents, roundText, buildRequest, replyError, send, notifyRound } from '../src/notify.js';
import { loadConfig } from '../src/run.js';
import { detectDrift } from '../src/history.js';

const CLI = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'ccfp.js');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ccfp-notify-'));
const TOKEN = 'very-secret-token';
const ok = (name, confidence = 90, drift = [], extra = {}) => ({ name, verdict: { confidence, level: confidence < 60 ? 'untrustworthy' : 'trustworthy' }, drift, ...extra });
const DRIFT = { kind: 'model-field', strong: true, message: '接口返回了新的 model 字段 x / new model field x' };

describe('notify config', () => {
  it('takes one entry, a list or just the variable name', () => {
    assert.deepStrictEqual(parseNotify(undefined), { sinks: [] });
    assert.deepStrictEqual(parseNotify('MY_HOOK').sinks, [{ type: null, urlEnv: 'MY_HOOK', secretEnv: null, on: 'change' }]);
    assert.deepStrictEqual(parseNotify([{ url_env: 'A', secret_env: 'S', on: 'always' }, { urlEnv: 'B', type: 'json' }]).sinks.map((s) => [s.urlEnv, s.secretEnv, s.on, s.type]), [['A', 'S', 'always', null], ['B', null, 'change', 'json']]);
  });
  it('refuses a webhook URL or secret in the file, and typos', () => {
    for (const bad of [`https://hooks.slack.com/${TOKEN}`, { url: 'https://x' }, { url_env: `https://x/${TOKEN}` }, { url_env: 'A', secret: TOKEN }, [{ webhook: 'https://x' }]]) {
      const { error } = parseNotify(bad);
      assert.match(error, /never put the webhook URL/);
      assert.ok(!error.includes(TOKEN));
    }
    assert.match(parseNotify({}).error, /url_env/);
    assert.match(parseNotify({ url_env: 'A', type: 'email' }).error, /type must be one of/);
    assert.match(parseNotify({ url_env: 'A', on: 'sometimes' }).error, /on must be one of/);
    assert.match(parseNotify({ url_env: 'A', secretenv: 'B' }).error, /unknown key/);
    assert.match(parseNotify(['A', 'A']).error, /listed twice/);
    assert.match(loadConfig({ notify: { url: 'https://x' }, endpoints: [{ baseUrl: 'https://x', model: 'm' }] }).error, /never put/);
  });
  it('recognises the service by its host and wants https', () => {
    const type = (url, extra = {}) => resolveSink({ urlEnv: 'U', secretEnv: null, on: 'change', type: null, ...extra }, { U: url }).type;
    assert.strictEqual(type('https://open.feishu.cn/open-apis/bot/v2/hook/x'), 'feishu');
    assert.strictEqual(type('https://open.larksuite.com/open-apis/bot/v2/hook/x'), 'feishu');
    assert.strictEqual(type('https://oapi.dingtalk.com/robot/send?access_token=x'), 'dingtalk');
    assert.strictEqual(type('https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=x'), 'wecom');
    assert.strictEqual(type('https://hooks.slack.com/services/x'), 'slack');
    assert.strictEqual(type('https://discord.com/api/webhooks/1/x'), 'discord');
    assert.strictEqual(type('https://evil-discord.com.example.org/x'), 'json');
    assert.strictEqual(type('http://192.168.1.5:5678/webhook/x'), 'json');
    assert.strictEqual(type('https://relay.example.com/x', { type: 'slack' }), 'slack');
    assert.throws(() => type('http://hooks.example.com/x'), /https/);
    assert.throws(() => resolveSink({ urlEnv: 'U' }, {}), /U is not set/);
    assert.throws(() => resolveSink({ urlEnv: 'U' }, { U: TOKEN }), (e) => !e.message.includes(TOKEN));
    assert.throws(() => resolveSink({ urlEnv: 'U', secretEnv: 'S' }, { U: 'https://x.example' }), /S is not set/);
  });
});

describe('what is worth a message', () => {
  it('reports changes every time, but a lasting state only when it starts and ends', () => {
    const o = { failUnder: 75 };
    let known = {};
    const step = (results) => {
      const r = roundEvents(results, known, o);
      known = r.next;
      return r.events.map((e) => [e.name, e.kind]);
    };
    assert.deepStrictEqual(step([ok('a'), ok('b')]), []);
    assert.deepStrictEqual(step([ok('a', 88, [DRIFT]), ok('b')]), [['a', 'changed']]);
    assert.deepStrictEqual(step([ok('a', 50), { name: 'b', error: 'HTTP 401' }]), [['a', 'below'], ['b', 'failed']]);
    assert.deepStrictEqual(step([ok('a', 50), { name: 'b', error: 'HTTP 401' }]), []);
    assert.deepStrictEqual(step([ok('a', 80), ok('b')]), [['a', 'recovered'], ['b', 'recovered']]);
    assert.deepStrictEqual(step([ok('a', 80), ok('b')]), []);
  });
  it('an anchor verdict is told when it changes; "inconclusive" is not a change', () => {
    const at = (verdict, level) => ok('a', 90, level ? [{ kind: 'anchor', message: 'x' }] : [], { anchorName: 'g', anchor: { verdict } });
    let r = roundEvents([at('normal', 0)], {});
    assert.deepStrictEqual(r.events, []);
    r = roundEvents([at('suspect', 1)], r.next, { lang: 'en' });
    assert.deepStrictEqual(r.events[0].lines, ['anchor g: normal → suspect']);
    r = roundEvents([at('suspect', 1)], r.next);
    assert.deepStrictEqual(r.events, []);
    r = roundEvents([at('inconclusive', 0)], r.next);
    assert.deepStrictEqual(r.events, []);
    r = roundEvents([at('normal', 0)], r.next);
    assert.deepStrictEqual(r.events[0].lines, ['锚点 g：可疑 → 正常']);
  });
  it('keeps one language of a bilingual message, whatever the endpoint put in it', () => {
    const base = { model: 'm', protocol: 'openai', probe_set: 'quick', lang: 'zh', dataset: '2', level: 'trustworthy', confidence: 92, cap_ratio: 1, latest_known: '2026-05', identity: 'A', returned_models: ['a/b'], canary_tokens: 40, mixed_routing: false };
    const drift = detectDrift(base, { ...base, level: 'questionable', confidence: 50, cap_ratio: 0.5, latest_known: null, identity: 'B', returned_models: ['c/d'], canary_tokens: 52, mixed_routing: true });
    assert.strictEqual(drift.length, 8);
    for (const d of drift) {
      assert.ok(!/[\u4e00-\u9fff]/.test(oneLanguage(d.message, 'en')), d.message);
      assert.match(oneLanguage(d.message, 'zh'), /[\u4e00-\u9fff]/);
      assert.ok(oneLanguage(d.message, 'zh').length < d.message.length);
    }
    assert.match(oneLanguage(drift[1].message, 'zh'), /c\/d（上次 a\/b）$/);
    assert.strictEqual(oneLanguage('plain a / b', 'zh'), 'plain a / b');
  });
  it('keeps the memory of an endpoint while it fails', () => {
    const r = roundEvents([{ name: 'a', error: 'x' }], { a: { below: true, anchor: 'confirmed' } }, { failUnder: 75 });
    assert.deepStrictEqual(r.next.a, { below: true, anchor: 'confirmed', error: true });
  });
  it('writes a plain message without local paths and flattens text that came from the endpoint', () => {
    const drift = [{ kind: 'self-id', strong: true, message: 'claims\n\n@all <at user_id="all"></at> \u202e' + 'x'.repeat(900) }];
    const results = [ok('relay-a', 88, drift), ok('relay-b'), { name: 'relay-c', error: 'HTTP 500' }];
    const { events } = roundEvents(results, { 'relay-c': { error: true } });
    const text = roundText({ events, results, at: '2026-12-27T10:00:00Z', outDir: path.join('C:', 'Users', 'someone', 'ccfp-runs') });
    assert.match(text, /^\[ccfp\] 3 个端点里有 1 个需要看一下 · 2026-12-\d\d \d\d:\d\d\n/);
    assert.match(text, /relay-a（88\/100 可信）\n- \[强\] claims @all/);
    assert.match(text, /- relay-b: 90\/100 可信\n- relay-c: 仍然检测失败/);
    assert.match(text, /ccfp-runs\/summary\.md$/);
    assert.ok(!text.includes('someone') && !text.includes('\u202e'));
    assert.ok(text.split('\n').every((l) => l.length < 420));
  });
});

describe('request formats', () => {
  const now = 1599360473000;
  const sink = (type, secret = null) => ({ type, url: `https://h.example/x?access_token=${TOKEN}`, secret });
  it('feishu: signature in the body, seconds, <at> tags defused', () => {
    const { url, body } = buildRequest(sink('feishu', 'sec'), 'ccfp <at user_id="all"></at>', { now });
    assert.strictEqual(url, sink('feishu').url);
    assert.strictEqual(body.timestamp, '1599360473');
    assert.strictEqual(body.sign, crypto.createHmac('sha256', '1599360473\nsec').update('').digest('base64'));
    assert.strictEqual(body.msg_type, 'text');
    assert.ok(!body.content.text.includes('<at'));
    assert.ok(!('sign' in buildRequest(sink('feishu'), 'x', { now }).body));
  });
  it('dingtalk: signature in the URL, milliseconds, encoded', () => {
    const { url, body } = buildRequest(sink('dingtalk', 'SEC1'), 'ccfp', { now });
    const q = new URL(url).searchParams;
    assert.strictEqual(q.get('access_token'), TOKEN);
    assert.strictEqual(q.get('timestamp'), String(now));
    assert.strictEqual(q.get('sign'), crypto.createHmac('sha256', 'SEC1').update(`${now}\nSEC1`).digest('base64'));
    assert.match(url, /sign=[^&+/=]*%3D/);
    assert.deepStrictEqual(body, { msgtype: 'text', text: { content: 'ccfp' } });
  });
  it('wecom: at most 2048 bytes; discord: 2000 characters and no mentions; slack: escaped', () => {
    const long = '端点变化😀'.repeat(900);
    const w = buildRequest(sink('wecom'), long).body.text.content;
    assert.ok(Buffer.byteLength(w) <= 2048 && Buffer.byteLength(w) > 2030 && w.endsWith('…') && !w.includes('\ufffd'));
    const d = buildRequest(sink('discord'), long).body;
    assert.ok(d.content.length <= 2000 && d.content.length > 1990);
    assert.deepStrictEqual(d.allowed_mentions, { parse: [] });
    assert.strictEqual(buildRequest(sink('slack'), 'a <!channel> & b').body.text, 'a &lt;!channel&gt; &amp; b');
    assert.deepStrictEqual(buildRequest(sink('json'), 't', { data: { changed: true } }).body, { source: 'ccfp', text: 't', changed: true });
  });
  it('reads the error code the Chinese services put in a 200 reply', () => {
    assert.strictEqual(replyError('feishu', 200, '{"code":0,"msg":"success"}'), null);
    assert.strictEqual(replyError('feishu', 200, '{"code":19021,"msg":"sign match fail"}'), '19021 sign match fail');
    assert.strictEqual(replyError('dingtalk', 200, '{"errcode":310000,"errmsg":"keywords not in content"}'), '310000 keywords not in content');
    assert.strictEqual(replyError('wecom', 200, '{"errcode":0,"errmsg":"ok"}'), null);
    assert.match(replyError('wecom', 200, '<html>'), /unexpected reply/);
    assert.strictEqual(replyError('slack', 200, 'ok'), null);
    assert.strictEqual(replyError('discord', 204, ''), null);
    assert.match(replyError('discord', 404, '{"message":"Unknown Webhook"}'), /HTTP 404/);
  });
});

describe('delivery', () => {
  const sink = { type: 'slack', url: `https://hooks.slack.com/${TOKEN}`, secret: null };
  const reply = (status, text) => async () => new Response(status === 204 ? null : text, { status });
  it('retries when the service is busy or unreachable, not when it refuses, and never names the URL', async () => {
    let calls = 0;
    const flaky = async () => (++calls < 3 ? new Response('busy', { status: 503 }) : new Response('ok'));
    assert.strictEqual(await send(sink, 'x', { fetchImpl: flaky, wait: 1 }), null);
    assert.strictEqual(calls, 3);
    calls = 0;
    assert.match(await send(sink, 'x', { fetchImpl: async () => { calls++; return new Response('no_team', { status: 404 }); }, wait: 1 }), /404 no_team/);
    assert.strictEqual(calls, 1);
    const down = async () => { throw Object.assign(new TypeError(`fetch failed ${sink.url}`), { cause: { code: 'ECONNREFUSED' } }); };
    const e = await send(sink, 'x', { fetchImpl: down, wait: 1 });
    assert.match(e, /ECONNREFUSED/);
    assert.ok(!e.includes(TOKEN));
  });
  it('remembers per group what was said and sends an undelivered change with the next message', async () => {
    const outDir = tmp();
    const sinks = parseNotify([{ url_env: 'A' }, { url_env: 'B', on: 'always' }]).sinks;
    const env = { A: 'https://hooks.slack.com/a', B: 'https://discord.com/api/webhooks/b' };
    const got = [];
    let slackUp = false;
    const fetchImpl = async (url, init) => {
      if (url === env.A && !slackUp) return new Response('gone', { status: 410 });
      got.push([url === env.A ? 'A' : 'B', JSON.parse(init.body)]);
      return url === env.A ? new Response('ok') : reply(204)();
    };
    const round = (results) => notifyRound({ outDir, results, at: new Date().toISOString(), settings: {} }, sinks, { env, fetchImpl, lang: 'en', wait: 1 });
    assert.deepStrictEqual(await round([ok('r', 90, [DRIFT])]), { sent: 1, failed: 1 });
    assert.deepStrictEqual(got.map(([n]) => n), ['B']);
    slackUp = true;
    assert.deepStrictEqual(await round([ok('r')]), { sent: 2, failed: 0 });
    assert.match(got[1][1].text, /Not delivered earlier:\n- .* r: \[strong\] /);
    assert.match(got[2][1].content, /no change, 1 of 1/);
    assert.deepStrictEqual(await round([ok('r')]), { sent: 1, failed: 0 });
    assert.ok(!fs.readFileSync(path.join(outDir, 'notify-state.json'), 'utf-8').includes('hooks.slack.com'));
  });
  it('CLI: a test message, and run reports a failing endpoint once', async () => {
    const got = [];
    const server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        if (req.url.startsWith('/hook')) {
          got.push(JSON.parse(body));
          return res.end('{}');
        }
        res.statusCode = 401;
        res.end('{"error":{"message":"bad key"}}');
      });
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${server.address().port}`;
    const dir = tmp();
    const cfg = path.join(dir, 'c.json');
    fs.writeFileSync(cfg, JSON.stringify({ lang: 'en', quick: true, canary: 0, notify: 'CCFP_HOOK', endpoints: [{ name: 'a', base_url: `${base}/v1`, model: 'gpt-6.2-astra' }] }));
    const cli = (args, extra = {}) => new Promise((resolve) => {
      const p = spawn(process.execPath, [CLI, ...args], { cwd: dir, env: { ...process.env, CCFP_API_KEY: 'sk-test', CCFP_HOOK: `${base}/hook/${TOKEN}`, ...extra } });
      let err = '';
      p.stderr.on('data', (c) => (err += c));
      p.stdout.resume();
      p.on('close', (status) => resolve({ status, err }));
    });
    try {
      const t = await cli(['notify', '--config', cfg]);
      assert.strictEqual(t.status, 0, t.err);
      assert.match(t.err, /✓ CCFP_HOOK \(json\): sent/);
      assert.strictEqual(got[0].test, true);
      const missing = await cli(['notify', '--config', cfg], { CCFP_HOOK: '' });
      assert.strictEqual(missing.status, 1);
      assert.match(missing.err, /CCFP_HOOK is not set/);
      const quiet = await cli(['run', '--config', cfg, '--no-notify']);
      assert.strictEqual(got.length, 1, quiet.err);
      const first = await cli(['run', '--config', cfg]);
      assert.strictEqual(got.length, 2, first.err);
      assert.deepStrictEqual(got[1].events.map((e) => [e.name, e.kind]), [['a', 'failed']]);
      assert.ok(!first.err.includes(TOKEN));
      await cli(['run', '--config', cfg]);
      assert.strictEqual(got.length, 2, 'a lasting failure is told once');
    } finally {
      server.close();
    }
  });
});
