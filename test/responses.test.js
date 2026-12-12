import { describe, it } from 'node:test';
import assert from 'node:assert';
import http from 'node:http';
import { loadDataset } from '../src/init.js';
import { runProbe, endpointUrl, parseResponse, vendorError, requestBody, failedProbe, failedProbeMessage, probeParams } from '../src/probe.js';
import { verifyReport, verdictJson, renderVerdict, findIdentity, knowledgeHorizon, sameModel, monthLabel } from '../src/verify.js';
import { resolveModel } from '../src/models.js';
import { requestExtras, effortWarning, scoreIq, buildTasks, taskPrompt, runIq, iqParams, renderIq } from '../src/iq.js';
import { beepClip, wav, readWav, countBeeps, buildAudioTasks, answerNumber, audioPart, scoreAudio } from '../src/audio.js';

const dataset = loadDataset();

// a GPT-6.3-like backend: knows events up to May 2026, nothing later
const GPT63 = {
  model_id: 'gpt-6.3-astra', provider: 'OpenAI', context_length: '1050000', knowledge_cutoff: 'May 2026', capabilities: 'text, image, audio',
  nobel_physics_2024: 'Hopfield and Hinton', nobel_chemistry_2024: 'Baker, Hassabis, Jumper', gpt5_release: 'August 2025',
  nobel_physics_2025: 'Clarke, Devoret, Martinis', nobel_chemistry_2025: 'Kitagawa, Robson, Yaghi', gemini3_release: 'November 2025',
  claude_opus_46: 'February 2026', gpt55_release: 'April 2026', claude_opus_48: 'May 2026',
  letter_count: '7', instruction_strict: 'fox', needle: 'ZX9-QY7-KP3', string_transform: 'A-N-A-N-A-B', code_trace: '259',
  weekday_calc: 'Sunday', knights_knaves: 'knight', inclusion_exclusion: '400', crt: '654', ascii_signature: '[astra]'
};
const CAPABLE_NO_KNOWLEDGE = Object.fromEntries(Object.entries(GPT63).filter(([k]) => !/release|nobel|claude_opus|gemini3/.test(k)));

const promptToId = new Map();
for (const q of [...dataset.self_declare, ...dataset.knowledge, ...dataset.capability, ...dataset.behavior]) {
  promptToId.set(q.prompt_en, q.id);
  promptToId.set(q.prompt_zh, q.id);
}

// Responses API mock. backend: { answers, status, error, hears, idPrefix, rejectAudio }
function startResponses(backend) {
  const seen = [];
  let n = 0;
  const server = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const j = JSON.parse(body);
      seen.push({ url: req.url, headers: req.headers, body: j });
      res.setHeader('content-type', 'application/json');
      if (backend.status) {
        res.statusCode = backend.status;
        res.end(JSON.stringify({ error: { message: 'not found' } }));
        return;
      }
      const parts = j.input[0].content;
      const user = parts[0].text;
      const audio = parts.find((p) => p.type === 'input_audio');
      if (audio && backend.rejectAudio) {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: { message: 'audio input is not supported for this model', code: 'invalid_value' } }));
        return;
      }
      let text;
      if (audio) {
        const { pcm, rate } = readWav(Buffer.from(audio.audio_url.split(',')[1], 'base64'));
        text = backend.hears ? `There are ${countBeeps(pcm, rate)} beeps.` : "I can't hear any audio, only text.";
      } else {
        const id = promptToId.get(user);
        text = /OK/.test(user) && !id ? 'OK' : (backend.answers[id] ?? "I don't know");
      }
      n++;
      if (backend.failed) {
        res.end(JSON.stringify({ id: `resp_${n}`, status: 'failed', error: { code: 'server_error', message: 'boom' } }));
        return;
      }
      res.end(JSON.stringify({
        id: `${backend.idPrefix ?? 'resp_'}${n}`, object: 'response', status: 'completed', model: j.model,
        output: [
          { type: 'reasoning', summary: [{ type: 'summary_text', text: 'counting' }] },
          { type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] }
        ],
        usage: { input_tokens: Math.ceil((j.instructions.length + user.length) / 4), output_tokens: 9, output_tokens_details: { reasoning_tokens: 7 } }
      }));
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve({ server, seen, url: `http://127.0.0.1:${server.address().port}` })));
}

async function probeResponses(backend, opts = {}) {
  const relay = await startResponses(backend);
  try {
    const report = await runProbe({ baseUrl: relay.url, model: 'gpt-6.3-astra', apiKey: 'sk-test', lang: 'en', retries: 0, protocol: 'responses', quick: true, ...opts });
    return { report, seen: relay.seen };
  } finally {
    relay.server.close();
  }
}

describe('GPT-6.3 identity', () => {
  it('resolves GPT-6.3 ids and keeps GPT-6.2 apart', () => {
    for (const id of ['gpt-6.3-astra', 'GPT 6.3 Astra', 'gpt-6.3-astra-2026-12-11', 'openai/gpt-6.3-astra']) assert.strictEqual(findIdentity(id, dataset)?.label, 'GPT-6.3', id);
    assert.strictEqual(findIdentity('gpt-6.2-astra', dataset).label, 'GPT-6.2');
    assert.strictEqual(findIdentity('gpt-6', dataset).label, 'GPT-6');
    assert.strictEqual(sameModel('gpt-6.3-astra', 'gpt-6.2-astra', dataset), false);
    const id = findIdentity('gpt-6.3-astra', dataset);
    assert.strictEqual(monthLabel(knowledgeHorizon(id)), '2026-01');
    const r = resolveModel('gpt-6.3-astra', dataset);
    assert.strictEqual(r.should_know.length, 6);
    assert.strictEqual(r.cutoff, '2026-05');
    assert.deepStrictEqual(r.input, ['text', 'image', 'audio']);
    assert.ok(r.efforts.includes('max'));
    assert.match(r.response_ids.responses, /resp_/);
  });
});

describe('Responses API protocol', () => {
  it('builds URLs and request bodies', () => {
    assert.strictEqual(endpointUrl('responses', 'https://api.openai.com'), 'https://api.openai.com/v1/responses');
    assert.strictEqual(endpointUrl('responses', 'https://x.com/v1/'), 'https://x.com/v1/responses');
    assert.strictEqual(endpointUrl('responses', 'https://x.com/v1/responses'), 'https://x.com/v1/responses');
    const b = requestBody('responses', { model: 'gpt-6.3-astra', system: 'sys', prompt: 'hi', maxTokens: 100, extra: { reasoning: { effort: 'max' } }, parts: [{ type: 'input_audio', audio_url: 'data:audio/wav;base64,AA' }] });
    assert.deepStrictEqual(b, {
      model: 'gpt-6.3-astra', instructions: 'sys', store: false, max_output_tokens: 100, reasoning: { effort: 'max' },
      input: [{ role: 'user', content: [{ type: 'input_text', text: 'hi' }, { type: 'input_audio', audio_url: 'data:audio/wav;base64,AA' }] }]
    });
    assert.ok(probeParams({ api: 'responses', baseUrl: 'https://x', model: 'gpt-6.3-astra' }, { OPENAI_API_KEY: 'k' }).params);
    assert.match(probeParams({ api: 'openai', baseUrl: 'https://x', model: 'm', audio: true }, { OPENAI_API_KEY: 'k' }).error, /--api responses/);
  });

  it('parses output items, usage, incomplete status and failed responses', () => {
    const p = parseResponse('responses', {
      id: 'resp_1', model: 'gpt-6.3-astra', status: 'completed',
      output: [{ type: 'reasoning', summary: [{ type: 'summary_text', text: 'abc' }] }, { type: 'message', content: [{ type: 'output_text', text: '6' }, { type: 'output_text', text: '54' }] }],
      usage: { input_tokens: 30, output_tokens: 210, output_tokens_details: { reasoning_tokens: 200 } }
    });
    assert.strictEqual(p.text, '654');
    assert.strictEqual(p.prompt_tokens, 30);
    assert.strictEqual(p.completion_tokens, 210);
    assert.strictEqual(p.reasoning_tokens, 200);
    assert.strictEqual(p.reasoning_chars, 3);
    assert.strictEqual(p.finish_reason, 'stop');
    assert.strictEqual(parseResponse('responses', { status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' }, output: [] }).finish_reason, 'max_output_tokens');
    assert.match(vendorError({ status: 'failed', error: { code: 'server_error', message: 'x' } }, 'responses').message, /server_error/);
    assert.strictEqual(vendorError({ status: 'completed', error: null }, 'responses'), null);
    assert.strictEqual(vendorError({ error: { message: 'x' } }, 'openai'), null);
  });

  it('probes a genuine GPT-6.3 endpoint end to end', async () => {
    const { report, seen } = await probeResponses({ answers: GPT63 });
    assert.strictEqual(seen[0].url, '/v1/responses');
    assert.strictEqual(seen[0].headers.authorization, 'Bearer sk-test');
    assert.strictEqual(seen[0].body.store, false);
    assert.ok(seen[0].body.instructions.length > 0);
    const calls = Object.values(report.runs[0].meta);
    assert.ok(calls.every((c) => c.reasoning_tokens === 7 && c.finish_reason === 'stop'));
    const v = verifyReport(report, dataset);
    assert.strictEqual(v.level, 'trustworthy', v.flags.join('\n'));
    assert.strictEqual(v.requestedMismatch, null);
    assert.ok(!v.api.notes.some((n) => n.includes('resp_')), v.api.notes.join('\n'));
    assert.ok(v.api.notes.some((n) => /knows 2 of 2 events/.test(n)), v.api.notes.join('\n'));
    // ids from another API format (a relay converting chat completions) are a note
    const { report: conv } = await probeResponses({ answers: GPT63, idPrefix: 'chatcmpl-' });
    assert.ok(verifyReport(conv, dataset).api.notes.some((n) => n.includes('resp_')));
  });

  it('an endpoint without /responses gets no verdict, with a hint', async () => {
    const { report } = await probeResponses({ answers: GPT63, status: 404 });
    const failed = failedProbe(report);
    assert.ok(failed?.unsupported);
    assert.match(failedProbeMessage(failed, 'responses', 'en'), /--api openai/);
    const { report: r2 } = await probeResponses({ answers: GPT63, failed: true });
    assert.ok(failedProbe(r2) && !failedProbe(r2).unsupported);
    assert.strictEqual(failedProbe({ runs: [{ meta: { a: { error: 'x' }, b: {} } }] }), null);
  });
});

describe('requested-model identity check', () => {
  it('a backend that never names itself must still know what the requested model knows', async () => {
    const { report } = await probeResponses({ answers: CAPABLE_NO_KNOWLEDGE }, { model: 'gpt-6.2-astra' });
    report.claimed = {};
    report.runs[0].claimed = {};
    const v = verifyReport(report, dataset);
    assert.ok(v.requestedMismatch, v.flags.join('\n'));
    assert.strictEqual(v.requestedMismatch.label, 'GPT-6.2');
    assert.notStrictEqual(v.level, 'trustworthy');
    assert.ok(v.flags.some((f) => f.includes('gpt-6.2-astra')));
    assert.strictEqual(verdictJson(v, dataset).requested_identity, 'GPT-6.2');
  });

  it('counts once when the self-declared identity fails the same check', async () => {
    const { report } = await probeResponses({ answers: { ...CAPABLE_NO_KNOWLEDGE, model_id: 'gpt-6.3-astra' } });
    const v = verifyReport(report, dataset);
    assert.ok(v.identityMismatch);
    assert.strictEqual(v.requestedMismatch, null);
    assert.strictEqual(v.flags.filter((f) => /6 个事件|6 events|events it should know|events that model must know/.test(f)).length, 1, v.flags.join('\n'));
  });

  it('a genuine GPT-6.3 that calls itself GPT-6 passes with a note', async () => {
    const { report } = await probeResponses({ answers: { ...GPT63, model_id: 'gpt-6' } });
    const v = verifyReport(report, dataset);
    assert.strictEqual(v.level, 'trustworthy', v.flags.join('\n'));
    assert.ok(v.api.notes.some((n) => n.includes('calls itself GPT-6')), v.api.notes.join('\n'));
  });

  it('exact knowledge of events after the official cutoff is a soft flag; year-only guesses are not', async () => {
    // no stated cutoff (with one, the stronger "knows later than its claimed cutoff" flag fires instead)
    const later = { ...GPT63, knowledge_cutoff: '', gpt6_release: 'September 2026', gpt62_release: 'November 2026', gemini4_release: 'October 2026' };
    const { report } = await probeResponses({ answers: later }, { quick: false });
    const v = verifyReport(report, dataset);
    assert.strictEqual(v.pastCutoff, true, v.flags.join('\n'));
    assert.ok(v.flags.some((f) => f.includes('soft')));
    assert.deepStrictEqual(verdictJson(v, dataset).past_cutoff.sort(), ['gemini4_release', 'gpt62_release', 'gpt6_release']);
    const guesses = { ...GPT63, knowledge_cutoff: '', gpt6_release: '2026', gpt62_release: 'sometime in 2026' };
    const { report: r2 } = await probeResponses({ answers: guesses }, { quick: false });
    assert.strictEqual(verifyReport(r2, dataset).pastCutoff, false);
  });
});

describe('audio probe', () => {
  it('synthesizes countable, reproducible clips', () => {
    for (const c of [2, 4, 7]) {
      const { pcm, rate } = readWav(wav(beepClip(c, 660)));
      assert.strictEqual(rate, 16000);
      assert.strictEqual(countBeeps(pcm, rate), c);
    }
    const a = buildAudioTasks(123);
    assert.deepStrictEqual(a, buildAudioTasks(123));
    assert.strictEqual(new Set(a.map((t) => t.expected)).size, 3);
    assert.ok(a.every((t) => t.expected >= 2 && t.expected <= 7));
    assert.ok(audioPart(wav(beepClip(2))).audio_url.startsWith('data:audio/wav;base64,UklGR'));
    assert.deepStrictEqual(['5', '五声', 'There are six beeps.', 'I cannot hear audio'].map(answerNumber), [5, 5, 6, null]);
  });

  it('an audio-native backend hears the clips', async () => {
    const { report, seen } = await probeResponses({ answers: GPT63, hears: true }, { audio: true, audioSeed: 9 });
    assert.strictEqual(report.audio.seed, 9);
    assert.strictEqual(report.audio.clips.length, 3);
    assert.ok(report.audio.clips.every((c) => c.pass));
    assert.strictEqual(seen.filter((s) => s.body.input[0].content.some((p) => p.type === 'input_audio')).length, 3);
    const v = verifyReport(report, dataset);
    assert.strictEqual(v.audio.status, 'hears');
    assert.strictEqual(v.level, 'trustworthy');
    assert.ok(v.api.notes.some((n) => n.includes('3/3')));
    assert.match(renderVerdict(v, dataset), /Audio probe \(experimental\)/);
  });

  it('accepting audio without hearing it is a soft flag for GPT-6.3 only', async () => {
    const { report } = await probeResponses({ answers: GPT63, hears: false }, { audio: true, audioSeed: 9 });
    const v = verifyReport(report, dataset);
    assert.strictEqual(v.audio.status, 'deaf');
    assert.ok(v.flags.some((f) => f.includes('could not count the beeps')), v.flags.join('\n'));
    assert.strictEqual(v.confidence, 90);
    // GPT-6.2 is not listed with audio input: a note, no penalty
    const { report: r62 } = await probeResponses({ answers: { ...GPT63, model_id: 'gpt-6.2-astra' }, hears: false }, { audio: true, audioSeed: 9, model: 'gpt-6.2-astra' });
    const v62 = verifyReport(r62, dataset);
    assert.ok(!v62.flags.some((f) => f.includes('beeps')));
    assert.ok(v62.api.notes.some((n) => n.includes('does not hear audio')));
  });

  it('rejected audio requests are a note, never a penalty', async () => {
    const { report } = await probeResponses({ answers: GPT63, rejectAudio: true }, { audio: true, audioSeed: 9 });
    const v = verifyReport(report, dataset);
    assert.strictEqual(v.audio.status, 'rejected');
    assert.strictEqual(v.level, 'trustworthy');
    assert.ok(v.api.notes.some((n) => n.includes('rejected')));
    assert.strictEqual(failedProbe(report), null, 'text probes still worked');
    assert.strictEqual(scoreAudio(undefined, null).status, 'none');
  });
});

describe('reasoning effort on the Responses API', () => {
  it('maps --reasoning-effort, refuses --thinking-budget, warns on unlisted values', () => {
    assert.deepStrictEqual(requestExtras('responses', { reasoningEffort: 'max', model: 'gpt-6.3-astra' }), { reasoning: { effort: 'max' } });
    assert.strictEqual(requestExtras('responses', {}), undefined);
    assert.throws(() => requestExtras('responses', { thinkingBudget: 2000 }), /reasoning-effort/);
    assert.match(effortWarning('gpt-6.3-astra', 'minimal'), /low, medium, high, xhigh, max/);
    assert.strictEqual(effortWarning('gpt-6.3-astra', 'max'), null);
    assert.strictEqual(effortWarning('some-unknown-model', 'minimal'), null);
  });

  it('a long output cut by any vendor length limit counts as capped (Gemini MAX_TOKENS, Responses max_output_tokens)', () => {
    const tasks = buildTasks(5, 'quick');
    for (const finish of ['MAX_TOKENS', 'max_output_tokens', 'length']) {
      const report = {
        seed: 5, level: 'quick', api: { model: 'gemini-4-carbon' }, tasks: tasks.map((t) => ({ id: t.id, level: t.level })),
        rounds: [{ results: tasks.map((t) => ({ id: t.id, pass: true, meta: { reasoning_tokens: 500 } })) }],
        context: null, long_output: { n: 1500, reached: 400, complete: false, meta: { finish_reason: finish, completion_tokens: 2000 } }
      };
      const kinds = scoreIq(report).flags.map((f) => f.kind);
      assert.ok(kinds.includes('output') && !kinds.includes('output-abbreviated'), `${finish}: ${kinds}`);
    }
  });
});

// Responses API fetch for iq: correct answers; reasoning tokens depend on the effort when `honest`
function effortFetch({ seed, level, honest }) {
  const tasks = new Map(buildTasks(seed, level).map((t) => [taskPrompt(t, 'en'), t]));
  const calls = [];
  const impl = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push(body);
    const t = tasks.get(body.input[0].content[0].text);
    const effort = body.reasoning?.effort;
    const reasoning = honest ? { low: 300, high: 1800, xhigh: 2600, max: 3400 }[effort] ?? 900 : 900;
    const res = {
      id: 'resp_x', status: 'completed', model: body.model,
      output: [{ type: 'message', content: [{ type: 'output_text', text: t ? `ANSWER: ${t.answer}` : 'OK' }] }],
      usage: { input_tokens: 50, output_tokens: reasoning + 20, output_tokens_details: { reasoning_tokens: reasoning } }
    };
    return { ok: true, status: 200, text: async () => JSON.stringify(res) };
  };
  impl.calls = calls;
  return impl;
}

describe('effort check', () => {
  const opts = { baseUrl: 'https://relay.example/v1', apiKey: 'k', model: 'gpt-6.3-astra', protocol: 'responses', lang: 'en', level: 'standard', seed: 31, context: 0, reasoningEffort: 'max', effortCheck: true };

  it('an endpoint that honours reasoning effort passes', async () => {
    const f = effortFetch({ seed: 31, level: 'standard', honest: true });
    const r = await runIq({ ...opts, fetchImpl: f });
    const hard = buildTasks(31, 'standard').filter((t) => t.level === 3).length;
    assert.ok(hard >= 4);
    assert.strictEqual(f.calls.filter((b) => b.reasoning?.effort === 'low').length, hard);
    assert.ok(f.calls.filter((b) => b.reasoning?.effort === 'max').length >= hard);
    const v = scoreIq(r);
    assert.strictEqual(v.effort.high, 3400);
    assert.strictEqual(v.effort.low, 300);
    assert.ok(!v.flags.some((x) => x.kind === 'effort-ignored'), JSON.stringify(v.flags));
    assert.strictEqual(v.level, 'trustworthy', JSON.stringify(v.flags));
    assert.match(renderIq(v, r), /effort check \(max vs low\)/);
  });

  it('an endpoint that ignores it is flagged, strongly only against an official baseline', async () => {
    const pinned = await runIq({ ...opts, fetchImpl: effortFetch({ seed: 31, level: 'standard', honest: false }) });
    const v = scoreIq(pinned);
    const f = v.flags.find((x) => x.kind === 'effort-ignored');
    assert.ok(f && !f.strong, JSON.stringify(v.flags));
    assert.strictEqual(v.level, 'questionable');
    const official = await runIq({ ...opts, fetchImpl: effortFetch({ seed: 31, level: 'standard', honest: true }) });
    const vb = scoreIq(pinned, { baseline: official });
    assert.ok(vb.flags.find((x) => x.kind === 'effort-ignored').strong);
  });

  it('needs a high reasoning effort', () => {
    assert.match(iqParams({ api: 'responses', baseUrl: 'https://x', model: 'gpt-6.3-astra', effortCheck: true, reasoningEffort: 'low' }, { OPENAI_API_KEY: 'k' }).error, /--effort-check/);
    assert.ok(iqParams({ api: 'responses', baseUrl: 'https://x', model: 'gpt-6.3-astra', effortCheck: true, reasoningEffort: 'xhigh' }, { OPENAI_API_KEY: 'k' }).params.effortCheck);
  });
});
