# AGY Relay

[English](README.md) · [在线交互演示](https://quasarforge-boy.github.io/agy-relay/) · [![Mentioned in Awesome Antigravity Plugins](https://img.shields.io/badge/Awesome-Antigravity%20Plugins-6366f1?style=flat-square&logo=google&logoColor=white)](https://github.com/biTQ-m/awesome-antigravity-plugins) · [![M8ven Score](https://m8ven.ai/badge/mcp/quasarforge-boy-agy-relay-x77vj2?v=2c1f81da9cdf51355d4ebaa226fd386d)](https://m8ven.ai/mcp/quasarforge-boy-agy-relay-x77vj2?s=readme) · [![CI](https://github.com/QuasarForge-boy/agy-relay/actions/workflows/ci.yml/badge.svg)](https://github.com/QuasarForge-boy/agy-relay/actions/workflows/ci.yml) · [![Release](https://img.shields.io/github/v/release/QuasarForge-boy/agy-relay?style=flat-square)](https://github.com/QuasarForge-boy/agy-relay/releases) · ![Node.js >=20](https://img.shields.io/badge/Node.js-%E2%89%A520-339933?style=flat-square) · [![MIT License](https://img.shields.io/badge/license-MIT-blue?style=flat-square)](LICENSE)

**🟢 标准沙箱（Standard Sandboxed）** · 0 `.asar` 补丁 · 0 CDP · 0 由修改客户端或使用调试端口引入的 ToS 风险 · 0 规则开销 · 0 运行时依赖

找出 Antigravity 会话变慢的原因、按任务场景一键切换插件预设，再将工作无损接续到新会话。客户端补丁依赖容易变动的内部实现，大量规则会在你输入之前就占用上下文。AGY Relay 通过标准 MCP App 接口与官方 `agy plugin` 命令按需工作。

<p align="center">
  <img src="assets/screenshots/home-zh.webp" alt="AGY Relay — 极简工作台总览：极光统一搜索、快捷场景预设、最近项目与最近访问文件" width="100%" />
</p>

<table>
  <tr>
    <td width="50%" valign="top">
      <strong>会话透视 &amp; KV-Cache 破冰诊断</strong><br />
      <img src="assets/screenshots/xray-zh.webp" alt="AGY Relay — KV-Cache 命中率、上下文趋势曲线与 5 类破冰归因" />
    </td>
    <td width="50%" valign="top">
      <strong>插件场景预设 &amp; 透明 Skills 技能清单</strong><br />
      <img src="assets/screenshots/presets-zh.webp" alt="AGY Relay — 插件按领域分组、工作区场景推荐、透明 Skills 技能清单与一键热开关" />
    </td>
  </tr>
</table>

## 在 Antigravity 中安装

使用 Node.js 20 或更新版本，运行以下命令。

```sh
agy plugin install https://github.com/QuasarForge-boy/agy-relay
```

在侧边窗格或全局面板打开 **AGY Relay**，也可以让 Antigravity 为当前会话打开它。宿主授予消息权限时，可在侧边窗格中**启动新会话**。在全局面板和演示中，可使用**复制 Markdown** 接续工作。

| 视图 | 可以查看的内容 |
| --- | --- |
| **工作台** | 顶部极光大搜索框（直搜文件/项目/技能/插件/预设）、4 行清爽功能入口、快捷场景预设卡片、2 列**最近项目**工作区与**最近访问文件**（一键复制脱敏路径） |
| **插件与技能** | 按领域自动分类的紧凑插件开关、工作区场景推荐、社区模板库、JSON 导入导出、透明 **Skills 技能清单**（按来源/活跃/散装/重复筛选与 Token 估算）与 20K 预算体检 |
| **会话透视** | 上下文大小、加权 KV 缓存命中率、200K / 260K / 400K 警戒线、实时增量尾读与临压缩预警，以及 5 类缓存中断归因 |
| **耗时** | 模型等待与生成、工具执行、后台等待、最慢工具，以及上下文增长前调用的工具 |
| **交接** | 可编辑的 Markdown，包含目标、约束、文件、命令、近期总结和可选的 Git 快照。生成时消耗 0 个 LLM Token。 |
| **周报** | 近 7 天 / 30 天跨会话缓存趋势、破冰原因占比、高上下文会话排行、Markdown 周报与 1200×630 脱敏战报 PNG 导出 |

### v1.7.0 新功能

- **暗夜纯黑 × 冰雪纯白极简单色美学**：全面定调深邃暗夜纯黑基底（`#09090b` / `#121216`）× 冰雪纯白主色调（`#ffffff` / `#f5f5f7`），搭配柔和纯白霜雪流光边与全站统一纤细单色线性 SVG 图标（彻底清除彩色系统 Emoji 与花哨杂色，仅在真正缓存破冰与删除告警处保留一滴克制红 `#e5484d`）。
- **最近项目置顶 & 本地私密备注**：支持在「最近项目」方卡一键置顶常用工作区并添加一句本地备注（≤120 字，自动脱敏且绝不随导出预设 JSON 外泄）；终端同样支持 `agy-relay project pin|unpin|note <key>`。
- **Skills 点击展开 `SKILL.md` 摘要与重复来源对比**：在「Skills 技能清单」点击任意技能行原地展开脱敏后的 `SKILL.md` 简介摘要，若是同名重复项可直接并排对比各副本来源与「完全一致 / 内容有差异」状态，0 泄露本机目录路径。

### v1.6.0 核心能力

- **极简工作台总览 & 单行清爽顶栏**：收束多层厚重外壳为 1 行轻量标签栏，回归纯中性深石墨哑光质感；新增 **AGY Relay 工作台总览**，集成极光流光统一搜索框、4 行清晰入口、快捷场景预设、**最近项目** 2 列大卡（带推荐场景一键切换）与 **最近访问文件**（自动脱敏相对路径、已修改/新建/已读取徽标、触达次数与一键复制路径）。
- **透明 Skills 技能清单**：在「插件与技能」页新增完整 Skills 浏览器，支持搜索与「全部 / 活跃 / 散装 / 重复」筛选，清晰展示来源与 Token 占用，绝不暴露本机用户名绝对路径。
- **CLI `recent` 命令**：支持 `agy-relay recent [--json]` 在终端速查近期项目与最近访问文件（完整尊重暂停对话统计与单会话排除）。

### v1.5.0 核心能力

- **零冲突高可用 & 第三方插件全兼容**：启动审计同步兼容 `.mcp.json` 与 `mcp_config.json`（按插件自动去重）、`.agent-plugin/plugin.json` / `.claude-plugin/plugin.json` 清单及 `hooks/hooks.json`；插件开关与预设切换内置进程内 FIFO 串行锁，快速连点绝不触发 `agy plugin` 并发抢写冲突；新增 **📌 固定当前已启用** 一键保护与预设悬停变更预览，彻底打消误关常用插件的顾虑。
- **会话统计按需可控（纯插件管理模式 + 单会话排除）**：顶栏随时点击 **统计** 开关即可暂停所有对话扫描，进入极简纯插件管理模式（**0 读取聊天日志、0 打开 SQLite**，随时一键恢复）；也可对任意单条临时或私密对话点 **不计入统计**，周报即时排除且随时可恢复。
- **单主色闪亮极光工作台 & 100% 零缝隙分屏**：彻底消除四周留白与多余花哨杂色，采用哑光碳黑 + 高级银灰排版，由闪亮琥珀流金主色调统一领衔，搭配命令栏柔和极光微光边、按键斜向微扫光动效与底部状态栏一键 **✨ 流光动效 / 静谧模式** 切换。

### v1.4.0 核心能力

- **VS Code / DeskMind 精密工业工作台 UI 重构**：彻底告别圆角网页卡片感，全新采用阳极氧化铸铁冷炭灰 IDE 骨架（`36px` 命令顶栏 + `46px` 带微角标的左侧活动栏 + `34px` Editor Tab 栏 + `26px` 会话指标面包屑 + `24px` 底部状态栏 + `2px` 锐角高密度插件单元格），放进 Antigravity 侧边栏浑然一体；同时支持深色铸铁与浅色 IDE 双主题。
- **同款精密仪表盘战报卡**：1200×630 离线 PNG 分享卡同步升级为铸铁工业遥测风格。

### v1.3.0 核心能力

- **官方与社区精选预设模板库（`presets/catalog.json`）**：在「启动与预设」中点击 **✨ 模板库**，开箱即选 6 套双语常用场景（极速纯码 / 前端视觉设计台 / 办公文档套件 / 视频与三维创作 / 移动与鸿蒙开发 / 浏览器调试排障）。模板自动适配你本机已装插件（未装自动安全跳过或按领域兜底），并直接署名展示贡献者 `@github-id`。
- **「切场并交接」黄金闭环工作流**：点击任意场景卡片上的 **🔁 切场并交接** 图标，一键完成「应用该场景插件 → 跳转交接页生成最新 0-LLM 脱敏交接包 → 提醒点击启动新会话」，彻底避免旧会话中途切插件导致 KV-Cache 前缀打穿。
- **零门槛社区共创**：欢迎把你的高效工作流分享给更多 Antigravity 开发者！只需向 [`presets/catalog.json`](presets/catalog.json) 追加 10 行 JSON 提 PR（CI 自动完成格式与安全校验），或直接填写[场景预设投稿表单](.github/ISSUE_TEMPLATE/preset-submission.yml)，详见 [CONTRIBUTING.md](CONTRIBUTING.md)。

### v1.2.0 核心能力

- **插件智能分类与紧凑折叠卡片**：按领域自动分组（核心代理 / 开发平台 / 办公协作 / 创意设计 / 浏览调试 / 其他），支持状态/领域胶囊筛选、关键词搜索与分组/平铺切换；插件简介默认收起保持卡片齐整，点击标题或 `ⓘ` 按需展开详情与目录名。
- **工作区智能场景推荐 + 预设 JSON 导入/导出**：支持为预设配置可选匹配特征（如 `oh-package.json5`、`remotion.config.*`、`tailwind.config.*`），仅非递归探测工作区一级目录文件，命中后在顶部轻提示一键切换（绝不静默自动开关插件）；支持导出脱敏预设 JSON（不含本机路径与撤销快照）与安全合并导入。
- **`O(1)` 实时增量尾读与临压缩预警**：顶栏新增 **实时** 开关，页面可见时每 5 秒按字节偏移轻量检查新增步骤；越过 260K / 360K+ 或出现大幅缓存中断时立即弹出预警条，一键直达 **0-LLM 交接**。
- **跨会话周报与 1200×630 战报卡导出**：汇总近 7/30 天缓存命中率曲线与破冰归因，严格在 `img-src data:` CSP 下离线导出暖曜黑/暖纸白高清 PNG 分享卡（0 本机路径、0 私密会话标题）。

一键开关全程调用官方 `agy plugin enable/disable`，绝不手改 Antigravity 的 `config.json`，全部管理 RPC 锁定在 `visibility: ["app"]`。

[打开中英文交互演示](https://quasarforge-boy.github.io/agy-relay/)，免安装体验 VS Code 工业工作台界面、精选模板库、工作区推荐、实时预警与 7/30 天周报战报卡导出，可一键切换 **深色铸铁工作台** 与 **浅色 IDE** 主题。

## CLI

在仓库检出目录运行以下命令。若 `agy-relay` 已在 `PATH` 中，可以用它替换 `node ./bin/agy-relay.mjs`。省略会话 ID 时，会话相关命令默认使用最近修改的会话记录。

```sh
node ./bin/agy-relay.mjs sessions --limit 10
node ./bin/agy-relay.mjs inspect
node ./bin/agy-relay.mjs cache --json
node ./bin/agy-relay.mjs latency
node ./bin/agy-relay.mjs handoff --max-chars 14000 --lang zh --no-git --out handoff.md
node ./bin/agy-relay.mjs diet --json
node ./bin/agy-relay.mjs plugin enable remotion-pack
node ./bin/agy-relay.mjs plugin disable remotion-pack
node ./bin/agy-relay.mjs preset save "剪视频工作台" --id video-studio --plugins remotion-pack,creative-pack --icon 🎬 --matchers remotion.config.*
node ./bin/agy-relay.mjs preset list --json
node ./bin/agy-relay.mjs preset recommend --workspace .
node ./bin/agy-relay.mjs preset export --out presets.json
node ./bin/agy-relay.mjs preset import presets.json
node ./bin/agy-relay.mjs preset apply video-studio
node ./bin/agy-relay.mjs preset pin-enabled
node ./bin/agy-relay.mjs preset undo
node ./bin/agy-relay.mjs preset delete video-studio
node ./bin/agy-relay.mjs tracking off
node ./bin/agy-relay.mjs tracking on
node ./bin/agy-relay.mjs catalog list
node ./bin/agy-relay.mjs catalog add frontend-studio --lang zh --apply
node ./bin/agy-relay.mjs recent
node ./bin/agy-relay.mjs project pin agy-relay
node ./bin/agy-relay.mjs project note agy-relay "v1.7 极简工作台"
node ./bin/agy-relay.mjs digest --days 7 --md --lang zh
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

服务端和 CLI 在本地读取会话记录及配置。AGY Relay 不发起网络请求，不收集遥测。插件管理仅通过 CLI 和应用专用 RPC 提供。可选的 Git 快照使用只读命令。演示仅使用内置数据，无法读取你的 Antigravity 会话记录。

交接默认对可识别的凭据格式进行脱敏。使用**启动新会话**前，可检查或编辑 Markdown。该操作会将预览作为新用户消息交给 Antigravity，由宿主按常规流程处理。**复制 Markdown** 会将同一份预览写入剪贴板。

## 开发与验证

运行 `npm ci` 和 `npm run verify` 重新构建页面并执行测试。GitHub Actions 在 Linux、Windows 和 macOS 上使用 Node 20 和 22 直接测试仓库内的运行时代码和构建产物，无需安装依赖。独立任务会重新构建界面并执行冒烟测试。GitHub Pages 的发布来源为 `main` 分支的 `/docs` 目录。[GitHub Pages 发布设置](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

[MIT 许可证](LICENSE)
