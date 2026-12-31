# 会话监控 · Agent Session Monitor

> 本地开发版 v0.7.6，未发布。下方安装命令和图示对应公开版 v0.6.6。

在 Orca 右栏查看多个 Bot 和项目的会话进度，先处理需要你决定的事项，再沿依赖树查看任务交给了谁。

Track Bot and project sessions in Orca’s right sidebar. Find work that needs your input and trace handoffs across Bots and Workers.

![会话监控按 Bot 展示 Atlas 发布任务的状态](images/cover.png)

## 快速上手 · Quick start

需要本机 Orca 1.4.326 或更高版本，已在 macOS 验证。也可按[本地安装说明](INSTALL.md)从文件夹安装。

Requires Orca 1.4.326 or later on your computer. Tested on macOS. To install from GitHub, run the following command.

```sh
orca plugin install blueskyxi3/orca-agent-session-monitor@v0.6.6 --environment local --json
```

1. 核对来源和权限。若返回 `approval_required`，在原命令末尾添加 `--approve` 和本次返回的 `approvalFingerprint` 后重试。
2. 在右侧活动栏点击 **会话监控**。先看 **等你处理**，或在 **运行中** 点击右上角的依赖树图标。
3. 点击已列出的 Bot 聊天或存活终端可直接定位。宿主提供 `chat.focus` 时，可定位已打开的本机项目 Worker 聊天。Orca 1.4.327 需要手动选择该标签。其他项目聊天仍可打开已核验的工作区。插件不会把这种跳转记为已查看或计入最近打开。Orca 自身可能在工作区打开时清除其未读标记。

1. Review the source and permissions below. If Orca returns `approval_required`, append `--approve` followed by the returned `approvalFingerprint` to the command and run it again.
2. Open **会话监控** in the right activity bar. Select **EN** for English. Check **Needs you**, or choose **Running** and select the tree icon.
3. Listed Bot chats and live terminals open directly. Open local project Worker chats can be focused on hosts offering `chat.focus`. On Orca 1.4.327, select the tab manually. Other project chats can still open their verified workspace. The monitor does not mark a task viewed or log a chat visit for this action. Orca may clear its own workspace unread flag when opened.

## 使用示例 · Examples

以下截图由实际插件渲染，内容均为虚构示例。All screenshots show the actual panel with fictional data.

**选择「最近活跃」和时间范围，展开 Bot 查看子任务。** Choose a time range and expand a Bot to see its tasks.

![最近活跃选中 1 小时，前端开发下展开搜索面板会话及子任务。](images/recent.png)

**在「运行中」切换依赖树，沿树线追踪跨 Bot 派工。** Switch to the running dependency tree to follow handoffs between Bots.

![深色依赖树从产品策划的发布会话连到前端开发，再连到两个项目 Agent。](images/tree.png)

**选择「等你处理」，集中查看需要确认的事项。** Select Needs you to see which decisions are holding up work.

![浅色面板选中等你处理，三个 Bot 分别等待确认标题、配色和浏览器范围。](images/attention.png)

**点击放大镜，输入关键词，再按 Agent 缩小范围。** Use the magnifier to search by keyword, then filter by agent.

![深色搜索栏输入“搜索”并选择 Codex，列表显示三条匹配记录。](images/search.png)

## 权限与隐私 · Permissions and privacy

This trusted Worker runs with your user account’s system access. It uses `storage:own` for monitor state and `workspace:write` to open workspaces and focus terminals. It reads local session and avatar data and uses the Orca CLI for Bot chats and panel restoration. It opens `agent-session-domain.db` and `orchestration.db` strictly read-only for session metadata and handoffs. The separate workspace read action runs local `worktree set --read` only after you choose and confirm a whole workspace. It may clear new activity and items outside the filter. Session-level read sync is unavailable. It sends no telemetry and uploads no session data. We will migrate these reads to public Host APIs when they cover the required fields.

本机 Orca 1.4.326 仅提供右侧插件面板贡献点。可信 Worker 读取本机 Orca CLI、Bot 头像文件和安装包中的 mascot WebP。上传图片按已知 Bot ID、配置版本和文件属性更新缓存。图片缺失时显示 Orca 的旧版 emoji 或名称首字符。头像适配在 macOS 验证，其他平台以及宿主打包路径变化时可回退为首字符。`workspace:write` 用于调用 `terminal.focus` 聚焦终端和 `workspace.open` 打开目标工作区。Bot 聊天和监控面板恢复使用官方 Orca CLI。同时安装本地版和社区版时不自动恢复面板，以免打开另一份插件。

本插件以可信 Worker 身份运行，具有当前用户的系统访问权限。插件使用 `storage:own` 保存监控状态，并通过 Node.js 的 `node:sqlite` 以严格只读模式访问本机 Orca 的两个内部数据库。

- `agent-session-domain.db` 用于核对会话所属工作区、模型、提供商和创建时间。
- `orchestration.db` 用于识别跨 Bot 派工关系及发起会话。

插件不写入这两个数据库，不发送遥测或上传会话数据。内部表结构可能随宿主版本变化。官方 Host API 覆盖这些字段后将迁移至公开接口。

## 查看与筛选

- **最近、等待中、已完成**默认折叠，**等你处理、运行中**默认展开。各视图分别保留手动选择。同层会话按自身最近更新时间降序，分组和上下文按可见任务的最近更新降序。最近打开决定筛选范围，排序仍按更新时间。

- **最近活跃**按 Orca 的活动时间筛选，可选 1 小时、今天、昨天起或 7 天。**最近打开**按过去 12 小时内从看板成功定位的时间筛选。Orca 未提供全局打开历史。
- **等你处理**显示需要人工行动的 Session 或 Worker。**运行中**只统计自身状态为运行中的记录。**等待中**包含外部等待及排队。**已完成**显示已结束的记录与它们的上级路径。
- **子任务活跃**按会话 ID 去重，只统计直接和递归派出的、自己仍在运行的 Worker。主会话、等待、排队、已结束、跨 Bot 请求及其分支均不计入。Bot 行汇总各主会话的子任务。
- 热重入时先显示最近一次本地快照。后台刷新按 ID 传递变化并更新列表，保留筛选、展开及滚动。刷新失败时继续显示快照。
- 右上角可切换中英文、选择深浅主题、搜索与按 Agent 筛选、全部展开或折叠。可直接定位已列出的 Bot 聊天与存活终端。原生 Worker 聚焦依赖 [Orca 提案 #70179](https://github.com/stablyai/orca/pull/70179) 的 `chat.focus`，沿用 `workspace:write` 权限。点击时重新核对本机会话 ID 和工作区，宿主拒绝时保留查看记录。项目聊天仍可打开已核验的工作区，这种跳转不计入最近打开或插件已查看。
- 点击行内图标、文字或空白处定位，成功后高亮选中行。方向键左右收展子树，Enter 或空格激活按钮。
- **已完成 → 完成后未查看**按插件开始记录以来的完成时间和查看记录筛选。成功定位聊天或终端后移出，再次完成会重新出现。「标为已查看」只更新当前筛选范围内的插件记录，不修改 Orca 未读。
- **已完成 → 工作区已读…** 单独选择并确认一个本机工作区，才会调用 Orca CLI `worktree set --read`。它会清除整个工作区未读，可能涉及其他会话、终端、筛选外和刚到的消息，不修改插件查看记录。Orca 1.4.327 不提供按会话和消息位置精确同步的公开接口。
- 选择「运行中」后，右上角可在默认列表和依赖树之间切换。依赖树从具体会话开始，只挂接有发起证据的目标聊天，保留必要的上级上下文。两种视角共享搜索和计数。图标外圈表示该会话自身运行，开启系统减少动效后静止显示。
- 从看板打开 Bot 主目录的新聊天时，如果它还未进入缓存，点击会重新核对该 Bot 清单中的会话 ID。跨 Bot 聚焦时，宿主若先切到 Bot 首页，插件会尝试恢复看板一次。要避免这段切换，宿主须在聚焦聊天时保留当前侧栏。

## 本地开发

```sh
orca plugin types . --json
orca plugin validate . --json
orca plugin check . --json
orca plugin test . --json
node tests/dependencies.mjs
node tests/browser.mjs
node --experimental-strip-types tests/live-smoke.mjs
```

浏览器测试默认使用 macOS 的 Google Chrome，可用 `MONITOR_CHROME` 指定兼容的 Chromium 可执行文件。实机读取测试需要本机 Orca 正在运行，只输出汇总。插件本身无需构建。要在 Orca 当前配置中安装时，运行 `orca plugin install . --json` 并核对它返回的可信 Worker 指纹。安装后在右侧活动栏打开，或运行 `orca plugin open local.agent-session-monitor --panel monitor --json`。

## 许可与致谢 · License and credits

Orca 是历史状态的来源。已结束的任务显示最近 7 天的可见记录，受本机 CLI 可见性及宿主保留策略约束。面板布局、样式、SVG 图标、时间格式及采集与 Worker 谱系逻辑复用自 [Running Thread Board v0.5.7](https://github.com/iamroma/orca-running-thread-board/tree/v0.5.7)，许可见 [LICENSE](LICENSE)。

无法聚焦原生聊天的已完成本机 Worker 可尝试打开「只读历史」。插件按原派工 ID 读取一页会话文本，复用同一会话的派工可能显示重叠内容。此操作不激活聊天，也不计入「最近打开」或已查看状态。
