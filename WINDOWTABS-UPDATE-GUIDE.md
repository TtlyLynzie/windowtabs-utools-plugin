# WindowTabs 上游版本更新指南

用户只通过 uTools 应用市场安装和更新插件。发布时在 uTools 开发者工具选择 `dist/market`；不以离线安装包作为用户分发方式，也不要求用户安装或运行单独的 WindowTabs。

## 每次更新的执行步骤

1. 读取 `build/core-manifest.json`，确认当前官方 Tag、补丁编号、设置契约版本和必需能力。
2. 拉取 `standard-software/WindowTabs` 的目标正式 Tag，在干净源码上审阅从旧 Tag 到新 Tag 的差异。重点检查设置字段、默认值、范围、主题、应用规则、快捷键、工作区序列化、开机启动和窗口恢复。
3. 把现有集成补丁应用到目标 Tag。不能直接使用官方 exe，因为官方版本没有 uTools 的设置契约和命名管道接口。
4. 解决补丁冲突，并同步更新 `settings-schema.json` 与原生嵌入的同名文件、原生 IPC 控制器、前端字段与说明、迁移逻辑和 Windows 真实核心测试。
5. 给补丁使用新的唯一 `patchId`，更新核心 `hello.buildId`，再从干净官方 Tag 生成单一补丁文件。用 `git apply --check` 验证补丁可重放。
6. 更新 `build/core-manifest.json` 的 `coreTag`、`patch`、`patchId`。只有在数据契约不兼容时才提升 `contractVersion`。
7. 把源码提交到 GitHub，运行 `Build WindowTabs uTools plugin`。工作流必须先编译 Windows 核心，再用隔离设置文件测试，最后才生成市场目录。
8. 自动测试必须覆盖准确的请求编号、核心身份、全部设置字段、修改与回读、冲突拒绝、非法值拒绝、应用规则新增/删除、自定义主题新增/删除、工作区读写、独立设置路径和正常退出。
9. 下载同一次成功构建的 `dist/market` artifact。不要混用另一次构建的 exe、`current.json` 或设置字段表。
10. 可选：在 Windows uTools 中抽查应用规则、四边外观、颜色、操作习惯、快捷键、工作区捕获/编辑/恢复、开机启动、备份导入、暂停与停止、旧插件升级。未执行人工抽查不阻断发布；发现明确回归时应先修复并重跑自动测试。
11. 自动测试和 artifact 清单校验通过后，用该次成功构建的 artifact 市场目录替换本地 `dist/market`，并在 uTools 开发者工具选择该目录发布。
12. 市场目录只保留运行文件、`LICENSES/WindowTabs-MIT.txt` 和精简上游声明。完整源码树、完整构建输出、两个逐文件 SHA-256 清单、补丁、构建记录和 `source-manifest.json` 放在独立 audit artifact 中，与市场包一并提交审核。
13. CI 必须运行 `validate-audit-manifest.mjs audit-bundle dist/market`，交叉验证审核源码、构建输出、发行 helper、schema、MSBuild 参数和运行时证明后才能上传 artifacts。

## 自动发布门槛

`helper/current.json` 必须同时匹配版本、上游 Tag 和 commit、`patchId`、`buildId`、exe 的 `sha256`、`contractVersion`、`integrated-settings-v1`、字段表 `schemaSha256`，以及同一个 exe/字段表/构建身份的 `runtimeVerification`。任何一项不一致，`package-plugin.sh` 都会停止，现有 `dist/market` 不会被删除。

市场目录使用白名单，只包含插件页面、字段表、图标、preload、许可证、精简署名和一个经过验证的核心版本；构建说明、审计补丁、开发期 `mock.js`、测试、源码工作树和旧核心不得进入市场目录。

## 可直接交给 Codex 的更新 Prompt

> 请把此工作区的 WindowTabs uTools 插件同步到 GitHub 官方仓库 `standard-software/WindowTabs` 的最新正式版本。用户只通过 uTools 应用市场安装，不考虑以离线安装包分发，也不能要求用户另行安装 WindowTabs。请先读取 `WINDOWTABS-UPDATE-GUIDE.md`、`build/core-manifest.json` 和现有集成补丁；比较新旧官方 Tag，核对所有有效设置、默认值、应用规则、主题、快捷键、工作区、开机启动和数据格式。把 uTools 内置中文设置界面与原生 IPC 契约同步到新版，生成可在干净官方 Tag 上重放的新补丁，并更新唯一 patchId、核心 buildId、字段表、测试和文档。使用 GitHub Actions 的 Windows 环境编译；用隔离设置文件完成真实 exe 的设置读写、冲突、非法值、应用规则、主题、工作区和退出测试。自动测试通过后生成只含一个最新核心和必要资源的 `dist/market` artifact，并核对 exe SHA-256、schema SHA-256、运行时测试证明和清单完全一致。保留当前可用的 `dist/market`，直到新版通过全部自动测试；Windows uTools 人工抽查为可选项。完成后告诉我新版本、构建链接、验证结果和市场目录内容。

## 已知回归记录

0.2.2 曾因原生核心把字符串请求编号重复编码而出现 `REQUEST_TIMEOUT`。新核心必须原样回传编号类型和值，生产 preload 测试中的兼容计数必须为 0。连接成功只证明通信可用，不能代替设置修改与回读测试。

## ss_2026.12.03 集成核对

- 官方 Tag `ss_2026.12.03`，源码 commit `cb0e072d6768ede4b960dfe5b70686baf13f6c86`。
- 新增全局关闭全部标签按钮位置和 39 个颜色主题；颜色状态从 `Inactive` 改为 `Normal`。
- v18 补丁增加旧颜色别名与按钮颜色回滚兼容，设置根节点 `WindowTabsUtoolsButtonColors` 保留新按钮色。
- v18 Windows CI 验证了 11.24、11.29 升级、回滚与再次升级；运行证明对应核心 SHA-256 `8b685afa224b80318a1778cb12278c93051bd4f1b090cfda8897dd3c9b9fdabb`。

## ss_2026.12.05 集成核对

- 官方 Tag `ss_2026.12.05`，源码 commit `aad67d7993930b843cd07edc11db774108f46791`；从 12.03 起 34 个提交。
- 新增关闭按钮位置 `firstStart`/`firstEnd`，默认改为 `firstEnd`。关闭确认对话框现可筛选边和选中标签；新增从其他组链接一项或全部标签。
- 核心开始持久化颜色主题类型/名称，并在启动时应用主题当前颜色；删除当前自定义主题时转入 `Custom` 并保留颜色。集成 IPC 在颜色保存、主题重命名/删除及市场 UI 重启时同步 `SelectedColorTheme`、`SavedCustomColors` 与 `TabAppearance`。
- 上游重排新增 `CloseTabsDialog.fs`，优化侧边添加/关闭按钮间距及所选标签悬停颜色优先级，更新 39 个配色值与色板步骤。无额外设置字段，契约版本仍为 1；Named Pipe 协议维持 1。
- 新插件版本 1.0.8，集成补丁 `upstream-integrated-v23`。颜色读取兼容 TabAppearance 记录字段名，写入时保留原字段名，保证自定义主题颜色正确持久化。Windows 回归覆盖首次边位置、所选预设/用户主题持久化、删除已选自定义主题、升级和回滚。

## ss_2026.12.08 集成核对

- 官方 Tag `ss_2026.12.08`，源码 commit `32e2324cb9fef3b0752e7fd2b387547c43609a40`。
- 新增四边标签 `Start` / `Center` / `End` 排列、鼠标滚轮切换标签，以及每边起点和终点独立的关闭全部按钮；旧全局 `CloseAllTabsButtonPosition` 不再由上游读取。
- 设置契约提升为 2，字段表改为四边 `tabPlacement`、`closeAllButtonStart`、`closeAllButtonEnd` 和 `EnableWheelSwitchTab`。原生 IPC 读取有效排列并通过设置根节点触发上游的实时组与恢复快照迁移。
- 新插件版本 1.0.9，集成补丁 `upstream-integrated-v25`。Windows 回归覆盖真实核心字段读写、居中排列、四边按钮、11.24/11.29/12.05 升级、回滚与再次升级。
