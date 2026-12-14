# dsh-codex-mcp-bridge

DSH Desktop 的非官方桥接插件，供本机 Codex MCP 适配器创建可见会话、派发任务、跟踪进度、续发和取消任务。

## 安装与升级

本仓库仅包含 DSH 端插件。需要 Node.js 24+、兼容的 DSH 桌面端及配套 MCP 适配器。1.1.2 已增加对 DSH 0.3.0-rc.1 的支持。

1. 先配置配套适配器。双方共用 DSH_HOME 下的 codex-bridge/access.json（默认在用户主目录的 .dsh 下）。其中 token 应为安全随机生成的 32 字节十六进制字符串，仅限本机用户读取。已有安装请保留原文件。
2. 在 DSH 插件管理器添加本仓库的 Git 地址，使用完整提交哈希固定版本。已有同名本地插件时请先备份配置，避免重复加载。
3. 在插件详情确认组件运行中，再通过适配器调用 bridge_status，核对 gui_backend、bridge_version 和 dsh_version。

插件只监听 127.0.0.1。持有令牌的客户端可在 DSH 权限范围内发起任务。请勿公开访问令牌、会话记录或运行目录。

## 许可证

MIT
