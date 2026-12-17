# dsh-aecpt — AeCpt 学生科研工作台（DSH 插件）

> Student research workbench plugin for [DeepSeek Harness (DSH)](https://github.com/deepseek-ai/deepseek-harness), connecting students to a self-hosted **AeCpt** (Aesthetic Computing) research group server. Licensed under **MIT**.

`dsh-aecpt` 为课题组学生提供运行在 DSH 桌面端内的完整科研协作工作台，同时将所有学生可用能力暴露为本地代理与 Agent 工具，欢迎学生在本仓库基础上按个人研究习惯进行界面美化、提示词定制与工作流扩展。

---

## 公用论文库联动

本版工作台在加载和升级后通过 DSH 插件管理器检查 `dsh-aecpt-library`。缺失时自动安装 `0.1.0`，后续仅自动更新到兼容且未弃用的 `0.1.x` 正式版 `latest`。同一 DSH 配置内的师生工作台共用一份安装。已禁用或本地链接的插件保持原样。离线时仍可使用工作台，恢复联网后点「重新检查论文库」。

周报中用「复制引用块」。新版可点开论文，旧版 Markdown 预览显示文献编号和题名。发到纯文字聊天或邮件时可选「复制纯文本」，该选项不携带版本信息，也不用于荐读跟进。

## 核心功能

- **概览（Overview）**：一屏掌握当前教学周的日期进展、最近导师反馈、本周 7 天计划日历条与未读文献订阅。
- **按日期的科研进展（按教学周分组 + 本机草稿）**：
  - **同周多份记录**：新建时选择具体日期（默认本机今天），教学周由日期自动归属；同一教学周可以建立多份记录，甚至同一天也可以有多份独立草稿。列表按教学周折叠，组内按日期与时间显示每条记录，可分别选择、编辑、提炼和提交。
  - **碎片收集**：在任意 DSH 对话右上角点击「**进展总结**」，可勾选当前会话前序或工作区过往片段作为承接脉络，一键提取进展片段记入当前明确选中的草稿；未选择时只归入当天在对应教学周内的最新草稿，不会串到同周其他日期的记录。支持手动补记与删除回滚。
  - **一键提炼进展正文**：在工作台「科研进展」中一键将当前记录的过程片段提炼为结构化进展正文（已有正文时自动进入**增量融合**模式，尊重你手工修改与删减，不复原旧试错），支持一键撤销、Markdown + KaTeX 公式编辑与导出。新建、编辑、补记、提炼/撤销**全部只写本机** `~/.aecpt/dsh/`，断网可继续工作；服务器只接收正式提交。
  - **提交与反馈**：「提交进展」把当前日期记录的正文与全部过程片段一次性原子提交（`POST /api/v1/reports/submit/`，携带 `entry_date` 与稳定的 `client_id`），服务器确认完整详情后才替换本机草稿；未收到确认（断网/响应丢失）草稿原样保留可重试。同一 `client_id` 的完全相同重试幂等返回 `200`；若该进展记录已有不同提交（`409 report_submission_conflict`），列表会自动刷新显示服务器已提交版本，**本机草稿仍保留**，提示你核对后决定保留草稿或以已提交版本为准。提交后锁定该记录并查看导师反馈。
- **插件新版本提醒**：工作台头部在 DSH 插件管理提供更新的稳定版本时显示「**新版本 ↑ vX**」按钮；点击后展示当前/新版本与更新说明，**只有明确点「立即更新」才执行安装**。更新中可「**后台继续并关闭**」（安装不中止，头部保留状态）；完成后提示是否需要重启 DSH（需重启时显示「vX 待重启」，不再重复提供更新）；失败时保留可读错误，重试自动采用重新检查后的新版本。版本检查在打开面板、每小时及每次弹窗关闭/更新后自动重查，按钮不会陈旧。本地链接（path/linked）安装、注册表不可达或旧版 DSH 时安静不显示，不阻塞任何工作。
- **版本状态上报**：所有携带学生令牌的请求会附带本插件版本与当前 DSH 运行版本，导师可在「学生状态」查看两者及各自上报时间；无法可靠取得 DSH 版本时不发送该项，不影响正常使用。
- **个人计划与选择性共享**：支持「清单」与「月历」双视图，可关联科研/毕设项目；默认完全私密，仅在你预览确认后向指定导师分享当前快照，后续编辑仍保持私密，可随时撤回共享。
- **本机文献订阅**：支持期刊 RSS/Atom、arXiv 分类预设/自定义检索与研究博客；数据保存在本机 `~/.aecpt/dsh/`，不上传服务器。
- **课题组公用论文库**：支持 DOI / arXiv 自动解析元数据、arXiv 自动下载或本地上传 PDF（≤50 MB）、投稿经导师审核后全组共享、全文关键词/标签检索、PDF 下载与多选导出 BibTeX。每篇论文与多选结果可「**引用到对话**」（含作者/年份/标题/出处与 DOI/arXiv/链接，仅在明确点击时发进当前会话；无会话时回退「复制引用」，发送失败如实提示并改为复制），BibTeX 复制/导出保持独立。右侧边栏另有独立的 **AeCpt 文献库** 标签页，复用同一面板与连接状态，可独立打开并随会话保持挂载。
- **内置 Agent 工具（渐进式）**：对话中只注册一个 `aecpt` 工具，`action: "find"` 列出操作、`action: "call"` 执行；完整参数与流程由按需加载的 `aecpt` Skill 提供，不再一次性暴露八个工具。

---

## 快速安装与使用

### 环境要求

- DeepSeek Harness（DSH）`>=0.2.2-rc.5`。已在 `0.2.2-rc.5`、`0.2.3-alpha.2`、`0.3.0-rc.1`、`0.3.0-rc.2` 和 `0.3.0-rc.3` 做隔离测试。未设置版本上限。升级到其他版本时请核对连接、工作台和会话功能。公用论文库另需 DSH `>=0.2.3-alpha.2`。
- Node.js `>= 20`（用于构建客户端与运行本地测试）

### 1. 安装插件

**方式 A（从 npm 安装，推荐普通学生）**：
在 DSH「**插件** → **添加插件**」中直接输入包名 **`dsh-aecpt`** 安装即可（无需克隆代码或安装 Node.js）。

**方式 B（从源码构建，适合二开与客制化）**：

```bash
git clone https://github.com/yhong91/dsh-aecpt.git
cd dsh-aecpt
npm ci
npm run build
```

然后在 DSH「**插件** → **添加插件**」中选择本仓库的绝对路径（例如 `/path/to/dsh-aecpt`）。

### 2. 通过导师邀请链接自动连接并授权

本插件**不硬编码任何服务器地址**，直接通过导师发来的邀请链接一跳串联注册、入组与免复制自动授权：

1. 打开 DSH 左侧栏「**AeCpt 科研工作台**」，点击「**连接工作台**」；
2. 粘贴导师发给你的**邀请链接**（如 `https://your-server/invitations/...`），插件会自动提取服务器地址；
3. 点击「**前往浏览器注册 / 授权**」：
   - 首次使用的同学在浏览器用学号注册并点「确认接受邀请并继续授权」后会自动进入授权页；
   - 点击「允许授权」后，DSH 会**自动完成连接**（无需手动复制粘贴代码；密码不经过 DSH 或大模型，长期令牌与服务器地址保存在 DSH 凭据库中，下次重连无需再贴地址）。

> 亦保留折叠式「手动粘贴一次性代码」兜底；也支持在 DSH 对话中将邀请链接交给 `aecpt` 工具（`call` → `aecpt_authorize`）或在插件配置中预设 `serverUrl`。

---

## 免改源码自定义 AI 提示词

如果想调整「对话进展提取」或「单条进展正文提炼」的写作风格（例如适配不同学科、增加实验指标模板或改用英文输出），无需修改插件源码，只需在本机创建文件 `~/.aecpt/dsh/prompts.json`：

```json
{
  "fragment_system": "你是科研过程记录助手……（留空或省略该字段则沿用内置提示词）",
  "compile_system": "你是高校科研周报撰写助手……（留空或省略该字段则沿用内置提示词）"
}
```

保存后**立即生效**（每次总结/提炼时动态读取，单条上限 16,000 字；若文件不存在或 JSON 格式有误会自动安全回退到内置提示词）。内置完整提示词见 [prompts.js](./src/host/prompts.js)。

---

## 内置 Agent 工具一览

学生只需调用一个 `aecpt` 工具：先用 `action: "find"` 列出操作，再用 `action: "call"` 传 `name` 与 `arguments` 执行。完整参数、调用顺序与约束内置于按需加载的 `aecpt` Skill——技能目录只显示一行摘要，不会把八个工具的 schema 一次性塞进上下文。

| 操作名（`call` 的 `name`） | 作用 | 主要 actions / 说明 |
| --- | --- | --- |
| `aecpt_me` | 查询当前身份与上下文 | 返回 `id`、`username`、`full_name`、`student_number`、`is_student`、`current_period`（当前教学周）与可见 `projects` 列表 |
| `aecpt_authorize` / `aecpt_authorize_complete` | 发起/完成 OAuth PKCE 浏览器授权 | 仅走浏览器授权码，不接触密码 |
| `aecpt_logout` | 断开当前绑定 | 先尽力吊销服务端令牌，再清除本机凭据 |
| `aecpt_report` | 带日期的科研进展与过程碎片 | `list` / `detail` / `create`（`entry_date` 默认今天，`client_id` 可选，`period` 可按日期归属） / `edit`（本机草稿，可选 `revision` 并发检查） / `submit`（原子提交，稳定幂等） / `summaries`（查看指定记录碎片） / `add_summary`（优先 `report_id`，否则写入当天最新草稿） / `periods`（查询教学周）；`id` 为字符串：本地草稿 `local-…` 或服务器数字 id |
| `aecpt_plan` | 个人计划与项目列表 | `list`（支持 `open`/`done`/`all`） / `create` / `update` / `projects`（可见项目）；分享给导师保留在 UI 人工确认 |
| `aecpt_library` | 课题组公用论文库 | `search` / `get` / `mine` / `resolve`（DOI/arXiv 解析） / `submit` / `download`（PDF 落盘 `~/.aecpt/library/` 供 Agent 阅读） / `export`（BibTeX） / `cite`（ids 或 q/tag，返回引用文本 + BibTeX，可选 `style` plain/markdown，不写文件） |
| `aecpt_feeds` | 本机文献订阅 | `list` / `sources` / `add` / `remove` / `refresh` / `read` |

---

## 二次开发与客制化指南

服务端将客户端视为**非受信任开源客户端**——所有权限边界、字段上限、乐观锁（`revision`）、配额与限流均在服务端强制执行，因此你可以放心地自由改造 UI、提示词、本地工具与交互流程。完整服务端接口契约见 [docs/SERVER_API.md](./docs/SERVER_API.md)。

### 目录结构地图

```text
dsh-aecpt/
├── src/
│   ├── host/                  # DSH Host 侧（Node 运行时）
│   │   ├── index.js           # Host 入口：/aecpt-api 代理、LLM 总结/提炼编排、1 个渐进式 Agent 工具 + 1 个 Skill
│   │   ├── prompts.js         # AI 系统提示词与构建器（支持 ~/.aecpt/dsh/prompts.json 覆写）
│   │   ├── binding.js         # OAuth 2.0 PKCE 授权、令牌换取与 DSH 凭据库读写
│   │   ├── store.js           # 本机草稿库（local-… id）、过程碎片、会话进度点与已提交副本缓存（~/.aecpt/dsh/）
│   │   ├── server-headers.js  # 包名/版本读取与插件版本、DSH 版本认证请求头
│   │   ├── plugin-update.js   # DSH 原生 pluginManager 版本检查与显式确认后的自更新
│   │   ├── diff3.js           # 三路合并算法（保留的通用模块，已不在草稿同步路径上）
│   │   ├── feeds.js           # 零依赖 RSS/Atom/arXiv 抓取与 SSRF 公网主机校验
│   │   ├── library.js         # DOI/arXiv 元数据解析、multipart PDF 上传与流式下载
│   │   └── citation.js        # 纯引用格式化与 scope->conversation.send 发送缝（Host/浏览器共用，可无 DOM 单测）
│   └── client/                # 浏览器侧（esbuild 打包为 dist/client.js）
│       ├── client.js          # 前端主入口：工作台壳、科研进展主从视图、弹窗与侧栏/顶栏图标
│       ├── api.js             # 同源 Host 代理调用（面板标记 + binding 回显），各面板 surface 共用
│       ├── brand.js           # AeCpt 双环标记与文献库书本图标（继承主题 currentColor）
│       ├── panel-logic.js     # 纯函数面板逻辑（更新入口状态机、提交冲突提示、提交禁用原因），可无 DOM 单测
│       ├── session-popover.js # 对话右上角「进展总结」浮层（前序片段勾选 + 立即提取）
│       ├── overview-panel.js  # 「概览」首页卡片与 7 天计划日历条
│       ├── report-fragments.js# 「过程汇总」碎片列表、手动补记与一键提炼控件
│       ├── report-markdown.js # 安全 Markdown + KaTeX 渲染器
│       ├── report-math.js     # 公式预处理（配 report-markdown.js）
│       ├── plan-panel.js      # 「计划」清单 / 月历视图与导师分享抽屉
│       ├── feeds-panel.js     # 「文献订阅」界面
│       ├── library-panel.js   # 「论文库」公用库 / 我的投稿 / 提交论文三视图（含引用到对话/复制引用）
│       ├── library-sidebar.js # 独立右栏「AeCpt 文献库」标签页（官方两阶段注册，复用 LibraryPanel）
│       ├── workbench.css      # 工作台主样式（全量使用 DSH 主题 CSS 变量，零硬编码色值）
│       ├── plan-panel.css     # 计划视图样式（与 workbench.css 共用统一设计令牌）
│       └── report-markdown.css# Markdown 渲染样式
├── scripts/
│   └── build-client.js        # esbuild 浏览器端打包脚本（产物输出至 dist/client.js）
├── cordis.patch.yml           # DSH 插件 bundle 补丁声明
├── icon.svg                   # 插件图标（几何双环 + 中心火花标记）
├── locale/                    # 插件元信息多语言（zh/en，详情页标题与描述）
├── licenses/                  # 第三方依赖许可声明源文件
├── tests/                     # Node 原生单元测试（npm test，87 项）
├── .github/workflows/         # CI 与 npm 自动发布工作流
└── docs/
    ├── DETAIL.md              # DSH 插件详情页说明
    └── SERVER_API.md          # 学生可用服务端 API 与 Host 代理接口手册
```

### 本地开发与验证流程

```bash
# 修改前端文件后重新打包 dist/client.js
npm run build

# 运行全量单元测试（无须连接线上服务器，内置 mock 上游）
npm test

# 针对指定 DSH 安装运行隔离兼容测试（缺少目标目录会明确报错）
npm run test:compat -- <DSH CLI 包目录>

# 检查打包产物文件清单
npm pack --dry-run
```

`test:compat` 使用目标安装的 `evaluatePluginCompatibility` 和独立 Cordis 上下文检查版本边界、工具/技能、只读与拒绝路径、卸载及客户端降级；桌面版可传 `DSH_INSTALL_DIR`。

### 客制化约定建议

1. **样式跟随 DSH 明暗主题**：所有 CSS 颜色请使用 DSH 主题变量（如 `--dsw-alias-bg-base`、`--dsw-alias-bg-layer-1`、`--dsw-alias-bg-module-platform`、`--dsw-alias-border-l2`、`--dsw-alias-label-primary`、`--dsw-alias-label-secondary`、`--dsw-alias-link`），不要写死 `#hex` 或 `rgb()`，避免浅色/深色主题切换时对比度失效。
2. **令牌永不进入浏览器端**：所有带 `Bearer` 令牌的上游请求都应留在 Host（`src/host/index.js`）代理，前端通过同源 `/aecpt-api/*` 访问。
3. **本机数据位置**：缓存与配置保存在 `~/.aecpt/dsh/`（按 `server_instance + userId` 隔离），Agent 下载的论文 PDF 保存在 `~/.aecpt/library/`，目录权限为当前用户私有（`0700` / `0600`）。

---

## 发布新版本到 npm（维护者）

仓库内置了两套 GitHub Actions 工作流：
- [`.github/workflows/ci.yml`](./.github/workflows/ci.yml)：每次推送或 PR 到 `main` 自动执行语法检查、`npm run build`、`npm test` 与打包检查；
- [`.github/workflows/publish-npm.yml`](./.github/workflows/publish-npm.yml)：推送 `vX.Y.Z` 标签时自动校验标签与 `package.json` 版本一致、补齐 `repository` 元数据（用于公开仓库 `--provenance` 溯源签名）、构建测试、发布至 npm（预发布版本如 `v0.2.0-beta.1` 自动归入 `next` dist-tag）并创建 GitHub Release（也支持在 Actions 页面手动 `workflow_dispatch` 开启 `dry_run` 预演）。

### 首次配置（二选一）

> 本仓库已完成方式 A 配置（OIDC Trusted Publishing，无长期 `NPM_TOKEN`），以下步骤仅供 Fork 或新建包时参考。

- **方式 A（推荐，无长期密钥）：npm Trusted Publishing (OIDC)**
  1. 首次发版先用本机 `npm login && npm publish` 或下述 `NPM_TOKEN` 创建 npm 包页面（npmjs.org 需先存在包页才能配置 Trusted Publisher）；
  2. 打开 `https://www.npmjs.com/package/dsh-aecpt/access`（或包页面 **Settings** 标签）→ **Trusted Publishers** → 添加 GitHub Actions（Owner 填 `yhong91`、Repository 填 `dsh-aecpt`、Workflow Filename 填 `publish-npm.yml`）；
  3. 之后删除 `NPM_TOKEN` Secret 即可实现零长期密钥自动发布。
- **方式 B（首次发版立即可用）：配置 `NPM_TOKEN` Secret**
  1. 在 npmjs.org 创建一个具有 `dsh-aecpt` 发布权限的 Granular Access Token（勾选 Bypass 2FA）；
  2. 在 GitHub 仓库 **Settings → Secrets and variables → Actions** 新增 Secret `NPM_TOKEN`。

> 建议在创建 GitHub 仓库后，将 `"repository"` 字段写入 `package.json`；即使暂未填写，`publish-npm.yml` 也会在发布时自动按 `GITHUB_REPOSITORY` 补齐，以免公开仓库的 `--provenance` 校验失败。

### 日常发版命令

```bash
# 自动改 package.json、提交并打 vX.Y.Z 标签：
npm version patch   # 或 minor / major
git push origin main --follow-tags
```

---

## 开源许可

本项目采用 [MIT License](./LICENSE) 开源；打包进 `dist/client.js` 的第三方依赖许可声明见构建时生成的 `dist/THIRD-PARTY-NOTICES.txt` 与 [licenses/](./licenses)。
