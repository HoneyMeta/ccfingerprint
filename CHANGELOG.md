# Changelog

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
