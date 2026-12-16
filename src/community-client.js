import fs from 'fs';
import path from 'path';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';
import { loadDataset } from './init.js';
import { findIdentity } from './verify.js';
import { generatorId } from './iq.js';
import { readHistory } from './history.js';
import { LIMITS } from './stats.js';
import { RULES, buildSubmission, compareWithCommunity, groupKey, parseSubmission, validateCommunity } from './community.js';
import { BASELINE_DIR, checksFile, currentAnchor, lastFile, lineFile, loadLine, roundOf, seriesOf, validName } from './baseline.js';

// `ccfp community`: preview and post one round of statistics (opt-in), and compare with the published aggregate.

const DAY = 86400000;
const VERSION = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '../package.json'), 'utf-8')).version;

// Where submissions go when community.json cannot be fetched (the file itself names the current thread).
export const SUBMIT_FALLBACK = { number: 5, id: 'D_kwDORDv9YM4AsIwH', url: 'https://github.com/HoneyMeta/ccfingerprint/discussions/5' };

// ---------- a report -> a submission ----------

// Exact hosts of the vendors' own APIs. Everything else is "other": relays, and also Azure / Bedrock / Vertex,
// which serve the same weights on another stack. Only the one word leaves the machine, never the host.
const OFFICIAL_HOSTS = new Set([
  'api.openai.com', 'api.anthropic.com', 'generativelanguage.googleapis.com', 'api.deepseek.com', 'api.x.ai',
  'dashscope.aliyuncs.com', 'dashscope-intl.aliyuncs.com', 'api.moonshot.cn', 'api.moonshot.ai', 'open.bigmodel.cn',
  'api.z.ai', 'api.minimax.io', 'api.minimaxi.com', 'api.mistral.ai'
]);

export function routeOf(endpoint) {
  try {
    const u = new URL(endpoint);
    return u.protocol === 'https:' && !u.port && OFFICIAL_HOSTS.has(u.hostname) ? 'official' : 'other';
  } catch {
    return 'other';
  }
}

// One name per model whatever alias was requested: the identity-table label, lower-cased. A model the table does
// not know keeps its requested id on the official route only; a relay's own alias could identify the relay.
export function communityModel(requested, route, dataset = loadDataset()) {
  const label = findIdentity(requested, dataset)?.label;
  if (!label && route !== 'official') return null;
  const name = String(label || requested || '').toLowerCase().replace(/[^a-z0-9.]+/g, '-').replace(/^[-.]+/, '').slice(0, 48).replace(/[-.]+$/, '');
  return name.length >= 2 ? name : null;
}

const effortWord = ({ effort, budget }) => (budget ? `budget-${budget}` : effort || 'default');

// Returns { error } with the reason, or { payload, body }.
export function submissionFrom(report, { version = VERSION, now = Date.now(), dataset } = {}) {
  const no = (zh, en) => ({ error: `${zh} / ${en}` });
  if (report?.kind !== 'iq' || !report.rounds?.length) return no('不是 ccfp iq 报告', 'not a ccfp iq report');
  if (report.source === 'sheet') return no('网页版题单的结果不能提交（没有 token 数，也无法确认线路）', 'a pasted chat-app sheet cannot be submitted (no token counts, no endpoint)');
  if (!report.generator) return no('报告没有出题器编号（旧版 ccfp 生成），请重新检测', 'the report has no generator id (made by an older ccfp); run it again');
  if (report.generator !== generatorId(report.level)) return no('报告来自另一版出题器，请重新检测', 'the report was made with another task generator; run it again');
  if (report.api?.max_tokens) return no('设置过 --max-tokens 的结果不能提交（会压低成绩）', 'a run with --max-tokens cannot be submitted (the cap can lower the score)');
  const round = roundOf(report);
  const n = Object.keys(round.tasks).length;
  if (round.errors > Math.floor(n * 0.2)) return no(`出错请求太多（${round.errors}/${n}）`, `too many failed requests (${round.errors}/${n})`);
  const age = now - Date.parse(report.generated_at);
  if (!(age >= -600000 && age <= RULES.max_lag_hours * 3600000)) return no(`报告已超过 ${RULES.max_lag_hours} 小时，请重新检测`, `the report is older than ${RULES.max_lag_hours} hours; run it again`);
  const route = routeOf(report.api?.endpoint);
  const model = communityModel(report.api?.model, route, dataset);
  if (!model) return no('模型表里没有这个模型名；它可能是中转站自定义的别名，所以不提交', 'the identity table does not know this model id; it may be a relay\'s own alias, so it is not submitted');
  const made = buildSubmission({
    ccfp: version, gen: report.generator, at: new Date(report.generated_at).toISOString(), model, protocol: report.api.protocol,
    effort: effortWord({ effort: report.api.reasoning_effort, budget: report.api.thinking_budget }), level: report.level, lang: report.lang, route,
    returned: round.returned.length === 1 ? round.returned[0] : undefined, seed: report.seed, tasks: round.tasks
  });
  const parsed = parseSubmission(made.body); // never post what the workflow would reject
  return parsed.ok ? made : no(`内容不符合提交格式（${parsed.reason}）`, `the result does not fit the submission format (${parsed.reason})`);
}

// ---------- fetch and cache ----------

const SOURCES = [
  'https://raw.githubusercontent.com/HoneyMeta/ccfingerprint/community-data/community.json',
  'https://gitee.com/honeymeta/ccfingerprint/raw/community-data/community.json' // mirror, for networks that cannot reach GitHub
];
const MAX_CHARS = 2 * 1024 * 1024;
const FRESH_MS = 3 * 3600000;
const STALE_MS = 7 * DAY;

async function download(url, fetchImpl) {
  const res = await fetchImpl(url, { signal: AbortSignal.timeout(8000), headers: { 'user-agent': 'ccfp' } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const text = await res.text();
  if (text.length > MAX_CHARS) throw new Error('too large');
  const data = validateCommunity(JSON.parse(text));
  if (!data) throw new Error('unexpected content');
  return data;
}

// -> { data, source, fetched_at, stale, errors }; data is null when nothing could be read. Never throws.
export async function fetchCommunity({ dir = BASELINE_DIR, refresh = false, fetchImpl = fetch, now = Date.now(), env = process.env } = {}) {
  const file = path.join(dir, '.community.json');
  const urls = env.CCFP_COMMUNITY_URL ? [env.CCFP_COMMUNITY_URL] : SOURCES;
  let cached = null;
  try {
    const c = JSON.parse(fs.readFileSync(file, 'utf-8'));
    const data = validateCommunity(c.data);
    if (data && urls.includes(c.source) && now >= c.fetched_at) cached = { data, source: c.source, fetched_at: c.fetched_at };
  } catch { /* no usable cache */ }
  if (cached && !refresh && now - cached.fetched_at < FRESH_MS) return { ...cached, stale: false, errors: [] };
  const errors = [];
  for (const source of urls) {
    try {
      const data = await download(source, fetchImpl);
      if (fs.existsSync(dir)) { // `community compare` on its own must not create a directory
        try {
          fs.writeFileSync(file, JSON.stringify({ fetched_at: now, source, data }), 'utf-8');
        } catch { /* the cache is optional */ }
      }
      return { data, source, fetched_at: now, stale: false, errors };
    } catch (e) {
      errors.push(`${source}: ${e.message}`);
    }
  }
  if (cached && now - cached.fetched_at < STALE_MS) return { ...cached, stale: true, errors };
  return { data: null, source: null, errors };
}

// ---------- compare ----------

const rate = ([x, n]) => (n ? `${Math.round((100 * x) / n)}%` : '-');
const fmtP = (p) => (p >= 0.001 ? p.toFixed(3) : p.toExponential(1));
const nameOf = (g) => `${g.model} · ${g.protocol} · effort ${g.effort} · ${g.level} · ${g.lang} · gen ${g.gen}`;

// The sentences for one outcome. `anchor`: my own anchor verdict; `route`: my endpoint is official | other.
export function outcomeText(cmp, { key = '', groups = [], anchor = 'normal', route = 'other', staleHours = null } = {}) {
  if (cmp.outcome === 'unavailable') return '拿不到社区文件（GitHub 和 Gitee 镜像都没连上），跳过社区对照。/ The community file could not be fetched (GitHub and the Gitee mirror both failed); skipped.';
  const L = [];
  const hard = cmp.row?.acc.hard;
  const mine = hard && rate([hard.x2, hard.n2]);
  const theirs = hard && rate([hard.x1, hard.n1]);
  if (cmp.outcome === 'no-group') {
    const known = groups.slice(0, 8).map(nameOf).join('；');
    L.push(`社区里还没有这组参数的数据：${key}。${known ? `已有的分组：${known}${groups.length > 8 ? ' …' : ''}。` : ''}/ No community data for these parameters yet.`);
  } else if (cmp.outcome === 'insufficient') {
    L.push(`社区数据不足：这组参数近 ${RULES.window_days} 天只有 ${cmp.accounts} 个账号、${cmp.rounds} 轮走官方接口的提交（至少需要 ${RULES.min_accounts} 个账号、${RULES.min_rounds} 轮）。现在无法区分“官方变了”和“你的线路有问题”。/ Not enough community data: ${cmp.accounts} accounts, ${cmp.rounds} rounds on the official route in the last ${RULES.window_days} days (at least ${RULES.min_accounts} and ${RULES.min_rounds} needed).`);
  } else if (cmp.outcome === 'inconsistent') {
    L.push('走官方接口的提交彼此不一致（去掉个别账号后仍有明显差别），不作判断。/ The official-route submissions disagree with each other, so no claim is made.');
  } else if (cmp.outcome === 'official-changed') {
    const c = cmp.change;
    const what = c.kind === 'tokens' ? [`推理 token 降到此前的 ${Math.round(c.ratio * 100)}%`, `tokens at ${Math.round(c.ratio * 100)}% of the earlier level`] : [`难题 ${rate(c.earlier.hard)} → ${rate(c.recent.hard)}`, `hard tasks ${rate(c.earlier.hard)} → ${rate(c.recent.hard)}`];
    L.push(`社区里走官方接口的提交从 ${c.since} 起也下降了（${c.recent.accounts} 个账号，${what[0]}，p = ${fmtP(c.p)}）：更可能是官方那边变了，不只是你这条线路的问题。/ Official-route submissions dropped too since ${c.since} (${c.recent.accounts} accounts, ${what[1]}, p = ${fmtP(c.p)}): more likely a change on the official side than a problem with your line alone.`);
  } else if (cmp.outcome === 'your-line') {
    const byTokens = cmp.row.acc.p > LIMITS.accSuspect;
    const why = byTokens ? [`推理 token 为他们的 ${Math.round(cmp.row.tok.ratio * 100)}%，p = ${fmtP(cmp.row.tok.p)}`, `tokens at ${Math.round(cmp.row.tok.ratio * 100)}% of theirs, p = ${fmtP(cmp.row.tok.p)}`] : [`难题 ${mine}，他们 ${theirs}，p = ${fmtP(cmp.row.acc.p)}`, `hard tasks ${mine} vs ${theirs}, p = ${fmtP(cmp.row.acc.p)}`];
    L.push(`社区里走官方接口的提交没有变化（${cmp.accounts} 个账号、${cmp.rounds} 轮），而你的结果明显更低（${why[0]}）：问题更可能出在你用的这条线路上。/ Official-route submissions are unchanged (${cmp.accounts} accounts, ${cmp.rounds} rounds) and yours are clearly lower (${why[1]}): more likely a problem with your line.`);
    if (route === 'official') L.push('你走的也是官方接口：可能是账号、地区或分流的差别，也可能是偶然波动。/ Your line is the official API as well: your account, region or a partial rollout may differ, or it is chance.');
  } else {
    L.push(`你的结果与社区里走官方接口的提交一致（难题：你 ${mine}，社区 ${theirs}）。/ Your results agree with the official-route submissions (hard tasks: you ${mine}, community ${theirs}).`);
    if (anchor === 'suspect' || anchor === 'confirmed') L.push('你的锚点对比显示下降，但和社区现在的官方数据相比不明显：可能官方在你录制锚点之后就已经变了，也可能是偶然波动，建议隔几天再测。/ Your anchor check shows a drop that is not visible against the current official submissions: the official side may have changed since you pinned, or it is chance; check again in a few days.');
  }
  if (staleHours != null) L.push(`（社区文件是 ${staleHours} 小时前的缓存 / cached community file, ${staleHours} h old）`);
  L.push('社区数据是自愿上报、无法核实的统计数字，仅供参考。/ Community numbers are self-reported and cannot be verified.');
  return L.join('\n\n');
}

// rounds: [{ tasks }] measured under `meta` = { endpoint, model, protocol, effort, budget, level, lang, gen }
export async function compareRounds(rounds, meta, { anchor, ...fetchOptions } = {}) {
  const got = await fetchCommunity(fetchOptions);
  if (!got.data) return { outcome: 'unavailable', text: outcomeText({ outcome: 'unavailable' }), errors: got.errors };
  const route = routeOf(meta.endpoint);
  const key = { model: communityModel(meta.model, route) || '?', protocol: meta.protocol, effort: effortWord(meta), level: meta.level, lang: meta.lang, gen: meta.gen };
  const cmp = compareWithCommunity(got.data.groups.find((g) => g.key === groupKey(key)), rounds);
  return {
    outcome: cmp.outcome, group: groupKey(key), as_of: got.data.as_of, source: got.source, accounts: cmp.accounts ?? 0, rounds: cmp.rounds ?? 0,
    mine: cmp.mine ?? null, p_accuracy: cmp.row?.acc.p ?? null, p_tokens: cmp.row?.tok.p ?? null, change: cmp.change ?? null,
    text: outcomeText(cmp, { key: nameOf(key), groups: got.data.groups, anchor, route, staleHours: got.stale ? Math.round(((fetchOptions.now ?? Date.now()) - got.fetched_at) / 3600000) : null })
  };
}

// `ccfp baseline check --community`: this check plus the same series' checks of the last 7 days.
export function communityForCheck({ record, earlier, anchor, verdict }, options = {}) {
  const p = anchor.params;
  const since = Date.parse(record.at) - 7 * DAY;
  const rounds = [...earlier.filter((h) => Date.parse(h.at) >= since), record].flatMap((h) => h.rounds);
  return compareRounds(rounds, { endpoint: record.endpoint, model: record.model, protocol: p.protocol, effort: p.reasoning_effort, budget: p.thinking_budget, level: p.level, lang: p.lang, gen: p.generator }, { ...options, anchor: verdict });
}

// ---------- CLI ----------

function fail(message) {
  console.error(message);
  process.exit(1);
}

function checkName(name, en) {
  if (name && !validName(name)) fail(en ? 'Error: invalid --name' : '错误: --name 不合法');
}

const noCheckYet = (name, en) => (en ? `Error: no check yet for "${name}"; run "ccfp baseline check --name ${name}" first` : `错误: ${name} 还没有检查结果，先运行 ccfp baseline check --name ${name}`);

function readReport(file, missing, en) {
  if (!fs.existsSync(file)) fail(missing);
  try {
    return JSON.parse(fs.readFileSync(file, 'utf-8'));
  } catch (e) {
    return fail(`${en ? 'Error' : '错误'}: ${file}: ${e.message}`);
  }
}
const notFound = (file, en) => (en ? `Error: file not found "${file}"` : `错误: 找不到文件 "${file}"`);

// Post through the user's own, logged-in GitHub CLI. ccfp never reads or asks for a GitHub token.
// An argument array and no shell: the body holds newlines and backticks. `-f` is gh's raw-string field.
const MUTATION = 'mutation($id:ID!,$body:String!){addDiscussionComment(input:{discussionId:$id,body:$body}){comment{url}}}';
export function postWithGh(thread, body, spawn = spawnSync) {
  const gh = (args) => spawn('gh', args, { encoding: 'utf-8', windowsHide: true });
  if (gh(['--version']).status !== 0) return { ok: false, reason: 'no-gh' };
  if (gh(['auth', 'status', '-h', 'github.com']).status !== 0) return { ok: false, reason: 'no-login' };
  const r = gh(['api', 'graphql', '-f', `query=${MUTATION}`, '-f', `id=${thread.id}`, '-f', `body=${body}`]);
  let url = null;
  try {
    url = JSON.parse(r.stdout).data.addDiscussionComment.comment.url;
  } catch { /* reported below */ }
  if (r.status === 0 && url) return { ok: true, url };
  return { ok: false, reason: 'failed', detail: String(r.stderr || r.error?.message || '').trim().split('\n')[0].slice(0, 200) };
}

export async function communitySubmit(file, options = {}) {
  const en = (options.lang || 'zh') === 'en';
  const dir = options.dir || BASELINE_DIR;
  checkName(options.name, en);
  if (!file && !options.name) fail(en ? 'Error: name a ccfp iq report, or --name <anchor>' : '错误: 请给出 ccfp iq 报告文件，或用 --name <锚点名>');
  const report = file ? readReport(file, notFound(file, en), en) : readReport(lastFile(dir, options.name), noCheckYet(options.name, en), en);
  const made = submissionFrom(report);
  if (made.error) fail(`${en ? 'Cannot be submitted' : '不能提交'}: ${made.error}`);
  const { data } = await fetchCommunity({ dir });
  const thread = data?.submit || SUBMIT_FALLBACK;
  const paste = en ? `paste the text above as a comment at ${thread.url}` : `把上面的内容原样粘贴到 ${thread.url} 回复`;
  console.log(made.body);
  console.error(en
    ? `--- The text above is everything that would be posted ---\nUploaded: test parameters, pass/fail and token counts per task, the route ("${made.payload.route}")${made.payload.returned ? ', the returned model field' : ''}.\nNot uploaded: API key, base URL or host, relay name or alias, prompts, answers.\nIt becomes a PUBLIC comment under your own GitHub account.`
    : `--- 上面就是会提交的全部内容 ---\n会上传：测试参数、每道题的对错和 token 数、线路类型（${made.payload.route}）${made.payload.returned ? '、接口返回的 model 字段' : ''}。\n不会上传：API key、Base URL 或域名、中转站名字或别名、题目、回答原文。\n提交后是用你自己的 GitHub 账号发的公开回帖，账号名所有人可见。`);
  if (!options.yes) {
    console.error(en ? `Nothing was sent. Add --yes to post it through your logged-in gh, or ${paste}.` : `现在什么都没有发送。确认无误后加 --yes（通过本机已登录的 gh 提交），或者${paste}。`);
    return { sent: false, body: made.body };
  }
  const r = thread.id ? postWithGh(thread, made.body, options.spawn) : { ok: false, reason: 'no-thread' };
  if (r.ok) {
    console.error(en ? `Posted: ${r.url}` : `已提交: ${r.url}`);
    return { sent: true, url: r.url };
  }
  const why = {
    'no-gh': en ? 'GitHub CLI (gh) is not installed' : '本机没有安装 GitHub CLI（gh）',
    'no-login': en ? 'gh is not logged in (gh auth login)' : 'gh 还没有登录（gh auth login）',
    'no-thread': en ? 'the submissions thread is unknown' : '不知道提交帖的编号',
    failed: `${en ? 'gh could not post it' : 'gh 提交失败'}${r.detail ? `: ${r.detail}` : ''}`
  }[r.reason];
  console.error(en ? `Not sent: ${why}. You can ${paste}.` : `没有发送：${why}。可以${paste}。`);
  if (r.reason === 'failed') process.exitCode = 1;
  return { sent: false, body: made.body };
}

export async function communityCompare(file, options = {}) {
  const en = (options.lang || 'zh') === 'en';
  const dir = options.dir || BASELINE_DIR;
  const opts = { dir, refresh: !!options.refresh };
  checkName(options.name, en);
  const print = (cmp) => {
    console.log(options.json ? JSON.stringify({ tool: 'ccfingerprint', kind: 'community-compare', ...cmp }, null, 2) : cmp.text);
    return cmp;
  };

  if (file) {
    const report = readReport(file, notFound(file, en), en);
    if (report.kind !== 'iq' || !report.generator) fail(en ? 'Error: needs a ccfp iq report made by 2.10.0 or later' : '错误: 需要 2.10.0 及以上版本生成的 ccfp iq 报告');
    const rounds = report.rounds.map((r) => roundOf({ ...report, rounds: [r] }));
    const a = report.api;
    return print(await compareRounds(rounds, { endpoint: a.endpoint, model: a.model, protocol: a.protocol, effort: a.reasoning_effort, budget: a.thinking_budget, level: report.level, lang: report.lang, gen: report.generator }, opts));
  }

  if (options.name) {
    let line = null;
    try {
      line = loadLine(lineFile(dir, options.name));
    } catch (e) {
      fail(`${en ? 'Error' : '错误'}: ${e.message}`);
    }
    const anchor = line && currentAnchor(line);
    const history = anchor ? readHistory(checksFile(dir, options.name)).filter((h) => h.usable && h.anchor === anchor.id) : [];
    const record = history.pop();
    if (!record) fail(noCheckYet(options.name, en));
    return print(await communityForCheck({ anchor, record, earlier: seriesOf(history, record), verdict: record.verdict }, opts));
  }

  const got = await fetchCommunity(opts);
  if (options.json) {
    const groups = (got.data?.groups || []).map(({ official: { tasks, days, ...official }, ...g }) => ({ ...g, official }));
    console.log(JSON.stringify({ tool: 'ccfingerprint', kind: 'community', source: got.source, as_of: got.data?.as_of ?? null, submit: got.data?.submit ?? null, groups }, null, 2));
  } else console.log(got.data ? renderGroups(got) : outcomeText({ outcome: 'unavailable' }));
  return got;
}

const STATUS = { ok: '可比 / ok', insufficient: '数据不足 / not enough data', inconsistent: '彼此不一致 / inconsistent' };
const CHANGE = { normal: '没有变化 / unchanged', suspect: '可疑 / suspect', confirmed: '确认下降 / confirmed' };

function renderGroups({ data, source }) {
  const L = ['# 社区共享基准 / Community baseline', '', `> ${data.as_of || '-'} · ${source}`, ''];
  if (data.groups.length) {
    L.push('| 模型 / model | 协议 / protocol | effort | 档位 / level | 语言 / lang | 官方线路 / official route | 状态 / status | 难题 / hard | 变化 / change | 其它线路 / other routes |', '|---|---|---|---|---|---|---|---|---|---|');
    for (const g of data.groups) L.push(`| ${g.model} | ${g.protocol} | ${g.effort} | ${g.level} | ${g.lang} | ${g.official.accounts} 个账号 / accounts, ${g.official.rounds} 轮 / rounds | ${STATUS[g.official.status]} | ${rate(g.official.hard)} | ${CHANGE[g.official.change?.verdict] || '-'} | ${g.other.accounts} 个账号 / accounts |`);
  } else L.push('还没有人提交过数据 / no submissions yet');
  L.push('', `提交帖 / submissions: ${(data.submit || SUBMIT_FALLBACK).url}`);
  return L.join('\n');
}
