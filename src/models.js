import { loadDataset } from './init.js';
import { findIdentity, knowledgeHorizon, monthLabel, monthValue, expectedIdFormat } from './verify.js';
import { modelClass } from './iq.js';
import { PROTOCOLS } from './probe.js';

// `ccfp models`: the identity table that verify / probe / iq use, or how one model id resolves.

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

export function resolveModel(id, dataset = loadDataset()) {
  const identity = findIdentity(id, dataset);
  const cls = modelClass(id);
  if (!identity) return { id, known: false, class: cls };
  const horizon = knowledgeHorizon(identity);
  const shouldKnow = (dataset.knowledge || []).filter((k) => monthValue(k.date) <= horizon).map((k) => k.id);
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
    response_ids: ids
  };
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
    for (const [p, d] of Object.entries(r.response_ids)) L.push(`| ${en ? 'Response id' : '响应 id'} (${p}) | ${d} |`);
  }
  L.push(`| ${en ? 'Frontier class (iq)' : '前沿级别（iq）'} | ${yn(r.class.frontier)} |`);
  L.push(`| ${en ? 'Reasoning model (iq)' : '推理模型（iq）'} | ${yn(r.class.reasoning)} |`);
  if (!r.known) L.splice(2, 0, '', `| ${en ? 'Field' : '项目'} | ${en ? 'Value' : '值'} |`, '|---|---|');
  return L.join('\n');
}

export function models(id, options = {}) {
  const lang = options.lang || 'zh';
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
