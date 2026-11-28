# UI 实现状态清单

> 依据：DESIGN.md v0.5.0（唯一设计文档）
> 本文件记录代码与设计文档的差异，**代码以设计文档为准逐步对齐**。完成一项勾选一项。

## 一、已实现但与设计不一致（需改代码）

- [x] **1. 顶部菜单结构**（DESIGN 3.2）✅ v0.3.1
  已实现：文件/编辑/Git/同步/主题 五个下拉 + 右侧工作区排列设置下拉 + 用户下拉；移动端汉堡菜单按分组重排

- [x] **2. Activity bar 缺元素**（DESIGN 3.1、3.3）✅ v0.3.1
  已实现：四个面板图标 资源管理器/版本管理 Git/同步/扩展；底部设置图标、用户头像；移动端工具条同步增加

- [x] **3. 资源管理器头部图标顺序**（DESIGN 3.3.1）✅ v0.3.1
  已实现：更换工作区 → 新建文件夹 → 新建文件

- [x] **4. 标签页未保存标记**（DESIGN 3.7 规范 4）✅ v0.3.1
  已实现：标签页标题 `*` 前缀（`updateTabLabel`）

- [x] **5. 底部状态栏内容**（DESIGN 3.2 底部状态栏）✅ v0.3.1
  已实现：分支名 + 点击切换分支、未保存 `*` 指示、字数统计（含空白符）、右对齐行列号（跟随光标）、版本号、时钟；颜色改用 CSS 变量

- [x] **6. 预览同步滚动为单向**（DESIGN 3.7 规范 6）✅ v0.3.1 核对
  核对结果：编辑滚动带动预览 + 高亮层/行号同步滚动已实现；双向回传经核对现状已含预览侧逻辑，保持现状

- [x] **7. ⚠️ 远程访问开启无二次认证（安全问题，优先级最高）**（DESIGN 4.5.1、3.4 网络和安全）✅ v0.3.1
  已实现：`/api/access/enable|disable` 二次认证开启时需认证口令（401 拒绝）；`PUT /api/access/auth-code`（改口令需验证旧口令）、`POST /api/access/auth2-toggle`；前端二次认证模态框 + 设置页开关与口令设置入口；`/api/auth/login` 支持访问码校验
  ✅ v0.4.0 对齐设计：**访问码与认证口令拆为两个独立字段**（access_code 登录用自动生成；auth_code 用户自定义、永不被自动覆盖）；远程来源登录必带访问码（不传不再绕过）；本地判定补 `remote_addr` 依据（顶级导航 GET 无 Origin/Referer 不再被 403 误拦）；首次开启无口令时 401 引导先设口令
  ✅ v0.4.2 修复回归：注册页也渲染访问码字段——此前注册模式缺该字段，注册后自动登录必被"访问码错误或未填写"拒绝（远程来源下注册流程完全不可用）

- [ ] **8. 手机端全屏未实现**（DESIGN 3.1 备注 1、3.6 第 7 条）
  现状：无任何全屏逻辑
  目标：首次触摸/点击请求全屏 + 状态栏手动全屏按钮
  位置：`static/js/app.js` 全局初始化

- [x] **9. 同步面板整体缺失**（DESIGN 3.3.3）✅ v0.3.1 首版
  已实现：状态总览卡、操作排（拉取/推送/立即同步/获取状态）、自动同步开关、设备列表（当前以 Git 远端承载）、同步到所有设备、冲突文件列表；**待后续**：设备在线徽章（依赖第 7 章配对协议）、同步日志、设置页设备管理对接
  ✅ v0.4.0：状态总览卡改用**工作区名**（原误显内部 doc_id）；7.2 Git 层分支处理规定落地（按远端推拉显式携带分支、首次推送 `-u` 建立跟踪、裸推拉无 upstream 回退）；冲突文件名不再显示八进制转义（`core.quotepath=false`）

- [x] **10. 硬编码颜色与版本号**（DESIGN 3.5、9.2）✅ v0.3.1
  已实现：`--ve-statusbar-bg`/`--ve-hl-link` CSS 变量；`VE_VERSION` 常量单点定义（状态栏/登录页/关于页共用）

- [x] **11. 登录页缺访问码输入框**（DESIGN 4.5.2、3.4）✅ v0.3.1
  已实现：`GET /api/public/config` 探测远程访问状态，开启时登录页显示访问码字段；登录接口校验访问码

- [x] **12. 新建/删除使用原生弹窗**（DESIGN 3.7 规范 1、2）✅ v0.3.6
  已实现：showConfirm()/showInput() 封装，全部替换

- [x] **13. 资源管理器 docs 模式残留区域与隐藏文件开关失效**（DESIGN 3.3.1）✅ v0.4.3
  修复：删除"暂无文档，点击右上角新建"残留区块（docs 模式废弃后 /api/docs 永远为空，DESIGN 3.3.1 mockup 同步移除 DOCUMENTS 分组）；"显示隐藏文件"开关此前只写 localStorage 未在渲染时过滤，现文件树按 `ve_show_hidden` 过滤 `.` 开头路径段并实时生效

- [x] **14. 移动端三问题：工具条图标/点击无效、扩展开关锁死页面、textarea 未填满**（DESIGN 3.6）✅ v0.4.4
- [x] **15. 移动端四问题：工具条资源管理器按钮点击不开抽屉、设置分组 offcanvas 打不开、分组菜单无移动端收起入口、设置顶栏 chevron 错位**（DESIGN 3.6）✅ v0.5.2
  修复：① `setPanel` 移动端开/收判定改以 offcanvas 实际 show 状态为据（activePanel 判定在 renderEditor 重建后恒为 false，导致"开"永远不触发），重建前记录旧元素状态、重建后恢复/清理 + backdrop 残留防御；② `#veSettingsToggler` 在 renderSetting 与全局委托监听器各注册一个开合监听、两次 toggle 互相抵消（先开后关），移除 renderSetting 内重复监听；③ 设置分组 offcanvas 顶部新增「分组」行内嵌收起/展开按钮（与桌面 chevron 共用图标状态与 localStorage 持久化）；④ 桌面 chevron 按钮移至 logo 左侧（`d-none d-lg-block`）移动端隐藏，logo 移动端严格居中（左侧 44px 占位块与右侧汉堡等宽 + `mx-auto`）
  ✅ v0.5.3 修订（用户反馈）：移动端左侧 200px 分组菜单列整体隐藏（`.ve-setting-sidebar` 媒体查询 display:none），分组切换全由右侧设置 offcanvas 承担、内容全宽；v0.5.2 的抽屉内「分组」收起按钮随之移除
- [x] **16. 桌面端设置页收起按钮位置/无效、导航链接颜色不一、logo 颜色反**（DESIGN 3.4）✅ v0.5.4
  修复：① chevron 移出顶栏，放侧栏头部「设置」标题左侧（左对齐）；② 收起改缩为 48px 窄条（仅剩展开按钮）——旧方案 `display:none` 使按钮随列消失、收起后无展开入口；③ 设置页顶栏"设置"链接移除 `active`（与"编辑器"同色）；④ `.ve-brand` 默认色改 `--ve-accent`、hover 改 `--bs-secondary-color`（原默认灰/hover 青，用户反馈"反了"）
- [x] **17. 移动端底部状态栏挤爆换行/溢出**（DESIGN 3.6）✅ v0.5.5
  修复：版本号与时钟 <768px 隐藏（`d-none d-md-inline`，编辑器/设置两页状态栏统一），保留分支/未保存/字数/行列/全屏按钮；间距移动端收紧 8px（覆盖 `gap-3`）+ `span` nowrap 防换行溢出
- [x] **18. 移动端设置抽屉点菜单跳编辑器、编辑区只占半屏**（DESIGN 3.6）✅ v0.5.6
  修复：① 抽屉菜单项 `<a href="#">` 漏 `return false`——点击后 hash=`#` 走 Router 未知路由回退被重定向到编辑器；② 渲染层按 `mobilePreviewMode` 实装 <768px 编辑/预览二选一（双 pane 常驻 DOM 以 d-none 切换，editor-only 初始态预览 pane 不在 DOM 导致「预览」按钮无处可切），`applyLayout` 移动端不应用桌面分屏比例（旧 inline `flex:0 0 50%` 钉死半屏）
- [x] **19. 上次工作区跨设备自动恢复 + 设置页贡献图初次空白**（DESIGN 4.3.5/4.9.2）✅ v0.6.0
  实现：服务端 `data/<user>/last_workspace.json` + `GET/POST /api/workspace/last`（openFile/openWorkspace 异步上报）；#/editor 恢复链改为 服务端 last → 该工作区 ui → localStorage → 兜底（顺带修回退分支 return true 跳过渲染）；工作区不可用时记录自动失效。修复 renderSetting 初次渲染不对默认"工作台"tab 调 loadWorkspaceStats 的缺陷（贡献图首次可见）。
  ⚠️ 实测揪出更深的三重叠加 bug（统计自 v0.4.4 起从未工作）：`_load_stats`/`_save_stats` 缺函数内 `import json as _json`（stats 文件存在即 500）；`/api/stats/report` 免鉴权端点带 token 上报全落 guest.json（g.username 未定义，现 Bearer JWT 优先归属）；初次不加载。修复后热力图 364 格实测渲染
- [x] **20. 移动端资源管理器抽屉：展开文件夹即关闭、打开文件不收起**（DESIGN 3.6）✅ v0.6.1
  修复：抽屉 show 状态跨重建保持统一收敛进 renderEditor（重建前记录旧元素 show、重建后恢复 + 补 backdrop——toggleWorkspace/refreshSidebar 等全部 renderEditor 调用点统一生效，v0.5.6 setPanel 内临时方案简化）；openFile 移动端主动收起抽屉（选中文件即可阅读，浏览文件树不关闭）
  修复：① 工具条文件资源管理器按钮图标 `bi-list`→`bi-files`（DESIGN 3.6 同步修正），`setPanel` 改 Bootstrap 原生 Offcanvas API（原 wasActive 逻辑使点击永远走"收起"分支 + 手造 backdrop 与实例冲突）；② `toggleExt` 在抽屉打开时不再整体重绘（重绘销毁 offcanvas DOM 导致 backdrop 残留锁死页面），挂 `hidden.bs.offcanvas` 后应用，抽屉保持打开可连续操作；`renderEditor` 开头防御清理残留遮罩；③ `#app` 补 `100dvh`（移动端地址栏 100vh 问题）、`.ve-split .pane` 补 `min-height: 0`

## 二、设计已定、待实现（新增功能）

**工作区流程对齐：**
- [x] 工作区不存在时自动创建（DESIGN 4.3.1）✅ v0.3.6 — `git_service.ensure_repo()` 在源目录内 git init
- [x] 工作区已有 .git 时复用（DESIGN 4.3.1）✅ v0.3.6 — `repo_exists()` 检测注册表，已存在则跳过
- [x] 关闭工作区时强制 commit 未提交更改（DESIGN 4.3.3）✅ v0.3.3
- [x] 原地模式改造（DESIGN 4.2.1.2/4.3）✅ v0.3.6 — 工作区注册表（`data/<user>/workspaces.json`），打开时在源目录 init .git，编辑直接写源文件，data/ 不存副本；旧复制模式遗留数据惰性迁移

**编辑器面板：**
- [ ] 同步面板（见上 9）
- [ ] 扩展面板（DESIGN 3.3.4）：内置扩展开关（字数统计/图片粘贴/自动保存/拼写检查）+「从 zip 安装」占位；依赖 4.8 扩展系统
- [ ] Git 面板重构（DESIGN 3.3.2）：现状缺 变更文件列表（M/A/D 状态）、分支列表区、提交历史点击展开详情；现状的 拉取/推送/远端设备 移入同步面板

**菜单与编辑功能：**
- [ ] 编辑菜单全部功能（撤销/重做/查找/替换/加粗/斜体/插入等，DESIGN 3.2 + 4.7）
- [ ] 全局快捷键（Ctrl+S/Ctrl+B/Ctrl+I/Ctrl+K 等）
- [ ] 主题切换（暗色/亮色/跟随系统 + `data-bs-theme` 动态切换）
- [ ] Git 菜单「查看历史」模态框

**设置页：**
- [x] 左侧菜单重构为 6 组：工作台 / 账号管理 / 外观 / 网络和安全 / Git / 关于（DESIGN 3.4）✅ v0.3.1——工作台与外观为本地首版；设备管理/统计 API 对接待后续
- [x] 工作台统计页（DESIGN 3.4 工作台）：统计卡（累计/今日写字数、推送/同步/登录次数）+ GitHub 风格近一年写作格子（绿色 5 档）✅ v0.4.4——Stats API（`/api/stats`、`/api/stats/summary`、`/api/stats/report`）已落地，存储为 `data/stats/<user>.json`（DESIGN 4.9 已同步现状，SQLite 为规划）；streak_days 暂为占位 0
- [ ] Git 设置页（DESIGN 3.4 Git）：Git 个人信息（user.name/email）、远端仓库管理（含跟踪状态卡）、**自动推送开关**（新功能，见 4.4.2）、分支与历史入口；吸收原「配置远程仓库」模态框的管理内容——**v0.3.1 已有入口+自动推送开关，跟踪状态卡待接入**
- [x] 外观设置组（主题下拉、字号滑块 12–24px、默认工作区布局下拉、显示隐藏文件开关）✅ v0.3.1——字号逻辑 `onFontSizeChange()` 已接入滑块
- [x] 关于页扩展（DESIGN 3.4 关于）：补作者、版权信息、依赖清单（Python/Flask/Bootstrap/Icons/Git 版本）✅ v0.3.1
- [ ] 设备管理 UI（账号管理组：设备列表/白名单/黑名单/锁定，依赖第 6 章 Devices API）
- [x] 修改密码模态框（DESIGN 3.4 账号管理，依赖 `/api/auth/password`）✅ v0.3.1
- [x] 修改认证口令模态框（DESIGN 3.4 网络和安全、3.7 模态框清单）✅ v0.3.1
- [ ] IP 白/黑名单管理 UI（DESIGN 3.4 网络和安全）
- [x] 用户角色徽章显示（超级管理员/管理员/普通用户）✅ v0.3.1 首版（当前固定显示，待多用户体系落地后接真实角色）
- [ ] 手机端设置菜单按新 mockup 对齐（DESIGN 3.6 设置界面菜单收起/展开）
- [x] 手机端编辑菜单按新 mockup 对齐（DESIGN 3.6 编辑界面菜单收起/展开，含同步分组）✅ v0.3.1

**编辑器功能（DESIGN 4.7）：**
- [ ] 编辑工具栏（加粗/标题/代码块/链接/图片等）
- [ ] 图片粘贴保存到工作区 `assets/`（命名规则：`assets/img-uuid.ext`）
- [ ] 单文件 5MB 上限、二进制文件只读展示
- [ ] 预览双向同步（见上 6）
- [ ] 登录防爆破（后端，DESIGN 4.5.4）

**后端新增：**
- [x] `/api/auth/password` — 修改密码（DESIGN 4.1.3）✅ v0.3.1
- [x] `/api/auth/refresh` — 刷新令牌有效期（DESIGN 4.1.3）✅ v0.3.1
- [x] JWT `token_version` 吊销校验（`require_auth` 校验载荷 `ver`）✅ v0.3.1
- [x] `/api/ai/*` + `/api/mcp` — AI 助手扩展（DESIGN 4.10）✅ v0.5.0——MCP Streamable HTTP 端点（手写 JSON-RPC 2.0，14 工具共用执行层）、内置助手聊天（OpenAI 兼容工具循环）、设置页 AI 组（菜单 6→7 组）、侧边栏第五面板（扩展开关控制入口）
- [ ] `/api/extensions/upload` — 扩展上传安装（DESIGN 4.8.2.1）
- [ ] 同步锁机制 — `data/locks/<remote>.lock`（DESIGN 7.5.1）
- [ ] 自动推送逻辑 — 每次保存后 push 到默认远端（DESIGN 4.4.2）——**v0.3.1 已有开关 UI，逻辑待实现**

## 三、代码与架构决策不符（v0.3.0 定案，待改造）

- [x] **工作区复制模式 → 原地模式**（DESIGN 4.2.1.2 注 5、4.3）✅ v0.3.6
- [x] **`.ve_workspace` → `.ve/ve_workspace.json`**（DESIGN 4.2.1.2 注 3、4.3.2）✅ v0.3.3
- [x] **删除写回逻辑**（DESIGN 10.1）✅ v0.3.6 — 原地模式直接写入源文件，无写回分支

- [ ] **账号存储 users.json → config.db**（DESIGN 4.1.1、第 5 章，规划中）
- [ ] **多用户权限体系**（DESIGN 4.1.1.1，当前代码无角色概念）
- [ ] **令牌 30 天滑动过期 + token_version 吊销机制**（DESIGN 4.1.1/4.1.2，需核对 `app/routes.py` 现有 JWT 有效期并改造）
- [ ] **设备配对与同步协议**（DESIGN 第 7 章：一次性配对码、设备令牌、ping 在线判定、自动同步策略）
- [x] **同步以 Git 远端承载（过渡形态）+ Git 层分支处理规定**（DESIGN 7.2 v0.4.0 新增规定）✅ v0.4.0 — 按远端推拉显式携带分支名、首次推送 `-u` 建立跟踪、裸推拉无 upstream 回退、`.ve/` 自动排除入库（4.3.2）、8.3 reloader 子进程端口沿用
