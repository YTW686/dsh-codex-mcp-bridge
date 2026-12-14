# DSH × Codex Bridge

让 Codex 负责规划、派发和验收，让 DeepSeek Harness（DSH）在桌面端执行任务。

## 🚀 一键安装

复制以下内容发送给 **Codex 桌面版**：

```text
请阅读这个 GitHub 仓库的 README，按照安装说明帮我完成安装和验证。
https://github.com/YTW686/dsh-codex-mcp-bridge
```

## ✨ 功能特性

- 一次配置 DSH 插件、Codex MCP、Skill 和本机令牌
- 在 DSH 桌面端查看进度、回答问题和处理审批
- 多会话并行执行，支持续派、取消和结果回传

## 💡 使用示例

```text
使用 $dsh-collaborate，让 DSH 只读分析当前项目，由你制定方案并验收结果。
```

## 📋 环境要求

Windows · Node.js 24+（含 npm）· Codex Desktop · DSH Desktop

首次添加插件前，请分别启动两个客户端并完成登录和模型配置。等任务结束后从托盘退出 DSH。已验证 DSH 0.3.0-rc.1。

<details>
<summary>给 AI Agent 的详细安装指南</summary>

用户要求安装时，请直接执行以下步骤，遇到需要登录、批准权限或退出正在使用的应用时，说明所需操作。

1. 检查 Windows、Node.js 24+、npm、Codex CLI 和 DSH Desktop。Codex CLI 可来自桌面版自带的 app-server-daemon 或 PATH。用 DSH 安装目录下的 `resources/runtime/cli/bin/dsh.cmd --version` 检查版本。尊重 DSH_HOME 和 CODEX_HOME，默认分别为用户目录下的 .dsh 和 .codex。若缺少 profiles/desktop/package.json，请用户首次启动 DSH 初始化后完全退出。
2. 从 [最新正式版](https://github.com/YTW686/dsh-codex-mcp-bridge/releases/latest) 的 Assets 下载 DSH-Bridge-Windows-版本号.zip 到新的临时目录。用 `Get-FileHash -Algorithm SHA256` 与同一发布页的摘要核对。附件或摘要缺失、校验不一致时停止并报告。完整解压，检查脚本和 package.json 的 engines.dsh 兼容范围。
3. 首次添加插件前确保 DSH 已完全退出。已有同版本插件可复用，遇到不同版本时保留原配置并报告差异。在解压目录执行以下命令，检查退出码。若找不到 DSH，追加 -DshCommand 参数指定 dsh.cmd 的实际绝对路径。

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\install.ps1
```

4. 安装器会备份配置和 Skill、联网安装 npm 依赖、生成或复用本机令牌。记录备份位置，避免输出令牌和完整配置。确认 DSH 插件已登记、`codex mcp get dsh_bridge --json` 显示已启用且入口存在、CODEX_HOME 下的 skills/dsh-collaborate/SKILL.md 已安装。
5. 启动 DSH Desktop，运行 Check.cmd。核对 7 tools OK、DSH GUI connected 和实际版本。首次注册后请用户重启 Codex，在新聊天中进行以下测试。分别报告连接自检和实际派发结果，指出待完成事项。

```text
使用 $dsh-collaborate，让 DSH 只回复 DSH_OK，不修改项目文件。请核对结果并告诉我是否通过。
```

DSH 中应出现新会话，Codex 应收到 DSH_OK。真实派发会使用 DSH 模型额度。

</details>

<details>
<summary>手动安装与回退</summary>

从 [发布页](https://github.com/YTW686/dsh-codex-mcp-bridge/releases/latest) 下载 Windows 完整包，核对 SHA-256 后完整解压。双击 Install.cmd 安装，启动 DSH 后用 Check.cmd 自检。首次注册后重启 Codex。

完全退出 DSH 后，双击 Rollback.cmd 回退上一次安装。若该次安装新增了插件，回退时会移除它。令牌、任务历史和安装副本会保留。若安装后又修改了配置或 Skill，请对照 DSH_HOME 下的 codex-bridge/backups 手动合并。

</details>

<details>
<summary>常见问题</summary>

**需要两边分别安装吗？** 完整包会配置两端。仅在 DSH 添加 Git 仓库只能安装插件。

**运行版本和插件页不一致？** 等任务结束后，在 DSH 插件详情页关闭再开启桥接，重新运行 Check.cmd。这会重载本机已有版本。GitHub 新版自动检测尚未验证。

**连接失败？** 确认 DSH Desktop 已启动、插件正在运行，且两端使用相同的 DSH 用户目录。

</details>

<details>
<summary>安全与隐私</summary>

桥接只监听 127.0.0.1。首次安装会在 DSH_HOME 下的 codex-bridge/access.json 生成 32 字节随机令牌。持有令牌的本机程序可在 DSH 权限内派发任务。请勿分享令牌、配置备份和会话记录。模型请求由各客户端按用户配置发送。

</details>

非官方社区插件 · [MIT 许可证](LICENSE) · [下载最新完整包](https://github.com/YTW686/dsh-codex-mcp-bridge/releases/latest)
