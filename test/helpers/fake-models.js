import http from 'node:http';

// A tiny stand-in for the reference library: a reply starts with a marker that says which model "wrote" it. 1-9 are the
// models below with 97%, 11-19 the same models with 55%, 20 is a program.
export const MODELS = [
  ['gpt-6.3-astra', 'GPT'], ['gpt-6-luna', 'GPT'], ['claude-opus-5.6', 'Claude'], ['claude-sonnet-5.6', 'Claude'],
  ['deepseek-v4-flash', 'DeepSeek'], ['deepseek-v4-flash-0731', 'DeepSeek'], ['kimi-k3', 'Kimi'], ['deepseek-v4.1-flash-1214', 'DeepSeek'], ['grok-4.7', 'Grok']
].map(([id, family]) => ({ id, name: id, family: family.toLowerCase(), family_name: family }));

export function fakeLibrary() {
  return {
    built_at: '2026-12-27T00:00:00.000Z',
    models: MODELS,
    calls: 0,
    analyze(outputs) {
      this.calls++;
      const mark = Number(outputs[0].text.match(/\d+/)[0]);
      if (mark === 20) return { decision: 'not_model', results: [] };
      const p = mark > 10 ? 0.55 : 0.97;
      const own = MODELS[(mark % 10) - 1];
      const rest = MODELS.filter((m) => m !== own);
      const results = [own, ...rest].map((m, i) => ({ model: m.id, display_name: m.name, family: m.family, family_name: m.family_name, score: -i, probability: i ? (1 - p) / rest.length : p }));
      if (outputs.length < 3) return { decision: 'partial', results: results.map((r) => ({ ...r, probability: null })) };
      return { decision: 'scored', results };
    }
  };
}

export const markOf = (id) => MODELS.findIndex((m) => m.id === id) + 1;
export const reply = (mark, n = 330) => [mark, ...Array.from({ length: n - 1 }, (_, i) => 1 + ((i * 97 + mark * 13) % 355))].join(', ');

// An endpoint that speaks OpenAI Chat. `next(n, body)` gives the n-th answer: a marker, a text, or
// { status, body } for an error; `echo` is the model name it reports (default: the one requested).
export async function fakeEndpoint(next, { echo, stream = true, usage = { prompt_tokens: 300, completion_tokens: 1000 } } = {}) {
  const requests = [];
  const server = http.createServer(async (req, res) => {
    let raw = '';
    for await (const c of req) raw += c;
    const body = JSON.parse(raw || '{}');
    const n = requests.push({ url: req.url, headers: req.headers, body });
    let a = next(n, body);
    if (a && typeof a === 'object' && a.status) {
      res.writeHead(a.status, { 'content-type': 'application/json' });
      return res.end(JSON.stringify(a.body || { error: { message: 'no channel' } }));
    }
    if (typeof a === 'number') a = reply(a);
    const model = echo || body.model;
    if (body.stream && !stream) {
      res.writeHead(400, { 'content-type': 'application/json' });
      return res.end('{"error":{"message":"stream is not supported"}}');
    }
    if (!body.stream) {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ id: 'chatcmpl-1', model, choices: [{ index: 0, message: { role: 'assistant', content: a }, finish_reason: 'stop' }], usage }));
    }
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const send = (x) => res.write(`data: ${JSON.stringify({ id: 'chatcmpl-1', model, ...x })}\n\n`);
    for (const part of a.match(/[\s\S]{1,200}/g) || []) send({ choices: [{ index: 0, delta: { content: part } }] });
    send({ choices: [{ index: 0, delta: {}, finish_reason: 'stop' }], usage });
    res.end('data: [DONE]\n\n');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  return {
    requests,
    base: `http://127.0.0.1:${server.address().port}/v1`,
    close: () => { server.closeAllConnections(); return new Promise((r) => server.close(r)); }
  };
}
