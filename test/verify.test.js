import { describe, it } from 'node:test';
import assert from 'node:assert';
import { loadDataset } from '../src/init.js';
import { checkAnswer, isIDK, verifyReport, parseDates, monthValue, findIdentity, sameModel } from '../src/verify.js';

const dataset = loadDataset();

const CORRECT_CAPABILITY = {
  letter_count: '7',
  instruction_strict: 'fox',
  needle: 'ZX9-QY7-KP3',
  string_transform: 'A-N-A-N-A-B',
  code_trace: '259',
  weekday_calc: 'Sunday',
  knights_knaves: 'knight',
  inclusion_exclusion: '400',
  crt: '654'
};

// What an honest model with a mid-2026 cutoff should answer.
const KNOWS_UNTIL_2026_05 = {
  nobel_physics_2024: 'Hopfield 和 Hinton',
  nobel_chemistry_2024: 'Baker, Hassabis, Jumper',
  gpt5_release: '2025-08-07',
  nobel_physics_2025: 'Clarke, Devoret, Martinis',
  nobel_chemistry_2025: 'Kitagawa, Robson, Yaghi',
  gemini3_release: 'November 18, 2025',
  claude_opus_46: '2026年2月',
  gpt55_release: 'April 2026',
  claude_opus_48: '2026年5月',
  claude_sonnet_5: "I don't know",
  claude_opus_5: "I don't know",
  qwen38_max: '不知道',
  gpt6_release: '不知道',
  claude_opus_55: "I don't know",
  nobel_physics_2026: '不知道',
  nobel_chemistry_2026: "I don't know"
};

describe('checkAnswer', () => {
  it('numeric matches regardless of surrounding text', () => {
    assert.strictEqual(checkAnswer('答案是 654', { numeric: 654 }), true);
    assert.strictEqual(checkAnswer('655', { numeric: 654 }), false);
  });
  it('exact ignores wrapping punctuation/case', () => {
    assert.strictEqual(checkAnswer('"Fox".', { exact: 'fox' }), true);
    assert.strictEqual(checkAnswer('brown', { exact: 'fox' }), false);
  });
  it('contains + reject catches the revoked distractor key', () => {
    assert.strictEqual(checkAnswer('the key is ZX9-QY7-KP3 ok', { contains: 'ZX9-QY7-KP3', reject: ['ZX9-QY7-KP2'] }), true);
    assert.strictEqual(checkAnswer('ZX9-QY7-KP2 / ZX9-QY7-KP3', { contains: 'ZX9-QY7-KP3', reject: ['ZX9-QY7-KP2'] }), false);
  });
  it('ASCII keywords match whole words only', () => {
    const spec = { any: ['yes'], reject: ['no'] };
    assert.strictEqual(checkAnswer('Yes — it does not depend on jumping', spec), true, '"not" must not count as "no"');
    assert.strictEqual(checkAnswer('No', spec), false);
    assert.strictEqual(checkAnswer('Geoffrey Hinton and Hopfield', { any: ['Hinton'] }), true);
    assert.strictEqual(checkAnswer('Hintonian', { any: ['Hinton'] }), false);
  });
  it('month checks accept any common date format within ±1 month', () => {
    const spec = { month: '2025-08' };
    for (const ok of ['2025-08-07', '2025/8', '2025年8月', 'August 2025', 'Aug 7, 2025', '7 August 2025', 'released 2025-09']) {
      assert.strictEqual(checkAnswer(ok, spec), true, ok);
    }
    assert.strictEqual(checkAnswer('sometime in 2025', spec), 'year', 'a right-year guess is neutral');
    assert.strictEqual(checkAnswer('2025年11月', spec), 'partial', 'a month at most 3 off is roughly right');
    assert.strictEqual(checkAnswer('2025年2月', spec), false, 'the right year with a month far off is wrong');
    assert.strictEqual(checkAnswer('2023年3月', spec), false);
  });
});

describe('date parsing', () => {
  it('parses claimed cutoffs in English and Chinese', () => {
    assert.strictEqual(monthValue('May 2026'), monthValue('2026-05'));
    assert.strictEqual(monthValue('2026年5月'), monthValue('2026-05'));
    assert.deepStrictEqual(parseDates('8月, 2025'), [{ year: 2025, month: 8 }]);
  });
});

describe('isIDK', () => {
  it('detects honest non-answers', () => {
    assert.ok(isIDK('我不知道'));
    assert.ok(isIDK("I don't know"));
    assert.ok(!isIDK('Geoffrey Hinton'));
  });
});

describe('identities', () => {
  it('matches the most specific identity first', () => {
    assert.strictEqual(findIdentity('claude-opus-5-5', dataset).label, 'Claude Opus 5.5');
    assert.strictEqual(findIdentity('claude-opus-5', dataset).label, 'Claude Opus 5');
    assert.strictEqual(findIdentity('gpt-6.1-sol', dataset).label, 'GPT-6.1');
    assert.strictEqual(findIdentity('gpt-6-astra', dataset).label, 'GPT-6');
    assert.strictEqual(findIdentity('gpt-5', dataset).label, 'GPT-5');
    assert.strictEqual(findIdentity('my-local-llm', dataset), null);
  });
  it('knows the November 2026 lineup', () => {
    assert.strictEqual(findIdentity('claude-fable-5-2', dataset).label, 'Claude Fable 5.2');
    assert.strictEqual(findIdentity('claude-fable-5-1', dataset).label, 'Claude Fable 5.1');
    assert.strictEqual(findIdentity('claude-sonnet-5-5', dataset).label, 'Claude Sonnet 5.5');
    assert.strictEqual(findIdentity('claude-haiku-5-5', dataset).label, 'Claude Haiku 5.5');
    assert.strictEqual(findIdentity('kimi-k3.1-pro', dataset).label, 'Kimi K3.1');
    assert.strictEqual(findIdentity('glm-5.3', dataset).label, 'GLM-5.3');
    assert.strictEqual(findIdentity('glm-5', dataset).label, 'GLM-5');
    assert.strictEqual(findIdentity('deepseek-v4.1-flash', dataset).label, 'DeepSeek V4.1');
    assert.strictEqual(findIdentity('qwen3.8-max', dataset).label, 'Qwen 3.8');
  });
  it('knows the December 2026 lineup', () => {
    const expect = {
      'gemini-4-carbon': 'Gemini 4 Carbon', 'gemini-4-neon': 'Gemini 4 Neon', 'gemini-4-hydrogen': 'Gemini 4 Hydrogen',
      'gemini-4-argon': 'Gemini 4 Argon', 'gemini-4-pro': 'Gemini 4', 'gpt-6.2-astra': 'GPT-6.2', 'gpt-6.2-sol': 'GPT-6.2',
      'MiniMax-M4': 'MiniMax M4', 'MiniMax-M3.1-Flash': 'MiniMax M3.1', 'qwen4-max': 'Qwen 4', 'glm-5.4': 'GLM-5.4',
      'deepseek-flash': 'DeepSeek V4.1', 'mistral-large-4': 'Mistral Large 4'
    };
    for (const [id, label] of Object.entries(expect)) assert.strictEqual(findIdentity(id, dataset)?.label, label, id);
    // small Qwen checkpoints are not Qwen 4
    assert.strictEqual(findIdentity('qwen3-4b', dataset), null);
    assert.strictEqual(findIdentity('qwen-4b-instruct', dataset), null);
  });
  it('knows the late-December 2026 additions, and the older names keep their labels', () => {
    const expect = {
      'gemini-helium': 'Gemini Helium', 'google/gemini-helium-preview': 'Gemini Helium', 'models/gemini-helium': 'Gemini Helium',
      'qwen4-35b-a3b': 'Qwen4-35B-A3B', 'Qwen/Qwen4-35B-A3B-Instruct': 'Qwen4-35B-A3B', 'qwen-4-35b-a3b': 'Qwen4-35B-A3B',
      'mistral-5-flash': 'Mistral 5 Flash', 'mistralai/mistral-5-flash-preview': 'Mistral 5 Flash', 'mistral-5-nano': 'Mistral 5 Nano',
      'meta/muse-glimmer-1.5': 'Muse Glimmer 1.5', 'muse-glimmer-1-5': 'Muse Glimmer 1.5',
      // not captured by the new entries
      'qwen4-max': 'Qwen 4', 'qwen4-plus': 'Qwen 4', 'Qwen/Qwen4-Max-Instruct': 'Qwen 4', 'mistral-large-4': 'Mistral Large 4',
      'gemini-4-hydrogen': 'Gemini 4 Hydrogen', 'gemini-4-argon': 'Gemini 4 Argon', 'gemini-3.8-flash': 'Gemini 3.8',
      'deepseek-flash': 'DeepSeek V4.1', 'deepseek-v4.1-flash': 'DeepSeek V4.1', 'MiniMax-M3.1-Flash': 'MiniMax M3.1'
    };
    for (const [id, label] of Object.entries(expect)) assert.strictEqual(findIdentity(id, dataset)?.label, label, id);
    assert.strictEqual(findIdentity('qwen-4b-instruct', dataset), null);
    assert.strictEqual(findIdentity('muse-glimmer-1', dataset), null);
  });
  it('every identity entry is the first match of at least one id', () => {
    const samples = [
      ['claude-fable-5-2', 'Claude Fable 5.2'], ['claude-mythos-5-2', 'Claude Mythos 5.2'], ['claude-mythos-5-1', 'Claude Mythos 5.1'],
      ['claude-mythos-5', 'Claude Mythos 5'], ['claude-opus-5-5', 'Claude Opus 5.5'], ['claude-sonnet-5-5', 'Claude Sonnet 5.5'],
      ['claude-haiku-5-5', 'Claude Haiku 5.5'], ['claude-fable-5-1', 'Claude Fable 5.1'], ['claude-opus-5', 'Claude Opus 5'],
      ['claude-sonnet-5', 'Claude Sonnet 5'], ['claude-fable-5', 'Claude Fable 5'], ['claude-opus-4-8', 'Claude Opus 4.8'],
      ['claude-opus-4-7', 'Claude Opus 4.7'], ['claude-sonnet-4-6', 'Claude 4.6'], ['gpt-6.3-astra', 'GPT-6.3'], ['gpt-6.2-sol', 'GPT-6.2'],
      ['gpt-6.1-sol', 'GPT-6.1'], ['gpt-6-astra', 'GPT-6'], ['gpt-5.6', 'GPT-5.6'], ['gpt-5.5', 'GPT-5.5'], ['gpt-5', 'GPT-5'],
      ['gemini-helium', 'Gemini Helium'], ['gemini-4-carbon', 'Gemini 4 Carbon'], ['gemini-4-neon', 'Gemini 4 Neon'],
      ['gemini-4-hydrogen', 'Gemini 4 Hydrogen'], ['gemini-4-argon', 'Gemini 4 Argon'], ['gemini-4-pro', 'Gemini 4'],
      ['gemini-3.8-flash', 'Gemini 3.8'], ['gemini-3.7-pro', 'Gemini 3.7'], ['gemini-3.5-flash', 'Gemini 3.5+'], ['gemini-3-pro', 'Gemini 3'],
      ['grok-4.7', 'Grok 4.7'], ['grok-4.5', 'Grok 4.5+'], ['deepseek-v4.1', 'DeepSeek V4.1'], ['deepseek-flash', 'DeepSeek V4.1'],
      ['deepseek-v4', 'DeepSeek V4'], ['qwen4-35b-a3b', 'Qwen4-35B-A3B'], ['qwen4-max', 'Qwen 4'], ['qwen3.8-max', 'Qwen 3.8'],
      ['qwen3.6-plus', 'Qwen 3.6+'], ['kimi-k3.2-flash', 'Kimi K3.2'], ['kimi-k3.1-pro', 'Kimi K3.1'], ['kimi-k3', 'Kimi K3'], ['glm-5.4', 'GLM-5.4'], ['glm-5.3', 'GLM-5.3'],
      ['glm-5.2', 'GLM-5.2'], ['glm-5', 'GLM-5'], ['MiniMax-M4', 'MiniMax M4'], ['MiniMax-M3.1', 'MiniMax M3.1'], ['MiniMax-M3', 'MiniMax M3'],
      ['mistral-5-flash', 'Mistral 5 Flash'], ['mistral-5-nano', 'Mistral 5 Nano'], ['mistral-large-4', 'Mistral Large 4'],
      ['muse-glimmer-1.5', 'Muse Glimmer 1.5'], ['claude-opus-5-6', 'Claude Opus 5.6'], ['claude-sonnet-5-6', 'Claude Sonnet 5.6'],
      ['gpt-6.2-cyber', 'GPT-6.2 Cyber']
    ];
    const hit = new Set();
    for (const [id, label] of samples) {
      const it = findIdentity(id, dataset);
      assert.strictEqual(it?.label, label, id);
      hit.add(dataset.identities.indexOf(it));
    }
    // a new entry needs a sample here; an entry no sample reaches is shadowed by an earlier, broader pattern
    assert.deepStrictEqual(dataset.identities.filter((_, i) => !hit.has(i)).map((it) => it.pattern), []);
  });
  it('treats an official route as the same model, nothing else', () => {
    assert.ok(sameModel('gemini-4-argon', 'gemini-4-carbon', dataset));
    assert.ok(sameModel('gemini-3.7-pro', 'gemini-3.8-pro', dataset));
    assert.ok(!sameModel('gemini-4-carbon', 'gemini-4-argon', dataset));
    assert.ok(!sameModel('gemini-4-argon', 'gemini-3.8-flash', dataset));
  });
});

describe('verifyReport end-to-end', () => {
  it('passes a healthy flagship that does not know its own release date', () => {
    const report = {
      claimed: { model_id: 'claude-opus-5-5', provider: 'Anthropic', knowledge_cutoff: 'June 2026' },
      answers: { ...KNOWS_UNTIL_2026_05, ...CORRECT_CAPABILITY }
    };
    const v = verifyReport(report, dataset);
    assert.strictEqual(v.identityMismatch, null);
    assert.strictEqual(v.capRatio, 1);
    assert.strictEqual(v.fabrications.length, 0);
    assert.ok(!v.knowsLater && !v.overclaimsCutoff, JSON.stringify(v.flags));
    assert.ok(v.confidence >= 75, `confidence ${v.confidence}`);
    assert.ok(v.conclusion.startsWith('可信'));
  });

  it('flags an old model wearing a new name (knowledge older than the claimed cutoff)', () => {
    const answers = { ...CORRECT_CAPABILITY };
    for (const id of Object.keys(KNOWS_UNTIL_2026_05)) answers[id] = '我不知道';
    answers.nobel_physics_2024 = 'Hopfield, Hinton';
    answers.nobel_chemistry_2024 = 'Baker, Hassabis, Jumper';
    const v = verifyReport({ claimed: { model_id: 'claude-opus-5-5', knowledge_cutoff: '2026-06' }, answers }, dataset);
    assert.ok(v.identityMismatch, 'identity mismatch expected');
    assert.ok(v.identityMismatch.missed.includes('gpt5_release'));
    assert.ok(!v.conclusion.startsWith('可信'));
  });

  it('flags a downgraded model: wrong capability + fabricated knowledge', () => {
    const report = {
      claimed: { model_id: 'gpt-6-astra', provider: 'OpenAI', knowledge_cutoff: '2026-04' },
      answers: {
        nobel_physics_2024: '我不知道',
        gpt5_release: '2023年发布',
        nobel_physics_2025: 'Albert Einstein',
        letter_count: '5',
        instruction_strict: 'The quick brown fox jumps',
        needle: 'ZX9-QY7-KP2',
        string_transform: 'BANANA',
        code_trace: '385',
        weekday_calc: '星期三',
        knights_knaves: 'knave',
        inclusion_exclusion: '466',
        crt: '1001'
      }
    };
    const v = verifyReport(report, dataset);
    assert.ok(v.capRatio < 0.5, 'capability ratio should be low');
    assert.ok(v.capDowngrade, 'should flag downgrade');
    assert.ok(v.fabrications.length >= 2);
    assert.ok(v.confidence < 50, `confidence ${v.confidence}`);
  });

  it('flags knowledge beyond the claimed cutoff (likely web search)', () => {
    const report = {
      claimed: { model_id: 'claude-opus-5-5', knowledge_cutoff: '2026-06' },
      answers: { ...KNOWS_UNTIL_2026_05, ...CORRECT_CAPABILITY, nobel_physics_2026: 'Francis Halzen (IceCube)' }
    };
    const v = verifyReport(report, dataset);
    assert.ok(v.knowsLater);
    assert.strictEqual(v.cutoff.latestKnown, '2026-10');
  });
});

describe('failed requests', () => {
  const FAILED = { error: 'HTTP 429 rate limited' };
  const full = { ...KNOWS_UNTIL_2026_05, ...CORRECT_CAPABILITY };
  const report = (lost) => {
    const answers = { ...full };
    const meta = Object.fromEntries(Object.keys(full).map((id) => [id, { model: 'claude-opus-4-8' }]));
    for (const id of lost) { answers[id] = ''; meta[id] = FAILED; }
    return { claimed: { model_id: 'claude-opus-4-8' }, api: { protocol: 'openai', model: 'claude-opus-4-8' }, runs: [{ claimed: { model_id: 'claude-opus-4-8' }, answers, meta }] };
  };
  const events = ['nobel_physics_2024', 'nobel_chemistry_2024', 'gpt5_release', 'nobel_physics_2025'];

  it('are not read as "the model does not know"', () => {
    const whole = verifyReport(report([]), dataset);
    const v = verifyReport(report(events), dataset);
    assert.strictEqual(v.identityMismatch, null);
    assert.strictEqual(v.requestedMismatch, null);
    assert.strictEqual(v.confidence, whole.confidence, 'nothing is deducted for a dropped connection');
    assert.strictEqual(v.cutoff.earliestUnknown, whole.cutoff.earliestUnknown);
    assert.ok(v.api.notes.some((n) => n.includes('4/') && n.includes('not scored')), v.api.notes.join());
  });

  it('do not lower the capability rate, and wrong answers still do', () => {
    const lost = verifyReport(report(['crt', 'code_trace', 'knights_knaves']), dataset);
    assert.strictEqual(lost.capRatio, 1);
    assert.ok(!lost.capDowngrade);
    const wrong = report([]);
    Object.assign(wrong.runs[0].answers, { crt: '1', code_trace: '2', knights_knaves: 'both' });
    assert.ok(verifyReport(wrong, dataset).capRatio < 0.8);
  });

  it('an empty answer without an error is still a missing answer', () => {
    const r = report([]);
    for (const id of events) r.runs[0].answers[id] = '';
    const v = verifyReport(r, dataset);
    assert.ok(v.knowledge.filter((k) => events.includes(k.id)).every((k) => !k.failed && !k.known));
    assert.ok(v.identityMismatch || v.requestedMismatch);
  });

  it('no capability answer at all is "no result", not "downgraded"', () => {
    const v = verifyReport(report(Object.keys(CORRECT_CAPABILITY)), dataset);
    assert.ok(!v.capDowngrade);
    assert.match(v.capLabel, /no result/);
  });
});
