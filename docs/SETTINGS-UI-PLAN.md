# WindowTabs 设置界面重构实施方案

基线为 ss_2026.12.28、契约 v3、插件 1.2。目标为八个一级入口、单一编辑位置、跨页共享草稿、可直接定位的搜索。本方案和参考模块尚未接入运行页面。纯导航重构保持字段 path、类型、IPC、备份格式与核心身份不变，不修改 dist/market。

## 1. 先建立可验证的导航

[分类表](../settings-navigation.js)已列出全部字段，直接用作实现输入。仓库根运行 `node docs/check-navigation.cjs`。当前共 165 项，164 项可编辑，RunAtStartup 保留且隐藏。计数用于核对本版本，后续按字段集合校验，不锁死数量。

| 一级入口 | 页面内组织 | 字段数 | 其他数据或操作 |
|---|---|---:|---|
| 应用管理 apps | 全部、已启用、未启用作为互斥筛选，自动分组独立筛选，可与名称搜索叠加 | 0 | applications、applicationUpdate、windowUpdate |
| 工作区 workspaces | 工作区卡片、捕获、编辑、恢复进度 | 0 | workspaces、workspaceCapture、workspaceUpdate、workspaceRestore、workspaceRestoreStatus |
| 标签外观 appearance | 布局、按钮、自动隐藏 | 90 | 四边选择器，模拟预览 |
| 主题配色 colors | 预设主题、我的主题、自定义配色 | 29 | 快照中的 presets、customThemes、selectedTheme 与 themesUpdate |
| 交互行为 behavior | 鼠标、预览、吸附、拖动与分离、标签操作 | 16 | 页内锚点 |
| 快捷键 shortcuts | 标签切换、标签操作、窗口吸附、数字快捷键 | 24 | 录入、冲突校验、清除 |
| 常规设置 general | 默认规则、任务栏、界面显示、备份与恢复、数据存储 | 5 | 现有导入导出、storageInfo、storageTransfer |
| 帮助与关于 help | 使用说明、诊断、版本与许可、卸载清理 | 0 | 复用连接操作、copyDiagnostics、prepareUninstall |

从原生 Programs、Appearance、ColorPage、Interaction、General、ShortcutKeys、Workspace、System 对照变化。将原生系统页的文件操作放在常规设置，排障放在帮助。未来功能按[更新指南](../WINDOWTABS-UPDATE-GUIDE.md)登记。

## 2. 文件和接口

1. `settings-navigation.js` 位于根目录。index.html 在 settings-model.js 后、renderer.js 前加载它。浏览器读 window.WindowTabsNavigation，Node 用 require。
2. pages 元组为 [id, 中文标题, 侧栏分组]。sections 每项含 page、id、label、edge、paths。用 Map 按 path 从 schema 获取字段定义，按 paths 顺序交给现有 fieldRow。索引键为 page/id/edge，edge 仅允许 null、Top、Left、Right、Bottom。绝不根据中文 label 或 schema 下标分派。保留 schema.page 供现有协议和校验使用。
3. renderer.js 将 navigation、settingsPage、render、loadPage、navigate 事件统一交给下表接口。拆出独立的页面渲染函数，复用 appsPage、workspacesPage、colorsPage 和 generalPage 中的操作。移除 homePage、usageMode、appearanceMode 以及按 f.group 默认顶部的过滤。清理旧文案和指向概览的链接。
4. settings-model.js 继续管理 Draft、快捷键与主题转换。搜索和路由是纯前端逻辑。preload.js 仅在实际指令映射需要时调整，禁止新增通用 IPC 透传。styles.css 按侧栏、内容、预览、保存栏分区。
5. 同一提交更新 package-plugin.sh 的复制列表、scripts/validate-market-dir.sh 的必需文件与白名单、.github/workflows/build-plugin.yml 的 push.paths 和测试步骤。检查开发预览与 tests/renderer-ui.cjs 的脚本加载顺序。只打包运行模块，文档和检查脚本留在仓库。

| 接口 | 行为契约 |
|---|---|
| buildIndex(schema, navigation) | 生成 byPath、byRoute 与搜索文档。重复、未知、未分配项开发期报错。运行时显示版本不匹配并禁止提交不完整草稿 |
| navigate({page, tab, edge, section, path}, source) | 校验路径，停止离开页面的轮询，设置路由，渲染，按需加载，展开并聚焦目标 |
| sectionsFor(route) | 仅取当前页及当前 tab 的分组，保留全局组和匹配 edge 的组。返回字段定义，禁止改写原始 schema |
| search(query) | 返回携带完整路由的字段或操作，隐藏项不索引。只跳转，不执行操作 |
| isDirty() | draft.changes().length > 0 或 schemeChoiceDirty，供保存、撤销、重连和导入共同使用 |

## 3. 导航与使用流程

- 主指令 windowtabs 首次进入 apps，显示可关闭的引导，提供“选择应用”“调整外观”。后续恢复有效的最后页面。windowtabs-settings 强制进入 general，优先于本地记忆，早到事件暂存到初始化完成。旧 home → apps，usage → behavior，colors 和 shortcuts 直接进入同名页面。无效路由回 apps。
- 可用时以 localStorage 的 windowtabs.ui.v1 存储 page、tab、edge 和引导关闭状态。只接受白名单值，读取失败回默认，不存搜索记录、进程名或路径。存储不可用时仅在本次会话记忆。
- 状态常驻侧栏，复用现有启停与重连操作。未连接、平台不支持、核心不匹配时显示原因与可用操作，帮助仍可访问，不从默认值构造可写草稿。离开 apps 停止自动刷新；请求携带递增序号，迟到响应不得覆盖当前页。恢复任务保留 jobId，离开时停轮询，返回后查询状态，不重复执行。
- 加载中显示进度，空列表提供明确下一步，失败保留搜索和编辑状态并提供重试。工作区恢复前提示只整理已打开窗口。删除、迁移和卸载清理沿用确认流程。

## 4. 页面细则与视觉规范

以 plugin.json 的 640px 高度为基线。侧栏宽 156px，品牌和状态在顶端，下方搜索，依序为窗口管理、个性化、操作，常规设置与帮助置底。侧栏和主内容独立滚动。标题 20px，正文 14px，辅助文字 12px，行高至少 44px，卡片间距 12px。使用本地 SVG、现有深浅色变量和文字状态。宽度不足 720px 时侧栏改抽屉，低于 560px 控件换行，预览可折叠。固定保存栏预留底部空间，聚焦项不被遮挡。

### 标签外观

| tab | 全局区 | 分边区 |
|---|---|---|
| layout 布局 | edges，至少保留一边 | position、size、spacing，间距默认折叠 |
| buttons 按钮 | tools、icons，只显示一次 | buttons，每边添加、起始关闭、末端关闭 |
| hide 自动隐藏 | visibility，全屏和移动时隐藏 | hide，隐藏方式和等待时间 |

全局区位于边缘选择器上方。顶部、左侧、右侧、底部只切换分边区，切边不改变 TabEdges。未启用边仍可预设并标注未启用。顶部有独立路径，底部文字方向使用 tabTextBottomInside，严格按表获取。仅 inherit=true 允许写 null，区分 null、false 和 0。无法确认继承结果时显示“自动（由核心决定）”。预览读取草稿，按方向、对齐、形状、尺寸、间距与颜色模拟，标明示意，超宽时缩放预览，不裁改保存值。

### 主题配色

presets 和 mine 用主题缩略图，custom 用 tabs、bar、add、close 四个矩阵。标签为五种状态 × 背景、文字、边框，栏色仅背景和边框，两类按钮各两种状态 × 三色。每格有可读标签、取色器和六位十六进制输入。浅深筛选若无原生标记，按普通标签背景亮度分组并注明按背景筛选。保留原主题名称，选中态同时用描边和勾选。

点击缩略图仅更新草稿和主题身份。同色异名仍能保存切换。旧主题缺色时不得把 undefined 转为黑色，沿用核心返回的有效值或明确提示不支持。修改颜色切为自定义，预设只允许另存。另存用当前草稿构造主题，明确“立即保存主题，应用仍需保存修改”。重命名、删除和排序使用 revision，成功同步身份和版本，失败保留草稿。涉及正在编辑的主题时先保存或撤销。

### 交互、快捷键与常规

预览三项固定相邻，关闭 EnableTabPreview 时禁用等待与尺寸并保留值。吸附动画、检测、留白、光标移动一起展示。显示关闭按钮归外观，关闭确认归交互。Ctrl/Alt 数字模式互斥，启用时显示派生键并保留自定义绑定，Backspace 清除，重复组合在冲突双方标记。默认启用规则旁链接应用管理。备份明确范围和应用规则例外。帮助页将卸载清理放在底部独立区域。

## 5. 搜索和保存

1. Ctrl+K 或搜索按钮打开本地搜索，录制快捷键、中文输入法组合输入和模态对话框期间不拦截。索引中文标题、分组、边缘、label、path、别名，以及备份、工作区等非字段入口。示例别名为贴边/分屏 → 吸附，缩略图 → 预览，暗黑 → 深色，滚动 → 滚轮，导出 → 备份。
2. 去首尾空格并统一大小写，按精确名称、前缀、包含、别名排序，同分按导航顺序。结果带页面、分组、边缘。上下键选择，Enter 跳转，Esc 返回原焦点。展开折叠区后按 fieldRow 的 field- 加 path 中句点换短横线定位，滚动居中并短暂高亮。禁用控件聚焦说明或父开关。无结果提供清空按钮。
3. 所有设置页共用一个 Draft。切页、搜索、预览不写入核心。保存前 validate，提交 settingsApply 的 changes 和 themeSelection，成功用回读快照 reset。撤销同时还原主题身份、深色模式和预览。冲突保留草稿，展示冲突字段并允许重新加载或基于最新快照重新编辑，禁止静默覆盖。
4. 应用规则、工作区操作、主题库管理与存储迁移标注立即生效。操作会替换快照或中断核心时先处理未保存修改。导出只含已保存值。恢复默认作为后续增强，仅重置明确有默认值的当前分组，预览差异后写入草稿，继承与恢复默认分开。

## 6. 开发顺序与验收

| 批次 | 提交内容 | 通过条件 |
|---|---|---|
| A | 分类模块、八页路由、状态栏、打包清单 | 两条 uTools 指令、旧路由、断线帮助和页面记忆正确，所有可编辑字段各有一个入口 |
| B | 外观分边、颜色矩阵、交互和快捷键 | 四边不串值，切页不丢草稿，禁用再启用保留值，主题切换可撤销 |
| C | 全局搜索、预览、窄屏和键盘操作 | 搜“左侧间距”展开左侧高级组，搜“预览”找到三项，搜“吸附”可区分按钮、动作、键位；搜索不触发写操作 |
| D | 回归、构建和交付 | 下述自动化与 Windows 结果逐项记录，产物只含运行资源 |

- 分类检查加入 Validate JavaScript。保留漏项、重复、已删除字段负例。补充 UI 遍历测试，按 tab 和 edge 遍历，使用路由集合去重全局控件，核对每个目标可聚焦、隐藏项无法搜索、操作页不为空。搜索需补“间距”组名和边缘组合词匹配。
- 用 Node 20 和 jsdom 22 执行 `node tests/renderer-ui.cjs`，先替换旧首页、旧二级菜单断言，覆盖连接失败、异步切页、同色异名、撤销、导入冲突与保存失败。同步检查 tests/smoke-test.mjs 中的旧页面文案。保留 settings-model、存储、生命周期、IPC 和参数测试。
- Windows 上验证实际快捷键、滚动与焦点、浅深色、备份导入、工作区、生产目录联调。旧核心升级、回滚、再次升级需核对旧标签色 123456 和新增按钮色 135790。既有颜色警告单独跟踪，未恢复严格断言前不得宣称颜色兼容通过。
- 最后运行 `bash scripts/validate-market-dir.sh dist/market`，从产物启动并验证导航模块加载。交付记录包含版本、字段差异、路由、测试结果、未测项和已知风险。
