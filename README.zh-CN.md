# AGY Relay

[English](README.md) · [在线交互演示](https://quasarforge-boy.github.io/agy-relay/) · [![CI](https://github.com/QuasarForge-boy/agy-relay/actions/workflows/ci.yml/badge.svg)](https://github.com/QuasarForge-boy/agy-relay/actions/workflows/ci.yml) · [![Release](https://img.shields.io/github/v/release/QuasarForge-boy/agy-relay?style=flat-square)](https://github.com/QuasarForge-boy/agy-relay/releases) · ![Node.js >=20](https://img.shields.io/badge/Node.js-%E2%89%A520-339933?style=flat-square) · [![MIT License](https://img.shields.io/badge/license-MIT-blue?style=flat-square)](LICENSE)

**🟢 标准沙箱（Standard Sandboxed）** · 0 `.asar` 补丁 · 0 CDP · 0 由修改客户端或使用调试端口引入的 ToS 风险 · 0 规则开销 · 0 运行时依赖

找出 Antigravity 会话变慢的原因，再将工作接续到新会话。客户端补丁依赖容易变动的内部实现，大量规则会在你输入之前就占用上下文。AGY Relay 通过标准 MCP App 接口按需读取本地会话记录。

## 在 Antigravity 中安装

使用 Node.js 20 或更新版本，运行以下命令。

```sh
agy plugin install https://github.com/QuasarForge-boy/agy-relay
```

在侧边窗格或全局面板打开 **AGY Relay**，也可以让 Antigravity 为当前会话打开它。宿主授予消息权限时，可在侧边窗格中**启动新会话**。在全局面板和演示中，可使用**复制 Markdown** 接续工作。

| 视图 | 可以查看的内容 |
| --- | --- |
| **会话透视** | 上下文大小、按会话 Token 数加权的 KV 缓存命中率、200K / 260K / 400K 参考线，以及缓存中断原因和预计浪费量 |
| **耗时** | 模型等待与生成、工具执行、后台等待、最慢工具，以及上下文增长前调用的工具 |
| **交接** | 可编辑的 Markdown，包含目标、约束、文件、命令、近期总结和可选的 Git 快照。生成时消耗 0 个 LLM Token。 |
| **启动审计** | 预计占用的 20,000 Token 自定义预算、MCP 定义大小和 64 字符命名告警、重复技能及适合打包的散装技能 |

演示内置两个示例会话，支持中英文切换和明暗主题。保存 HTML 文件后可直接离线打开。[打开在线演示](https://quasarforge-boy.github.io/agy-relay/)

## CLI

在仓库检出目录运行以下命令。若 `agy-relay` 已在 `PATH` 中，可以用它替换 `node ./bin/agy-relay.mjs`。省略会话 ID 时，会话相关命令默认使用最近修改的会话记录。

```sh
node ./bin/agy-relay.mjs sessions --limit 10
node ./bin/agy-relay.mjs inspect
node ./bin/agy-relay.mjs cache --json
node ./bin/agy-relay.mjs latency
node ./bin/agy-relay.mjs handoff --max-chars 14000 --lang zh --no-git --out handoff.md
node ./bin/agy-relay.mjs diet --json
```

## 架构与计算口径

CLI 与通过 stdio 通信的 MCP 服务端共用同一套 Node.js 模块。它们解析本地 JSONL 会话记录，并在 Node 支持 SQLite 时按需以只读模式补充会话元数据。`open_relay` 提供初始快照，沙箱内界面通过 `relay_rpc` 刷新数据或生成交接。构建会将交互界面、MCP App SDK 和示例数据分别内联至插件的 `dist/app.html` 和 GitHub Pages 的 `docs/index.html`。

对于上下文大于零的 `PLANNER_RESPONSE`，Antigravity 的 `input_tokens` 表示**未缓存输入**，`cache_read_tokens` 表示缓存读取量，`output_tokens` 单独记录。

```text
单步上下文 = input_tokens + cache_read_tokens
单步命中率 = 100 × cache_read_tokens / 单步上下文
会话命中率 = 100 × sum(cache_read_tokens) / sum(单步上下文)
```

会话命中率按每步上下文大小加权。分母为零时，命中率记为零。前一步上下文至少为 4,000 Token、当前缓存读取量低于前一步上下文的 82%，且差值至少为 3,000 Token 时，记为一次缓存中断。预计浪费量是 `max(0, min(当前 input_tokens, 前一步上下文 − 当前 cache_read_tokens))`。原因依次按上下文压缩、模型切换、至少 300 秒的空闲间隔和步骤间系统消息判断，其余归为前缀漂移。

逐轮耗时统计会合并重叠的工具执行区间，单独显示后台等待，并将用户空闲时间排除在活跃耗时之外。交接文档按每 3.5 个字符估算一个 Token。自定义预算对活跃技能描述按每 4 个字符估算一个 Token，并单独报告 MCP 定义的字节数。

## 隐私与安全

服务端和 CLI 在本地读取会话记录及配置。AGY Relay 不发起网络请求，不收集遥测，界面状态仅保存在内存中。可选的 Git 快照使用只读命令。演示仅使用内置数据，无法读取你的 Antigravity 会话记录。

交接默认对可识别的凭据格式进行脱敏。使用**启动新会话**前，可检查或编辑 Markdown。该操作会将预览作为新用户消息交给 Antigravity，由宿主按常规流程处理。**复制 Markdown** 会将同一份预览写入剪贴板。

## 开发与验证

运行 `npm ci` 和 `npm run verify` 重新构建页面并执行测试。GitHub Actions 在 Linux、Windows 和 macOS 上使用 Node 20 和 22 直接测试仓库内的运行时代码和构建产物，无需安装依赖。独立任务会重新构建界面并执行冒烟测试。GitHub Pages 的发布来源为 `main` 分支的 `/docs` 目录。[GitHub Pages 发布设置](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

[MIT 许可证](LICENSE)
