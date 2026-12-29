import fs from 'fs';
import path from 'path';
import { SURE, MAX_ROUNDS, numbersOf } from './identify.js';

// Words, files and history of `ccfp identify`; shared by the command line, the group messages and the web page.

export const VERDICTS = {
  zh: {
    match: '一致', near: '版本分不清', mismatch: '疑似换了模型', unclear: '认不出', unsupported: '测不了', named: '最像', failed: '检测失败', cancelled: '已取消'
  },
  en: {
    match: 'Match', near: 'Version unclear', mismatch: 'Probably another model', unclear: 'Not recognised', unsupported: 'Cannot check', named: 'Closest', failed: 'Failed', cancelled: 'Cancelled'
  }
};

export const percent = (p) => (p == null ? '-' : p > 0.99 ? '>99%' : p < 0.01 ? '<1%' : `${Math.round(p * 100)}%`);
const day = (iso) => String(iso || '').slice(0, 10);

// { head, lines }: the conclusion and what it means, in one language.
export function describe(r, lang = r.lang) {
  const en = lang === 'en';
  const t = (zh, e) => (en ? e : zh);
  const lines = [];
  const say = (zh, e) => lines.push(t(zh, e));
  const ordered = r.claim?.id;
  const top = r.ranking?.[0];
  const mine = (r.ranking || []).filter((x) => r.claim?.entries?.includes(x.model)).reduce((s, x) => s + (x.p || 0), 0);
  const v = r.votes || {};
  const suspect = r.suspect?.name;
  let head = VERDICTS[en ? 'en' : 'zh'][r.verdict];
  if (r.verdict === 'match') {
    say(`数字习惯和 ${r.claim.name} 对得上，把握 ${percent(mine)}。`, `The number habits fit ${r.claim.name}, confidence ${percent(mine)}.`);
    if (r.claim.routed && top?.model === r.claim.routed.id) say(`${ordered} 从 ${r.claim.routed.date} 起由厂商官方换成了 ${r.claim.routed.id}，不算替换。`, `The vendor itself has served ${r.claim.routed.id} under ${ordered} since ${r.claim.routed.date}; that is not a swap.`);
    if (v.other) say(`${v.rounds} 轮里有 1 轮更像 ${suspect}。偶尔一次是正常误差；经常这样，就可能有部分请求换了模型。`, `One of ${v.rounds} rounds looked more like ${suspect}. Once is a normal error; if it keeps happening, some requests may go to another model.`);
  } else if (r.verdict === 'near') {
    const names = [...new Set([...(r.claim.entries || []), ...(r.claim.near || [])])];
    say(`${names.join(' 和 ')} 的数字习惯太接近，分不出是哪一个。没有换成别家模型的迹象。`, `${names.join(' and ')} have nearly the same number habits and cannot be told apart. There is no sign of another vendor's model.`);
  } else if (r.verdict === 'mismatch') {
    head = t(`疑似换了模型：更像 ${suspect}`, `Probably another model: looks like ${suspect}`);
    if (v.rounds === 1) say(`数字习惯更像 ${suspect}，不像 ${r.claim.name}，把握 ${percent(top?.p)}。`, `The number habits fit ${suspect}, not ${r.claim.name}, confidence ${percent(top?.p)}.`);
    else say(`${v.rounds} 轮里有 ${r.suspect.rounds} 轮更像 ${suspect}，不像 ${r.claim.name}。`, `${r.suspect.rounds} of ${v.rounds} rounds look like ${suspect}, not ${r.claim.name}.`);
    if (r.evidence === 'both') say(`接口自己返回的模型名也不对：${r.returned_models.join('、')}。`, `The endpoint's own model name does not match either: ${r.returned_models.join(', ')}.`);
    say('指纹只说明“像谁”，不能单独当证据。用同样的设置测一次官方接口：官方也测成这样，是参考库认错了；官方正常、这里不正常，换模型的可能就很大。', 'A fingerprint only shows what it resembles and is no proof on its own. Run the same check on the official API: if that gives the same name, the library is wrong; if the official API is fine and this line is not, a swap is very likely.');
  } else if (r.verdict === 'named') {
    head = t(`最像 ${suspect}`, `Closest: ${suspect}`);
    say(`在参考库的 ${r.library.models} 个模型里最像 ${suspect}，把握 ${percent(top?.p)}。真正的模型如果不在库里，也会硬套到某个名字上。`, `Of the ${r.library.models} models in the library it is closest to ${suspect}, confidence ${percent(top?.p)}. A model that is not in the library still gets some name.`);
  } else if (r.verdict === 'unclear') {
    if (r.reason === 'split') say(`几轮结果对不上：${roundNames(r, lang)}。可能是误差，也可能是后台在轮换模型，隔几小时再测。`, `The rounds disagree: ${roundNames(r, lang)}. This can be chance or a pool that rotates models; check again in a few hours.`);
    else if (r.reason === 'single') say(`这一轮更像 ${suspect}，但只测了一轮，不下结论。用默认的 ${MAX_ROUNDS} 轮再测。`, `This round looks like ${suspect}, but one round is not enough for a conclusion. Run the default ${MAX_ROUNDS} rounds.`);
    else if (r.reason === 'program') say('数字像是程序生成的，不像模型自己写的。通常是模型调用了代码工具，关掉工具再测。', 'The numbers look computed, not written by a model. Usually the model used a code tool: switch tools off and check again.');
    else if (r.reason === 'incomplete') say('有效回复不够 3 段，算不出把握。', 'Fewer than three usable replies, so there is no confidence value.');
    else if (top) say(`没有哪个模型的把握到 ${SURE * 100}%，最像的是 ${top.name}（${percent(top.p)}）。过一会儿再测一次。`, `No model reaches ${SURE * 100}% confidence; the closest is ${top.name} (${percent(top.p)}). Check again later.`);
  } else if (r.verdict === 'unsupported') {
    say(`参考库（${r.library.models} 个模型，${day(r.library.built_at)} 更新）里没有 ${ordered}，测了只会硬套到别的型号上，所以没有发请求。`, `The library (${r.library.models} models, updated ${day(r.library.built_at)}) does not contain ${ordered}. A check would only give it another model's name, so no request was sent.`);
  } else if (r.verdict === 'failed') {
    say(`请求没有成功：${r.error}`, `No request succeeded: ${r.error}`);
  }
  if (r.evidence === 'conflict') say(`但接口信号有矛盾：${r.signals.filter((s) => s.status === 'bad').map((s) => s.zh).join('；')}。`, `But the interface contradicts this: ${r.signals.filter((s) => s.status === 'bad').map((s) => s.en).join('; ')}.`);
  if (r.evidence === 'interface') say(`接口信号有问题：${r.signals.filter((s) => s.status === 'bad').map((s) => s.zh).join('；')}。`, `The interface shows a problem: ${r.signals.filter((s) => s.status === 'bad').map((s) => s.en).join('; ')}.`);
  return { head, lines };
}

const roundNames = (r, lang) => r.rounds.map((x) => (x.top ? `${x.top.name} ${percent(x.top.p)}` : VERDICTS[lang === 'en' ? 'en' : 'zh'].unclear)).join(lang === 'en' ? ', ' : '、');

// ---------- Markdown ----------

const cell = (s) => String(s ?? '-').replace(/\|/g, '/').replace(/\s+/g, ' ').trim();
const MARK = { ok: '✓', bad: '✗', note: '·', none: '·' };

export function renderIdentify(r, { lang = r.lang, name } = {}) {
  const en = lang === 'en';
  const { head, lines } = describe(r, lang);
  const L = [`# ${en ? 'Model fingerprint' : '模型指纹'}${name ? ` · ${cell(name)}` : ''}`, '', `**${cell(head)}**`, ''];
  for (const l of lines) L.push(l, '');
  const facts = [];
  if (r.claim) facts.push([en ? 'Ordered' : '购买的型号', r.claim.id]);
  if (r.api) facts.push([en ? 'Endpoint' : '接口', `${r.api.endpoint} (${r.api.protocol})`]);
  if (r.usage.requests) facts.push([en ? 'Requests' : '请求', `${r.usage.requests}${en ? ` in ${r.rounds.length} round(s)` : ` 次，${r.rounds.length} 轮`}`]);
  if (r.usage.output != null) facts.push(['Token', en ? `${r.usage.input ?? '-'} in, ${r.usage.output} out${r.usage.reasoning ? ` (${r.usage.reasoning} reasoning)` : ''}` : `输入 ${r.usage.input ?? '-'}，输出 ${r.usage.output}${r.usage.reasoning ? `（其中推理 ${r.usage.reasoning}）` : ''}`]);
  if (r.usage.first_byte_ms != null) facts.push([en ? 'First byte' : '首字节', `${r.usage.first_byte_ms} ms`]);
  facts.push([en ? 'Library' : '参考库', `${r.library.models} ${en ? 'models' : '个模型'}, ${day(r.library.built_at)}`]);
  L.push(`| ${en ? 'Item' : '项目'} | ${en ? 'Value' : '值'} |`, '|---|---|', ...facts.map(([k, v]) => `| ${k} | ${cell(v)} |`), '');
  if (r.ranking.length) {
    const scored = r.rounds.filter((x) => x.top).length;
    L.push(`## ${en ? 'Candidates' : '候选排名'}${scored > 1 ? (en ? ` (mean of ${scored} rounds)` : `（${scored} 轮平均）`) : ''}`, '');
    L.push(`| # | ${en ? 'Model' : '模型'} | ${en ? 'Family' : '系列'} | ${en ? 'Confidence' : '把握'} |`, '|---|---|---|---|');
    r.ranking.forEach((x, i) => L.push(`| ${i + 1} | ${cell(x.name)}${r.claim?.entries.includes(x.model) ? (en ? ' (ordered)' : '（购买的）') : ''} | ${cell(x.family)} | ${percent(x.p)} |`));
    L.push('');
  }
  if (r.signals.length) {
    L.push(`## ${en ? 'Interface signals' : '接口信号'}`, '', ...r.signals.map((s) => `- ${MARK[s.status]} ${cell(en ? s.en : s.zh)}`), '');
  }
  if (r.rounds.length) {
    L.push(`## ${en ? 'Rounds' : '每一轮'}`, '', `| # | ${en ? 'Closest' : '最像'} | ${en ? 'Confidence' : '把握'} | ${en ? 'Numbers received' : '收到的数字'} |`, '|---|---|---|---|');
    r.rounds.forEach((x, i) => L.push(`| ${i + 1} | ${cell(x.top?.name)} | ${percent(x.top?.p)} | ${x.samples.map((s) => (s.meta?.error ? `✗ ${cell(s.meta.error).slice(0, 80)}` : `${numbersOf(s).length}/${s.expected_count}`)).join(' · ')} |`));
    L.push('');
  }
  L.push(en
    ? `> Closed-set comparison: the confidence only holds if the real model is one of the ${r.library.models} in the library. Library and scoring: ${r.library.source}.`
    : `> 只在参考库的 ${r.library.models} 个模型里比较：真正的模型不在库里时，“把握”不成立。参考库和打分方法来自 ${r.library.source}。`);
  return L.join('\n');
}

export const badgeFor = (r, lang = r.lang) => ({
  level: { match: 'trustworthy', near: 'questionable', named: 'questionable', unclear: 'questionable', mismatch: 'untrustworthy' }[r.verdict] || 'questionable',
  text: describe(r, lang).head
});

// ---------- history ----------

export const HISTORY_FILE = 'identify-history.jsonl';
export const DETAIL_DIR = 'identify';
const KEEP_DETAILS = 500;
const DETAIL_NAME = /^\d{8}-\d{6}-[0-9a-f]{6}\.json$/;

export function checkRecord(r, { name = null, origin = 'cli', id = null } = {}) {
  return {
    kind: 'identify',
    id,
    at: r.generated_at,
    name,
    origin,
    endpoint: r.api?.endpoint || null,
    protocol: r.api?.protocol || null,
    model: r.api?.model || r.claim?.id || null,
    expect: r.claim?.id || null,
    verdict: r.verdict,
    ...(r.reason ? { reason: r.reason } : {}),
    top: r.ranking[0] ? { model: r.ranking[0].model, name: r.ranking[0].name, p: r.ranking[0].p } : null,
    suspect: r.suspect ? { model: r.suspect.model, name: r.suspect.name } : null,
    evidence: r.evidence,
    rounds: r.rounds.length,
    usage: r.usage,
    library: r.library.built_at,
    ...(r.error ? { error: r.error } : {})
  };
}

const two = (n) => String(n).padStart(2, '0');
function newId(at) {
  const d = new Date(at);
  const stamp = `${d.getFullYear()}${two(d.getMonth() + 1)}${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}${two(d.getSeconds())}`;
  return `${stamp}-${Math.floor(Math.random() * 0x1000000).toString(16).padStart(6, '0')}`;
}

// One line in <out>/identify-history.jsonl, and the full report with every reply in <out>/identify/<id>.json. The
// lines stay; of the full reports the newest 500 are kept.
export function saveCheck(r, { outDir, name, origin }) {
  const dir = path.join(outDir, DETAIL_DIR);
  fs.mkdirSync(dir, { recursive: true });
  const id = newId(r.generated_at);
  fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify(r), 'utf-8');
  const record = checkRecord(r, { name, origin, id });
  fs.appendFileSync(path.join(outDir, HISTORY_FILE), JSON.stringify(record) + '\n', 'utf-8');
  const old = fs.readdirSync(dir).filter((f) => DETAIL_NAME.test(f)).sort().slice(0, -KEEP_DETAILS);
  for (const f of old) fs.rmSync(path.join(dir, f), { force: true });
  return record;
}

export function readCheck(outDir, id) {
  if (!DETAIL_NAME.test(`${id}.json`)) return null;
  try {
    return JSON.parse(fs.readFileSync(path.join(outDir, DETAIL_DIR, `${id}.json`), 'utf-8'));
  } catch {
    return null;
  }
}

// ---------- group messages ----------

const line = (s, max = 300) => {
  const one = String(s ?? '').replace(/\s+/g, ' ').trim();
  return one.length > max ? `${one.slice(0, max - 1)}…` : one;
};

// What is worth a message: a swap that starts, points to another model, or ends; an endpoint that starts or stops
// failing. "Not recognised" says nothing either way, so it neither starts nor ends anything.
export function identifyEvents(results, known = {}, { lang = 'zh' } = {}) {
  const en = lang === 'en';
  const events = [];
  const next = {};
  for (const x of results) {
    const was = known[x.name] || {};
    const now = { ...was };
    const lines = [];
    let kind = 'recovered';
    const failed = x.error || (x.result.verdict === 'failed' ? x.result.error : null);
    if (failed) {
      if (!was.error) lines.push(en ? `could not be checked: ${failed}` : `检测失败：${failed}`);
      now.error = true;
      kind = 'failed';
    } else {
      const { verdict, suspect } = x.result;
      if (was.error) lines.push(en ? 'can be checked again' : '恢复，能正常检测了');
      now.error = false;
      if (verdict === 'mismatch') {
        kind = 'changed';
        if (was.suspect !== suspect.model) lines.push(...describe(x.result, lang).lines.slice(0, 2));
        now.suspect = suspect.model;
      } else if (verdict === 'match' || verdict === 'near') {
        if (was.suspect) lines.push(en ? `fits ${x.result.claim.name} again` : `又和 ${x.result.claim.name} 对得上了`);
        now.suspect = null;
      }
    }
    next[x.name] = now;
    if (lines.length) events.push({ name: x.name, kind, head: failed ? VERDICTS[en ? 'en' : 'zh'].failed : describe(x.result, lang).head, lines: lines.map((l) => line(l)) });
  }
  return { events, next };
}

export function identifyLine(x, lang = 'zh') {
  if (x.error) return `${VERDICTS[lang === 'en' ? 'en' : 'zh'].failed}: ${line(x.error, 160)}`;
  const r = x.result;
  const p = r.ranking?.[0]?.p;
  return `${describe(r, lang).head}${['match', 'near'].includes(r.verdict) && p != null ? ` ${percent(p)}` : ''}`;
}
