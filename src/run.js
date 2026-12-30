import fs from 'fs';
import path from 'path';
import { loadDataset } from './init.js';
import { runProbe, probeParams, printDrift, failedProbe, failedProbeMessage } from './probe.js';
import { verifyReport, verdictJson, renderVerdict } from './verify.js';
import { compareReports, renderCompare } from './compare.js';
import { appendHistory, historyRecord, vendorChangeLines } from './history.js';
import { historyChangeHint } from './vendor-changes.js';
import { renderHtml } from './html.js';
import { runIq, scoreIq, renderIq, iqJson, iqHistoryRecord, appendIqHistory, randomSeed, IQ_LEVELS, requestExtras } from './iq.js';
import { TOOLS } from './local.js';
import { parseNotify, notifyRound } from './notify.js';
import { BASELINE_DIR, badgeOf, LABEL as ANCHOR_LABEL, checkAndRecord, checkJson, currentAnchor, lineFile, loadLine, renderCheck, validName } from './baseline.js';

// `ccfp run --config ccfp.config.json`: probe several endpoints in one go (optionally against an
// official endpoint probed in the same run), write one report per endpoint plus a comparison,
// append to a history file and flag endpoints that changed since the previous run.
// `ccfp watch` is the same thing on a timer.

const SHARED = ['lang', 'quick', 'runs', 'canary', 'concurrency', 'timeout', 'maxTokens', 'temperature', 'api', 'apiKeyEnv', 'model', 'baseUrl', 'baseline', 'iq', 'audio', 'anchor', 'identify', 'expect', 'reasoningEffort'];
const SECRET_KEYS = /^(api[-_]?key|key|token|authorization|secret)$/i;

const camel = (k) => k.replace(/[-_]([a-z])/g, (_, c) => c.toUpperCase());
export function normalizeKeys(obj) {
  const out = {};
  for (const [k, v] of Object.entries(obj || {})) out[camel(k)] = v;
  return out;
}

export function slug(s) {
  return String(s || 'endpoint').toLowerCase().replace(/[^a-z0-9._-]+/g, '-').replace(/^-+|-+$/g, '') || 'endpoint';
}

export function endpointName(ep, i) {
  if (ep.name) return ep.name;
  try {
    return `${new URL(ep.baseUrl).host}-${ep.model}`;
  } catch {
    return `endpoint-${i + 1}`;
  }
}

// Returns { error } or { settings, endpoints } with every endpoint fully resolved.
export function loadConfig(raw) {
  const cfg = normalizeKeys(raw);
  const list = Array.isArray(cfg.endpoints) ? cfg.endpoints : null;
  if (!list || !list.length) return { error: 'config: "endpoints" must be a non-empty array' };
  for (const [where, obj] of [['top level', raw], ...list.map((e, i) => [`endpoints[${i}]`, e])]) {
    const bad = Object.keys(obj || {}).find((k) => SECRET_KEYS.test(k));
    if (bad) return { error: `config ${where}: "${bad}" — never put API keys in the config file; name the environment variable with "apiKeyEnv" instead` };
  }
  const notify = parseNotify(cfg.notify);
  if (notify.error) return { error: notify.error };
  const shared = Object.fromEntries(SHARED.filter((k) => cfg[k] !== undefined).map((k) => [k, cfg[k]]));
  const names = new Set();
  const endpoints = [];
  for (const [i, e] of list.entries()) {
    const ep = { ...shared, ...normalizeKeys(e) };
    ep.name = endpointName(ep, i);
    if (names.has(ep.name)) return { error: `config: duplicate endpoint name "${ep.name}"` };
    names.add(ep.name);
    if (!ep.baseUrl || !ep.model) return { error: `config endpoints[${i}] (${ep.name}): "baseUrl" and "model" are required` };
    if (ep.keyFrom != null && !Object.hasOwn(TOOLS, String(ep.keyFrom))) return { error: `config endpoints[${i}] (${ep.name}): "key_from" must be one of ${Object.keys(TOOLS).join(', ')}` };
    if (ep.iq && typeof ep.iq === 'object' && ep.iq.level && !IQ_LEVELS.includes(ep.iq.level)) return { error: `config endpoints[${i}] (${ep.name}): iq.level must be one of ${IQ_LEVELS.join(', ')}` };
    if (ep.anchor != null && !validName(ep.anchor)) return { error: `config endpoints[${i}] (${ep.name}): "anchor" must be the name of an anchor made with ccfp baseline pin` };
    endpoints.push(ep);
  }
  // an endpoint used as another one's baseline is probed first
  const isBaseline = (ep) => endpoints.some((o) => o.baseline === ep.name);
  for (const ep of endpoints) {
    if (ep.baseline === ep.name) delete ep.baseline; // a shared top-level baseline does not apply to itself
  }
  for (const ep of endpoints) {
    const ref = endpoints.find((o) => o.name === ep.baseline);
    if (ref && ref.baseline && names.has(ref.baseline)) return { error: `config: baseline "${ref.name}" must not itself use another endpoint as baseline` };
  }
  endpoints.sort((a, b) => Number(isBaseline(b)) - Number(isBaseline(a)));
  const settings = {
    lang: cfg.lang || 'zh',
    outDir: cfg.outDir || 'ccfp-runs',
    history: cfg.history === false ? null : cfg.history || null,
    baselineDir: cfg.baselineDir || BASELINE_DIR,
    html: cfg.html !== false,
    failUnder: cfg.failUnder,
    failOnDrift: !!cfg.failOnDrift,
    notify: notify.sinks
  };
  return { settings, endpoints, order: [...names] }; // order: as written in the file
}

export async function runOnce(raw, { configDir = '.', env = process.env, fetchImpl, log = () => {}, overrides = {}, changes } = {}) {
  const loaded = loadConfig(raw);
  if (loaded.error) return { error: loaded.error };
  const settings = { ...loaded.settings, ...Object.fromEntries(Object.entries(overrides).filter(([, v]) => v !== undefined)) };
  const at = (p) => (path.isAbsolute(p) ? p : path.join(configDir, p));
  const outDir = at(settings.outDir);
  fs.mkdirSync(outDir, { recursive: true });
  const historyFile = settings.history ? at(settings.history) : path.join(outDir, 'history.jsonl');
  const dataset = loadDataset();

  const results = [];
  const reports = new Map();
  const iqReports = new Map();
  // one task seed per run, shared by every endpoint, so an endpoint and its baseline answer the same tasks
  const iqSeed = Number.isFinite(Number(raw.iqSeed ?? raw.iq_seed)) ? Number(raw.iqSeed ?? raw.iq_seed) : randomSeed();
  const iqHistoryFile = path.join(path.dirname(historyFile), 'iq-history.jsonl');
  for (const ep of loaded.endpoints) {
    const { error, params } = probeParams({ ...ep, lang: overrides.lang || ep.lang || settings.lang }, env);
    if (error) {
      results.push({ name: ep.name, error });
      log(`✗ ${ep.name}: ${error}`);
      continue;
    }
    log(`→ ${ep.name} (${params.protocol} ${params.model})`);
    const report = await runProbe({ ...params, fetchImpl, retries: ep.retries });
    const failed = failedProbe(report);
    if (failed) {
      const error = failedProbeMessage(failed, params.protocol, params.lang).replace(/\n/g, ' ');
      results.push({ name: ep.name, error });
      log(`✗ ${ep.name}: ${error}`);
      continue;
    }
    reports.set(ep.name, report);
    let baseline = null;
    if (ep.baseline) {
      if (reports.has(ep.baseline)) baseline = reports.get(ep.baseline);
      else if (loaded.endpoints.some((o) => o.name === ep.baseline)) log(`  baseline "${ep.baseline}" failed, comparing without it`);
      else if (fs.existsSync(at(ep.baseline))) baseline = JSON.parse(fs.readFileSync(at(ep.baseline), 'utf-8'));
      else log(`  baseline file not found: ${ep.baseline}`);
    }
    const v = verifyReport(report, dataset, { baseline });
    const base = path.join(outDir, slug(ep.name));
    fs.writeFileSync(`${base}.json`, JSON.stringify(report, null, 2), 'utf-8');
    const record = historyRecord(report, v, { name: ep.name, reportPath: `${base}.json` });
    const { drift, previous } = appendHistory(historyFile, record);
    v.drift = drift;
    const md = renderVerdict(v, dataset);
    fs.writeFileSync(`${base}.md`, md, 'utf-8');
    if (settings.html) {
      fs.writeFileSync(`${base}.html`, renderHtml(md, { title: `ccfp · ${ep.name} · ${v.confidence}/100`, badge: { level: v.level, confidence: v.confidence } }), 'utf-8');
    }
    log(`  ${v.confidence}/100 ${v.level}${drift.length ? ` · ⚠ ${drift.map((d) => d.kind).join(', ')}` : ''}`);
    const entry = { name: ep.name, file: `${base}.json`, report, verdict: v, drift };
    const o = ep.iq && typeof ep.iq === 'object' ? normalizeKeys(ep.iq) : {};
    let iqError = null;
    if (ep.iq) {
      try {
        requestExtras(params.protocol, { reasoningEffort: o.reasoningEffort, thinkingBudget: o.thinkingBudget, model: params.model });
      } catch (e) {
        iqError = e.message;
        entry.iqError = iqError;
        log(`  iq skipped: ${iqError}`);
      }
    }
    if (ep.iq && !iqError) {
      const iqReport = await runIq({
        ...params,
        timeoutMs: (Number(o.timeout) || Math.max(300, params.timeoutMs / 1000)) * 1000,
        level: o.level || 'quick',
        seed: iqSeed,
        rounds: Math.max(1, Number(o.rounds) || 1),
        context: o.context == null ? undefined : Number(o.context),
        longOutput: !!o.longOutput,
        reasoningEffort: o.reasoningEffort,
        thinkingBudget: o.thinkingBudget,
        effortCheck: !!o.effortCheck && ['high', 'xhigh', 'max'].includes(o.reasoningEffort),
        maxTokens: o.maxTokens,
        fetchImpl,
        retries: ep.retries
      });
      iqReports.set(ep.name, iqReport);
      const iv = scoreIq(iqReport, { baseline: ep.baseline ? iqReports.get(ep.baseline) : null });
      fs.writeFileSync(`${base}.iq.json`, JSON.stringify(iqReport, null, 2), 'utf-8');
      const { drift: iqDrift } = appendIqHistory(iqHistoryFile, iqHistoryRecord(iqReport, iv, { name: ep.name, reportPath: `${base}.iq.json` }));
      iv.drift = iqDrift;
      const imd = renderIq(iv, iqReport);
      fs.writeFileSync(`${base}.iq.md`, imd, 'utf-8');
      if (settings.html) fs.writeFileSync(`${base}.iq.html`, renderHtml(imd, { title: `ccfp iq · ${ep.name} · ${iv.score ?? '-'}/100`, badge: { level: iv.level, confidence: iv.score ?? 0 } }), 'utf-8');
      log(`  iq ${iv.score ?? '-'}/100 ${iv.level}${iqDrift.length ? ` · ⚠ ${iqDrift.map((d) => d.kind).join(', ')}` : ''}`);
      entry.iq = iv;
      entry.drift = [...drift, ...iqDrift];
    }
    if (ep.anchor) {
      // the anchor decides protocol, level, effort …; a failed check must not lose the rest of the run
      try {
        const dir = at(settings.baselineDir);
        const line = loadLine(lineFile(dir, ep.anchor));
        if (!line) throw new Error(`no anchor "${ep.anchor}" in ${dir}`);
        const want = currentAnchor(line).params.protocol;
        if (want !== params.protocol) throw new Error(`the anchor uses --api ${want}, this endpoint ${params.protocol}`);
        const res = await checkAndRecord({ dir, name: ep.anchor, subject: { baseUrl: params.baseUrl, model: params.model, apiKey: params.apiKey, auth: params.auth, concurrency: params.concurrency, timeoutMs: Math.max(300000, params.timeoutMs), retries: ep.retries, fetchImpl } });
        const amd = renderCheck(res, { name: ep.anchor });
        fs.writeFileSync(`${base}.anchor.md`, amd, 'utf-8');
        if (settings.html) fs.writeFileSync(`${base}.anchor.html`, renderHtml(amd, { title: `ccfp baseline · ${ep.name}`, badge: badgeOf(res.verdict) }), 'utf-8');
        log(`  anchor ${ep.anchor}: ${res.verdict}`);
        entry.anchor = res;
        entry.anchorName = ep.anchor;
        if (res.level) entry.drift = [...entry.drift, { kind: 'anchor', strong: res.level === 2, message: `锚点对比 ${ep.anchor}：${ANCHOR_LABEL[res.verdict]}，详见 ${slug(ep.name)}.anchor.md / anchor check, see ${slug(ep.name)}.anchor.md` }];
      } catch (e) {
        entry.anchorError = e.message;
        log(`  anchor skipped: ${e.message}`);
      }
    }
    // the previous run plays the anchor; the anchor check above carries its own hint in <name>.anchor.md
    entry.vendorChange = historyChangeHint(previous, record, entry.drift, changes);
    results.push(entry);
  }

  const ok = results.filter((r) => r.verdict);
  let summary = '';
  if (ok.length) {
    const cmp = compareReports(ok.map((r) => ({ name: r.name, file: r.file, report: r.report })), dataset);
    // keep the per-endpoint verdicts (they include the baseline) instead of the baseline-free re-score
    cmp.rows.forEach((row, i) => { row.verdict = ok[i].verdict; });
    summary = renderCompare(cmp, dataset);
    const withIq = ok.filter((r) => r.iq);
    if (withIq.length) {
      const pctOf = (x) => (x == null ? '-' : `${Math.round(x * 100)}%`);
      summary += '\n## 降智检测 / Downgrade check\n';
      summary += '| 端点 / endpoint | 结论 / verdict | 得分 / score | 难题 / hard | 推理 token / reasoning | 长上下文 / context |\n|---|---|---|---|---|---|\n';
      for (const r of withIq) {
        const c = r.iq.context;
        summary += `| ${r.name} | ${r.iq.label} | ${r.iq.score ?? '-'} | ${pctOf(r.iq.l3)} | ${r.iq.reasoning.median ?? '-'} | ${c ? (c.error ? 'error' : `${Object.values(c.found).filter(Boolean).length}/3`) : '-'} |\n`;
      }
      for (const r of withIq) for (const f of r.iq.flags) summary += `- ${r.name}: ${f.strong ? '**[强 / strong]** ' : ''}${f.message}\n`;
    }
    const withAnchor = ok.filter((r) => r.anchor || r.anchorError);
    if (withAnchor.length) {
      summary += '\n## 锚点对比 / Anchor check\n';
      summary += '| 端点 / endpoint | 锚点 / anchor | 结论 / verdict | 难题 本次 / hard, this check | 难题 锚点 / hard, anchor | token 比 / ratio | 第几次 / check no. |\n|---|---|---|---|---|---|---|\n';
      for (const r of withAnchor) {
        if (r.anchorError) {
          summary += `| ${r.name} | - | 跳过 / skipped: ${r.anchorError.replace(/\|/g, '/').slice(0, 160)} | | | | |\n`;
          continue;
        }
        const { anchor: a, record: c } = r.anchor;
        summary += `| ${r.name} | ${a.id} | ${ANCHOR_LABEL[r.anchor.verdict]} | ${c.hard ? c.hard.join('/') : '-'} | ${a.summary.hard.join('/')} | ${c.ratio == null ? '-' : `${Math.round(c.ratio * 100)}%`} | ${r.anchor.checkNo} |\n`;
      }
    }
    const changed = ok.filter((r) => r.drift.length);
    if (changed.length) {
      summary += '\n## ⚠ 与上一次检测相比的变化 / Changed since the previous run\n';
      for (const r of changed) {
        for (const d of r.drift) summary += `- ${r.name}: ${d.strong ? '**[强 / strong]** ' : ''}${d.message}\n`;
        if (r.vendorChange) summary += vendorChangeLines(r.vendorChange, `${r.name}: `).map((l) => `${l}\n`).join('');
      }
    }
    const failed = results.filter((r) => r.error);
    if (failed.length) {
      summary += '\n## 未完成 / Not probed\n';
      for (const r of failed) summary += `- ${r.name}: ${r.error}\n`;
    }
    fs.writeFileSync(path.join(outDir, 'summary.md'), summary, 'utf-8');
    if (settings.html) fs.writeFileSync(path.join(outDir, 'summary.html'), renderHtml(summary, { title: 'ccfp · endpoints' }), 'utf-8');
  }

  const threshold = settings.failUnder == null ? NaN : Number(settings.failUnder);
  return {
    at: new Date().toISOString(),
    outDir,
    historyFile,
    results,
    summary,
    belowThreshold: Number.isFinite(threshold) && ok.some((r) => r.verdict.confidence < threshold),
    drifted: ok.some((r) => r.drift.length),
    errors: results.filter((r) => r.error).length,
    settings,
    dataset
  };
}

export function parseInterval(s) {
  const m = /^(\d+(?:\.\d+)?)\s*(s|m|h|d)?$/i.exec(String(s ?? '').trim());
  if (!m) return null;
  const unit = { s: 1, m: 60, h: 3600, d: 86400 }[(m[2] || 'm').toLowerCase()];
  const ms = Math.round(Number(m[1]) * unit * 1000);
  return ms > 0 ? ms : null;
}

function resultJson(r) {
  return {
    tool: 'ccfingerprint',
    at: r.at,
    out_dir: r.outDir,
    history: r.historyFile,
    endpoints: r.results.map((x) => (x.error ? { name: x.name, error: x.error } : { name: x.name, file: x.file, ...verdictJson(x.verdict, r.dataset), ...(x.iq ? { iq: iqJson(x.iq) } : {}), ...(x.anchor ? { anchor: checkJson(x.anchor, { name: x.anchorName }) } : {}), vendor_change: x.vendorChange || null }))
  };
}

// ---------- CLI ----------

export function readConfig(file, lang) {
  const en = lang === 'en';
  if (!file || !fs.existsSync(file)) {
    console.error(en ? `Error: config file not found "${file}". See "ccfp run --help" and the README for the format.` : `错误: 找不到配置文件 "${file}"，格式见 README。`);
    process.exit(1);
  }
  try {
    return JSON.parse(fs.readFileSync(file, 'utf-8'));
  } catch (e) {
    console.error(en ? `Error: "${file}" is not valid JSON. ${e.message}` : `错误: "${file}" 不是合法 JSON。${e.message}`);
    process.exit(1);
  }
}

export async function run(options, { watch = false } = {}) {
  const raw = readConfig(options.config, options.lang || 'zh');
  const lang = options.lang || raw.lang || 'zh';
  const en = lang === 'en';
  const configDir = path.dirname(path.resolve(options.config));
  const every = watch ? parseInterval(options.every) : null;
  if (watch && !every) {
    console.error(en ? `Error: --every needs an interval like 30m, 6h or 1d` : `错误: --every 需要时间间隔，例如 30m、6h、1d`);
    process.exit(1);
  }
  const times = options.times == null ? (watch ? Infinity : 1) : Math.max(1, parseInt(options.times, 10) || 1);
  const overrides = {
    outDir: options.outDir,
    history: options.history,
    failUnder: options.failUnder,
    failOnDrift: options.failOnDrift || undefined,
    lang: options.lang
  };

  let last = null;
  let undelivered = 0;
  for (let round = 1; round <= times; round++) {
    if (watch) console.error(`\n[${new Date().toISOString()}] ${en ? 'round' : '第'} ${round}${en ? '' : ' 轮'}`);
    const r = await runOnce(raw, { configDir, overrides, log: (m) => console.error(m) });
    if (r.error) {
      console.error(r.error);
      process.exit(1);
    }
    for (const x of r.results) {
      if (x.drift?.length) printDrift(x.drift, lang, `${x.name}: `);
      if (x.vendorChange) for (const l of x.vendorChange.message.split('\n')) console.error(`  ${en ? '[vendor version change]' : '[厂商换版本]'} ${l}`);
    }
    if (options.json) console.log(JSON.stringify(resultJson(r), null, 2));
    else if (r.summary) console.log('\n' + r.summary);
    if (options.notify !== false && r.settings.notify.length) {
      undelivered = (await notifyRound(r, r.settings.notify, { lang, log: (m) => console.error(m) })).failed;
    }
    console.error(en ? `Reports, summary and history are in ${r.outDir}` : `报告、汇总和历史记录在 ${r.outDir}`);
    last = r;
    if (round < times) await new Promise((res) => setTimeout(res, every));
  }
  if (last.errors || undelivered) process.exitCode = 1;
  if (last.belowThreshold || (last.settings.failOnDrift && last.drifted)) process.exitCode = 2;
  return last;
}
