import { describe, it } from 'node:test';
import assert from 'node:assert';
import { callStream } from '../src/stream.js';
import { endpointUrl } from '../src/probe.js';

const KEY = 'sk-very-secret-000';
const enc = new TextEncoder();
// a reply whose body arrives in the given pieces
const body = (pieces, { status = 200, gap = 0 } = {}) => new Response(new ReadableStream({
  async start(c) {
    for (const p of pieces) {
      if (gap) await new Promise((r) => setTimeout(r, gap));
      try { c.enqueue(typeof p === 'string' ? enc.encode(p) : p); } catch { return; }
    }
    try { c.close(); } catch { /* cancelled */ }
  }
}), { status });
const sse = (events, name = false) => events.map((e) => `${name ? `event: ${e.type}\n` : ''}data: ${JSON.stringify(e)}\n\n`).join('');
async function call(protocol, replies, options = {}) {
  const sent = [];
  const r = await callStream({
    protocol, url: endpointUrl(protocol, 'https://relay.example.com/v1', 'm'), apiKey: KEY, model: 'm', prompt: 'hi', wait: 1,
    fetchImpl: async (url, init) => {
      sent.push({ url: String(url), body: JSON.parse(init.body) });
      const next = replies[Math.min(sent.length, replies.length) - 1];
      if (next instanceof Error) throw next;
      return typeof next === 'function' ? next(init) : next;
    },
    ...options
  });
  return { ...r, sent };
}

const EVENTS = {
  openai: [{ id: 'chatcmpl-1', model: 'x', choices: [{ index: 0, delta: { role: 'assistant', content: '12, ' } }] }, { id: 'chatcmpl-1', model: 'x', choices: [{ index: 0, delta: { content: '数 7' } }] }, { id: 'chatcmpl-1', model: 'x', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] }, { id: 'chatcmpl-1', model: 'x', choices: [], usage: { prompt_tokens: 5, completion_tokens: 9 } }],
  responses: [{ type: 'response.created', response: { id: 'resp_1', model: 'x' } }, { type: 'response.output_text.delta', delta: '12, ' }, { type: 'response.output_text.delta', delta: '数 7' }, { type: 'response.completed', response: { id: 'resp_1', model: 'x', status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: '12, 数 7' }] }], usage: { input_tokens: 5, output_tokens: 9 } } }],
  anthropic: [{ type: 'message_start', message: { id: 'msg_1', model: 'x', usage: { input_tokens: 5, output_tokens: 1 } } }, { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }, { type: 'ping' }, { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: '12, ' } }, { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: '数 7' } }, { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 9 } }, { type: 'message_stop' }],
  gemini: [{ responseId: 'g1', modelVersion: 'x', candidates: [{ content: { parts: [{ text: '12, ' }] } }] }, { responseId: 'g1', modelVersion: 'x', candidates: [{ content: { parts: [{ text: '数 7' }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 9 } }]
};

describe('streamed replies', () => {
  for (const [protocol, events] of Object.entries(EVENTS)) {
    it(`puts a ${protocol} stream together, however it is cut into pieces`, async () => {
      const bytes = enc.encode(`${sse(events, protocol !== 'openai')}${protocol === 'openai' ? 'data: [DONE]\n\n' : ''}`);
      for (const size of [1e9, 7]) {
        const pieces = [];
        for (let i = 0; i < bytes.length; i += size) pieces.push(bytes.slice(i, i + size));
        const seen = [];
        const { answer, meta, sent } = await call(protocol, [() => body(pieces)], { onText: (t) => { seen.push(t); } });
        assert.strictEqual(answer, '12, 数 7');
        assert.deepStrictEqual([meta.model, meta.prompt_tokens, meta.completion_tokens, meta.streamed], ['x', 5, 9, true]);
        assert.deepStrictEqual(seen, ['12, ', '12, 数 7']);
        assert.ok(protocol === 'gemini' ? /:streamGenerateContent\?alt=sse$/.test(sent[0].url) : sent[0].body.stream === true);
      }
    });
  }
  it('accepts a plain JSON reply to a streaming request', async () => {
    const { answer, meta } = await call('openai', [() => body([JSON.stringify({ id: 'a', model: 'x', choices: [{ message: { content: '1, 2' }, finish_reason: 'stop' }] })])]);
    assert.deepStrictEqual([answer, meta.streamed], ['1, 2', false]);
  });
  it('asks without a stream when the endpoint refuses one', async () => {
    const { answer, sent } = await call('openai', [() => body(['{"error":{"message":"stream_options is not supported"}}'], { status: 400 }), () => body([JSON.stringify({ choices: [{ message: { content: 'ok' } }] })])], { retries: 0 });
    assert.deepStrictEqual([answer, sent.length, sent[1].body.stream], ['ok', 2, false]);
  });
  it('tries again after 429, 5xx and network errors, not after other errors', async () => {
    const good = () => body([sse(EVENTS.openai)]);
    for (const first of [() => body(['x'], { status: 429 }), () => body(['x'], { status: 503 }), Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNRESET' } })]) {
      assert.strictEqual((await call('openai', [first, good])).answer, '12, 数 7');
    }
    const denied = await call('openai', [() => body([`bad key ${KEY}`], { status: 401 })]);
    assert.deepStrictEqual([denied.sent.length, denied.meta.error], [1, 'HTTP 401: bad key ***']);
  });
  it('reports an error inside the stream', async () => {
    const { meta } = await call('openai', [() => body(['data: {"error":{"message":"overloaded"}}\n\n'])], { retries: 0 });
    assert.match(meta.error, /overloaded/);
  });
  it('limits silence, not the whole reply', async () => {
    const hang = (init) => new Response(new ReadableStream({ start(c) { init.signal.addEventListener('abort', () => c.error(init.signal.reason)); } }));
    const { meta } = await call('openai', [hang], { retries: 0, timeoutMs: 60 });
    assert.match(meta.error, /timeout/);
    const slow = await call('openai', [() => body(EVENTS.openai.map((e) => sse([e])), { gap: 150 })], { retries: 0, timeoutMs: 400 });
    assert.strictEqual(slow.answer, '12, 数 7');
  });
  it('ends early when told to, also within one piece', async () => {
    const many = sse(Array.from({ length: 50 }, (_, i) => ({ choices: [{ index: 0, delta: { content: `${i} ` } }] })));
    const { answer, meta } = await call('openai', [() => body([many])], { onText: (t) => t.length < 10 });
    assert.deepStrictEqual([answer, meta.finish_reason], ['0 1 2 3 4', 'cut']);
  });
  it('stops at once when cancelled', async () => {
    const abort = new AbortController();
    const hang = (init) => { setTimeout(() => abort.abort(), 20); return new Response(new ReadableStream({ start(c) { init.signal.addEventListener('abort', () => c.error(init.signal.reason)); } })); };
    const { meta, sent } = await call('openai', [hang], { signal: abort.signal });
    assert.deepStrictEqual([meta.error, sent.length], ['cancelled', 1]);
  });
});
