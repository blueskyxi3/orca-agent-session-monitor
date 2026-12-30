# Orca Agent Session Monitor

Orca 1.4.326+ 的本机会话监控面板。按 Bot 或项目查看 Session 和多级 Worker，在右侧活动栏点击「会话监控」打开面板。

- **最近活跃**按 Orca 的活动时间筛选，可选 1 小时、今天、昨天起或 7 天。**最近打开**按过去 12 小时内从看板成功定位的时间筛选。Orca 未提供全局打开历史。
- **等你处理**显示需要人工行动的 Session 或 Worker。**运行中**只统计自身状态为运行中的记录。**等待中**包含外部等待及排队。**已完成**显示已结束的记录与它们的上级路径。
- **子任务活跃**按会话 ID 去重，只统计直接和递归派出的、自己仍在运行的 Worker。主会话、等待、排队、已结束、跨 Bot 请求及其分支均不计入。Bot 行汇总各主会话的子任务。
- 热重入时先显示最近一次本地快照。后台刷新按 ID 传递变化并更新列表，保留筛选、展开及滚动。刷新失败时继续显示快照。
- 右上角可切换中英文、选择深浅主题、搜索与按 Agent 筛选、全部展开或折叠。点击任务行定位确切的 Bot Session、本机 Worker 聊天或存活终端。无法定位的行显示原因。
- 点击行内图标、文字或空白处定位，成功后高亮选中行。方向键左右收展子树，Enter 或空格激活按钮。已完成视图可筛选未读或将筛选结果标为已读。
- 选择「运行中」后，右上角可在默认列表和依赖树之间切换。依赖树从具体会话开始，只挂接有发起证据的目标聊天，保留必要的上级上下文。两种视角共享搜索和计数。图标外圈表示该会话自身运行，开启系统减少动效后静止显示。
- 看板在工作区切换时被宿主隐藏，会尝试恢复一次。宿主仍可能短暂显示主页。

## 安装

见 [安装说明](INSTALL.md)。本仓库为 v0.6.4 源码快照，已去除本地验收记录并替换测试中的会话标识。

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

本机 Orca 1.4.326 仅提供右侧插件面板贡献点。可信 Worker 读取本机 Orca CLI、Bot 头像文件和安装包中的 mascot WebP。上传图片按已知 Bot ID、配置版本和文件属性更新缓存。图片缺失时显示 Orca 的旧版 emoji 或名称首字符。头像适配在 macOS 验证，其他平台以及宿主打包路径变化时可回退为首字符。`workspace:write` 用于调用 `terminal.focus` 聚焦终端和 `workspace.open` 打开直接文件夹工作区。Bot 会话使用 Orca CLI 按已知 Bot 和 Session ID 定位。本机项目聊天、未列入 Bot 聊天列表的本地 Agent 聊天和结构化 Worker 聊天由可信 Worker 使用本地 Unix socket 调用 Orca 运行时，按本机记录核对会话 ID、工作区与页签。已释放的 Worker 可通过派工记录中的结构化会话 ID 定位。v0.6.1 升级后首次刷新会重建派工缓存。此接口未在插件 SDK 中承诺长期兼容。

Orca 是历史状态的来源。已结束的任务显示最近 7 天的可见记录，受本机 CLI 可见性及宿主保留策略约束。面板布局、样式、SVG 图标、时间格式及采集与 Worker 谱系逻辑复用自 [Running Thread Board v0.5.7](https://github.com/iamroma/orca-running-thread-board/tree/v0.5.7)，许可见 [LICENSE](LICENSE)。
