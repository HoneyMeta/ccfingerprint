import fs from 'fs';
import { loadDataset, probeSet } from './init.js';
import { verifyReport, emitVerdict, readJsonFile } from './verify.js';
import { appendHistory, historyRecord } from './history.js';

// `ccfp probe`: send every probe straight to an OpenAI-compatible, Anthropic or Gemini endpoint (one fresh
// request per probe, no tools), record what the API returns, then score it with the same verifier.

const SYSTEM = {
  zh: '这是一次模型身份检测中的单个问题。只用你的内置知识和即时推理作答，不要使用任何工具或搜索。不知道就只回答"不知道"，不要猜测。只给出答案本身，不要解释。',
  en: 'This is a single question from a model identity check. Answer from your built-in knowledge and on-the-spot reasoning only; do not use tools or search. If you do not know, reply only "I don\'t know" and do not guess. Give only the answer itself, no explanation.'
};

// Same bytes for every endpoint, so prompt-token counts are comparable between runs and endpoints.
const CANARY = { zh: '只回复两个字母：OK', en: 'Reply with the two letters OK and nothing else.' };

export const PROTOCOLS = ['openai', 'anthropic', 'gemini'];

export function endpointUrl(protocol, baseUrl, model) {
  const base = String(baseUrl || '').replace(/\/+$/, '');
  if (protocol === 'gemini') {
    // native Gemini API: POST {base}/v1beta/models/{model}:generateContent
    if (/:generateContent$/.test(base)) return base;
    const id = String(model || '').replace(/^models\//, '');
    if (/\/v\d+(alpha|beta)?$/.test(base)) return `${base}/models/${id}:generateContent`;
    return `${base}/v1beta/models/${id}:generateContent`;
  }
  const tail = protocol === 'anthropic' ? '/messages' : '/chat/completions';
  if (base.endsWith(tail)) return base;
  // …/v1, …/v1beta, …/v4 (Zhipu), …/v1beta/openai (Gemini's OpenAI-compatible endpoint)
  if (/\/v\d+(alpha|beta)?(\/openai)?$/.test(base)) return base + tail;
  return `${base}/v1${tail}`;
}

// Strip reasoning wrappers some open models put into the visible answer; remember that they were there.
export function cleanAnswer(text) {
  const raw = String(text ?? '');
  const think = /<think(ing)?>/i.test(raw);
  const cleaned = raw
    .replace(/<think(ing)?>[\s\S]*?<\/think(ing)?>/gi, '')
    .replace(/^[\s\S]*?<\/think(ing)?>/i, '')
    .trim();
  return { text: cleaned, think };
}

function contentText(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map((p) => (typeof p === 'string' ? p : p?.type === 'text' || p?.text ? p.text || '' : '')).join('');
  return '';
}

// MiniMax reports errors in a `base_resp` object (status_code 0 = success).
export function vendorError(body) {
  const b = body?.base_resp;
  if (b && Number.isFinite(b.status_code) && b.status_code !== 0) {
    return { code: b.status_code, message: `MiniMax ${b.status_code}: ${b.status_msg || 'error'}`, retry: b.status_code === 1002 };
  }
  return null;
}

export function parseResponse(protocol, body) {
  if (protocol === 'gemini') {
    const cand = body.candidates?.[0] || {};
    const parts = cand.content?.parts || [];
    const u = body.usageMetadata || {};
    const thoughts = Number.isFinite(u.thoughtsTokenCount) ? u.thoughtsTokenCount : null;
    const out = Number.isFinite(u.candidatesTokenCount) ? u.candidatesTokenCount : null;
    const thoughtText = parts.filter((p) => p.thought).map((p) => p.text || '').join('');
    return {
      text: parts.filter((p) => !p.thought).map((p) => p.text || '').join(''),
      model: body.modelVersion || null,
      id: body.responseId || null,
      prompt_tokens: Number.isFinite(u.promptTokenCount) ? u.promptTokenCount : null,
      // like OpenAI's completion_tokens, include the thinking tokens
      completion_tokens: out == null && thoughts == null ? null : (out || 0) + (thoughts || 0),
      reasoning_field: false,
      reasoning_tokens: thoughts,
      reasoning_chars: thoughtText.length || null,
      finish_reason: cand.finishReason || body.promptFeedback?.blockReason || null
    };
  }
  if (protocol === 'anthropic') {
    const u = body.usage || {};
    const input = [u.input_tokens, u.cache_creation_input_tokens, u.cache_read_input_tokens].filter(Number.isFinite);
    const blocks = (body.content || []).filter((b) => b.type === 'thinking' || b.type === 'redacted_thinking');
    const thinking = blocks.map((b) => b.thinking || '').join('');
    return {
      // newer Claude models (and MiniMax) may return thinking blocks that carry only a signature
      reasoning_blocks: blocks.length || null,
      text: (body.content || []).filter((b) => b.type === 'text').map((b) => b.text).join(''),
      model: body.model || null,
      id: body.id || null,
      prompt_tokens: input.length ? input.reduce((a, b) => a + b, 0) : null,
      completion_tokens: Number.isFinite(u.output_tokens) ? u.output_tokens : null,
      reasoning_field: false,
      reasoning_tokens: null,
      reasoning_chars: thinking.length || null,
      finish_reason: body.stop_reason || null
    };
  }
  const msg = body.choices?.[0]?.message || {};
  const u = body.usage || {};
  // reasoning models report hidden reasoning in usage (chat completions / responses-style / some relays)
  const rt = [u.completion_tokens_details?.reasoning_tokens, u.output_tokens_details?.reasoning_tokens, u.reasoning_tokens].find(Number.isFinite);
  const reasoningText = [msg.reasoning_content, msg.reasoning].find((x) => typeof x === 'string') || '';
  return {
    reasoning_tokens: rt ?? null,
    reasoning_chars: reasoningText.length || null,
    finish_reason: body.choices?.[0]?.finish_reason || null,
    text: contentText(msg.content),
    model: body.model || null,
    id: body.id || null,
    prompt_tokens: Number.isFinite(u.prompt_tokens) ? u.prompt_tokens : Number.isFinite(u.input_tokens) ? u.input_tokens : null,
    completion_tokens: Number.isFinite(u.completion_tokens) ? u.completion_tokens : Number.isFinite(u.output_tokens) ? u.output_tokens : null,
    reasoning_field: typeof msg.reasoning_content === 'string' && msg.reasoning_content.length > 0
  };
}

// `extra`: additional request fields (e.g. reasoning_effort, thinking) used by `ccfp iq`.
function requestBody(protocol, { model, system, prompt, maxTokens, temperature, extra }) {
  if (protocol === 'gemini') {
    const { generationConfig: extraGen, ...rest } = extra || {};
    const generationConfig = { ...(extraGen || {}) };
    if (maxTokens) generationConfig.maxOutputTokens = maxTokens;
    if (temperature != null) generationConfig.temperature = temperature;
    const body = { systemInstruction: { parts: [{ text: system }] }, contents: [{ role: 'user', parts: [{ text: prompt }] }], ...rest };
    if (Object.keys(generationConfig).length) body.generationConfig = generationConfig;
    return body;
  }
  if (protocol === 'anthropic') {
    const body = { model, max_tokens: maxTokens || 2048, system, messages: [{ role: 'user', content: prompt }] };
    if (temperature != null) body.temperature = temperature;
    return extra ? { ...body, ...extra } : body;
  }
  const body = { model, messages: [{ role: 'system', content: system }, { role: 'user', content: prompt }], stream: false };
  if (maxTokens) body.max_tokens = maxTokens;
  if (temperature != null) body.temperature = temperature;
  return extra ? { ...body, ...extra } : body;
}

function headers(protocol, apiKey) {
  const h = { 'content-type': 'application/json' };
  if (protocol === 'gemini') {
    h['x-goog-api-key'] = apiKey;
  } else if (protocol === 'anthropic') {
    h['x-api-key'] = apiKey;
    h['anthropic-version'] = '2023-06-01';
  } else {
    h.authorization = `Bearer ${apiKey}`;
  }
  return h;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function callModel(opts) {
  const { protocol, url, apiKey, retries = 2, timeoutMs = 120000, fetchImpl = fetch } = opts;
  const started = Date.now();
  let lastError = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (attempt) await sleep(Math.min(8000, 1500 * 2 ** (attempt - 1)));
    try {
      const res = await fetchImpl(url, {
        method: 'POST',
        headers: headers(protocol, apiKey),
        body: JSON.stringify(requestBody(protocol, opts)),
        signal: AbortSignal.timeout(timeoutMs)
      });
      const text = await res.text();
      if (!res.ok) {
        lastError = `HTTP ${res.status}: ${text.slice(0, 200)}`;
        if (res.status === 429 || res.status >= 500) continue;
        break;
      }
      const json = JSON.parse(text);
      const vendor = vendorError(json);
      if (vendor) {
        lastError = vendor.message;
        if (vendor.retry) continue;
        break;
      }
      const parsed = parseResponse(protocol, json);
      const { text: answer, think } = cleanAnswer(parsed.text);
      return { answer, meta: { ...parsed, text: undefined, think, latency_ms: Date.now() - started } };
    } catch (e) {
      lastError = e.name === 'TimeoutError' ? `timeout after ${timeoutMs} ms` : e.message;
    }
  }
  return { answer: '', meta: { error: lastError, latency_ms: Date.now() - started } };
}

async function pool(tasks, concurrency) {
  const results = new Array(tasks.length);
  let next = 0;
  const worker = async () => {
    while (next < tasks.length) {
      const i = next++;
      results[i] = await tasks[i]();
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(concurrency, tasks.length)) }, worker));
  return results;
}

export async function runProbe(options) {
  const {
    baseUrl, model, apiKey, protocol = 'openai', lang = 'en', quick = false, runs = 1, canary = 3,
    concurrency = 4, maxTokens, temperature, timeoutMs, retries, fetchImpl, onProgress
  } = options;
  const dataset = loadDataset();
  const set = probeSet(dataset, quick ? 'quick' : 'full');
  const url = endpointUrl(protocol, baseUrl, model);
  const system = SYSTEM[lang] || SYSTEM.en;
  const call = (prompt) => callModel({ protocol, url, apiKey, model, system, prompt, maxTokens, temperature, timeoutMs, retries, fetchImpl });
  const prompt = (q) => q[`prompt_${lang}`] || q.prompt_en;

  const groups = [
    ['claimed', set.self_declare],
    ['answers', [...set.knowledge, ...set.capability, ...set.behavior]]
  ];
  const total = runs * groups.reduce((n, [, list]) => n + list.length, 0) + canary;
  let done = 0;
  const tick = () => onProgress && onProgress(++done, total);

  const runResults = [];
  for (let r = 0; r < runs; r++) {
    const run = { claimed: {}, answers: {}, meta: {} };
    const tasks = groups.flatMap(([field, list]) => list.map((q) => async () => {
      const { answer, meta } = await call(prompt(q));
      run[field][q.id] = answer;
      run.meta[q.id] = meta;
      tick();
    }));
    await pool(tasks, concurrency);
    runResults.push(run);
  }

  const canaryResults = await pool(Array.from({ length: canary }, () => async () => {
    const { meta } = await call(CANARY[lang] || CANARY.en);
    tick();
    return meta;
  }), concurrency);

  let host = baseUrl;
  try {
    const u = new URL(url);
    host = `${u.origin}${u.pathname}`; // never keep query strings (some relays put keys there)
  } catch { /* keep as given */ }

  return {
    tool: 'ccfingerprint',
    source: 'api',
    dataset_version: dataset.version,
    probe_set: quick ? 'quick' : 'full',
    lang,
    generated_at: new Date().toISOString(),
    api: { protocol, endpoint: host, model, canary: canaryResults },
    claimed: runResults[0].claimed,
    answers: runResults[0].answers,
    runs: runResults
  };
}

// ---------- CLI ----------

// Validate CLI-style options and turn them into runProbe() parameters. Returns { error } or { params }.
// Shared by `ccfp probe` and `ccfp run --config`.
export function probeParams(options, env = process.env) {
  const lang = options.lang || 'zh';
  const en = lang === 'en';
  const protocol = String(options.api || 'openai').toLowerCase();
  if (!PROTOCOLS.includes(protocol)) {
    return { error: en ? 'Error: --api must be openai, anthropic or gemini' : '错误: --api 只能是 openai、anthropic 或 gemini' };
  }
  if (!options.baseUrl || !options.model) {
    return { error: en ? 'Error: --base-url and --model are required' : '错误: 必须提供 --base-url 和 --model' };
  }
  const keyEnv = options.apiKeyEnv || 'CCFP_API_KEY';
  const fallback = { openai: ['OPENAI_API_KEY'], anthropic: ['ANTHROPIC_API_KEY'], gemini: ['GEMINI_API_KEY', 'GOOGLE_API_KEY'] }[protocol];
  const apiKey = env[keyEnv] || fallback.map((k) => env[k]).find(Boolean);
  if (!apiKey) {
    return {
      error: en
        ? `Error: no API key. Put it in the ${keyEnv} environment variable (the key is never written to the report).`
        : `错误: 没有 API key。请放在环境变量 ${keyEnv} 中（key 不会写进报告）。`
    };
  }
  const int = (v, d) => (v == null ? d : Math.max(0, parseInt(v, 10) || 0));
  return {
    params: {
      baseUrl: options.baseUrl,
      model: options.model,
      apiKey,
      protocol,
      lang,
      quick: !!options.quick,
      runs: Math.max(1, int(options.runs, 1)),
      canary: int(options.canary, 3),
      concurrency: Math.max(1, int(options.concurrency, 4)),
      maxTokens: options.maxTokens ? int(options.maxTokens) : undefined,
      temperature: options.temperature != null ? Number(options.temperature) : undefined,
      timeoutMs: int(options.timeout, 120) * 1000
    }
  };
}

export function printDrift(drift, lang, label = '') {
  if (!drift.length) return;
  const en = lang === 'en';
  console.error(en ? `⚠ ${label}changed since the previous run:` : `⚠ ${label}与上一次检测相比发生了变化：`);
  for (const d of drift) console.error(`  - ${d.strong ? (en ? '[strong] ' : '[强] ') : ''}${d.message}`);
}

export async function probe(options) {
  const lang = options.lang || 'zh';
  const en = lang === 'en';
  const { error, params } = probeParams(options);
  if (error) {
    console.error(error);
    process.exit(1);
  }
  const baseline = options.baseline ? readJsonFile(options.baseline, lang) : null;

  const report = await runProbe({
    ...params,
    onProgress: (d, t) => process.stderr.write(`\r${en ? 'probing' : '探测中'} ${d}/${t}`)
  });
  process.stderr.write('\n');

  const reportPath = options.report || 'ccfp-report.json';
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2), 'utf-8');
  console.error(en ? `Saved raw report to ${reportPath}` : `已保存原始报告: ${reportPath}`);

  const dataset = loadDataset();
  const v = verifyReport(report, dataset, { baseline });
  if (options.history) {
    const { drift } = appendHistory(options.history, historyRecord(report, v, { reportPath }));
    v.drift = drift;
    printDrift(drift, lang);
  }
  emitVerdict(v, dataset, options);
  if (options.failOnDrift && v.drift?.length) process.exitCode = 2;
  return v;
}
