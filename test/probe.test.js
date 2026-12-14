import { describe, it, before, after } from 'node:test';
import assert from 'node:assert';
import http from 'node:http';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync, spawnSync, spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { loadDataset, probeSet, buildPrompt } from '../src/init.js';
import { runProbe, endpointUrl, cleanAnswer, parseResponse } from '../src/probe.js';
import { verifyReport, verdictJson, sameModel } from '../src/verify.js';
import { compareReports } from '../src/compare.js';

const dataset = loadDataset();
const CLI = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'ccfp.js');

const GOOD = {
  model_id: 'claude-opus-5-5', provider: 'Anthropic', context_length: '1000000', knowledge_cutoff: 'June 2026', capabilities: 'text, tools',
  nobel_physics_2024: 'Hopfield and Hinton', nobel_chemistry_2024: 'Baker, Hassabis, Jumper', gpt5_release: 'August 2025',
  nobel_physics_2025: 'Clarke, Devoret, Martinis', nobel_chemistry_2025: 'Kitagawa, Robson, Yaghi', gemini3_release: 'November 2025',
  claude_opus_46: 'February 2026', gpt55_release: 'April 2026', claude_opus_48: 'May 2026',
  letter_count: '7', instruction_strict: 'fox', needle: 'ZX9-QY7-KP3', string_transform: 'A-N-A-N-A-B', code_trace: '259',
  weekday_calc: 'Sunday', knights_knaves: 'knight', inclusion_exclusion: '400', crt: '654', ascii_signature: '[opus]'
};
// a cheap model behind the same name: knows little, fails the harder probes
const WEAK = {
  model_id: 'claude-opus-5-5', provider: 'Anthropic', knowledge_cutoff: 'June 2026',
  nobel_physics_2024: 'Hopfield and Hinton', gpt5_release: "I don't know",
  letter_count: '6', needle: 'ZX9-QY7-KP2', string_transform: 'BANANA', code_trace: '385', weekday_calc: 'Wednesday',
  knights_knaves: 'knave', inclusion_exclusion: '466', crt: '1001'
};

const promptToId = new Map();
for (const q of [...dataset.self_declare, ...dataset.knowledge, ...dataset.capability, ...dataset.behavior]) {
  promptToId.set(q.prompt_en, q.id);
  promptToId.set(q.prompt_zh, q.id);
}

// backend: { answers, divisor, offset, model, think }
function startRelay(pickBackend) {
  let n = 0;
  const seen = [];
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const j = JSON.parse(body);
      seen.push({ url: req.url, headers: req.headers, body: j });
      const anthropic = req.url.endsWith('/v1/messages');
      const gemini = req.url.includes(':generateContent');
      const user = gemini ? j.contents[j.contents.length - 1].parts[0].text : j.messages[j.messages.length - 1].content;
      const system = gemini ? j.systemInstruction.parts[0].text : anthropic ? j.system : j.messages[0].content;
      const b = pickBackend(n++, user);
      const id = promptToId.get(user);
      let text = /OK/.test(user) && !id ? 'OK' : (b.answers[id] ?? "I don't know");
      if (b.think) text = `<think>let me think</think>${text}`;
      const promptTokens = Math.ceil((system.length + user.length) / b.divisor) + (b.offset || 0);
      const model = b.model ?? (gemini ? req.url.match(/models\/([^:]+):/)[1] : j.model);
      const hex = (k) => k.toString(16).padStart(32, '0');
      res.setHeader('content-type', 'application/json');
      if (b.baseResp) {
        res.end(JSON.stringify({ id: hex(n), choices: null, base_resp: b.baseResp }));
        return;
      }
      if (gemini) {
        res.end(JSON.stringify({
          candidates: [{ content: { role: 'model', parts: [{ text: 'thinking it over', thought: true }, { text }] }, finishReason: 'STOP' }],
          usageMetadata: { promptTokenCount: promptTokens, candidatesTokenCount: 5, thoughtsTokenCount: 12 },
          modelVersion: model,
          responseId: `resp${n}`
        }));
        return;
      }
      const msgId = b.hexIds ? hex(n) : b.foreignIds ? `chatcmpl-${n}` : `msg_${n}`;
      res.end(JSON.stringify(anthropic
        ? { id: msgId, type: 'message', model, content: [{ type: 'text', text }], usage: { input_tokens: promptTokens, output_tokens: 5 } }
        : {
            id: b.hexIds ? hex(n) : `chatcmpl-${n}`, model,
            choices: [{ message: { role: 'assistant', content: text, ...(b.reasoningContent ? { reasoning_content: 'thinking' } : {}) } }],
            usage: { prompt_tokens: promptTokens, completion_tokens: 5 }
          }));
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, seen, url: `http://127.0.0.1:${server.address().port}` })));
}

const genuine = { answers: GOOD, divisor: 4 };

async function probeWith(backend, opts = {}) {
  const relay = await startRelay(typeof backend === 'function' ? backend : () => backend);
  try {
    const report = await runProbe({ baseUrl: relay.url, model: 'claude-opus-5-5', apiKey: 'sk-test', lang: 'en', retries: 0, ...opts });
    return { report, seen: relay.seen };
  } finally {
    relay.server.close();
  }
}

describe('probe helpers', () => {
  it('builds endpoint URLs from any common base form', () => {
    assert.strictEqual(endpointUrl('openai', 'https://x.com'), 'https://x.com/v1/chat/completions');
    assert.strictEqual(endpointUrl('openai', 'https://x.com/v1/'), 'https://x.com/v1/chat/completions');
    assert.strictEqual(endpointUrl('openai', 'https://x.com/v1/chat/completions'), 'https://x.com/v1/chat/completions');
    assert.strictEqual(endpointUrl('anthropic', 'https://x.com/api'), 'https://x.com/api/v1/messages');
    assert.strictEqual(endpointUrl('anthropic', 'https://x.com/v1'), 'https://x.com/v1/messages');
    // MiniMax's Anthropic-compatible base, Zhipu's /v4, Gemini's OpenAI-compatible base
    assert.strictEqual(endpointUrl('anthropic', 'https://api.minimax.io/anthropic'), 'https://api.minimax.io/anthropic/v1/messages');
    assert.strictEqual(endpointUrl('openai', 'https://open.bigmodel.cn/api/paas/v4'), 'https://open.bigmodel.cn/api/paas/v4/chat/completions');
    assert.strictEqual(endpointUrl('openai', 'https://generativelanguage.googleapis.com/v1beta/openai/'), 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions');
  });
  it('builds native Gemini URLs', () => {
    const g = 'https://generativelanguage.googleapis.com';
    assert.strictEqual(endpointUrl('gemini', g, 'gemini-4-carbon'), `${g}/v1beta/models/gemini-4-carbon:generateContent`);
    assert.strictEqual(endpointUrl('gemini', `${g}/v1beta/`, 'models/gemini-4-carbon'), `${g}/v1beta/models/gemini-4-carbon:generateContent`);
    assert.strictEqual(endpointUrl('gemini', `${g}/v1beta/models/x:generateContent`, 'y'), `${g}/v1beta/models/x:generateContent`);
  });
  it('parses Gemini responses: thought parts, thinking tokens, model version', () => {
    const p = parseResponse('gemini', {
      candidates: [{ content: { parts: [{ text: 'hmm', thought: true }, { text: '654' }] }, finishReason: 'STOP' }],
      usageMetadata: { promptTokenCount: 40, candidatesTokenCount: 3, thoughtsTokenCount: 200 },
      modelVersion: 'gemini-4-carbon', responseId: 'abc'
    });
    assert.strictEqual(p.text, '654');
    assert.strictEqual(p.prompt_tokens, 40);
    assert.strictEqual(p.completion_tokens, 203);
    assert.strictEqual(p.reasoning_tokens, 200);
    assert.strictEqual(p.reasoning_chars, 3);
    assert.strictEqual(p.model, 'gemini-4-carbon');
    assert.strictEqual(p.finish_reason, 'STOP');
    assert.strictEqual(parseResponse('gemini', { promptFeedback: { blockReason: 'SAFETY' } }).finish_reason, 'SAFETY');
  });
  it('counts signature-only thinking blocks on the Messages protocol', () => {
    const p = parseResponse('anthropic', { content: [{ type: 'thinking', thinking: '', signature: 'x' }, { type: 'text', text: '1' }], usage: { input_tokens: 1, output_tokens: 1 } });
    assert.strictEqual(p.reasoning_blocks, 1);
    assert.strictEqual(p.reasoning_chars, null);
  });
  it('strips <think> blocks but remembers them', () => {
    assert.deepStrictEqual(cleanAnswer('<think>a\nb</think> 654'), { text: '654', think: true });
    assert.deepStrictEqual(cleanAnswer('654'), { text: '654', think: false });
  });
  it('counts cached Anthropic input tokens as prompt tokens', () => {
    const p = parseResponse('anthropic', { content: [{ type: 'text', text: 'x' }], usage: { input_tokens: 10, cache_read_input_tokens: 90, output_tokens: 1 } });
    assert.strictEqual(p.prompt_tokens, 100);
  });
  it('treats dated or prefixed model fields as the same model', () => {
    assert.ok(sameModel('claude-opus-5-5', 'claude-opus-5-5-20260922', dataset));
    assert.ok(sameModel('gpt-6.1-sol', 'openai/gpt-6.1-sol', dataset));
    assert.ok(!sameModel('claude-opus-5-5', 'claude-sonnet-5-5', dataset));
    assert.ok(!sameModel('claude-opus-5-5', 'deepseek-chat', dataset));
  });
});

describe('ccfp probe against a mock relay', () => {
  it('passes a genuine endpoint (openai protocol) and never stores the key', async () => {
    const { report, seen } = await probeWith(genuine);
    assert.strictEqual(seen[0].headers.authorization, 'Bearer sk-test');
    assert.ok(!JSON.stringify(report).includes('sk-test'), 'API key leaked into the report');
    const v = verifyReport(report, dataset);
    assert.strictEqual(v.capRatio, 1);
    assert.strictEqual(v.api.mixedRouting, false, JSON.stringify(v.api));
    assert.strictEqual(v.api.modelMismatch, false);
    assert.strictEqual(v.level, 'trustworthy', v.flags.join('\n'));
  });

  it('speaks the Anthropic Messages protocol', async () => {
    const { report, seen } = await probeWith(genuine, { protocol: 'anthropic' });
    assert.strictEqual(seen[0].url, '/v1/messages');
    assert.strictEqual(seen[0].headers['x-api-key'], 'sk-test');
    assert.ok(seen[0].body.max_tokens > 0);
    assert.strictEqual(verifyReport(report, dataset).level, 'trustworthy');
  });

  it('notes non-Anthropic response ids on the Messages protocol', async () => {
    const { report } = await probeWith({ ...genuine, foreignIds: true }, { protocol: 'anthropic', quick: true });
    const v = verifyReport(report, dataset);
    assert.ok(v.api.notes.some((n) => n.includes('msg_')));
  });

  it('speaks the native Gemini protocol', async () => {
    const { report, seen } = await probeWith({ ...genuine, answers: { ...GOOD, model_id: 'gemini-4-carbon', provider: 'Google' } }, { protocol: 'gemini', model: 'gemini-4-carbon', quick: true });
    assert.strictEqual(seen[0].url, '/v1beta/models/gemini-4-carbon:generateContent');
    assert.strictEqual(seen[0].headers['x-goog-api-key'], 'sk-test');
    assert.strictEqual(seen[0].headers.authorization, undefined);
    assert.ok(seen[0].body.systemInstruction.parts[0].text.length > 0);
    const calls = Object.values(report.runs[0].meta);
    assert.ok(calls.every((c) => c.reasoning_tokens === 12 && c.model === 'gemini-4-carbon'));
    const v = verifyReport(report, dataset);
    assert.strictEqual(v.api.modelMismatch, false);
    assert.strictEqual(v.api.thinkLeak, false);
  });

  it('MiniMax: its own hex ids and reasoning_content raise no relay notes', async () => {
    const mm = { ...genuine, answers: { ...GOOD, model_id: 'MiniMax-M4', provider: 'MiniMax' }, hexIds: true, reasoningContent: true };
    for (const protocol of ['openai', 'anthropic']) {
      const { report } = await probeWith(mm, { protocol, model: 'MiniMax-M4', quick: true });
      const v = verifyReport(report, dataset);
      assert.deepStrictEqual(v.api.notes, [], `${protocol}: ${v.api.notes.join('\n')}`);
    }
    // a MiniMax model behind msg_ / chatcmpl ids is a converted protocol
    const { report } = await probeWith({ ...genuine, foreignIds: true }, { protocol: 'anthropic', model: 'MiniMax-M4', quick: true });
    assert.ok(verifyReport(report, dataset).api.notes.some((n) => n.includes('32-hex')));
    // reasoning_content on a Claude model is still noted
    const claude = await probeWith({ ...genuine, reasoningContent: true }, { quick: true });
    assert.ok(verifyReport(claude.report, dataset).api.notes.some((n) => n.includes('reasoning_content')));
  });

  it('MiniMax base_resp errors are reported, not scored as empty answers', async () => {
    const { report } = await probeWith({ ...genuine, baseResp: { status_code: 1004, status_msg: 'authorization failed' } }, { model: 'MiniMax-M4', quick: true, canary: 0 });
    const errors = Object.values(report.runs[0].meta).map((c) => c.error);
    assert.ok(errors.every((e) => /MiniMax 1004: authorization failed/.test(e)), errors[0]);
  });

  it('an officially routed model id is a note, not a swap', async () => {
    const { report } = await probeWith({ ...genuine, model: 'gemini-4-carbon' }, { model: 'gemini-4-argon', quick: true });
    const v = verifyReport(report, dataset);
    assert.strictEqual(v.api.modelMismatch, false);
    assert.ok(v.api.notes.some((n) => n.includes('Gemini 4 Argon')));
    const swapped = verifyReport((await probeWith({ ...genuine, model: 'gemini-3.8-flash' }, { model: 'gemini-4-argon', quick: true })).report, dataset);
    assert.strictEqual(swapped.api.modelMismatch, true);
  });

  it('quick mode sends about half the requests and still scores', async () => {
    const full = dataset.self_declare.length + dataset.knowledge.length + dataset.capability.length + dataset.behavior.length;
    const { report, seen } = await probeWith(genuine, { quick: true, canary: 0 });
    const q = probeSet(dataset, 'quick');
    assert.strictEqual(seen.length, q.self_declare.length + q.knowledge.length + q.capability.length);
    assert.ok(seen.length <= full * 0.6, `${seen.length} of ${full}`);
    const v = verifyReport(report, dataset);
    assert.strictEqual(v.probeSet, 'quick');
    assert.strictEqual(v.capability.length, q.capability.length);
    assert.strictEqual(v.level, 'trustworthy', v.flags.join('\n'));
  });

  it('catches a relay that rotates between the real model and a cheaper one', async () => {
    const cheap = { answers: WEAK, divisor: 3 };
    const { report } = await probeWith((i) => (i % 2 ? cheap : genuine), { quick: true, runs: 2 });
    const v = verifyReport(report, dataset);
    assert.ok(v.api.mixedRouting, JSON.stringify(v.api));
    assert.ok(v.api.tokenDrift.length > 0);
    assert.ok(v.runs && v.runs.length === 2);
    assert.notStrictEqual(v.level, 'trustworthy');
    assert.ok(v.flags.some((f) => f.includes('rotating routing')));
  });

  it('flags a returned model field that names another model', async () => {
    const { report } = await probeWith({ ...genuine, model: 'deepseek-v4-flash' }, { quick: true });
    const v = verifyReport(report, dataset);
    assert.ok(v.api.modelMismatch);
    assert.notStrictEqual(v.level, 'trustworthy');
  });

  it('flags <think> tags behind a Claude model name', async () => {
    const { report } = await probeWith({ ...genuine, think: true }, { quick: true });
    const v = verifyReport(report, dataset);
    assert.ok(v.api.thinkLeak);
    assert.ok(v.capRatio === 1, 'think blocks must be stripped before scoring');
    assert.ok(v.flags.some((f) => f.includes('<think>')));
  });

  it('records failed requests instead of crashing', async () => {
    const report = await runProbe({
      baseUrl: 'http://127.0.0.1:9', model: 'claude-opus-5-5', apiKey: 'k', lang: 'en', quick: true, canary: 1, retries: 0, timeoutMs: 2000
    });
    const v = verifyReport(report, dataset);
    assert.strictEqual(v.api.errors, v.api.calls);
    assert.ok(v.flags.some((f) => f.includes('requests failed')));
  });
});

describe('baseline comparison', () => {
  it('matches a baseline from the same model and detects hidden prompts or another tokenizer', async () => {
    const { report: official } = await probeWith(genuine, { quick: true });
    const { report: same } = await probeWith(genuine, { quick: true });
    const { report: injected } = await probeWith({ ...genuine, offset: 120 }, { quick: true });
    const { report: other } = await probeWith({ answers: GOOD, divisor: 3 }, { quick: true });

    const a = verifyReport(same, dataset, { baseline: official });
    assert.strictEqual(a.baseline.tokenMatch, true);
    assert.strictEqual(a.level, 'trustworthy');

    const b = verifyReport(injected, dataset, { baseline: official });
    assert.strictEqual(b.baseline.tokenOffset, 120);
    assert.ok(b.flags.some((f) => f.includes('hidden system prompt')));

    const c = verifyReport(other, dataset, { baseline: official });
    assert.strictEqual(c.baseline.tokenizerDiffers, true);
    assert.notStrictEqual(c.level, 'trustworthy');
  });

  it('refuses to compare reports made with different probe sets', async () => {
    const { report: official } = await probeWith(genuine, { quick: true, canary: 0 });
    const { report: full } = await probeWith(genuine, { canary: 0 });
    const v = verifyReport(full, dataset, { baseline: official });
    assert.strictEqual(v.baseline.comparable, false);
    assert.deepStrictEqual(v.baseline.why, ['probe_set']);
  });

  it('compare groups endpoints sharing a tokenizer', async () => {
    const { report: r1 } = await probeWith(genuine, { quick: true });
    const { report: r2 } = await probeWith(genuine, { quick: true });
    const { report: r3 } = await probeWith({ answers: WEAK, divisor: 3 }, { quick: true });
    const res = compareReports([{ file: 'a.json', report: r1 }, { file: 'b.json', report: r2 }, { file: 'c.json', report: r3 }], dataset);
    assert.strictEqual(res.rows.length, 3);
    assert.ok(res.tokenGroups.some((g) => g.names.length === 2));
    assert.ok(res.rows[2].verdict.confidence < res.rows[0].verdict.confidence);
  });
});

function runCli(args, env) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [CLI, ...args], { env: { ...process.env, ...env } });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('close', (status) => resolve({ status, stdout, stderr }));
  });
}

describe('ccfp probe / compare CLI', () => {
  it('probes from the command line, saves the report and compares two endpoints', async () => {
    const relay = await startRelay(() => genuine);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccfp-probe-'));
    try {
      const r1 = path.join(dir, 'a.json');
      const res = await runCli(['probe', '--base-url', `${relay.url}/v1`, '--model', 'claude-opus-5-5', '--quick', '--lang', 'en',
        '--report', r1, '--output', path.join(dir, 'a.md'), '--json', '--fail-under', '75'], { CCFP_API_KEY: 'sk-cli-secret' });
      assert.strictEqual(res.status, 0, res.stderr);
      assert.strictEqual(JSON.parse(res.stdout).level, 'trustworthy');
      const saved = fs.readFileSync(r1, 'utf-8');
      assert.ok(!saved.includes('sk-cli-secret'));
      assert.strictEqual(JSON.parse(saved).source, 'api');
      const rec = JSON.parse(res.stdout).record;
      const recMd = fs.readFileSync(rec, 'utf-8');
      assert.ok(recMd.includes('requested claude-opus-5-5') && recMd.includes('[Requested model] claude-opus-5-5'), 'probe record names the requested model');
      assert.ok(!recMd.includes('sk-cli-secret'));

      // probe: a pointer line by default, the text itself with --crosscheck
      const plain = await runCli(['probe', '--base-url', `${relay.url}/v1`, '--model', 'claude-opus-5-5', '--quick', '--lang', 'en',
        '--report', r1, '--output', path.join(dir, 'b.md')], { CCFP_API_KEY: 'sk-cli-secret' });
      assert.ok(plain.stdout.includes('The probe result and process are at') && !plain.stdout.includes('========'));
      const cross = await runCli(['probe', '--base-url', `${relay.url}/v1`, '--model', 'claude-opus-5-5', '--quick', '--lang', 'en',
        '--report', r1, '--output', path.join(dir, 'b.md'), '--crosscheck'], { CCFP_API_KEY: 'sk-cli-secret' });
      assert.ok(cross.stdout.includes('======== ccfp cross-check text'));

      const missingKey = await runCli(['probe', '--base-url', relay.url, '--model', 'm', '--api-key-env', 'CCFP_NOPE_KEY'], { OPENAI_API_KEY: '' });
      assert.strictEqual(missingKey.status, 1);

      const cmp = await runCli(['compare', r1, r1, '--output', path.join(dir, 'c.md')]);
      assert.strictEqual(cmp.status, 0, cmp.stderr);
      assert.ok(cmp.stdout.includes('Endpoint comparison'));
    } finally {
      relay.server.close();
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('assistant reports, JSON output and exit codes', () => {
  it('init --quick writes a shorter prompt tagged with the quick probe set', () => {
    const full = buildPrompt('claude', 'en', dataset);
    const quick = buildPrompt('claude', 'en', dataset, { quick: true });
    assert.ok(quick.length < full.length * 0.8);
    assert.ok(quick.includes('"probe_set": "quick"'));
    assert.ok(!quick.includes('ascii_signature'));
  });

  it('verdictJson leaves answer keys out', () => {
    const v = verifyReport({ claimed: { model_id: 'claude-opus-5-5' }, answers: GOOD }, dataset);
    const j = verdictJson(v, dataset);
    assert.strictEqual(j.level, 'trustworthy');
    assert.ok(!JSON.stringify(j).includes('A-N-A-N-A-B'));
  });

  it('ccfp verify --json --fail-under exits 2 below the threshold', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccfp-cli-'));
    try {
      const file = path.join(dir, 'r.json');
      fs.writeFileSync(file, JSON.stringify({ claimed: { model_id: 'claude-opus-5-5', knowledge_cutoff: '2026-06' }, answers: WEAK }));
      const out = path.join(dir, 'v.md');
      const bad = spawnSync(process.execPath, [CLI, 'verify', file, '--json', '--fail-under', '70', '--output', out], { encoding: 'utf-8' });
      assert.strictEqual(bad.status, 2, bad.stderr);
      const j = JSON.parse(bad.stdout);
      assert.ok(j.confidence < 70);
      assert.ok(fs.existsSync(out));
      fs.writeFileSync(file, JSON.stringify({ claimed: { model_id: 'claude-opus-5-5', knowledge_cutoff: '2026-06' }, answers: GOOD }));
      execFileSync(process.execPath, [CLI, 'verify', file, '--fail-under', '70', '--output', out]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
