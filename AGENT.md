# AGENT.md — VanillaEditor 项目开发规范

## 项目概况

**VanillaEditor** 是一款分布式多用户离线 Markdown 编辑器。部署在用户自己的服务器/设备上，数据完全存储在本地，通过 Git 协议实现设备间端到端同步，无需任何第三方服务器或云服务。

**核心特性：**
- 完全离线可用，无网络时正常编辑
- 端到端同步：多台 VE 设备间通过 Git 直接互相同步（复用 VE 自身 HTTP API，见 DESIGN 第 7 章）
- 版本管理：每次编辑自动记录 Git 提交，随时回溯历史版本
- 原地工作区：直接在服务器授权目录内工作（原地初始化 `.git`，不复制数据）
- 多用户权限体系：超级管理员 / 管理员 / 普通用户三级权限，工作区相互隔离
- 认证：JWT 令牌 30 天滑动过期，token_version 吊销机制

> **设计以 [DESIGN.md](./DESIGN.md) 为唯一准绳；实现进度与设计差异记录在 [UI_STATUS.md](./UI_STATUS.md)，改代码前先看它。**

**技术栈：**
| 层 | 技术 |
|----|------|
| 后端 | Python 3.10+、Flask 3.0 |
| 前端 | 原生 JS，hash 路由，无构建步骤 |
| UI | Bootstrap 5.3.3 + Bootstrap Icons（静态本地） |
| 版本控制 | Git（subprocess 调用 CLI） |
| 认证 | bcrypt + JWT |

---

## 更新日志

### v0.6.1 — 2026-11-28

**fix:** 移动端资源管理器抽屉两问题（用户反馈）——展开文件夹后抽屉自动关闭（抽屉 show 状态跨重建保持统一收敛进 renderEditor，替代 v0.5.6 setPanel 内临时方案）；打开文件后抽屉自动收起（openFile 移动端主动收起，浏览文件树不关闭）

### v0.6.0 — 2026-11-28

**feat:** 上次工作区跨设备自动恢复（DESIGN 4.3.5）——服务端 per-user last_workspace.json + GET/POST /api/workspace/last，openFile/openWorkspace 异步上报，进编辑器自动定位上次工作区并恢复 tabs/滚动（.ve 服务器一份跨设备共享）；顺带修 #/editor localStorage 回退 return true 提前退出跳过渲染的旧 bug
**fix:** 写作统计自 v0.4.4 起从未工作（三重叠加：_load_stats/_save_stats 缺函数内 import 致 stats 文件存在即 500；report 免鉴权端点 g.username 未定义致带 token 上报全落 guest.json；renderSetting 初次渲染不对默认工作台 tab 触发加载）——现 JWT 优先归属 + import 修复 + 初次加载，热力图实测 364 格渲染

### v0.5.6 — 2026-11-28

**fix:** 移动端两问题——设置抽屉点菜单跳回编辑器（`href="#"` 漏 return false，hash 落到未知路由被重定向）；编辑区只占半屏（渲染层未应用 mobilePreviewMode 二选一 + applyLayout 无条件应用桌面分屏比例钉死 50%，现移动端双 pane 常驻 d-none 切换、不应用分屏比例）

### v0.5.5 — 2026-11-28

**fix:** 移动端底部状态栏挤爆换行/溢出（用户反馈）——版本号与时钟 <768px 隐藏，保留分支/未保存/字数/行列/全屏，间距收紧 8px + nowrap 防溢出

### v0.5.4 — 2026-11-28

**fix:** 桌面端设置页三条（用户反馈）——顶栏收起按钮移入侧栏头部（"设置"标题左侧左对齐）、收起改缩为 48px 窄条（修复收起后无展开入口）、顶栏"编辑器/设置"链接颜色统一（去 active）；logo 默认/hover 颜色对调（默认强调色）

### v0.5.3 — 2026-11-28

**chore:** 移动端设置页隐藏左侧 200px 分组菜单列（v0.5.2 用户反馈修订）——分组切换全部由右侧设置 offcanvas 承担、内容卡片全宽；移除临时加的抽屉内「分组」收起按钮（`veSettingSidebarToggleMobile`）；桌面端左列 + chevron 不变

### v0.5.2 — 2026-11-27

**fix:** 移动端四问题——工具条资源管理器按钮首次点击不打开抽屉（setPanel 改以 offcanvas 实际 show 状态判定开/收，重建后恢复/清理）；设置分组 offcanvas 打不开（#veSettingsToggler 双重监听先开后关，去重至全局委托）；分组菜单无移动端收起入口（分组 offcanvas 顶部加收起/展开行，与桌面 chevron 共用状态）；顶栏 chevron 错位（桌面移 logo 左侧 d-lg-block，移动端隐藏，logo 严格居中）

### v0.5.1 — 2026-11-21

**fix:** 中文工作区 git 输出 GBK 解码崩溃——`_git()` 显式 `encoding="utf-8", errors="replace"` + stdout/stderr None 防御（Windows text=True 默认 GBK，quotepath=false 后 git 输出 UTF-8 中文字节，解码炸线程致 status/history/sync 全 500）；DESIGN 11.2 坑点表记录

### v0.5.0 — 2026-11-21

**feat:** AI 助手扩展（DESIGN 4.10）——一个工具执行层、两个 AI 入口：MCP 服务器（`/api/mcp` 手写 Streamable HTTP JSON-RPC、14 工具、独立长效访问令牌，外部 AI 客户端接入）+ 内置 AI 助手（侧边栏聊天面板、OpenAI 兼容、后端工具循环上限 8 轮、工具轨迹折叠、复制/插入/替换选区）+ 设置页 AI 组（菜单 6→7 组，API 配置 + MCP 管理）；`GitService.diff_worktree` 补未提交 diff 缺口；顺带补齐 v0.4.4 遗留文档（DESIGN 8.11 SMB 备份、4.9.3 ESP-32、Stats 已实现口径修正）

### v0.4.4 — 2026-11-15

**fix:** 移动端三问题——扩展开关后 offcanvas backdrop 残留锁死页面（抽屉打开时延迟重绘+防御清理）、工具条资源管理器按钮图标与点击无效（setPanel 改原生 Offcanvas API）、textarea 未填满（100dvh + pane min-height:0）

### v0.4.3 — 2026-11-15

**fix:** 资源管理器清理——移除 docs 模式残留"暂无文档"区块（DESIGN 3.3.1 mockup 同步）；修复"显示隐藏文件"开关无效（渲染层补过滤逻辑）

### v0.4.2 — 2026-11-15

**fix:** 远程来源注册流程回归修复——注册页渲染访问码字段（v0.4.1 起注册后自动登录被访问码校验拒绝）

### v0.4.1 — 2026-11-14

**feat:** 生产就绪物料——deploy/ 一键部署（最小侵入：探测式、文件只进部署目录、用户级 systemd/crontab、SSH 凭据不落盘）+ 部署手册；JWT_SECRET 默认值警告与 VE_REQUIRE_SECRET=1 强制检查（DESIGN 8.4）；requirements 含 gunicorn/waitress

**chore:** DESIGN 8 章编号修正；.gitattributes 强制 .sh 为 LF

### v0.4.0 — 2026-11-14

**feat:** 访问码与二次认证口令拆分（DESIGN 4.5.1 对齐）：access_code 登录用自动生成、auth_code 用户自定义独立存储，开启远程访问不再覆盖口令；远程来源登录访问码必填；本地判定补 remote_addr（修复默认配置浏览器无法首次打开的 403 误拦）

**fix:** 双实例实测问题批量修复——同步按远端推拉显式带分支+首次推送 -u（DESIGN 7.2）、.ve/ 不入库并自动迁移（DESIGN 4.3.2）、quotepath 中文文件名、reloader 子进程端口沿用（DESIGN 8.3）、同步面板显示工作区名、恢复不再误显未保存、局域网 IP 改 UDP 路由探测、首次提交 init: 前缀、/access/* 401 不再登出

### v0.3.7 — 2026-11-06

**feat:** 编辑器右键自定义菜单（剪切/复制/粘贴/撤销/重做），隐藏浏览器默认菜单；修复布局切换仅预览区不生效

### v0.3.6 — 2026-11-05

**feat:** 原地工作区（DESIGN 4.3）：工作区注册表替代 data/ 副本模式，源目录直接 init .git；模态框替代原生 prompt/confirm（危险操作红色警示）；手机端全屏（首次触摸自动请求 + 状态栏按钮）

### v0.3.5 — 2026-11-05

**feat:** 默认端口 5000 → 58446；端口被占用时自动回退随机高位端口（显式设置 PORT 则报错不回退），见 DESIGN 8.3

### v0.3.4 — 2026-11-05

**feat:** 远程访问关闭时仅允许本地来源请求（其他 403）；AGENT.md 确立"审查 → 设计文档 → 代码"工作流规范

### v0.3.3 — 2026-11-05

**feat:** 本地访问登录页不要求访问码；工作区状态每 30s 自动保存到 `.ve/ve_workspace.json`；旧 `.ve_workspace` 自动迁移

### v0.3.1 — 2026-11-04

**feat:** 按 DESIGN.md v0.3.0 首批对齐：远程访问二次认证、JWT token_version 吊销、五菜单 + Activity bar 四面板、同步/扩展面板、设置页 6 组、状态栏完善

### v0.3.0 — 2026-11-03

**docs:** 设计文档重构（仅文档，无代码变更）
- DESIGN.md 定稿 v0.3.0 四项架构决策：原地工作区、令牌 30 天滑动过期、全面多用户、设备同步复用 VE 自身 HTTP API
- 补全 UI 设计：菜单栏明细、编辑器侧边栏四面板（资源管理器/Git/同步/扩展）、设置页逐项设计、视觉 token、移动端菜单收起/展开、弹窗与交互规范
- 远程访问二次认证设计：默认开启、可关闭、用户自定义认证口令
- 新增 UI_STATUS.md 跟踪代码与设计差异（12 处不一致 + 待实现 + 架构跟进）

### v0.2.2 — 2026-11-01

**fix:** 隐藏预览后编辑区宽度不占满父容器的问题

### v0.2.1 — 2026-10-31

**fix:** 标签页状态持久化、预览分割条、未保存标记等问题

### v0.2.0 — 2026-10-18

**feat:** 完善同步功能
- Git 面板新增同步状态总览（分支、跟踪远端、领先/落后提交数、同步徽章）
- 支持按远端单独推送/拉取，新增"获取远端状态"操作
- 冲突检测：列出未合并文件并高亮警告
- "保存并同步"一键完成 保存→拉取→推送→刷新
- 设置页网络与安全新增同步状态摘要与快捷操作
- 每 10 秒自动刷新同步状态，窗口聚焦时立即刷新

**fix:** 修复远端列表始终为空
- `loadGitData` 误用 POST 请求列表远端（应为 GET）
- GET `/sync/remote` 未读取 query 参数，导致始终返回空列表

**fix:** 同步错误提示友好化
- 新增 `cleanGitError` 翻译常见 Git 错误（non-fast-forward、无关历史、连接失败等）
- 推送前自动保存未提交的本地改动

---

### v0.1.3 — 2026-10-18

**feat:** 编辑器体验优化
- 行号显示（编辑器左侧 44px 行号栏，同步滚动）
- Markdown 语法高亮（行首标记蓝色着色）
- 多标签页支持（打开/关闭/切换，未保存状态同步）

**fix:** 修复光标对齐、回车键失效、中文输入法冲突、预览面板折叠、工作区按钮样式等问题

---

### v0.1.2 — 2026-10-17

**feat:** 添加远程访问控制功能
- 设置页新增"网络与安全"分类，包含远程访问开关
- 开启后生成唯一访问码，局域网内其他设备可通过地址+访问码登录
- 支持查看本机局域网IP和访问URL
- 关闭后自动清除访问码，其他设备无法连接

**fix:** 修复Logo颜色显示问题
- 默认状态改为次要文字色，hover时变为accent颜色
- 与Bootstrap暗色主题保持一致

**fix:** 工作区按钮样式统一
- 按钮样式与旁边新建文件/文件夹按钮保持一致
- 修正按钮描述文案

---

### v0.1.1 — 2026-10-17

**feat:** 添加 Markdown 语法高亮
- 编辑器文本框内实时显示语法高亮（标题颜色、加粗、斜体、链接、代码块等）
- 采用 overlay 方案：透明 textarea + 背后 `<pre>` 高亮层，滚动自动同步
- 高亮逻辑复用内置 Markdown 解析函数，无需额外依赖

**feat:** 移动端预览切换
- 新增预览/编辑切换按钮（<768px 显示），点击可替换编辑器为预览面板或恢复编辑
- 状态持久化到 localStorage，刷新后保持上次选择

**fix:** 侧边栏 offcanvas 崩溃
- 修复移动端关闭侧边栏后再次点击按钮报错 `can't access property "backdrop"`
- 移除 Bootstrap data-bs-* 属性，改用原生事件委托控制 offcanvas 开闭

**fix:** 移动端菜单栏展开方向错误
- 将菜单 offcanvas 从 `offcanvas-end`（右侧）改为 `offcanvas-start`（左侧）
- 修复设置页 navbar 在小屏时布局异常问题

**feat:** 添加工作区功能
- 后端新增 `/api/workspaces` 系列接口：打开/关闭/扫描本地目录
- 工作区内容复制到 git 仓库管理，编辑保存时同步写回源目录
- 文件面板新增"打开工作区"按钮，支持路径输入与文件预览

**feat:** 设置页重构
- 左侧垂直菜单导航，包含：账号管理、网络与安全、版本管理与同步、关于
- 右侧内容区根据选中菜单动态切换，样式统一

**feat:** 工作区选择器重构
- 由手动输入路径改为服务器目录浏览器，显示服务器文件系统
- 支持"默认工作区"、"上级"、"下级"、"历史"四向导航
- 路径输入框与目录树双向联动

**fix:** 删除移动端侧边栏自动展开按钮 `veSidebarToggler`
- 工作区在侧边栏单独分区显示，可一键关闭

---

## 提交规范

**每次完成任何代码修改后，必须执行完整的工作流：记录日志 → 提交 → 推送。**

### 开发工作流规范

**收到用户问题时，必须按以下顺序执行：**
1. **审查判断** — 先分析问题根因、评估可行性，确认方案合理后再动手
2. **更新设计文档** — 将决策写入 DESIGN.md（必要时同步 UI_STATUS.md），明确改动范围
3. **修改代码** — 按设计文档实施，完成后验证语法和 API 测试
4. **提交推送** — 更新 CHANGELOG.md → 统一版本号 → `git commit` → `git push`

**严禁跳过设计文档直接改代码。**

### 工作流步骤

```bash
# 1. 更新 CHANGELOG.md（在 "## [Unreleased]" 下方添加新版本条目）
#    版本号规则：根据变更幅度递增
#    - fix: bug修复        → 补丁版本 v0.1.x+1
#    - feat: 新功能        → 次版本 v0.x+1.0
#    - breaking: 破坏性变更 → 主版本 vX+1.0.0
#
# 2. 统一更新所有文件中的版本号
#    - static/js/app.js     状态栏 "VanillaEditor vX.Y.Z"
#    - DESIGN.md            封面版本号
#    - CHANGELOG.md         新增版本条目（如上一步所述）
#    - AGENT.md             更新日志末尾追加新版本摘要
#
# 3. 提交所有变更
git add .
git commit -m "docs: bump version to v0.1.3, add changelog entry"
#
# 4. 推送到远程
git push
```

### commit message 规范

- 使用中文，简短描述变更内容
- 格式：`fix:` / `feat:` / `docs:` / `chore:` 开头（参考 Conventional Commits）
- **不在 commit 中提交**：`data/`、`.venv/`、`__pycache__/`、`.vscode/`、`_debug*`、`_test_*`

### 版本号检查清单

提交前确认以下文件的版本号已同步更新：

| 文件 | 位置 |
|------|------|
| `static/js/app.js` | 状态栏文本与关于页 "VanillaEditor vX.Y.Z" |
| `CHANGELOG.md` | 顶部的版本条目 |
| `DESIGN.md` | 文档标题下的版本号 |
| `AGENT.md` | 更新日志末尾追加新条目 |

> 规划：版本号将改为单点定义、界面统一读取（见 DESIGN 3.4 关于），落地后本清单缩减为两处（单点定义 + CHANGELOG）。

---

## 项目架构

### 整体结构

```
VanillaEditor/
├── app/                # Flask 后端
│   ├── routes.py       # 所有 API 路由（单一入口，不要分散到多个文件）
│   └── git/
│       └── service.py  # Git 操作封装（list_files/read/write/commit/pull/push/log）
├── static/             # 前端（无构建，直接由 Flask 托管）
│   ├── index.html      # 挂载壳（UI 全部由 app.js 动态渲染）
│   ├── css/app.css     # 全部自定义样式
│   ├── js/app.js       # 全部前端逻辑（UI 渲染 + hash 路由 + apiFetch）
│   └── vendor/         # 本地 Bootstrap 5.3.3 + bootstrap-icons 1.11.3（不依赖 CDN）
├── data/               # 运行时数据（users.json 等，已被 .gitignore；规划迁移 config.db）
├── requirements.txt    # Python 依赖
├── run.py              # 后端启动入口
├── start.bat           # Windows 启动脚本
├── start.ps1           # PowerShell 启动脚本
├── .env.example        # 环境变量示例
├── DESIGN.md           # 设计文档（唯一设计文档）
├── UI_STATUS.md        # UI 实现状态清单（代码与设计差异跟踪）
└── CHANGELOG.md        # 版本更新日志
```

### 技术栈

| 层 | 技术 |
|----|------|
| 后端 | Python 3.10+、Flask 3.0 |
| 前端 | 原生 JS（static/js/app.js），hash 路由，无构建步骤 |
| UI | Bootstrap 5.3.3 + Bootstrap Icons 1.11.3（本地 static/vendor/，禁止依赖 CDN） |
| 认证 | bcrypt + JWT |

---

## 开发注意事项

### 后端

1. **所有 API 路由写在 `app/routes.py` 一个文件里**，不要拆分成多个文件
2. **所有需要登录的接口必须加 `@require_auth` 装饰器**，获取用户名用 `g.username`
3. Git 操作统一用 `app/git/service.py` 里的 `GitService` 类，不要在其他地方直接调 subprocess
4. 文件路径处理必须用 `git_service._md_path()` 或 `os.path.normpath()` 防止路径穿越
5. 数据目录默认在 `data/`（相对于项目根），启动时会自动创建
6. 错误响应统一返回 JSON：`{"error": "描述"}`，正常响应返回 `{ok: True}` 或数据
7. **Windows 注意**：系统 `python` 命令可能指向 Windows Store 占位符（不真正执行 Python），请使用 `.venv\Scripts\python.exe` 或 `start.bat` 启动

### 前端

1. **无构建三文件架构**：`static/index.html`（挂载壳）+ `static/css/app.css`（样式）+ `static/js/app.js`（逻辑，原生 JS + 手写 hash 路由 + fetch）
2. **界面全部由 `js/app.js` 动态渲染**：`index.html` 只有一个 `<div id="app">` 挂载点，改界面一律改 `app.js` 里的渲染函数，改样式在 `css/app.css`
3. **UI 框架**：Bootstrap 5.3.3 与 bootstrap-icons 1.11.3 已下载到 `static/vendor/` 本地引用；主题通过 `data-bs-theme` 切换（DESIGN 3.2 主题菜单）
4. **禁止 emoji**：所有图标必须用 bootstrap-icons（如 `bi-folder`、`bi-git`、`bi-gear`），不得使用 emoji 表情
5. **禁止硬编码颜色**：统一使用 Bootstrap CSS 变量与 `--ve-accent` 等自定义 token（见 DESIGN 3.5）
6. **路由**：hash 路由，仅三个页面：`#/login`（登录/注册）、`#/editor`（编辑器主工作区）、`#/setting`（用户信息与设置）
7. **响应式**：侧边栏在 <992px 使用 Bootstrap `offcanvas-lg` 抽屉；编辑区 <768px 纵向堆叠；导航栏提供移动端折叠菜单
8. 调 API 用全局 `apiFetch()` 函数（自动携带 JWT，401 自动跳登录）
9. **交互规范**：输入/确认一律用模态框，禁止原生 `prompt()/confirm()/alert()`；危险操作二次确认（见 DESIGN 3.7）
10. **注意**：Windows 浏览器可能缓存静态资源，修改后需 Ctrl+Shift+R 刷新

### Git 操作（后端）

- 每次编辑文件后自动执行 `git add -A` 再 `git commit`
- commit message 格式：`update: <文件名>`；首次提交为 `init: <文件名>`
- pull/push 时使用 `git pull --no-rebase` / `git push`
- 空仓库（无提交）时 `git status` 会报错，调用前先检查 `.git` 目录是否存在
- 分支/配置/合并/回退：`/api/git/config`、`/api/git/branches`、`/api/git/branch`、`/api/git/merge`、`/api/git/reset`（实现在 `GitService` 的 config/branches/checkout/merge/reset_hard 方法）
- 新仓库 init 时自动写入默认 `user.name`/`user.email`（用户名 + `@vanilla.local`），避免首次提交失败

---

## 常见任务速查

### 添加新 API 接口

1. 在 `app/routes.py` 的对应区块添加路由
2. 在 `static/js/app.js` 中用 `apiFetch()` 调用

### 添加新前端页面

在 `static/js/app.js` 中编写渲染函数，并用 `Router.register('#/xxx', ...)` 注册路由（注意路由命名规范：`#/login`、`#/editor`、`#/setting`）。

### 修改样式

只改 `static/css/app.css`；优先使用 Bootstrap 变量与 DESIGN 3.5 定义的设计 token，禁止硬编码颜色。

---

## 启动命令

```bash
# Windows（推荐，避免系统 python 指向 Windows Store 占位符）
start.bat
# 或直接使用虚拟环境 Python
.venv\Scripts\python.exe run.py

# macOS / Linux
.venv/bin/python run.py
```

访问：`http://localhost:58446`（生产模式）或局域网内其他设备访问 `http://<本机IP>:58446`
