import { describe, it } from 'node:test';
import assert from 'node:assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';
import { VENDOR_CHANGES_FILE, loadVendorChanges, changesBetween, changesFor, anchorChangeHint, historyChangeHint, dayOf } from '../src/vendor-changes.js';
import { pinAnchor, checkAnchor, addAnchor, renderCheck, checkJson, officialComparison, comparisonText } from '../src/baseline.js';
import { analyzeHistory, renderHistory } from '../src/history.js';
import { resolveModel } from '../src/models.js';
import { loadDataset } from '../src/init.js';
import { runIq, generatorId, randomSeed } from '../src/iq.js';
import { fakeFetch } from './helpers/fake-api.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const CLI = path.join(ROOT, 'bin', 'ccfp.js');
const DAY = 86400000;

// fixed copy of two real entries, so these tests do not move when the shipped table grows
const TABLE = {
  records_up_to: '2026-12-20',
  changes: [
    { date: '2026-12-15', vendor: 'Google', models: ['gemini-4-argon'], from: 'gemini-4-argon', to: 'gemini-4-carbon', note: 'gemini-4-argon is routed to gemini-4-carbon', note_zh: 'gemini-4-argon 改为路由到 gemini-4-carbon', source: 'https://aistudio.google.com/docs/changelog' },
    { date: '2026-12-14', vendor: 'DeepSeek', models: ['deepseek-flash'], from: 'DeepSeek-V4.1-Flash-1017', to: 'DeepSeek-V4.1-Flash-1214', note: 'deepseek-flash now serves DeepSeek-V4.1-Flash-1214', note_zh: 'deepseek-flash 改为 DeepSeek-V4.1-Flash-1214', source: 'https://api-docs.deepseek.com/updates' }
  ]
};
const OFFICIAL = 'https://api.deepseek.com/v1/chat/completions';
const RELAY = 'https://relay.example/v1/chat/completions';
const anchorOf = (pinned, endpoint = OFFICIAL, model = 'deepseek-flash') => ({ id: 'a1', pinned_at: pinned, endpoint, params: { model } });
const recordOf = (at, endpoint, model = 'deepseek-flash') => ({ at, endpoint, model });
const OFFICIAL_WORDING = [/very likely comes from the vendor\. Consider `--repin`/, /厂商在 12-14 换了版本，这次变化很可能来自厂商/];
const OTHER_WORDING = [/recorded before the vendor's version change, so it is stale; this difference can't be attributed to the vendor or to the route\. First `--repin` on the official API, then compare the relay to the new anchor\./, /锚点是在厂商换版本之前录制的，已经过时/];

describe('official version-change log: the shipped table', () => {
  it('is complete, dated, sourced, newest first, and its ids are in the identity table', () => {
    const t = loadVendorChanges();
    assert.match(t.records_up_to, /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(t.changes.length >= 2);
    const dataset = loadDataset();
    for (const e of t.changes) {
      assert.match(e.date, /^\d{4}-\d{2}-\d{2}$/, JSON.stringify(e));
      assert.ok(e.date <= t.records_up_to, e.date);
      assert.ok(e.vendor && e.from && e.to && e.note && e.note_zh, JSON.stringify(e));
      assert.ok(Array.isArray(e.models) && e.models.length, JSON.stringify(e));
      assert.match(e.source, /^https:\/\/[^\s]+$/, e.source);
      for (const m of e.models) assert.ok(resolveModel(m, dataset).known, m);
    }
    assert.deepStrictEqual(t.changes.map((e) => e.date), t.changes.map((e) => e.date).sort().reverse());
    // the two changes stated by the vendors in December 2026
    assert.deepStrictEqual(changesFor(['deepseek-flash'], t).map((e) => [e.date, e.to]), [['2026-12-14', 'DeepSeek-V4.1-Flash-1214']]);
    assert.deepStrictEqual(changesFor(['gemini-4-argon'], t).map((e) => [e.date, e.to]), [['2026-12-15', 'gemini-4-carbon']]);
    assert.deepStrictEqual(changesFor(['gemini-4-hydrogen'], t), []); // Helium succeeds it, but nothing says hydrogen routes there
  });

  it('ships with the package: the file sits under an entry of package.json "files"', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf-8'));
    const rel = path.relative(ROOT, VENDOR_CHANGES_FILE).split(path.sep).join('/');
    assert.ok(pkg.files.some((f) => rel === f || rel.startsWith(`${f.replace(/\/$/, '')}/`)), rel);
  });

  it('deepseek-flash keeps the V4.1 release month: a refreshed checkpoint is not a later knowledge horizon', () => {
    const dataset = loadDataset();
    assert.strictEqual(resolveModel('deepseek-flash', dataset).released, '2026-09');
    assert.strictEqual(resolveModel('deepseek-flash', dataset).cutoff, null); // not published by the vendor
    assert.strictEqual(resolveModel('deepseek-v4.1', dataset).released, '2026-09');
    assert.deepStrictEqual(resolveModel('deepseek-flash', dataset, TABLE).version_changes.map((e) => e.date), ['2026-12-14']);
  });
});

describe('official version-change log: matching', () => {
  it('anchor day < change day <= check day, by UTC day; ids ignore case and a vendor/ prefix', () => {
    assert.strictEqual(dayOf('2026-12-14T23:30:00-02:00'), '2026-12-15');
    assert.strictEqual(dayOf('nonsense'), null);
    const between = (a, b, ids = ['deepseek-flash']) => changesBetween(ids, a, b, TABLE).map((e) => e.date);
    assert.deepStrictEqual(between('2026-12-13T23:59:00Z', '2026-12-14T00:01:00Z'), ['2026-12-14']);
    assert.deepStrictEqual(between('2026-12-14T00:01:00Z', '2026-12-20T00:00:00Z'), []); // pinned on the change day
    assert.deepStrictEqual(between('2026-12-01T00:00:00Z', '2026-12-13T23:59:00Z'), []); // checked before it
    assert.deepStrictEqual(between('2026-12-01T00:00:00Z', '2026-12-20T00:00:00Z', ['DeepSeek/DeepSeek-Flash']), ['2026-12-14']);
    assert.deepStrictEqual(between('2026-12-01T00:00:00Z', '2026-12-20T00:00:00Z', ['models/gemini-4-argon', 'deepseek-flash']), ['2026-12-15', '2026-12-14']);
    assert.deepStrictEqual(between('2026-12-01T00:00:00Z', '2026-12-20T00:00:00Z', ['deepseek-v4.1-flash', 'deepseek-flash-1017']), []);
  });
});

describe('official version-change hint in baseline check', () => {
  it('route x anchor before / on / after the change x verdict: a hint only for suspect or confirmed with an older anchor', () => {
    const at = '2026-12-16T09:00:00Z';
    for (const route of ['official', 'other']) {
      for (const pinned of ['2026-12-10T08:00:00Z', '2026-12-14T08:00:00Z', '2026-12-15T08:00:00Z']) {
        for (const level of [0, 1, 2]) {
          const h = anchorChangeHint({ anchor: anchorOf(pinned), record: recordOf(at, route === 'official' ? OFFICIAL : RELAY), level }, TABLE);
          const label = `${route} ${pinned} ${level}`;
          assert.strictEqual(!!h, level >= 1 && pinned < '2026-12-14', label);
          if (!h) continue;
          assert.strictEqual(h.route, route, label);
          for (const re of route === 'official' ? OFFICIAL_WORDING : OTHER_WORDING) assert.match(h.message, re, label);
          for (const re of route === 'official' ? OTHER_WORDING : OFFICIAL_WORDING) assert.doesNotMatch(h.message, re, label);
          assert.match(h.message, /2026-12-14 DeepSeek：deepseek-flash 改为 DeepSeek-V4\.1-Flash-1214 \/ deepseek-flash now serves DeepSeek-V4\.1-Flash-1214（来源 \/ source: https:\/\/api-docs\.deepseek\.com\/updates）/);
          assert.strictEqual(h.records_up_to, '2026-12-20');
        }
      }
    }
  });

  it('a new returned model value alone is enough; nothing for a normal check, an unlisted model or a check before the change', () => {
    const anchor = anchorOf('2026-12-10T08:00:00Z');
    const record = recordOf('2026-12-16T09:00:00Z', OFFICIAL);
    assert.ok(anchorChangeHint({ anchor, record, level: 0, signals: [{ kind: 'model-field' }] }, TABLE));
    assert.strictEqual(anchorChangeHint({ anchor, record, level: 0, signals: [{ kind: 'tokens-missing' }] }, TABLE), null);
    assert.strictEqual(anchorChangeHint({ anchor: anchorOf('2026-12-10T08:00:00Z', OFFICIAL, 'gpt-6.1'), record: recordOf('2026-12-16T09:00:00Z', 'https://api.openai.com/v1/chat/completions', 'gpt-6.1'), level: 2 }, TABLE), null);
    assert.strictEqual(anchorChangeHint({ anchor, record: recordOf('2026-12-13T09:00:00Z', RELAY), level: 2 }, TABLE), null);
    // the anchor's model counts as well (a relay may name the model differently)
    assert.strictEqual(anchorChangeHint({ anchor, record: recordOf('2026-12-16T09:00:00Z', RELAY, 'ds-flash-fast'), level: 1 }, TABLE).route, 'other');
  });

  it('an anchor recorded on a relay never gets the vendor wording, even when the check itself is official', () => {
    const h = anchorChangeHint({ anchor: anchorOf('2026-12-10T08:00:00Z', RELAY), record: recordOf('2026-12-16T09:00:00Z', OFFICIAL), level: 1 }, TABLE);
    assert.strictEqual(h.route, 'other');
    const own = anchorChangeHint({ anchor: anchorOf('2026-12-10T08:00:00Z', RELAY), record: recordOf('2026-12-16T09:00:00Z', RELAY), level: 1 }, TABLE);
    assert.strictEqual(own.route, 'other');
  });
});

describe('official API vs this route (stored checks only)', () => {
  const check = (at, verdict, extra = {}) => ({ kind: 'iq-check', usable: true, anchor: 'a1', endpoint: OFFICIAL, model: 'deepseek-flash', at, verdict, ...extra });
  const relayAt = '2026-12-17T10:00:00Z';
  const compare = (history, { anchor = anchorOf('2026-12-10T08:00:00Z'), level = 1, model = 'deepseek-flash', endpoint = RELAY, at = relayAt } = {}) => officialComparison({ anchor, record: recordOf(at, endpoint, model), history, level }, TABLE);

  it('official normal -> only this route; official changed -> --repin first; none -> the command to run one', () => {
    const only = compare([check('2026-12-15T10:00:00Z', 'suspect'), check('2026-12-16T10:00:00Z', 'normal')]);
    assert.strictEqual(only.outcome, 'only-this-route');
    assert.strictEqual(only.latest.at, '2026-12-16T10:00:00Z');
    assert.match(comparisonText(only, 'ds'), /^同一锚点最近一次走官方接口的检查（2026-12-16 10:00）正常：变化只出现在这条线路上。\/ The latest check of the same anchor on the official API \(2026-12-16 10:00\) is normal: the change is only on this route\.$/);

    const changed = compare([check('2026-12-16T10:00:00Z', 'normal'), check('2026-12-17T09:00:00Z', 'confirmed')]);
    assert.strictEqual(changed.outcome, 'official-changed');
    assert.match(comparisonText(changed, 'ds'), /也是“确认下降”：官方那边也变了，先在官方接口上 --repin/);
    assert.match(comparisonText(changed, 'ds'), /is confirmed too: the official side changed as well\. `--repin` on the official API first/);

    const none = compare([]);
    assert.strictEqual(none.outcome, 'no-official-check');
    assert.match(comparisonText(none, 'ds'), /`ccfp baseline check --name ds` \/ No check of this anchor on the official API since the vendor's version change on 2026-12-14/);
    const relayAnchor = compare([], { anchor: anchorOf('2026-12-10T08:00:00Z', RELAY) });
    assert.match(comparisonText(relayAnchor, 'ds'), /`ccfp baseline check --name ds --base-url <官方 base URL \/ official base URL>`/);
  });

  it('ignores other anchors, unusable or later checks, relay checks, and official checks from before the change or the last 7 days', () => {
    const ignored = [
      check('2026-12-16T10:00:00Z', 'normal', { anchor: 'other' }),
      check('2026-12-16T11:00:00Z', 'normal', { usable: false, verdict: 'inconclusive' }),
      check('2026-12-17T11:00:00Z', 'normal'), // after this check
      check('2026-12-16T12:00:00Z', 'normal', { endpoint: RELAY }),
      check('2026-12-13T12:00:00Z', 'normal') // the old version
    ];
    const r = compare(ignored);
    assert.strictEqual(r.outcome, 'no-official-check');
    assert.strictEqual(r.since_change, '2026-12-14');
    // a model without a logged change: the 7-day window
    const gpt = compare([check('2026-12-09T10:00:00Z', 'normal', { model: 'gpt-6.1' })], { anchor: anchorOf('2026-12-01T08:00:00Z', OFFICIAL, 'gpt-6.1'), model: 'gpt-6.1' });
    assert.deepStrictEqual([gpt.outcome, gpt.since, gpt.since_change], ['no-official-check', '2026-12-10', null]);
    assert.match(comparisonText(gpt, 'g'), /最近 7 天没有用官方接口检查过这个锚点/);
    assert.strictEqual(compare([check('2026-12-10T10:00:00Z', 'normal', { model: 'gpt-6.1' })], { anchor: anchorOf('2026-12-01T08:00:00Z', OFFICIAL, 'gpt-6.1'), model: 'gpt-6.1' }).outcome, 'only-this-route');
  });

  it('only for a suspect or confirmed check on a non-official route', () => {
    assert.strictEqual(compare([check('2026-12-16T10:00:00Z', 'normal')], { level: 0 }), null);
    assert.strictEqual(compare([check('2026-12-16T10:00:00Z', 'normal')], { endpoint: OFFICIAL }), null);
  });

  it('an official check after the change that is still normal replaces the change hint; otherwise both are shown', () => {
    const anchor = anchorOf('2026-12-10T08:00:00Z');
    const record = recordOf(relayAt, RELAY);
    const hint = (history) => anchorChangeHint({ anchor, record, level: 1, comparison: officialComparison({ anchor, record, history, level: 1 }, TABLE) }, TABLE);
    assert.strictEqual(hint([check('2026-12-16T10:00:00Z', 'normal')]), null);
    assert.strictEqual(hint([check('2026-12-16T10:00:00Z', 'suspect')]).route, 'other');
    assert.strictEqual(hint([]).route, 'other');
  });
});

describe('baseline check report: Markdown and --json', () => {
  const deps = { runIq, generatorId, randomSeed, version: '2.11.0' };
  const MODEL = 'gpt-6.1-2026-08-07';
  const base = { baseUrl: 'https://api.openai.com/v1', apiKey: 'k', model: 'gpt-6.1', protocol: 'openai', lang: 'en', level: 'quick' };
  // a logged change "yesterday", the anchor pinned three days ago (pinned_at is not part of the anchor id)
  const now = Date.now();
  const table = { records_up_to: dayOf(now), changes: [{ date: dayOf(now - DAY), vendor: 'OpenAI', models: ['gpt-6.1'], from: 'gpt-6.1-2026-08-07', to: 'gpt-6.1-2026-12-01', note: 'gpt-6.1 now serves gpt-6.1-2026-12-01', note_zh: 'gpt-6.1 改为 gpt-6.1-2026-12-01', source: 'https://example.com/changelog' }] };
  const line = async () => {
    const l = addAnchor(null, 'gpt61', await pinAnchor({ params: { ...base, fetchImpl: fakeFetch({ hard: 0.9, model: MODEL }, 1) }, rounds: 6 }, deps));
    l.anchors[0].pinned_at = new Date(now - 3 * DAY).toISOString();
    return l;
  };
  const check = (l, state, { seed = 7, history = [], ...subject } = {}) => checkAnchor({ line: l, history, changes: table, subject: { baseUrl: base.baseUrl, apiKey: 'k', retries: 0, fetchImpl: fakeFetch({ hard: 0.9, model: MODEL, ...state }, seed), ...subject } }, deps);

  it('official route with a new model value: the vendor wording, no comparison', async () => {
    const l = await line();
    const r = await check(l, { model: 'gpt-6.1-2026-12-01' });
    assert.strictEqual(r.verdict, 'suspect');
    const md = renderCheck(r, { name: 'gpt61' });
    assert.match(md, /## 官方版本变更 \/ Vendor version change\n- \d{4}-\d{2}-\d{2} OpenAI：gpt-6\.1 改为 gpt-6\.1-2026-12-01 \/ gpt-6\.1 now serves gpt-6\.1-2026-12-01（来源 \/ source: https:\/\/example\.com\/changelog）\n\n厂商在 \d\d-\d\d 换了版本，这次变化很可能来自厂商。可以用 --repin 重新录制锚点（旧锚点会保留）。\/ The vendor switched versions on \d\d-\d\d; this change very likely comes from the vendor\. Consider `--repin`\./);
    assert.doesNotMatch(md, /官方接口对照/);
    const j = checkJson(r, { name: 'gpt61' });
    assert.strictEqual(j.vendor_change.route, 'official');
    assert.strictEqual(j.vendor_change.changes[0].source, 'https://example.com/changelog');
    assert.match(j.vendor_change.message, /very likely comes from the vendor/);
    assert.strictEqual(j.official_comparison, null);
  });

  it('a relay: the comparison verdict first, then the stale-anchor wording; an official normal check replaces it', async () => {
    const l = await line();
    const relay = { baseUrl: 'https://relay.example/v1', model: 'gpt-6.1-fast' };
    const alone = await check(l, { model: 'gpt-6.1-fast-x' }, relay);
    assert.strictEqual(alone.verdict, 'suspect');
    let md = renderCheck(alone, { name: 'gpt61' });
    assert.ok(md.indexOf('## 官方接口对照') < md.indexOf('## 官方版本变更'), md);
    assert.match(md, /先在官方接口上查一次：`ccfp baseline check --name gpt61`/);
    assert.match(md, /First `--repin` on the official API, then compare the relay to the new anchor\./);
    let j = checkJson(alone, { name: 'gpt61' });
    assert.deepStrictEqual([j.official_comparison.outcome, j.vendor_change.route], ['no-official-check', 'other']);
    assert.match(j.official_comparison.message, /ccfp baseline check --name gpt61/);

    const official = await check(l, {}, { seed: 8 });
    assert.strictEqual(official.verdict, 'normal');
    assert.strictEqual(official.vendorChange, null);
    assert.strictEqual(checkJson(official, { name: 'gpt61' }).vendor_change, null);
    const after = await check(l, { model: 'gpt-6.1-fast-x' }, { ...relay, history: [official.record] });
    md = renderCheck(after, { name: 'gpt61' });
    assert.match(md, /the change is only on this route/);
    assert.doesNotMatch(md, /Vendor version change/);
    j = checkJson(after, { name: 'gpt61' });
    assert.deepStrictEqual([j.official_comparison.outcome, j.vendor_change], ['only-this-route', null]);

    const officialDown = await check(l, { model: 'gpt-6.1-2026-12-01' }, { seed: 9 });
    const both = await check(l, { model: 'gpt-6.1-fast-x' }, { ...relay, history: [official.record, officialDown.record] });
    j = checkJson(both, { name: 'gpt61' });
    assert.deepStrictEqual([j.official_comparison.outcome, j.vendor_change.route], ['official-changed', 'other']);
  });

  it('no logged change: no hint at all, whatever the route', async () => {
    const l = await line();
    const r = await checkAnchor({ line: l, history: [], changes: { records_up_to: TABLE.records_up_to, changes: [] }, subject: { baseUrl: 'https://relay.example/v1', apiKey: 'k', retries: 0, fetchImpl: fakeFetch({ hard: 0.9, model: 'other-model' }, 3) } }, deps);
    assert.strictEqual(r.verdict, 'suspect');
    assert.strictEqual(r.vendorChange, null);
    const md = renderCheck(r, { name: 'gpt61' });
    assert.doesNotMatch(md, /Vendor version change|厂商/);
    assert.match(md, /官方接口对照/); // the comparison does not depend on the table
  });
});

describe('official version-change hint in the run history', () => {
  const run = (at, endpoint, returned) => ({ at, name: 'line', endpoint, model: 'deepseek-flash', protocol: 'openai', probe_set: 'quick', lang: 'en', dataset: '2.11.0', level: 'trustworthy', confidence: 95, cap_ratio: 1, latest_known: '2026-10', identity: null, returned_models: [returned], canary_tokens: 30, mixed_routing: false, flags: 0 });

  it('a run flagged as changed after a logged change gets the hint, worded by route; Markdown and JSON', () => {
    const groups = analyzeHistory([run('2026-12-12T08:00:00Z', RELAY, 'DeepSeek-V4.1-Flash-1017'), run('2026-12-16T08:00:00Z', RELAY, 'DeepSeek-V4.1-Flash-1214')], { changes: TABLE });
    const latest = groups[0].runs[1];
    assert.deepStrictEqual(latest.drift.map((d) => d.kind), ['model-field']);
    assert.strictEqual(latest.vendor_change.route, 'other');
    assert.match(latest.vendor_change.message, /The previous run was before the vendor's version change; this difference can't be attributed to the vendor or to the route\./);
    assert.ok(!('vendor_change' in groups[0].runs[0]));
    const md = renderHistory(groups);
    assert.match(md, /- 2026-12-16 08:00 \[厂商换版本 \/ vendor version change\] 2026-12-14 DeepSeek：/);
    assert.match(md, /上一次检测在厂商换版本之前/);

    const official = analyzeHistory([run('2026-12-12T08:00:00Z', OFFICIAL, 'a'), run('2026-12-16T08:00:00Z', OFFICIAL, 'b')], { changes: TABLE })[0].runs[1];
    assert.strictEqual(official.vendor_change.route, 'official');
    assert.match(official.vendor_change.message, /厂商在 12-14 换了版本，这次变化很可能来自厂商。\/ The vendor switched versions on 12-14; this change very likely comes from the vendor\.$/);
  });

  it('nothing for an unchanged run, a change before the previous run, or an endpoint that moved off the official API', () => {
    const quiet = analyzeHistory([run('2026-12-12T08:00:00Z', OFFICIAL, 'a'), run('2026-12-16T08:00:00Z', OFFICIAL, 'a')], { changes: TABLE })[0].runs[1];
    assert.deepStrictEqual([quiet.drift, quiet.vendor_change], [[], undefined]);
    const late = analyzeHistory([run('2026-12-14T08:00:00Z', OFFICIAL, 'a'), run('2026-12-16T08:00:00Z', OFFICIAL, 'b')], { changes: TABLE })[0].runs[1];
    assert.strictEqual(late.vendor_change, undefined);
    assert.strictEqual(historyChangeHint(run('2026-12-12T08:00:00Z', OFFICIAL, 'a'), run('2026-12-16T08:00:00Z', RELAY, 'b'), [{ kind: 'model-field' }], TABLE).route, 'other');
  });

  it('CLI: ccfp history reads the shipped table (Markdown and --json)', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccfp-vc-'));
    const file = path.join(dir, 'history.jsonl');
    fs.writeFileSync(file, [run('2026-12-12T08:00:00Z', OFFICIAL, 'DeepSeek-V4.1-Flash-1017'), run('2026-12-16T08:00:00Z', OFFICIAL, 'DeepSeek-V4.1-Flash-1214')].map((r) => JSON.stringify(r)).join('\n') + '\n');
    const md = spawnSync(process.execPath, [CLI, 'history', file], { encoding: 'utf-8' });
    assert.strictEqual(md.status, 0, md.stderr);
    assert.match(md.stdout, /\[厂商换版本 \/ vendor version change\] 2026-12-14 DeepSeek：.*https:\/\/api-docs\.deepseek\.com\/updates/);
    assert.match(md.stdout, /this change very likely comes from the vendor\./);
    const j = JSON.parse(spawnSync(process.execPath, [CLI, 'history', file, '--json'], { encoding: 'utf-8' }).stdout);
    assert.strictEqual(j.endpoints[0].runs[1].vendor_change.route, 'official');
    assert.deepStrictEqual(j.endpoints[0].runs[1].vendor_change.changes.map((e) => e.date), ['2026-12-14']);
  });
});

describe('ccfp models --changes', () => {
  const cli = (args) => spawnSync(process.execPath, [CLI, ...args], { encoding: 'utf-8' });

  it('lists the shipped table with "records up to" and every source link, in both languages and as JSON', () => {
    const t = loadVendorChanges();
    const zh = cli(['models', '--changes']);
    assert.strictEqual(zh.status, 0, zh.stderr);
    assert.match(zh.stdout, new RegExp(`^# 官方版本变更记录（记录截至 ${t.records_up_to}）`));
    for (const e of t.changes) assert.ok(zh.stdout.includes(`| ${e.date} | ${e.vendor} | ${e.models.join(', ')} | ${e.note_zh} | ${e.from} → ${e.to} | ${e.source} |`), e.date);
    assert.match(zh.stdout, /表里没有记录，不代表厂商没有换版本/);
    const en = cli(['models', '--changes', '--lang', 'en']);
    assert.match(en.stdout, new RegExp(`^# Official version changes \\(records up to ${t.records_up_to}\\)`));
    assert.match(en.stdout, /no entry does not mean the vendor changed nothing/);
    const j = JSON.parse(cli(['models', '--changes', '--json']).stdout);
    assert.strictEqual(j.records_up_to, t.records_up_to);
    assert.strictEqual(j.changes.length, t.changes.length);
    const one = JSON.parse(cli(['models', 'deepseek/deepseek-flash', '--changes', '--json']).stdout);
    assert.deepStrictEqual(one.changes.map((e) => e.source), ['https://api-docs.deepseek.com/updates']);
    const none = cli(['models', 'gpt-6.3-astra', '--changes', '--lang', 'en']);
    assert.match(none.stdout, /No change of "gpt-6\.3-astra" on record\.[\s\S]*no entry does not mean the vendor changed nothing/);
    assert.match(cli(['models', 'deepseek-flash', '--lang', 'en']).stdout, /\| Official version change \| 2026-12-14: deepseek-flash now serves DeepSeek-V4\.1-Flash-1214 \(https:\/\/api-docs\.deepseek\.com\/updates\) \|/);
  });
});
