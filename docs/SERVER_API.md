# AeCpt 学生客户端接口与二次开发手册

本文档面向希望基于 `dsh-aecpt` 进行界面客制化、新增 Agent 工具或构建自定义客户端的学生开发者，涵盖 **AeCpt 服务端学生可用 HTTP API** 与 **DSH Host 本地代理 (`/aecpt-api/*`)** 两层契约。

---

## 1. 安全与信任边界

- **服务端为唯一可信边界**：所有身份鉴权、对象可见性、字数/条数配额、并发版本锁（`revision`）与限流均由服务端强制执行；客户端校验仅用于提升交互体验。
- **认证仅走 OAuth 2.0 PKCE**：服务端不提供密码直登 API，请勿引导用户在插件或大模型对话中输入密码。
- **令牌隔离**：Bearer 令牌（`aec_...`）仅保存在 DSH Host 凭据库，前端面板通过同源 `/aecpt-api/*` 代理访问，不得把令牌暴露给网页脚本或工具输出。
- **隐藏对象返回 404**：无权访问或不存在的资源统一返回 `404`，不泄露对象是否存在。

---

## 2. 服务端学生可用 HTTP API（`/api/v1/`）

以下路由均要求请求头携带 `Authorization: Bearer <ApiToken>`（标注「公开」的除外）。

### 2.1 服务发现与认证

| 方法与路径 | 说明 |
| --- | --- |
| `GET /api/v1/health/` | （公开）健康检查，返回 `{"status": "ok"}` |
| `GET /api/v1/meta/` | （公开）发现服务端 API 版本、`server_instance`、OAuth 路径及全部字段/体积/配额上限（客制化请优先读取此接口，避免硬编码上限） |
| `GET /oauth/authorize/` | 浏览器 OAuth 2.0 PKCE（`S256`）登录与授权页（`client_id=aecpt-dsh-plugin`，`scope=api`，`redirect_uri=<origin>/oauth/plugin-done/`）；支持经 `/invitations/<token>/?oauth_next=/oauth/authorize/...` 一跳串联注册、入组与授权 |
| `POST /api/v1/auth/plugin-sessions/` | （公开）注册短期 PKCE 轮询会话（传入 `state`，返回一次性 `poll_secret` 与轮询间隔），用于浏览器授权后免复制代码自动连接 |
| `POST /api/v1/auth/plugin-sessions/poll/` | （公开）提交 `state` + `poll_secret` 轮询授权结果，阅后即焚返回一次性授权码 |
| `POST /oauth/token/` | 使用一次性授权码 + `code_verifier` 换取 5 分钟短效 OAuth Access Token |
| `POST /api/v1/auth/tokens/exchange/` | 用上述 OAuth Access Token 一次性换取长期 `ApiToken`（90 天滑动续期，单人最多 10 个活跃令牌；换票后原 OAuth Token 立即销毁） |
| `POST /api/v1/auth/tokens/current/revoke/` | 吊销当前正在使用的 `ApiToken`（断开连接时调用） |
| `GET /api/v1/me/` | 返回当前账号：`id`、`username`、`full_name`、`gender`、`student_number`、`is_student`、`is_supervisor`、`is_superuser`、`server_instance` |

### 2.2 教学周与项目

| 方法与路径 | 说明 |
| --- | --- |
| `GET /api/v1/academic-periods/` | 返回当前教学周 `current` 与学期周列表 `weeks`（编码如 `26FA13W`） |
| `GET /api/v1/projects/` | 返回当前学生参与的可见项目列表（含 `id`、`name`、`kind`、`status`、`members` 等） |

### 2.3 按日期的科研进展（教学周分组，含过程碎片 `summary_records`）

**学生插件采用本机草稿模型**：一条进展由具体 `entry_date` 标识，`period` 仅表示所属教学周；同一教学周允许多份记录。新建、编辑、手动补记、AI 总结、提炼/融合/撤销全部只写本机 `~/.aecpt/dsh/<accountKey>.json`，不同步草稿到服务器；服务器只接收一次性的正式提交，并回传已提交副本。旧缓存中的 `localContent`/`payload.content` 在迁移时原样保留。

| 方法与路径 | 说明 |
| --- | --- |
| `POST /api/v1/reports/submit/` | **正式提交（唯一上传入口）**：`{ entry_date: "YYYY-MM-DD", client_id: "local-…", period, project, content, summary_records }` 一次原子提交。服务端按 `entry_date` 自动计算 `period`，忽略请求中不一致的 `period`；`entry_date` 与 `client_id` 必须成对提供，`client_id` 为 ≤64 位 ASCII 字母数字或 `. _ : -` 且首字符为字母/数字。同一 `author + client_id` 的完全相同重试返回 `200`，不同内容返回 `409 report_submission_conflict` 并附 `snapshot`；不同 `client_id` 即使同一教学周/日期也可分别提交。旧客户端无这两个字段时仍按教学周唯一幂等。客户端校验回传详情与提交快照一致后才用服务器副本替换本机草稿；未确认（含断网）一律保留草稿可重试；收到 409 时缓存 `snapshot` 并自动刷新列表（服务器已提交版本与本机草稿同时可见，草稿不被覆盖），提示学生核对后取舍。新版插件不再调用旧草稿接口；服务端仅为兼容尚未升级的插件保留它们 |
| `POST /api/v1/reports/sync/` | 已提交副本差量同步：请求 `{ mode: 'published_only', reports: [{ id, content_hash, revision, dirty: false, base_revision }] }`，只携带已提交副本清单；响应 `tasks` 含 `pull`（拉取/更新已提交详情）、`noop`（本地副本已是最新）与 `delete`（失去可见性时移除本地副本），永不触碰本机草稿，也不会拉取作者可见的旧服务器草稿。缺省 `mode` 的旧式同步仍兼容，但只有服务端生成的 `legacy-*` 记录可返回 `push`；显式错误 mode 返回 `410 report_client_upgrade_required` |
| `GET /api/v1/reports/` | 列出本人进展，按 `period desc, entry_date desc, submitted_at desc, id desc` 排序（可选 `?project=<id>&limit=&offset=`，响应头带 `X-Total-Count`）；学生插件面板不直接调用，列表来自本机存储 + `published_only` 同步 |
| `GET /api/v1/reports/{pk}/` | 获取进展详情（含完整 `content`、`revision`、`summary_records`、`feedback`）；供自定义客户端使用 |
| `POST /api/v1/reports/`、`PATCH /api/v1/reports/{pk}/`、`POST /api/v1/reports/{pk}/submit/` | **旧客户端兼容接口**：保留给尚未升级的插件；服务端自动补具体日期与 `legacy-*` 标识。新版插件不使用这些接口 |

进展响应包含 `entry_date`（ISO 日期）、`client_id`（稳定标识）、`period`（教学周代码）与 `period_label`（教学周展示名）。服务端迁移把旧周报补为日期版本，优先采用原提交/创建日期，否则使用该教学周周一；旧客户端之后仍按周幂等。学生端 `reportStoreVersion` 已升级到 `3`：旧本地草稿补稳定的 `local-legacy-*` 标识，并优先保留已有 `entry_date`/本地创建日期；尚未同步的旧已提交缓存可保留 `null`，不伪造日期。

**`summary_records` 条目结构**（每条上限由 `/api/v1/meta/` 的 `summary_records_max` 声明，默认最多 100 条）：
```json
{
  "id": "uuid-string",
  "session_id": "dsh-session-id-or-manual",
  "from_seq": 0,
  "to_seq": 12,
  "created_at": "2026-11-25T10:00:00Z",
  "provider": "deepseek",
  "model": "deepseek-chat",
  "summary": "### 一句话具体主题\n- 关键进展要点"
}
```

### 2.4 个人计划与选择性分享

| 方法与路径 | 说明 |
| --- | --- |
| `GET /api/v1/plan-items/` | 列出本人全部个人计划（支持 `?limit=&offset=`） |
| `POST /api/v1/plan-items/` | 新建计划：`{ title, notes?, due_date? ("YYYY-MM-DD"|null), done?, project? (int|null) }` |
| `PATCH /api/v1/plan-items/{pk}/` | 局部更新个人计划（任意子集字段） |
| `GET /api/v1/plan-sharing/supervisors/` | 列出当前可分享的在职导师列表 |
| `GET /api/v1/plan-items/{pk}/shares/` | 查看某条计划已发布的导师分享快照 |
| `POST /api/v1/plan-items/{pk}/shares/` | 向指定导师发布快照：`{ supervisor_id, snapshot: { title, notes, due_date, done } }`（`snapshot` 须与服务端当前值完全一致，防止误分享陈旧内容） |
| `DELETE /api/v1/plan-items/{pk}/shares/{share_id}/` | 撤回已发布的计划分享 |

### 2.5 课题组公用论文库

| 方法与路径 | 说明 |
| --- | --- |
| `GET /api/v1/library/papers/` | 检索全组已入库论文（可选 `?q=空格分词&tag=精确标签&limit=&offset=`） |
| `POST /api/v1/library/papers/` | `multipart/form-data` 提交新论文：`metadata`（JSON 字符串：`title`, `authors`, `year`, `venue`, `doi`, `arxiv_id`, `url`, `abstract`, `tags`, `note`）+ `pdf`（≤50 MB）；学生投稿进入 `pending` 待导师审核，重复返回 `409 paper_duplicate` 并附 `existing` |
| `GET /api/v1/library/papers/{pk}/` | 获取单篇论文详情 |
| `PATCH /api/v1/library/papers/{pk}/` | 修改本人待审核投稿的元数据（`doi`/`arxiv_id` 不可改） |
| `DELETE /api/v1/library/papers/{pk}/` | 撤回本人待审核或未通过的投稿 |
| `GET /api/v1/library/papers/{pk}/pdf/` | 流式下载 PDF 二进制内容 |
| `GET /api/v1/library/submissions/` | 查看本人全部投稿及审核意见 |
| `GET /api/v1/library/export/` | 导出已入库论文 BibTeX（`?ids=1,2` 或 `?q=&tag=`，最多 500 篇） |

### 2.6 统一错误信封与限流

所有 API 错误均返回统一结构，响应头带 `X-Correlation-ID`：
```json
{
  "error": {
    "code": "revision_conflict",
    "detail": "修订号不一致，请基于最新快照重试",
    "correlation_id": "..."
  }
}
```
常见错误码：`authentication_failed`（令牌失效/被撤销，需重新授权）、`report_submission_conflict`（同一进展记录已有不同提交，附 `snapshot`）、`report_client_upgrade_required`（同步接口收到显式错误 mode，HTTP 410）、`paper_duplicate`（论文重复）、HTTP `429`（触发限流，应退避重试）。本机草稿编辑的并发检查由 Host 本地 `revision` 完成（`409 revision_conflict` 附最新快照），不经过服务器。

### 2.7 插件版本标识

所有携带 Bearer 令牌的服务端请求（含 `sync/`、`submit/`、`me/`、计划与论文库直通）都附带请求头 `X-Aecpt-Student-Plugin-Version: <package.json version>` 与 `X-Aecpt-Student-DSH-Version: <running DSH release version>`，供服务端记录并展示在导师端「学生状态」；DSH 版本取 Host 启动图 `clientModules.graph().release.version`（Desktop 回退 `DSH_CLIENT_VERSION`），无法取得或不是合法 semver 时不发送该头。授权前的公开接口（PKCE 会话、`oauth/token/`）不带。

---

## 3. DSH Host 本地代理路由（`/aecpt-api/*`）

前端面板（`src/client/client.js` 及各面板模块）通过同源 `/aecpt-api/*` 与 Host 通信，携带请求头 `X-AeCpt-Client: 1` 及（已连接时的）`X-AeCpt-Binding: <bindingId>`：

- **连接与授权**：`GET /status`、`GET /connection/`、`POST /authorize/start`、`POST /authorize/poll`、`POST /authorize/complete`、`POST /authorize/confirm`、`POST /disconnect`
- **AI 总结与进展提炼（全部本机写入）**：`GET /summary-models`、`POST /summary-model`、`GET /summarize/context?sessionId=...&reportId=...`、`POST /summarize`（`reportId` 优先；否则 `entryDate` 默认今天）、`POST /reports/summaries/`（`reportId` 优先；否则 `entryDate` 默认今天）、`DELETE /reports/:id/summaries/:recordId/`、`POST /reports/:id/compile/`、`POST /reports/:id/undo-compile/`
- **本机草稿与已提交副本**：`GET /reports/`（默认先 `published_only` 同步再读本机；`?local=1` 纯本机）、`POST /reports/`（本机新建草稿，接收 `entry_date`/可选 `client_id`，返回 `local-…` id）、`GET/PATCH /reports/:id/`（本机读取/编辑，PATCH 可选 `revision` 并发检查）、`POST /reports/:id/submit/`（携带稳定 `entry_date`/`client_id` 转发到服务端原子入口）、`POST /reports/sync/`、`GET /academic-periods/`（在线刷新并缓存，离线仅对今天回退缓存教学周）、`GET /export`
- **插件自更新（DSH 原生 pluginManager，无需服务器连接）**：`GET /plugin-version`（只读检查 `listVersions('dsh-aecpt')`，返回 `current/target/updateAvailable/versions`；linked/path 安装、网络失败或旧 DSH 无服务时安静返回不可更新）、`POST /plugin-update`（仅接受面板确认对话框显式提交、且经重新核验的推荐稳定版本，调用 `updateBundle`；返回 `applied`/`restart-required` 或含诊断与回滚信息的失败）
- **本机文献订阅**：`GET /feeds/`、`POST /feeds/sources/`、`DELETE /feeds/sources/:id/`、`POST /feeds/refresh`、`POST /feeds/read`
- **公用论文库（Host 侧解析/组装）**：`POST /library/resolve`、`POST /library/papers/`、`GET /library/papers/:id/pdf/`
- **服务端直通白名单**：`GET /me/`、`GET /meta/`、`GET /projects/`、`/plan-items/*`、`/plan-sharing/supervisors/`、`/library/papers/`、`/library/submissions/`、`/library/export/`、`/library/papers/:id/`

---

## 4. 本机存储目录约定

- `~/.aecpt/dsh/<accountKey>.json`：本机按日期进展草稿（`local-…` id + 稳定 `client_id`）、过程碎片、会话进度点、教学周缓存与已提交副本缓存（`0600`；`accountKey` 为服务器实例 + 用户 id 的哈希，旧地址键缓存自动迁移；存储版本 `3` 保留旧记录及 id 别名）
- `~/.aecpt/dsh/feeds-<accountKey>.json`：本机文献订阅源与已读状态（`0600`）
- `~/.aecpt/dsh/prompts.json`：可选自定义 AI 提示词覆写文件
- `~/.aecpt/library/<accountKey>/`：通过 `aecpt_library` 工具下载的本地 PDF
- 凭据令牌本身不写入 `~/.aecpt/`，统一托管于 DSH 凭据库（键名 `dsh-aecpt/default`）。
