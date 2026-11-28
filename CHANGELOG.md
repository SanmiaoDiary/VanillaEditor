# Changelog

All notable changes to VanillaEditor will be documented in this file.

---

---

---

---

---

---

---

## [v0.6.1] - 2026-11-28

### Fixed
- **移动端资源管理器抽屉：展开文件夹后抽屉自动关闭**（用户反馈）：`toggleWorkspace` 等 `renderEditor` 调用点重建 `#app`（含 offcanvas 本体）导致抽屉丢失。现把抽屉 show 状态的跨重建保持**统一收敛进 renderEditor**（重建前记录旧元素 show、重建后恢复 + 补 backdrop，v0.5.6 在 setPanel 内的临时方案随之简化），所有重建调用点统一生效
- **移动端打开文件后抽屉自动收起**（用户反馈期望）：`openFile` 移动端主动收起抽屉——浏览文件树不关闭，选中文件即可阅读内容
- 桌面端（≥992px）侧栏常驻不受影响

---

## [v0.6.0] - 2026-11-28

### Added
- **上次工作区跨设备自动恢复**（DESIGN 4.3.5）：服务端 per-user 记录上次使用的工作区（`data/<user>/last_workspace.json`），`openFile`/`openWorkspace` 时前端异步上报；进入编辑器时自动定位上次工作区并恢复该工作区的标签页/文件/滚动位置——同一账号在任何设备/浏览器登录表现一致（工作区原地模式下 `.ve/ve_workspace.json` 在服务器上仅一份，天然跨设备）。新增 `GET/POST /api/workspace/last`；工作区被关闭或源目录消失时记录自动失效走回退链；顺带修复 #/editor 路由 localStorage 回退分支 `return true` 提前退出跳过渲染的旧 bug

### Fixed
- **⚠️ 写作统计功能自 v0.4.4 起从未真正工作过（三重 bug 叠加，贡献图因此"不存在"）**：
  1. `_load_stats`/`_save_stats` 使用 `_json` 但函数作用域内从未 import（`import json as _json` 在 `_stats_path` 局部）——stats 文件一旦存在，`/api/stats*` 全家 500；前端 try/catch 吞错无人察觉
  2. `POST /api/stats/report` 为免鉴权端点（ESP-32 场景），`g.username` 从未定义——**带 token 的上报也全部落到 `guest.json`**，用户自己的 stats 文件永远为空；现优先解析 Bearer JWT 归属真实用户（含 token_version 校验），无 token 仍走 username/guest 兜底
  3. `renderSetting` 初次渲染未对默认 tab（工作台）触发 `loadWorkspaceStats()`——即使前两条修复，首次进入设置页统计卡仍是 `-`、格子空白；现初次渲染即加载
  修复后实测：上报 → 归属正确 → 读取 → 热力图 364 格渲染（移动端可横向滚动），统计卡显示今日/累计字数

---

## [v0.5.6] - 2026-11-28

### Fixed
- **移动端设置抽屉点菜单跳回编辑器**：菜单项 `<a href="#">` 漏 `return false`，点击后 hash 变 `#` 触发 Router 未知路由回退登录页→已登录被重定向编辑器；补齐（对齐编辑器页抽屉写法），"退出登录"项同步补 `closeSettingsMenu`
- **移动端编辑区只占半屏**：`renderEditor` 渲染分屏只看桌面 `layoutMode`，移动端"编辑/预览二选一"仅在手动点切换按钮时生效；且 `applyLayout` 无条件把桌面保存的分屏比例（`flex:0 0 editorPct%`）应用到编辑 pane，钉死半屏。现渲染层按 `mobilePreviewMode` 决定（双 pane 常驻 DOM 以 d-none 切换，修复 editor-only 初始态下预览 pane 不在 DOM 无法切换的问题），`applyLayout` 移动端不应用分屏比例

---

## [v0.5.5] - 2026-11-28

### Fixed
- **移动端底部状态栏文字挤爆换行/溢出**（用户反馈）：版本号与时钟在 <768px 隐藏（`d-none d-md-inline`），保留分支/未保存/字数/行列/全屏按钮；状态栏间距移动端收紧 8px、文本 `white-space: nowrap` 防换行

---

## [v0.5.4] - 2026-11-28

### Fixed
- **桌面端设置页顶栏收起按钮**（v0.5.3 用户反馈三条）：① 移出顶栏，改放左侧分组菜单列头部「设置」标题左侧（左对齐）；② 修复"收起后无展开入口"——收起不再整体隐藏侧栏（`display:none`），而是缩为 48px 窄条（仅剩展开按钮），按钮位置固定永远可点；③ 顶栏「编辑器/设置」链接颜色统一（移除设置页"设置"链接的 `active` 高亮）
- **logo 默认/hover 颜色对调**（用户反馈"反了"）：`.ve-brand` 默认改为强调色 `--ve-accent`、hover 变次要色 `--bs-secondary-color`（原为默认灰、hover 青）

---

## [v0.5.3] - 2026-11-28

### Changed
- **移动端设置页隐藏左侧 200px 分组菜单列**（按用户反馈修订 v0.5.2 方案）：分组切换全部由右侧设置 offcanvas（顶栏汉堡）承担，内容卡片占全宽；移除 v0.5.2 临时加的「分组」行内嵌收起/展开按钮（`veSettingSidebarToggleMobile`，左列已不存在，该按钮失去意义）；桌面端（≥992px）常驻左列 + 顶栏左位 chevron 不变。CSS：`.ve-setting-sidebar` 移动端 `display:none`（app.css 媒体查询）

---

## [v0.5.2] - 2026-11-27

### Fixed
- **移动端编辑器工具条「文件资源管理器」按钮点击不打开抽屉**：`setPanel` 旧逻辑以 activePanel 判定开/收，默认 activePanel=files 使首次点击被误判为「收起」看似无反应；现改以 offcanvas 实际 show 状态判定（重建前记录旧元素状态，重建后恢复/清理），并补 backdrop 残留防御
- **移动端设置分组 offcanvas 打不开**：汉堡按钮 #veSettingsToggler 在 renderSetting 与全局委托监听器各注册了一个开合监听，两次 toggle 互相抵消（先开后关）；移除 renderSetting 内的重复监听，统一由全局委托处理
- **移动端设置页左侧分组菜单无收起入口**：分组 offcanvas 顶部新增「分组」行内嵌收起/展开按钮（与桌面顶栏 chevron 共用图标状态、共用 localStorage 持久化）
- **移动端设置页顶栏 chevron 收起按钮错位**：原位于 logo 右侧（桌面专属功能却在移动端可见）；现桌面端移到 logo 左侧（`d-none d-lg-block`），移动端隐藏；logo 移动端严格居中（左侧占位块与右侧汉堡等宽 44px，`mx-auto`）

---

## [v0.5.1] - 2026-11-21

### Fixed
- **含中文的工作区 `/api/status`、`/api/history`、`/api/sync/status` 全 500（严重）**：`GitService._git()` 的 `subprocess.run(text=True)` 未指定 encoding，Windows 上按 locale（GBK）解码，而 `core.quotepath=false` 使 git 输出 UTF-8 原始字节的中文名（路径/文件名/提交信息），GBK 解码失败炸掉 subprocess 读线程致 `stdout=None`，上层 `.strip()` 抛 `AttributeError: NoneType`。现显式 `encoding="utf-8", errors="replace"` 并对 stdout/stderr 加 None 防御；DESIGN 11.2 坑点表同步记录（新增子进程调用必须显式 UTF-8）

---

## [v0.5.0] - 2026-11-21

### Added
- **AI 助手扩展（DESIGN 4.10，全新）**：一个工具执行层、两个 AI 入口，让 AI 在 VE 里写作、编辑、同步和版本管理
  - **MCP 服务器**：`POST /api/mcp`（Streamable HTTP，手写 JSON-RPC 2.0，ADR-005 零新依赖），14 个工具（文件读写/全文搜索/提交/历史/diff/分支/pull-push 同步），独立长效访问令牌（完整令牌仅生成时显示、随时重置），供 ZCode / Claude Desktop 等外部 AI 客户端接入操作工作区；远程访问关闭时与登录 API 一致仅限本机来源
  - **内置 AI 助手**：侧边栏第五面板（`bi-stars`）聊天界面，OpenAI 兼容 API（DeepSeek / 智谱 / Kimi / Ollama 等），后端工具循环（上限 8 轮）+ 工具调用轨迹折叠展示；回复可复制 / 插入光标 / 替换选区；上下文可附加当前文件全文或选区；聊天记录仅存内存
  - **设置页 AI 助手组**（菜单 6 组 → 7 组）：AI API 配置（Base URL / Key 不回显 / 模型 / 温度 / 测试连接）+ MCP 管理（开关 / 令牌 / 接入地址 / 客户端配置示例一键复制）
  - **补齐缺口能力**：`GitService.diff_worktree`（未提交变更 diff）、AI 工具层文件删除/重命名（核心 API 此前无此端点）
- **文档补齐（v0.4.4 提交 3231e71 遗漏）**：DESIGN 新增 8.11 SMB 备份、4.9.3 ESP-32 接口；创作激励进入 4.8.1 内置扩展清单；Stats API 状态由"规划中"改"已实现"并修正 report/export 口径（存储现状 `data/stats/<user>.json`）

### Fixed
- **聊天输入框 Enter 发送失效**：首版实现漏绑 `onkeydown`（浏览器实测中发现），补上 Enter 发送 / Shift+Enter 换行

---

## [v0.4.4] - 2026-11-15

### Fixed
- **移动端扩展开关锁死页面（严重）**：开关扩展触发整体重绘，移动端 offcanvas 抽屉 DOM 被销毁后 Bootstrap 遮罩残留在 body 上导致整页蒙灰无法点击。现抽屉打开时仅保存设置并保持抽屉打开（可连续开关扩展），抽屉收起后再应用；`renderEditor` 增加残留遮罩防御清理
- **移动端工具条资源管理器按钮**：图标 `bi-list`→`bi-files`（DESIGN 3.6 同步修正）；`setPanel` 改用 Bootstrap 原生 Offcanvas API（此前 activePanel 初始为 files 导致点击永远走"收起"分支，看起来毫无反应）
- **移动端 textarea 未填满**：`#app` 补 `100dvh`（移动端地址栏使 100vh 大于实际可视高度）；`.ve-split .pane` 补 `min-height: 0`

---

## [v0.4.3] - 2026-11-15

### Fixed
- **资源管理器移除 docs 模式残留区域**：工作区下方"暂无文档，点击右上角新建"区块（/api/docs 已废弃、永远为空）整块移除，DESIGN 3.3.1 mockup 同步删去 DOCUMENTS 分组
- **"显示隐藏文件"开关生效**：此前开关只写 localStorage、渲染时从未过滤；现文件树按开关过滤 `.` 开头路径段（如 `.ve/ve_workspace.json`、`.gitignore`），文件数徽章同步，切回编辑器自动应用（DESIGN 5.4）

---

## [v0.4.2] - 2026-11-15

### Fixed
- **远程来源下注册流程不可用（v0.4.1 回归）**：注册页不渲染访问码字段，注册成功后的自动登录被"访问码错误或未填写"拒绝。注册页同样显示并提交访问码（DESIGN 4.5.1）

---

## [v0.4.1] - 2026-11-14

### Added
- **一键部署脚本**（deploy/，DESIGN 8.9 最小侵入部署）：探测式部署（不装系统包、缺依赖即停）、全部文件只进部署目录、用户级 systemd 优先 + crontab `@reboot` 兜底、SSH 凭据仅经环境变量传入不落盘；`--probe` / `--update` 模式；`deploy/README.md` 部署手册
- **JWT_SECRET 生产检查**（DESIGN 8.4）：默认密钥启动打印醒目警告；`VE_REQUIRE_SECRET=1` 时拒绝启动

### Fixed
- DESIGN 第 8 章编号修正（原有两个 8.6）；`.gitattributes` 强制 shell 脚本 LF

---

## [v0.4.0] - 2026-11-14

> 基于双实例（Windows + WSL）端到端同步实测发现的问题批量修复。

### Added
- **访问码与二次认证口令拆分**（DESIGN 4.5.1）：`access_code`（登录访问码，开启远程访问时自动生成，可重新生成）与 `auth_code`（二次认证口令，用户自定义 ≥4 位）成为两个独立凭据；开启远程访问不再覆盖用户口令；首次开启无口令时后端 401 引导、前端弹出设置模态框；`GET /api/access/status` 新增 `has_auth_code`

### Fixed
- **首次推送/拉取必失败**：`push_to`/`pull_from` 显式携带当前分支名，首次推送 `-u` 建立 upstream；裸 `push`/`pull` 无 upstream 时回退第一个远端（DESIGN 7.2）
- **新设备首次拉取被 `.ve` 挡死**：`.ve/` 为设备本地配置不再入库（DESIGN 4.3.2）——新建仓库将排除规则写入 `.git/info/exclude`（仓库本地、不入库）；历史仓库打开时自动 `rm --cached` 迁移提交
- **默认配置下浏览器无法首次打开**：远程访问关闭时的本地判定补充 `remote_addr` 依据（浏览器顶级导航 GET 不携带 Origin/Referer 头，此前被误判为远程而 403，静态资源同样被拦）
- **访问码可绕过**：远程访问开启时远程来源登录**必填**访问码（此前不传字段即跳过校验）；本机来源豁免
- **冲突文件名八进制乱码**：`_git()` 统一注入 `core.quotepath=false`，中文文件名正常显示
- **Linux 下 debug 模式启动失败**：reloader 子进程跳过端口二次探测（父进程已绑定会被误判"端口被占用"，DESIGN 8.3）
- **同步面板/设置页显示内部 doc_id**：状态总览卡改用工作区名，徽章允许换行不再重叠
- **刚登录误显"未保存 \*"**：持久化恢复不再采纳 unsaved 状态
- **WSL 下"本机局域网 IP"错误**：改用 UDP connect 路由探测（此前 `gethostbyname(hostname)` 在 WSL 解析到 127.0.1.1）
- **首次提交 message 前缀**：`PUT /api/files` 首次提交使用 `init:` 前缀（对齐 DESIGN 4.4.2，此前全部为 `update:`）
- **口令输错被登出**：`apiFetch` 将 `/access/*` 的 401 视为业务拒绝（就地提示），不再触发登出跳转

---

## [v0.3.7] - 2026-11-06

### Added
- **编辑器右键自定义菜单**：在编辑器 textarea 内右击时显示自定义菜单（剪切/复制/粘贴/撤销/重做），隐藏浏览器默认菜单；每项标注对应快捷键，悬停高亮，点击后自动关闭

### Fixed
- **布局切换仅预览区不生效**：`preview-only` 模式下编辑区加 `d-none` 隐藏，预览面板正常渲染并占满主区域；`editor-only` 模式预览不渲染

---

## [v0.3.6] - 2026-11-05

### Security
- **原地工作区改造**（DESIGN 4.2.1.2/4.3）：
  - `app/git/service.py` 新增工作区注册表（`data/<user>/workspaces.json`）
  - `POST /api/workspaces` 直接在源目录 init `.git`，不复制数据到 `data/`
  - `GET /api/files` / `PUT /api/files` 直接读写源目录文件（无写回逻辑）
  - `DELETE /api/workspaces` 仅删除注册记录 + 源目录 `.ve/` 配置，保留源文件
  - 旧复制模式遗留数据通过 `_migrate_legacy_workspaces()` 惰性迁移

### Added
- **模态框替代原生弹窗**（DESIGN 3.7 规范 1、2）：
  - 新增 `showConfirm()` / `showInput()` 封装
  - 关闭工作区/新建文件/新建文件夹/另存为/删除文档/回退版本全部改用模态框
  - 危险操作（删除/回退/关闭工作区）使用红色警示按钮
  - 保留查找/替换的 `prompt()`（简单输入场景，设计可接受）
- **手机端全屏**（DESIGN 3.1 备注 1、3.6 第 7 条）：
  - 首次触摸/点击时自动请求全屏（`initFullscreenOnFirstTouch()`）
  - 状态栏新增全屏切换按钮（仅移动端显示）

### Changed
- 工作区打开时：源目录存在 `.git` 则复用，否则 `git init --initial-branch=main`
- 工作区关闭时：先自动 commit 未提交更改（`save before close`）

---

## [v0.3.5] - 2026-11-05

### Security
- **默认端口 5000 → 58446**：非特权高位端口，避开常见服务端口与高频扫描范围，降低被扫描命中概率

### Added
- **端口冲突自动回退**（DESIGN 8.3）：
  - 未显式设置 `PORT` 时，默认端口被占用自动让 OS 分配随机可用高位端口，终端打印实际端口
  - 显式设置 `PORT` 时视为强意图：被占用直接报错退出，不自动更换（避免生产环境 WSGI/反代指向失效）
  - 选定端口写回 `os.environ["PORT"]`，debug 模式 reloader 重启子进程沿用同一端口

### Docs
- DESIGN.md 新增 8.3 端口策略章节；8.2-8.6 全部端口示例更新为 58446（含 nginx 反代、systemd 模板、防火墙说明）
- README.md / AGENT.md / .env.example 端口引用同步更新

---

## [v0.3.4] - 2026-11-05

### Security
- **远程访问访问控制**（DESIGN 4.5）：远程访问关闭时，仅允许 localhost/127.0.0.1/[::1] 来源请求，其他来源返回 HTTP 403；公开接口 `/api/public/config` 始终放行

### Docs
- **AGENT.md 新增开发工作流规范**：收到用户问题必须先审查判断 → 更新设计文档 → 修改代码 → 提交推送，严禁跳过设计文档直接改代码
- DESIGN.md 4.5 补充访问控制规则说明与本地访问豁免逻辑

---

## [v0.3.3] - 2026-11-05

### Security
- **本地访问豁免**：`/api/public/config` 新增 `is_local` 字段，本地访问（localhost/127.0.0.1/[::1]）时登录页不显示访问码输入框

### Added
- **自动保存工作区状态**：每 30 秒自动保存 UI 状态到 `.ve/ve_workspace.json`
  - 保存内容：标签页列表、活跃标签、展开状态、侧边栏宽度、布局模式、字号等
  - 关闭浏览器时触发立即保存
- **新增 API 端点**：
  - `POST /api/workspace/save` — 保存工作区 UI 状态
  - `GET /api/workspace/state?doc_id=` — 加载工作区 UI 状态
- **工作区配置迁移**：自动将旧的 `.ve_workspace` 文件迁移到 `.ve/ve_workspace.json` 新格式
- **原地模式改进**：文件写入同时更新源目录和 Git 仓库，确保数据一致性

### Changed
- 工作区状态文件从 `.ve_workspace` 迁移到 `.ve/ve_workspace.json`，包含更多配置项
- 恢复打开工作区时优先从服务器加载状态，无服务器状态则回退到 localStorage
- 关闭工作区前自动 commit 未保存更改

### Fixed
- 修复本地访问时仍要求输入访问码的问题（Issue #1）

---

## [v0.3.1] - 2026-11-04

按 DESIGN.md v0.3.0 对齐 UI 实现的第一批改造（UI_STATUS.md 清单 1–8、10–12 大部分完成）。

### Security
- **远程访问二次认证落地**（UI_STATUS #7，最高优先级）：
  - `POST /api/access/enable` / `disable` 二次认证开启时（默认开启）需携带正确认证口令，错误返回 401
  - 新增 `PUT /api/access/auth-code`（修改认证口令，需验证旧口令）、`POST /api/access/auth2-toggle`（开关二次认证）
  - 前端开关远程访问先弹「二次认证确认」模态框；设置页新增 二次认证开关 + 认证口令设置入口
- **JWT 载荷加入 `ver`（token_version）**：`require_auth` 校验版本号不一致即 401，实现令牌即时吊销
- **登录接口支持 `access_code`**：远程访问开启时校验访问码
- **令牌有效期 24 小时 → 30 天**（DESIGN 4.1.2）

### Added
- **认证 API**：`POST /api/auth/password`（修改密码，旧密码校验 + bcrypt）、`POST /api/auth/refresh`（刷新令牌 30 天）、`GET /api/public/config`（登录页探测远程访问状态，无敏感信息）
- **顶部菜单补全**（UI_STATUS #1）：文件/编辑/Git/同步/主题 五个下拉 + 右侧工作区排列设置下拉；编辑菜单含撤销/重做/剪切/复制/粘贴/查找/替换/加粗/斜体/代码块/链接/图片（对应动作函数 `execCmd`/`wrapSelection` 等已实现）
- **Activity bar 四面板**（UI_STATUS #2）：资源管理器/版本管理 Git/同步/扩展，底部设置 + 用户头像；移动端工具条同步增加四面板按钮
- **同步面板**（UI_STATUS #9 首版）：状态总览卡（跟踪分支/领先落后/冲突徽章）、拉取/推送/立即同步/获取状态操作排、自动同步开关（localStorage）、设备列表（复用 Git 远端）、同步到所有设备、冲突文件点击打开
- **扩展面板**（UI_STATUS 4.8 载体）：字数统计/图片粘贴/自动保存/拼写检查四个内置扩展开关（localStorage 持久化）+「从 zip 安装」占位
- **设置页重构为 6 组**（UI_STATUS）：工作台（统计卡）/ 账号管理（角色徽章 + 修改密码）/ 外观（主题下拉/字号滑块 12–24px/默认布局/显示隐藏文件）/ 网络和安全（远程访问 + 二次认证 + 口令设置）/ Git（自动推送开关 + 全部 Git 入口）/ 关于（版本/作者/依赖清单）
- **登录页远程访问码**（UI_STATUS #11）：探测到远程访问开启时显示访问码输入框
- **移动端汉堡菜单**按新菜单结构分组重排（文件/Git/同步/主题 + 设置/退出）
- **Git 菜单**新增「查看历史」模态框（`menuViewHistory`）

### Changed
- **底部状态栏**（UI_STATUS #5）：分支名（点击弹切换分支）、未保存 `*` 指示、字数统计（含空白符）、右对齐「第 N 行 N 列」（跟随光标）、版本号；颜色改用 CSS 变量 `--ve-statusbar-bg`
- **标签页未保存标记**（UI_STATUS #4）：琥珀色圆点 → 标题 `*` 前缀
- **资源管理器头部按钮顺序**（UI_STATUS #3）：更换工作区 → 新建文件夹 → 新建文件（删除按钮移除，删除文档走文档树右键后续补充）
- **版本号单点定义**（UI_STATUS #10）：`VE_VERSION` 常量（状态栏/登录页/关于页共用），清除硬编码 v0.2.1；高亮链接色 `#79b8ff` → `--ve-hl-link`
- **主题菜单**：暗色/亮色/跟随系统（`data-bs-theme` 动态切换 + localStorage 持久化 + 启动时应用）
- 设置页默认页签改为「工作台」；关于页文案更新为多用户定位

---

## [v0.3.0] - 2026-11-03

### Docs
- **设计文档全面重构**：DESIGN.md 升级为 v0.3.0，明确四项架构决策（原地工作区、令牌 30 天滑动过期、全面多用户、设备同步复用自身 HTTP API）
- **UI 设计补全**：新增顶部菜单栏明细（文件/编辑/Git/同步/主题 五菜单）、编辑器侧边栏四面板（资源管理器/Git/同步/扩展）、设置页六组（工作台/账号管理/外观/网络和安全/Git/关于）、视觉 token 表、移动端菜单收起/展开 mockup、弹窗与交互规范
- **新增 UI_STATUS.md**：实现状态跟踪清单，区分"已实现但与设计不符"、"规划中待实现"、"架构改造"三类任务
- **二次认证重设计**：远程访问二次认证默认开启、可关闭、用户自定义认证口令（与登录密码独立）
- **扩展系统**：新增 4.8 扩展系统，含内置扩展开关、本地第三方扩展 zip 安装协议、扩展权限模型
- **开发者指南**：新增第 11 章，含调试模式、常见坑点表格、架构决策记录（ADR-001~004）
- **生产部署**：第 8 章补全 nginx/caddy 反向代理配置、logrotate 配置、systemd service 模板、数据备份建议
- **README.md/AGENT.md 同步**：更新项目简介为多用户定位，补全 API 表，清理历史残留

### Architecture
- **原地工作区**：工作区直接在选定目录内工作（检测/初始化 `.git`），不复制数据到 `data/`
- **令牌 30 天滑动过期**：活跃使用时自动续期，长期未使用（30 天）后自动失效
- **令牌吊销**：`token_version` 机制，吊销时递增版本号，JWT 载荷内嵌版本号校验
- **设备配对协议**：一次性配对码（10 分钟 TTL）→ 颁发长期设备令牌（90 天，含 token_version）
- **同步锁机制**：`data/locks/<remote>.lock`（ttl=5min），先 pull 后 push，连接失败退避重试 3 次

### Security
- **远程访问二次认证**：默认开启，用户可自定义认证口令，修改需验证旧口令
- **路径安全边界**：工作区根目录仅限管理员配置的允许列表，realpath 校验防符号链接逃逸
- **登录防爆破**：同一来源 IP 连续 5 次失败锁定 10 分钟，失败记录写入日志

### Planning
- **账号存储迁移**：规划中从 users.json 迁移到 config.db（SQLite）
- **多用户权限体系**：超级管理员/管理员/普通用户三级权限，各用户工作区隔离
- **Stats API**：规划中 `/api/stats`（按天统计）+ `/api/stats/summary`（汇总数据），供工作台写作格子使用
- **设备管理**：规划中 `/api/devices`（增删/白黑名单/锁定）
- **扩展 API**：规划中 `/api/extensions/upload`（zip 上传安装）+ `/api/extensions/<id>/toggle`

---

## [v0.2.2] - 2026-10-19

### Fixed
- **隐藏预览后编辑区宽度不占满**：关闭预览时彻底删除 resizer 和 preview 元素，而不是仅隐藏；重新打开时重建这两个元素，确保编辑区能占满父容器宽度

---

## [v0.2.1] - 2026-10-19

### Added
- **标签页状态持久化**：自动保存已打开的标签页、活跃标签、内容、未保存状态和滚动位置到 localStorage，刷新页面后自动恢复
- **切换标签页内容缓存**：切换标签页时从缓存恢复内容，无需重新从服务器加载
- **滚动位置记忆**：每个标签页独立记忆滚动位置，切换后自动恢复

### Fixed
- **预览面板分割条**：关闭预览时彻底删除 resizer 元素，避免阻挡编辑区扩张
- **未保存标记只显示当前标签**：修复所有标签页都显示未保存小黄点的问题，现在只有当前活跃标签显示
- **关闭按钮常态显示**：标签页关闭按钮不再依赖 hover，始终可见
- **工作区重复显示**：按 id 和 source_path 双重去重，防止同一工作区显示两次
- **工作区折叠问题**：修复第一个工作区无法收起的问题
- **设置页网络与安全排版**：修复卡片下半部分空白过多、元素无限拉伸的问题
- **设置页侧边栏**：修复移动端侧边栏无法收起的问题，使用 CSS display 控制而非删除 DOM

### Changed
- 预览面板切换改为真正删除/重建 resizer 元素

---

## [v0.2.0] - 2026-10-18

### Added
- **同步状态总览**：Git 面板实时显示当前分支、跟踪远端、本地/远端领先提交数、同步状态徽章
- **按远端推送/拉取**：远端列表中每个远端可单独推送或拉取
- **获取远端状态**：新增 fetch 操作，先获取远端最新引用再决定推拉
- **冲突检测与提示**：同步状态中列出未合并的冲突文件并高亮警告
- **保存并同步**：一键完成"保存本地改动 → 拉取 → 推送 → 刷新状态"
- **设置页同步面板**：网络与安全页新增同步状态摘要与快捷操作
- **定期刷新**：编辑器每 10 秒自动刷新同步状态，窗口聚焦时立即刷新

### Fixed
- **远端列表无法加载**：`loadGitData` 误用 POST 请求列表远端（应为 GET），且 GET 接口未读取 query 参数，导致远端列表始终为空
- **同步错误提示不友好**：Git 原始报错直接展示，新增 `cleanGitError` 翻译常见错误（non-fast-forward / 无关历史 / 连接失败等）
- **推送前未保存**：推送前自动保存未提交的本地改动

---

## [v0.1.3] - 2026-10-18

### Fixed
- **光标对齐**：高亮层与 textarea 统一设置 font-family/line-height/letter-spacing/tab-size，消除逐行偏移
- **回车键失效**：改回 textarea + <pre> 覆盖层方案，解决 contenteditable 空行后 Enter 无反应
- **中文输入法（IME）冲突**：增加 compositionstart/compositionend 检测，输入拼音期间跳过重渲
- **工作区按钮样式**：补全 me-1 右边距，图标修正为存在的 bi-folder-symlink
- **预览面板折叠**：桌面端默认隐藏预览内容但保留面板空间，工具栏新增切换按钮；移除 :empty { display: none } 防止空内容时布局塌陷

### Added
- **行号显示**：编辑器左侧 44px 行号栏，与编辑区同步滚动
- **Markdown 语法高亮**：行首 # / > / - / * / 数字. 标记蓝色着色，行内粗体/斜体/代码/链接保持原样
- **标签页**：支持多文件同时打开，独立标签展示，支持关闭和切换，未保存状态圆点同步
- **远程仓库连接**：项目已连接 git@github.com:SanmiaoDiary/VanillaEditor.git

### Changed
- 编辑器从 contenteditable div 改回 textarea + 覆盖层结构
- 预览面板桌面端默认折叠，移动端保留切换逻辑

### [Unreleased]

### Fixed
- **光标对齐**：修复高亮层与编辑区字体/行高不一致导致的光标偏移问题，统一显式设置 `font-family`、`line-height`、`letter-spacing`、`tab-size`
- **回车键失效**：移除 contenteditable 方案，改回 textarea + 高亮覆盖层，解决空行后 Enter 键无法继续创建新行的问题
- **中文输入法（IME）冲突**：通过 `compositionstart`/`compositionend` 事件检测组合状态，避免输入拼音时被高亮重渲打断
- **工作区按钮样式**：修复 `me-1` 间距缺失问题，图标改为有效的 `bbi-folder-symlink`
- **预览面板默认折叠**：电脑端预览面板默认隐藏，工具栏新增切换按钮，按图标可展开/收起
- **预览面板空间保持**：移除 `.ve-preview:empty { display: none }`，空内容时面板仍保留 100px 高度不塌陷

### Added
- **行号显示**：编辑器左侧新增 44px 行号栏，与编辑区同步滚动
- **Markdown 语法高亮**：行首 `#` / `>` / `-` / `*` / 数字`.` 等标记以蓝色高亮，行内 `**粗体**`、`*斜体*`、`` `代码` ``、链接等保持原有着色
- **标签页**：支持多文件同时打开，每个文件独立标签，支持关闭和切换，未保存状态点同步显示
- **移动端预览切换**：移动端新增编辑/预览切换按钮，localStorage 持久化状态
- **远程仓库连接**：项目已连接 `git@github.com:SanmiaoDiary/VanillaEditor.git`

### Changed
- 编辑器结构从 contenteditable div 改为 textarea + `<pre>` 高亮覆盖层
- 预览面板从固定展示改为可折叠，桌面端默认折叠

---

## [v0.1.0] - Previous
- 初始版本发布
