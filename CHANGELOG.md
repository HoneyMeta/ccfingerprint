# Changelog

## 2.13.0 (2026-12-27)

- `ccfp run` / `ccfp watch`, push messages: `"notify"` in the config sends a message to a Feishu / Lark, DingTalk, WeCom, Slack or Discord group, or as JSON to any other webhook, when an endpoint changed since its previous run, starts failing, drops below `fail_under`, or gets another anchor verdict. A failure, a score under the limit and an anchor verdict are told once when they start and once when they end, not every round. `"on": "always"` sends a message every round.
- Entry: `{ "url_env": "CCFP_WEBHOOK", "secret_env": "CCFP_WEBHOOK_SECRET", "type": "feishu", "on": "change" }`, a list of them, or just the variable name. Only `url_env` is required; the service is recognised by the host. `secret_env` is for the "signature" setting of Feishu / Lark and DingTalk robots. A webhook URL or secret written into the config is refused, and neither appears in output, reports or error messages.
- `<out_dir>/notify-state.json` keeps, per group, what was already said. A message that could not be delivered (three attempts) is sent along with the next one, and `ccfp run` exits with code 1.
- `ccfp notify --config <file>` sends a test message to every group and shows the service's own error. `--no-notify` (run, watch) skips the messages once.
- Messages hold endpoint names, scores and what changed, in the language of the run; no key, no base URL, no path. Names an endpoint returns cannot mention people in the group (Feishu `<at>`, Slack `<!channel>`, Discord mentions).
- Tested against a local server, and against the six real services (Feishu and Lark counted separately) with invalid addresses: each answered with its own "invalid webhook" error. Delivery to a real group and the signature check were not tested.
- Identity table: Kimi K3.2 (Kimi K3.2 Flash, 2026-12-22; https://www.kimi.com/en/blog/kimi-k3-2-flash). It used to be taken for Kimi K3. The vendor has not published an API model id yet; any id with `kimi-k3.2` in it matches. The dataset version stays 2.12.0, so histories and baselines continue.
- Version-change log checked up to 2026-12-27: no new entries.

## 2.12.0 (2026-12-23)

- Identity table: Claude Opus 5.6 and Claude Sonnet 5.6 (`claude-opus-5-6`, `claude-sonnet-5-6`; released 2026-12-21, reliable knowledge cutoff October 2026, 1M context, 128K output, efforts low / medium / high / xhigh / max; https://platform.claude.com/docs/en/about-claude/models/overview) and GPT-6.2 Cyber (`gpt-6.2-cyber`, 2026-12-21, Responses API, approved organisations only; https://developers.openai.com/api/docs/changelog).
- `ccfp verify` / `ccfp probe`, version check: whether an endpoint sold as Claude Opus 5.6 or Sonnet 5.6 looks like the 5.5 before it. The must-know check cannot see that swap, because 5.5 knows nearly everything 5.6 must know. The new check counts the exact answers to events between what 5.5 reliably knows and the 5.6 cutoff. None: "looks like the previous version", a soft flag (−10; not added when the identity check already says the backend is older). One: undecided. Two or more: no sign of 5.5. Any event after the official 5.5 cutoff (June 2026): not 5.5, unless web search was used. Shown in the verdict and as `version_check` in `--json`. It runs only when the table has the direct predecessor and the two official cutoffs are at least 3 months apart, and when at least 3 of the events were answered.
- What the check can and cannot do. Measured on 2026-12-23 with `claude -p`, one question per call, no tools, on the four events both versions were asked in both languages. Opus 5.6: 4 of 4 in Chinese and English. Opus 5.5: 0 of 4 in Chinese; in English 0 of 4, except one run that also got DeepSeek V4. Sonnet 5.6: 4 of 4 in English, 3 of 4 in Chinese. Sonnet 5.5: 0 of 4 in Chinese, but 3 of 4 in English, so an English run does not expose Sonnet 5.5 sold as 5.6; use `--lang zh`, or compare with the official API. A few runs per model, not a benchmark.
- Identities can carry `horizon`, the last month the model must know about, where the rule of thumb (cutoff − 4 months) asks too much: Claude Opus 5.6 has 2026-04, because the real model did not reliably answer mid-2026 events when asked one question at a time.
- Knowledge probes: 5 new ones, the 2025 Turing Award (announced 2026-03) and the 2026 Abel Prize (2026-03), both in the quick set; the DeepSeek V4 release (2026-04), the 2026 NBA champion (2026-06) and the 2026 World Cup final (2026-07) in the full set. `ccfp probe` now sends 40 requests (`--quick`: 19) plus the canaries.
- `ccfp models <id>`: "Told apart from" names the previous version and the number of separating probes (`told_apart_from` in `--json`).
- Dataset 2.12.0. `--baseline` reports and the canary comparison in the probe history need the same dataset, so both resume after one run with 2.12.0; `/fingerprint` users run `ccfp init` again. `ccfp baseline` anchors are unaffected.
- Version-change log checked up to 2026-12-23: no new entries.

## 2.11.0 (2026-12-20)

- `ccfp baseline check`, official API vs this route: when a check on a non-official route (the official / other split of community submissions: exact vendor hosts over https) is suspect or confirmed, the same anchor's usable checks on the official route are read from `<name>.checks.jsonl`: those of the last 7 days, and none from before a logged version change of the model (below). The latest one decides: normal → "the change is only on this route"; suspect / confirmed → "the official side changed as well, `--repin` first"; none → the command to run one (`ccfp baseline check --name <name>`, with `--base-url <official base URL>` when the anchor is not on the official API). Under one anchor the official API and a relay are already two series, so the official verdict is the official side measured against the same anchor. No request is made. `--json`: `official_comparison` (`outcome`, `since`, `since_change`, `official_checks`, `latest`, `anchor_route`, `message`) or `null`.
- Official version-change log `src/vendor-changes.json`, shipped with the package: per entry `date`, `vendor`, the affected ids (`models`, compared case-insensitively, a `vendor/` or `models/` prefix ignored), `from`, `to`, `note` / `note_zh` and the `source` link; `records_up_to` for the whole table. Entries: 2026-12-14 DeepSeek, `deepseek-flash` now serves DeepSeek-V4.1-Flash-1214, was 1017 (https://api-docs.deepseek.com/updates); 2026-12-15 Google, `gemini-4-argon` is routed to `gemini-4-carbon` (https://aistudio.google.com/docs/changelog). Gemini Helium succeeds Gemini 4 Hydrogen, but Google does not say hydrogen is routed to it, so it has no entry.
- `ccfp models --changes [id]`: the log with "records up to <date>" and every source link (`--lang`, `--json`); a model without entries gets "No change of … on record" plus the reminder that the table lags behind. `ccfp models <id>` shows the id's entries (`version_changes` in `--json`).
- `ccfp baseline check`, vendor version change: a hint only when the verdict is suspect / confirmed or the returned `model` has a new value, and the log has a change of the checked model or the anchor's model with anchor day < change day ≤ check day (UTC days). Worded by route, official only when both the anchor's and this check's endpoint are official: "The vendor switched versions on 12-14; this change very likely comes from the vendor. Consider `--repin`." / "The anchor was recorded before the vendor's version change, so it is stale; this difference can't be attributed to the vendor or to the route. First `--repin` on the official API, then compare the relay to the new anchor." (each in Chinese and English, with the entry and its source). Left out when an official check after the change is still normal (the comparison says more). No entry gives no hint, never a conclusion about the relay. `--json`: `vendor_change` (`route`, `records_up_to`, `changes`, `message`) or `null`.
- `ccfp run` / `watch`, `ccfp history` and `ccfp probe --history`: a run flagged as changed since the previous run of the same endpoint gets the hint when a logged change of its model falls between the two runs; the previous run plays the anchor ("The previous run was before the vendor's version change; this difference can't be attributed to the vendor or to the route. Probe the official API first, then compare the relay with it."). In the summary, on stderr, in `ccfp history` and as `vendor_change` in `--json`.
- The `model-field` signal of `baseline check` says "the provider may have switched versions" only when the anchor itself is on the official route (before: whenever the check used the anchor's endpoint, a relay included).
- Identity table: Gemini Helium (`gemini-helium`, released 2026-12-18, 1,048,576-token context; https://blog.google), Qwen4-35B-A3B (2026-12-03; matched before Qwen 4), Mistral 5 Flash and Mistral 5 Nano (2026-12-17, preview; https://mistral.ai/news/mistral-5), Muse Glimmer 1.5 (2026-12-18, open weights; https://research.meta.ai). `deepseek-flash` keeps release month 2026-09: the vendor publishes no knowledge cutoff for the 1214 checkpoint, and a refreshed checkpoint need not know later events, so `verify` does not expect more of it. `ccfp iq`: `helium` is a light model name and Gemini Helium always thinks (`frontier: false, reasoning: true`). Tests resolve one id per identity entry, so an entry shadowed by an earlier pattern fails.
- Dataset 2.11.0 (identities only, no new probes). Anchors are unaffected: the generator id does not include the dataset. Probe history compares canary tokens and knowledge only within one dataset, and `--baseline` needs the same dataset, so both resume after one run with 2.11.0; `ccfp verify` notes a `/fingerprint` report from an older dataset until `ccfp init` is run again.
- `routeOf` lives in `src/route.js` (still exported by `community-client.js`).

## 2.10.0 (2026-12-15)

`baseline` and `community` implement the proposal of @xiaoyumuxi in #3.

- `ccfp iq` reports carry `generator`, an id of the task generator, grader and prompt wording for the report's level (`<IQ_VERSION>.<12 hex>`: a hash of what the generator yields for 16 fixed seeds and of what the grader returns for 10 reply shapes per task, not of the source text). Also in `--json`, history lines and the Markdown header; `api.max_tokens` is recorded. A baseline from another generator gets the note `baseline-generator`; `--history` does not compare scores across generators. Reports from 2.6.0–2.9.0 have no id and work as before.
- `ccfp baseline pin`: record an anchor for an endpoint: 10 rounds (`--rounds`, minimum 6) at `--level quick`, a fresh seed every round, 121 requests. Stored in `ccfp-baselines/<name>.json` with the locked parameters (protocol, level, language, reasoning effort, thinking budget, max tokens, context size, generator), the returned `model` values and per-task results; no key, prompt or answer. Prints the smallest lasting drop the anchor can detect. `--repin` adds a new anchor and keeps the old ones.
- `ccfp baseline check`: one round (13 requests) on new tasks under the anchor's parameters, against the anchor's endpoint or another one (`--base-url`, `--model`). Results accumulate in `<name>.checks.jsonl` per endpoint. The most recent 1, 2, 4, 8 … and all checks are compared with everything before them: exact stratified test on pass counts, van Elteren test on reasoning (or completion) tokens. Verdict normal / suspect / confirmed: accuracy p ≤ 2e-4 / ≤ 2e-5; tokens p ≤ 1e-5 and ratio ≤ 80% / p ≤ 1e-6 and ratio ≤ 70%; a lost long-context needle, a new returned `model` value (reported once) and missing reasoning tokens are signals. Markdown, `--json`, `--html`; `--fail-on-drift` (confirmed) and `--fail-on-suspect` exit with code 2. A different generator or an edited anchor file is refused.
- `ccfp baseline show`: the lines in a directory; for one line the anchor chain, each anchor compared with the one before, and the recent checks.
- `ccfp run` / `ccfp watch`: `"anchor": "<name>"` on an endpoint runs the check, adds it to the summary and to the drift list.
- `ccfp community submit` (opt-in): preview of a comment holding one round's per-task pass / token numbers and the test parameters; `--yes` posts it to the submissions thread through an installed, logged-in `gh`, otherwise it is pasted by hand. Never uploaded: key, base URL, host, relay model alias, prompts, answers. `ccfp community compare` and `ccfp baseline check --community` read `community.json` (GitHub raw, Gitee mirror as fallback, 3-hour cache) and say whether the official side changed, your line is below the official submissions, or there is not enough data (fewer than 5 accounts or 10 rounds). Relay aliases that the identity table does not know are refused, so a private name cannot leak.
- `.github/workflows/community-baseline.yml` + `.github/scripts/community-aggregate.mjs`: every 3 hours, read the "Community Baseline" discussion category and publish `community.json` on the `community-data` branch: one entry per account, group and UTC day, accounts older than 30 days, runs posted within 48 hours, comments edited more than an hour after posting ignored, at most a third of a group from one account, outlier accounts dropped, no claim when the accounts disagree. `.github/workflows/test.yml`: tests on Node 20 / 22 / 24.

## 2.9.0 (2026-12-13)

- Self-test record: `ccfp verify` and `ccfp probe` write `ccfp-records/<YYYYMMDD-HHmmss>-<model>.md` next to `--output` (local time, `-2`, `-3` … on a clash) with the verdict, the score breakdown (start at 100, every deduction with its reason, `v.deductions`) and the whole process: every question, the model's answer (one line, 300 characters, 120 when the text would pass 12,000), the reference answer and ccfp's mark. The directory gets `.gitignore` and `.ignore` (`*`) on first use, because the files carry reference answers. `--record <file>` sets the path, `--no-record` turns it off; a write error is a warning, never a failed verdict. `--json` output gains `record`.
- Cross-check text: for a `/fingerprint` report, `ccfp verify` ends with "自测结果和过程在 <path>，复制下面文字到其它模型（如 Claude Code、ChatGPT、Antigravity 等）可进行交叉判断。" (English: "The self-test result and process are at <path>. Copy the text below into another model (e.g. Claude Code, ChatGPT, Antigravity) for a cross-check.") and the text between two `========` lines. The reviewer gets the claimed identity, the identity-table entry, the requested model for probe reports, every question / answer / reference / mark and the signature, but not ccfp's score, verdict or flags, and is asked to reply as `CCFP-CROSSCHECK v1`. Answers are defused (no code fences, no delimiter lookalikes). `--no-crosscheck` keeps it in the file only; `ccfp probe` prints one pointer line unless `--crosscheck` is given.
- `/fingerprint` prompt: the closing step tells the assistant to show the verdict, repeat the notice and pass the text on in one code block word for word, without doing the cross-check itself; new rule: an earlier run's output in the same conversation invalidates the run; earlier records and verdicts are named among the files not to read. Re-run `ccfp init` after upgrading.
- Scoring: month checks return `'partial'` only for a stated month at most 3 months off and `'year'` for the right year with no month. A year-only answer is neither known nor fabricated (it used to count as known, so an old model guessing "2026" for every unknown release could pass as a newer one); a right year with a month further off is wrong. `knowsLater` uses exact answers only.
- `ccfp verify` follows the report's `lang` when `--lang` is not given.

## 2.8.0 (2026-12-12)

- GPT-6.3 Astra (`gpt-6.3-astra`, released 2026-12-11, knowledge cutoff 2026-05) in the identity table. Identities can carry the published `context`, `max_output`, `input` types and reasoning `efforts`; `ccfp models` shows them.
- `ccfp probe`: the requested model (`--model`) drives the identity self-check too. Before, a backend that did not state its model id skipped the check and could score 100 while knowing nothing the requested model must know. Counted once when the self-declared identity fails the same check; a different self-declared identity is a note. Exact answers about two or more events dated at least two months after the requested model's official cutoff are a soft flag (−10; skipped when the claimed-cutoff check already fired). Events between the must-know horizon and the cutoff are reported as a note, not scored.
- `--api responses` for `probe`, `iq` and `run`: OpenAI Responses API (`/v1/responses`, `instructions` + `input`, `store: false`), text from `output_text` parts, reasoning summaries, `usage.output_tokens_details.reasoning_tokens`, `incomplete_details.reason` as the finish reason, a 200 response with `status: "failed"` as an error; `resp_…` id note for GPT models; `OPENAI_API_KEY` fallback.
- `ccfp probe --audio [--audio-seed n]` (experimental, Responses API only): three generated beep-count clips (16 kHz mono WAV, `input_audio` with a data URL), new for every seed. Scored only when the requested model is published with audio input: an endpoint that accepts the audio but cannot count is a soft flag (−10); rejected audio requests are a note.
- `ccfp iq`: `--reasoning-effort` maps to `reasoning.effort` on the Responses API (`--thinking-budget` is refused there); an effort value the model does not list is sent with a warning. `--effort-check` (with high / xhigh / max) reruns the hard tasks at `low`; median reasoning tokens within 1.2× of each other give the soft flag `effort-ignored`, strong when an official `--baseline` with its own effort check differs 2× or more. `ccfp run` passes `effortCheck` from the `iq` options.
- Fix: a long output cut by Gemini's `MAX_TOKENS` (or the Responses API's `max_output_tokens`) was reported as the model stopping by itself; finish reasons are compared case-insensitively.
- `probe` and `run`: when every request fails, no verdict is given (empty answers used to read as a downgrade); HTTP 404/405 on every request on the Responses protocol suggests `--api openai`.
- Dataset 2.8.0: knowledge probe `gpt63_release` (2026-12), not in the quick set. Reports, baselines and history from older datasets are not comparable.

## 2.7.0 (2026-12-08)

- Identity table to December 2026: Gemini 4 Carbon / Neon / Hydrogen / Argon, GPT-6.2, MiniMax M4, Qwen4-Max, GLM-5.4, Mistral Large 4, the `deepseek-flash` alias. Corrected release months: Gemini 4 (2026-10), DeepSeek V4.1 (2026-09). Grok 4.7 cutoff 2026-05. Small Qwen checkpoints (`qwen-4b`) do not match Qwen 4.
- `--api gemini` for `probe`, `iq` and `run`: native `generateContent` (`x-goog-api-key`; key fallback `GEMINI_API_KEY`, `GOOGLE_API_KEY`), thought parts dropped from the answer, `thoughtsTokenCount` as reasoning tokens (also counted in completion tokens), `modelVersion` / `responseId`, `finishReason` or `promptFeedback.blockReason`.
- `endpointUrl` keeps OpenAI-compatible bases ending in `/v1beta/openai` (Gemini) and `/vN`; before, Gemini's compatible base became `…/openai/v1/chat/completions`.
- MiniMax: `base_resp.status_code` ≠ 0 is a request error (retried on 1002) instead of an empty answer. Response-id format check is per vendor: `msg_…` for Claude on the Messages protocol, 32 hex digits for MiniMax on either protocol; other models are not checked (before, any non-`msg_` id on the Messages protocol was noted, which flagged MiniMax's own endpoint). No `reasoning_content` note for DeepSeek / Qwen / Kimi / GLM / MiniMax, whose APIs return it themselves.
- `routes_to` in `identities`: a returned `model` the vendor officially routes the requested id to (Gemini 4 Argon → Carbon, Gemini 3.7 → 3.8) is a note, not a mismatch.
- `ccfp iq`: `--reasoning-effort` maps to `output_config.effort` (+ `thinking: {type: "adaptive"}` for Claude 4.6 and later) on the Anthropic protocol and to `thinkingConfig.thinkingLevel` on Gemini; `--thinking-budget` maps to Gemini's `thinkingBudget` and is refused before any request for Claude 4.7 and later (the API returns 400). Anthropic `max_tokens` default 16000 with an effort set. `ccfp run` skips iq for such an endpoint with the reason.
- `ccfp iq`: fixed the light-model pattern matching "gemini" and "minimax" (both contain "mini"), so Gemini and MiniMax flagships now get frontier expectations; `gemini-4-hydrogen` counts as light. Gemini 3+ (except lite) counts as a reasoning model. Thinking blocks that carry only a signature count as reasoning seen. The "official API reports reasoning_tokens" wording is used only for GPT / o-series and `--api gemini`.
- `ccfp models [id] [--json]`: the identity table, or how one id resolves (release, cutoff, routes, knowledge horizon and the probes it must know, response-id format, iq class).
- Dataset 2.7.0: knowledge probes `deepseek_v41_flash` (2026-09), `gemini4_release` (2026-10), `gpt62_release` and `qwen4_max` (2026-11), none in the quick set. Reports, baselines and history from older datasets are not comparable.

## 2.6.0 (2026-11-24)

- `ccfp iq`: downgrade check. Reasoning tasks at three levels generated from a seed on every run (no memorising, no cached answers), graded exactly; reasoning tokens of the hard tasks for reasoning models; needle-in-a-haystack at a set size (start / middle / end) plus billed prompt tokens; optional `--long-output` cap check; output speed; `--rounds` for intermittent downgrades; `--baseline` against an official run with the same `--seed`; `--history` drift (score, reasoning tokens, context, output). Levels quick / standard / full (12 / 23 / 46 tasks).
- Hidden-prompt detection: requests billed far more prompt tokens than their text can tokenize to carry a hidden prompt; when only some requests do, requests are split between channels, and the pass rates of both groups are compared.
- `--reasoning-effort` (OpenAI protocol) and `--thinking-budget` (Anthropic) for `ccfp iq`.
- `ccfp iq --sheet` / `--grade`: a paste-in task sheet for chat apps without an API (e.g. the ChatGPT web app) and grading of the reply.
- `ccfp run` / `watch`: `"iq": true` or an options object per endpoint or at the top level; same tasks for every endpoint in a run, compared with the baseline endpoint; `iq-history.jsonl`; a downgrade table in the summary.
- `parseResponse` now records reasoning tokens, reasoning text length and the finish reason.

## 2.5.1 (2026-11-24)

- Fix [#2](https://github.com/HoneyMeta/ccfingerprint/issues/2): `ccfp init --ai codex` wrote `agents/openai.yaml` with `policy.allow_implicit_invocation: false`, which makes Codex hide the skill from the model's skill list, so Codex said it had no `fingerprint` skill. The yaml now carries only the display name; the skill description says to run only when the user invokes it (`/fingerprint` or `$fingerprint`). Re-run `ccfp init --ai codex` to replace an old yaml.
- README: quote `$fingerprint` with single quotes in `codex exec`.

## 2.5.0 (2026-11-22)

- `ccfp run --config <file>`: probe several endpoints from one JSON config, compare each relay with an official endpoint probed in the same run (`"baseline": "<endpoint name>"`), write one report per endpoint plus `summary.md` / `summary.html`. API keys stay in environment variables; a config containing a key is refused. An endpoint with a missing key is skipped and listed; the rest still run.
- `ccfp watch --config <file> --every 6h [--times n]`: `run` on a timer.
- History and drift detection: `ccfp probe --history <file>` and every `run` append one JSON line per endpoint. Changes since the previous run of the same endpoint are flagged: canary prompt-token count, new `model` field, self-declared identity, rotating routing appearing, worse verdict (strong); confidence −15, capability −25 points, demonstrated knowledge 6+ months older (soft). `--fail-on-drift` exits with code 2.
- `ccfp history [file]`: per-endpoint timeline with the changes, as Markdown, `--json` or `--html`.
- `--html <path>` on `verify`, `probe`, `compare`, `history`: a self-contained, shareable HTML report with a verdict badge and light/dark mode.
- Tests pin the Claude 5 family ids (`claude-opus-5-5`, `claude-sonnet-5-5`, `claude-haiku-5-5`, `claude-fable-5-2`) in dated, `anthropic/…`, Bedrock and `[1m]` forms.

## 2.4.0 (2026-11-12)

- `ccfp probe`: probe an OpenAI-compatible or Anthropic endpoint directly; API signals (returned `model`, prompt-token stability, `<think>` tags, response ids).
- Rotating-routing detection (`--runs`), official baselines (`--baseline`), `ccfp compare`, `--json` / `--fail-under`, `--quick`.
- Identity table updated to November 2026.

## 2.3.1 (2026-10-08)

- Install from GitHub via the AI assistant; the npm package is no longer maintained.

## 2.3.0 (2026-10-08)

- Real `/fingerprint` commands for 14 assistants; never overwrites user files; fixed identity check; dataset 2026-10.

## 2.2.0 (2026-06-28)

- A single `/fingerprint`: the AI runs `ccfp verify` itself.

## 2.1.0 (2026-06-28)

- Knowledge anchors refreshed to mid-2026; identity self-knowledge check.

## 2.0.0 (2026-06-28)

- Redesign: capability probes plus deterministic local scoring.
