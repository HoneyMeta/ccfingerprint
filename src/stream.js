import { cleanAnswer, headers, parseResponse, requestBody, vendorError } from './probe.js';

// Streaming requests for `ccfp identify`: a reply is about 1,000 tokens after any amount of thinking, which is too slow
// for relays that cut silent connections, and some gateways (Codex-style ones) only answer streams.
// The events are folded back into the body the endpoint returns without streaming, so parseResponse() reads both.

const str = (v) => (typeof v === 'string' ? v : '');
const list = (v) => (Array.isArray(v) ? v : []);

// The visible text one event adds.
export function eventText(protocol, e) {
  if (protocol === 'responses') return e.type === 'response.output_text.delta' ? str(e.delta) : '';
  if (protocol === 'anthropic') return e.type === 'content_block_delta' && e.delta?.type === 'text_delta' ? str(e.delta.text) : '';
  if (protocol === 'gemini') return list(e.candidates?.[0]?.content?.parts).filter((p) => !p.thought).map((p) => str(p.text)).join('');
  const d = e.choices?.[0]?.delta ?? e.choices?.[0]?.message;
  return typeof d?.content === 'string' ? d.content : list(d?.content).map((p) => str(p?.text)).join('');
}

export function assembleStream(protocol, events) {
  const failed = events.find((e) => e.type === 'error' || (e.error && typeof e.error === 'object'));
  const text = events.map((e) => eventText(protocol, e)).join('');
  if (protocol === 'responses') {
    const last = events.filter((e) => e.response).at(-1)?.response || {};
    const body = { ...last, status: last.status };
    // some gateways leave `output` empty in the closing event
    const said = list(body.output).some((o) => o.type === 'message' && list(o.content).some((p) => p.text));
    if (!said && text) body.output = [...list(body.output).filter((o) => o.type !== 'message'), { type: 'message', content: [{ type: 'output_text', text }] }];
    if (failed && !text) body.error = failed.error || failed;
    return body;
  }
  if (failed && !text) return { error: failed.error || failed };
  if (protocol === 'anthropic') {
    const start = events.find((e) => e.type === 'message_start')?.message || {};
    const thinking = events.filter((e) => e.type === 'content_block_delta' && e.delta?.type === 'thinking_delta').map((e) => str(e.delta.thinking)).join('');
    const thought = thinking || events.some((e) => e.type === 'content_block_start' && /thinking/.test(e.content_block?.type || ''));
    const delta = events.filter((e) => e.type === 'message_delta');
    return {
      id: start.id,
      model: start.model,
      content: [...(thought ? [{ type: 'thinking', thinking }] : []), { type: 'text', text }],
      stop_reason: delta.map((e) => e.delta?.stop_reason).filter(Boolean).at(-1) || null,
      usage: Object.assign({}, start.usage, ...delta.map((e) => Object.fromEntries(Object.entries(e.usage || {}).filter(([, v]) => v != null))))
    };
  }
  const pick = (get) => events.map(get).filter((v) => v != null && v !== '').at(-1);
  if (protocol === 'gemini') {
    return {
      responseId: pick((e) => e.responseId),
      modelVersion: pick((e) => e.modelVersion),
      usageMetadata: pick((e) => e.usageMetadata),
      promptFeedback: pick((e) => e.promptFeedback),
      candidates: [{ content: { parts: events.flatMap((e) => list(e.candidates?.[0]?.content?.parts)) }, finishReason: pick((e) => e.candidates?.[0]?.finishReason) }]
    };
  }
  const reasoning = events.map((e) => str(e.choices?.[0]?.delta?.reasoning_content) || str(e.choices?.[0]?.delta?.reasoning)).join('');
  const named = events.some((e) => typeof e.choices?.[0]?.delta?.reasoning_content === 'string');
  return {
    id: pick((e) => e.id),
    model: pick((e) => e.model),
    choices: [{ message: { role: 'assistant', content: text, ...(reasoning ? { [named ? 'reasoning_content' : 'reasoning']: reasoning } : {}) }, finish_reason: pick((e) => e.choices?.[0]?.finish_reason) }],
    usage: pick((e) => e.usage),
    ...(pick((e) => e.base_resp) ? { base_resp: pick((e) => e.base_resp) } : {})
  };
}

export function streamUrl(protocol, url) {
  return protocol === 'gemini' ? `${url.replace(/:generateContent$/, ':streamGenerateContent')}?alt=sse` : url;
}

const parseFrame = (frame) => {
  const data = frame.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trimStart()).join('\n');
  if (!data || data === '[DONE]') return null;
  try {
    return JSON.parse(data);
  } catch {
    return null;
  }
};

const pause = (ms, signal) => new Promise((resolve) => {
  const t = setTimeout(resolve, ms);
  signal?.addEventListener('abort', () => { clearTimeout(t); resolve(); }, { once: true });
});

// One request, up to `retries` more on 429, 5xx and network errors. `timeoutMs` is the longest silence, not the total.
// `onText(text)` sees the visible text grow; returning false from it ends the reply early (the model keeps writing).
export async function callStream({ protocol, url, apiKey, auth, stream = true, retries = 2, timeoutMs = 120000, fetchImpl = fetch, signal, onText, wait = 1500, ...rest }) {
  const started = Date.now();
  const hide = (s) => (apiKey ? String(s).replaceAll(apiKey, '***') : String(s));
  let error = null;
  let streaming = stream;
  for (let attempt = 0; attempt <= retries && !signal?.aborted; attempt++) {
    if (attempt) await pause(Math.min(8000, wait * 2 ** (attempt - 1)), signal);
    if (signal?.aborted) break;
    const abort = new AbortController();
    const stop = () => abort.abort();
    signal?.addEventListener('abort', stop, { once: true });
    let silent = false;
    let timer;
    const alive = () => {
      clearTimeout(timer);
      timer = setTimeout(() => { silent = true; abort.abort(); }, timeoutMs);
    };
    alive();
    try {
      const body = requestBody(protocol, rest);
      if (streaming && protocol !== 'gemini') body.stream = true;
      if (streaming && protocol === 'openai') body.stream_options = { include_usage: true };
      const sent = Date.now();
      const res = await fetchImpl(streaming ? streamUrl(protocol, url) : url, { method: 'POST', headers: headers(protocol, apiKey, auth), body: JSON.stringify(body), signal: abort.signal });
      if (!res.ok) {
        const text = await res.text();
        error = `HTTP ${res.status}: ${hide(text).slice(0, 200)}`;
        if (res.status === 400 && streaming && /stream/i.test(text)) {
          streaming = false; // the endpoint does not stream: ask again for a plain reply, without using up a retry
          attempt--;
          continue;
        }
        if (res.status === 429 || res.status >= 500) continue;
        break;
      }
      let raw = '';
      let tail = '';
      let first = null;
      let said = '';
      let cut = false;
      const events = [];
      const decoder = new TextDecoder();
      const take = (frame) => {
        const e = cut ? null : parseFrame(frame);
        if (!e) return;
        events.push(e);
        const add = eventText(protocol, e);
        if (add) {
          said += add;
          if (onText?.(said) === false) cut = true;
        }
      };
      for await (const chunk of res.body) {
        alive();
        first ??= Date.now() - sent;
        const piece = decoder.decode(chunk, { stream: true });
        raw += piece;
        tail += piece;
        const frames = tail.split(/\r?\n\r?\n/);
        tail = frames.pop();
        frames.forEach(take);
        if (cut) break;
      }
      if (tail.trim()) take(tail);
      const json = events.length ? assembleStream(protocol, events) : JSON.parse(raw);
      const vendor = vendorError(json, protocol) || (!events.length && json.error ? { message: String(json.error.message || json.error) } : json.error && !said ? { message: String(json.error.message || json.error), retry: true } : null);
      if (vendor) {
        error = hide(vendor.message).slice(0, 300);
        if (vendor.retry) continue;
        break;
      }
      const parsed = parseResponse(protocol, json);
      const { text: answer, think } = cleanAnswer(parsed.text);
      return { answer, meta: { ...parsed, text: undefined, think, ...(cut ? { finish_reason: 'cut' } : {}), latency_ms: Date.now() - started, first_byte_ms: first, streamed: events.length > 0 } };
    } catch (e) {
      error = silent ? `timeout: nothing received for ${Math.round(timeoutMs / 1000)} s` : e instanceof SyntaxError ? 'the reply is neither JSON nor an event stream' : hide(e.cause?.code || e.message);
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', stop);
    }
  }
  return { answer: '', meta: { error: signal?.aborted ? 'cancelled' : error, latency_ms: Date.now() - started } };
}
