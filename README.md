<p align="center">
  <img src="assets/logo/bridge-192.png" width="88" height="88" alt="DSH × Codex Bridge 双向协作标志">
</p>

<h1 align="center">DSH × Codex Bridge</h1>

<p align="center">Codex 规划、派发和验收，DeepSeek Harness（DSH）在桌面端执行任务。</p>

## 🚀 一键安装

在 **Codex 桌面版**中新建聊天，复制以下内容并发送。

```text
请阅读这个 GitHub 仓库的 README，按照安装说明帮我完成安装和验证。
https://github.com/YTW686/dsh-codex-mcp-bridge
```

## ✨ 功能特性

- 一次配置 DSH 插件、Codex MCP、Skill 和本机令牌
- 在 DSH 桌面端查看进度、回答问题和处理审批
- 多会话并行执行，支持续派、取消和结果回传

## 📢 最新更新

### v1.1.8 · DSH 0.4.x 系列兼容 · 2026-12-28

**升级到 v1.1.8 后，DSH 在 0.4.x 系列内更新时，通常无需重装桥接插件。** 先运行 `Check.cmd`，再让 Codex 派发一次只读任务。连接和结果回传都正常，就可以继续使用。

- **按系列加载**　兼容范围为 `>=0.4.0-alpha.1 <0.5.0-0`，覆盖该范围内的预发布版和正式版。0.5.0 及其预发布版需要重新评估。
- **实测范围**　本版已在 DSH `0.4.0-rc.1` 完成双轮任务验证。后续 0.4.x 若改变接口，仍可能需要更新插件。
- **从 v1.1.7 升级**　安装、自检和回退统一读取插件清单中的版本范围，保留已有令牌。

**升级方法**　保留旧目录，等任务结束后从托盘退出 DSH。解压完整包，运行 `Install.cmd`，再重启 DSH 和 Codex，运行 `Check.cmd` 检查连接。

[下载 Windows 完整包](https://github.com/YTW686/dsh-codex-mcp-bridge/releases/download/v1.1.8/DSH-Bridge-Windows-1.1.8.zip) · [查看完整更新日志](https://github.com/YTW686/dsh-codex-mcp-bridge/releases)

## 💡 使用示例

```text
使用 $dsh-collaborate，让 DSH 只读分析当前项目，由你制定方案并验收结果。
```

## 📋 环境要求

Windows · Node.js 24+（含 npm）· Codex Desktop · DSH Desktop

首次添加插件前，请先启动过两个客户端，等任务结束后从托盘退出 DSH。已验证 DSH 0.3.0-rc.1、0.3.0-rc.2、0.3.0-rc.3、0.3.0-rc.4、0.3.0-rc.5、0.4.0-alpha.1 和 0.4.0-rc.1。

<details>
<summary>给 AI Agent 的详细安装指南</summary>

当用户要求安装和验证时，请按以下流程直接执行。遇到需要用户登录、批准权限或退出正在使用的应用时，说明需要完成的具体操作。

### 1. 检查环境

确认 Windows、Node.js 24+、npm、Codex CLI 和 DSH Desktop 可用。检查 `node --version` 和 `npm.cmd --version`。Codex CLI 可以来自桌面版自带的 app-server-daemon 或系统 PATH。用 DSH 安装目录下的 `resources/runtime/cli/bin/dsh.cmd --version` 核对版本。

按当前用户的 `DSH_HOME` 和 `CODEX_HOME` 定位配置，默认分别为用户目录下的 `.dsh` 和 `.codex`。检查 DSH 的 `profiles/desktop/package.json` 是否存在。若缺失，请用户启动一次 DSH 完成初始化，再完全退出。

### 2. 下载并校验

打开 [最新正式版](https://github.com/YTW686/dsh-codex-mcp-bridge/releases/latest)，从 Assets 下载该版本的 `DSH-Bridge-Windows-<版本号>.zip` 到新的临时目录。GitHub 自动生成的 Source code 压缩包只对应源码标签。

用 PowerShell 的 `Get-FileHash -Algorithm SHA256` 计算 ZIP 摘要，与同一发布页列出的 SHA-256 比较。若附件或摘要缺失、校验不一致，停止执行并报告。校验通过后完整解压，检查安装脚本及插件的 `package.json` 中的 `engines.dsh` 是否支持本机版本。

### 3. 安装两端组件

首次添加 DSH 插件需要完全退出 DSH。若有任务运行，等任务结束。已有同版本插件时安装器会复用它。从本地 1.1.2、1.1.3、1.1.4、1.1.5、1.1.6 或 1.1.7 升级前请完全退出 DSH 并保留旧安装目录，以便回退。其他来源或版本请先核对兼容性。

在解压目录用 Windows PowerShell 执行以下命令，按退出码检查结果。

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File .\install.ps1
```

若无法自动定位 DSH，可通过 `-DshCommand` 传入实际的 `dsh.cmd` 绝对路径。安装器会备份 Codex 配置和相关 Skill 文件，安装锁定的 npm 依赖，生成或复用令牌，注册插件、MCP 和 Skill。保留备份路径。请勿输出令牌内容或完整配置。

### 4. 验证并报告

1. 确认 DSH 插件已登记，`codex mcp get dsh_bridge --json` 显示服务启用且入口文件存在，`CODEX_HOME/skills/dsh-collaborate/SKILL.md` 已安装。
2. 启动 DSH Desktop，运行解压目录中的 `Check.cmd`。看到 `MCP stdio: 7 tools OK` 和 `DSH GUI connected` 后，核对实际运行的 DSH 与插件版本。
3. 报告安装结果、实际版本、备份路径和待完成事项。若当前 Codex 聊天尚未加载新工具，请用户重启 Codex，再按下方测试提示词完成真实派发。分别说明连接自检和实际派发是否通过。

首次注册 MCP 后，完全退出并重新打开 Codex，在新聊天里发送以下内容。

```text
使用 $dsh-collaborate，让 DSH 只回复 DSH_OK，不修改项目文件。请核对结果并告诉我是否通过。
```

在 DSH 中应能看到新会话，Codex 应收到 `DSH_OK`。这次测试会使用你在 DSH 中配置的模型额度。只想检查连接时，运行安装包里的 `Check.cmd` 即可。

</details>

<details>
<summary>手动安装与回退</summary>

从 [Releases](https://github.com/YTW686/dsh-codex-mcp-bridge/releases) 下载 Windows 完整包，核对发布页 SHA-256 后完整解压。按用途双击对应文件。

| 文件 | 用途 |
| --- | --- |
| `Install.cmd` | 安装插件、MCP 和 Skill，配置本机令牌 |
| `Check.cmd` | 检查 7 个 MCP 工具和 DSH 桌面连接 |
| `Rollback.cmd` | 回退最近一次安装对配置和 Skill 的改动 |

回退前完全退出 DSH。若该次安装新增了插件，回退时会移除它。令牌、任务历史和安装副本会保留。若配置或 Skill 后来被修改，回退会停止，请对照 `DSH_HOME/codex-bridge/backups` 下的备份手动合并。

当旧版插件与当前 DSH 不兼容时（如 0.4.0-rc.1 回退到 1.1.7），回退操作会保留兼容插件，仅恢复 Codex 配置和 Skill。

</details>

<details>
<summary>常见问题</summary>

**需要先在 DSH 里手动安装插件吗？**  
使用完整包时，安装器会处理两端配置。单独在 DSH 添加 Git 仓库只能安装 DSH 端插件。

**插件页显示的版本和自检版本不同怎么办？**  
等任务结束，在 DSH 插件详情页关闭再开启桥接插件，然后重新运行 `Check.cmd`。此操作可重新加载已安装的版本。此版本尚未验证 DSH 能从 GitHub 自动发现和下载新版。

**为什么工具检查通过，桌面连接仍失败？**  
确认 DSH Desktop 已启动、插件处于运行中，且两端使用相同的 DSH 用户目录。若令牌文件损坏，请先检查本机备份，避免覆盖已有凭据。

</details>

<details>
<summary>安全与隐私</summary>

桥接服务只监听 `127.0.0.1`。安装器首次生成 32 字节随机令牌，保存在 `DSH_HOME/codex-bridge/access.json`。持有令牌的本机程序可在 DSH 授权范围内发起任务。请勿公开令牌、配置备份或会话记录。模型请求由各客户端按用户配置发送。

</details>

非官方社区插件 · [MIT 许可证](LICENSE) · [下载最新完整包](https://github.com/YTW686/dsh-codex-mcp-bridge/releases/latest)
