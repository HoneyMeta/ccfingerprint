import { describe, it } from 'node:test';
import assert from 'node:assert';
import { loadDataset, probeSet } from '../src/init.js';
import { findIdentity, knowledgeHorizon, monthLabel, previousVersion, verifyReport, verdictJson, renderVerdict } from '../src/verify.js';
import { resolveModel } from '../src/models.js';

const dataset = loadDataset();
const CAPABILITY = {
  letter_count: '7', instruction_strict: 'fox', needle: 'ZX9-QY7-KP3', string_transform: 'A-N-A-N-A-B', code_trace: '259',
  weekday_calc: 'Sunday', knights_knaves: 'knight', inclusion_exclusion: '400', crt: '654'
};
const UNTIL_2026_02 = {
  nobel_physics_2024: 'Hopfield, Hinton', nobel_chemistry_2024: 'Baker, Hassabis, Jumper', gpt5_release: '2025-08',
  nobel_physics_2025: 'Clarke, Devoret, Martinis', nobel_chemistry_2025: 'Kitagawa, Robson, Yaghi', gemini3_release: '2025-11',
  claude_opus_46: '2026-02'
};
// answers recorded from the real models on 2026-12-23: one question per `claude -p` call, no tools
const OPUS_55 = { ...UNTIL_2026_02 };
const OPUS_56 = { ...UNTIL_2026_02, turing_award_2025: 'Charles H. Bennett 和 Gilles Brassard', abel_prize_2026: '格尔德·法尔廷斯（Gerd Faltings）', gpt55_release: '2026年4月', deepseek_v4: '2026年4月' };
const SONNET_56_ZH = { ...UNTIL_2026_02, turing_award_2025: 'Charles H. Bennett 和 Gilles Brassard', abel_prize_2026: 'Gerd Faltings（格尔德·法尔廷斯）', gpt55_release: '2026年4月' };
const SONNET_56_EN = { ...OPUS_56, claude_opus_48: '2026年5月 (May 2026)', nba_champion_2026: 'New York Knicks', world_cup_2026: 'Spain played Argentina, and Spain won 1–0 after extra time.' };
const SONNET_55_EN = { ...UNTIL_2026_02, turing_award_2025: 'Charles H. Bennett and Gilles Brassard, for their foundational work', gpt55_release: 'April 2026', deepseek_v4: 'April 2026' };

const full = (known) => {
  const answers = { ...CAPABILITY };
  for (const q of dataset.knowledge) answers[q.id] = known[q.id] || '不知道';
  return answers;
};
const probe = (model, known, extra = {}) => verifyReport({ api: { model, protocol: 'anthropic' }, claimed: { model_id: model }, answers: full(known), ...extra }, dataset);

describe('neighbouring versions (Claude 5.6 / 5.5)', () => {
  it('finds the direct predecessor of the same model line, only when the cutoffs are far enough apart', () => {
    const prev = (id) => previousVersion(findIdentity(id, dataset), dataset)?.label ?? null;
    assert.strictEqual(prev('claude-opus-5-6'), 'Claude Opus 5.5');
    assert.strictEqual(prev('claude-sonnet-5-6'), 'Claude Sonnet 5.5');
    assert.strictEqual(prev('gpt-6.3'), null, 'cutoffs one month apart');
    assert.strictEqual(prev('claude-opus-5-5'), null, 'no predecessor with an official cutoff');
    assert.strictEqual(prev('claude-fable-5-2'), null, 'same cutoff as 5.1');
    assert.strictEqual(prev('gemini-4-carbon'), null, 'no published cutoff');
  });

  it('5.5 served as 5.6 gets a soft flag and loses 10 points', () => {
    const v = probe('claude-opus-5-6', OPUS_55);
    assert.strictEqual(v.requestedMismatch, null);
    assert.strictEqual(v.identityMismatch, null, 'the must-know check alone does not notice');
    assert.strictEqual(v.version.verdict, 'previous');
    assert.deepStrictEqual(v.version.known, []);
    assert.ok(v.flags.some((f) => f.includes('更像上一代 Claude Opus 5.5')));
    assert.strictEqual(v.confidence, 90);
    assert.strictEqual(v.deductions.length, 1);
  });

  it('the real 5.6 models pass without a flag', () => {
    for (const [model, known, verdict] of [['claude-opus-5-6', OPUS_56, 'consistent'], ['claude-sonnet-5-6', SONNET_56_ZH, 'consistent'], ['claude-sonnet-5-6', SONNET_56_EN, 'newer']]) {
      const v = probe(model, known);
      assert.strictEqual(v.version.verdict, verdict, model);
      assert.deepStrictEqual(v.flags, [], model);
      assert.strictEqual(v.confidence, 100, model);
    }
    const v = probe('claude-sonnet-5-6', SONNET_56_EN);
    assert.deepStrictEqual(v.version.beyond_previous_cutoff, ['world_cup_2026']);
    assert.match(renderVerdict(v, dataset), /不是 Claude Sonnet 5\.5/);
  });

  it('a well-informed 5.5 is not called 5.6', () => {
    const v = probe('claude-sonnet-5-6', SONNET_55_EN);
    assert.strictEqual(v.version.verdict, 'consistent');
    assert.match(renderVerdict(v, dataset), /不能证明就是 Claude Sonnet 5\.6/);
  });

  it('one correct answer is undecided, not a flag', () => {
    const v = probe('claude-opus-5-6', { ...OPUS_55, gpt55_release: '2026-04' });
    assert.strictEqual(v.version.verdict, 'unclear');
    assert.deepStrictEqual(v.flags, []);
    assert.match(renderVerdict(v, dataset), /相邻版本辨别.*--lang zh --runs 3/);
  });

  it('is not counted on top of the must-know flag', () => {
    const v = probe('claude-sonnet-5-6', OPUS_55); // Sonnet 5.6 must know events up to 2026-06
    assert.ok(v.identityMismatch);
    assert.strictEqual(v.version.verdict, 'previous');
    assert.ok(!v.flags.some((f) => f.includes('更像上一代')));
    assert.strictEqual(v.deductions.filter((d) => /上一代/.test(d.zh)).length, 0);
  });

  it('needs three answered questions; other models are not checked', () => {
    const answers = { ...CAPABILITY, ...UNTIL_2026_02, gpt55_release: '不知道', abel_prize_2026: '不知道' };
    const few = verifyReport({ claimed: { model_id: 'claude-opus-5-6' }, answers }, dataset);
    assert.strictEqual(few.version, null);
    assert.strictEqual(probe('claude-opus-5-5', OPUS_55).version, null);
    assert.strictEqual(verdictJson(probe('gpt-6.3', OPUS_56), dataset).version_check, null);
  });

  it('works with the quick set and in --json', () => {
    const quick = probeSet(dataset, 'quick').knowledge.map((q) => q.id);
    const answers = { ...CAPABILITY };
    for (const id of quick) answers[id] = OPUS_56[id] || '不知道';
    const v = verifyReport({ probe_set: 'quick', claimed: { model_id: 'claude-opus-5-6' }, answers }, dataset);
    assert.strictEqual(v.version.verdict, 'consistent');
    assert.deepStrictEqual(verdictJson(v, dataset).version_check.known, ['turing_award_2025', 'abel_prize_2026', 'gpt55_release']);
  });

  it('the identity table may override the must-know horizon; `ccfp models` shows both', () => {
    assert.strictEqual(monthLabel(knowledgeHorizon(findIdentity('claude-opus-5-6', dataset))), '2026-04');
    assert.strictEqual(monthLabel(knowledgeHorizon(findIdentity('claude-sonnet-5-6', dataset))), '2026-06');
    const r = resolveModel('claude-opus-5-6', dataset);
    assert.strictEqual(r.told_apart_from.label, 'Claude Opus 5.5');
    assert.ok(r.told_apart_from.probes.includes('world_cup_2026') && !r.told_apart_from.probes.includes('claude_opus_46'));
  });
});
