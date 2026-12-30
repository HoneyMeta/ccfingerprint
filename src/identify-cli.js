import fs from 'fs';
import path from 'path';
import { generateChallenges } from 'lmfpd-sdk';
import { renderHtml } from './html.js';
import { MAX_ROUNDS, buildReport, rescore, runIdentify } from './identify.js';
import { HISTORY_FILE, badgeFor, checkRecord, describe, identifyEvents, identifyLine, percent, renderIdentify, saveCheck } from './identify-report.js';
import { requestExtras } from './iq.js';
import { getLibrary } from './library.js';
import { TOOLS, findTool, findTools } from './local.js';
import { notifyRound } from './notify.js';
import { probeParams } from './probe.js';
import { loadConfig, parseInterval, readConfig } from './run.js';
import { readJsonFile } from './verify.js';

// `ccfp identify`: one endpoint from options, every endpoint of a config file (optionally on a timer), pasted replies,
// or a saved report scored again with the current library. The web page (`ccfp ui`) uses identifyParams / identifyAll too.

const LONG = ['high', 'xhigh', 'max'];

export function identifyParams(options, env = process.env) {
  const { error, params } = probeParams({ ...options, audio: false }, env);
  if (error) return { error };
  const effort = options.reasoningEffort || null;
  let extra;
  try {
    extra = requestExtras(params.protocol, { reasoningEffort: effort || undefined, model: params.model });
  } catch (e) {
    return { error: e.message };
  }
  const seconds = Number(options.timeout);
  return {
    params: {
      baseUrl: params.baseUrl,
      model: params.model,
      apiKey: params.apiKey,
      auth: params.auth,
      protocol: params.protocol,
      lang: params.lang,
      expect: options.expect || undefined,
      reasoningEffort: effort,
      extra,
      maxTokens: options.maxTokens ? params.maxTokens : params.protocol === 'anthropic' && LONG.includes(effort) ? 32000 : undefined,
      timeoutMs: (Number.isFinite(seconds) && seconds > 0 ? seconds : 300) * 1000,
      concurrency: Math.min(3, options.concurrency == null ? 3 : params.concurrency),
      rounds: Math.min(MAX_ROUNDS, Math.max(1, parseInt(options.rounds, 10) || MAX_ROUNDS)),
      stream: options.stream !== false,
      anyway: !!options.anyway
    }
  };
}

// Check the endpoints of a config one after another. `keys` (name → key) stands in for environment variables.
export async function identifyAll(raw, { configDir = '.', env = process.env, library, overrides = {}, only, keys = {}, origin = 'cli', log = () => {}, fetchImpl, signal, onProgress, onResult = () => {}, wait } = {}) {
  const loaded = loadConfig(raw);
  if (loaded.error) return { error: loaded.error };
  const settings = loaded.settings;
  const outDir = path.resolve(configDir, overrides.outDir || settings.outDir);
  const results = [];
  for (const ep of loaded.endpoints) {
    if (signal?.aborted) break;
    if (only ? !only.includes(ep.name) : ep.identify === false) continue;
    const key = keys[ep.name];
    // a max_tokens set for the short answers of `ccfp probe` would cut 300 numbers off
    const { error, params } = identifyParams({ ...ep, ...(key ? { apiKeyEnv: 'KEY', keyFrom: undefined } : {}), lang: overrides.lang || ep.lang || settings.lang, rounds: overrides.rounds || ep.rounds, stream: overrides.stream === false ? false : ep.stream, anyway: overrides.anyway, maxTokens: ep.maxTokens && Math.max(8192, Number(ep.maxTokens) || 0) }, key ? { KEY: key } : env);
    if (error) {
      results.push({ name: ep.name, error });
      onResult(results.at(-1));
      log(`✗ ${ep.name}: ${error}`);
      continue;
    }
    log(`→ ${ep.name} (${params.protocol} ${params.model})`);
    const result = await runIdentify({ ...params, wait }, { library, fetchImpl, signal, onProgress: (p) => onProgress?.(ep.name, p) });
    if (result.verdict === 'cancelled') break;
    const record = saveCheck(result, { outDir, name: ep.name, origin });
    const entry = { name: ep.name, result, record, ...(result.verdict === 'failed' ? { error: result.error } : {}) };
    results.push(entry);
    onResult(entry);
    log(`  ${identifyLine(entry, params.lang)}`);
  }
  return { at: new Date().toISOString(), outDir, results, settings, errors: results.filter((x) => x.error).length };
}

// How a round is told to a group
export const IDENTIFY_MESSAGES = {
  file: 'identify-notify-state.json',
  events: identifyEvents,
  lineOf: identifyLine,
  details: HISTORY_FILE,
  endpoint: (x) => ({ verdict: x.result.verdict, closest: x.result.ranking?.[0]?.model || null, confidence: x.result.ranking?.[0]?.p ?? null, suspect: x.result.suspect?.model || null })
};

export function renderAll(round, lang) {
  const en = lang === 'en';
  const L = [`# ${en ? 'Model fingerprints' : '模型指纹'}`, ''];
  L.push(`| ${en ? 'Endpoint' : '端点'} | ${en ? 'Ordered' : '购买的型号'} | ${en ? 'Result' : '结论'} | ${en ? 'Closest' : '最像'} | ${en ? 'Confidence' : '把握'} |`, '|---|---|---|---|---|');
  for (const x of round.results) {
    const top = x.result?.ranking?.[0];
    L.push(`| ${x.name} | ${x.result?.claim?.id || '-'} | ${x.error ? `✗ ${x.error.replace(/\|/g, '/').replace(/\s+/g, ' ').slice(0, 120)}` : describe(x.result, lang).head} | ${top?.name || '-'} | ${percent(top?.p)} |`);
  }
  L.push('');
  for (const x of round.results.filter((r) => r.result?.verdict === 'mismatch')) L.push(`- ${x.name}: ${describe(x.result, lang).lines.join(' ')}`);
  return L.join('\n');
}

// ---------- the coding tools on this computer ----------

// The endpoints that Claude Code, Codex and Gemini CLI use now, as a config: { raw } or { params } for one of them.
function localEndpoints(options, { env, lang }) {
  const en = lang === 'en';
  const t = (zh, e) => (en ? e : zh);
  const one = options.local === true ? null : String(options.local).toLowerCase();
  if (one && !Object.hasOwn(TOOLS, one)) return { error: t(`错误: --local 后面只能写 ${Object.keys(TOOLS).join('、')}，或者什么都不写`, `Error: --local takes ${Object.keys(TOOLS).join(', ')}, or nothing for all of them`) };
  const tools = one ? [findTool(one, { env })].filter(Boolean) : findTools({ env });
  if (!tools.length) return { error: t(`错误: 没找到 ${one ? TOOLS[one] : Object.values(TOOLS).join('、')} 的设置。`, `Error: no settings of ${one ? TOOLS[one] : Object.values(TOOLS).join(', ')} found.`) };
  const say = (x) => (en ? x.en : x.zh);
  for (const x of tools) {
    if (options.model && tools.filter((o) => o.ready).length === 1 && x.ready) Object.assign(x, { model: options.model, model_note: null });
    const more = x.problem || x.model_note;
    console.error(`${x.ready ? '→' : '·'} ${x.label}: ${[x.base_url, x.model].filter(Boolean).join('  ')}${more ? `\n  ${say(more)}` : ''}`);
  }
  const ready = tools.filter((x) => x.ready);
  if (!ready.length) return { error: t('错误: 没有能检测的接口。', 'Error: nothing to check.') };
  if (options.model && ready.length > 1) return { error: t('错误: 找到了不止一个工具，--model 要和 --local <工具名> 一起用。', 'Error: more than one tool found; use --model together with --local <tool>.') };
  const nameless = ready.find((x) => !x.model);
  if (nameless) return { error: t(`错误: ${nameless.label} 的设置里没写型号，加上 --local ${nameless.tool} --model <型号>。`, `Error: the settings of ${nameless.label} name no model; add --local ${nameless.tool} --model <id>.`) };
  const endpoints = ready.map((x) => ({ name: x.label, base_url: x.base_url, api: x.api, model: x.model, key_from: x.tool }));
  if (endpoints.length > 1) return { raw: { lang, endpoints } };
  const { base_url: baseUrl, key_from: keyFrom, api, model } = endpoints[0];
  return identifyParams({ ...options, lang, baseUrl, api, model, keyFrom }, env);
}

// ---------- pasted replies ----------

export function makeSheet(lang = 'zh', challenges = generateChallenges(3), file = 'ccfp-identify-sheet.md') {
  const en = lang === 'en';
  const L = en
    ? ['# Model fingerprint by hand', '', 'For chat apps and subscriptions without an API key.', '', '1. Send each of the three prompts in a new chat, with web search and code tools switched off.', '2. Paste each reply, unchanged, under its "Reply" heading and save the file.', `3. Run: \`ccfp identify --grade ${file} --model <the model you picked> --lang en\``, '']
    : ['# 手动测模型指纹', '', '适合没有 API 的聊天网页和订阅账号。', '', '1. 三段提示词各开一个新对话发出去，关掉联网和代码工具。', '2. 把回复原样粘到对应的“回复”下面，保存文件。', `3. 运行：\`ccfp identify --grade ${file} --model <你选的型号>\``, ''];
  challenges.forEach((c, i) => L.push(`## ${en ? 'Prompt' : '提示词'} ${i + 1}`, '', `<!-- ccfp-challenge ${c.expected_count} -->`, '```text', c.prompt, '```', '', `## ${en ? 'Reply' : '回复'} ${i + 1}`, '', '<!-- ccfp-reply -->', '', ''));
  return L.join('\n');
}

export function parseSheet(text) {
  return String(text).split(/<!-- ccfp-challenge /).slice(1).map((part) => {
    const [ask, reply = ''] = part.split('<!-- ccfp-reply -->');
    return {
      expected_count: parseInt(ask, 10),
      prompt: (ask.match(/```text\r?\n([\s\S]*?)\r?\n```/) || [])[1] || '',
      answer: reply.replace(/\r?\n## [^\n]*\s*$/, '').trim(),
      meta: {}
    };
  }).filter((s) => s.expected_count > 0);
}

export function gradeReplies(samples, { model, library, lang = 'zh' }) {
  return buildReport({ rounds: [{ samples }], model, library, lang, source: 'pasted' });
}

// ---------- CLI ----------

const fail = (message) => {
  console.error(message);
  process.exitCode = 1;
  return null;
};

function progressLine(en) {
  let last = '';
  return ({ round, rounds, samples }) => {
    const text = `${en ? 'round' : '第'} ${round}${en ? ` (at most ${rounds})` : ` 轮（最多 ${rounds} 轮）`}  ${samples.map((s) => `${String(s.count).padStart(3)}/${s.expected}`).join('  ')}`;
    if (text !== last && process.stderr.isTTY) process.stderr.write(`\r${text}`);
    last = text;
  };
}

function finish(result, options, lang) {
  const en = lang === 'en';
  const md = renderIdentify(result, { lang });
  const output = options.output || 'ccfp-identify.md';
  fs.writeFileSync(output, `${md}\n`, 'utf-8');
  if (options.html) {
    fs.writeFileSync(options.html, renderHtml(md, { title: `ccfp identify · ${result.claim?.id || ''}`, badge: badgeFor(result, lang) }), 'utf-8');
    console.error(en ? `Saved HTML report to ${options.html}` : `已保存 HTML 报告: ${options.html}`);
  }
  if (options.history) fs.appendFileSync(options.history, `${JSON.stringify(checkRecord(result))}\n`, 'utf-8');
  console.log(options.json ? JSON.stringify(result, null, 2) : `\n${md}`);
  if (result.verdict === 'failed') process.exitCode = 1;
  else if (options.failOnMismatch && result.verdict === 'mismatch') process.exitCode = 2;
  return result;
}

export async function identify(options, { env = process.env, fetchImpl, load = getLibrary } = {}) {
  const lang = options.lang || 'zh';
  const en = lang === 'en';
  if (options.sheet) {
    const file = options.sheet === true ? 'ccfp-identify-sheet.md' : options.sheet;
    if (fs.existsSync(file) && !options.force) return fail(en ? `Error: "${file}" already exists (add --force to overwrite it).` : `错误: "${file}" 已存在（加 --force 覆盖）。`);
    fs.writeFileSync(file, makeSheet(lang, undefined, file), 'utf-8');
    console.log(en ? `Saved three prompts to ${file}. Follow the steps at the top of the file.` : `三段提示词已写进 ${file}，照文件开头的步骤做。`);
    return file;
  }
  // check the input before downloading anything
  let ready;
  if (options.config) ready = { raw: readConfig(options.config, lang) };
  else if (options.from) ready = { report: readJsonFile(options.from, lang) };
  else if (options.grade) {
    if (!fs.existsSync(options.grade)) return fail(en ? `Error: file not found "${options.grade}".` : `错误: 找不到文件 "${options.grade}"。`);
    const samples = parseSheet(fs.readFileSync(options.grade, 'utf-8'));
    if (!samples.some((s) => s.answer)) return fail(en ? 'Error: no replies in this file. Create it with "ccfp identify --sheet" and paste the replies under the "Reply" headings.' : '错误: 文件里没有回复。先用 “ccfp identify --sheet” 生成，再把回复粘到“回复”下面。');
    ready = { samples };
  } else if (!options.list) {
    const { error, params, raw } = options.local ? localEndpoints(options, { env, lang }) : identifyParams({ ...options, lang }, env);
    if (error) return fail(error);
    ready = raw ? { raw } : { params };
  }
  const every = options.every ? parseInterval(options.every) : null;
  if (options.every && !every) return fail(en ? 'Error: --every needs an interval like 1h, 6h or 1d' : '错误: --every 需要时间间隔，例如 1h、6h、1d');
  if (options.every && !options.config) return fail(en ? 'Error: --every needs --config' : '错误: --every 要和 --config 一起用');
  let library;
  try {
    library = await load({ source: options.library });
  } catch (e) {
    return fail(en ? e.message.split(' / ').at(-1) : e.message.split(' / ')[0]);
  }

  if (options.list) {
    if (options.json) console.log(JSON.stringify({ built_at: library.built_at, models: library.models }, null, 2));
    else {
      const by = new Map();
      for (const m of library.models) by.set(m.family_name, [...(by.get(m.family_name) || []), m.name]);
      console.log([`${en ? 'Library' : '参考库'}: ${library.models.length} ${en ? 'models' : '个模型'}, ${library.built_at.slice(0, 10)}`, ...[...by].sort((a, b) => a[0].localeCompare(b[0])).map(([f, list]) => `- ${f}: ${list.sort().join(', ')}`)].join('\n'));
    }
    return library.models;
  }
  if (ready.report) {
    if (ready.report.kind !== 'identify') return fail(en ? 'Error: this is not a report of ccfp identify.' : '错误: 这不是 ccfp identify 的报告。');
    return finish(rescore({ ...ready.report, ...(options.lang ? { lang } : {}) }, library), options, options.lang || ready.report.lang);
  }
  if (ready.samples) return finish(gradeReplies(ready.samples, { model: options.expect || options.model, library, lang }), options, lang);

  if (ready.raw) {
    const words = options.lang || ready.raw.lang || 'zh';
    const times = options.times ? Math.max(1, parseInt(options.times, 10) || 1) : every ? Infinity : 1;
    let last;
    for (let n = 1; n <= times; n++) {
      if (every) console.error(`\n[${new Date().toISOString()}] ${words === 'en' ? 'round' : '第'} ${n}${words === 'en' ? '' : ' 轮'}`);
      if (n > 1) library = await load({ source: options.library }).catch(() => library);
      last = await identifyAll(ready.raw, { configDir: options.config ? path.dirname(path.resolve(options.config)) : '.', env, library, fetchImpl, origin: every ? 'patrol' : 'cli', overrides: { outDir: options.outDir && path.resolve(options.outDir), lang: options.lang, rounds: options.rounds, stream: options.stream, anyway: options.anyway }, log: (m) => console.error(m) });
      if (last.error) return fail(last.error);
      if (options.json) console.log(JSON.stringify({ tool: 'ccfingerprint', kind: 'identify', at: last.at, out_dir: last.outDir, endpoints: last.results.map((x) => (x.record ? x.record : { name: x.name, error: x.error })) }, null, 2));
      else console.log(`\n${renderAll(last, words)}`);
      const sinks = last.settings.notify;
      const undelivered = options.notify !== false && sinks.length ? (await notifyRound(last, sinks, { env, fetchImpl, lang: words, log: (m) => console.error(m), about: IDENTIFY_MESSAGES })).failed : 0;
      process.exitCode = last.errors || undelivered ? 1 : options.failOnMismatch && last.results.some((x) => x.result?.verdict === 'mismatch') ? 2 : 0;
      if (n < times) await new Promise((r) => setTimeout(r, every));
    }
    const show = `ccfp ui${options.config ? ` --config ${options.config}` : ''}`;
    console.error(words === 'en' ? `Details and history are in ${last.outDir}; "${show}" shows them.` : `详情和历史在 ${last.outDir}，用 “${show}” 查看。`);
    return last;
  }

  const result = await runIdentify(ready.params, { library, fetchImpl, onProgress: progressLine(en) });
  if (process.stderr.isTTY) process.stderr.write('\n');
  const file = options.report || 'ccfp-identify.json';
  fs.writeFileSync(file, JSON.stringify(result, null, 2), 'utf-8');
  console.error(en ? `Saved raw report to ${file}` : `已保存原始报告: ${file}`);
  return finish(result, options, lang);
}
