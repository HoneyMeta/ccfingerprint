<div align="center">

<img src="docs/assets/banner-zh.gif" alt="CCFingerprint：AI 模型身份指纹 · 降智检测" width="100%" />

<h3>你用的 AI 模型，真是你付钱买的那个吗？</h3>

<p>让模型答一组探针，再由<b>本地脚本确定性评分</b>：不信模型自报家门，也不让它给自己打分。<br/>
中转站换模型、降智、关推理、截上下文，一条命令就能查。</p>

[![Stars](https://img.shields.io/github/stars/HoneyMeta/ccfingerprint?style=flat-square&logo=github&color=yellow)](https://github.com/HoneyMeta/ccfingerprint/stargazers)
[![Release](https://img.shields.io/github/v/release/HoneyMeta/ccfingerprint?style=flat-square&color=blue)](https://github.com/HoneyMeta/ccfingerprint/releases)
[![Node](https://img.shields.io/badge/node-%3E%3D20-339933?style=flat-square&logo=node.js&logoColor=white)](package.json)
[![Assistants](https://img.shields.io/badge/AI%20助手-14%20款-8A2BE2?style=flat-square)](#-支持的-ai-助手)
[![License](https://img.shields.io/github/license/HoneyMeta/ccfingerprint?style=flat-square)](LICENSE)
[![Last commit](https://img.shields.io/github/last-commit/HoneyMeta/ccfingerprint?style=flat-square)](https://github.com/HoneyMeta/ccfingerprint/commits)

**中文** · [English](README_EN.md) · 🌐 [详细介绍](https://honeymeta.com/ccfingerprint) · [Gitee 镜像](https://gitee.com/honeymeta/ccfingerprint)

[安装](#-安装) · [工作原理](#-工作原理) · [认模型](#-后台到底是哪个模型ccfp-identify--ccfp-ui) · [检测中转站](#-直接检测-api-中转站ccfp-probe) · [降智检测](#-降智检测ccfp-iq) · [长期锚点](#-长期锚点对比ccfp-baseline) · [社区基准](#-社区共享基准可选) · [批量监控](#-批量检测与长期监控ccfp-run--ccfp-watch) · [更新日志](#-更新日志)

</div>

> [!TIP]
> **v2.15 一键测你正在用的接口：** `ccfp identify --local` 直接读出本机 Claude Code、Codex、Gemini CLI 现在连的地址、型号和 key，不用自己填；`ccfp ui` 里点“检测本机正在用的接口”就行，结果还能存成图片发给别人看。[怎么用 →](#测本机-claude-code--codex-正在用的接口)

**你是不是经常感觉 AI 模型"降智"了？怀疑实际使用的模型被偷偷替换，并非服务商所宣称的那个？**

CCFingerprint 是一个 AI 模型身份指纹识别工具。它让模型作答一组探针，再由**本地脚本进行确定性评分**——不依赖模型自我声明、也不让模型自己当裁判——帮你判断 AI 助手背后的模型是否货真价实、是否被降级。

<p align="center">
  <img src="docs/assets/architecture-zh.webp" alt="CCFingerprint 工作原理：收集作答 → 本地评分 → 结论" width="100%" />
</p>

## ✨ 亮点

- **不信自报家门**：模型自称是谁只做记录。结论看它真正知道什么、能做对什么；评分全在本地脚本里完成，答案键从不发给模型。
- **四种测法**：在 14 款 AI 助手里输入 `/fingerprint`；用 `ccfp identify` 认出后台最像哪个模型；用 `ccfp probe` 直接测 API 中转站；用 `ccfp iq` 专测降智（每次按随机种子现场出题，背不了题）。
- **有网页界面**：`ccfp ui` 在本机打开，总览、手动检测、自动巡检、检测历史都在里面，不用记命令。
- **不用填地址和 key**：`ccfp identify --local` 直接测本机 Claude Code、Codex、Gemini CLI 现在连的接口。
- **看接口本身的信号**：返回的 `model` 字段、输入 token 数、`<think>` 标签、响应 id、推理 token 数。换模型、轮换路由、注入隐藏提示词都会在这里留下痕迹。
- **和官方基准比**：先用官方 API 跑一次存成基准，再拿中转来比：是不是同一个分词器、有没有固定多出的 token，一比就知道。
- **长期盯着**：`ccfp run` / `ccfp watch` 一次测多个端点并定时重复，和上次相比出现变化就推送到飞书、钉钉、企业微信、Slack 或 Discord 群，也可以接 cron 和 CI。
- **抓得住官方自己的慢性降智**：`ccfp baseline` 录一个固定锚点，长期和它比；社区共享基准帮你分清是官方变了，还是自己的线路有问题。
- **报告能直接转发**：Markdown、独立 HTML（浅色 / 深色）、JSON；退出码适合 CI。

## 🚀 安装

在你的项目里打开 AI 助手（Claude Code / Codex / Cursor / Copilot 等），直接对它说：

> **安装 https://github.com/HoneyMeta/ccfingerprint**

AI 会按下面的「给 AI 的安装步骤」自动完成安装。国内连 GitHub 不稳定时，把地址换成 Gitee 镜像：**安装 https://gitee.com/honeymeta/ccfingerprint**（内容与 GitHub 同步）。

### 给 AI 的安装步骤

1. 从 GitHub 安装命令行工具（需要 Node.js 20+ 和 git）：
   ```bash
   npm install -g github:HoneyMeta/ccfingerprint
   ```
   连不上 GitHub 时改从 Gitee 镜像安装：
   ```bash
   npm install -g git+https://gitee.com/honeymeta/ccfingerprint.git
   ```
2. 在用户的项目根目录，按你自己是哪个助手运行 `ccfp init`（类型对照下方「支持的 AI 助手」表，英文用户加 `--lang en`）：
   ```bash
   ccfp init --ai claude      # Claude Code；Codex 用 codex，Cursor 用 cursor……
   ```
   没有全局安装权限时，可以免安装直接运行：`npx -y github:HoneyMeta/ccfingerprint init --ai claude`。
3. 告诉用户输入 `/fingerprint`（Codex 为 `$fingerprint`）开始鉴定；部分客户端需要重启或重新加载窗口才能识别新命令。

> ⚠️ npm 上的 `ccfingerprint` 包停留在旧版 1.1.0，已不再维护（没有 `ccfp verify`），**请不要用 `npm install -g ccfingerprint`**，以 GitHub 为准。

手动安装就是上面第 1、2 步自己执行一遍。

## ⚡ 使用（一步）

安装完成后，在 AI 助手里输入 **`/fingerprint`**（Codex 里是 **`$fingerprint`**）即可。模型会自动：
1. 凭内置知识作答全部探针；
2. 生成 `ccfp-report.json`；
3. **自己运行 `ccfp verify ccfp-report.json`**（找不到命令时改用 `npx -y github:HoneyMeta/ccfingerprint verify …`）；
4. 把确定性鉴定结论直接展示给你；
5. 告诉你**自测结果和过程存在哪个文件**（`ccfp-records/<时间>-<模型>.md`）；
6. 给出一段**交叉判断文本**，复制到另一个模型（如 Claude Code、ChatGPT、Antigravity 等）就能拿到第二意见。

> 不能执行终端命令的助手，会生成 `ccfp-report.json` 并提示你手动运行 `ccfp verify ccfp-report.json`。

英文版加 `--lang en`，例如 `ccfp init --ai claude --lang en`；一次给所有助手安装用 `--ai all`。从旧版升级后请重新运行一次 `ccfp init`，助手才会照新流程说出文件位置并给出交叉判断文本。

### 🔁 自测记录与交叉判断

`ccfp verify` 每次除了 `ccfp-verdict.md`，还会写一份自测记录：

| 文件 | 内容 |
|------|------|
| `ccfp-verdict.md` | 鉴定结论（只有题号和对错，不含题目和答案），每次覆盖 |
| `ccfp-records/<YYYYMMDD-HHmmss>-<模型>.md` | 结论 + **得分怎么来的**（起始 100，逐项扣分）+ **全过程**：每道题的题目、模型原答、参考答案、ccfp 的判分。按时间新建，不覆盖 |

记录的第二部分同时就是交叉判断文本，命令结尾会原样打印出来：

```text
自测结果和过程在 /你的项目/ccfp-records/20261213-221530-claude-opus-5-5.md，复制下面文字到其它模型（如 Claude Code、ChatGPT、Antigravity 等）可进行交叉判断。
最好换一个不经过被测接口或账号的模型。下面的文字含参考答案，要重新鉴定请开新会话。

======== ccfp 交叉判断文本（从下一行开始复制，粘贴给另一个模型） ========
你是独立复核人。下面是另一个 AI 模型（“被测模型”）做 ccfingerprint 身份自测的全部问答……
……
======== 交叉判断文本到此为止 ========
```

- **复核模型看到什么**：自称信息、身份表里该型号的发布时间和官方知识截止、每道题的题目 / 原答 / 参考答案 / ccfp 判分、风格签名。**看不到** ccfp 的总分、结论和疑点，免得它直接附和；它要按固定格式（`CCFP-CROSSCHECK v1`）回复判分分歧、真实知识边界、身份是否相符和自己的结论。
- **换个来源**：最好用别家模型，或者至少不走被测的中转 / 账号；复核模型的训练数据可能比题目旧，文本里已经提醒它“没听说过不等于编造”，以参考答案为准。
- **意见不一致时**：取更谨慎的那个结论，再用 `ccfp probe`（直连接口）或 `ccfp iq`（降智检测）拿硬证据。复核意见只作参考，不改变 ccfp 的评分。
- **防作弊**：记录里有参考答案。`ccfp-records/` 自带 `.gitignore` 和 `.ignore`（git 和按 ripgrep 搜索的助手都会跳过它）；提示词也要求助手不读这些文件，本会话里出现过上次鉴定输出就要开新会话重测。
- **开关**：`--no-crosscheck` 只存文件不打印文本，`--no-record` 不存记录，`--record <file>` 指定记录位置。`ccfp probe` 同样写记录，只打印一行文件位置，加 `--crosscheck` 才打印文本。`--lang` 不给时跟随报告的语言。

## 🧭 工作原理

一句话：`ccfp init` 装好命令 → 在助手里输入 `/fingerprint` → 模型作答、生成 `ccfp-report.json` 并自己运行 `ccfp verify` → 得到鉴定结论和 `ccfp-verdict.md`，全部在一次 `/fingerprint` 里完成（流程图见页首）。

模型作答四类探针（提示词里**只有题目、没有答案**）：

1. **自我声明**：自报模型 ID、开发商、上下文长度、知识截止——仅作记录与比对，不作为可信依据。
2. **知识边界探针**：带日期锚点的时间敏感题，用于推断**真实**知识截止、检测"自信编造"，以及发现联网作弊（知道自称截止日期之后的事）。
3. **能力探针（降智检测）**：分难度等级、答案唯一可校验的题（计数、严格指令遵循、带干扰项的 needle 召回、代码追踪、日历推算、逻辑推理、数论）。通过率过低 = 疑似被换成更弱的模型。
4. **风格指纹**：ASCII 签名，供人工参考。

`ccfp verify` 离线读取报告，按内置答案键确定性打分，推断真实知识截止、计算能力通过率，核对"自称身份"与"表现出的知识"是否一致，最后给出 0–100 可信度评分与结论（可信 / 存疑 / 不可信）。**整个评分过程不经过被测模型。**

`ccfp probe` 生成的报告还带有每个请求的接口元数据（返回的 `model`、输入/输出 token 数、响应 id、耗时、是否有 `<think>`），`verify` 会额外检查上面"接口信号"表里的各项。多轮报告按最差一轮打分。

## 🔎 后台到底是哪个模型（`ccfp identify` / `ccfp ui`）

让模型“凭感觉”写三组 1 到 355 的整数，每组 300 个左右。每个模型爱写哪些数、按什么顺序写，都有自己的习惯，和参考库里 90 个模型一比，就知道最像谁。一次检测通常 3 个请求。

```bash
export CCFP_API_KEY="sk-..."          # PowerShell: $env:CCFP_API_KEY = "sk-..."
ccfp identify --base-url https://relay.example.com/v1 --model gpt-6.3-astra
ccfp identify --local                 # 直接测本机 Claude Code / Codex 正在用的接口
ccfp ui                               # 或者打开本地网页，在网页里测
```

<p align="center">
  <img src="docs/assets/ui-check-zh.webp" alt="检测结果：结论、候选排名、接口信号、每一轮的数字条纹" width="80%" />
</p>

| 结论 | 意思 |
|------|------|
| 一致 | 数字习惯和你买的型号对得上 |
| 版本分不清 | 是这个型号，或者和它几乎一样的另一个版本（如同一型号的两个日期版） |
| 疑似换了模型 | 至少两轮都指向同一个别的模型；或者一轮指向它，而且接口返回的 `model` 自己也这么写 |
| 认不出 | 几轮对不上，或者没有哪个模型的把握到 75% |
| 测不了 | 你买的型号不在参考库里，不发请求。`--anyway` 可以照测，只告诉你最像谁 |

- **先复测再下结论**：第一轮对得上就结束；对不上会换一批题再测，最多 3 轮。
- **顺便查接口**：同样这几个请求里返回的 `model`、响应编号、`<think>` 标签、多出来的输入 Token 也会看，和指纹一起列为“双证据”。
- **`--model` 和 `--expect`**：接口用自己的名字（比如 `vip-1`）时，用 `--expect gpt-6.3-astra` 写上你实际买的型号。
- **没有 API 的网页和订阅账号**：`ccfp identify --sheet` 生成三段提示词，贴到聊天网页，把回复粘回文件，再运行 `ccfp identify --grade ccfp-identify-sheet.md --model <你选的型号>`。`ccfp ui` 里也能直接贴。
- **一次测多个、定时测**：`ccfp identify --config ccfp.config.json --every 6h`，和 `ccfp run` 用同一个[配置文件](#-批量检测与长期监控ccfp-run--ccfp-watch)和同一套[群推送](#有变化时推送到群里)。端点里写 `"identify": false` 可以跳过。

### 测本机 Claude Code / Codex 正在用的接口

```bash
ccfp identify --local                 # 找到几个测几个
ccfp identify --local codex           # 只测一个：claude-code、codex 或 gemini-cli
```

网页里对应的是“检测本机正在用的接口”（总览右上角的“本机工具”）：

<p align="center">
  <img src="docs/assets/ui-tools-zh.webp" alt="本机工具：Claude Code、Codex、Gemini CLI 现在连的地址和型号，可以直接测" width="60%" />
</p>

- **从哪里读**：Claude Code 的 `~/.claude/settings.json`、Codex 的 `~/.codex/config.toml` 和 `auth.json`、Gemini CLI 的 `~/.gemini`，以及对应的环境变量。只读用户级设置，不读项目目录里的，免得打开别人的仓库就把 key 发到别处。
- **key 怎么处理**：只发给设置里的那个地址，不显示，不写进文件。“加到总览”后，配置文件里只有一句 `"key_from": "codex"`；工具换了地址，旧端点就拿不到 key 了。`ccfp run` / `ccfp watch` 的端点也能写 `key_from`。
- **型号写的是 `opus`、`sonnet` 这类简称时**，按最新的型号算，并会告诉你按哪个算的；要测别的，加 `--model`。
- **测不了的**：用 Claude、ChatGPT、Google 账号登录的（没有 API key，可以用上面的贴回复方式）；走 Bedrock、Vertex 等云平台的；key 由脚本现取的（`apiKeyHelper`）。
- 有的中转只放行原版客户端，直接请求会被拒绝。这时会显示检测失败，不代表模型有问题。

### 网页界面（`ccfp ui`）

<p align="center">
  <img src="docs/assets/ui-overview-zh.webp" alt="ccfp ui 总览：每个端点的结论、最像的模型、数字条纹和最近几次结果" width="100%" />
</p>
<p align="center"><sub>截图是演示：线路名是虚构的，由本地假中转回放 Dubias 公开的真实模型回复。</sub></p>

四个页面：总览、手动检测（用接口测，或贴回复）、自动巡检、检测历史。中英文、深浅色都有。

结果可以存成图片，发群里、发帖都方便。图上没有接口地址，端点名字也要你勾选才写上去：

<p align="center">
  <img src="docs/assets/ui-share-zh.webp" alt="存成图片的检测结果：结论、购买的型号、最像的模型、数字条纹" width="60%" />
</p>

- 只有这台电脑能打开：只监听 `127.0.0.1`，而且要用启动时给出的带口令的地址。
- 网页里临时填的 key 只留在内存里，不写文件，关掉就没了；配置文件里只写环境变量名。
- 自动巡检要一直开着终端窗口。放在服务器上长期跑，用上面的 `--every` 命令。

### 准不准

2026-12-28 用 Dubias 公开的真实回复重放测的，90 个型号，每个 2 组，每次最多两轮；没有拿付费接口实测。

| 后台实际是 | 结果 |
|------|------|
| 就是你买的型号（180 次） | 175 次“一致”或“版本分不清”，5 次“认不出”，没有误报换模型 |
| 库里的另一个型号（16,016 种组合） | 92% 报“疑似换了模型”，8% 不下结论，8 次被当成“一致” |

- **只在参考库里比**。后台是库里没有的模型时，报出来的名字是错的，个别还会被当成“一致”。库里有谁：`ccfp identify --list`。
- **指纹不是证据**。推理强度、中转自带的系统提示词都会影响结果。报“疑似换了模型”时，用同样的设置测一次官方接口：官方正常、中转不正常，才说明问题在中转。
- **费用**：一次检测一般 4,000 个左右的输出 Token，推理模型可能上万；要测到第 3 轮就是三倍。
- `identify` 看“像谁”，`probe` 看“懂不懂它该懂的”，`iq` 看“有没有变笨”。拿不准时换一个再测。

参考库和打分方法来自 [Dubias](https://github.com/Ikaleio/dubias)（MIT），通过它的 SDK 使用。第一次会下载约 7.5 MB 的参考库，之后每天检查一次更新；除此之外，请求只发给你填的接口，不上传任何结果。

## 🔌 直接检测 API 中转站（`ccfp probe`）

API key 只从环境变量读取（默认 `CCFP_API_KEY`），不会写进报告。

```bash
# bash / zsh
export CCFP_API_KEY=sk-...
# PowerShell
$env:CCFP_API_KEY="sk-..."

# OpenAI 兼容接口（大多数中转）
ccfp probe --base-url https://relay.example.com/v1 --model claude-opus-5-6

# Anthropic Messages 接口，快速模式，重复 3 轮查轮换路由
ccfp probe --api anthropic --base-url https://relay.example.com --model claude-opus-5-6 --quick --runs 3

# Google Gemini 原生接口（key 也可以放在 GEMINI_API_KEY）
ccfp probe --api gemini --base-url https://generativelanguage.googleapis.com --model gemini-4-carbon

# MiniMax：OpenAI 兼容接口或 Anthropic 兼容接口
ccfp probe --base-url https://api.minimax.io/v1 --model MiniMax-M4
ccfp probe --api anthropic --base-url https://api.minimax.io/anthropic --model MiniMax-M4

# GPT-6.3 Astra：OpenAI Responses API（/v1/responses），加实验性的音频探针
ccfp probe --api responses --base-url https://relay.example.com/v1 --model gpt-6.3-astra --quick --audio
```

**GPT-6.3 Astra 怎么测**：它的知识截止是 2026-05，和 GPT-6.2 只差几个月，单靠知识题分不开 6.3 和 6.2，能分开的是更老、更便宜的模型。
真正的区分点是音频：GPT-6.3 是 OpenAI 第一个能直接听音频的模型。`--audio`（需要 `--api responses`）每次生成 3 段新的蜂鸣音频，
问“有几声蜂鸣”。中转接受了音频却数不对，说明音频被丢掉了或后端不是原生音频模型，记为软疑点；中转直接拒绝音频请求则只作提示
（“中转不转发音频”和“后端不支持音频”分不开）。这一项还没有在官方接口上实测过，所以标为实验性，不会单独定案。
中转不支持 `/v1/responses` 时 ccfp 会直接提示改用 `--api openai`，不出结论。

#### 怎么区分 Claude 5.6 和 5.5

中转拿 5.5 当 5.6 卖，两边的知识大部分重合，光看“该知道的知不知道”查不出来。请求（或自称）的是 Opus 5.6 / Sonnet 5.6 时，ccfp 会另外数一遍处在两代之间的事件答对几个：

| 答对 | 结论 |
|------|------|
| 0 个 | 更像上一代 5.5，软疑点，扣 10 分 |
| 1 个 | 分不清，建议 `--lang zh --runs 3` 重测 |
| 2 个以上 | 没有 5.5 的迹象，但不能证明就是 5.6 |
| 答对了 2026 年 6 月（5.5 的官方知识截止）以后的事 | 不是 5.5，前提是中转没有加联网搜索 |

2026-12-23 用真实模型核对（每题单独问，不给工具）：Opus 5.6 中英文都是 4 题全对，Opus 5.5 中文 0 题，英文只有一次答对 1 题；Sonnet 5.6 答对 3–4 题，
Sonnet 5.5 中文 0 题，**英文却能答对 3 题**。所以查 Sonnet 请用中文（默认就是），`--lang en` 查不出 5.5 冒充 5.6。每个模型只测了几次，拿不准时仍以和官方 API 对比为准。

`--base-url` 写到 `/v1`（或 `/v4`、`/v1beta/openai`）或只写域名都行。不确定 ccfp 认不认得某个模型？`ccfp models <模型 ID>`
会显示它被识别成哪个模型、发布月份、知识截止、应当知道哪些事件，以及厂商官方接口的响应 id 格式。原始报告存到 `ccfp-report.json`（`--report` 可改），鉴定结论存到 `ccfp-verdict.md`。

**和官方 API 对比（最可靠）**：先用官方 key 跑一次存成基准，再用同样参数测中转：

```bash
ccfp probe --base-url https://api.anthropic.com --api anthropic --model claude-opus-5-6 --quick --report official.json
ccfp probe --base-url https://relay.example.com --api anthropic --model claude-opus-5-6 --quick --baseline official.json
```

基准和被测报告必须用同一版本 dataset、同一 `--lang`、同一探针集（都加或都不加 `--quick`），否则不比。ccfingerprint 不自带任何模型的"标准答案"指纹，基准要你自己用官方接口生成。

**多个中转对比**：

```bash
ccfp compare relay-a.json relay-b.json relay-c.json --baseline official.json
```

**接口信号说明**：

| 信号 | 含义 |
|------|------|
| 返回的 `model` 字段与请求不符 | 强替换信号。很多中转会把这个字段改成你请求的名字，所以"相符"不能证明什么 |
| 相同请求的输入 token 数不一致 | 背后不止一个后端（轮换路由，或在多个供应商之间负载均衡） |
| 与官方基准固定差 N 个 token | 中转注入了隐藏系统提示词或改写了请求 |
| 与官方基准差值不固定 | 分词器不同，基本可以确定是另一个模型 |
| Claude / GPT / Gemini 名下出现 `<think>` 标签 | DeepSeek / Qwen 类开源模型的输出特征 |
| 响应 id 不是厂商官方格式（Claude 走 Messages 接口是 `msg_…`，MiniMax 是 32 位十六进制） | 中转做了协议转换（只作提示，不扣分） |
| 返回的 `model` 是厂商官方路由到的新模型（如 Gemini 4 Argon → Gemini 4 Carbon） | 不算替换，只作提示 |

每题一个请求：完整版 40 个，`--quick` 19 个，另加 3 个极短的 canary 请求（`--canary 0` 关闭）。`--runs N` 会把请求数乘以 N。

## 🧠 降智检测（`ccfp iq`）

```bash
export CCFP_API_KEY=sk-...
ccfp iq --base-url https://relay.example.com/v1 --model gpt-5.5
ccfp iq --base-url https://api.openai.com/v1 --model gpt-5.5 --seed 123456 --report official-iq.json   # 官方基准
ccfp iq --base-url https://relay.example.com/v1 --model gpt-5.5 --seed 123456 --baseline official-iq.json
```

“降智”通常是下面几种情况之一，`ccfp iq` 每种都有对应的可测信号：

| 降智方式 | 怎么测 |
|----------|--------|
| 换成更小 / 更便宜的模型 | 三档难度的推理题（大数乘法、长串数字母、列表操作、模运算、中国剩余定理、代码推演、骑士与无赖、容斥计数、排序、进制转换、日期计算），**每次按随机种子现场出题**，答案由脚本精确判分。不能背题，也没法用缓存答案应付。前沿模型难题正确率明显偏低、连简单题都错，都会报出来 |
| 推理强度被调低 / 关掉（GPT 推理模型最常见） | 读接口返回的 `usage.completion_tokens_details.reasoning_tokens`：自称推理模型却几乎全是 0，或比官方基准少一大截 |
| 请求被分流到其他渠道 | 文本再长也不会超过约 1.2 token/字符；某些请求的输入 token 比文本多出几千，就是被注入了隐藏提示词。只有一部分请求这样 = 请求在不同渠道间分流（还会比较两组请求的正确率） |
| 长上下文被截断 | 在指定长度（默认 32k token）的长文开头、中间、末尾各藏一个代码；开头丢失或计费 token 远少于实际长度 = 被截断；计费 token 远多于实际长度 = 计费虚高 |
| 输出被限长 | `--long-output`：要求输出 1..1500，因长度上限中途截断会报出来（模型自己省略只作备注） |
| 间歇性降智 | `--rounds 3` 多轮比较；`--history` 或 `ccfp watch` 长期跟踪，得分、推理 token、长上下文和上次相比变差时报警 |

- **最可靠的用法是和官方 API 对比**：用同一个 `--seed` 在官方接口和中转上各跑一次，再用 `--baseline` 比较得分、难题正确率、推理 token、长上下文和输出速度。没有基准时，只对前沿模型名（GPT-5 及以后、o 系列、Claude、Gemini 2.5 Pro/3、Grok 4、DeepSeek、Qwen 3 等）给绝对判断；mini / nano / flash / haiku 这类轻量模型只做记录。
- **题量**：`--level quick` 12 题、`standard` 23 题（默认）、`full` 46 题，另加 1 个长上下文请求（`--context 0` 关闭，`--context 128k` 改长度）。
- **推理参数**：`--reasoning-effort high` 各协议都能用：OpenAI 兼容接口发 `reasoning_effort`（OpenAI、MiniMax、Qwen 等），`--api responses` 发 `reasoning.effort`，Anthropic 协议发 `output_config.effort` 并开启自适应思考（Claude 4.7 起只接受这种方式），`--api gemini` 发 `thinkingLevel`。`--thinking-budget 8000` 只用于老的 Claude 模型和 Gemini 2.5。不加就用接口默认值。给的值不在该模型的官方列表里（如 GPT-6.3 只有 low / medium / high / xhigh / max）会提醒，但照样发送。
- **中转有没有忽略推理强度**：`--reasoning-effort max --effort-check` 会把难题再用 `low` 跑一遍，对比两次的推理 token。两者几乎一样，说明中转可能把 reasoning effort 丢掉或固定了（软疑点；有官方基准且官方相差 2 倍以上时为强疑点）。
- **网页版自测**（ChatGPT 网页版等）：`ccfp iq --sheet` 生成题单并打印 seed；整段粘贴给对方，把完整回复存成文件，再运行 `ccfp iq --grade reply.txt --seed <seed> --model <你选的模型>`。网页版拿不到 token 数据，只看正确率；请让它不要用代码工具。
- 输出：`ccfp-iq.json`（原始报告，`--from` 可重新评分）、`ccfp-iq.md`，可加 `--html`、`--json`；`--fail-under 70`、`--fail-on-downgrade` 用于 CI。
- 单次结果有抽样误差，一两道题的差别说明不了什么；结论里的“强”信号才是硬证据。

## 📌 长期锚点对比（`ccfp baseline`）

`--baseline` 比的是同一时刻的官方和中转，`--history` 比的是上一次。官方自己统一降智，或者每次只掉一点，这两种都发现不了。做法是把某一天的结果录成**锚点**，以后一直和它比：

```bash
export CCFP_API_KEY=sk-...
ccfp baseline pin --name gpt61 --base-url https://api.openai.com/v1 --model gpt-6.1 --reasoning-effort high   # 只需一次，121 个请求
ccfp baseline check --name gpt61                                        # 以后每次 13 个请求
ccfp baseline check --name gpt61 --base-url https://relay.example.com/v1 --api-key-env RELAY_KEY   # 拿中转和官方锚点比
ccfp baseline show --name gpt61                                         # 看锚点和历次检查
```

- **录锚点**：默认 quick 档 10 轮，每轮都现场出新题，中转没法用缓存答案应付。协议、档位、语言、推理强度、max_tokens、长上下文长度和出题器编号会一起锁进锚点，之后的检查自动照用。录完会告诉你这个锚点最小能发现多大的降幅（10 轮约 13 个百分点）。要拿锚点去查中转，建议 `--rounds 20`。
- **每次检查**：做一轮新题，结果按“接口 + 模型”累积；再把最近 1、2、4、8 … 次检查和此前的全部数据（锚点 + 更早的检查）各比一遍。突然掉和慢慢掉都能看到。
- **结论**：

  | 结论 | 判定线 |
  |------|--------|
  | 正常 | 没有越过下面任何一条线 |
  | 可疑 | 正确率 p ≤ 0.0002；或推理 token 降到 80% 以下且 p ≤ 0.00001；或返回的 `model` 出现新值、推理 token 消失等信号 |
  | 确认下降 | 正确率 p ≤ 0.00002；或推理 token 降到 70% 以下且 p ≤ 0.000001；或长上下文被截断 |
  | 无法判断 | 出错的请求太多，这次不计入累积 |

  报告里附差值和 95% 区间。p 是“如果什么都没变，出现这么大差距的概率”，不是“降智的概率”。
- **要多久才能发现**（每天查一次，模拟结果）：

  | 变化 | 报“可疑” | 报“确认” |
  |------|----------|----------|
  | 难题正确率 90% → 70%（之前正常了一个月） | 半数在第 6 次，九成在第 14 次以内 | 半数在第 9 次，九成在第 20 次以内 |
  | 推理 token 少 40% | 4 次左右 | 4 次左右 |
  | 每周掉 1 个百分点 | 第 13 周左右 | 第 16 周左右 |
  | 什么都没变，连查 90 次（误报） | 1.6%；接口本身每天有些波动时 7.3% | 0.1%；有波动时 1.1% |

  > 这些数字来自模拟，假设前沿模型难题正确率约 90%；还没有用真实接口长期校准过。如果接口每天的波动很大，误报会明显变多（最坏的模拟里，90 次检查有 35% 出现过“可疑”）。看到“可疑”请先多查几次。
- **官方换版本了**：返回的 `model` 变了会提示。确认后运行 `ccfp baseline pin --name gpt61 --repin` 重新录制，参数沿用旧锚点；旧锚点会保留，`show` 会列出新旧锚点的差别。
- **官方和中转对照**：中转（不是厂商自己的接口都算）查出“可疑”或“确认”时，报告会看同一个锚点最近 7 天走官方接口的检查（记录里有这个模型换版本的，只看换版本以后的），给出三种结论之一：

  | 官方接口最近一次检查 | 结论 |
  |----------------------|------|
  | 正常 | 变化只出现在这条线路上 |
  | 也是可疑或确认 | 官方那边也变了，先在官方接口上 `--repin`，再拿这条线路和新锚点比 |
  | 没有 | 分不清是官方变了还是线路的问题，附上要运行的命令（如 `ccfp baseline check --name gpt61`） |

  只读 `ccfp-baselines/` 里已有的检查记录，不发任何请求。所以拿中转比锚点时，最好隔几天也用官方接口查一次。`--json` 里是 `official_comparison`。
- **官方版本变更记录**：`ccfp models --changes` 列出厂商在自己的更新日志里写明的换版本，每条附来源链接，表头写着记录截至哪天。检查结果是“可疑 / 确认”或返回的 `model` 出现新值，而记录里正好有这个模型在锚点录制之后、本次检查之前（含当天）的换版本，报告会附上这条记录，措辞按线路分两种：
  - 锚点和本次检查都走官方接口：“厂商在 12-14 换了版本，这次变化很可能来自厂商。可以用 --repin 重新录制锚点（旧锚点会保留）。”
  - 其它线路：“锚点是在厂商换版本之前录制的，已经过时；这次差异既不能归到厂商，也不能归到这条线路。先在官方接口上 --repin，再拿这条中转和新锚点比。”

  官方接口检查过、换版本以后仍然正常时，就只给上面的对照结论，不再附这条记录。这张表随 ccfp 版本发布，总会滞后：表里没有记录，不代表厂商没换版本，ccfp 也不会因此说“是中转的问题”。`--json` 里是 `vendor_change`。
- **每天自动查**：在 `ccfp.config.json` 的端点里加 `"anchor": "gpt61"`，配合 `ccfp watch --every 1d` 或系统定时任务。只查一条线路时，直接把 `ccfp baseline check --name gpt61 --fail-on-drift` 放进定时任务就行：确认下降时退出码为 2（`--fail-on-suspect` 连“可疑”也算）。
- **文件**：锚点和检查记录在 `ccfp-baselines/`，可以放进 git；里面有接口地址，但没有 key、题目和回答。
- **局限**：每次只有 8 道难题，掉 10 个百分点要一个月左右才会报“可疑”，而且经常到不了“确认”；想更快就加 `--rounds 3`。出题器编号变了（ccfp 改了题目或判分）时旧锚点不能再用，会直接拒绝并提示重录。

## 🌐 社区共享基准（可选）

你自己的锚点只能从录制那天算起，也分不清“官方变了”和“只有我的线路有问题”。把很多人走官方接口的结果放在一起，就能分清。**默认什么都不上传。**

```bash
ccfp baseline check --name gpt61 --community      # 只看不传：顺便和社区数据对照
ccfp community compare                            # 看社区里现在有哪些分组
ccfp community submit --name gpt61                # 预览要提交的内容，什么都不发送
ccfp community submit --name gpt61 --yes          # 确认后提交
```

| 对照结果 | 意思 |
|----------|------|
| 官方那边也下降了 | 多个账号走官方接口的结果从某天起一起掉了，更可能是官方变了 |
| 问题更可能在你这条线路 | 社区的官方数据没变，你的明显更低 |
| 一致 | 你的结果和社区的官方数据差不多 |
| 数据不足 / 没有这组参数 | 这组参数不到 5 个账号、10 轮，不作判断。刚开始大部分分组都会是这样 |
| 彼此不一致 | 走官方接口的提交之间分歧太大，不作判断 |

- **提交会公开什么**：提交就是用**你自己的 GitHub 账号**在 [提交帖](https://github.com/HoneyMeta/ccfingerprint/discussions/5) 里发一条公开评论，内容是测试参数、每道题的对错和 token 数，以及线路类型（只有 official / other 一个词）。**不会包含** API key、Base URL、域名、中转站名字或别名、题目和回答。
- **怎么提交**：`--yes` 通过你本机已登录的 [`gh`](https://cli.github.com/) 发送，ccfp 不碰 GitHub 凭据；没有 `gh` 就把预览内容原样贴过去。在国内连不上 GitHub 时，对照功能会自动改走 Gitee 镜像，但提交需要能访问 GitHub。
- **规则**：每个账号、每组参数、每天只算一条；账号注册满 30 天；检测后 48 小时内提交；单个账号最多占三分之一，明显离群的账号会被剔除。想撤回就删掉自己的评论。完整规则见 [说明帖](https://github.com/HoneyMeta/ccfingerprint/discussions/4)。
- **汇总**：GitHub Actions 每 3 小时把帖子汇总成 [`community.json`](https://github.com/HoneyMeta/ccfingerprint/blob/community-data/community.json)，脚本在 `.github/scripts/community-aggregate.mjs`，谁都可以自己重算一遍。
- **它不能证明什么**：这些是自愿上报、无法核实的数字，是统计证据，不是对任何一家服务商的认定。

## 📈 批量检测与长期监控（`ccfp run` / `ccfp watch`）

把端点写进一个 JSON 文件，例如 `ccfp.config.json`：

```json
{
  "lang": "zh",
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
ccfp run --config ccfp.config.json                    # 所有端点各测一次
ccfp watch --config ccfp.config.json --every 6h       # 每 6 小时重复一次，Ctrl+C 停止
ccfp history ccfp-runs/history.jsonl --html history.html
```

- 顶层的键对所有端点生效，单个端点可以覆盖。键名就是 `ccfp probe` 的选项（下划线或驼峰都行）：`base_url`、`model`、`api`、`api_key_env`、`quick`、`runs`、`canary`、`concurrency`、`timeout`、`max_tokens`、`temperature`、`lang`、`baseline`。
- 加 `"iq": true`（或 `{"level": "standard", "context": 32000, "long_output": true, "reasoning_effort": "high"}`）会在每个端点上顺带跑 `ccfp iq`（默认 quick 档），同一轮所有端点用同一套题，并与 `baseline` 端点的结果对比；输出 `<name>.iq.json/.md/.html`，历史记在 `iq-history.jsonl`，汇总里多一张降智检测表。
- 加 `"anchor": "gpt61"` 会把这个端点和 `ccfp baseline pin` 录好的锚点比一次（锚点目录用 `baseline_dir` 指定，默认 `ccfp-baselines`）；结果写进 `<name>.anchor.md/.html` 和汇总，越线时算一项变化。
- 某个端点和上一次相比有变化，而[官方版本变更记录](#-长期锚点对比ccfp-baseline)里正好有这个模型在两次检测之间的换版本时，汇总、`ccfp history`、`ccfp probe --history` 和 `--json`（`vendor_change`）会附上这条记录和来源。走官方接口时说变化很可能来自厂商；走其它线路时说上一次检测在换版本之前，这次差异既不能归到厂商，也不能归到线路，先检测一次官方接口再比。
- `baseline` 可以写同一文件里另一个端点的名字（它会先测），也可以写一个已保存报告的路径。输入 token 只在同协议的端点之间比较（上例的 `relay-b` 只比较能力和知识）。
- 运行设置：`out_dir`（默认 `ccfp-runs`）、`history`（默认 `<out_dir>/history.jsonl`）、`html`（默认 `true`）、`fail_under`、`fail_on_drift`。
- `out_dir` 里的输出：`<name>.json`（原始报告）、`<name>.md` / `<name>.html`（鉴定结论）、`summary.md` / `summary.html`（所有端点并排 + 变化）、`history.jsonl`。
- 缺 key 的端点会跳过并在汇总里列出，其余照常检测（最后退出码为 1）。
- 不想让 `watch` 一直挂着，可以用系统的定时任务（cron / 任务计划程序）跑 `ccfp run --config ccfp.config.json --fail-on-drift`。单个端点也行：`ccfp probe … --history history.jsonl --fail-on-drift`。

### 有变化时推送到群里

在群里加一个自定义机器人，把它给的 webhook 地址放进环境变量，再在 `ccfp.config.json` 里写上变量名：

```json
"notify": { "url_env": "CCFP_WEBHOOK", "secret_env": "CCFP_WEBHOOK_SECRET" }
```

```bash
ccfp notify --config ccfp.config.json                 # 先发一条测试消息
ccfp watch --config ccfp.config.json --every 6h       # 之后有变化就会推送
```

收到的消息是这样的：

```text
[ccfp] 3 个端点里有 2 个需要看一下 · 2026-12-27 20:31

relay-a（71/100 存疑）
- [强] canary 输入 token 数 40 → 52：同样的请求换了分词器或注入的系统提示词，后端变了
- [强] 接口返回了新的 model 字段 claude-sonnet-5-6（上次 claude-opus-5-6）
- [强] 结论 可信 → 存疑
- 可信度 92 → 71

relay-b（失败）
- 检测失败：HTTP 401: invalid api key

其它端点：
- official: 96/100 可信

详情见 ccfp-runs/summary.md
```

| 服务 | 在哪里拿地址 | 说明 |
|------|--------------|------|
| 飞书 / Lark | 群设置 → 群机器人 → 自定义机器人 | 安全设置选“签名校验”时填 `secret_env`；选“自定义关键词”时把关键词设成 `ccfp` |
| 钉钉 | 群设置 → 机器人 → 自定义 | 安全设置选“加签”时填 `secret_env`；选“自定义关键词”时把关键词设成 `ccfp` |
| 企业微信 | 群设置 → 消息推送（群机器人） | 单条最多 2048 字节，超出会截断 |
| Slack | Incoming Webhooks | |
| Discord | 频道设置 → 整合 → Webhook | 单条最多 2000 字，超出会截断 |
| 其它（n8n、自己的服务等） | 任意 https 地址，内网可以用 http | 发 JSON：`text`、`events`、`endpoints` |

- **什么时候发**：和上次相比有变化（见下表）、开始检测失败、可信度低于 `fail_under`、锚点结论变了。检测失败、分数过低和锚点结论只在开始和恢复时各说一次，不会每轮重复。想每轮都收到一条，加 `"on": "always"`。
- **不会漏**：没发出去的消息会和下一条一起补发，`ccfp run` 的退出码为 1。
- **地址等于密码**：谁拿到 webhook 地址都能往群里发消息，所以配置文件里只写环境变量名，直接写地址会报错。消息里没有 key、接口地址和本机路径。
- 要发到几个群，`notify` 写成数组；临时不想推送，加 `--no-notify`。服务一般按地址自动识别，走自己的转发地址时用 `"type"` 指定（`feishu`、`dingtalk`、`wecom`、`slack`、`discord`、`json`）。

**和同一端点上一次检测相比，哪些算"变化"：**

| 变化 | 强弱 |
|------|------|
| canary 输入 token 数不同（同语言、同 dataset、同协议） | 强：分词器变了，或注入了新的隐藏系统提示词 |
| 出现以前从没返回过的 `model` 字段 | 强 |
| 自称身份变了 | 强 |
| 出现混合 / 轮换路由 | 强 |
| 结论变差（可信 → 存疑 → 不可信） | 强 |
| 可信度下降 15 分以上 | 弱 |
| 能力通过率下降 25 个百分点以上 | 弱 |
| 推断知识截止往前退 6 个月以上 | 弱 |

阈值都高于单次检测的正常波动，答错一两道题不会报警。`ccfp history --fail-on-drift` 只看每个端点最近一次检测，旧的异常不会让 CI 一直红着。

## 🤖 在 CI 里使用

```bash
ccfp verify ccfp-report.json --json --fail-under 75
ccfp probe --base-url "$RELAY_URL" --model claude-sonnet-5-6 --quick --json --fail-under 75
```

退出码：`0` 正常；`1` 参数或文件错误；`2` 可信度低于 `--fail-under`，或加了 `--fail-on-drift` 且与上次相比有变化，或 `ccfp identify` 加了 `--fail-on-mismatch` 且疑似换了模型。`--json` 把结论（等级、分数、疑点、接口信号）以 JSON 输出到 stdout，Markdown 仍会写到 `--output`。

## 📋 命令

| 命令 | 描述 |
|------|------|
| `ccfp init --ai <type>` | 安装 `/fingerprint` 命令 |
| `ccfp verify [report]` | 对 `ccfp-report.json` 进行本地评分（默认读取当前目录） |
| `ccfp identify --base-url <url> --model <id>` | 从数字习惯认出后台最像哪个模型 |
| `ccfp identify --local [工具]` | 测本机 Claude Code / Codex / Gemini CLI 正在用的接口 |
| `ccfp identify --config <file> --every <间隔>` | 定时检测配置里的所有端点，有变化时推送 |
| `ccfp identify --sheet` / `--grade <file>` / `--list` | 生成贴到聊天网页的提示词 / 给贴好回复的文件打分 / 列出参考库里的模型 |
| `ccfp ui` | 打开本地网页：总览、手动检测、自动巡检、检测历史 |
| `ccfp probe --base-url <url> --model <id>` | 直接探测一个 API 端点并评分 |
| `ccfp compare <reports...>` | 多个报告并排对比 |
| `ccfp run --config <file>` | 按配置文件检测所有端点、并排对比、记录历史 |
| `ccfp watch --config <file> --every <间隔>` | 定时重复 `run`（`30m`、`6h`、`1d`） |
| `ccfp notify --config <file>` | 给配置里的每个群发一条测试消息 |
| `ccfp history [file]` | 查看历史和每次之间的变化 |
| `ccfp iq --base-url <url> --model <id>` | 降智检测（选项见 `ccfp iq --help` 和上文） |
| `ccfp iq --sheet` / `--grade <reply>` | 网页版降智自测：生成题单 / 给回复评分 |
| `ccfp baseline pin` / `check` / `show` `--name <锚点>` | 录制锚点 / 和锚点对比并累积 / 查看锚点与历次检查 |
| `ccfp community compare` / `submit` | 和社区共享基准对照 / 预览并提交自己的结果（加 `--yes` 才发送） |
| `ccfp models [id]` | 查看模型身份表，或某个模型 ID 被识别成什么 |
| `ccfp models --changes [id]` | 官方版本变更记录（记录截至哪天、每条的来源） |

<details>
<summary><b>全部选项</b></summary>

| 选项 | 适用命令 | 描述 | 默认值 |
|------|----------|------|--------|
| `--ai <type>` | init | 目标助手（见下表），或 `all` 一次装全部 | claude |
| `--lang <language>` | 全部 | 语言 (zh, en) | zh（verify 跟随报告的语言） |
| `--output <path>` | 全部 | init: 输出目录；其他: Markdown 结论文件 | . / ccfp-verdict.md / ccfp-compare.md |
| `--force` | init | 覆盖不是 ccfingerprint 生成的同名文件 | 关 |
| `--quick` | init, probe | 快速探针集（约一半题目） | 关 |
| `--json` | verify, probe, compare, run, watch, history | 以 JSON 输出结论 | 关 |
| `--fail-under <score>` | verify, probe, compare, run, watch | 可信度低于该值时退出码为 2 | - |
| `--baseline <report>` | verify, probe, compare | 官方接口生成的基准报告 | - |
| `--api <protocol>` | probe, iq, run | `openai`、`responses`、`anthropic` 或 `gemini` | openai |
| `--api-key-env <name>` | probe | 存放 API key 的环境变量 | CCFP_API_KEY |
| `--runs <n>` | probe | 整套题重复 n 轮 | 1 |
| `--canary <n>` | probe | 用于检查 token 稳定性的相同短请求数 | 3 |
| `--concurrency <n>` | probe | 并发请求数 | 4 |
| `--max-tokens <n>` / `--temperature <t>` | probe | 默认 anthropic 发 2048、openai 不发；temperature 默认不发 | - |
| `--timeout <s>` | probe | 单个请求超时秒数 | 120 |
| `--report <path>` | probe | 原始报告保存位置 | ccfp-report.json |
| `--html <path>` | verify, probe, compare, history | 另存一份独立的 HTML 报告 | - |
| `--record <file>` / `--no-record` | verify, probe | 自测记录保存位置 / 不保存记录 | `<--output 所在目录>/ccfp-records/<时间>-<模型>.md` |
| `--no-crosscheck` | verify | 不在结尾打印交叉判断文本（记录里照样有） | 打印 |
| `--crosscheck` | probe | 在结尾打印交叉判断文本 | 不打印 |
| `--history <file>` | probe, run, watch | JSONL 历史文件，并检查与上次相比的变化 | run: `<out_dir>/history.jsonl` |
| `--fail-on-drift` | probe, run, watch, history | 与上次相比有变化时退出码为 2 | 关 |
| `--config <file>` | run, watch, notify | 端点配置文件（JSON） | - |
| `--no-notify` | run, watch | 这次不推送 | 有 `notify` 就推送 |
| `--out-dir <dir>` | run, watch | 报告输出目录 | ccfp-runs |
| `--every <间隔>` / `--times <n>` | watch | 每轮间隔 / 跑 n 轮后停止 | - / 一直运行 |
| `--last <n>` | history | 每个端点显示的行数 | 20 |
| `--changes` | models | 列出官方版本变更记录；给了 id 只列这个模型的 | 关 |

</details>

## 🧩 支持的 AI 助手

| `--ai` | AI 助手 | 生成文件 | 调用方式 |
|--------|---------|----------|----------|
| `claude` | **Claude Code** | `.claude/skills/fingerprint/SKILL.md` | `/fingerprint` |
| `codex` | **OpenAI Codex** | `.agents/skills/fingerprint/SKILL.md`（+ `agents/openai.yaml`） | `$fingerprint` |
| `cursor` | Cursor | `.cursor/skills/fingerprint/SKILL.md` | `/fingerprint` |
| `copilot` | GitHub Copilot（VS Code） | `.github/prompts/fingerprint.prompt.md`（agent 模式） | `/fingerprint` |
| `windsurf` | Windsurf / Devin Desktop | `.windsurf/workflows/fingerprint.md` | `/fingerprint` |
| `cline` | Cline | `.cline/skills/fingerprint/SKILL.md` | `/fingerprint` |
| `kiro` | Kiro | `.kiro/skills/fingerprint/SKILL.md` | `/fingerprint` |
| `augment` | Augment Code | `.augment/commands/fingerprint.md` | `/fingerprint` |
| `trae` | Trae | `.trae/commands/fingerprint.md` | `/fingerprint` |
| `opencode` | OpenCode | `.opencode/commands/fingerprint.md` | `/fingerprint` |
| `qwen` | Qwen Code | `.qwen/commands/fingerprint.md` | `/fingerprint` |
| `roo` | Roo Code | `.roo/commands/fingerprint.md` | `/fingerprint` |
| `antigravity` | Google Antigravity | `.agents/skills/fingerprint/SKILL.md` | `/fingerprint` |
| `gemini` | Gemini CLI（企业版） | `.gemini/commands/fingerprint.toml` | `/fingerprint` |

Skill 文件设置了 `disable-model-invocation: true`，只有你主动调用时才会运行。Codex 不认这个字段，所以 description 里写明了“仅在用户主动调用时运行”；`agents/openai.yaml` 只放显示名称，不再带 `policy.allow_implicit_invocation: false`（它会让 Codex 把 skill 从列表里藏起来，见 [#2](https://github.com/HoneyMeta/ccfingerprint/issues/2)）。在 shell 里用 `codex exec` 调用时请用单引号，例如 `codex exec '$fingerprint'`，否则 `$fingerprint` 会被 shell 当成变量展开成空字符串。

## 🆕 更新日志

### v2.15

- **一键测你正在用的接口**：`ccfp identify --local`，或网页里点“检测本机正在用的接口”。地址、型号和 key 从 Claude Code、Codex、Gemini CLI 的设置里读，不用自己填。见[测本机 Claude Code / Codex 正在用的接口](#测本机-claude-code--codex-正在用的接口)。
- **结果存成图片**：可以下载或直接复制，图上没有接口地址。
- 端点可以写 `"key_from": "claude-code"`（或 `codex`、`gemini-cli`），key 用那个工具设置里的，配置文件里不出现 key。
- **修正误报**：`ccfp probe` 有个别请求因为限流或断线失败时，以前会当成“模型不知道”或“能力没过”来扣分，甚至报“比自称的模型旧”。现在这些题不计分，并在报告里写明有几个请求失败。旧报告用 `ccfp verify` 重新评一次就能得到新结果。
- 数据集不变，历史和基准可以接着用。

<details>
<summary><b>v2.14：认出后台是哪个模型，还有网页界面</b></summary>

- **`ccfp identify`：认出后台最像哪个模型**。3 个请求，和参考库里的 90 个模型比数字习惯；对不上会换题复测，两轮都指向同一个别的模型才报“疑似换了模型”。见[后台到底是哪个模型](#-后台到底是哪个模型ccfp-identify--ccfp-ui)。
- **`ccfp ui`：本地网页界面**。总览、手动检测、自动巡检、检测历史，中英文、深浅色。
- 没有 API 的聊天网页和订阅账号可以贴回复来测；`--config` 一次测多个端点，`--every` 定时测，换了模型时推送到群里。
- 参考库和打分方法来自 [Dubias](https://github.com/Ikaleio/dubias)（MIT）。准确度是用它公开的真实回复重放测的，没有拿付费接口实测；你要是测出明显不对的结果，请提 issue。

</details>

<details>
<summary><b>v2.13：有变化时推送到群里</b></summary>

- **有变化时推送到群里**：飞书、钉钉、企业微信、Slack、Discord，或任意 webhook。见[有变化时推送到群里](#有变化时推送到群里)。
- `ccfp notify` 发测试消息；`--no-notify` 临时不推送。
- 消息格式按各家文档写，并用无效地址请求过真实服务，都返回了各自的“地址无效”错误。没有用真实的群测过送达和签名，有问题请提 issue。
- 身份表加入 Kimi K3.2（2026-12-22 发布 Kimi K3.2 Flash），以前会认成 Kimi K3。数据集版本不变，历史和基准可以接着用。

</details>

<details>
<summary><b>v2.12：Claude 5.6，检查是不是拿 5.5 冒充 5.6</b></summary>

- **Claude 5.6**：身份表加入 Claude Opus 5.6、Claude Sonnet 5.6（2026-12-21 发布，知识截止 2026-10，100 万上下文）和 GPT-6.2 Cyber（2026-12-21，只对获批机构开放）。
- **相邻版本辨别**：请求 5.6 时检查后端是不是更像 5.5，见 [怎么区分 Claude 5.6 和 5.5](#怎么区分-claude-56-和-55)。结论写在鉴定报告里，`--json` 里是 `version_check`。
- **新增 5 道知识题**：2025 年图灵奖、2026 年阿贝尔奖（快速模式也有）、DeepSeek V4 发布时间、2026 年 NBA 总冠军、2026 年世界杯决赛。完整版现在 40 个请求，`--quick` 19 个。
- `ccfp models <模型 ID>` 会显示这个型号能和哪个上一代区分、有几道题。
- 数据集 2.12.0：旧数据集的 `--baseline` 报告和历史里的 canary 比较，要用新版本各跑一次后才恢复；`/fingerprint` 用户请重新运行 `ccfp init`。`ccfp baseline` 的锚点不受影响。

</details>

<details>
<summary><b>v2.11：官方和中转对照、官方版本变更记录</b></summary>


- **官方和中转对照**（`ccfp baseline check`）：中转查出“可疑”或“确认”时，看同一个锚点最近在官方接口上的检查，给出三种结论之一：
  变化只在这条线路上；官方也变了，先 `--repin`；还没查过官方（附命令）。只读已有记录，不发请求。
  比社区数据更直接地回答了 [#3](https://github.com/HoneyMeta/ccfingerprint/issues/3) 的问题：是官方变了，还是线路有问题。
- **官方版本变更记录**（`ccfp models --changes`）：厂商在更新日志里写明的换版本，附来源和“记录截至”日期。目前两条：
  2026-12-14 DeepSeek 的 `deepseek-flash` 换成 DeepSeek-V4.1-Flash-1214（之前是 1017）；2026-12-15 Google 把 `gemini-4-argon` 路由到 `gemini-4-carbon`。
  锚点或上一次检测在换版本之前时，`baseline check`、`ccfp run` / `watch` / `history` 会按线路给出提示。表里没有记录，不代表厂商没换。
- **身份表**：Gemini Helium（`gemini-helium`，2026-12-18，接替 Gemini 4 Hydrogen；Google 没说 hydrogen 会路由过去，所以变更记录里没有它）、
  Qwen4-35B-A3B（2026-12-03）、Mistral 5 Flash / Nano（2026-12-17，预览版）、Muse Glimmer 1.5（2026-12-18，开放权重）；
  `deepseek-flash` 的发布月份仍按 V4.1 算（2026-09）：厂商没公布 1214 的知识截止，`verify` 不多要求它知道后来的事。`ccfp iq` 把 Gemini Helium 当作轻量的推理模型。
- 锚点自己走中转时，返回的 `model` 变了不再说“官方可能换了版本”。
- 数据集 2.11.0，没有新题，锚点照常可用。旧数据集生成的 `--baseline` 报告和 probe 历史里的 canary 比较，要等用新版本各跑一次后才恢复；
  `/fingerprint` 用户重新运行 `ccfp init` 可以去掉数据集版本不一致的提示。

</details>

<details>
<summary><b>v2.10：长期锚点、社区共享基准、出题器编号</b></summary>

两项功能都来自 [@xiaoyumuxi](https://github.com/xiaoyumuxi) 在 [#3](https://github.com/HoneyMeta/ccfingerprint/issues/3) 里的提议。

- **长期锚点**（`ccfp baseline pin / check / show`）：录一次，以后每次用 13 个请求和它比，结果会累积；能发现官方自己的降智和慢慢变差。
  结论分正常、可疑、确认三档，附 95% 区间。`ccfp run` 的端点里写 `"anchor"` 也能用。
- **社区共享基准**（`ccfp community compare / submit`、`check --community`）：分清是官方变了，还是你的线路有问题。提交完全自愿，先预览，加 `--yes` 才发。
- **出题器编号**：`ccfp iq` 的报告多了 `generator` 字段。出题和判分的行为变了它才会变，编号不同的结果不再互相比较分数。
  2.6.0–2.9.0 的旧报告没有这个字段，照常可用。

</details>

<details>
<summary><b>v2.9：自测记录、交叉判断文本、评分修正</b></summary>

- **自测记录**：`ccfp verify` 每次在 `ccfp-records/` 下新建 `<时间>-<模型>.md`，包括结论、扣分明细（起始 100，逐项扣分）和全过程
  （每道题的题目、模型原答、参考答案、ccfp 判分）。目录自带 `.gitignore` / `.ignore`，不会进 git，也不会被助手搜索到。
- **交叉判断文本**：命令结尾打印“自测结果和过程在 …，复制下面文字到其它模型（如 Claude Code、ChatGPT、Antigravity 等）可进行交叉判断”，
  再给出两条分隔线之间的复核文本。复核模型看不到 ccfp 的总分和结论，按固定格式回复。`/fingerprint` 的提示词要求助手原样转述；
  升级后请重新运行 `ccfp init`。`--no-crosscheck`、`--no-record`、`--record <file>`；`ccfp probe` 也写记录，加 `--crosscheck` 打印文本。
- **评分修正**：只答对年份、没说月份的发布时间题记为“只答了年份（不计）”，既不算知道，也不算编造；月份差 3 个月以内仍算大致正确，
  差得更远算答错。以前一个旧模型冒充新模型时，把每个没听说过的发布都答成“2026 年”也能拿到“可信”。推断“知道晚于自称截止的事件”
  只看完全答对的题。
- `ccfp verify` 不给 `--lang` 时跟随报告的语言（以前英文报告也输出中文提示）。数据集仍是 2.8.0，基准和历史可以继续对比。

</details>

<details>
<summary><b>v2.8：GPT-6.3 Astra、<code>--api responses</code>、音频探针</b></summary>

- **GPT-6.3 Astra**（`gpt-6.3-astra`，2026-12-11 发布，官方知识截止 2026-05）进入模型身份表，并附官方公布的上下文窗口（1,050,000）、
  最大输出（128,000）、输入类型（文本、图片、音频）和 reasoning effort 档位，`ccfp models gpt-6.3-astra` 可以看到。
- **请求的模型也要过知识自检**：以前只有模型自报了名字才做“该模型应当知道哪些事件”的检查，后端不报名字、对知识题一律答“不知道”就能拿满分。
  现在你请求的模型（`--model`）本身就要通过这项检查；自报的名字和请求的不一样只作提示（新模型常不知道自己叫什么）。
  准确答出官方知识截止两个月以后的事件（至少 2 个）记为软疑点：中转加了联网搜索，或后端是别的模型。
- **`--api responses`**：OpenAI Responses API（`/v1/responses`），`probe`、`iq`、`run` 都能用；读取 `reasoning_tokens`、`incomplete` 状态，
  响应 id 不是 `resp_…` 时提示中转做了协议转换。中转不支持这个接口时直接说明，不出结论。
- **`ccfp probe --audio`（实验性）**：3 段每次新生成的蜂鸣音频（16 kHz WAV），只有原生音频模型能数对。
- **`ccfp iq --effort-check`**：对比 `low` 与所选 reasoning effort 下难题的推理 token，发现忽略推理强度的中转。
- **修复**：Gemini 长输出被 `MAX_TOKENS` 截断时，被误报为“模型自己提前结束”，现在按长度上限处理（Responses API 的 `max_output_tokens` 同样）。
- 所有请求都失败时（地址或协议填错），`probe` 和 `run` 不再给出“疑似降智”的结论，而是报错并提示原因。
- 数据集 2.8.0，新增知识题 `gpt63_release`（2026-12）。用旧数据集记录的基准和历史不能直接对比，请重新录一份。

</details>

<details>
<summary><b>v2.7：Gemini 4、GPT-6.2、MiniMax M4、<code>--api gemini</code></b></summary>

- **模型身份表更新到 2026 年 12 月**：Gemini 4 Carbon / Neon / Hydrogen / Argon、GPT-6.2（Astra / Sol）、MiniMax M4、
  Qwen4-Max、GLM-5.4、Mistral Large 4，以及 `deepseek-flash` 别名。更正了 Gemini 4（2026-10）和 DeepSeek V4.1（2026-09）
  的发布月份，补上 Grok 4.7 官方公布的知识截止（2026-05）。
- **`--api gemini`**：直连 Google 原生 `generateContent` 接口（`x-goog-api-key`，从 `usageMetadata` 读思考 token，
  `modelVersion` 作为返回的模型名）。Gemini 的 OpenAI 兼容地址 `…/v1beta/openai` 现在也能正确拼出请求路径。
- **MiniMax**：MiniMax 官方接口本来就返回 32 位十六进制的响应 id 和 `reasoning_content`，不再被当成中转改写来提示
  （MiniMax 模型却返回 `msg_…`、`chatcmpl-…` 这类 id 时照样提示）；`base_resp` 里的错误会如实报告，不再当成空回答计分。
- **`ccfp iq --reasoning-effort` 三种协议通用**：Anthropic 协议发 `output_config.effort` 并开启自适应思考（Claude 4.7
  起不接受固定的 `--thinking-budget`，ccfp 会在发请求之前就说明），Gemini 发 `thinkingLevel`。Gemini 3 / 4 算作推理模型；
  Claude 只带签名、不带文本的思考块也算看到了推理。
- **修复**：`ccfp iq` 把所有 Gemini 和 MiniMax 模型都当成了轻量模型（"gemini"、"minimax" 里都含 "mini"），
  所以从来没有按前沿模型的标准要求它们。
- **官方路由不算替换**：厂商官方把请求的模型 ID 路由到新模型时（数据集里的 `routes_to`，如 Gemini 3.7 → 3.8），
  返回的 `model` 字段只作提示。
- **`ccfp models [id]`**：查看模型身份表，或某个模型 ID 被识别成什么。
- 数据集 2.7.0，新增 4 道知识题（2026 年 9–11 月）。用旧数据集记录的基准和历史不能直接对比，请重新录一份。

</details>

<details>
<summary><b>v2.6：<code>ccfp iq</code> 专门检测降智</b></summary>

- **`ccfp iq`：专门检测降智**。`probe` 回答的是“是不是这个模型”，`iq` 回答的是“它现在有没有被降智”：GPT 等模型被换成小模型、推理强度被调低或关掉、长上下文被截断、输出被限长、请求被分流到注入隐藏提示词的渠道，都能测出来。详见下方 [降智检测](#-降智检测ccfp-iq)。
- **网页版也能测**：`ccfp iq --sheet` 生成一份题单，粘贴给 ChatGPT 网页版等没有 API 的应用，再用 `--grade` 给回复打分。
- `ccfp run` / `ccfp watch` 的配置里加 `"iq": true`，定时监控每个端点有没有降智，结果单独记在 `iq-history.jsonl`，与上次相比变差时报警。
- 修复 [#2](https://github.com/HoneyMeta/ccfingerprint/issues/2)（v2.5.1）：`ccfp init --ai codex` 生成的 `agents/openai.yaml` 会让 Codex 看不到 skill。

</details>

<details>
<summary><b>v2.5：一次检测多个端点、长期监控、HTML 报告</b></summary>

- **一次检测多个端点：`ccfp run --config ccfp.config.json`**。把要测的中转（以及官方 API）写进一个 JSON 文件，ccfp 逐个探测，用同一次运行里测出的官方端点作基准逐个比较，每个端点一份报告，外加一张并排汇总表。key 仍然只放在环境变量里：配置文件里出现 key 会直接拒绝运行。
- **长期监控、发现悄悄换模型：`ccfp watch --every 6h`、`--history`、`ccfp history`**。每次检测给每个端点往历史文件追加一行。端点和上一次相比出现变化（canary 输入 token 数变了、出现新的 `model` 字段、自称身份变了、出现轮换路由、结论变差、能力通过率掉 25 个百分点以上、知识截止往前退 6 个月以上）时，ccfp 会列出变了什么；加 `--fail-on-drift` 时退出码为 2，方便 cron / CI 报警。
- **可分享的 HTML 报告**：`verify`、`probe`、`compare`、`history` 加 `--html report.html`（`run` 默认生成）会写出一个独立的网页：结论徽章、表格、浅色/深色模式，不依赖任何外部文件。可以直接发给中转卖家或丢进群里。
- **Claude 5 系列有测试兜底**：`claude-opus-5-5`、`claude-sonnet-5-5`、`claude-haiku-5-5`、`claude-fable-5-2` 在各家常见写法下（带日期后缀、`anthropic/…`、Bedrock 的 `us.anthropic.…-v1:0`、`[1m]`）都能正确识别。

</details>

<details>
<summary><b>v2.4：<code>ccfp probe</code> 直接检测 API 中转站</b></summary>

- **`ccfp probe`：直接检测 API 中转站**。不用装进助手，直接对 OpenAI 兼容接口（`/v1/chat/completions`）或 Anthropic 接口（`/v1/messages`）发探针：每题一个独立请求、不带工具，然后本地评分。除了答题内容，还检查接口本身的信号：返回的 `model` 字段、输入 token 数、`<think>` 标签、响应 id 格式。
- **发现混合 / 轮换路由**：同一个请求发几次，单一后端返回的输入 token 数必然一样；不一样就说明背后不止一个模型或分词器。`--runs N` 把整套题重复 N 轮，按最差一轮判定，并比较各轮的自称身份和能力通过率。
- **与官方基准对比**：先用官方 API 跑一次存成基准，再用 `--baseline` 比较中转。相同请求的 token 数一致 = 同一分词器；固定多出 N 个 = 中转注入了隐藏系统提示词；差值不固定 = 换了模型。
- **多端点对比**：`ccfp compare a.json b.json …` 把多个中转并排列成一张表。
- **适合 CI**：`--json` 输出机器可读结论，`--fail-under 75` 低于分数时退出码为 2。
- **快速模式**：`--quick`（`probe` 和 `init` 都支持）只用约一半的题（17 个请求，完整版 31 个），省钱省时间，三个难度等级都保留。
- **身份表更新到 2026 年 11 月**：Claude Fable 5.2（2026-11 发布，官方知识截止 2026-06）、Mythos 5.x、Gemini 3.7/3.8、Grok 4.7、DeepSeek V4.1、Qwen 3.8、Kimi K3.1、GLM-5.2/5.3、MiniMax M3/M3.1。v2.3 里 `claude-fable-5-2` 匹配不到任何身份。

</details>

<details>
<summary><b>v2.3：14 款助手都装成 <code>/fingerprint</code> 命令</b></summary>

- **14 款助手都装成真正的 `/fingerprint` 命令**：各家助手已普遍改用 Agent Skills / 命令文件，所以每个目标都改为生成独立的、按需调用的命令。旧版写入的 `AGENTS.md`、`.windsurfrules`、`.clinerules`、`copilot-instructions.md` 都是"常驻规则"，会把整套探针注入**每一次**对话，还会覆盖这些文件原有内容；`init` 现在发现这类残留会提示你清理。
- **绝不覆盖你的文件**：目标文件已存在且不是 ccfingerprint 生成的，除非加 `--force`，否则跳过。
- **知识锚点更新到 2026 年 10 月**（Claude 5 / 5.5、GPT-6、Qwen3.8-Max、2026 年诺贝尔奖等）。
- **修正身份核验逻辑**：模型都是先训练、后发布，问模型"你自己是什么时候发布的"本来就答不出来，旧版因此会把真旗舰误判为冒牌。v2.3 改为检查：自称 X 的模型，必须知道 X 官方知识截止日期之前足够早的事件。
- **日期判分更稳**：`2025-08-07`、`Aug 2025`、`7 August 2025`、`2025年8月` 都能识别（±1 个月），"年份对、月份错"算"大致知道"而不算编造。
- **更难的能力探针**：2026 年的小模型也能轻松做对"球拍和球""数字母"，题库新增代码追踪、日历推算、骑士与无赖、容斥计数、中国剩余定理；提示词明确禁止用代码或工具解题。

</details>

完整记录见 [CHANGELOG.md](CHANGELOG.md)。

## 🛠️ 更新知识题库

全部数据都在 `src/dataset.json`：

- `knowledge`：带日期的知识探针（`date` + `check`）；"X 是什么时候发布的"这类题用 `{"month": "YYYY-MM"}`。
- `identities`：模型 ID 匹配规则，含发布月份，以及（若官方公布）知识截止月份。官方没公布截止日期的就不写 `cutoff`，按发布月份往前推算。`routes_to` 写厂商官方把这个 ID 路由到的模型。按顺序取第一条匹配的规则，所以具体型号要写在同系列的通用规则前面；用 `ccfp models <ID>` 检查匹配结果。
- 探针上的 `"quick": true` 表示它属于快速探针集。
- `src/vendor-changes.json`：官方版本变更记录。只收厂商在自己的更新日志里写明的变更，每条写日期、厂商、受影响的模型 ID（`models`）、原版本、新版本、说明和来源链接；`records_up_to` 写核对到哪一天。只用于提示，不参与评分。

随着模型知识截止前移，增补锚点与身份条目即可，无需改动代码。答案键只被 `ccfp verify` 使用，永远不会出现在模型看到的提示词中。

## ⭐ Star History

<a href="https://star-history.com/#HoneyMeta/ccfingerprint&Date">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://api.star-history.com/svg?repos=HoneyMeta/ccfingerprint&type=Date&theme=dark" />
    <img alt="Star History Chart" src="https://api.star-history.com/svg?repos=HoneyMeta/ccfingerprint&type=Date" width="600" />
  </picture>
</a>

## 📄 许可证

MIT
