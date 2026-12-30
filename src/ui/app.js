// The page of `ccfp ui`. Everything an endpoint sends back (names, errors) is untrusted, so the page is built from text
// nodes only and never from HTML strings.

// ---------- words ----------

const WORDS = {
  zh: {
    overview: '总览', check: '手动检测', patrol: '自动巡检', history: '检测历史',
    overviewLead: '每个端点背后是不是你买的那个模型。条纹是它最近一次写出的数字，越显眼的出现越多。',
    testAll: '全部测一遍', addEndpoint: '加端点', testOne: '测一次', edit: '编辑', details: '详情', cancel: '取消', close: '关闭', save: '保存', remove: '删除',
    sEndpoints: '端点', sOk: '一致', sBad: '疑似换了模型', sOther: '没有结论',
    emptyHead: '还没有端点', emptyText: '把要盯的接口加进来，之后点一下就能全部测一遍，也可以定时测。只想临时测一次，用“手动检测”。',
    ordered: '购买的型号', closest: '最像', now: '刚刚', never: '还没测过', noKey: '缺 key', noKeyTip: (e) => `环境变量 ${e} 没有值。点“编辑”临时填一个，或设好变量后重启 ccfp ui。`,
    running: (n, m) => `正在测，第 ${n} 轮（最多 ${m} 轮）`, waiting: '排队中', skipped: '不参加指纹检测',
    checkLead: '让模型凭感觉写三组数字，看它的习惯最像谁。每轮 3 次请求，对得上就只测一轮；对不上会换题再测，最多 3 轮。',
    byApi: '用接口测', byPaste: '贴回复', which: '测哪个', newOne: '新接口（只测一次，不保存）',
    baseUrl: '接口地址', protocol: '协议', model: '型号', key: 'API key', keyOnce: '只用这一次，不写进文件',
    more: '更多设置', expect: '实际购买的型号', expectHint: '接口用自己的名字（比如 vip-1）时才填', effort: '推理强度', effortDefault: '不设置', rounds: '最多几轮', roundsN: (n) => `${n} 轮（${n * 3} 次请求）`,
    anyway: '参考库里没有这个型号也照测', start: '开始检测', again: '再测一次', addThis: '加到总览',
    resultHere: '结果会显示在这里', resultHint: '一次检测通常用 4,000 个左右的输出 Token，推理模型会更多。',
    round: (n, m) => `第 ${n} 轮，最多 ${m} 轮`, reply: (n) => `第 ${n} 段`, loadingLib: '正在下载参考库（约 7.5 MB，只有第一次）…', analysing: '正在比对…', stopped: '已取消，没有保存结果。',
    pasteLead: '没有 API 的聊天网页、订阅账号用这个。三段提示词各开一个新对话发出去，关掉联网和代码工具，再把回复原样贴回来。',
    prompt: (n) => `提示词 ${n}`, copy: '复制', copied: '已复制', pasteReply: '把回复贴在这里', found: (n, m) => `${n} / ${m} 个数字`, newPrompts: '换一组提示词', judge: '判断是哪个模型', modelOptional: '你选的型号（可以不填）',
    confidence: '把握', lead: '领先第二名', requests: '请求', output: '输出 Token', firstByte: '首字节', evidence: '证据',
    ev: { both: '双证据一致', bothBad: '双证据都不对', fingerprint: '只有指纹', conflict: '两边矛盾', interface: '只有接口异常', none: '没有' },
    ranking: '候选排名', meanOf: (n) => `${n} 轮平均`, bought: '购买的', signals: '接口信号', eachRound: '每一轮', numbers: '写出的数字', numbersHint: '1 到 355 每格一个数，越蓝出现越多。',
    top5: '出现最多', times: (n) => `${n} 次`, cellTip: (v, n) => `${v}：${n ? `${n} 次` : '没出现'}`, less: '少', moreOf: '多', noNumbers: '没有收到数字', saveHtml: '存成网页',
    patrolLead: '隔一段时间把所有端点测一遍。换模型、恢复、检测失败时推送到群里，其他时候不打扰。', patrolOn: '自动巡检', on: '已打开', off: '已关闭', every: '间隔', every_: { '30m': '30 分钟', '1h': '1 小时', '3h': '3 小时', '6h': '6 小时', '12h': '12 小时', '1d': '1 天' },
    next: '下一次', last: '上一次', perDay: '每天请求', atLeast: (n) => `至少 ${n} 次`, soon: '马上', none: '还没有',
    patrolNote: '巡检跟着 ccfp ui 走，关掉终端窗口就停。服务器上长期跑，用命令：', patrolWho: '参加巡检的端点', takesPart: '参加', keyFrom: 'key', inMemory: '临时填的，关掉程序就没了', fromEnv: '环境变量', noPart: '不参加',
    pushTo: '推送到群', pushNone: '还没有配置推送。在配置文件里加上 "notify"，支持飞书、钉钉、企业微信、Slack、Discord：', pushReady: '可以用', pushMissing: '用不了',
    allEndpoints: '全部端点', unnamed: '临时检测', allVerdicts: '全部结论', time: '时间', endpoint: '端点', verdict: '结论', from: '来源', origin: { ui: '网页', cli: '命令行', patrol: '巡检', paste: '贴回复' }, loadMore: '再看 50 条', noHistory: '还没有检测记录', noHits: '没有符合条件的记录', total: (n) => `共 ${n} 条`, saved: (p) => `记录保存在 ${p}`,
    newEndpoint: '加端点', editEndpoint: '编辑端点', name: '名字', nameHint: '不填就用“域名-型号”', keyEnv: '放 key 的环境变量', keyEnvHint: '配置文件里只写变量名。不填就用 CCFP_API_KEY', keyPaste: '或者临时填 key', keyPasteHint: '只留在内存里，关掉 ccfp ui 就没了', keyKept: '已经临时填过，留空就继续用', joins: '参加指纹检测和巡检',
    confirmDelete: (n) => `从配置文件里删掉“${n}”？检测历史会保留。`, verdicts: { match: '一致', near: '版本分不清', mismatch: '疑似换了模型', unclear: '认不出', unsupported: '测不了', named: '最像', failed: '检测失败' },
    localTools: '本机工具', localMain: '检测本机正在用的接口', localTitle: '本机工具正在用的接口', localLead: '从 Claude Code、Codex、Gemini CLI 的用户设置里读出地址、型号和 key，不用自己填。key 只发给设置里的那个地址，不显示，也不写进文件。',
    localNone: '没找到 Claude Code、Codex 或 Gemini CLI 的设置。可以自己填地址来测。', localReady: '可以测', localNot: '测不了', localModel: '型号（要测的是哪个，就填哪个）', added: (n) => `已加到总览：${n}`, fromTool: (n) => `${n} 的设置`, toolKey: (n) => `现在用的是 ${n} 设置里的 key；这里填了别的，就改用别的`, toolGone: (n) => `${n} 现在用的不是这个地址了，或者设置里没有 key。`,
    share: '存成图片', shareTitle: '结果图片', shareName: '写上端点名字', copyImage: '复制图片', savePng: '下载 PNG', imageCopied: '图片已复制', cannotCopy: '浏览器不让复制图片，请用下载。', cardNote: '指纹只说明“像谁”，不能单独当证据', cardLib: (n, d) => `参考库 ${n} 个模型（${d}）`, cardAsked: (n, m) => `${m} 次请求，${n} 轮`, cardPasted: '贴回复检测',
    library: (n, d) => `参考库 ${n} 个模型 · ${d}`, libLoading: '参考库下载中…', libError: '参考库没加载上', theme: '切换深浅色', lang: 'EN', expired: '链接已失效', expiredText: '用终端里最新显示的地址打开。', offline: 'ccfp ui 已经停了。重新运行 ccfp ui，用新的地址打开。', configBad: '配置文件有问题，先修好它：', unknownModel: '参考库里没有这个型号，测了会硬套到别的名字上。', inLibrary: '参考库里有这个型号'
  },
  en: {
    overview: 'Overview', check: 'Check', patrol: 'Schedule', history: 'History',
    overviewLead: 'Is each endpoint the model you ordered? The stripes are the numbers it wrote last time; the ones that stand out came most often.',
    testAll: 'Check all', addEndpoint: 'Add endpoint', testOne: 'Check', edit: 'Edit', details: 'Details', cancel: 'Cancel', close: 'Close', save: 'Save', remove: 'Delete',
    sEndpoints: 'endpoints', sOk: 'match', sBad: 'probably another model', sOther: 'no conclusion',
    emptyHead: 'No endpoints yet', emptyText: 'Add the endpoints you want to watch, then check them all with one click or on a schedule. For a single check, use "Check".',
    ordered: 'Ordered', closest: 'Closest', now: 'just now', never: 'Not checked yet', noKey: 'No key', noKeyTip: (e) => `The environment variable ${e} is empty. Use "Edit" to enter a key for now, or set the variable and restart ccfp ui.`,
    running: (n, m) => `Checking, round ${n} (at most ${m})`, waiting: 'Waiting', skipped: 'Not part of fingerprint checks',
    checkLead: 'The model writes three lists of numbers off the top of its head; its habits show which model it resembles. A round is 3 requests. If the result fits, one round is enough; if not, new prompts follow, at most 3 rounds.',
    byApi: 'Through the API', byPaste: 'Paste replies', which: 'Endpoint', newOne: 'New endpoint (one check, not saved)',
    baseUrl: 'Base URL', protocol: 'Protocol', model: 'Model', key: 'API key', keyOnce: 'Used for this check only, never written to a file',
    more: 'More settings', expect: 'Model you ordered', expectHint: 'Only when the endpoint uses a name of its own, such as vip-1', effort: 'Reasoning effort', effortDefault: 'Not set', rounds: 'Rounds', roundsN: (n) => `At most ${n} (${n * 3} requests)`,
    anyway: 'Check even if the model is not in the library', start: 'Start', again: 'Check again', addThis: 'Add to overview',
    resultHere: 'The result appears here', resultHint: 'A check usually takes about 4,000 output tokens, more with reasoning models.',
    round: (n, m) => `Round ${n} of at most ${m}`, reply: (n) => `Reply ${n}`, loadingLib: 'Downloading the library (about 7.5 MB, first time only)…', analysing: 'Comparing…', stopped: 'Cancelled. Nothing was saved.',
    pasteLead: 'For chat apps and subscriptions without an API key. Send each prompt in a new chat with web search and code tools off, then paste the replies here unchanged.',
    prompt: (n) => `Prompt ${n}`, copy: 'Copy', copied: 'Copied', pasteReply: 'Paste the reply here', found: (n, m) => `${n} / ${m} numbers`, newPrompts: 'New prompts', judge: 'Identify the model', modelOptional: 'The model you picked (optional)',
    confidence: 'Confidence', lead: 'Lead over #2', requests: 'Requests', output: 'Output tokens', firstByte: 'First byte', evidence: 'Evidence',
    ev: { both: 'Both agree', bothBad: 'Both differ', fingerprint: 'Fingerprint only', conflict: 'They disagree', interface: 'Interface only', none: 'None' },
    ranking: 'Candidates', meanOf: (n) => `mean of ${n} rounds`, bought: 'ordered', signals: 'Interface signals', eachRound: 'Rounds', numbers: 'Numbers written', numbersHint: 'One cell per number from 1 to 355; bluer means more often.',
    top5: 'Most frequent', times: (n) => `${n}×`, cellTip: (v, n) => `${v}: ${n ? `${n}×` : 'never'}`, less: 'few', moreOf: 'many', noNumbers: 'No numbers received', saveHtml: 'Save as HTML',
    patrolLead: 'Checks every endpoint at an interval. Your group gets a message when a model is swapped, comes back, or cannot be checked, and is left alone otherwise.', patrolOn: 'Scheduled checks', on: 'On', off: 'Off', every: 'Every', every_: { '30m': '30 minutes', '1h': 'hour', '3h': '3 hours', '6h': '6 hours', '12h': '12 hours', '1d': 'day' },
    next: 'Next', last: 'Last', perDay: 'Requests per day', atLeast: (n) => `at least ${n}`, soon: 'now', none: 'none yet',
    patrolNote: 'The schedule stops when the terminal window of ccfp ui is closed. On a server, use this command instead:', patrolWho: 'Endpoints in the schedule', takesPart: 'Included', keyFrom: 'Key', inMemory: 'entered here, gone when ccfp ui stops', fromEnv: 'environment variable', noPart: 'left out',
    pushTo: 'Group messages', pushNone: 'No group is set up. Add "notify" to the config file; Feishu, DingTalk, WeCom, Slack and Discord work:', pushReady: 'ready', pushMissing: 'not usable',
    allEndpoints: 'All endpoints', unnamed: 'Single checks', allVerdicts: 'All results', time: 'Time', endpoint: 'Endpoint', verdict: 'Result', from: 'From', origin: { ui: 'page', cli: 'command line', patrol: 'schedule', paste: 'pasted' }, loadMore: '50 more', noHistory: 'No checks yet', noHits: 'Nothing matches', total: (n) => `${n} in total`, saved: (p) => `Stored in ${p}`,
    newEndpoint: 'Add endpoint', editEndpoint: 'Edit endpoint', name: 'Name', nameHint: 'Default: host-model', keyEnv: 'Environment variable with the key', keyEnvHint: 'The config file holds only this name. Default: CCFP_API_KEY', keyPaste: 'Or enter the key for now', keyPasteHint: 'Kept in memory only, gone when ccfp ui stops', keyKept: 'Already entered; leave empty to keep it', joins: 'Include in fingerprint checks and the schedule',
    confirmDelete: (n) => `Remove "${n}" from the config file? Its history is kept.`, verdicts: { match: 'Match', near: 'Version unclear', mismatch: 'Probably another model', unclear: 'Not recognised', unsupported: 'Cannot check', named: 'Closest', failed: 'Failed' },
    localTools: 'Local tools', localMain: 'Check what this computer uses', localTitle: 'Endpoints used by your tools', localLead: 'Address, model and key come from the user settings of Claude Code, Codex and Gemini CLI. A key goes only to the address it is stored with; it is not shown and not written to a file.',
    localNone: 'No settings of Claude Code, Codex or Gemini CLI found. You can enter an address yourself.', localReady: 'Ready', localNot: 'Cannot check', localModel: 'Model (the one you want to check)', added: (n) => `Added to the overview: ${n}`, fromTool: (n) => `settings of ${n}`, toolKey: (n) => `Now taken from the settings of ${n}; enter another one to replace it`, toolGone: (n) => `${n} uses another address now, or its settings hold no key.`,
    share: 'Save as image', shareTitle: 'Result as an image', shareName: 'Include the endpoint name', copyImage: 'Copy image', savePng: 'Download PNG', imageCopied: 'Image copied', cannotCopy: 'The browser does not allow copying images; download it instead.', cardNote: 'A fingerprint shows a resemblance and is no proof on its own', cardLib: (n, d) => `library of ${n} models (${d})`, cardAsked: (n, m) => `${m} requests, ${n} ${n === 1 ? 'round' : 'rounds'}`, cardPasted: 'pasted replies',
    library: (n, d) => `Library: ${n} models · ${d}`, libLoading: 'Downloading library…', libError: 'Library not loaded', theme: 'Light or dark', lang: '中文', expired: 'This link has expired', expiredText: 'Open the address that the terminal shows.', offline: 'ccfp ui has stopped. Start it again and open the new address.', configBad: 'The config file has a problem; fix it first:', unknownModel: 'Not in the library: a check would give it another model\'s name.', inLibrary: 'In the library'
  }
};

// ---------- small tools ----------

const store = {
  get: (k) => { try { return localStorage.getItem(`ccfp-${k}`); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem(`ccfp-${k}`, v); } catch { /* private window */ } }
};
let lang = store.get('lang') || 'zh';
let w = WORDS[lang];

function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'value' || k === 'checked' || k === 'disabled') el[k] = v;
    else if (k === 'a') el.style.setProperty('--a', v);
    else if (k === 'width') el.style.width = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat(3).filter((c) => c != null && c !== false).map((c) => (c instanceof Node ? c : String(c))));
  return el;
}
const svg = (box, ...shapes) => {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', box);
  s.setAttribute('aria-hidden', 'true');
  for (const [tag, attrs] of shapes) {
    const e = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
    s.append(e);
  }
  return s;
};
const stroke = (d) => svg('0 0 24 24', ['path', { d, fill: 'none', stroke: 'currentColor', 'stroke-width': 2.6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }]);
const ICON = { ok: 'M5 13l4.5 4.5L19 7', bad: 'M6.5 6.5l11 11M17.5 6.5l-11 11', warn: 'M9 9.2a3 3 0 1 1 4.6 2.5c-1 .7-1.6 1.2-1.6 2.5M12 18.2v.1', none: 'M7 12h10', note: 'M12 6v7M12 17.6v.1' };
const icon = (tone) => stroke(ICON[tone] || ICON.none);
const TONE = { match: 'ok', near: 'ok', mismatch: 'bad', unclear: 'warn', named: 'warn', failed: 'warn', unsupported: 'none' };
const toneOf = (v, evidence) => (evidence === 'conflict' ? 'warn' : TONE[v] || 'none');

const percent = (p) => (p == null ? '-' : p > 0.99 ? '>99%' : p < 0.01 ? '<1%' : `${Math.round(p * 100)}%`);
const count = (n) => (n == null ? '-' : n.toLocaleString('en-US'));
const locale = () => (lang === 'zh' ? 'zh-CN' : 'en-GB');
const clock = (iso) => new Date(iso).toLocaleString(locale(), { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
const fullTime = (iso) => new Date(iso).toLocaleString(locale(), { hour12: false });
function ago(iso) {
  const s = (Date.parse(iso) - Date.now()) / 1000;
  if (Math.abs(s) < 45) return w.now;
  const f = new Intl.RelativeTimeFormat(locale(), { numeric: 'auto', style: 'short' });
  const [n, unit] = Math.abs(s) < 3000 ? [s / 60, 'minute'] : Math.abs(s) < 80000 ? [s / 3600, 'hour'] : [s / 86400, 'day'];
  return f.format(Math.round(n), unit);
}
const when = (iso) => h('time', { datetime: iso, 'data-tip': fullTime(iso) }, ago(iso));

// ---------- server ----------

const hash = new URLSearchParams(location.hash.slice(1));
if (hash.get('t')) {
  sessionStorage.setItem('ccfp-token', hash.get('t'));
  history.replaceState(null, '', '#overview');
}
const token = sessionStorage.getItem('ccfp-token') || '';

async function api(path, body) {
  let res;
  try {
    res = await fetch(`/api/${path}`, { method: body ? 'POST' : 'GET', headers: { 'x-ccfp-token': token, ...(body ? { 'content-type': 'application/json' } : {}) }, body: body && JSON.stringify(body) });
  } catch {
    throw Object.assign(new Error(w.offline), { offline: true });
  }
  const j = await res.json();
  if (!res.ok) throw Object.assign(new Error(j.error[lang]), { status: res.status });
  return j;
}

function toast(message) {
  document.getElementById('toast')?.remove();
  const el = h('div', { id: 'toast', role: 'status' }, message);
  (document.querySelector('dialog[open]') || document.body).append(el);
  setTimeout(() => el.remove(), 6000);
}
// Run an action of a button: no double clicks, errors as a message.
const act = (fn) => async (event) => {
  const b = event?.currentTarget;
  if (b instanceof HTMLButtonElement) b.disabled = true;
  try {
    await fn(event);
  } catch (e) {
    toast(e.message);
  } finally {
    if (b instanceof HTMLButtonElement) b.disabled = false;
  }
};

// ---------- pictures of numbers ----------

function tally(numbers) {
  const n = new Array(356).fill(0);
  for (const v of numbers || []) if (v >= 1 && v <= 355) n[v]++;
  return n;
}

// 355 thin stripes, one per number: the stronger, the more often it was written.
function strip(numbers) {
  if (!numbers?.length) return h('div', { class: 'strip none' });
  const n = tally(numbers);
  const max = Math.max(...n);
  const s = svg('0 0 355 1', ...n.flatMap((c, v) => (c ? [['rect', { x: v - 1, y: 0, width: 1.04, height: 1, 'fill-opacity': (0.12 + 0.88 * (c / max)).toFixed(2) }]] : [])));
  s.setAttribute('preserveAspectRatio', 'none');
  s.setAttribute('class', 'strip');
  return s;
}

function numberMap(numbers) {
  const n = tally(numbers);
  const max = Math.max(...n);
  const top = n.map((c, v) => [v, c]).filter(([, c]) => c).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const shade = (c) => (c ? (0.18 + 0.82 * (c / max)).toFixed(2) : 0);
  return h('section', null,
    h('h3', null, w.numbers),
    h('div', { class: 'map', role: 'img', 'aria-label': `${w.top5}: ${top.map(([v, c]) => `${v} (${w.times(c)})`).join(', ')}` }, n.slice(1).map((c, i) => h('i', { a: shade(c), 'data-tip': w.cellTip(i + 1, c) }))),
    h('p', { class: 'small muted row', style: null }, h('span', null, w.numbersHint), h('span', { class: 'key' }, w.less, [0, 0.35, 0.65, 1].map((a) => h('i', { a })), w.moreOf),
      h('span', null, `${w.top5}: `, h('span', { class: 'mono' }, top.map(([v, c]) => `${v} (${w.times(c)})`).join(' · ')))));
}

// ---------- a result ----------

function ranking(r) {
  if (!r.ranking.length) return null;
  const scored = r.rounds.filter((x) => x.top).length;
  return h('section', null,
    h('h3', null, w.ranking, scored > 1 && h('span', { class: 'muted small' }, ` · ${w.meanOf(scored)}`)),
    h('div', { class: 'rank' }, r.ranking.slice(0, 6).flatMap((x, i) => [
      h('span', { class: 'muted num' }, i + 1),
      h('span', { class: 'name' }, x.name, r.claim?.entries.includes(x.model) && [' ', h('span', { class: 'tag' }, w.bought)]),
      h('div', { class: 'track', 'data-tip': `${x.name}: ${x.p == null ? '-' : `${(x.p * 100).toFixed(1)}%`}` }, h('i', { width: `${(x.p || 0) * 100}%` })),
      h('span', { class: 'num' }, percent(x.p))
    ])));
}

function resultView(r, buttons = []) {
  const tone = toneOf(r.verdict, r.evidence);
  const { head, lines } = r.words[lang];
  const all = r.rounds.flatMap((x) => x.samples.flatMap((s) => s.numbers));
  const metric = (k, v) => v != null && h('div', null, h('dt', null, k), h('dd', null, v));
  return h('div', { class: 'result' },
    h('div', { class: `verdict ${tone}` }, icon(tone), h('div', null,
      h('h2', null, head),
      h('p', { class: 'muted small' }, [r.name, r.claim?.id !== r.name && r.claim?.id, fullTime(r.at)].filter(Boolean).join(' · ')),
      lines.map((l) => h('p', null, l)))),
    r.rounds.length > 0 && h('dl', { class: 'metrics' },
      metric(w.confidence, percent(r.ranking[0]?.p)),
      metric(w.lead, r.lead == null ? null : `+${Math.min(99.9, r.lead * 100).toFixed(1)}%`),
      r.source === 'api' && metric(w.requests, r.usage.requests),
      metric(w.output, r.usage.output == null ? null : count(r.usage.output)),
      metric(w.firstByte, r.usage.first_byte_ms == null ? null : `${count(r.usage.first_byte_ms)} ms`),
      r.source === 'api' && metric(w.evidence, r.verdict === 'mismatch' && r.evidence === 'both' ? w.ev.bothBad : w.ev[r.evidence])),
    ranking(r),
    r.signals.length > 0 && h('section', null, h('h3', null, w.signals), h('ul', { class: 'signals' }, r.signals.map((s) => h('li', { class: s.status }, icon(s.status), h('span', null, s[lang]))))),
    r.rounds.length > 0 && h('section', null, h('h3', null, w.eachRound),
      h('div', { class: 'rounds' }, r.rounds.map((x, i) => h('div', null,
        h('div', { class: 'row' }, h('span', { class: 'muted num' }, i + 1), h('b', { class: 'mono' }, x.top ? x.top.name : w.verdicts.unclear), x.top && h('span', { class: 'num' }, percent(x.top.p)),
          h('span', { class: 'muted small num push' }, x.samples.map((s) => (s.error ? '✗' : `${s.numbers.length}/${s.expected}`)).join(' · '))),
        x.samples.some((s) => s.numbers.length) ? strip(x.samples.flatMap((s) => s.numbers)) : h('p', { class: 'small muted' }, x.samples.find((s) => s.error)?.error || w.noNumbers))),
      all.length > 0 && h('div', { class: 'scale' }, h('span', null, '1'), h('span', null, '355')))),
    all.length > 0 && numberMap(all),
    h('div', { class: 'row' }, buttons, r.ranking.length > 0 && h('button', { onclick: () => shareDialog(r) }, w.share), r.id && h('button', { onclick: act(() => saveHtml(r)) }, w.saveHtml)));
}

async function saveHtml(r) {
  const { html } = await api(`report?id=${r.id}&lang=${lang}`);
  download(new Blob([html], { type: 'text/html' }), `ccfp-${r.id}.html`);
}
function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

// ---------- a result as a picture ----------

// Drawn in the colours of the page. The address of the endpoint is never on it, its name only on request.
function resultCard(r, named) {
  const css = getComputedStyle(document.documentElement);
  const color = (n) => css.getPropertyValue(`--${n}`).trim();
  const sans = getComputedStyle(document.body).fontFamily;
  const mono = color('mono');
  const tone = toneOf(r.verdict, r.evidence);
  const tint = { ok: 'ok', bad: 'bad', warn: 'warn' }[tone];
  const [W, P] = [720, 36];
  const canvas = document.createElement('canvas');
  const c = canvas.getContext('2d');
  const font = (size, weight = 400, family = sans) => { c.font = `${weight} ${size}px ${family}`; };
  const text = (s, x, y, name = 'fg', align = 'left') => { c.fillStyle = color(name); c.textAlign = align; c.fillText(s, x, y); };
  const fit = (s, width) => {
    if (c.measureText(s).width <= width) return s;
    while (s && c.measureText(`${s}…`).width > width) s = s.slice(0, -1);
    return `${s}…`;
  };
  const wrap = (s, width) => {
    const lines = [''];
    for (const part of s.match(/[\u2e80-\u9fff\uff00-\uffef]|[^\s\u2e80-\u9fff\uff00-\uffef]+|\s+/g) || []) {
      if (lines.at(-1) && c.measureText(lines.at(-1) + part).width > width) lines.push('');
      lines[lines.length - 1] += lines.at(-1) ? part : part.trimStart();
    }
    return lines;
  };
  const draw = () => {
    let y = 34;
    c.fillStyle = color('blue');
    for (const [x, b] of [[0, 3], [5, 1], [8, 4], [14, 1], [17, 2], [22, 1], [25, 1]]) c.fillRect(P + x, y, b, 22);
    font(17, 700, mono);
    text('ccfp', P + 36, y + 17);
    font(13);
    text(fullTime(r.at), W - P, y + 16, 'muted', 'right');
    y += 62;
    font(27, 700);
    const head = wrap(r.words[lang].head, W - 2 * P - 62);
    c.fillStyle = color(tint ? `${tint}-bg` : 'code');
    c.beginPath();
    c.arc(P + 22, y + 2, 22, 0, 7);
    c.fill();
    c.save();
    c.translate(P + 9, y - 11);
    c.scale(26 / 24, 26 / 24);
    c.strokeStyle = color(tint || 'muted');
    Object.assign(c, { lineWidth: 2.6, lineCap: 'round', lineJoin: 'round' });
    c.stroke(new Path2D(ICON[tone] || ICON.none));
    c.restore();
    head.forEach((l, i) => text(l, P + 62, y + 12 + i * 36));
    y += head.length * 36 + 22;
    const rows = [named && r.name && [w.endpoint, r.name], r.claim && [w.ordered, r.claim.id], r.ranking[0] && [w.closest, `${r.suspect?.name || r.ranking[0].name}  ${percent(r.ranking[0].p)}`]].filter(Boolean);
    font(15);
    const label = Math.max(...rows.map(([k]) => c.measureText(k).width)) + 18;
    for (const [k, v] of rows) {
      font(15);
      text(k, P, y, 'muted');
      font(15, 600, mono);
      text(fit(v, W - 2 * P - label), P + label, y);
      y += 27;
    }
    y += 12;
    const list = r.ranking.slice(0, 4);
    font(13.5, 400, mono);
    const names = Math.min(270, Math.max(...list.map((x) => c.measureText(x.name).width)) + 14);
    for (const x of list) {
      font(13.5, 400, mono);
      text(fit(x.name, names - 14), P, y + 12);
      c.fillStyle = color('cell');
      c.fillRect(P + names, y, W - 2 * P - names - 58, 15);
      c.fillStyle = color('blue');
      c.fillRect(P + names, y, (W - 2 * P - names - 58) * (x.p || 0), 15);
      text(percent(x.p), W - P, y + 12, 'fg', 'right');
      y += 25;
    }
    const n = tally(r.rounds.flatMap((x) => x.samples.flatMap((s) => s.numbers)));
    const max = Math.max(...n);
    if (max) {
      y += 14;
      c.fillStyle = color('code');
      c.fillRect(P, y, W - 2 * P, 44);
      const step = (W - 2 * P) / 355;
      c.fillStyle = color('fg');
      n.forEach((k, v) => {
        if (!k) return;
        c.globalAlpha = 0.12 + 0.88 * (k / max);
        c.fillRect(P + (v - 1) * step, y, step * 1.04, 44);
      });
      c.globalAlpha = 1;
      font(11, 400, mono);
      text('1', P, y + 59, 'muted');
      text('355', W - P, y + 59, 'muted', 'right');
      y += 66;
    }
    y += 16;
    c.fillStyle = color('line');
    c.fillRect(P, y, W - 2 * P, 1);
    y += 26;
    font(13);
    text([r.source === 'api' ? w.cardAsked(r.rounds.length, r.usage.requests) : w.cardPasted, w.cardLib(r.library.models, String(r.library.built_at).slice(0, 10))].join(' · '), P, y, 'muted');
    y += 22;
    text(w.cardNote, P, y, 'muted');
    font(13, 600, mono);
    text('github.com/HoneyMeta/ccfingerprint', W - P, y, 'fg', 'right');
    return y + 28;
  };
  const height = draw(); // once to measure, once for real
  canvas.width = W * 2;
  canvas.height = height * 2;
  c.scale(2, 2);
  c.fillStyle = color('card');
  c.fillRect(0, 0, W, height);
  draw();
  return canvas;
}

function shareDialog(r) {
  let canvas;
  const box = h('div', { class: 'shot' });
  const named = h('input', { type: 'checkbox', onchange: () => show() });
  const show = () => {
    canvas = resultCard(r, named.checked);
    canvas.setAttribute('role', 'img');
    canvas.setAttribute('aria-label', r.words[lang].head);
    box.replaceChildren(canvas);
  };
  const blob = () => new Promise((ok) => canvas.toBlob(ok, 'image/png'));
  show();
  openDialog(w.shareTitle, [box, h('div', { class: 'bottom' },
    r.name && h('label', { class: 'check start' }, named, w.shareName),
    h('button', { onclick: act(async () => {
      try {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob() })]);
      } catch {
        throw new Error(w.cannotCopy);
      }
      toast(w.imageCopied);
    }) }, w.copyImage),
    h('button', { class: 'main', onclick: act(async () => download(await blob(), `ccfp-${r.id || 'result'}.png`)) }, w.savePng))], { wide: true });
}

function progressView(job, item) {
  const p = item?.progress;
  const waiting = state?.library.status !== 'ready' ? w.loadingLib : job.state === 'queued' ? w.waiting : null;
  const finished = p && p.samples.every((s) => ['done', 'failed'].includes(s.state));
  return h('div', null,
    h('div', { class: 'row' }, h('span', { class: 'spin' }), h('b', null, waiting || (finished ? w.analysing : p ? w.round(p.round, p.rounds) : w.waiting)),
      h('button', { class: 'push', onclick: act(async () => { await api('cancel', { id: job.id }); await poll(); }) }, w.cancel)),
    p && h('div', { class: 'meters' }, p.samples.map((s, i) => h('div', { class: 'meter' }, h('span', { class: 'muted' }, w.reply(i + 1)), h('div', { class: 'track' }, h('i', { width: `${Math.min(100, (s.count / s.expected) * 100)}%` })), h('span', { class: 'num' }, `${s.count}/${s.expected}`)))));
}

function openDialog(title, body, { wide = false, onclose } = {}) {
  const d = h('dialog', { class: wide ? 'wide' : null, 'aria-label': title }, h('div', null,
    h('div', { class: 'top' }, h('h2', null, title), h('button', { class: 'plain push', onclick: () => d.close() }, w.close)), body));
  d.addEventListener('close', () => { d.remove(); onclose?.(); });
  d.addEventListener('mousedown', (e) => { if (e.target === d) d.close(); });
  document.body.append(d);
  d.showModal();
  return d;
}
async function openCheck(id) {
  const { result } = await api(`detail?id=${encodeURIComponent(id)}`);
  openDialog(w.details, resultView(result), { wide: true });
}

// ---------- form pieces ----------

const field = (label, input, hint) => h('label', { class: 'field' }, h('span', null, label), input, hint && (hint instanceof Node ? hint : h('small', null, hint)));
const select = (props, options, value) => {
  const s = h('select', props, options.map(([v, label]) => h('option', { value: v }, label)));
  s.value = value ?? options[0][0];
  return s;
};
const PROTOCOLS = [['openai', 'OpenAI Chat · /v1/chat/completions'], ['responses', 'OpenAI Responses · /v1/responses'], ['anthropic', 'Anthropic · /v1/messages'], ['gemini', 'Gemini · generateContent']];
const efforts = () => [['', w.effortDefault], ...['low', 'medium', 'high', 'xhigh'].map((x) => [x, x])];
let models = null;
const loadModels = () => models || api('models').then((r) => {
  models = r.models;
  document.getElementById('models')?.replaceChildren(...models.map((m) => h('option', { value: m.name.split('/')[0] })));
  return models;
}).catch(() => null);

// ---------- the coding tools on this computer ----------

const noKeyTip = (e) => (e.key_from ? w.toolGone(e.key_from) : w.noKeyTip(e.api_key_env || 'CCFP_API_KEY'));

// Add the endpoint of a tool; the config file only says where the key comes from.
async function addTool(t) {
  const names = state.endpoints.map((e) => e.name);
  let name = t.label;
  for (let n = 2; names.includes(name); n++) name = `${t.label} ${n}`;
  await api('endpoint', { name, base_url: t.base_url, api: t.api, model: t.model, key_from: t.tool });
  await poll();
  toast(w.added(name));
}

async function toolsDialog() {
  const { tools } = await api('local');
  const rows = tools.map((t) => {
    const model = h('input', { list: 'models', required: true, value: t.model || '' });
    const picked = () => {
      if (!model.reportValidity()) return null;
      return { ...t, model: model.value.trim() };
    };
    return h('section', { class: 'card tool' },
      h('div', { class: 'row' }, h('h3', null, t.label), h('span', { class: `pill push ${t.ready ? 'ok' : ''}` }, icon(t.ready ? 'ok' : 'none'), t.ready ? w.localReady : w.localNot)),
      t.base_url && h('div', { class: 'mono small wrap' }, t.base_url),
      !t.ready ? h('p', { class: 'small muted' }, t.problem[lang].replace(/^[a-z]/, (c) => c.toUpperCase())) : [
        field(w.localModel, model, t.model_note ? t.model_note[lang] : modelHint(model)),
        h('div', { class: 'row' },
          h('button', { class: 'main', onclick: act(async () => {
            const it = picked();
            if (!it) return;
            Object.assign(manual, { mode: 'api', which: '', result: null, error: null, local: it, job: (await api('check', { local: it.tool, model: it.model })).id });
            d.close();
            if (page() === 'check') render();
            else location.hash = 'check';
            await poll();
          }) }, w.testOne),
          h('button', { onclick: act(async () => {
            const it = picked();
            if (!it) return;
            await addTool(it);
          }) }, w.addThis))]);
  });
  const d = openDialog(w.localTitle, [h('p', { class: 'small muted' }, w.localLead), h('div', { class: 'stack tools-list' }, rows.length ? rows : h('p', null, w.localNone))]);
  loadModels();
}

// ---------- overview ----------

function endpointCard(e) {
  const job = state.jobs.find((j) => ['queued', 'running'].includes(j.state) && j.items.some((i) => i.name === e.name && ['waiting', 'running'].includes(i.state)));
  const item = job?.items.find((i) => i.name === e.name);
  const p = item?.progress;
  const last = e.last;
  const tone = last ? toneOf(last.verdict, last.evidence) : 'none';
  return h('article', { class: 'card endpoint' },
    h('div', { class: 'row' }, h('h3', null, e.name), e.key === 'missing' && h('span', { class: 'pill warn push', 'data-tip': noKeyTip(e) }, icon('note'), w.noKey)),
    item
      ? h('div', { class: 'row small' }, h('span', { class: 'spin' }), p ? w.running(p.round, p.rounds) : w.waiting, p && h('span', { class: 'mono push' }, `${p.samples.reduce((t, s) => t + s.count, 0)}/${p.samples.reduce((t, s) => t + s.expected, 0)}`))
      : h('div', { class: 'row' }, last ? h('span', { class: `pill ${tone}` }, icon(tone), w.verdicts[last.verdict]) : h('span', { class: 'pill' }, icon('none'), e.identify ? w.never : w.skipped), last && h('span', { class: 'muted small push' }, when(last.at))),
    h('dl', { class: 'models' }, h('dt', null, w.ordered), h('dd', null, e.expect || e.model),
      h('dt', null, w.closest), h('dd', null, last?.top ? `${last.suspect?.name || last.top.name} ${percent(last.top.p)}` : '-')),
    h('div', null, strip(e.strip), h('div', { class: 'scale' }, h('span', null, '1'), h('span', null, '355'))),
    h('div', { class: 'ticks' }, e.recent.map((x) => h('button', { class: toneOf(x.verdict), 'aria-label': `${clock(x.at)} ${w.verdicts[x.verdict]}`, 'data-tip': `${clock(x.at)}\n${w.verdicts[x.verdict]}${x.top ? ` · ${x.top.name} ${percent(x.top.p)}` : ''}`, 'data-key': x.id, onclick: act(() => openCheck(x.id)) }, icon(toneOf(x.verdict)))), Array.from({ length: 12 - e.recent.length }, () => h('i'))),
    h('footer', null,
      item ? h('button', { class: 'plain', 'data-key': `run-${e.name}`, onclick: act(async () => { await api('cancel', { id: job.id }); await poll(); }) }, w.cancel)
        : h('button', { class: 'plain', 'data-key': `run-${e.name}`, disabled: e.key === 'missing', onclick: act(async () => { await api('check', { names: [e.name] }); await poll(); }) }, w.testOne),
      h('button', { class: 'plain', 'data-key': `edit-${e.name}`, onclick: () => endpointDialog(e) }, w.edit),
      last?.id && h('button', { class: 'plain push', 'data-key': `more-${e.name}`, onclick: act(() => openCheck(last.id)) }, w.details)));
}

const overview = {
  build: (root) => root.append(h('div', { class: 'area' })),
  update(root) {
    const list = state.endpoints;
    const area = h('div', { class: 'area' });
    if (!list.length) {
      area.append(h('div', { class: 'empty' }, h('h2', null, w.emptyHead), h('p', null, w.emptyText), h('div', { class: 'row' },
        h('button', { class: 'main', onclick: act(toolsDialog) }, w.localMain), h('button', { disabled: !!state.config.error, onclick: () => endpointDialog() }, w.addEndpoint), h('button', { onclick: () => { location.hash = 'check'; } }, w.check))));
    } else {
      const n = (f) => list.filter((e) => e.last && f(e.last.verdict)).length;
      const ok = n((v) => v === 'match' || v === 'near');
      const bad = n((v) => v === 'mismatch');
      const able = list.filter((e) => e.key !== 'missing' && e.identify).map((e) => e.name);
      const busy = state.jobs.some((j) => ['queued', 'running'].includes(j.state));
      const stat = (tone, value, label) => h('div', { class: tone }, h('b', null, value), h('span', null, tone && icon(tone), label));
      area.append(
        h('div', { class: 'head' }, h('div', null, h('h2', null, w.overview), h('p', { class: 'small' }, w.overviewLead)),
          h('div', { class: 'row push' }, h('button', { 'data-key': 'tools', onclick: act(toolsDialog) }, w.localTools), h('button', { 'data-key': 'add', onclick: () => endpointDialog() }, w.addEndpoint), h('button', { class: 'main', 'data-key': 'all', disabled: busy || !able.length, onclick: act(async () => { await api('check', { names: able }); await poll(); }) }, w.testAll))),
        h('div', { class: 'stats' }, stat('', list.length, w.sEndpoints), stat('ok', ok, w.sOk), stat('bad', bad, w.sBad), stat('warn', list.length - ok - bad, w.sOther)),
        h('div', { class: 'cards' }, list.map(endpointCard)));
    }
    swap(root.querySelector('.area'), area);
  }
};

// ---------- add or edit an endpoint ----------

function endpointDialog(e = {}) {
  const editing = !!e.name && !e.fresh;
  const f = {
    base_url: h('input', { required: true, type: 'url', placeholder: 'https://relay.example.com/v1', value: e.base_url || '' }),
    api: select({}, PROTOCOLS, e.api || 'openai'),
    model: h('input', { required: true, list: 'models', placeholder: 'gpt-6.3-astra', value: e.model || '' }),
    name: h('input', { value: e.name || '' }),
    expect: h('input', { list: 'models', value: e.expect || '' }),
    reasoning_effort: select({}, efforts(), e.reasoning_effort || ''),
    api_key_env: h('input', { placeholder: 'CCFP_API_KEY', spellcheck: 'false', value: e.api_key_env || '' }),
    key: h('input', { type: 'password', autocomplete: 'off', value: e.pasted || '' })
  };
  const joins = h('input', { type: 'checkbox', checked: e.identify !== false });
  const d = openDialog(editing ? w.editEndpoint : w.newEndpoint, h('form', {
    onsubmit: async (event) => {
      event.preventDefault();
      try {
        await api('endpoint', { ...Object.fromEntries(Object.entries(f).map(([k, el]) => [k, el.value])), identify: joins.checked, original: editing ? e.name : undefined });
        d.close();
        await poll();
      } catch (err) {
        toast(err.message);
      }
    }
  }, h('div', { class: 'form' },
    field(w.baseUrl, f.base_url), h('div', { class: 'two' }, field(w.protocol, f.api), field(w.model, f.model)),
    h('div', { class: 'two' }, field(w.keyEnv, f.api_key_env, w.keyEnvHint), field(w.keyPaste, f.key, e.key === 'memory' ? w.keyKept : e.key_from ? w.toolKey(e.key_from) : w.keyPasteHint)),
    field(w.name, f.name, w.nameHint),
    h('details', { open: !!(e.expect || e.reasoning_effort) }, h('summary', null, w.more), h('div', { class: 'form' }, h('div', { class: 'two' }, field(w.expect, f.expect, w.expectHint), field(w.effort, f.reasoning_effort)), h('label', { class: 'check' }, joins, w.joins)))),
  h('div', { class: 'bottom' },
    editing && h('button', { type: 'button', class: 'plain danger', style: null, onclick: act(async () => {
      if (!confirm(w.confirmDelete(e.name))) return;
      await api('endpoint/delete', { name: e.name });
      d.close();
      await poll();
    }) }, w.remove),
    h('button', { class: 'main push' }, w.save))));
  loadModels();
}

// ---------- one check ----------

const manual = { mode: 'api', local: null, job: null, result: null, error: null, form: {}, which: '', set: null, replies: ['', '', ''], pasteModel: '' };

const modelHint = (input) => {
  const el = h('small');
  const show = async () => {
    const list = models || await loadModels();
    const id = input.value.trim().toLowerCase();
    if (!list || !id) el.textContent = '';
    else {
      const bare = id.replace(/^.*\//, '').replace(/-(\d)-(\d)(?=-|$)/, '-$1.$2');
      el.textContent = list.some((m) => [m.id, ...m.name.split('/')].some((x) => x.toLowerCase() === bare)) ? w.inLibrary : '';
    }
  };
  input.addEventListener('input', show);
  show();
  return el;
};

const check = {
  build(root) {
    const left = h('div', { class: 'card' });
    const right = h('div', { class: 'out' });
    const mode = (m) => h('button', { 'aria-pressed': String(manual.mode === m), onclick: () => { manual.mode = m; manual.result = null; manual.error = null; manual.job = null; render(); } }, m === 'api' ? w.byApi : w.byPaste);
    root.append(h('div', { class: 'head' }, h('div', null, h('h2', null, w.check), h('p', { class: 'small' }, manual.mode === 'api' ? w.checkLead : w.pasteLead))),
      h('div', { class: 'seg' }, mode('api'), mode('paste')), h('div', { class: 'bench' }, left, right));
    if (manual.mode === 'api') this.apiForm(left);
    else this.pasteForm(left);
    loadModels();
  },

  apiForm(box) {
    const v = manual.form;
    const keep = (k, el) => { el.addEventListener('input', () => { v[k] = el.value; }); return el; };
    if (!state.endpoints.some((e) => e.name === manual.which)) manual.which = '';
    const which = select({ onchange: () => { manual.which = which.value; render(); } }, [['', w.newOne], ...state.endpoints.map((e) => [e.name, `${e.name} · ${e.model}`])], manual.which);
    const rounds = select({ onchange: () => { v.rounds = rounds.value; } }, [3, 2, 1].map((n) => [String(n), w.roundsN(n)]), v.rounds);
    const anyway = h('input', { type: 'checkbox', checked: !!v.anyway, onchange: () => { v.anyway = anyway.checked; } });
    const known = state.endpoints.find((e) => e.name === manual.which);
    const model = keep('model', h('input', { required: true, list: 'models', placeholder: 'gpt-6.3-astra', value: v.model || '' }));
    const api_ = select({ onchange: () => { v.api = api_.value; } }, PROTOCOLS, v.api);
    const effort = select({ onchange: () => { v.reasoning_effort = effort.value; } }, efforts(), v.reasoning_effort || '');
    box.append(h('form', {
      class: 'form',
      onsubmit: async (event) => {
        event.preventDefault();
        manual.result = null;
        manual.error = null;
        manual.local = null;
        try {
          manual.job = (await api('check', known ? { names: [known.name], rounds: v.rounds } : { ...v, api: api_.value })).id;
          await poll();
        } catch (e) {
          manual.error = e.message;
          this.update(document.querySelector('main'));
        }
      }
    },
    state.endpoints.length > 0 && field(w.which, which),
    known
      ? h('div', { class: 'small' }, h('div', { class: 'mono' }, known.base_url), h('div', { class: 'mono' }, known.expect || known.model))
      : [field(w.baseUrl, keep('base_url', h('input', { required: true, type: 'url', placeholder: 'https://relay.example.com/v1', value: v.base_url || '' }))),
        field(w.protocol, api_), field(w.model, model, modelHint(model)),
        field(w.key, keep('key', h('input', { required: true, type: 'password', autocomplete: 'off', value: v.key || '' })), w.keyOnce)],
    h('details', { open: !!(v.expect || v.reasoning_effort || v.anyway) }, h('summary', null, w.more), h('div', { class: 'form' },
      !known && [field(w.expect, keep('expect', h('input', { list: 'models', value: v.expect || '' })), w.expectHint), field(w.effort, effort)],
      field(w.rounds, rounds), !known && h('label', { class: 'check' }, anyway, w.anyway))),
    h('button', { class: 'main go' }, w.start)));
  },

  pasteForm(box) {
    const form = h('div', { class: 'form' });
    box.append(form);
    const fill = () => {
      const model = h('input', { list: 'models', value: manual.pasteModel, oninput: () => { manual.pasteModel = model.value; } });
      form.replaceChildren(
        field(w.modelOptional, model, modelHint(model)),
        ...manual.set.map((c, i) => {
          const found = h('span', { class: 'muted small num push' });
          const area = h('textarea', { 'aria-label': `${w.reply(i + 1)}: ${w.pasteReply}`, placeholder: w.pasteReply, value: manual.replies[i], oninput: () => { manual.replies[i] = area.value; tell(); } });
          const tell = () => { found.textContent = w.found((area.value.match(/\d+/g) || []).filter((x) => x >= 1 && x <= 355).length, c.expected_count); };
          tell();
          return h('div', null, h('div', { class: 'row' }, h('b', null, w.prompt(i + 1)), h('button', { type: 'button', onclick: async (e) => { const b = e.currentTarget; try { await navigator.clipboard.writeText(c.prompt); b.textContent = w.copied; setTimeout(() => { b.textContent = w.copy; }, 1500); } catch { toast(c.prompt); } } }, w.copy), found),
            h('details', null, h('summary', null, `${c.prompt.slice(0, 26)}…`), h('p', { class: 'small' }, c.prompt)), area);
        }),
        h('div', { class: 'row' },
          h('button', { class: 'main', onclick: act(async () => {
            manual.error = null;
            manual.result = (await api('grade', { model: manual.pasteModel, replies: manual.set.map((c, i) => ({ ...c, answer: manual.replies[i] })) })).result;
            await poll();
            this.update(document.querySelector('main'));
          }) }, w.judge),
          h('button', { onclick: act(async () => { manual.set = null; manual.replies = ['', '', '']; await get(); }) }, w.newPrompts)));
    };
    const get = async () => {
      manual.set ||= (await api('challenges')).challenges;
      fill();
    };
    get().catch((e) => toast(e.message));
  },

  update(root) {
    const out = root.querySelector('.out');
    if (!out) return;
    const job = state.jobs.find((j) => j.id === manual.job);
    const item = job?.items[0];
    if (job && ['done', 'cancelled'].includes(job.state)) {
      manual.job = null;
      if (item.result) manual.result = item.result;
      else manual.error = job.state === 'cancelled' ? w.stopped : item.error;
    }
    const go = root.querySelector('.go');
    if (go) go.disabled = !!manual.job;
    const r = manual.result;
    const v = manual.form;
    const add = r && !manual.which && manual.mode === 'api' && r.api && !r.name
      && (manual.local ? h('button', { onclick: act(() => addTool(manual.local)) }, w.addThis) : h('button', { onclick: () => endpointDialog({ fresh: true, base_url: v.base_url, api: r.api.protocol, model: r.api.model, expect: v.expect, reasoning_effort: v.reasoning_effort, pasted: v.key }) }, w.addThis));
    swap(out, h('div', { class: 'out' }, manual.job && job ? h('div', { class: 'card' }, progressView(job, item))
      : r ? h('div', { class: 'card' }, resultView(r, [add]))
        : manual.error ? h('div', { class: 'notice' }, manual.error)
          : h('div', { class: 'empty' }, h('h2', null, w.resultHere), manual.mode === 'api' && h('p', null, w.resultHint))));
  }
};

// ---------- schedule ----------

const patrol = {
  build: (root) => root.append(h('div', { class: 'head' }, h('div', null, h('h2', null, w.patrol), h('p', { class: 'small' }, w.patrolLead))), h('div', { class: 'area' })),
  update(root) {
    const p = state.patrol;
    const perDay = Math.round((p.endpoints * 3 * 86400) / { '30m': 1800, '1h': 3600, '3h': 10800, '6h': 21600, '12h': 43200, '1d': 86400 }[p.every]);
    const set = (body) => act(async () => { await api('patrol', body()); await poll(); });
    const every = select({ 'data-key': 'every', 'aria-label': w.every, onchange: set(() => ({ every: every.value })) }, p.intervals.map((x) => [x, w.every_[x]]), p.every);
    const metric = (k, v) => h('div', null, h('dt', null, k), h('dd', null, v));
    const file = state.config.file.split(/[\\/]/).pop();
    swap(root.querySelector('.area'), h('div', { class: 'area stack' },
      h('div', { class: 'card stack' },
        h('div', { class: 'row' }, h('div', { class: 'switch' }, h('button', { role: 'switch', 'aria-checked': String(p.on), 'aria-label': w.patrolOn, 'data-key': 'switch', disabled: !p.on && !p.endpoints, onclick: set(() => ({ on: !p.on })) }, h('i')), h('b', null, p.on ? w.on : w.off)),
          h('label', { class: 'row push' }, w.every, h('span', null, every))),
        h('dl', { class: 'metrics' }, metric(w.next, p.on && p.next_at ? (Date.parse(p.next_at) <= Date.now() + 5000 ? w.soon : when(p.next_at)) : '-'), metric(w.last, p.last_at ? when(p.last_at) : w.none), metric(w.perDay, p.endpoints ? w.atLeast(perDay) : '-')),
        h('p', { class: 'small muted' }, w.patrolNote, ' ', h('code', null, `ccfp identify --config ${file} --every ${p.every}`))),
      h('section', null, h('h3', null, w.patrolWho),
        state.endpoints.length ? h('div', { class: 'table' }, h('table', null, h('thead', null, h('tr', null, [w.endpoint, w.model, w.keyFrom, ''].map((x) => h('th', null, x)))), h('tbody', null, state.endpoints.map((e) => h('tr', null,
          h('td', { class: 'wrap' }, e.name), h('td', { class: 'mono' }, e.expect || e.model),
          h('td', null, e.key === 'memory' ? w.inMemory : e.key_from ? w.fromTool(e.key_from) : [w.fromEnv, ' ', h('code', null, e.api_key_env || 'CCFP_API_KEY')]),
          h('td', null, !e.identify ? h('span', { class: 'pill' }, icon('none'), w.noPart) : e.key === 'missing' ? h('span', { class: 'pill warn', 'data-tip': noKeyTip(e) }, icon('note'), w.noKey) : h('span', { class: 'pill ok' }, icon('ok'), w.takesPart))))))) : h('p', { class: 'muted' }, w.emptyHead)),
      h('section', null, h('h3', null, w.pushTo), state.notify.length
        ? h('div', { class: 'table' }, h('table', null, h('tbody', null, state.notify.map((s) => h('tr', null, h('td', null, h('code', null, s.env)), h('td', null, s.type || '-'), h('td', { class: 'wrap' }, s.error ? [h('span', { class: 'pill warn' }, icon('note'), w.pushMissing), ' ', h('span', { class: 'small muted' }, s.error[lang])] : h('span', { class: 'pill ok' }, icon('ok'), w.pushReady)))))))
        : h('p', { class: 'small muted' }, w.pushNone, ' ', h('code', null, '"notify": ["CCFP_WEBHOOK_URL"]')))));
  }
};

// ---------- history ----------

const past = { name: '', verdict: '', list: [], total: 0, names: [], seen: -1 };
const records = {
  build(root) {
    past.seen = -1;
    root.append(h('div', { class: 'head' }, h('div', null, h('h2', null, w.history), h('p', { class: 'small' }, w.saved(state.out_dir)))), h('div', { class: 'filters' }), h('div', { class: 'area' }, h('span', { class: 'spin block', role: 'status' })));
  },
  async load(root, more = false) {
    const q = new URLSearchParams({ name: past.name, verdict: past.verdict, offset: more ? past.list.length : 0 });
    const r = await api(`history?${q}`);
    Object.assign(past, { list: more ? [...past.list, ...r.records] : r.records, total: r.total, names: r.names });
    const pick = (key, options, label) => {
      const s = select({ 'aria-label': label, 'data-key': `f-${key}`, onchange: act(async () => { past[key] = s.value; await this.load(root); }) }, options, past[key]);
      return s;
    };
    swap(root.querySelector('.filters'), h('div', { class: 'filters' }, pick('name', [['', w.allEndpoints], ...past.names.map((n) => [n, n]), ['-', w.unnamed]], w.endpoint), pick('verdict', [['', w.allVerdicts], ...Object.entries(w.verdicts)], w.verdict), h('span', { class: 'muted small push' }, w.total(past.total))));
    swap(root.querySelector('.area'), h('div', { class: 'area stack' }, past.list.length
      ? [h('div', { class: 'table' }, h('table', null, h('thead', null, h('tr', null, [w.time, w.endpoint, w.ordered, w.verdict, w.closest, w.confidence, w.requests, w.output, w.from, ''].map((x) => h('th', null, x)))),
        h('tbody', null, past.list.map((x) => {
          const tone = toneOf(x.verdict, x.evidence);
          const open = act(() => openCheck(x.id));
          return h('tr', { class: x.id && 'link', onclick: x.id && (() => open()) },
            h('td', { class: 'num', 'data-tip': fullTime(x.at) }, clock(x.at)), h('td', null, x.name || '-'), h('td', { class: 'mono' }, x.expect || x.model || '-'),
            h('td', null, h('span', { class: `pill ${tone}` }, icon(tone), w.verdicts[x.verdict] || x.verdict)), h('td', { class: 'mono' }, x.suspect?.name || x.top?.name || '-'), h('td', { class: 'num' }, percent(x.top?.p)),
            h('td', { class: 'num' }, x.origin === 'paste' ? '-' : count(x.usage?.requests)), h('td', { class: 'num' }, count(x.usage?.output)), h('td', { class: 'muted' }, w.origin[x.origin] || x.origin),
            h('td', null, x.id && h('button', { class: 'plain', 'data-key': `h-${x.id}`, onclick: (e) => { e.stopPropagation(); open(e); } }, w.details)));
        })))), past.list.length < past.total && h('div', null, h('button', { onclick: act(() => this.load(root, true)) }, w.loadMore))]
      : h('div', { class: 'empty' }, past.name || past.verdict ? w.noHits : w.noHistory)));
  },
  update(root) {
    if (past.seen === state.checks || past.list.length > 50) return;
    past.seen = state.checks;
    this.load(root).catch((e) => toast(e.message));
  }
};

// ---------- frame ----------

const PAGES = { overview, check, patrol, history: records };
let state = null;
let shown = '';
let trouble = null;

// Replace part of the page, but leave the keyboard where it was.
function swap(old, next) {
  const key = old.contains(document.activeElement) ? document.activeElement.getAttribute('data-key') : null;
  old.replaceWith(next);
  if (key) [...next.querySelectorAll('[data-key]')].find((x) => x.getAttribute('data-key') === key)?.focus();
}

const page = () => (PAGES[location.hash.slice(1)] ? location.hash.slice(1) : 'overview');
const theme = () => document.documentElement.dataset.theme;
const setTheme = (t) => { document.documentElement.dataset.theme = t; };
setTheme(store.get('theme') || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));

function libraryNote() {
  const l = state.library;
  return h('span', { class: 'lib muted small', 'data-tip': l.status === 'error' ? l.error : null }, l.status === 'ready' ? w.library(l.count, l.built_at.slice(0, 10)) : l.status === 'loading' ? w.libLoading : w.libError);
}

function render() {
  const app = document.getElementById('app');
  document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en';
  if (!state) {
    app.replaceChildren(trouble ? h('main', null, h('div', { class: 'empty' }, h('h2', null, trouble.status === 401 ? w.expired : 'ccfp ui'), h('p', null, trouble.status === 401 ? w.expiredText : trouble.message))) : '');
    return;
  }
  const at = page();
  document.title = `${w[at]} · ccfp`;
  const main = h('main');
  app.replaceChildren(
    h('header', null, h('div', null,
      h('span', { class: 'brand' }, svg('0 0 26 22', ['path', { d: 'M0 0h3v22H0zM5 0h1v22H5zM8 0h4v22H8zM14 0h1v22h-1zM17 0h2v22h-2zM22 0h1v22h-1zM25 0h1v22h-1z' }]), 'ccfp'),
      h('nav', null, Object.keys(PAGES).map((p) => h('a', { href: `#${p}`, 'aria-current': p === at ? 'page' : null }, w[p]))),
      h('div', { class: 'tools' }, libraryNote(),
        h('button', { class: 'plain', onclick: () => { lang = lang === 'zh' ? 'en' : 'zh'; w = WORDS[lang]; store.set('lang', lang); render(); } }, w.lang),
        h('button', { class: 'plain', 'aria-label': w.theme, 'data-tip': w.theme, onclick: () => { setTheme(theme() === 'dark' ? 'light' : 'dark'); store.set('theme', theme()); } }, '◐')))),
    h('datalist', { id: 'models' }, (models || []).map((m) => h('option', { value: m.name.split('/')[0] }))),
    main);
  main.append(h('div', { class: 'alerts' }));
  PAGES[at].build(main);
  shown = '';
  refresh();
}

function refresh() {
  const main = document.querySelector('main');
  const text = JSON.stringify([state, trouble?.message]);
  if (text === shown || !state) return;
  shown = text;
  const alerts = main.querySelector('.alerts');
  alerts.replaceChildren(...[
    trouble && h('div', { class: 'notice bad', role: 'alert' }, trouble.status === 401 ? `${w.expired} ${w.expiredText}` : trouble.message),
    state.config.error && h('div', { class: 'notice bad', role: 'alert' }, `${w.configBad} ${state.config.error}`),
    state.library.status === 'error' && h('div', { class: 'notice' }, state.library.error.split(' / ')[lang === 'zh' ? 0 : 1] || state.library.error)
  ].filter(Boolean));
  document.querySelector('.lib').replaceWith(libraryNote());
  PAGES[page()].update(main);
}

let timer = null;
let polling = null;
async function poll(fresh = true) {
  clearTimeout(timer);
  if (fresh && polling) await polling; // that answer may be older than what was just changed
  polling ||= (async () => {
    const first = !state;
    try {
      const next = await api('state');
      if (first && !store.get('lang') && WORDS[next.lang]) {
        lang = next.lang;
        w = WORDS[lang];
      }
      state = next;
      trouble = null;
    } catch (e) {
      trouble = e;
    }
    if (first) render();
    else refresh();
  })().finally(() => { polling = null; });
  await polling;
  const busy = state?.jobs.some((j) => ['queued', 'running'].includes(j.state)) || state?.library.status === 'loading';
  clearTimeout(timer);
  if (trouble?.status !== 401) timer = setTimeout(() => poll(false), busy ? 700 : document.hidden ? 30000 : 4000);
}

addEventListener('hashchange', render);
document.addEventListener('visibilitychange', () => { if (!document.hidden) poll(); });

const tip = document.getElementById('tip');
function showTip(e) {
  const el = e.target.closest?.('[data-tip]');
  tip.hidden = !el;
  if (!el) return;
  tip.textContent = el.getAttribute('data-tip');
  const host = el.closest('dialog') || document.body;
  if (tip.parentNode !== host) host.append(tip); // a modal dialog covers everything outside it
  const box = el.getBoundingClientRect();
  const { width, height } = tip.getBoundingClientRect();
  tip.style.left = `${Math.max(6, Math.min(innerWidth - width - 6, box.left + box.width / 2 - width / 2))}px`;
  tip.style.top = `${box.top - height - 7 > 0 ? box.top - height - 7 : box.bottom + 7}px`;
}
document.addEventListener('pointerover', showTip);
document.addEventListener('focusin', showTip);
document.addEventListener('scroll', () => { tip.hidden = true; }, true);

poll();
