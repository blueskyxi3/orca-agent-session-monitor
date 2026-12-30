# 本机工作区未读 · 0.7.0 本地验证

基于公开 v0.6.6，Orca 桌面及 CLI 1.4.327，2026-12-31。未发布。与原版的会话导航限制相同。

## 计数与入口

“最近”右侧的“未读”显示本机范围，99 以上显示 99+，详情保留原数。搜索、Agent 筛选、会话状态、完成查看记录都不参与计数。“等你处理”表示需要用户介入，“等待中”表示外部等待或排队。未读与二者正交。点击工作区行只通过公开的 workspace.open 打开核验过的目标，Orca 自身可能因此清除该工作区未读。插件从不调用已读或未读写入命令。“完成后未查看”及“标为已查看”只使用面板本地记录。

## 来源与边界

[Git 工作树](https://github.com/stablyai/orca/blob/v1.4.327/src/main/runtime/workspaces/process-listing/runtime-worktree-ps-summaries.ts#L156)和[文件夹](https://github.com/stablyai/orca/blob/v1.4.327/src/main/runtime/workspaces/process-listing/folder-workspace-ps-summary.ts#L47)的公开 CLI 工作区摘要均读取宿主 isUnread。复用 worktree ps 和 repo list，按本地主机与工作区 ID、可用身份键去重，排除归档和有 hiddenAt 的项目。遇到冲突的无身份键目标禁止跳转。按最后活动时间降序列出，无会话的工作区同样可见。只向面板传递显示信息和不含路径的标识。读取失败显示不可用，超过 CLI 行上限或缺字段提示部分结果。随看板刷新，工作区缓存约 5 秒，宿主变化与显示间可能有采集延迟。

[Dock 同步](https://github.com/stablyai/orca/blob/v1.4.327/src/renderer/src/attention/unread/UnreadDockBadgeSync.tsx)还读取通知开关和浮动终端启动器，关闭角标时宿主清空图标，插件仍列出本机标记。[计数器](https://github.com/stablyai/orca/blob/v1.4.327/src/renderer/src/attention/unread/unread-badge-count.ts)使用可见主机、其他设备、WSL 副本、项目谱系及统一侧栏的打开线程和页签状态。CLI 不提供完整窗口状态。插件仅计 CLI 返回的本机行，包括可识别的线程工作区，无法判断每条线程是否有侧栏卡片，不合成浮动终端行。当前窗口隐藏本机、显示远端、隐藏项目中因谱系保留的行以及主机副本都可能产生差异。不能承诺与 Dock 完全一致。

[Host API 工作区列表](https://github.com/stablyai/orca/blob/v1.4.327/src/shared/plugins/workers/plugin-host-api-workspace-methods.ts#L260)需要额外 workspace:read，内部[仍读相同摘要](https://github.com/stablyai/orca/blob/v1.4.327/src/main/plugins/workers/host-api/plugin-host-workspace-list.ts)，无法解决可见性差异。因此沿用已有采集、缓存和增量报文，无新增权限。若官方提供窗口级 Dock 成员和角标状态，应改用该接口。[Slack 未读视图](https://slack.com/help/articles/226410907-View-all-your-unread-messages)仅作为独立入口的参考。没有照搬消息已读操作。

## 验证范围

- 实际本机仅只读抽样一次，195 行，15 个未读标记，Git 10、文件夹 5，两个远端主机未覆盖。仅用于核实字段与投影，无用户工作区点击或 Dock 读数推断。
- 独立配置的同版桌面，用两个临时 Git 项目。仅在测试配置通过 CLI 设置测试工作区未读和已读。用 Electron app.dock.getBadge() 只读核对隔离实例。开关关闭时角标为空，工作区仍可有未读。开启后从空角标、面板 0 到角标 1、面板 1，无活动 Agent 也能显示。点击目标后核对 isActive，宿主读标记变更后回到空角标、面板 0。未启用任何生产实例调试。
- 自动测试覆盖重复记录、冲突、归档、远端、隐藏项目、线程标识、截断、缺失、增量失效、99+、操作隔离、搜索及 Agent 筛选、默认折叠和跨状态排序。线程卡片、隐藏主机、真实浮动终端红点和 100 个工作区没有做原生逐项对照，夹具仅验证插件处理公开数据的边界。
