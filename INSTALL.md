# 会话监控 v0.6.6 安装说明

适用于本地 Orca 1.4.326 或更高版本，已在 macOS 验证。需要 Orca 桌面应用，无需另外安装 Node 或编译。请将压缩包完整解压到固定目录，保留目录及其中的文件。

1. 启动 Orca。在终端进入包含 orca-plugin.json 的目录。
2. 用下面的第一条命令检查来源、版本和权限。此插件以可信 Worker 身份运行，可使用当前用户的系统权限。它读取本机 Orca 会话、派工和头像数据，缓存面板状态，按点击切换聊天或聚焦终端。单独选择并确认工作区已读时，会通过本机 CLI 清除该工作区的整体未读。清单声明 storage:own 和 workspace:write。只安装可信来源的副本。
3. 核对后依次安装并打开。若提示批准，请核对来源和权限，用安装提示返回的本次指纹替换下方占位符，再执行批准命令。也可以在右侧活动栏点击「会话监控」。

```sh
orca plugin inspect .
orca plugin install . --environment local --json
# 仅在返回 approval_required 时，使用本次 approvalFingerprint 值执行下一条
# orca plugin install . --environment local --approve 本次指纹
orca plugin open local.agent-session-monitor --panel monitor --environment local
```

macOS 若找不到 orca 命令，请把每条命令开头的 orca 换为 `/Applications/Orca.app/Contents/Resources/bin/orca`。首次刷新可能需要几秒。未列出的原生 Worker 聊天须在工作区手动选择。项目聊天仅打开已核验的工作区。其他平台尚待验证。

本项目采用 MIT 许可，复用 Running Thread Board v0.5.7 的面板样式、图标、时间格式及部分采集与 Worker 谱系逻辑。原作者为 starkzheng，版权声明与许可全文见 LICENSE。原项目 https://github.com/iamroma/orca-running-thread-board/tree/v0.5.7
