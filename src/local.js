import fs from 'fs';
import os from 'os';
import path from 'path';
import { loadDataset } from './init.js';
import { parseToml } from './toml.js';

// Which endpoint do the coding tools on this computer use right now? Claude Code, Codex and Gemini CLI keep the address,
// the model and often the key in their own user settings, so a relay can be checked without copying anything by hand.
//
// - Only user-level settings are read. A settings file inside a project may come from somebody else and could point the key
//   at another server.
// - Only API keys are used, never the sign-in tokens of a Claude, ChatGPT or Google account.
// - A key goes to the address it is stored with and nowhere else, and it is never written to a file or shown.

export const TOOLS = { 'claude-code': 'Claude Code', codex: 'Codex', 'gemini-cli': 'Gemini CLI' };

const say = (zh, en) => ({ zh, en });
const on = (v) => v != null && !['', '0', 'false'].includes(String(v).trim().toLowerCase());
const clean = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);

function readText(file) {
  try {
    return fs.readFileSync(file, 'utf-8').replace(/^\uFEFF/, '');
  } catch (e) {
    if (e.code === 'ENOENT' || e.code === 'ENOTDIR') return null;
    throw e;
  }
}
function read(file, parse, seen) {
  const text = readText(file);
  if (text == null) return {};
  seen.push(file);
  try {
    const v = parse(text);
    return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
  } catch (e) {
    // only the position: a parser message may quote the line, and the line may be the key
    const at = String(e.message).match(/line \d+|position \d+/)?.[0];
    throw Object.assign(new Error('unreadable'), { say: say(`设置文件格式有误：${file}${at ? `（${at}）` : ''}`, `cannot read the settings file ${file}${at ? ` (${at})` : ''}`) });
  }
}

// KEY=value lines, as dotenv reads them
function parseEnv(text) {
  const out = {};
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!m) continue;
    const quoted = m[2].match(/^(["'])(.*)\1(?:\s+#.*)?$/);
    out[m[1]] = quoted ? quoted[2] : m[2].replace(/\s+#.*$/, '');
  }
  return out;
}

// "opus" → claude-opus-5-6: the newest version in the identity table, unless the user has mapped the alias to an id.
export function newestClaude(family, dataset = loadDataset()) {
  const versions = dataset.identities.map((x) => x.label.match(new RegExp(`^Claude ${family} (\\d+(?:\\.\\d+)?)$`, 'i'))?.[1]).filter(Boolean);
  const best = versions.sort((a, b) => Number(b) - Number(a))[0];
  return best ? `claude-${family}-${best.replace('.', '-')}` : null;
}

function claudeModel(wanted, env) {
  const name = (wanted || 'opus').replace(/\[[^\]]*\]$/, '');
  const alias = { default: 'opus', best: 'opus', opusplan: 'opus' }[name.toLowerCase()] || name.toLowerCase();
  if (!['opus', 'sonnet', 'haiku', 'fable'].includes(alias)) return { model: name };
  const mapped = clean(env[`ANTHROPIC_DEFAULT_${alias.toUpperCase()}_MODEL`]);
  if (mapped) return { model: mapped.replace(/\[[^\]]*\]$/, '') };
  const model = newestClaude(alias);
  return { model, model_note: wanted ? say(`设置里写的是 ${wanted}，按最新的 ${model} 算`, `the settings say ${wanted}; taken as the newest one, ${model}`) : say(`设置里没写型号，按 ${model} 算`, `the settings name no model; taken as ${model}`) };
}

const LOGIN = {
  'claude-code': say('用的是 Claude 账号登录，没有 API key，测不了。聊天网页可以靠贴回复来测：ccfp ui 的“手动检测”，或 ccfp identify --sheet。', 'signed in with a Claude account, so there is no API key to check with. The chat app can be checked with pasted replies: "Check" in ccfp ui, or ccfp identify --sheet.'),
  codex: say('用的是 ChatGPT 账号登录，没有 API key，测不了。聊天网页可以靠贴回复来测：ccfp ui 的“手动检测”，或 ccfp identify --sheet。', 'signed in with a ChatGPT account, so there is no API key to check with. The chat app can be checked with pasted replies: "Check" in ccfp ui, or ccfp identify --sheet.'),
  'gemini-cli': say('用的是 Google 账号登录，没有 API key，测不了。', 'signed in with a Google account, so there is no API key to check with.')
};
const NO_KEY = say('设置里找不到 API key。', 'no API key in the settings.');

function claudeCode({ env, home, seen }) {
  const dir = clean(env.CLAUDE_CONFIG_DIR) || path.join(home, '.claude');
  const settings = read(path.join(dir, 'settings.json'), JSON.parse, seen);
  // Claude Code writes the "env" block over the variables of the shell
  const vars = { ...env, ...Object.fromEntries(Object.entries(settings.env || {}).map(([k, v]) => [k, String(v ?? '')])) };
  const base = clean(vars.ANTHROPIC_BASE_URL);
  const bearer = clean(vars.ANTHROPIC_AUTH_TOKEN);
  const key = bearer || clean(vars.ANTHROPIC_API_KEY);
  if (!seen.length && !base && !key) return null;
  const cloud = ['BEDROCK', 'MANTLE', 'VERTEX', 'FOUNDRY'].find((x) => on(vars[`CLAUDE_CODE_USE_${x}`]));
  const found = {
    base_url: base || 'https://api.anthropic.com',
    api: 'anthropic',
    auth: bearer ? 'bearer' : null,
    key,
    ...claudeModel(clean(vars.ANTHROPIC_MODEL) || clean(settings.model) || clean(vars.ANTHROPIC_DEFAULT_MODEL), vars)
  };
  if (cloud) return { ...found, key: null, problem: say(`走的是云厂商（${cloud}），不支持。`, `uses a cloud provider (${cloud}), which is not supported.`) };
  if (!key && settings.apiKeyHelper) return { ...found, problem: say('key 由 apiKeyHelper 脚本给出，ccfp 不会运行别的脚本。把 key 放进环境变量再测。', 'the key comes from an apiKeyHelper script, which ccfp does not run. Put the key into an environment variable instead.') };
  if (!key) return { ...found, problem: base ? NO_KEY : LOGIN['claude-code'] };
  return found;
}

function codex({ env, home, seen }) {
  const dir = clean(env.CODEX_HOME) || path.join(home, '.codex');
  const config = read(path.join(dir, 'config.toml'), parseToml, seen);
  const auth = read(path.join(dir, 'auth.json'), JSON.parse, seen);
  if (!seen.length) return null;
  const chosen = { ...config, ...(config.profiles?.[config.profile] || {}) };
  const id = clean(chosen.model_provider) || 'openai';
  const own = config.model_providers?.[id];
  const p = own && typeof own === 'object' ? own : {};
  const base = clean(p.base_url) || (id === 'openai' ? clean(config.openai_base_url) || 'https://api.openai.com/v1' : null);
  const api = p.wire_api === 'chat' ? 'openai' : 'responses';
  const tail = api === 'openai' ? '/chat/completions' : '/responses';
  const trimmed = base?.replace(/\/+$/, '');
  const stored = clean(auth.OPENAI_API_KEY);
  const found = {
    // Codex adds only "/responses" to the address, while ccfp would add "/v1" where the version is missing
    base_url: trimmed && !/\/v\d+$/.test(trimmed) && !trimmed.endsWith(tail) ? trimmed + tail : trimmed,
    api,
    key: clean(p.env_key ? env[p.env_key] : null) || clean(p.experimental_bearer_token) || (id === 'openai' || p.requires_openai_auth === true ? stored : null),
    model: clean(chosen.model),
    model_note: clean(chosen.model) ? null : say('设置里没写型号，要自己填。', 'the settings name no model: enter it yourself.')
  };
  if (!base) return { ...found, key: null, problem: say(`用的是 ${id}，设置里没有它的接口地址，不支持。`, `uses the provider ${id}, and the settings hold no address for it: not supported.`) };
  if (found.key) return found;
  if (p.auth || p.gateway_oauth || p.aws) return { ...found, problem: say('key 由别的程序给出，ccfp 不会去运行。把 key 放进环境变量再测。', 'the key comes from another program, which ccfp does not run. Put the key into an environment variable instead.') };
  if (p.env_key) return { ...found, problem: say(`key 在环境变量 ${p.env_key} 里，但这个窗口读不到它的值。`, `the key is in the environment variable ${p.env_key}, which is empty in this window.`) };
  return { ...found, problem: id === 'openai' && auth.tokens ? LOGIN.codex : NO_KEY };
}

function geminiCli({ env, home, seen }) {
  const root = clean(env.GEMINI_CLI_HOME) || home;
  const settings = read(path.join(root, '.gemini', 'settings.json'), (t) => JSON.parse(t.replace(/^\s*\/\/.*$/gm, '')), seen);
  let vars = read(path.join(root, '.gemini', '.env'), parseEnv, seen);
  if (!Object.keys(vars).length) vars = Object.fromEntries(Object.entries(read(path.join(root, '.env'), parseEnv, [])).filter(([k]) => /^(GEMINI|GOOGLE)_/.test(k)));
  vars = { ...vars, ...env }; // a variable of the shell wins over the .env file
  const base = clean(vars.GOOGLE_GEMINI_BASE_URL);
  const key = clean(vars.GEMINI_API_KEY);
  if (!seen.length && !base && !key) return null;
  const model = clean(vars.GEMINI_MODEL) || clean(settings.model?.name);
  const found = { base_url: base || 'https://generativelanguage.googleapis.com', api: 'gemini', key, model, model_note: model ? null : say('设置里没写型号，要自己填。', 'the settings name no model: enter it yourself.') };
  const type = settings.security?.auth?.selectedType || '';
  if (/^(?:oauth|login)/.test(type)) return { ...found, key: null, problem: LOGIN['gemini-cli'] };
  if (/vertex|cloud-shell|compute/.test(type)) return { ...found, key: null, problem: say('走的是 Google 云，不支持。', 'uses Google Cloud, which is not supported.') };
  return key ? found : { ...found, problem: NO_KEY };
}

const READERS = { 'claude-code': claudeCode, codex, 'gemini-cli': geminiCli };

// null when the tool is not set up here. `key` is hidden from JSON and from console output.
export function findTool(tool, { env = process.env, home = os.homedir() } = {}) {
  const seen = [];
  let found;
  try {
    found = READERS[tool]({ env, home, seen });
  } catch (e) {
    if (!e.say && !e.code) throw e;
    found = { problem: e.say || say(`设置文件读不了（${e.code}）`, `the settings cannot be read (${e.code})`) };
  }
  if (!found) return null;
  const { key = null, ...rest } = found;
  if (rest.base_url && !/^https?:\/\/[^/@?#]+/i.test(rest.base_url)) rest.problem = say('设置里的接口地址不是 http(s) 网址。', 'the address in the settings is not an http(s) URL.');
  const out = { tool, label: TOOLS[tool], base_url: null, api: null, auth: null, model: null, model_note: null, problem: null, ...rest, files: seen };
  out.ready = !!key && !out.problem;
  return Object.defineProperty(out, 'key', { value: out.ready ? key : null, enumerable: false });
}

export const findTools = (options) => Object.keys(TOOLS).map((t) => findTool(t, options)).filter(Boolean);

const plain = (url) => String(url || '').trim().replace(/\/+$/, '').toLowerCase();

// The key of an endpoint with "key_from": only while the tool still uses that very address.
export function keyFromTool(tool, baseUrl, options) {
  if (!Object.hasOwn(TOOLS, String(tool))) return { error: say(`key_from 只能是 ${Object.keys(TOOLS).join('、')}`, `key_from must be one of ${Object.keys(TOOLS).join(', ')}`) };
  const found = findTool(tool, options);
  if (!found) return { error: say(`这台电脑上没找到 ${TOOLS[tool]} 的设置。`, `no settings of ${TOOLS[tool]} on this computer.`) };
  if (plain(found.base_url) !== plain(baseUrl)) return { error: say(`${TOOLS[tool]} 现在用的不是这个地址了，它的 key 不会发到这里。`, `${TOOLS[tool]} uses another address now, so its key is not sent to this one.`) };
  if (!found.ready) return { error: say(`${TOOLS[tool]}：${found.problem.zh}`, `${TOOLS[tool]}: ${found.problem.en}`) };
  return { key: found.key, auth: found.auth };
}
