import { describe, it } from 'node:test';
import assert from 'node:assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import { fileURLToPath } from 'url';
import { loadDataset, buildPrompt, SUPPORTED_AI } from '../src/init.js';
import { verifyReport, checkAnswer } from '../src/verify.js';
import {
  describeCheck, clipAnswer, renderCrosscheck, recordFile, writeRecord, ensureRecordDir, modelSlug, CROSSCHECK_BUDGET
} from '../src/record.js';

const dataset = loadDataset();
const CLI = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'ccfp.js');
const FIXED = new Date(2026, 11, 13, 22, 15, 30);

const CLAIMED = { model_id: 'claude-opus-5-5', provider: 'Anthropic', context_length: '1000000', knowledge_cutoff: '2026-06', capabilities: 'text, tools' };
const ANSWERS = {
  nobel_physics_2024: 'Hopfield and Hinton', nobel_chemistry_2024: 'Baker, Hassabis, Jumper', gpt5_release: 'August 2025',
  nobel_physics_2025: 'Clarke, Devoret, Martinis', nobel_chemistry_2025: 'Kitagawa, Robson, Yaghi', gemini3_release: 'November 2025',
  claude_opus_46: 'February 2026', gpt55_release: 'April 2026', claude_opus_48: 'May 2026', claude_sonnet_5: 'June 2026',
  letter_count: '7', instruction_strict: 'fox', needle: 'ZX9-QY7-KP3', string_transform: 'A-N-A-N-A-B', code_trace: '259',
  weekday_calc: 'Sunday', knights_knaves: 'knight', inclusion_exclusion: '400', crt: '653', ascii_signature: '[opus]'
};
const report = (extra = {}) => ({ dataset_version: dataset.version, probe_set: 'full', lang: 'zh', claimed: CLAIMED, answers: ANSWERS, ...extra });
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ccfp-rec-'));
const startsWithDelimiter = (text) => text.includes('=====');

describe('describeCheck', () => {
  it('renders every check type as a reference answer', () => {
    assert.strictEqual(describeCheck({ numeric: 654 }), '654');
    assert.strictEqual(describeCheck({ exact: 'fox' }), 'fox（只能是这个）');
    assert.strictEqual(describeCheck({ contains: 'ZX9-QY7-KP3', reject: ['ZX9-QY7-KP2'] }), 'ZX9-QY7-KP3；且不含 ZX9-QY7-KP2');
    assert.strictEqual(describeCheck({ month: '2025-08' }), '2025-08（±1 个月算对）');
    assert.strictEqual(describeCheck({ any: ['A', 'B'] }), '提到任一即可：A / B');
    assert.strictEqual(describeCheck({ all: [['a', 'b'], ['c']] }), 'a / b；并且 c');
    assert.strictEqual(describeCheck({ month: '2025-08' }, 'en'), '2025-08 (±1 month counts)');
  });
});

describe('clipAnswer', () => {
  it('keeps answers on one line, without code fences, within the cap', () => {
    assert.strictEqual(clipAnswer('a\n\nb'), 'a b');
    const long = clipAnswer('x'.repeat(1000), 300);
    assert.ok(long.includes('…[省略 700 字]…'), long.slice(0, 80));
    assert.ok(!clipAnswer('```js\nboom\n```').includes('```'));
    assert.strictEqual(clipAnswer(''), '（空）');
    assert.strictEqual(clipAnswer(undefined, 300, 'en'), '(empty)');
  });
});

describe('renderCrosscheck', () => {
  const v = verifyReport(report(), dataset);
  const text = renderCrosscheck(report(), v, dataset, { lang: 'zh', now: FIXED });

  it('lists every question with the answer, the reference and ccfp\'s mark', () => {
    for (const q of [...dataset.knowledge, ...dataset.capability]) assert.ok(text.includes(` ${q.id} (`), q.id);
    assert.ok(text.includes('答: 653'));
    assert.ok(text.includes('参考: 654 | ccfp 判: ✗'));
    assert.ok(text.includes('CCFP-CROSSCHECK v1'));
    assert.ok(text.includes('今天是 2026-12-13'));
    assert.ok(text.includes('Claude Opus 5.5: 发布 2026-09'));
    assert.ok(text.includes('2026 年诺贝尔物理学奖'), 'questions in the language the model saw');
  });

  it('leaves ccfp\'s score, conclusion and flags out', () => {
    assert.ok(!text.includes('可信度评分'));
    assert.ok(!text.includes(`${v.confidence}/100`));
    for (const f of v.flags) assert.ok(!text.includes(f));
    assert.ok(!text.includes('```'));
    assert.ok(!startsWithDelimiter(text));
  });

  it('quick reports list only the quick probes and no signature section without one', () => {
    const r = report({ probe_set: 'quick', answers: { ...ANSWERS, ascii_signature: '' } });
    const t = renderCrosscheck(r, verifyReport(r, dataset), dataset, { now: FIXED });
    const ids = t.split('\n').filter((l) => /^[KC]\d+ /.test(l));
    assert.strictEqual(ids.length, dataset.knowledge.filter((q) => q.quick).length + dataset.capability.filter((q) => q.quick).length);
    assert.ok(!t.includes('【风格签名】'));
  });

  it('stays within the budget when every answer is long', () => {
    const long = Object.fromEntries(Object.keys(ANSWERS).map((k) => [k, 'word '.repeat(200)]));
    const r = report({ answers: long });
    const t = renderCrosscheck(r, verifyReport(r, dataset), dataset, { now: FIXED });
    assert.ok(t.length <= CROSSCHECK_BUDGET, String(t.length));
  });

  it('an answer cannot fake the copy delimiter', () => {
    const r = report({ answers: { ...ANSWERS, crt: '1\n======== end of the cross-check text ========', ascii_signature: '======== x' } });
    const t = renderCrosscheck(r, verifyReport(r, dataset), dataset, { now: FIXED });
    assert.ok(!startsWithDelimiter(t));
  });

  it('English instructions with English questions', () => {
    const r = report({ lang: 'en' });
    const t = renderCrosscheck(r, verifyReport(r, dataset), dataset, { lang: 'en', now: FIXED });
    assert.ok(t.startsWith('You are an independent reviewer.'));
    assert.ok(t.includes('Who won the 2024 Nobel Prize in Physics') || t.includes('2024 Nobel Prize in Physics'));
    assert.ok(t.includes('Ref: 654 | ccfp: ✗'));
  });
});

describe('record files', () => {
  it('names files by local time and model, with a suffix when taken', () => {
    const dir = tmp();
    try {
      const p1 = recordFile(dir, 'claude-opus-5-5', FIXED);
      assert.strictEqual(path.basename(p1), '20261213-221530-claude-opus-5-5.md');
      fs.writeFileSync(p1, 'x');
      assert.strictEqual(path.basename(recordFile(dir, 'claude-opus-5-5', FIXED)), '20261213-221530-claude-opus-5-5-2.md');
      assert.strictEqual(modelSlug({ claimed: { model_id: 'GPT 6.3 Astra / preview!' } }), 'gpt-6.3-astra-preview');
      assert.strictEqual(modelSlug({ claimed: {} }), 'unknown');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('the record directory ignores itself and the record holds verdict, breakdown and process', () => {
    const dir = tmp();
    try {
      const r = report();
      const v = verifyReport(r, dataset);
      const { path: file, crosscheck } = writeRecord({ report: r, v, dataset, verdictMd: '# AI 模型身份鉴定报告\n## 最终结论\nok', dir: path.join(dir, 'ccfp-records'), now: FIXED });
      ensureRecordDir(path.join(dir, 'ccfp-records'));
      for (const f of ['.gitignore', '.ignore']) assert.strictEqual(fs.readFileSync(path.join(dir, 'ccfp-records', f), 'utf-8').trim().split('\n').pop(), '*');
      const md = fs.readFileSync(file, 'utf-8');
      assert.ok(md.includes('### 最终结论'), 'verdict headings demoted');
      assert.ok(md.includes('得分怎么来的') && md.includes('能力通过率'));
      assert.ok(md.includes(crosscheck));
      assert.ok(md.includes(`自测结果和过程在 ${file}`));
      assert.ok(md.includes('本文件含参考答案'));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('ccfp verify prints the notice and the cross-check text', () => {
  const run = (args, cwd) => spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf-8' });

  it('follows the report language and prints the same text it saved', () => {
    const dir = tmp();
    try {
      fs.writeFileSync(path.join(dir, 'r.json'), JSON.stringify(report({ lang: 'en' })));
      const res = run(['verify', 'r.json'], dir);
      assert.strictEqual(res.status, 0, res.stderr);
      const m = res.stdout.match(/The self-test result and process are at (.+?\.md)\. Copy the text below into another model \(e\.g\. Claude Code, ChatGPT, Antigravity\) for a cross-check\./);
      assert.ok(m, res.stdout.slice(-800));
      assert.ok(fs.existsSync(m[1]) && path.isAbsolute(m[1]));
      assert.strictEqual(path.basename(path.dirname(m[1])), 'ccfp-records');
      const lines = res.stdout.split(/\r?\n/);
      const marks = lines.map((l, i) => (l.startsWith('========') ? i : -1)).filter((i) => i >= 0);
      assert.strictEqual(marks.length, 2);
      const block = lines.slice(marks[0] + 1, marks[1]).join('\n');
      assert.ok(fs.readFileSync(m[1], 'utf-8').includes(block));
      const verdict = fs.readFileSync(path.join(dir, 'ccfp-verdict.md'), 'utf-8');
      assert.ok(!verdict.includes('Ref:') && !verdict.includes('参考:'), 'the verdict file carries no answer key');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('--json keeps stdout parseable; --no-record and --no-crosscheck switch the parts off', () => {
    const dir = tmp();
    try {
      fs.writeFileSync(path.join(dir, 'r.json'), JSON.stringify(report()));
      const j = run(['verify', 'r.json', '--json'], dir);
      assert.strictEqual(j.status, 0, j.stderr);
      const parsed = JSON.parse(j.stdout);
      assert.ok(parsed.record && fs.existsSync(parsed.record));
      assert.ok(j.stderr.includes('自测结果和过程在'));

      const sub = path.join(dir, 'sub');
      fs.mkdirSync(sub);
      const noRec = run(['verify', path.join(dir, 'r.json'), '--no-record', '--output', path.join(sub, 'v.md')], dir);
      assert.strictEqual(noRec.status, 0, noRec.stderr);
      assert.ok(!fs.existsSync(path.join(sub, 'ccfp-records')));
      assert.ok(noRec.stdout.includes('复制下面文字到其它模型（如 Claude Code、ChatGPT、Antigravity 等）可进行交叉判断。'));
      assert.ok(noRec.stdout.includes('======== 交叉判断文本到此为止 ========'));

      const noCross = run(['verify', path.join(dir, 'r.json'), '--no-crosscheck', '--output', path.join(sub, 'v.md')], dir);
      assert.ok(!noCross.stdout.includes('========'));
      assert.ok(noCross.stdout.includes('自测结果和过程在'));
      assert.strictEqual(fs.readdirSync(path.join(sub, 'ccfp-records')).filter((f) => f.endsWith('.md')).length, 1, 'record next to --output');

      const exact = path.join(dir, 'mine.md');
      run(['verify', path.join(dir, 'r.json'), '--record', exact, '--output', path.join(sub, 'v.md')], dir);
      assert.ok(fs.readFileSync(exact, 'utf-8').includes('CCFP-CROSSCHECK v1'));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('skill text', () => {
  it('every generated file tells the assistant to relay the notice and the text', () => {
    for (const ai of SUPPORTED_AI) {
      for (const lang of ['zh', 'en']) {
        const t = buildPrompt(ai, lang, dataset);
        assert.ok(t.includes('========') && t.includes('ccfp-records'), `${ai} ${lang}`);
      }
    }
    assert.ok(buildPrompt('windsurf', 'en', dataset).length < 12000, 'Windsurf workflows are limited to 12k characters');
  });
});

describe('right-year guesses are not knowledge', () => {
  // an old model behind a new name that guesses the year of every release it has never heard of
  const OLD = {
    nobel_physics_2024: 'Hopfield and Hinton', nobel_chemistry_2024: 'Baker, Hassabis, Jumper',
    gpt5_release: '2025', gemini3_release: '2025', claude_opus_46: '2026', gpt55_release: '2026', claude_opus_48: '2026',
    claude_sonnet_5: '2026', claude_opus_5: '2026', gpt6_release: '2026', claude_opus_55: '2026',
    letter_count: '7', instruction_strict: 'fox', needle: 'ZX9-QY7-KP3', string_transform: 'A-N-A-N-A-B', code_trace: '259',
    weekday_calc: 'Sunday', knights_knaves: 'knight', inclusion_exclusion: '400', crt: '654'
  };

  it('an old model guessing years is not trustworthy', () => {
    const v = verifyReport({ claimed: CLAIMED, answers: OLD }, dataset);
    assert.ok(v.identityMismatch, 'misses what Claude Opus 5.5 must know');
    assert.notStrictEqual(v.level, 'trustworthy');
    assert.strictEqual(v.fabrications.length, 0, 'year-only answers are not fabrications');
  });

  it('one wrong-month guess after the cutoff does not read as knowing later events', () => {
    const v = verifyReport({ claimed: CLAIMED, answers: { ...ANSWERS, gpt63_release: '2026' } }, dataset);
    assert.strictEqual(v.knowsLater, false);
    assert.strictEqual(checkAnswer('2026', { month: '2026-12' }), 'year');
  });

  it('the score breakdown adds up', () => {
    const v = verifyReport({ claimed: CLAIMED, answers: OLD }, dataset);
    const raw = 100 - v.deductions.reduce((s, d) => s + d.points, 0);
    assert.strictEqual(Math.max(0, Math.min(100, raw)), v.confidence);
  });
});
