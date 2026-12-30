<div align="center">

<img src="docs/assets/banner-en.gif" alt="CCFingerprint: catch swapped and downgraded AI models" width="100%" />

<h3>Is your AI model really the one you paid for?</h3>

<p>The model answers a set of probes and a <b>local script scores them deterministically</b>: no trust in what the
model says about itself, and it never grades itself.<br/>Swapped models, downgrades, disabled reasoning, truncated
context behind an API relay: one command tells you.</p>

[![Stars](https://img.shields.io/github/stars/HoneyMeta/ccfingerprint?style=flat-square&logo=github&color=yellow)](https://github.com/HoneyMeta/ccfingerprint/stargazers)
[![Release](https://img.shields.io/github/v/release/HoneyMeta/ccfingerprint?style=flat-square&color=blue)](https://github.com/HoneyMeta/ccfingerprint/releases)
[![Node](https://img.shields.io/badge/node-%3E%3D20-339933?style=flat-square&logo=node.js&logoColor=white)](package.json)
[![Assistants](https://img.shields.io/badge/AI%20assistants-14-8A2BE2?style=flat-square)](#-supported-ai-assistants)
[![License](https://img.shields.io/github/license/HoneyMeta/ccfingerprint?style=flat-square)](LICENSE)
[![Last commit](https://img.shields.io/github/last-commit/HoneyMeta/ccfingerprint?style=flat-square)](https://github.com/HoneyMeta/ccfingerprint/commits)

[中文](README.md) · **English** · 🌐 [Website](https://honeymeta.com/ccfingerprint)

[Install](#-installation) · [How it works](#-how-it-works) · [Which model?](#-which-model-is-it-really-ccfp-identify--ccfp-ui) · [Test a relay](#-test-an-api-relay-directly-ccfp-probe) · [Downgrade check](#-downgrade-check-ccfp-iq) · [Anchor](#-long-term-anchor-ccfp-baseline) · [Community baseline](#-community-baseline-opt-in) · [Monitoring](#-monitor-several-relays-ccfp-run--ccfp-watch) · [Changelog](#-changelog)

</div>

> [!TIP]
> **New in v2.15: check the endpoint you are using right now.** `ccfp identify --local` reads the address, model and key that Claude
> Code, Codex and Gemini CLI use on this computer, so there is nothing to type. In `ccfp ui` it is one button, and a result can be
> saved as an image to share. [How to use it →](#check-the-endpoint-your-claude-code--codex-uses)

**Ever feel like your AI assistant suddenly got "dumber"? Suspect the model was secretly swapped and isn't actually what the provider claims?**

CCFingerprint makes the model answer a set of probes, then scores the answers **deterministically with a local script** — it does not rely on the model's self-declaration, and it never lets the model grade itself. This helps you tell whether the model behind your AI assistant is genuine, or has been quietly downgraded.

<p align="center">
  <img src="docs/assets/architecture-en.webp" alt="How CCFingerprint works: collect answers, score locally, verdict" width="100%" />
</p>

## ✨ Highlights

- **Ignores what the model claims.** The self-declared identity is only recorded. The verdict comes from what the
  model actually knows and can solve; scoring runs in a local script and the answer keys never reach the model.
- **Four ways to test**: type `/fingerprint` in any of 14 AI assistants; let `ccfp identify` name the model an endpoint
  resembles; point `ccfp probe` at an API relay; run `ccfp iq` for downgrades (tasks are generated fresh from a random seed, so
  they cannot be memorised).
- **A web page**: `ccfp ui` opens on your own computer, with an overview, single checks, a schedule and the history.
- **No address or key to type**: `ccfp identify --local` checks what Claude Code, Codex and Gemini CLI on this computer use now.
- **Reads the API's own signals**: returned `model` field, prompt token counts, `<think>` tags, response ids,
  reasoning tokens. Model swaps, rotating routes and injected hidden prompts leave traces here.
- **Compares against the official API**: save one run against the official endpoint as a baseline, then compare a
  relay: same tokenizer or not, a fixed number of extra tokens or not.
- **Keeps watching**: `ccfp run` / `ccfp watch` test many endpoints on a schedule and message your Slack, Discord, Feishu / Lark,
  DingTalk or WeCom group when one changes; works with cron and CI.
- **Catches a slow decline of the provider itself**: `ccfp baseline` keeps comparing with one fixed anchor, and the
  opt-in community baseline tells a change on the official side from a problem with your line.
- **Reports you can share**: Markdown, a self-contained HTML page (light/dark), JSON; CI-friendly exit codes.

## 🚀 Installation

Open your AI assistant (Claude Code / Codex / Cursor / Copilot …) in your project and tell it:

> **Install https://github.com/HoneyMeta/ccfingerprint**

The assistant follows the "Install steps for AI assistants" below.

### Install steps for AI assistants

1. Install the CLI straight from GitHub (needs Node.js 20+ and git):
   ```bash
   npm install -g github:HoneyMeta/ccfingerprint
   ```
2. In the user's project root, run `ccfp init` for the assistant you are (see the "Supported AI Assistants" table; add `--lang en` for English):
   ```bash
   ccfp init --ai claude --lang en   # Claude Code; use codex for Codex, cursor for Cursor, …
   ```
   Without permission for a global install, run it directly instead: `npx -y github:HoneyMeta/ccfingerprint init --ai claude --lang en`.
3. Tell the user to type `/fingerprint` (`$fingerprint` in Codex). Some clients need a restart or window reload before a new command shows up.

> ⚠️ The `ccfingerprint` package on npm is stuck at the old 1.1.0 and no longer maintained (it has no `ccfp verify`). **Do not use `npm install -g ccfingerprint`** — GitHub is the source of truth.

To install manually, run steps 1 and 2 yourself.

## ⚡ Usage (one step)

Once installed, type **`/fingerprint`** in your AI assistant (**`$fingerprint`** in Codex). The model will automatically:
1. answer every probe from its built-in knowledge;
2. write `ccfp-report.json`;
3. **run `ccfp verify ccfp-report.json` itself** (falling back to `npx -y github:HoneyMeta/ccfingerprint verify …`);
4. show you the deterministic verdict;
5. tell you **which file holds the result and the process** (`ccfp-records/<time>-<model>.md`);
6. give you a **cross-check text** to paste into another model (e.g. Claude Code, ChatGPT, Antigravity) for a second opinion.

> If an assistant cannot run terminal commands, the model writes `ccfp-report.json` and asks you to run `ccfp verify ccfp-report.json` manually.

After upgrading from an older version, run `ccfp init` again so the assistant follows the new closing steps.

### 🔁 Self-test record and cross-check

Besides `ccfp-verdict.md`, every `ccfp verify` writes a self-test record:

| File | What is in it |
|------|---------------|
| `ccfp-verdict.md` | The verdict (probe ids and marks only, no questions or answers); overwritten each time |
| `ccfp-records/<YYYYMMDD-HHmmss>-<model>.md` | The verdict + **how the score was reached** (start at 100, each deduction) + **the whole process**: every question, the model's own answer, the reference answer and ccfp's mark. A new file each run |

The second part of the record is also the cross-check text, and the command prints it at the end:

```text
The self-test result and process are at /your/project/ccfp-records/20261213-221530-claude-opus-5-5.md. Copy the text below into another model (e.g. Claude Code, ChatGPT, Antigravity) for a cross-check.
Prefer a model that is not served through the endpoint or account under test. The text contains reference answers, so start a new chat before running the fingerprint again.

======== ccfp cross-check text (copy from the next line and paste it into another model) ========
You are an independent reviewer. Below is every question and answer from another AI model (the "tested model") …
…
======== end of the cross-check text ========
```

- **What the reviewer sees:** the claimed identity, the identity table's release month and official cutoff for that model, every question with the answer, the reference answer and ccfp's mark, and the style signature. It does **not** see ccfp's score, verdict or flags, so it cannot simply agree with them. It replies in a fixed format (`CCFP-CROSSCHECK v1`): disagreements with the marks, the real knowledge boundary, whether the identity fits, and its own verdict.
- **Use a different source:** ideally another vendor's model, or at least not the relay or account under test. The reviewer's training data may be older than the probes; the text tells it that not having heard of something is not fabrication, and to go by the reference answers.
- **If they disagree:** take the more cautious verdict and get hard evidence with `ccfp probe` (direct endpoint test) or `ccfp iq` (downgrade check). The reviewer's opinion is advisory and does not change ccfp's score.
- **Against cheating:** the record contains reference answers. `ccfp-records/` carries its own `.gitignore` and `.ignore` (git and ripgrep-based assistants skip it); the prompt also tells the assistant not to read these files, and to ask for a new chat if an earlier run's output is already in the conversation.
- **Switches:** `--no-crosscheck` saves the file but does not print the text, `--no-record` saves no record, `--record <file>` picks the path. `ccfp probe` writes a record too and prints one line with its location; add `--crosscheck` to print the text. Without `--lang`, `verify` follows the report's language.

## 🧭 How it works

In one line: `ccfp init` installs the command → type `/fingerprint` in your assistant → the model answers, writes
`ccfp-report.json` and runs `ccfp verify` itself → you get the verdict and `ccfp-verdict.md`, all inside a single
`/fingerprint` (diagram at the top of this page).

The model answers four kinds of probes (the prompt contains **only the questions, never the answers**):

1. **Self-declaration** — model ID, provider, context length, cutoff. Recorded for comparison only; not trusted on its own.
2. **Knowledge-boundary probes** — date-anchored, time-sensitive questions used to infer the *real* cutoff, to catch confident fabrication, and to spot web lookups (knowing events after the claimed cutoff).
3. **Capability probes (downgrade detection)** — tiered, single-answer tasks (counting, strict instruction following, needle recall with a decoy, code tracing, calendar arithmetic, logic, number theory). A low pass-rate = likely swapped for a weaker model.
4. **Style fingerprint** — ASCII signature, for human reference.

`ccfp verify` reads the report offline, scores it against built-in answer keys, infers the real cutoff, computes the capability pass-rate, checks the claimed identity against the knowledge it demonstrates, and produces a 0–100 confidence score and a verdict (trustworthy / questionable / not trustworthy). **None of this scoring goes through the model under test.**

Reports written by `ccfp probe` also carry per-request API metadata (returned `model`, prompt/completion tokens, response id, latency, whether `<think>` appeared), and `verify` checks the items in the "API signals" table above. Multi-run reports are scored by their worst run.

## 🔎 Which model is it really? (`ccfp identify` / `ccfp ui`)

The model writes three lists of about 300 integers from 1 to 355 "off the top of its head". Every model has its own favourite numbers and its own order, and comparing them with a library of 90 models shows which one it resembles. A check usually takes 3 requests.

```bash
export CCFP_API_KEY="sk-..."          # PowerShell: $env:CCFP_API_KEY = "sk-..."
ccfp identify --base-url https://relay.example.com/v1 --model gpt-6.3-astra --lang en
ccfp identify --local --lang en       # check what Claude Code / Codex on this computer use now
ccfp ui --lang en                     # or do it in a local web page
```

<p align="center">
  <img src="docs/assets/ui-check-en.webp" alt="A result: conclusion, candidates, interface signals and the number stripes of each round" width="80%" />
</p>

| Result | Meaning |
|--------|---------|
| Match | The number habits fit the model you ordered |
| Version unclear | It is that model or a version with nearly the same habits, such as two dated releases of one model |
| Probably another model | At least two rounds point to the same other model, or one round does and the endpoint's own `model` field says the same |
| Not recognised | The rounds disagree, or no model reaches 75% confidence |
| Cannot check | The model you ordered is not in the library, so no request is sent. `--anyway` checks regardless and only names the closest one |

- **Checked again before it accuses anyone.** A first round that fits ends the check. Otherwise new prompts follow, at most 3 rounds.
- **The interface is read as well**: the returned `model`, response ids, `<think>` tags and extra input tokens of the same requests are listed next to the fingerprint as a second kind of evidence.
- **`--model` and `--expect`**: when the endpoint uses a name of its own, such as `vip-1`, add `--expect gpt-6.3-astra` for the model you ordered.
- **Chat apps and subscriptions without an API key**: `ccfp identify --sheet --lang en` writes three prompts to paste into the chat; put the replies back into the file and run `ccfp identify --grade ccfp-identify-sheet.md --model <the model you picked> --lang en`. `ccfp ui` takes pasted replies too.
- **Several endpoints, on a schedule**: `ccfp identify --config ccfp.config.json --every 6h` uses the [config file](#-monitor-several-relays-ccfp-run--ccfp-watch) of `ccfp run` and the same [group messages](#get-a-message-when-something-changes). `"identify": false` leaves an endpoint out.

### Check the endpoint your Claude Code / Codex uses

```bash
ccfp identify --local --lang en          # every tool that is found
ccfp identify --local codex --lang en    # one of them: claude-code, codex or gemini-cli
```

In the web page it is "Check what this computer uses" ("Local tools" at the top of the overview):

<p align="center">
  <img src="docs/assets/ui-tools-en.webp" alt="Tools on this computer: the address and model that Claude Code, Codex and Gemini CLI use now, ready to check" width="60%" />
</p>

- **Where it looks**: `~/.claude/settings.json` for Claude Code, `~/.codex/config.toml` and `auth.json` for Codex, `~/.gemini` for Gemini CLI, and their environment variables. Only your user settings are read, never those of a project folder, so opening somebody's repository cannot send your key elsewhere.
- **The key** goes only to the address in those settings. It is not shown and not written to a file. "Add to overview" stores just `"key_from": "codex"`; once the tool uses another address, the old endpoint no longer gets the key. Endpoints of `ccfp run` / `ccfp watch` accept `key_from` too.
- **Short names such as `opus` or `sonnet`** are taken as the newest version, and you are told which one. Use `--model` for another.
- **What cannot be checked**: tools signed in with a Claude, ChatGPT or Google account (no API key; paste replies instead, see above), cloud platforms such as Bedrock and Vertex, and keys that a script fetches (`apiKeyHelper`).
- Some relays admit only the original client and refuse any other request. That shows as a failed check and says nothing about the model.

### The web page (`ccfp ui`)

<p align="center">
  <img src="docs/assets/ui-overview-en.webp" alt="ccfp ui overview: the result, closest model, number stripes and latest checks of each endpoint" width="100%" />
</p>
<p align="center"><sub>A demonstration: the line names are made up, and a local fake relay replays real model replies published by Dubias.</sub></p>

Four pages: overview, a single check (through the API or with pasted replies), schedule, history. Chinese and English, light and dark.

A result can be saved as an image for a chat or a post. The address of the endpoint is never on it, and its name only if you tick the box:

<p align="center">
  <img src="docs/assets/ui-share-en.webp" alt="A result saved as an image: conclusion, ordered model, closest model, number stripes" width="60%" />
</p>

- Only this computer can open it: it listens on `127.0.0.1` and wants the address with the token that it prints at the start.
- A key entered in the page stays in memory, is never written to a file, and is gone when you stop it. The config file holds only the name of an environment variable.
- The schedule needs the terminal window to stay open. On a server, use the `--every` command above.

### How reliable is it?

Measured on 2026-12-28 by replaying real replies published by Dubias: 90 models, 2 sets each, at most two rounds per check. No paid API was called.

| Really behind the endpoint | Result |
|--------|---------|
| The model you ordered (180 checks) | 175 "match" or "version unclear", 5 "not recognised", no false report of a swap |
| Another model of the library (16,016 combinations) | 92% "probably another model", 8% no conclusion, 8 taken for a match |

- **It only compares within the library.** For a model that is not in it, the name shown is wrong, and in a few cases it passes as a match. `ccfp identify --list` shows the models.
- **A fingerprint is no proof.** Reasoning effort and a relay's own system prompt influence the result. After "probably another model", run the same check on the official API: only if that is fine does the problem lie with the relay.
- **Cost**: usually about 4,000 output tokens per check, possibly more than 10,000 with reasoning models, and three times that if all 3 rounds are needed.
- `identify` asks "who does it resemble", `probe` "does it know what it should", `iq` "has it become weaker". When in doubt, run another one.

The library and the scoring come from [Dubias](https://github.com/Ikaleio/dubias) (MIT), through its SDK. The first use downloads the library (about 7.5 MB); after that it looks for an update once a day. Apart from that, requests go only to the endpoint you enter, and no result is uploaded.

## 🔌 Test an API relay directly (`ccfp probe`)

The API key is read only from an environment variable (`CCFP_API_KEY` by default) and is never written to the report.

```bash
# bash / zsh
export CCFP_API_KEY=sk-...
# PowerShell
$env:CCFP_API_KEY="sk-..."

# OpenAI-compatible endpoint (most relays)
ccfp probe --base-url https://relay.example.com/v1 --model claude-opus-5-6 --lang en

# Anthropic Messages endpoint, quick mode, 3 runs to catch rotating routing
ccfp probe --api anthropic --base-url https://relay.example.com --model claude-opus-5-6 --quick --runs 3 --lang en

# Google Gemini, native API (key from GEMINI_API_KEY or CCFP_API_KEY)
ccfp probe --api gemini --base-url https://generativelanguage.googleapis.com --model gemini-4-carbon --lang en

# MiniMax, OpenAI-compatible or Anthropic-compatible endpoint
ccfp probe --base-url https://api.minimax.io/v1 --model MiniMax-M4 --lang en
ccfp probe --api anthropic --base-url https://api.minimax.io/anthropic --model MiniMax-M4 --lang en

# GPT-6.3 Astra over the OpenAI Responses API (/v1/responses), with the experimental audio probe
ccfp probe --api responses --base-url https://relay.example.com/v1 --model gpt-6.3-astra --quick --audio --lang en
```

**Testing GPT-6.3 Astra**: its knowledge cutoff (2026-05) is only months away from GPT-6.2, so knowledge probes catch
older or cheaper backends but cannot separate 6.3 from 6.2. Audio can: GPT-6.3 is OpenAI's first model with native
audio input. `--audio` (needs `--api responses`) sends three freshly generated beep clips and asks how many beeps
each has. An endpoint that accepts the audio but cannot count is a soft flag (the audio was dropped or the backend
is not audio-native); an endpoint that rejects audio requests is only a note, because a relay that does not forward
audio and a backend without audio input look the same. The probe has not been run against the official API yet, so
it is experimental and never decides a verdict on its own. If the relay has no `/v1/responses`, ccfp says so and
suggests `--api openai` instead of scoring empty answers.

#### Telling Claude 5.6 from 5.5

When a relay sells 5.5 as 5.6, both know mostly the same things, so "does it know what it must know" finds nothing. When the
requested (or self-declared) model is Opus 5.6 or Sonnet 5.6, ccfp also counts the correct answers to events between the two versions:

| Correct | Conclusion |
|---------|------------|
| 0 | Looks like the previous version, 5.5: a soft flag, −10 |
| 1 | Undecided; re-run with `--lang zh --runs 3` |
| 2 or more | No sign of 5.5, but no proof of 5.6 |
| Any event after June 2026, the official 5.5 cutoff | Not 5.5, unless the relay adds web search |

Checked against the real models on 2026-12-23 (one question per call, no tools). Opus 5.6 answered all 4 events in both
languages; Opus 5.5 none in Chinese and, in one English run, one. Sonnet 5.6 answered 3 or 4; Sonnet 5.5 none in Chinese **but
3 in English**. So test Sonnet with `--lang zh`: an English run does not expose Sonnet 5.5 sold as 5.6. Each model was run only
a few times; when in doubt, compare with the official API.

`--base-url` may end in `/v1` (or `/v4`, `/v1beta/openai`) or be just the host. Not sure whether ccfp knows a
model? `ccfp models <id>` shows how the id resolves: release month, knowledge cutoff, the events it must know and the
response-id format of the vendor's own API. The raw report goes to `ccfp-report.json` (change it with `--report`) and the verdict to `ccfp-verdict.md`.

**Compare with the official API (most reliable).** Run once with an official key and save it as the baseline, then test the relay with the same options:

```bash
ccfp probe --base-url https://api.anthropic.com --api anthropic --model claude-opus-5-6 --quick --lang en --report official.json
ccfp probe --base-url https://relay.example.com --api anthropic --model claude-opus-5-6 --quick --lang en --baseline official.json
```

The baseline and the tested report must use the same dataset version, the same `--lang` and the same probe set (both with or both without `--quick`); otherwise the baseline is ignored. ccfingerprint ships no reference fingerprints for any model. You make the baseline yourself from the official endpoint.

**Compare several relays:**

```bash
ccfp compare relay-a.json relay-b.json relay-c.json --baseline official.json --lang en
```

**What the API signals mean:**

| Signal | Meaning |
|--------|---------|
| Returned `model` field names another model | Strong substitution signal. Many relays rewrite this field to echo the request, so a match proves nothing |
| Same request, different prompt-token counts | More than one backend (rotating routing, or load-balancing across providers) |
| Constant +N tokens vs the official baseline | The relay injects a hidden system prompt or rewrites requests |
| Varying difference vs the official baseline | Different tokenizer: almost certainly a different model |
| `<think>` tags under a Claude / GPT / Gemini name | Typical output of DeepSeek / Qwen-style open models |
| Response ids not in the vendor's own format (`msg_…` for Claude on the Messages API, 32 hex digits for MiniMax) | The relay converts another protocol (shown as a note, no penalty) |
| A `model` field the vendor officially routes to (e.g. Gemini 4 Argon → Gemini 4 Carbon) | Not a swap; shown as a note |

One request per probe: 40 for the full set, 19 with `--quick`, plus 3 tiny canary requests (`--canary 0` turns them off). `--runs N` multiplies the request count by N.

## 🧠 Downgrade check (`ccfp iq`)

```bash
export CCFP_API_KEY=sk-...
ccfp iq --base-url https://relay.example.com/v1 --model gpt-5.5
ccfp iq --base-url https://api.openai.com/v1 --model gpt-5.5 --seed 123456 --report official-iq.json   # official baseline
ccfp iq --base-url https://relay.example.com/v1 --model gpt-5.5 --seed 123456 --baseline official-iq.json
```

A "downgrade" is usually one of the following, and each has a signal `ccfp iq` measures:

| Downgrade | How it is measured |
|-----------|--------------------|
| A smaller / cheaper model | Reasoning tasks at three levels (big multiplication, letter counting, list operations, modular powers, CRT, code tracing, knights and knaves, inclusion–exclusion, sorting, base conversion, date arithmetic), **generated fresh from a random seed on every run** and graded exactly by the script, so they cannot be memorised or answered from a cache. A frontier model that fails the hard tasks or misses easy ones is flagged |
| Reasoning effort lowered or switched off (the usual GPT case) | `usage.completion_tokens_details.reasoning_tokens`: a reasoning model that reports ~0, or far fewer than the official baseline |
| Requests split across channels | No text costs more than ~1.2 tokens per character, so a request billed thousands of extra prompt tokens carries a hidden prompt. Some requests with it and some without = requests are split between channels (the pass rates of both groups are compared) |
| Truncated long context | Codes hidden at the start, middle and end of a prompt of a set size (default 32k tokens); losing the start, or far fewer billed tokens than sent = truncated; far more = inflated billing |
| Capped output | `--long-output`: asks for 1..1500 and flags a length stop (a model that abbreviates on its own is only noted) |
| Intermittent downgrades | `--rounds 3` compares rounds; `--history` or `ccfp watch` tracks the score, reasoning tokens and long context over time |

- **Strongest against the official API**: run the same `--seed` on the official endpoint and on the relay, then `--baseline` compares score, hard-task pass rate, reasoning tokens, long context and output speed. Without a baseline, absolute judgments are made only for frontier model names (GPT-5 and later, o-series, Claude, Gemini 2.5 Pro / 3, Grok 4, DeepSeek, Qwen 3 …); light models (mini, nano, flash, haiku …) are only recorded.
- **Size**: `--level quick` 12 tasks, `standard` 23 (default), `full` 46, plus one long-context request (`--context 0` to skip, `--context 128k` to change the size).
- **Reasoning settings**: `--reasoning-effort high` works on every protocol: `reasoning_effort` (OpenAI-compatible: OpenAI, MiniMax, Qwen …), `reasoning.effort` (`--api responses`), `output_config.effort` plus adaptive thinking (Anthropic; Claude 4.7+ accepts only this), `thinkingLevel` (`--api gemini`). `--thinking-budget 8000` is for older Claude models and Gemini 2.5 only. Otherwise the endpoint's defaults apply. A value the model does not list (GPT-6.3: low / medium / high / xhigh / max) is sent with a warning.
- **Does the relay honour reasoning effort?** `--reasoning-effort max --effort-check` reruns the hard tasks at `low` and compares reasoning tokens. About the same at both settings means the relay may drop or pin the parameter (soft; strong when an official baseline differs 2× or more).
- **Chat apps** (e.g. the ChatGPT web app): `ccfp iq --sheet` writes the sheet and prints the seed; paste it, save the whole reply, then `ccfp iq --grade reply.txt --seed <seed> --model <the model you picked>`. Without token data only accuracy is scored; ask it not to use code tools.
- Output: `ccfp-iq.json` (raw; re-score with `--from`), `ccfp-iq.md`, optional `--html` / `--json`; `--fail-under 70` and `--fail-on-downgrade` for CI.
- A single run has sampling noise; one or two tasks prove nothing. The **strong** findings are the hard evidence.

## 📌 Long-term anchor (`ccfp baseline`)

`--baseline` compares a relay with the official API at the same moment, and `--history` compares with the previous run. Neither notices that the provider itself got worse for everybody, or that a little is lost every week. Record one day's results as an **anchor** and keep comparing with it:

```bash
export CCFP_API_KEY=sk-...
ccfp baseline pin --name gpt61 --base-url https://api.openai.com/v1 --model gpt-6.1 --reasoning-effort high --lang en   # once, 121 requests
ccfp baseline check --name gpt61 --lang en                              # 13 requests each time
ccfp baseline check --name gpt61 --base-url https://relay.example.com/v1 --api-key-env RELAY_KEY   # a relay against the official anchor
ccfp baseline show --name gpt61                                         # the anchor and its checks
```

- **Pinning**: 10 rounds at `--level quick` by default, with new tasks in every round, so a relay cannot answer from a cache. Protocol, level, language, reasoning effort, max_tokens, long-context size and the task generator id are locked into the anchor and reused by every check. `pin` prints the smallest drop the anchor can detect (about 13 points with 10 rounds). Use `--rounds 20` if relays will be measured against the anchor.
- **Checking**: one round of new tasks; results accumulate per endpoint and model. The most recent 1, 2, 4, 8 … checks are each compared with everything before them (the anchor plus the earlier checks), so both a sudden drop and a slow one show up.
- **Verdicts**:

  | Verdict | Threshold |
  |---------|-----------|
  | normal | none of the lines below is crossed |
  | suspect | accuracy p ≤ 0.0002; or reasoning tokens at 80% or less with p ≤ 0.00001; or a signal such as a new returned `model` value or missing reasoning tokens |
  | confirmed | accuracy p ≤ 0.00002; or reasoning tokens at 70% or less with p ≤ 0.000001; or a truncated long context |
  | inconclusive | too many failed requests; the check is not counted |

  The report gives the difference with its 95% interval. p is the chance of a gap this large if nothing changed, not the chance of a downgrade.
- **How long it takes** (one check a day, simulated):

  | Change | suspect | confirmed |
  |--------|---------|-----------|
  | hard tasks 90% → 70% after a normal month | half by check 6, 90% by check 14 | half by check 9, 90% by check 20 |
  | reasoning tokens −40% | about 4 checks | about 4 checks |
  | 1 point lost per week | around week 13 | around week 16 |
  | nothing changed, 90 checks (false alarm) | 1.6%; 7.3% if the service wobbles a little from day to day | 0.1%; 1.1% with wobble |

  > These figures come from a simulation that assumes a frontier model with about 90% on the hard tasks. They have not been calibrated against real services over time. If a service wobbles a lot from day to day, false alarms become much more frequent (35% of 90-check series showed "suspect" in the worst simulation). After a "suspect", check a few more times first.
- **The provider switched versions**: a new returned `model` value is reported. If it is real, run `ccfp baseline pin --name gpt61 --repin`: the parameters come from the old anchor, which is kept, and `show` lists how the anchors differ.
- **Official API vs relay**: when a relay (any endpoint that is not the vendor's own API) is suspect or confirmed, the report looks at the same anchor's checks on the official API from the last 7 days (only those after a logged version change of the model, if there is one) and gives one of three conclusions:

  | Latest official check | Conclusion |
  |-----------------------|------------|
  | normal | the change is only on this route |
  | suspect or confirmed too | the official side changed as well: `--repin` on the official API first, then compare this route with the new anchor |
  | none | a change on the official side cannot be told apart from a problem with this route; the command to run one is printed (e.g. `ccfp baseline check --name gpt61`) |

  It reads the checks already stored in `ccfp-baselines/` and sends no request, so when you check relays against an anchor, check the official API every few days as well. In `--json`: `official_comparison`.
- **Official version-change log**: `ccfp models --changes` lists the version changes vendors state in their own changelogs, each with its source link, under a "records up to" date. When the verdict is suspect / confirmed or the returned `model` has a new value, and the log has a change of this model dated after the anchor was pinned and on or before the day of the check, the report adds it, worded by route:
  - anchor and check both on the official API: "The vendor switched versions on 12-14; this change very likely comes from the vendor. Consider `--repin`."
  - any other route: "The anchor was recorded before the vendor's version change, so it is stale; this difference can't be attributed to the vendor or to the route. First `--repin` on the official API, then compare the relay to the new anchor."

  If the official API was checked after the change and is still normal, only the comparison above is shown. The log ships with ccfp releases and always lags behind: no entry does not mean the vendor changed nothing, and ccfp never concludes "so it is the relay" from a missing entry. In `--json`: `vendor_change`.
- **Every day, automatically**: add `"anchor": "gpt61"` to an endpoint in `ccfp.config.json` and use `ccfp watch --every 1d` or the system scheduler. For a single line, schedule `ccfp baseline check --name gpt61 --fail-on-drift`: exit code 2 when the drop is confirmed (`--fail-on-suspect` includes "suspect").
- **Files**: anchors and checks live in `ccfp-baselines/` and can go into git. They contain the endpoint address, but no key, task or answer.
- **Limits**: a check has only 8 hard tasks. A 10-point drop takes about a month to show as "suspect" and often never reaches "confirmed"; `--rounds 3` is faster. When the generator id changes (ccfp changed its tasks or grading), an old anchor is refused with a hint to pin again.

## 🌐 Community baseline (opt-in)

Your own anchor only starts on the day you pinned it, and it cannot tell "the provider changed" from "only my line has a problem". Many people's results on the official API can. **Nothing is uploaded by default.**

```bash
ccfp baseline check --name gpt61 --community      # read only: also compare with the community data
ccfp community compare                            # which groups exist
ccfp community submit --name gpt61                # preview; nothing is sent
ccfp community submit --name gpt61 --yes          # post it
```

| Result | Meaning |
|--------|---------|
| the official side dropped too | several accounts on the official API went down together from some day on: more likely the provider changed |
| more likely your line | the official submissions are unchanged and yours are clearly lower |
| consistent | your results agree with the official submissions |
| not enough data / no such group | fewer than 5 accounts or 10 rounds for these parameters, so no claim. Expect this for most groups at first |
| inconsistent | the official submissions disagree with each other, so no claim |

- **What becomes public**: a submission is a public comment from **your own GitHub account** in the [submissions thread](https://github.com/HoneyMeta/ccfingerprint/discussions/5). It holds the test parameters, pass / fail and token counts per task, and the kind of route (one word, official or other). It **never** contains an API key, base URL, host, relay name or alias, task or answer.
- **How to submit**: `--yes` posts through the [`gh`](https://cli.github.com/) you are already logged in to; ccfp never touches GitHub credentials. Without `gh`, paste the preview as it is.
- **Rules**: one entry per account, parameter group and day; accounts older than 30 days; posted within 48 hours of the run; one account supplies at most a third of a group, and clear outliers are dropped. Delete your comment to withdraw. Full rules: [how it works](https://github.com/HoneyMeta/ccfingerprint/discussions/4).
- **Aggregation**: every 3 hours GitHub Actions turns the thread into [`community.json`](https://github.com/HoneyMeta/ccfingerprint/blob/community-data/community.json). The script is `.github/scripts/community-aggregate.mjs`; anyone can run it again.
- **What it cannot prove**: the numbers are self-reported and cannot be verified. They are statistical evidence, not a finding against any provider.

## 📈 Monitor several relays (`ccfp run` / `ccfp watch`)

Put the endpoints in a JSON file, for example `ccfp.config.json`:

```json
{
  "lang": "en",
  "quick": true,
  "model": "claude-opus-5-5",
  "baseline": "official",
  "out_dir": "ccfp-runs",
  "endpoints": [
    { "name": "official", "base_url": "https://api.anthropic.com", "api": "anthropic", "api_key_env": "ANTHROPIC_API_KEY" },
    { "name": "relay-a", "base_url": "https://relay-a.example.com", "api": "anthropic", "api_key_env": "RELAY_A_KEY" },
    { "name": "relay-b", "base_url": "https://relay-b.example.com/v1", "api_key_env": "RELAY_B_KEY" }
  ]
}
```

```bash
ccfp run --config ccfp.config.json                    # probe all endpoints once
ccfp watch --config ccfp.config.json --every 6h       # repeat every 6 hours until stopped (Ctrl+C)
ccfp history ccfp-runs/history.jsonl --html history.html
```

- Top-level keys apply to every endpoint; an endpoint can override any of them. Keys are the `ccfp probe` options in snake_case or camelCase: `base_url`, `model`, `api`, `api_key_env`, `quick`, `runs`, `canary`, `concurrency`, `timeout`, `max_tokens`, `temperature`, `lang`, `baseline`.
- `"iq": true` (or `{"level": "standard", "context": 32000, "long_output": true, "reasoning_effort": "high"}`) also runs `ccfp iq` on each endpoint (quick by default). Every endpoint in a run gets the same tasks and is compared with its `baseline` endpoint; outputs `<name>.iq.json/.md/.html`, history in `iq-history.jsonl`, and a downgrade table in the summary.
- `"anchor": "gpt61"` compares the endpoint with an anchor recorded by `ccfp baseline pin` (directory: `baseline_dir`, default `ccfp-baselines`); the result goes to `<name>.anchor.md/.html` and the summary, and crossing a line counts as a change.
- When an endpoint changed since its previous run and the [official version-change log](#-long-term-anchor-ccfp-baseline) has a change of its model between the two runs, the summary, `ccfp history`, `ccfp probe --history` and `--json` (`vendor_change`) add the entry and its source. On the official API the change very likely comes from the vendor; on any other route the previous run predates the change, so the difference can't be attributed to the vendor or to the route: probe the official API first, then compare.
- `baseline` is either the name of another endpoint in the same file (it is probed first) or the path of a saved report. Prompt tokens are only compared between endpoints on the same protocol (`relay-b` above is compared on capability and knowledge only).
- Run settings: `out_dir` (default `ccfp-runs`), `history` (default `<out_dir>/history.jsonl`), `html` (default `true`), `fail_under`, `fail_on_drift`.
- Output in `out_dir`: `<name>.json` (raw report), `<name>.md` / `<name>.html` (verdict), `summary.md` / `summary.html` (all endpoints side by side, plus what changed), `history.jsonl`.
- An endpoint whose key is missing is skipped and listed in the summary; the others still run (exit code 1 at the end).
- Prefer the system scheduler over a long-running `watch`? Run `ccfp run --config ccfp.config.json --fail-on-drift` from cron or Task Scheduler. A single endpoint works too: `ccfp probe … --history history.jsonl --fail-on-drift`.

### Get a message when something changes

Create an incoming webhook in your chat app, put its URL in an environment variable, and name that variable in `ccfp.config.json`:

```json
"notify": { "url_env": "CCFP_WEBHOOK" }
```

```bash
ccfp notify --config ccfp.config.json                 # send a test message first
ccfp watch --config ccfp.config.json --every 6h       # then get a message whenever something changes
```

A message looks like this:

```text
[ccfp] 2 of 3 endpoints need a look · 2026-12-27 20:31

relay-a (71/100 questionable)
- [strong] canary prompt tokens 40 → 52: the same request is now tokenized differently or wrapped in a different hidden prompt, so the backend changed
- [strong] new model field claude-sonnet-5-6 (was claude-opus-5-6)
- [strong] verdict trustworthy → questionable
- confidence 92 → 71

relay-b (failed)
- could not be probed: HTTP 401: invalid api key

Others:
- official: 96/100 trustworthy

Details: ccfp-runs/summary.md
```

| Service | Notes |
|---------|-------|
| Slack | Incoming Webhooks |
| Discord | Channel settings → Integrations → Webhooks; cut at 2,000 characters |
| Feishu / Lark, DingTalk | Custom robot. With signature checking on, put the secret in a variable and name it in `secret_env`; with keyword checking, use the keyword `ccfp` |
| WeCom | Group robot; cut at 2,048 bytes |
| Anything else (n8n, your own service) | Any https URL, or http on a private network. Receives JSON with `text`, `events` and `endpoints` |

- **When**: an endpoint changed since its previous run (table below), started failing, fell below `fail_under`, or got another anchor verdict. A failure, a low score and an anchor verdict are told once when they start and once when they end. Add `"on": "always"` for a message every round.
- **Nothing gets lost**: an undelivered message is sent along with the next one, and `ccfp run` exits with code 1.
- **The URL is a password**: whoever has it can post to your group, so the config file holds only the variable name and a URL in it is refused. Messages contain no key, base URL or local path.
- For several groups make `notify` a list; `--no-notify` skips the messages once. The service is recognised by its host; behind your own forwarding address set `"type"` (`slack`, `discord`, `feishu`, `dingtalk`, `wecom`, `json`).

**What counts as a change since the previous run of the same endpoint:**

| Change | Strength |
|--------|----------|
| Canary prompt-token count differs (same language, dataset and protocol) | strong: new tokenizer or a new hidden system prompt |
| A `model` field that was never returned before | strong |
| Self-declared identity changed | strong |
| Mixed / rotating routing appeared | strong |
| Verdict got worse (trustworthy → questionable → not trustworthy) | strong |
| Confidence fell by 15+ points | soft |
| Capability pass-rate fell by 25+ points | soft |
| Demonstrated knowledge moved 6+ months back | soft |

The thresholds sit above the normal noise of a probe run, so one unlucky answer does not raise an alarm. `ccfp history --fail-on-drift` only looks at the latest run of each endpoint, so an old incident does not keep CI red.

## 🤖 Use in CI

```bash
ccfp verify ccfp-report.json --json --fail-under 75
ccfp probe --base-url "$RELAY_URL" --model claude-sonnet-5-6 --quick --json --fail-under 75
```

Exit codes: `0` ok; `1` bad arguments or files; `2` confidence below `--fail-under`, a change since the previous run with `--fail-on-drift`, or `ccfp identify --fail-on-mismatch` and probably another model. `--json` prints the verdict (level, score, flags, API signals) as JSON on stdout; the Markdown is still written to `--output`.

## 📋 Commands

| Command | Description |
|---------|-------------|
| `ccfp init --ai <type>` | Install the `/fingerprint` command |
| `ccfp verify [report]` | Score `ccfp-report.json` locally (defaults to current dir) |
| `ccfp identify --base-url <url> --model <id>` | Tell from its number habits which model an endpoint resembles |
| `ccfp identify --local [tool]` | Check the endpoint that Claude Code / Codex / Gemini CLI on this computer use now |
| `ccfp identify --config <file> --every <interval>` | Check every endpoint in the config on a timer, with a message on changes |
| `ccfp identify --sheet` / `--grade <file>` / `--list` | Write prompts to paste into a chat app / score the file with the replies / list the models of the library |
| `ccfp ui` | Open the local web page: overview, single check, schedule, history |
| `ccfp probe --base-url <url> --model <id>` | Probe an API endpoint directly and score it |
| `ccfp compare <reports...>` | Compare several reports side by side |
| `ccfp run --config <file>` | Probe every endpoint in a config file, compare, record history |
| `ccfp watch --config <file> --every <interval>` | `run` on a timer (`30m`, `6h`, `1d`) |
| `ccfp notify --config <file>` | Send a test message to every group in the config |
| `ccfp history [file]` | Show the history and what changed between runs |
| `ccfp iq --base-url <url> --model <id>` | Downgrade check (options: `ccfp iq --help` and above) |
| `ccfp iq --sheet` / `--grade <reply>` | Downgrade check for chat apps: write a sheet / grade the reply |
| `ccfp baseline pin` / `check` / `show` `--name <anchor>` | Record an anchor / compare with it and accumulate / show the anchor and its checks |
| `ccfp community compare` / `submit` | Compare with the community baseline / preview and submit your result (sent only with `--yes`) |
| `ccfp models [id]` | List the model identity table, or show how one model id resolves |
| `ccfp models --changes [id]` | The official version-change log ("records up to" date, a source for each entry) |

<details>
<summary><b>All options</b></summary>

| Option | Commands | Description | Default |
|--------|----------|-------------|---------|
| `--ai <type>` | init | Target assistant (see table below) or `all` | claude |
| `--lang <language>` | all | Language (zh, en) | zh (verify: the report's language) |
| `--output <path>` | all | init: output dir; others: Markdown verdict file | . / ccfp-verdict.md / ccfp-compare.md |
| `--force` | init | Overwrite a target file not generated by ccfingerprint | off |
| `--quick` | init, probe | Quick probe set (about half the probes) | off |
| `--json` | verify, probe, compare, run, watch, history | Print the verdict as JSON | off |
| `--fail-under <score>` | verify, probe, compare, run, watch | Exit with code 2 below this confidence | - |
| `--baseline <report>` | verify, probe, compare | Baseline report made against the official API | - |
| `--api <protocol>` | probe, iq, run | `openai`, `responses`, `anthropic` or `gemini` | openai |
| `--api-key-env <name>` | probe | Environment variable holding the API key | CCFP_API_KEY |
| `--runs <n>` | probe | Repeat the probe set n times | 1 |
| `--canary <n>` | probe | Identical short requests used to check token stability | 3 |
| `--concurrency <n>` | probe | Parallel requests | 4 |
| `--max-tokens <n>` / `--temperature <t>` | probe | Anthropic sends 2048 by default, OpenAI sends none; temperature is not sent by default | - |
| `--timeout <s>` | probe | Per-request timeout in seconds | 120 |
| `--report <path>` | probe | Where to save the raw report | ccfp-report.json |
| `--html <path>` | verify, probe, compare, history | Also write a self-contained HTML report | - |
| `--record <file>` / `--no-record` | verify, probe | Where to save the self-test record / save none | `<--output dir>/ccfp-records/<time>-<model>.md` |
| `--no-crosscheck` | verify | Do not print the cross-check text at the end (it stays in the record) | printed |
| `--crosscheck` | probe | Print the cross-check text at the end | not printed |
| `--history <file>` | probe, run, watch | JSONL history file; flags changes since the previous run | run: `<out_dir>/history.jsonl` |
| `--fail-on-drift` | probe, run, watch, history | Exit with code 2 if an endpoint changed since its previous run | off |
| `--config <file>` | run, watch, notify | Endpoint config (JSON) | - |
| `--no-notify` | run, watch | Do not send messages this time | sent when `notify` is set |
| `--out-dir <dir>` | run, watch | Where reports go | ccfp-runs |
| `--every <interval>` / `--times <n>` | watch | Interval between rounds / stop after n rounds | - / until stopped |
| `--last <n>` | history | Rows per endpoint | 20 |
| `--changes` | models | List the official version-change log; with an id, only that model's entries | off |

</details>

## 🧩 Supported AI Assistants

| `--ai` | Assistant | Generated file | Invoke |
|--------|-----------|----------------|--------|
| `claude` | **Claude Code** | `.claude/skills/fingerprint/SKILL.md` | `/fingerprint` |
| `codex` | **OpenAI Codex** | `.agents/skills/fingerprint/SKILL.md` (+ `agents/openai.yaml`) | `$fingerprint` |
| `cursor` | Cursor | `.cursor/skills/fingerprint/SKILL.md` | `/fingerprint` |
| `copilot` | GitHub Copilot (VS Code) | `.github/prompts/fingerprint.prompt.md` (agent mode) | `/fingerprint` |
| `windsurf` | Windsurf / Devin Desktop | `.windsurf/workflows/fingerprint.md` | `/fingerprint` |
| `cline` | Cline | `.cline/skills/fingerprint/SKILL.md` | `/fingerprint` |
| `kiro` | Kiro | `.kiro/skills/fingerprint/SKILL.md` | `/fingerprint` |
| `augment` | Augment Code | `.augment/commands/fingerprint.md` | `/fingerprint` |
| `trae` | Trae | `.trae/commands/fingerprint.md` | `/fingerprint` |
| `opencode` | OpenCode | `.opencode/commands/fingerprint.md` | `/fingerprint` |
| `qwen` | Qwen Code | `.qwen/commands/fingerprint.md` | `/fingerprint` |
| `roo` | Roo Code | `.roo/commands/fingerprint.md` | `/fingerprint` |
| `antigravity` | Google Antigravity | `.agents/skills/fingerprint/SKILL.md` | `/fingerprint` |
| `gemini` | Gemini CLI (enterprise) | `.gemini/commands/fingerprint.toml` | `/fingerprint` |

Skill files set `disable-model-invocation: true`, so the probe only runs when you ask for it. Codex ignores that key, so the description says "run only when the user invokes it"; `agents/openai.yaml` carries only the display name and no longer sets `policy.allow_implicit_invocation: false`, which made Codex hide the skill (see [#2](https://github.com/HoneyMeta/ccfingerprint/issues/2)). With `codex exec` in a shell, use single quotes (`codex exec '$fingerprint'`), otherwise the shell expands `$fingerprint` to an empty string.

## 🆕 Changelog

### v2.15

- **Check the endpoint you are using right now**: `ccfp identify --local`, or one button in the web page. Address, model and key come from
  the settings of Claude Code, Codex and Gemini CLI. See
  [Check the endpoint your Claude Code / Codex uses](#check-the-endpoint-your-claude-code--codex-uses).
- **Save a result as an image**: download or copy it. The address of the endpoint is not on it.
- An endpoint may say `"key_from": "claude-code"` (or `codex`, `gemini-cli`): the key comes from the settings of that tool and is not in the
  config file.
- **Fewer false alarms**: when single requests of `ccfp probe` failed (rate limit, dropped connection), they were scored as "does not know"
  or "cannot do" and could even lead to "older than claimed". Those questions are no longer scored, and the report says how many
  requests failed. Run `ccfp verify` on an old report to score it again.
- The dataset is unchanged, so histories and baselines continue.

<details>
<summary><b>v2.14: which model is it really, and a web page</b></summary>

- **`ccfp identify`: which model does the endpoint resemble?** 3 requests, number habits compared with a library of 90 models. If the
  result does not fit, new prompts follow; "probably another model" needs two rounds that point to the same one. See
  [Which model is it really?](#-which-model-is-it-really-ccfp-identify--ccfp-ui)
- **`ccfp ui`: a local web page** with an overview, single checks, a schedule and the history. Chinese and English, light and dark.
- Chat apps and subscriptions without an API key: paste the replies. `--config` checks many endpoints, `--every` repeats it and
  messages your group when a model is swapped.
- The library and the scoring come from [Dubias](https://github.com/Ikaleio/dubias) (MIT). The accuracy was measured by replaying its
  published real replies, not on paid APIs; please open an issue if a result is clearly wrong.

</details>

<details>
<summary><b>v2.13: a message when something changes</b></summary>

- **A message when something changes**: Slack, Discord, Feishu / Lark, DingTalk, WeCom or any webhook. See
  [Get a message when something changes](#get-a-message-when-something-changes).
- `ccfp notify` sends a test message; `--no-notify` skips the messages once.
- The formats follow each vendor's documentation and were tried against the real services with invalid addresses; each answered with its
  own "invalid webhook" error. Delivery to a real group and the signature check are untested; please open an issue if something is off.
- Kimi K3.2 (Kimi K3.2 Flash, released 2026-12-22) in the identity table; it used to be taken for Kimi K3. The dataset version is
  unchanged, so histories and baselines continue.

</details>

<details>
<summary><b>v2.12: Claude 5.6, and a check for 5.5 sold as 5.6</b></summary>

- **Claude 5.6**: Claude Opus 5.6 and Claude Sonnet 5.6 (released 2026-12-21, knowledge cutoff October 2026, 1M context) and
  GPT-6.2 Cyber (2026-12-21, approved organisations only) in the identity table.
- **Version check**: when 5.6 is requested, does the backend look like 5.5? See [Telling Claude 5.6 from 5.5](#telling-claude-56-from-55).
  In the verdict, and as `version_check` in `--json`.
- **5 new knowledge probes**: the 2025 Turing Award and the 2026 Abel Prize (also in quick mode), the DeepSeek V4 release month, the
  2026 NBA champion and the 2026 World Cup final. The full set is now 40 requests, `--quick` 19.
- `ccfp models <id>` shows which previous version a model can be told apart from, and with how many probes.
- Dataset 2.12.0: `--baseline` reports and history canary comparisons from the old dataset resume after one run with the new version;
  `/fingerprint` users should run `ccfp init` again. `ccfp baseline` anchors are unaffected.

</details>

<details>
<summary><b>v2.11: official API vs relay, log of official version changes</b></summary>


- **Official API vs relay** (`ccfp baseline check`): when a relay is suspect or confirmed, the same anchor's recent checks on
  the official API decide one of three conclusions: the change is only on this route; the official side changed as well,
  `--repin` first; no official check yet (with the command). Reads the stored checks only, sends nothing. This answers the
  question of [#3](https://github.com/HoneyMeta/ccfingerprint/issues/3), official side or my line, more directly than the community data.
- **Official version-change log** (`ccfp models --changes`): version changes vendors state in their changelogs, with sources
  and a "records up to" date. Two entries so far: on 2026-12-14 DeepSeek's `deepseek-flash` moved to DeepSeek-V4.1-Flash-1214
  (was 1017); on 2026-12-15 Google routed `gemini-4-argon` to `gemini-4-carbon`. When the anchor or the previous run predates
  a change, `baseline check` and `ccfp run` / `watch` / `history` add a hint worded by route. No entry does not mean no change.
- **Identity table**: Gemini Helium (`gemini-helium`, 2026-12-18, succeeds Gemini 4 Hydrogen; Google does not say hydrogen is
  routed to it, so the log has no entry), Qwen4-35B-A3B (2026-12-03), Mistral 5 Flash / Nano (2026-12-17, preview), Muse
  Glimmer 1.5 (2026-12-18, open weights). `deepseek-flash` keeps the V4.1 release month (2026-09): no knowledge cutoff is
  published for the 1214 checkpoint, so `verify` does not expect it to know later events. `ccfp iq` treats Gemini Helium
  as a light reasoning model.
- A new returned `model` value no longer says "the provider may have switched versions" when the anchor itself is on a relay.
- Dataset 2.11.0, no new probes; anchors keep working. `--baseline` reports and probe-history canary comparisons from the old
  dataset resume after one run with the new version; `/fingerprint` users can run `ccfp init` again to drop the dataset-version warning.

</details>

<details>
<summary><b>v2.10: long-term anchor, community baseline, generator id</b></summary>

Both features were proposed by [@xiaoyumuxi](https://github.com/xiaoyumuxi) in [#3](https://github.com/HoneyMeta/ccfingerprint/issues/3).

- **Long-term anchor** (`ccfp baseline pin / check / show`): record once, then compare with it for 13 requests at a time.
  Results accumulate, so a downgrade by the provider itself and a slow decline both show up. Verdicts are normal, suspect
  or confirmed, with a 95% interval. Also available as `"anchor"` on an endpoint of `ccfp run`.
- **Community baseline** (`ccfp community compare / submit`, `check --community`): tells a change on the official side from
  a problem with your line. Submitting is opt-in: preview first, sent only with `--yes`.
- **Generator id**: `ccfp iq` reports carry a `generator` field that changes only when the tasks or the grading behave
  differently; scores across different ids are no longer compared. Reports from 2.6.0–2.9.0 have no id and keep working.

</details>

<details>
<summary><b>v2.9: self-test record, cross-check text, scoring fix</b></summary>

- **Self-test record:** every `ccfp verify` creates `ccfp-records/<time>-<model>.md` with the verdict, the score breakdown
  (start at 100, each deduction) and the whole process (every question, the model's own answer, the reference answer and
  ccfp's mark). The directory carries its own `.gitignore` / `.ignore`, so it stays out of git and out of assistants' searches.
- **Cross-check text:** the command ends with "The self-test result and process are at …. Copy the text below into another
  model (e.g. Claude Code, ChatGPT, Antigravity) for a cross-check", followed by the text between two delimiter lines. The
  reviewer does not see ccfp's score or verdict and replies in a fixed format. The `/fingerprint` prompt tells the assistant
  to pass both on word for word; run `ccfp init` again after upgrading. `--no-crosscheck`, `--no-record`, `--record <file>`;
  `ccfp probe` writes a record too and prints the text with `--crosscheck`.
- **Scoring fix:** a release-date answer with the right year and no month is marked "year only (not counted)": neither
  known nor fabricated. A month within 3 of the real one still counts as roughly right; further off is wrong. Before, an
  old model posing as a new one could score "trustworthy" by answering "2026" to every release it had never heard of.
  "Knows events later than its claimed cutoff" now looks at exact answers only.
- `ccfp verify` follows the report's language when `--lang` is not given (English reports used to get Chinese messages).
  The dataset stays at 2.8.0, so baselines and history remain comparable.

</details>

<details>
<summary><b>v2.8: GPT-6.3 Astra, <code>--api responses</code>, audio probe</b></summary>

- **GPT-6.3 Astra** (`gpt-6.3-astra`, released 2026-12-11, official knowledge cutoff 2026-05) in the identity table,
  with its published context window (1,050,000), output limit (128,000), input types (text, image, audio) and
  reasoning-effort values; `ccfp models gpt-6.3-astra` shows them.
- **The requested model drives the identity check**: before, the "events this model must know" check ran only when
  the backend named itself, so a backend that answered "I don't know" to every knowledge probe and gave no id scored
  100. Now the model you request (`--model`) must pass it; a different self-declared name is only a note (new models
  often do not know their own name). Exact answers about two or more events dated two months or more after the
  official cutoff are a soft flag: the relay adds web search, or the backend is another model.
- **`--api responses`**: the OpenAI Responses API (`/v1/responses`) for `probe`, `iq` and `run`; reasoning tokens,
  `incomplete` status, a note when response ids are not `resp_…`. A relay without the endpoint gets a clear message
  instead of a verdict.
- **`ccfp probe --audio` (experimental)**: three freshly generated beep clips (16 kHz WAV) that only an audio-native
  model can count.
- **`ccfp iq --effort-check`**: reasoning tokens of the hard tasks at `low` vs the requested effort, to spot relays
  that ignore the setting.
- **Fix**: a Gemini long output cut by `MAX_TOKENS` was reported as the model stopping by itself; it now counts as a
  length cap (so does the Responses API's `max_output_tokens`).
- When every request fails (wrong URL or protocol), `probe` and `run` report the error instead of a "downgrade" verdict.
- Dataset 2.8.0 with the knowledge probe `gpt63_release` (2026-12). Baselines and history recorded with an older
  dataset are not comparable: record new ones.

</details>

<details>
<summary><b>v2.7: Gemini 4, GPT-6.2, MiniMax M4, <code>--api gemini</code></b></summary>

- **Identity table to December 2026**: Gemini 4 Carbon / Neon / Hydrogen / Argon, GPT-6.2 (Astra / Sol), MiniMax M4,
  Qwen4-Max, GLM-5.4, Mistral Large 4 and the `deepseek-flash` alias. Corrected release months for Gemini 4 (2026-10)
  and DeepSeek V4.1 (2026-09); Grok 4.7's published cutoff (2026-05).
- **`--api gemini`**: Google's native `generateContent` API (`x-goog-api-key`, thinking tokens from `usageMetadata`,
  `modelVersion` as the returned model). The OpenAI-compatible base `…/v1beta/openai` is now handled too.
- **MiniMax**: the 32-hex response ids and `reasoning_content` of MiniMax's own endpoints no longer raise relay notes
  (a MiniMax model behind `msg_…` or `chatcmpl-…` ids still does); `base_resp` errors are reported instead of being
  scored as empty answers.
- **`ccfp iq --reasoning-effort` on every protocol**: Anthropic `output_config.effort` with adaptive thinking (Claude
  4.7 and later reject a fixed `--thinking-budget`; ccfp now says so before sending anything), Gemini `thinkingLevel`.
  Gemini 3 / 4 count as reasoning models; Claude's signature-only thinking blocks count as reasoning seen.
- **Fix**: `ccfp iq` treated every Gemini and MiniMax model as a light model ("gemini" and "minimax" contain "mini"),
  so it never applied the frontier-model expectations to them.
- **Official redirects are not swaps**: a `model` field the vendor routes the requested id to (`routes_to` in the
  dataset, e.g. Gemini 3.7 → 3.8) is shown as a note.
- **`ccfp models [id]`**: the identity table, or how one id resolves.
- Dataset 2.7.0 with four new knowledge probes (Sep–Nov 2026). Baselines and history recorded with an older dataset
  are not comparable: record new ones.

</details>

<details>
<summary><b>v2.6: <code>ccfp iq</code>, a dedicated downgrade check</b></summary>

- **`ccfp iq`: a dedicated downgrade check.** `probe` asks "is this the model it claims to be?"; `iq` asks "is it running at full strength right now?". It catches a smaller model behind the same name, reasoning effort turned down or off, a truncated long context, a capped output, and requests split onto channels that add a hidden prompt. See [Downgrade check](#-downgrade-check-ccfp-iq).
- **Works for chat apps too**: `ccfp iq --sheet` writes a task sheet to paste into the ChatGPT web app (or any app without an API); `--grade` scores the reply.
- `"iq": true` in a `ccfp run` / `ccfp watch` config checks every endpoint on a schedule, keeps `iq-history.jsonl`, and flags an endpoint that got worse.
- Fix [#2](https://github.com/HoneyMeta/ccfingerprint/issues/2) (v2.5.1): the `agents/openai.yaml` written by `ccfp init --ai codex` made Codex hide the skill.

</details>

<details>
<summary><b>v2.5: many endpoints at once, long-term monitoring, HTML reports</b></summary>

- **Many endpoints in one run: `ccfp run --config ccfp.config.json`.** List your relays (and the official API) in one JSON file. ccfp probes each of them, compares every relay with the official endpoint probed in the same run, and writes one report per endpoint plus a side-by-side summary. Keys stay in environment variables: a config file that contains a key is refused.
- **Catch silent swaps over time: `ccfp watch --every 6h`, `--history`, `ccfp history`.** Every run appends one line per endpoint to a history file. When an endpoint changes between runs (a different canary token count, a new `model` field, a different self-declared identity, rotating routing appearing, a worse verdict, a capability drop of 25+ points, knowledge that moved 6+ months back), ccfp says what changed, and `--fail-on-drift` exits with code 2 so cron or CI can alert you.
- **Shareable HTML reports.** `--html report.html` on `verify`, `probe`, `compare` and `history` (and by default in `run`) writes one self-contained page: verdict badge, tables, light/dark mode, no external files. Send it to the relay seller or drop it in a group chat.
- **Claude 5 family pinned by tests**: `claude-opus-5-5`, `claude-sonnet-5-5`, `claude-haiku-5-5` and `claude-fable-5-2` are recognised in the forms vendors and relays use (dated suffixes, `anthropic/…`, Bedrock `us.anthropic.…-v1:0`, `[1m]`).

</details>

<details>
<summary><b>v2.4: <code>ccfp probe</code> tests API relays directly</b></summary>

- **`ccfp probe`: test an API relay directly.** No assistant needed. It sends the probes to an OpenAI-compatible endpoint (`/v1/chat/completions`) or an Anthropic endpoint (`/v1/messages`), one fresh request per probe with no tools, and scores the answers locally. It also checks signals from the API itself: the returned `model` field, prompt-token counts, `<think>` tags and response id format.
- **Mixed / rotating routing detection.** One backend always reports the same prompt-token count for the same request. If the count changes, there is more than one model or tokenizer behind the endpoint. `--runs N` repeats the whole probe set N times, judges by the worst run, and compares self-declared identity and capability between runs.
- **Official baseline comparison.** Run the probe once against the official API, save it, then pass it to `--baseline` when testing a relay. Identical token counts = same tokenizer. A constant extra N tokens = the relay injects a hidden system prompt. A varying difference = a different model.
- **Multi-endpoint comparison.** `ccfp compare a.json b.json …` puts several relays side by side in one table.
- **CI-friendly.** `--json` prints a machine-readable verdict; `--fail-under 75` exits with code 2 below that score.
- **Quick mode.** `--quick` (for both `probe` and `init`) uses about half the probes (17 requests instead of 31) and keeps all three difficulty tiers.
- **Identity table updated to November 2026**: Claude Fable 5.2 (released 2026-11, official cutoff 2026-06), Mythos 5.x, Gemini 3.7/3.8, Grok 4.7, DeepSeek V4.1, Qwen 3.8, Kimi K3.1, GLM-5.2/5.3, MiniMax M3/M3.1. In v2.3, `claude-fable-5-2` matched no identity at all.

</details>

<details>
<summary><b>v2.3: a real <code>/fingerprint</code> command in 14 assistants</b></summary>

- **Real `/fingerprint` commands for 14 assistants**. Assistants have converged on Agent Skills / command files, so every target now gets a dedicated, on-demand command instead of an always-on rules file. Older versions wrote into `AGENTS.md`, `.windsurfrules`, `.clinerules` and `copilot-instructions.md`, which injected the probe into *every* chat and overwrote those files; `init` now warns if such leftovers exist.
- **Never overwrites your files** — a target file that ccfingerprint did not generate is left alone unless you pass `--force`.
- **Knowledge anchors refreshed to October 2026** (Claude 5 / 5.5, GPT-6, Qwen3.8-Max, 2026 Nobel prizes …).
- **Fixed identity check** — models are trained before they are released, so asking a model about its *own* release date proved nothing and flagged genuine flagships. v2.3 instead checks that a model claiming identity X knows events that happened well before X's official knowledge cutoff.
- **Robust date scoring** — `2025-08-07`, `Aug 2025`, `7 August 2025` and `2025年8月` are all understood (±1 month), and a right-year-wrong-month answer counts as "roughly known" instead of fabrication.
- **Harder capability probes** — 2026 small models ace bat-and-ball and letter counting, so the battery now includes code tracing, calendar arithmetic, knights-and-knaves, inclusion–exclusion and a Chinese-remainder puzzle. Running code or tools to solve them is forbidden by the prompt.

</details>

Full history: [CHANGELOG.md](CHANGELOG.md).

## 🛠️ Updating the probe set

Everything lives in `src/dataset.json`:

- `knowledge` — dated probes (`date` + `check`); use `{"month": "YYYY-MM"}` for "when was X released" questions.
- `identities` — model-ID patterns with their release month and, when published, the official knowledge cutoff. Leave `cutoff` out when the vendor has not published one; the check then counts back from the release month. `routes_to` lists models the vendor officially serves under that id. The first matching pattern wins, so put specific ids above their family's generic entry; `ccfp models <id>` shows the match.
- `"quick": true` on a probe puts it in the quick probe set.
- `src/vendor-changes.json` — the official version-change log. Only changes a vendor states in its own changelog: date, vendor, the affected ids (`models`), from, to, a note and the source link; `records_up_to` is the day it was last checked. Used for hints only, never for scoring.

As model cutoffs advance, add new anchors and identities — no code changes needed. Answer keys are used only by `ccfp verify` and never rendered into the prompt the model sees.

## ⭐ Star History

<a href="https://star-history.com/#HoneyMeta/ccfingerprint&Date">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=HoneyMeta/ccfingerprint&type=Date&theme=dark" />
    <img alt="Star History Chart" src="https://api.star-history.com/svg?repos=HoneyMeta/ccfingerprint&type=Date" width="600" />
  </picture>
</a>

## 📄 License

MIT
