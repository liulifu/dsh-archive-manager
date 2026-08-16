# dsh-archive-restore

归档管理插件：把 DSH Web GUI 里"归档的会话"拿回来。

> 原名 `dsh-archive-manager`（npm 已被占用），发布名改为 **`dsh-archive-restore`**。

## 功能

- 设置页新增「归档管理」大菜单（位于 Agent 预设下方，归档箱图标）。
- 右侧面板列出所有已归档会话，显示**标题**（会话 ID 作为次要信息），支持多选。
- 点击「恢复所选并重启」：宿主端先把所选会话从归档名单中移除（写入 `~/.dsh/storages/workspace.json`，与归档操作走同一条持久化通道），然后关闭 Web GUI、用原命令行重启服务，并在端口就绪后自动打开浏览器。

## 原理

归档只是把会话 id 记入 workspace 域的 `archivedSessionIds` 集合（`~/.dsh/storages/workspace.json`）；会话日志与工作区槽位原样保留。本插件的宿主半在 `webServer` 上注册两个路由：

- `POST /__dsh-archive-manager/unarchive` — 仅取消归档（不重启）。
- `POST /__dsh-archive-manager/restore` — 取消归档 + 重启 + 自动打开浏览器。

重启由一个 detach 的 trampoline 进程驱动：等待旧进程退出 → 用 `process.argv[1]` 与剩余参数重建原命令行 → 在新控制台窗口启动 → 轮询端口后打开浏览器。日志写在 `%TEMP%\dsh-archive-manager-restart.log`。

## 安装（npm 分发）

```bash
dsh plugin --profile web add dsh-archive-restore
```

装完重启 Web GUI（`dsh web`）。详见 [docs/实施文档.md](docs/实施文档.md)。

### 本机开发安装（link 方式）

1. `cd ~/.dsh/profiles/web`，在 `package.json` 的 dependencies 加入
   `"dsh-archive-restore": "link:D:/deepseekharness/gh-cli/repos/dsh-archive-restore"`，
   并在 `dsh.profile.bundles` 加入 `"dsh-archive-restore"`。
2. 在 profile 目录执行 `pnpm install`。
3. 重启 Web GUI（`dsh web`）。

## 附带修改

设置导航的图标是硬编码映射（`dsh-client-ui-settings-general`），未知菜单项会落到默认齿轮。为让「归档管理」显示归档箱图标，需在
`node_modules/@deepseek-ai/dsh-client-ui-settings-general/lib/client.js` 的 `navIcon()` 中加入
`archive-manager` 分支（本插件 README 同目录下的 `patch-nav-icon.cjs` 可一键打补丁）。

## License

MIT
