import { loadDataset } from './init.js';
import { findIdentity, knowledgeHorizon, monthLabel, monthValue, expectedIdFormat, previousVersion, separatingEvents } from './verify.js';
import { modelClass } from './iq.js';
import { PROTOCOLS } from './probe.js';
import { changesFor, loadVendorChanges } from './vendor-changes.js';

// `ccfp models`: the identity table that verify / probe / iq use, or how one model id resolves.
// `ccfp models --changes`: the official version-change log (src/vendor-changes.json).

// optional published limits: context window, output limit, input types, reasoning-effort values
function specs(it) {
  const out = {};
  for (const k of ['context', 'max_output', 'input', 'efforts']) if (it[k] != null) out[k] = it[k];
  return out;
}

export function listModels(dataset = loadDataset()) {
  const seen = new Set();
  const rows = [];
  for (const it of dataset.identities || []) {
    if (seen.has(it.label)) continue; // several patterns may name one model (aliases)
    seen.add(it.label);
    rows.push({ label: it.label, released: it.released || null, cutoff: it.cutoff || null, routes_to: it.routes_to || [], ...specs(it) });
  }
  return rows;
}

export function resolveModel(id, dataset = loadDataset(), changes = loadVendorChanges()) {
  const identity = findIdentity(id, dataset);
  const cls = modelClass(id);
  const versionChanges = changesFor([id], changes);
  if (!identity) return { id, known: false, class: cls, version_changes: versionChanges };
  const horizon = knowledgeHorizon(identity);
  const shouldKnow = (dataset.knowledge || []).filter((k) => monthValue(k.date) <= horizon).map((k) => k.id);
  const previous = previousVersion(identity, dataset);
  const ids = {};
  for (const protocol of PROTOCOLS) {
    const f = expectedIdFormat(protocol, identity);
    if (f) ids[protocol] = f.desc;
  }
  return {
    id,
    known: true,
    label: identity.label,
    released: identity.released || null,
    cutoff: identity.cutoff || null,
    routes_to: identity.routes_to || [],
    ...specs(identity),
    class: cls,
    knowledge_horizon: monthLabel(horizon),
    should_know: shouldKnow,
    told_apart_from: previous ? { label: previous.label, probes: separatingEvents(identity, previous, dataset.knowledge || []).map((k) => k.id) } : null,
    response_ids: ids,
    version_changes: versionChanges
  };
}

const changeNote = (e, en) => (en ? e.note : e.note_zh || e.note) || `${e.from} → ${e.to}`;

export function renderChanges(table, lang = 'zh', id = null) {
  const en = lang === 'en';
  const rows = id ? changesFor([id], table) : table.changes;
  const L = [];
  L.push(en ? `# Official version changes (records up to ${table.records_up_to})` : `# 官方版本变更记录（记录截至 ${table.records_up_to}）`);
  L.push('');
  if (rows.length) {
    L.push(en ? '| Date | Vendor | Model id | Change | From → to | Source |' : '| 日期 | 厂商 | 模型 ID | 变更 | 原 → 新 | 来源 |');
    L.push('|---|---|---|---|---|---|');
    for (const e of rows) L.push(`| ${e.date} | ${e.vendor} | ${e.models.join(', ')} | ${changeNote(e, en)} | ${e.from} → ${e.to} | ${e.source} |`);
  } else {
    L.push(en ? `No change of "${id}" on record.` : `没有 "${id}" 的变更记录。`);
  }
  L.push('');
  L.push(en
    ? 'Only changes a vendor states in its own changelog, with the link. The table ships with ccfp releases and always lags behind: no entry does not mean the vendor changed nothing. The table lives in src/vendor-changes.json; corrections welcome as issues or pull requests.'
    : '只收录厂商在自己的更新日志里写明的变更，每条附来源链接。这张表随 ccfp 版本发布，总会滞后：表里没有记录，不代表厂商没有换版本。表在 src/vendor-changes.json，有遗漏或错误欢迎提 issue 或 PR。');
  return L.join('\n');
}

export function renderModels(rows, dataset, lang = 'zh') {
  const en = lang === 'en';
  const L = [];
  L.push(en ? `# Model identity table (dataset ${dataset.version}, ${dataset.updated})` : `# 模型身份表（dataset ${dataset.version}，${dataset.updated}）`);
  L.push('');
  L.push(en ? '| Model | Released | Knowledge cutoff | Officially routed to |' : '| 模型 | 发布 | 知识截止 | 官方路由到 |');
  L.push('|---|---|---|---|');
  for (const r of rows) L.push(`| ${r.label} | ${r.released || '-'} | ${r.cutoff || '-'} | ${r.routes_to.join(', ') || '-'} |`);
  L.push('');
  L.push(en
    ? 'Missing a model? The table lives in src/dataset.json; open an issue or a pull request.'
    : '缺了某个模型？身份表在 src/dataset.json，欢迎提 issue 或 PR。');
  return L.join('\n');
}

export function renderResolved(r, lang = 'zh') {
  const en = lang === 'en';
  const yn = (b) => (b ? (en ? 'yes' : '是') : (en ? 'no' : '否'));
  const L = [];
  if (!r.known) {
    L.push(en ? `"${r.id}" is not in the identity table.` : `身份表里没有 "${r.id}"。`);
    L.push(en
      ? 'verify still scores it, but without the identity self-check (what this model must know).'
      : 'verify 仍会评分，只是少了身份自检（该模型应当知道哪些事件）。');
  } else {
    L.push(`${r.id} → **${r.label}**`);
    L.push('');
    L.push(`| ${en ? 'Field' : '项目'} | ${en ? 'Value' : '值'} |`);
    L.push('|---|---|');
    L.push(`| ${en ? 'Released' : '发布'} | ${r.released || '-'} |`);
    L.push(`| ${en ? 'Knowledge cutoff' : '知识截止'} | ${r.cutoff || (en ? 'not published' : '未公布')} |`);
    if (r.routes_to.length) L.push(`| ${en ? 'Officially routed to' : '官方路由到'} | ${r.routes_to.join(', ')} |`);
    if (r.context) L.push(`| ${en ? 'Context window' : '上下文窗口'} | ${r.context.toLocaleString('en-US')} |`);
    if (r.max_output) L.push(`| ${en ? 'Max output' : '最大输出'} | ${r.max_output.toLocaleString('en-US')} |`);
    if (r.input) L.push(`| ${en ? 'Input' : '输入'} | ${r.input.join(', ')} |`);
    if (r.efforts) L.push(`| ${en ? 'Reasoning effort' : '推理强度'} | ${r.efforts.join(', ')} |`);
    L.push(`| ${en ? 'Must know events up to' : '应知道的事件截至'} | ${r.knowledge_horizon} (${r.should_know.length}) |`);
    if (r.told_apart_from) L.push(`| ${en ? 'Told apart from' : '可与上一代区分'} | ${r.told_apart_from.label} (${r.told_apart_from.probes.length} ${en ? 'probes' : '题'}) |`);
    for (const [p, d] of Object.entries(r.response_ids)) L.push(`| ${en ? 'Response id' : '响应 id'} (${p}) | ${d} |`);
  }
  for (const e of r.version_changes || []) L.push(`| ${en ? 'Official version change' : '官方版本变更'} | ${e.date}: ${changeNote(e, en)} (${e.source}) |`);
  L.push(`| ${en ? 'Frontier class (iq)' : '前沿级别（iq）'} | ${yn(r.class.frontier)} |`);
  L.push(`| ${en ? 'Reasoning model (iq)' : '推理模型（iq）'} | ${yn(r.class.reasoning)} |`);
  if (!r.known) L.splice(2, 0, '', `| ${en ? 'Field' : '项目'} | ${en ? 'Value' : '值'} |`, '|---|---|');
  return L.join('\n');
}

export function models(id, options = {}) {
  const lang = options.lang || 'zh';
  if (options.changes) {
    const table = loadVendorChanges();
    const rows = id ? changesFor([id], table) : table.changes;
    console.log(options.json ? JSON.stringify({ records_up_to: table.records_up_to, ...(id ? { id } : {}), changes: rows }, null, 2) : renderChanges(table, lang, id));
    return rows;
  }
  const dataset = loadDataset();
  if (id) {
    const r = resolveModel(id, dataset);
    console.log(options.json ? JSON.stringify(r, null, 2) : renderResolved(r, lang));
    return r;
  }
  const rows = listModels(dataset);
  console.log(options.json ? JSON.stringify({ dataset: dataset.version, updated: dataset.updated, models: rows }, null, 2) : renderModels(rows, dataset, lang));
  return rows;
}
