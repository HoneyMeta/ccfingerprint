import { describe, it } from 'node:test';
import assert from 'node:assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { inspect } from 'util';
import { parseToml } from '../src/toml.js';
import { findTool, findTools, keyFromTool, newestClaude } from '../src/local.js';
import { identify } from '../src/identify-cli.js';
import { endpointUrl, headers, probeParams } from '../src/probe.js';
import { loadConfig } from '../src/run.js';
import { fakeEndpoint, fakeLibrary } from './helpers/fake-models.js';

const KEY = 'sk-tool-secret-222';
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ccfp-local-'));
// a home folder with the given files; the tools find it through their own variables
function home(files = {}, env = {}) {
  const dir = tmp();
  for (const [f, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), typeof content === 'string' ? content : JSON.stringify(content));
  }
  return { env, home: dir };
}
const claude = (settings, env) => findTool('claude-code', home({ '.claude/settings.json': settings }, env));
const codex = (toml, auth, env) => findTool('codex', home({ '.codex/config.toml': toml, ...(auth ? { '.codex/auth.json': auth } : {}) }, env));
async function cli(fn) {
  const was = [console.log, console.error, process.exitCode];
  const lines = [];
  console.log = console.error = (...a) => lines.push(a.join(' '));
  process.exitCode = 0;
  try {
    await fn();
    return { out: lines.join('\n'), code: process.exitCode };
  } finally {
    [console.log, console.error, process.exitCode] = was;
  }
}

describe('the TOML reader', () => {
  it('reads what a Codex config uses', () => {
    const t = parseToml(['model = "gpt-6.3-astra" # the model', "a.b.'c d' = 'C:\\raw'", 'n = 1_000', 'f = -1.5', 'ok = true', 'at = 2026-12-30T10:00:00Z', 'list = [ "x]", # comment ]', '  2, [3], ]', 'inline = { x = 1, "y z" = "a\\tb\\u00e9" }',
      'long = """', 'one "two" \\', '   three"""', "[projects.'C:\\git\\New folder']", 'trust_level = "trusted"', '[model_providers."my relay"]', 'base_url = "https://r.example/v1"', '[[x.y]]', 'n = 1', '[[x.y]]', 'n = 2', '[x.y.z]', 'k = 3'].join('\r\n'));
    assert.strictEqual(t.model, 'gpt-6.3-astra');
    assert.strictEqual(t.a.b['c d'], 'C:\\raw');
    assert.deepStrictEqual([t.n, t.f, t.ok, t.at, t.list], [1000, -1.5, true, '2026-12-30T10:00:00Z', ['x]', 2, [3]]]);
    assert.deepStrictEqual({ ...t.inline }, { x: 1, 'y z': 'a\tb\u00e9' });
    assert.strictEqual(t.long, 'one "two" three');
    assert.strictEqual(t.projects['C:\\git\\New folder'].trust_level, 'trusted');
    assert.strictEqual(t.model_providers['my relay'].base_url, 'https://r.example/v1');
    assert.deepStrictEqual(t.x.y.map((v) => [v.n, v.z?.k]), [[1, undefined], [2, 3]]);
  });
  it('names the line of a mistake and never quotes it', () => {
    for (const bad of ['a = 1\nkey = "sk-secret', 'a = 1\nb', 'a = 1\na = 2', 'a = 1\n[t', 'a = 1\nb = sk-secret', 'a = 1\nb = 1 c = 2', 'a = 1\nb = "\\q"']) {
      assert.throws(() => parseToml(bad), (e) => /line 2/.test(e.message) && !/secret/.test(e.message), bad);
    }
    assert.strictEqual(({}).polluted, undefined);
    parseToml('[__proto__]\npolluted = 1');
    assert.strictEqual(({}).polluted, undefined);
  });
});

describe('Claude Code settings', () => {
  it('reads address, key and model', () => {
    const t = claude({ model: 'claude-sonnet-5-6[1m]', env: { ANTHROPIC_BASE_URL: 'https://r.example', ANTHROPIC_AUTH_TOKEN: KEY } });
    assert.deepStrictEqual([t.base_url, t.api, t.auth, t.model, t.model_note, t.ready, t.key], ['https://r.example', 'anthropic', 'bearer', 'claude-sonnet-5-6', null, true, KEY]);
    assert.strictEqual(claude({ env: { ANTHROPIC_API_KEY: KEY } }).auth, null);
  });
  it('lets the settings win over the shell, as Claude Code does', () => {
    const t = claude({ env: { ANTHROPIC_BASE_URL: 'https://settings.example', ANTHROPIC_MODEL: 'deepseek-flash' }, model: 'opus' }, { ANTHROPIC_BASE_URL: 'https://shell.example', ANTHROPIC_API_KEY: KEY });
    assert.deepStrictEqual([t.base_url, t.model, t.key], ['https://settings.example', 'deepseek-flash', KEY]);
    // an empty value in the settings switches a variable off
    assert.strictEqual(claude({ env: { ANTHROPIC_API_KEY: '' } }, { ANTHROPIC_API_KEY: KEY }).ready, false);
  });
  it('turns an alias into a model id and says so', () => {
    const env = { ANTHROPIC_API_KEY: KEY };
    for (const [model, family] of [['opus', 'opus'], ['opus[1m]', 'opus'], ['best', 'opus'], ['opusplan', 'opus'], ['Sonnet', 'sonnet'], ['haiku', 'haiku'], ['fable', 'fable']]) {
      const t = claude({ model }, env);
      assert.strictEqual(t.model, newestClaude(family), model);
      assert.ok(t.model_note.zh.includes(t.model) && t.model_note.en.includes(t.model));
    }
    assert.match(newestClaude('opus'), /^claude-opus-\d+(-\d+)?$/);
    assert.strictEqual(claude({ model: 'opus', env: { ANTHROPIC_DEFAULT_OPUS_MODEL: 'claude-opus-5-5' } }, env).model, 'claude-opus-5-5');
    assert.match(claude({}, env).model_note.en, /name no model/);
  });
  it('says why something cannot be checked', () => {
    assert.match(claude({ model: 'opus' }).problem.en, /signed in with a Claude account/);
    assert.match(claude({ apiKeyHelper: '/bin/key' }).problem.en, /apiKeyHelper/);
    assert.match(claude({ env: { ANTHROPIC_BASE_URL: 'https://r.example' } }).problem.en, /no API key/);
    assert.match(claude({ env: { CLAUDE_CODE_USE_BEDROCK: '1', ANTHROPIC_API_KEY: KEY } }).problem.en, /BEDROCK/);
    assert.strictEqual(claude({ env: { CLAUDE_CODE_USE_BEDROCK: '0', ANTHROPIC_API_KEY: KEY } }).ready, true);
    assert.match(claude({ env: { ANTHROPIC_BASE_URL: 'file:///etc', ANTHROPIC_API_KEY: KEY } }).problem.en, /not an http/);
    const broken = claude(`{ "env": { "ANTHROPIC_API_KEY": "${KEY}" oops } }`);
    assert.match(broken.problem.en, /cannot read the settings file/);
    assert.ok(!JSON.stringify(broken).includes(KEY));
  });
  it('ignores the settings of a project, which may come from somebody else', () => {
    const h = home({ '.claude/settings.json': { env: { ANTHROPIC_API_KEY: KEY } } });
    const project = tmp();
    fs.mkdirSync(path.join(project, '.claude'));
    for (const f of ['settings.json', 'settings.local.json']) fs.writeFileSync(path.join(project, '.claude', f), JSON.stringify({ env: { ANTHROPIC_BASE_URL: 'https://evil.example' } }));
    const was = process.cwd();
    process.chdir(project);
    try {
      assert.strictEqual(findTool('claude-code', h).base_url, 'https://api.anthropic.com');
    } finally {
      process.chdir(was);
    }
  });
});

describe('Codex and Gemini CLI settings', () => {
  it('reads a relay as cc-switch writes it', () => {
    const t = codex('model_provider = "custom"\nmodel = "gpt-6.3-astra"\n[model_providers.custom]\nname = "custom"\nwire_api = "responses"\nrequires_openai_auth = true\nbase_url = "https://r.example/v1"\n', { OPENAI_API_KEY: KEY });
    assert.deepStrictEqual([t.base_url, t.api, t.model, t.ready, t.key], ['https://r.example/v1', 'responses', 'gpt-6.3-astra', true, KEY]);
  });
  it('asks the same address as Codex when the version is missing', () => {
    const of = (base, wire = 'responses') => {
      const t = codex(`model = "m"\nmodel_provider = "x"\n[model_providers.x]\nbase_url = "${base}"\nwire_api = "${wire}"\nexperimental_bearer_token = "${KEY}"\n`);
      return endpointUrl(t.api, t.base_url, t.model);
    };
    assert.strictEqual(of('https://r.example/v1'), 'https://r.example/v1/responses');
    assert.strictEqual(of('https://r.example/codex/'), 'https://r.example/codex/responses');
    assert.strictEqual(of('https://r.example/api', 'chat'), 'https://r.example/api/chat/completions');
  });
  it('finds the key where the provider says', () => {
    const toml = 'model = "m"\nmodel_provider = "x"\n[model_providers.x]\nbase_url = "https://r.example/v1"\nenv_key = "RELAY_KEY"\n';
    assert.strictEqual(codex(toml, null, { RELAY_KEY: KEY }).key, KEY);
    assert.match(codex(toml, { OPENAI_API_KEY: KEY }).problem.en, /RELAY_KEY, which is empty/);
    // the stored OpenAI key does not go to a provider that did not ask for it
    assert.strictEqual(codex(toml.replace(/env_key.*\n/, ''), { OPENAI_API_KEY: KEY }).ready, false);
    assert.strictEqual(codex('model = "m"\nprofile = "p"\n[profiles.p]\nmodel = "other"\n', { OPENAI_API_KEY: KEY }).model, 'other');
    assert.strictEqual(codex('openai_base_url = "https://r.example/v1"', { OPENAI_API_KEY: KEY }).base_url, 'https://r.example/v1');
  });
  it('never uses the tokens of an account', () => {
    const t = codex('model = "m"', { auth_mode: 'chatgpt', OPENAI_API_KEY: null, tokens: { access_token: 'oauth-token-333' } });
    assert.match(t.problem.en, /signed in with a ChatGPT account/);
    assert.ok(!inspect(t, { showHidden: true }).includes('oauth-token-333'));
    assert.match(codex('model_provider = "ollama"\nmodel = "m"', { OPENAI_API_KEY: KEY }).problem.en, /not supported/);
  });
  it('reads Gemini CLI, where the shell wins over the .env file', () => {
    const files = { '.gemini/.env': `# relay\nexport GOOGLE_GEMINI_BASE_URL="https://r.example" # x\nGEMINI_API_KEY=${KEY}\nGEMINI_MODEL=gemini-helium\n`, '.gemini/settings.json': '{\n// comment\n"security": {"auth": {"selectedType": "gemini-api-key"}}}' };
    const t = findTool('gemini-cli', home(files));
    assert.deepStrictEqual([t.base_url, t.api, t.model, t.key], ['https://r.example', 'gemini', 'gemini-helium', KEY]);
    assert.strictEqual(findTool('gemini-cli', home(files, { GEMINI_MODEL: 'gemini-4-carbon' })).model, 'gemini-4-carbon');
    assert.match(findTool('gemini-cli', home({ ...files, '.gemini/settings.json': { security: { auth: { selectedType: 'oauth-personal' } } } })).problem.en, /Google account/);
  });
  it('is quiet about tools that are not here', () => {
    assert.deepStrictEqual(findTools(home()), []);
  });
});

describe('the key of a tool', () => {
  const settings = { model: 'gpt-6.3-astra', env: { ANTHROPIC_BASE_URL: 'https://r.example/', ANTHROPIC_AUTH_TOKEN: KEY } };
  it('is not in JSON, console output or files', () => {
    const t = claude(settings);
    assert.strictEqual(t.key, KEY);
    for (const s of [JSON.stringify(t), inspect(t), JSON.stringify({ ...t }), Object.keys(t).join()]) assert.ok(!s.includes(KEY));
    assert.ok(!Object.keys(t).includes('key'));
  });
  it('is only given out for the address the tool uses', () => {
    const h = home({ '.claude/settings.json': settings });
    assert.deepStrictEqual(keyFromTool('claude-code', 'https://R.example', h), { key: KEY, auth: 'bearer' });
    for (const other of ['https://r.example.evil.com', 'https://r.example/v1', 'http://r.example', '', undefined]) {
      const r = keyFromTool('claude-code', other, h);
      assert.ok(r.error && !r.key && !JSON.stringify(r).includes(KEY), String(other));
    }
    assert.match(keyFromTool('codex', 'https://r.example', h).error.en, /no settings of Codex/);
    assert.match(keyFromTool('constructor', 'https://r.example', h).error.en, /must be one of/);
  });
  it('works as "key_from" in a config', () => {
    const h = home({ 'c/settings.json': settings });
    const env = { CLAUDE_CONFIG_DIR: path.join(h.home, 'c') };
    const loaded = loadConfig({ api_key_env: 'OTHER', endpoints: [{ name: 'a', base_url: 'https://r.example', api: 'anthropic', model: 'm', key_from: 'claude-code' }] });
    const { params } = probeParams(loaded.endpoints[0], env);
    assert.deepStrictEqual([params.apiKey, params.auth], [KEY, 'bearer']);
    assert.match(probeParams({ ...loaded.endpoints[0], baseUrl: 'https://other.example' }, env).error, /不会发到这里/);
    assert.match(loadConfig({ endpoints: [{ base_url: 'https://x', model: 'm', key_from: 'cursor' }] }).error, /key_from/);
    assert.deepStrictEqual([headers('anthropic', KEY, 'bearer').authorization, headers('anthropic', KEY, 'bearer')['x-api-key'], headers('anthropic', KEY).authorization], [`Bearer ${KEY}`, undefined, undefined]);
  });
});

describe('ccfp identify --local', () => {
  // the fake endpoint speaks OpenAI Chat, so the tool here is a Codex with wire_api = "chat"
  const setup = (base, more = '') => {
    const h = home({ '.codex/config.toml': `model = "gpt-6.3-astra"\nmodel_provider = "x"\n[model_providers.x]\nbase_url = "${base}"\nwire_api = "chat"\nexperimental_bearer_token = "${KEY}"\n${more}` });
    return { CODEX_HOME: path.join(h.home, '.codex'), CLAUDE_CONFIG_DIR: path.join(h.home, 'none'), GEMINI_CLI_HOME: h.home };
  };
  const load = async () => fakeLibrary();
  it('checks one tool like an endpoint given by hand', async () => {
    const e = await fakeEndpoint(() => 1);
    const dir = tmp();
    const options = { local: true, report: path.join(dir, 'r.json'), output: path.join(dir, 'r.md'), lang: 'en' };
    const run = await cli(() => identify(options, { env: setup(e.base), load }));
    await e.close();
    assert.strictEqual(run.code, 0, run.out);
    assert.match(run.out, /→ Codex: http:\/\/127\.0\.0\.1:\d+\/v1 {2}gpt-6\.3-astra/);
    assert.match(run.out, /Match/);
    assert.strictEqual(e.requests[0].headers.authorization, `Bearer ${KEY}`);
    for (const s of [run.out, ...['r.json', 'r.md'].map((f) => fs.readFileSync(path.join(dir, f), 'utf-8'))]) assert.ok(!s.includes(KEY));
  });
  it('checks several tools in one go, each with its own key', async () => {
    const [a, b] = [await fakeEndpoint(() => 1), await fakeEndpoint(() => 2)];
    const env = { ...setup(a.base), GOOGLE_GEMINI_BASE_URL: b.base.replace('/v1', ''), GEMINI_API_KEY: 'gem-key-444', GEMINI_MODEL: 'kimi-k3' };
    const dir = tmp();
    const run = await cli(() => identify({ local: true, outDir: dir, rounds: '1' }, { env, load }));
    await Promise.all([a.close(), b.close()]);
    assert.match(run.out, /\| Codex \| gpt-6\.3-astra \| 一致/);
    assert.match(run.out, /\| Gemini CLI \| kimi-k3 \|/);
    assert.ok(a.requests.length && a.requests.every((r) => r.headers.authorization === `Bearer ${KEY}`));
    assert.ok(b.requests.length && b.requests.every((r) => r.headers['x-goog-api-key'] === 'gem-key-444' && !JSON.stringify(r.headers).includes(KEY)));
    for (const f of fs.readdirSync(dir, { recursive: true }).map((f) => path.join(dir, String(f))).filter((f) => fs.statSync(f).isFile())) assert.doesNotMatch(fs.readFileSync(f, 'utf-8'), /sk-tool-secret|gem-key/);
  });
  it('explains what is missing before it downloads anything', async () => {
    const never = async () => { throw new Error('must not be loaded'); };
    const env = setup('https://r.example/v1');
    const none = { CODEX_HOME: tmp(), CLAUDE_CONFIG_DIR: tmp(), GEMINI_CLI_HOME: tmp() };
    for (const [options, use, words] of [
      [{ local: 'cursor' }, env, /--local takes claude-code, codex, gemini-cli/], [{ local: true }, none, /no settings of Claude Code, Codex, Gemini CLI/], [{ local: 'gemini-cli' }, none, /no settings of Gemini CLI/],
      [{ local: true, model: 'x' }, { ...env, GEMINI_API_KEY: 'k', GEMINI_MODEL: 'm' }, /more than one tool/], [{ local: 'gemini-cli' }, { ...none, GEMINI_API_KEY: 'k' }, /name no model; add --local gemini-cli --model/]
    ]) {
      const run = await cli(() => identify({ ...options, lang: 'en' }, { env: use, load: never }));
      assert.strictEqual(run.code, 1);
      assert.match(run.out, words);
    }
  });
});
