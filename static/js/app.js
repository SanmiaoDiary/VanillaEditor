// ── Version（单点定义，状态栏/关于页/登录页共用）──────────────
const VE_VERSION = 'v0.6.1';

// ── Router ───────────────────────────────────────────────────
const Router = {
  routes: {},
  register(path, render) { this.routes[path] = render; },
  render() {
    const hash = location.hash || '#/login';
    const handler = this.routes[hash] || this.routes['#/login'];
    if (handler) handler();
  },
  go(to) { location.hash = to; }
};
window.addEventListener('hashchange', () => Router.render());

// ── Auth state ───────────────────────────────────────────────
const auth = {
  token: localStorage.getItem('ve_token') || '',
  username: localStorage.getItem('ve_username') || '',
  get isLoggedIn() { return !!this.token; },
  login(tok, user) { this.token = tok; this.username = user; localStorage.setItem('ve_token', tok); localStorage.setItem('ve_username', user); },
  logout() { this.token = ''; this.username = ''; localStorage.removeItem('ve_token'); localStorage.removeItem('ve_username'); }
};

// ── Editor state ─────────────────────────────────────────────
const editor = {
  activeDocId: '', activeFilePath: '', content: '', fileSha: '', gitBranch: 'main', unsaved: false
};
let activePanel = 'files';
let sidebarDocs = [];
let workspaces = [];
let expandedDocs = {};
let commitMsg = '';
let remotes = [];
let commits = [];
let syncStatus = null;
let isRegister = false;
let loginError = '';
let saveTimer = null;
let fontSize = parseInt(localStorage.getItem('ve_font_size') || '14', 10);
let mobilePreviewMode = localStorage.getItem('ve_mobile_preview') === '1';
let expandedWorkspaces = {};
let openTabs = [];
let activeTabId = null;
// AI 助手扩展（DESIGN 4.10 / 3.3.5）：聊天历史仅存内存，刷新即清
let aiChat = { messages: [], busy: false, ctxFile: true, ctxSelection: false };
let aiState = { cfg: null, mcp: null, lastToken: '' };
document.documentElement.style.setProperty('--ed-font-size', fontSize + 'px');

// ── API ──────────────────────────────────────────────────────
async function apiFetch(path, opts = {}) {
  const headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
  if (auth.token) headers['Authorization'] = 'Bearer ' + auth.token;
  const res = await fetch('/api' + path, { ...opts, headers });
  // 401 时跳登录；但登录注册与远程访问口令验证的 401 属业务拒绝，就地提示而非登出
  const isAuthForm = path === '/auth/login' || path === '/auth/init' || path.startsWith('/access/');
  if (res.status === 401 && !isAuthForm) { auth.logout(); Router.go('#/login'); return null; }
  if (!res.ok) {
    let msg = '请求失败（' + res.status + '）';
    try {
      const data = await res.json();
      if (data && data.error) msg = String(data.error);
    } catch (e) {
      if (res.status >= 500) msg = '服务器内部错误（' + res.status + '），请查看后端日志';
    }
    throw new Error(msg);
  }
  return res.json();
}

function activeWorkspaceName() {
  // 状态展示用工作区名（DESIGN 3.3.3），无匹配时回退 doc_id
  const list = (typeof workspaces !== 'undefined') ? workspaces : [];
  const ws = list.find(w => w.id === editor.activeDocId);
  return (ws && ws.name) || editor.activeDocId;
}

function cleanGitError(err) {
  if (!err) return '未知错误';
  const e = String(err);
  if (/non-fast-forward/.test(e)) return '远端有新的提交，请先拉取再推送';
  if (/refusing to merge unrelated histories/.test(e)) return '本地与远端历史无关，需手动处理';
  if (/could not read from remote repository|Permission denied \(publickey\)|Could not resolve hostname/.test(e)) return '无法连接远端仓库，请检查地址与网络';
  if (/Already up to date/.test(e)) return '已是最新';
  if (/CONFLICT/.test(e)) return '合并冲突，请手动解决';
  if (/has no upstream branch|did not specify a branch|no tracking information/.test(e)) return '远端尚未建立跟踪，请在同步面板使用推送/拉取';
  const line = e.split('\n').find(l => l.trim() && !l.startsWith('hint:') && !l.startsWith('error: failed to push'));
  return line ? line.replace(/^fatal:\s*/, '').trim() : '同步失败';
}

// ── Toast ────────────────────────────────────────────────────
function toast(msg, type = 'info') {
  const map = { ok: 'success', err: 'danger', info: 'info' };
  const el = document.createElement('div');
  el.className = 'toast-container position-fixed bottom-0 end-0 p-3';
  el.innerHTML =
    '<div class="toast align-items-center text-bg-' + (map[type] || 'info') + ' border-0 show" role="alert">' +
      '<div class="d-flex"><div class="toast-body">' + msg + '</div>' +
      '<button type="button" class="btn-close btn-close-white me-2 m-auto" data-bs-dismiss="toast"></button></div>' +
    '</div>';
  document.body.appendChild(el);
  const t = el.querySelector('.toast');
  new bootstrap.Toast(t, { delay: 3000 }).show();
  t.addEventListener('hidden.bs.toast', () => el.remove());
}

// ── Markdown parser ──────────────────────────────────────────
function parseMd(src) {
  if (!src) return '';
  const inline = s => {
    const code = [];
    s = s.replace(/`([^`]+)`/g, (m, c) => { code.push(c); return '\u0000' + (code.length - 1) + '\u0000'; });
    s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, '<img src="$2" alt="$1">');
    s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>');
    s = s.replace(/\*\*\*([^*]+)\*\*\*/g, '<strong><em>$1</em></strong>');
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/__([^_]+)__/g, '<strong>$1</strong>');
    s = s.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>');
    s = s.replace(/(^|[^_])_([^_\n]+)_/g, '$1<em>$2</em>');
    s = s.replace(/~~([^~]+)~~/g, '<del>$1</del>');
    s = s.replace(/\u0000(\d+)\u0000/g, (m, i) => '<code>' + code[+i] + '</code>');
    return s;
  };
  const renderList = (items, idx, indent) => {
    const tag = items[idx].ordered ? 'ol' : 'ul';
    let html = '<' + tag + '>', i = idx;
    while (i < items.length && items[i].indent >= indent) {
      const it = items[i];
      if (it.indent > indent) {
        const sub = renderList(items, i, it.indent);
        html += sub.html; i = sub.next; continue;
      }
      html += '<li>' + inline(esc(it.text)) + '</li>';
      i++;
    }
    return { html: html + '</' + tag + '>', next: i };
  };
  const lines = src.replace(/\r\n?/g, '\n').split('\n');
  const listRe = /^(\s*)([-*+]|\d+\.)\s+(.*)$/;
  const isBlockStart = l =>
    /^\s*$/.test(l) || /^(#{1,6})\s+/.test(l) || /^```/.test(l) || /^\s*>/.test(l) ||
    listRe.test(l) || (/^\s*\|.*\|\s*$/.test(l)) ||
    /^\s*([-*_])\s*(\1\s*){2,}$/.test(l);
  let html = '', i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const fence = line.match(/^```(\S*)\s*$/);
    if (fence) {
      const buf = [];
      i++;
      while (i < lines.length && !/^```\s*$/.test(lines[i])) { buf.push(lines[i]); i++; }
      i++;
      html += '<pre><code>' + esc(buf.join('\n')) + '</code></pre>';
      continue;
    }
    if (/^\s*$/.test(line)) { i++; continue; }
    const h = line.match(/^(#{1,6})\s+(.*)$/);
    if (h) { html += '<h' + h[1].length + '>' + inline(esc(h[2])) + '</h' + h[1].length + '>'; i++; continue; }
    if (/^\s*([-*_])\s*(\1\s*){2,}$/.test(line)) { html += '<hr>'; i++; continue; }
    if (/^\s*>/.test(line)) {
      const buf = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) { buf.push(lines[i].replace(/^\s*>\s?/, '')); i++; }
      html += '<blockquote>' + parseMd(buf.join('\n')) + '</blockquote>';
      continue;
    }
    if (/^\s*\|.*\|\s*$/.test(line) && i + 1 < lines.length && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1])) {
      const cells = r => r.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim());
      const head = cells(line);
      i += 2;
      html += '<table><thead><tr>' + head.map(c => '<th>' + inline(esc(c)) + '</th>').join('') + '</tr></thead><tbody>';
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) {
        html += '<tr>' + cells(lines[i]).map(c => '<td>' + inline(esc(c)) + '</td>').join('') + '</tr>';
        i++;
      }
      html += '</tbody></table>';
      continue;
    }
    const lm = line.match(listRe);
    if (lm) {
      const items = [];
      while (i < lines.length) {
        const m = lines[i].match(listRe);
        if (!m) break;
        items.push({ indent: m[1].length, ordered: /^\d/.test(m[2]), text: m[3] });
        i++;
      }
      html += renderList(items, 0, items[0].indent).html;
      continue;
    }
    const buf = [line];
    i++;
    while (i < lines.length && !isBlockStart(lines[i])) { buf.push(lines[i]); i++; }
    html += '<p>' + inline(esc(buf.join('\n'))).replace(/\n/g, '<br>') + '</p>';
  }
  return html;
}

function esc(s) {
  return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function hlMd(src) {
  if (!src) return '';
  const escH = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const inl = s => {
    const codes = [];
    s = s.replace(/`([^`]+)`/g, (m, c) => { codes.push(c); return '\x00' + codes.length + '\x00'; });
    s = s.replace(/\*\*\*([^*]+)\*\*\*/g, '<span class="hl-b"><span class="hl-b">$1</span></span>');
    s = s.replace(/\*\*([^*]+)\*\*/g, '<span class="hl-b">$1</span>');
    s = s.replace(/__([^_]+)__/g, '<span class="hl-b">$1</span>');
    s = s.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<span class="hl-i">$2</span>');
    s = s.replace(/(^|[^_])_([^_\n]+)_/g, '$1<span class="hl-i">$2</span>');
    s = s.replace(/~~([^~]+)~~/g, '<span class="hl-d">$1</span>');
    s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, '<span class="hl-img">[$1]</span><span class="hl-url">($2)</span>');
    s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, '<span class="hl-lnk">$1</span><span class="hl-url">($2)</span>');
    s = s.replace(/\x00(\d+)\x00/g, (m, i) => '<code>' + escH(codes[+i]) + '</code>');
    return s;
  };
  const lines = src.replace(/\r\n?/g, '\n').split('\n');
  return lines.map(line => {
    const esc = escH(line);
    const hm = esc.match(/^(#{1,6}\s)(.*)$/);
    if (hm) return '<span class="hl-mk">' + hm[1] + '</span>' + inl(hm[2]);
    const bq = esc.match(/^(&gt;\s?)(.*)$/);
    if (bq) return '<span class="hl-mk">' + bq[1] + '</span>' + inl(bq[2]);
    const lm = esc.match(/^(\s*[-*+] |\s*\d+\.)\s+(.*)$/);
    if (lm) return '<span class="hl-mk">' + lm[1] + '</span>' + inl(lm[2]);
    return inl(esc);
  }).join('\n');
}

function renderHighlight(content) {
  const hlEl = document.getElementById('veHighlight');
  const lnEl = document.getElementById('veLnNums');
  if (!hlEl || !lnEl) return;
  const lines = (content || '').replace(/\r\n?/g, '\n').split('\n');
  hlEl.innerHTML = hlMd(content);
  const totalLines = Math.max(lines.length, 1);
  let lnHtml = '';
  for (let i = 1; i <= totalLines; i++) lnHtml += i + '\n';
  lnEl.textContent = lnHtml;
}

// ── Preview toggle ───────────────────────────────────────────
// 布局模式由顶栏下拉单点控制（DESIGN 3.2）：default=分屏 / editor-only=仅编辑 / preview-only=仅预览
let layoutMode = localStorage.getItem('ve_layout') || 'default';

function setLayout(mode) {
  layoutMode = mode;
  localStorage.setItem('ve_layout', mode);
  if (location.hash === '#/editor') renderEditor();
}

setInterval(() => {
  const c = document.getElementById('veClock');
  if (c) c.textContent = new Date().toLocaleTimeString();
}, 1000);

// ── Login / Register ─────────────────────────────────────────
let remoteAccessOn = false;

async function renderLogin() {
  // 探测远程访问是否开启（公开接口，无需登录）
  try {
    const r = await fetch('/api/public/config');
    if (r.ok) {
      const c = await r.json();
      // 仅远程访问开启且非本地访问时才要求访问码
      remoteAccessOn = c.remote_access && !c.is_local;
    }
  } catch (e) {}
  document.getElementById('app').innerHTML =
    '<div class="container d-flex align-items-center justify-content-center h-100">' +
      '<div class="card shadow-sm" style="width:100%;max-width:400px">' +
        '<div class="card-body p-4">' +
          '<div class="text-center mb-4">' +
            '<i class="bi bi-journal-richtext" style="font-size:2rem;color:var(--ve-accent)"></i>' +
            '<h4 class="mt-2 mb-1" style="color:var(--ve-accent)">VanillaEditor</h4>' +
            '<p class="text-secondary small mb-0">分布式多用户离线 Markdown 编辑器</p>' +
          '</div>' +
          '<form onsubmit="handleAuth(event)">' +
            '<div class="mb-3">' +
              '<label class="form-label small" for="u">用户名</label>' +
              '<input type="text" class="form-control" id="u" placeholder="用户名" required autofocus>' +
            '</div>' +
            '<div class="mb-3">' +
              '<label class="form-label small" for="p">密码</label>' +
              '<input type="password" class="form-control" id="p" placeholder="密码" required>' +
            '</div>' +
            (remoteAccessOn ?
            '<div class="mb-3">' +
              '<label class="form-label small" for="ac"><i class="bi bi-key me-1"></i>远程访问码</label>' +
              '<input type="password" class="form-control" id="ac" placeholder="远程访问时必填" autocomplete="off">' +
              '<div class="form-text small">检测到远程访问已开启（局域网），请输入访问码' + (isRegister ? '（注册后自动登录同样需要）' : '') + '</div>' +
            '</div>' : '') +
            (isRegister ?
            '<div class="mb-3">' +
              '<label class="form-label small" for="cp">确认密码</label>' +
              '<input type="password" class="form-control" id="cp" placeholder="确认密码">' +
            '</div>' : '') +
            (loginError ? '<div class="alert alert-danger py-2 small" role="alert">' + esc(loginError) + '</div>' : '') +
            '<button type="submit" class="btn btn-primary w-100 mb-2" id="loginBtn">' +
              '<i class="bi ' + (isRegister ? 'bi-person-plus' : 'bi-box-arrow-in-right') + ' me-1"></i>' + (isRegister ? '注册' : '登录') +
            '</button>' +
            '<button type="button" class="btn btn-link w-100 text-secondary" onclick="toggleAuthMode()">' +
              (isRegister ? '已有账号？返回登录' : '还没有账号？点击注册') +
            '</button>' +
            '<div class="text-center text-secondary" style="font-size:11px">VanillaEditor ' + VE_VERSION + '</div>' +
          '</form>' +
        '</div>' +
      '</div>' +
    '</div>';
}

function toggleAuthMode() {
  isRegister = !isRegister;
  loginError = '';
  renderLogin();
}

async function handleAuth(e) {
  e.preventDefault();
  const u = document.getElementById('u').value.trim();
  const p = document.getElementById('p').value;
  const ac = document.getElementById('ac');
  const cp = document.getElementById('cp');
  loginError = '';
  const btn = document.getElementById('loginBtn');
  btn.disabled = true; btn.innerHTML = '<span class="spinner-border spinner-border-sm me-1"></span>处理中...';
  try {
    if (isRegister) {
      if (cp && cp.value !== p) { loginError = '两次输入的密码不一致'; renderLogin(); return; }
      await apiFetch('/auth/init', { method: 'POST', body: JSON.stringify({ username: u, password: p }) });
    }
    const body = { username: u, password: p };
    if (ac && ac.value) body.access_code = ac.value;
    const r = await apiFetch('/auth/login', { method: 'POST', body: JSON.stringify(body) });
    if (r) { auth.login(r.token, r.username); Router.go('#/editor'); }
  } catch (err) {
    loginError = err.message || '操作失败';
    renderLogin();
  }
}

// ── File operations ──────────────────────────────────────────
let lastDocsJson = '';

async function loadFiles() {
  const data = await apiFetch('/docs');
  if (!data) return;
  sidebarDocs = data;
  lastDocsJson = JSON.stringify(data);
  if (data.length > 0 && !editor.activeDocId) {
    const first = data[0];
    editor.activeDocId = first.id;
    if (first.children && first.children.length > 0) await openFile(first.id, first.children[0].path);
  }
}

async function loadWorkspaces() {
  try {
    const data = await apiFetch('/workspaces');
    if (data) workspaces = data;
  } catch (e) { workspaces = []; }
}

async function openWorkspace(path) {
  if (!path) return toast('请输入目录路径', 'err');
  const r = await apiFetch('/workspaces', { method: 'POST', body: JSON.stringify({ path }) });
  if (r && r.id) {
    toast('工作区已打开：' + r.name, 'ok');
    apiFetch('/workspace/last', { method: 'POST', body: JSON.stringify({ doc_id: r.id }) }).catch(() => {});
    await loadWorkspaces();
    renderEditor();
  } else {
    toast('打开失败：' + (r && r.error ? r.error : '未知错误'), 'err');
  }
}

async function closeWorkspace(docId) {
  showConfirm('关闭工作区', '关闭工作区「' + esc(docId) + '」？\n未提交的更改将被保存。', async () => {
    try {
      await apiFetch('/workspaces/' + encodeURIComponent(docId), { method: 'DELETE' });
      toast('工作区已关闭', 'ok');
      await loadWorkspaces();
      renderEditor();
    } catch (e) { toast('关闭失败：' + e.message, 'err'); }
  });
}

let wsBrowsePath = '';
let wsFileCache = {};
let wsHistory = [];
let wsHistoryIdx = -1;
let wsDefaultRoot = '';

async function openWorkspaceModal() {
  const data = await apiFetch('/workspaces');
  if (data) workspaces = data;
  if (!wsDefaultRoot) wsDefaultRoot = '/';
  wsBrowsePath = wsDefaultRoot;
  wsHistory = [wsDefaultRoot];
  wsHistoryIdx = 0;
  const dialogHtml =
    '<div class="mb-3">' +
      '<label class="form-label small text-secondary">服务器路径</label>' +
      '<div class="input-group input-group-sm">' +
        '<input class="form-control" id="wsPathInput" value="' + esc(wsBrowsePath) + '" onkeydown="if(event.key===\'Enter\'){event.preventDefault();wsJumpToPath();}">' +
        '<button class="btn btn-outline-secondary" type="button" onclick="wsJumpToPath()" title="跳转到该路径"><i class="bi bi-arrow-right"></i></button>' +
      '</div>' +
    '</div>' +
    '<div class="d-flex gap-1 mb-3 flex-wrap">' +
      '<button class="btn btn-sm btn-outline-secondary" onclick="wsGoDefault()" title="回到默认工作区"><i class="bi bi-house"></i> 默认</button>' +
      '<button class="btn btn-sm btn-outline-secondary" onclick="wsGoParent()" id="wsBtnParent" title="返回上级"><i class="bi bi-arrow-up"></i> 上级</button>' +
      '<button class="btn btn-sm btn-outline-secondary" onclick="wsGoNext()" id="wsBtnNext" title="下一级"><i class="bi bi-arrow-right"></i> 下级</button>' +
      '<button class="btn btn-sm btn-outline-secondary" onclick="wsGoBack()" id="wsBtnBack" title="上一步"><i class="bi bi-arrow-left"></i> 历史</button>' +
    '</div>' +
    '<div class="border border-secondary-subtle rounded overflow-auto" style="max-height:320px" id="wsDirList"></div>';
  showModal('选择工作区', dialogHtml,
    '<button class="btn btn-sm btn-outline-secondary" onclick="closeModal()">取消</button>' +
    '<button class="btn btn-sm btn-primary" onclick="confirmOpenWorkspace()">打开</button>');
  renderWorkspaceDialog();
}

async function renderWorkspaceDialog() {
  const container = document.getElementById('wsDirList');
  if (!container) return;
  const r = await apiFetch('/fs/children', { method: 'POST', body: JSON.stringify({ path: wsBrowsePath }) });
  if (!r || (!r.dirs && !r.files)) {
    container.innerHTML = '<div class="text-secondary small p-3">无法读取目录内容</div>';
    return;
  }
  let html = '';
  (r.dirs || []).forEach(d => {
    html += '<div class="ve-ws-item py-2 px-3 border-bottom border-secondary-subtle cursor-pointer" onclick="wsOpenDir(\'' + esc(d.path) + '\')">' +
      '<i class="bi bi-folder2 me-2 text-warning"></i>' + esc(d.name) + '</div>';
  });
  (r.files || []).slice(0, 80).forEach(f => {
    html += '<div class="ve-ws-item py-1 px-3 border-bottom border-secondary-subtle text-secondary small">' +
      '<i class="bi bi-file-earmark me-2"></i>' + esc(f.name) +
      '<span class="ms-2">' + formatSize(f.size) + '</span></div>';
  });
  if ((r.files || []).length > 80) {
    html += '<div class="px-3 py-2 text-secondary small">… 还有 ' + ((r.files.length || 0) - 80) + ' 个文件</div>';
  }
  container.innerHTML = html || '<div class="text-secondary small p-3">该目录为空</div>';
  // 更新按钮状态
  const isAtDefault = wsBrowsePath === wsDefaultRoot || wsBrowsePath === '/';
  const canGoParent = !isAtDefault;
  const canGoBack = wsHistoryIdx > 0;
  const canGoNext = wsHistoryIdx < wsHistory.length - 1;
  const inp = document.getElementById('wsPathInput');
  if (inp) inp.value = wsBrowsePath;
  const btnParent = document.getElementById('wsBtnParent');
  if (btnParent) btnParent.disabled = !canGoParent;
  const btnNext = document.getElementById('wsBtnNext');
  if (btnNext) btnNext.disabled = !canGoNext;
  const btnBack = document.getElementById('wsBtnBack');
  if (btnBack) btnBack.disabled = !canGoBack;
}

function formatSize(bytes) {
  if (!bytes) return '';
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / 1024 / 1024).toFixed(1) + ' MB';
}

function wsGoDefault() { wsNavigateTo(wsDefaultRoot); }
function wsJumpToPath() {
  const inp = document.getElementById('wsPathInput');
  const p = inp ? inp.value.trim() : wsBrowsePath;
  if (!p) return toast('请输入路径', 'err');
  wsNavigateTo(p);
}
function wsGoParent() {
  if (wsBrowsePath === wsDefaultRoot || wsBrowsePath === '/') return;
  const parts = wsBrowsePath.replace(/\\/g, '/').split('/').filter(Boolean);
  parts.pop();
  wsNavigateTo(parts.length ? parts.join('/') : wsDefaultRoot);
}
function wsGoNext() {
  if (wsHistoryIdx < wsHistory.length - 1) {
    wsHistoryIdx++;
    wsBrowsePath = wsHistory[wsHistoryIdx];
    renderWorkspaceDialog();
  }
}
function wsGoBack() {
  if (wsHistoryIdx > 0) {
    wsHistoryIdx--;
    wsBrowsePath = wsHistory[wsHistoryIdx];
    renderWorkspaceDialog();
  }
}
function wsOpenDir(path) { wsNavigateTo(path); }
function wsNavigateTo(path) {
  path = path.replace(/\\/g, '/');
  if (wsBrowsePath !== path) {
    wsHistory = wsHistory.slice(0, wsHistoryIdx + 1);
    wsHistory.push(path);
    wsHistoryIdx = wsHistory.length - 1;
  }
  wsBrowsePath = path;
  renderWorkspaceDialog();
}

async function confirmOpenWorkspace() {
  const pathInput = document.getElementById('wsPathInput');
  const path = pathInput ? pathInput.value.trim() : wsBrowsePath;
  closeModal();
  await openWorkspace(path);
}

async function selectWorkspace(docId) {
  editor.activeDocId = docId;
  editor.activeFilePath = '';
  editor.content = '';
  editor.unsaved = false;
  await loadGitData();
  if (!wsFileCache[docId]) {
    try { wsFileCache[docId] = (await apiFetch('/files/' + docId)) || []; } catch (e) { wsFileCache[docId] = []; }
  }
  renderEditor();
}

function toggleWorkspace(docId) {
  expandedWorkspaces[docId] = !expandedWorkspaces[docId];
  if (expandedWorkspaces[docId] && !wsFileCache[docId]) {
    apiFetch('/files/' + docId).then(files => {
      wsFileCache[docId] = files || [];
      if (expandedWorkspaces[docId]) renderEditor();
    }).catch(() => { wsFileCache[docId] = []; });
  }
  editor.activeDocId = docId;
  renderEditor();
}

async function refreshSidebar() {
  if (!auth.isLoggedIn || location.hash !== '#/editor') return;
  let data;
  try { data = await apiFetch('/docs'); } catch (e) { return; }
  if (!data) return;
  const j = JSON.stringify(data);
  if (j === lastDocsJson) {
    await loadWorkspaces();
    return;
  }
  sidebarDocs = data;
  lastDocsJson = j;
  wsFileCache = {};
  for (const ws of workspaces) {
    try { wsFileCache[ws.id] = (await apiFetch('/files/' + ws.id)) || []; } catch (e) {}
  }
  const ae = document.activeElement;
  const typing = ae && (ae.tagName === 'TEXTAREA' || ae.tagName === 'INPUT');
  const modalOpen = !!document.querySelector('.modal.show');
  const ocOpen = !!document.querySelector('.offcanvas.show');
  if (typing || modalOpen || ocOpen) return;
  if (editor.activeDocId) {
    const doc = data.find(d => d.id === editor.activeDocId);
    if (!doc) {
      editor.activeDocId = ''; editor.activeFilePath = ''; editor.content = ''; editor.unsaved = false;
    } else if (editor.activeFilePath && !(doc.children || []).some(f => f.path === editor.activeFilePath)) {
      editor.activeFilePath = ''; editor.content = ''; editor.unsaved = false;
    }
  }
  renderEditor();
}
setInterval(refreshSidebar, 4000);
window.addEventListener('focus', refreshSidebar);
setInterval(() => { if (auth.isLoggedIn && location.hash === '#/editor') loadSyncStatus(); }, 10000);
window.addEventListener('focus', () => { if (auth.isLoggedIn) loadSyncStatus(); });

async function openFile(docId, filePath) {
  editor.activeDocId = docId;
  editor.activeFilePath = filePath;
  // 记录"上次工作区"（跨设备自动恢复，DESIGN 4.3.5）：fire-and-forget 不阻塞打开
  apiFetch('/workspace/last', { method: 'POST', body: JSON.stringify({ doc_id: docId }) }).catch(() => {});
  const r = await apiFetch('/files/' + docId + '/' + encodeURIComponent(filePath));
  if (r) {
    editor.content = r.content;
    editor.fileSha = r.sha;
    editor.unsaved = false;
  }
  const tabId = docId + '::' + filePath;
  openTabs = openTabs.filter(t => t.id !== tabId);
  openTabs.unshift({ id: tabId, docId, filePath, label: filePath.split('/').pop(), content: r ? r.content : '', unsaved: false, scrollPos: 0 });
  activeTabId = tabId;
  // v0.6.1：移动端打开文件后自动收起抽屉（用户预期：选中文件即可阅读内容；
  // 浏览文件树——展开/收起文件夹——不关闭，由 renderEditor 的抽屉保持机制承担）
  if (window.innerWidth < 992) {
    const sb = document.getElementById('veSidebar');
    if (sb && sb.classList.contains('show')) {
      sb.classList.remove('show');
      document.querySelector('.offcanvas-backdrop')?.remove();
      document.body.classList.remove('modal-open');
    }
  }
  if (location.hash !== '#/editor') { Router.go('#/editor'); return; }
  renderEditor();
}

function closeTab(tabId) {
  const idx = openTabs.findIndex(t => t.id === tabId);
  if (idx === -1) return;
  const wasActive = tabId === activeTabId;
  const closingTab = openTabs[idx];
  if (closingTab) {
    closingTab.content = editor.content;
    const ta = document.getElementById('veEditor');
    if (ta) closingTab.scrollPos = ta.scrollTop;
  }
  openTabs.splice(idx, 1);
  if (wasActive) {
    if (openTabs.length > 0) {
      activeTabId = openTabs[0].id;
      const t = openTabs[0];
      editor.activeDocId = t.docId;
      editor.activeFilePath = t.filePath;
      editor.content = t.content || '';
      editor.unsaved = false;
    } else {
      editor.activeDocId = ''; editor.activeFilePath = ''; editor.content = ''; editor.unsaved = false;
    }
  }
  renderEditor();
}

function switchTab(tabId) {
  if (tabId === activeTabId) return;
  const cur = openTabs.find(t => t.id === activeTabId);
  if (cur) {
    cur.content = editor.content;
    const ta = document.getElementById('veEditor');
    if (ta) cur.scrollPos = ta.scrollTop;
  }
  const idx = openTabs.findIndex(t => t.id === tabId);
  if (idx === -1) return;
  activeTabId = tabId;
  const t = openTabs[idx];
  editor.activeDocId = t.docId;
  editor.activeFilePath = t.filePath;
  editor.content = t.content || '';
  editor.unsaved = t.unsaved || false;
  renderEditor();
  if (t.scrollPos != null && t.scrollPos > 0) {
    setTimeout(() => {
      const ta = document.getElementById('veEditor');
      if (ta) ta.scrollTop = t.scrollPos;
    }, 50);
  }
}

async function createFolder() {
  showInput('新建文件夹', '文件夹名称', 'my-folder', async name => {
    const r = await apiFetch('/docs', { method: 'POST', body: JSON.stringify({ name: name, folder: true }) });
    if (r) {
      expandedDocs[r.id] = true;
      await loadFiles();
      renderEditor();
      toast('文件夹已创建', 'ok');
    }
  });
}

async function createFile() {
  showInput('新建文件', '文件名称（如 note.md）', 'note.md', async name => {
    if (editor.activeDocId) {
      await apiFetch('/files/' + editor.activeDocId + '/' + encodeURIComponent(name), {
        method: 'PUT', body: JSON.stringify({ content: '' })
      });
      await loadFiles();
      await openFile(editor.activeDocId, name);
    } else {
      const r = await apiFetch('/docs', { method: 'POST', body: JSON.stringify({ name: name, content: '' }) });
      if (r) { await loadFiles(); await openFile(r.id, r.name); }
    }
    renderEditor();
  });
}

async function deleteDoc(docId) {
  showConfirm('删除文档', '确定删除文档「' + esc(docId) + '」？其 Git 历史将一并删除。', async () => {
    try {
      const r = await apiFetch('/docs/' + encodeURIComponent(docId), { method: 'DELETE' });
      if (!r) return;
    } catch (e) {
      toast('删除失败：' + e.message, 'err');
      return;
    }
    delete expandedDocs[docId];
    openTabs = openTabs.filter(t => t.docId !== docId);
    if (editor.activeDocId === docId) {
      editor.activeDocId = ''; editor.activeFilePath = ''; editor.content = ''; editor.unsaved = false;
    }
    await loadFiles();
    renderEditor();
    toast('已删除', 'ok');
  });
}

// ── Git operations ───────────────────────────────────────────
async function loadGitData() {
  if (!editor.activeDocId) return;
  try { const r = await apiFetch('/status/' + editor.activeDocId); if (r && r.branch) editor.gitBranch = r.branch; } catch (e) {}
  try { const r = await apiFetch('/history/' + editor.activeDocId); if (r) commits = r; } catch (e) {}
  await loadSyncStatus();
}

async function loadSyncStatus() {
  if (!editor.activeDocId) return;
  try {
    const r = await apiFetch('/sync/status?doc_id=' + encodeURIComponent(editor.activeDocId));
    if (r) { syncStatus = r; remotes = r.remotes || []; }
  } catch (e) { syncStatus = null; }
}

async function refreshSyncStatus() {
  await loadSyncStatus();
  if (location.hash === '#/editor') renderEditor();
  else if (location.hash === '#/setting') renderSetting();
}

async function pullGit() {
  if (!editor.activeDocId) return toast('请先选择文档', 'err');
  const r = await apiFetch('/sync/pull', { method: 'POST', body: JSON.stringify({ doc_id: editor.activeDocId }) });
  if (r && r.ok !== false) { await loadGitData(); toast('拉取成功', 'ok'); if (location.hash === '#/editor') renderEditor(); }
  else toast(cleanGitError(r && r.error), 'err');
}

async function pushGit() {
  if (!editor.activeDocId) return toast('请先选择文档', 'err');
  if (editor.unsaved) await saveNow();
  const r = await apiFetch('/sync/push', { method: 'POST', body: JSON.stringify({ doc_id: editor.activeDocId }) });
  if (r && r.ok !== false) { await loadGitData(); toast('推送成功', 'ok'); }
  else toast(cleanGitError(r && r.error), 'err');
}

async function fetchAllRemotes() {
  if (!editor.activeDocId) return toast('请先选择文档', 'err');
  const r = await apiFetch('/sync/fetch', { method: 'POST', body: JSON.stringify({ doc_id: editor.activeDocId }) });
  if (r && r.ok !== false) { await refreshSyncStatus(); toast('已获取远端最新状态', 'ok'); }
  else toast(cleanGitError(r && r.error), 'err');
}

async function pushToRemote(name) {
  if (!editor.activeDocId) return toast('请先选择文档', 'err');
  if (editor.unsaved) await saveNow();
  const r = await apiFetch('/sync/push/' + encodeURIComponent(name), { method: 'POST', body: JSON.stringify({ doc_id: editor.activeDocId }) });
  if (r && r.ok !== false) { await refreshSyncStatus(); toast('已推送到 ' + name, 'ok'); }
  else toast(cleanGitError(r && r.error), 'err');
}

async function pullFromRemote(name) {
  if (!editor.activeDocId) return toast('请先选择文档', 'err');
  const r = await apiFetch('/sync/pull/' + encodeURIComponent(name), { method: 'POST', body: JSON.stringify({ doc_id: editor.activeDocId }) });
  if (r && r.ok !== false) { await loadGitData(); toast('已从 ' + name + ' 拉取', 'ok'); if (location.hash === '#/editor') renderEditor(); }
  else toast(cleanGitError(r && r.error), 'err');
}

async function commitGit() {
  if (!editor.activeDocId) return toast('请先选择文档', 'err');
  if (!commitMsg.trim()) return toast('请输入提交信息', 'err');
  const r = await apiFetch('/commit', { method: 'POST', body: JSON.stringify({ doc_id: editor.activeDocId, message: commitMsg }) });
  if (r && r.ok) { commitMsg = ''; await loadGitData(); toast('提交成功', 'ok'); if (location.hash === '#/editor') renderEditor(); }
  else toast('提交失败', 'err');
}

async function syncRemote() {
  if (!editor.activeDocId) return toast('请先选择文档', 'err');
  if (editor.unsaved) {
    await saveNow();
    if (editor.unsaved) return toast('保存失败，无法同步', 'err');
  }
  toast('正在同步…', 'info');
  await pullGit();
  await pushGit();
  await refreshSyncStatus();
}

async function addRemote() {
  const input = document.getElementById('newRemoteUrl');
  const url = input.value.trim();
  if (!url) return;
  if (!editor.activeDocId) return toast('请先在编辑器中打开一个文档', 'err');
  try {
    const r = await apiFetch('/sync/remote', { method: 'POST', body: JSON.stringify({ doc_id: editor.activeDocId, name: 'remote-' + Date.now().toString(36), url: url }) });
    if (r) { input.value = ''; toast('远端已添加', 'ok'); await refreshSyncStatus(); renderSetting(); }
  } catch (e) { toast('添加失败：' + e.message, 'err'); }
}

async function removeRemote(name) {
  if (!editor.activeDocId) return;
  await apiFetch('/sync/remote/' + encodeURIComponent(name), { method: 'DELETE', body: JSON.stringify({ doc_id: editor.activeDocId }) });
  await refreshSyncStatus();
  renderSetting();
}

// ── Menu actions ─────────────────────────────────────────────
function setPanel(panel) {
  // 移动端面板按钮：点击"非展开"状态 → 打开抽屉；再次点击"当前已展开"面板的按钮 → 收起。
  // v0.6.1：抽屉 show 状态的跨重建保持已统一收敛到 renderEditor（重建前记录、重建后恢复），
  // 此处只负责开/关的意图表达。
  const wasActive = activePanel === panel;
  const oldEl = document.getElementById('veSidebar');
  const wasShown = !!(oldEl && oldEl.classList.contains('show') && window.innerWidth < 992);
  activePanel = panel;
  renderEditor();
  if (window.innerWidth >= 992) return;
  const el = document.getElementById('veSidebar');
  if (!el) return;
  if (wasActive && wasShown) {
    // 再次点击当前面板 → 收起。手动移除（renderEditor 恢复时是手动 add 的 show 类，
    // Bootstrap 实例内部 _isShown 不同步，oc.hide() 会因"未显示"直接返回）
    el.classList.remove('show');
    document.querySelector('.offcanvas-backdrop')?.remove();
    document.body.classList.remove('modal-open');
  } else if (!wasShown) {
    window.bootstrap?.Offcanvas.getOrCreateInstance(el).show();
  }
  // 打开状态下切换面板：renderEditor 已保持抽屉，无需动作
}

function initOffcanvasDelegate() {
  document.addEventListener('click', e => {
    if (!e.target.closest('#veSidebarClose')) return;
    const el = document.getElementById('veSidebar');
    if (el) {
      el.classList.remove('show');
      document.querySelector('.offcanvas-backdrop')?.remove();
      document.body.classList.remove('modal-open');
    }
  });
  document.addEventListener('click', e => {
    if (!e.target.closest('#veSidebarToggler')) return;
    e.preventDefault();
    const el = document.getElementById('veSidebar');
    if (!el) return;
    if (el.classList.contains('show')) {
      el.classList.remove('show');
      document.querySelector('.offcanvas-backdrop')?.remove();
      document.body.classList.remove('modal-open');
    } else {
      el.classList.add('show');
      const bp = document.createElement('div');
      bp.className = 'offcanvas-backdrop fade';
      document.body.appendChild(bp);
      requestAnimationFrame(() => bp.classList.add('show'));
      document.body.classList.add('modal-open');
    }
  });
}
initOffcanvasDelegate();

function closeMenuOffcanvas() {
  ['veMenuOffcanvas', 'veSettingsMenuOffcanvas'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.classList.remove('show');
  });
  document.querySelector('.offcanvas-backdrop')?.remove();
  document.body.classList.remove('modal-open');
}

document.addEventListener('click', e => {
  if (e.target.closest('#veMenuToggler')) {
    e.preventDefault();
    const el = document.getElementById('veMenuOffcanvas');
    if (!el) return;
    if (el.classList.contains('show')) {
      el.classList.remove('show');
      document.querySelector('.offcanvas-backdrop')?.remove();
      document.body.classList.remove('modal-open');
    } else {
      el.classList.add('show');
      const bp = document.createElement('div');
      bp.className = 'offcanvas-backdrop fade';
      document.body.appendChild(bp);
      requestAnimationFrame(() => bp.classList.add('show'));
      document.body.classList.add('modal-open');
    }
    return;
  }
  if (e.target.closest('#veMenuClose')) { closeMenuOffcanvas(); return; }
  if (e.target.closest('#veSettingsToggler')) {
    e.preventDefault();
    const el = document.getElementById('veSettingsMenuOffcanvas');
    if (!el) return;
    if (el.classList.contains('show')) {
      el.classList.remove('show');
      document.querySelector('.offcanvas-backdrop')?.remove();
      document.body.classList.remove('modal-open');
    } else {
      el.classList.add('show');
      const bp = document.createElement('div');
      bp.className = 'offcanvas-backdrop fade';
      document.body.appendChild(bp);
      requestAnimationFrame(() => bp.classList.add('show'));
      document.body.classList.add('modal-open');
    }
    return;
  }
  if (e.target.closest('#veSettingsMenuClose')) { closeMenuOffcanvas(); return; }
});

function toggleDoc(docId) {
  expandedDocs[docId] = !expandedDocs[docId];
  renderEditor();
}

function logout() {
  auth.logout();
  Router.go('#/login');
}

function showModal(title, body, footer) {
  closeModal();
  const el = document.createElement('div');
  el.className = 'modal fade';
  el.id = 'veModal';
  el.tabIndex = -1;
  el.innerHTML =
    '<div class="modal-dialog modal-dialog-scrollable modal-dialog-centered"><div class="modal-content">' +
      '<div class="modal-header py-2">' +
        '<h5 class="modal-title fs-6">' + title + '</h5>' +
        '<button type="button" class="btn-close" data-bs-dismiss="modal" aria-label="关闭"></button>' +
      '</div>' +
      '<div class="modal-body">' + body + '</div>' +
      (footer ? '<div class="modal-footer py-2">' + footer + '</div>' : '') +
    '</div></div>';
  document.body.appendChild(el);
  el.addEventListener('hidden.bs.modal', () => el.remove());
  new bootstrap.Modal(el).show();
}

function closeModal() {
  const el = document.getElementById('veModal');
  if (el) { const m = bootstrap.Modal.getInstance(el); if (m) m.hide(); }
}

// ── 模态框替代原生 prompt/confirm ──────────────────────────────
function showConfirm(title, message, onConfirm) {
  showModal(title,
    '<div class="text-danger">' + esc(message) + '</div>',
    '<button type="button" class="btn btn-sm btn-outline-secondary" data-bs-dismiss="modal">取消</button>' +
    '<button type="button" class="btn btn-sm btn-danger" id="veConfirmBtn">确认</button>');
  document.getElementById('veConfirmBtn').addEventListener('click', () => {
    closeModal();
    if (onConfirm) onConfirm();
  });
}

function showInput(title, label, placeholder, onSubmit) {
  showModal(title,
    '<label class="form-label small">' + esc(label) + '</label>' +
    '<input class="form-control form-control-sm" id="veInputVal" placeholder="' + esc(placeholder) + '" autofocus>',
    '<button type="button" class="btn btn-sm btn-outline-secondary" data-bs-dismiss="modal">取消</button>' +
    '<button type="button" class="btn btn-sm btn-primary" id="veInputSubmit">确定</button>');
  const inp = document.getElementById('veInputVal');
  const btn = document.getElementById('veInputSubmit');
  function doSubmit() {
    const v = inp.value.trim();
    if (v) { closeModal(); onSubmit(v); }
    else inp.focus();
  }
  btn.addEventListener('click', doSubmit);
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') doSubmit(); });
}

function menuOpen() {
  if (sidebarDocs.length === 0) return showModal('打开文档', '<div class="text-secondary small">暂无文档，请先新建或导入</div>');
  const body = sidebarDocs.map(doc =>
    '<div class="fw-semibold small text-secondary mb-1">' + esc(doc.name) + '</div>' +
    ((doc.children || []).map(f =>
      '<button class="btn btn-sm btn-outline-secondary w-100 text-start mb-1" onclick="modalOpenFile(\'' + esc(doc.id) + '\',\'' + esc(f.path) + '\')">' +
        '<i class="bi bi-file-earmark-text me-1"></i>' + esc(f.path) +
      '</button>').join('') || '<div class="text-secondary small mb-2">（空）</div>')
  ).join('<hr class="my-2">');
  showModal('打开文档', body);
}

function modalOpenFile(docId, path) { closeModal(); openFile(docId, path); }

function menuImport() {
  const inp = document.createElement('input');
  inp.type = 'file';
  inp.accept = '.md,.markdown,.txt';
  inp.multiple = true;
  inp.onchange = async () => {
    for (const f of inp.files) {
      const text = await f.text();
      await apiFetch('/docs', { method: 'POST', body: JSON.stringify({ name: f.name, content: text }) });
    }
    toast('导入完成', 'ok');
    await loadFiles();
    renderEditor();
  };
  inp.click();
}

async function saveNow() {
  if (!editor.activeDocId || !editor.activeFilePath) return toast('未打开文件', 'err');
  clearTimeout(saveTimer);
  const r = await apiFetch('/files/' + editor.activeDocId + '/' + encodeURIComponent(editor.activeFilePath), {
    method: 'PUT', body: JSON.stringify({ content: editor.content })
  });
  if (r) {
    editor.unsaved = false;
    const t = openTabs.find(t => t.id === activeTabId);
    if (t) t.unsaved = false;
    const activeDot = document.querySelector('.ve-tab.on .ve-unsaved-dot');
    if (activeDot) activeDot.classList.add('d-none');
    const ub = document.getElementById('veUnsavedBar');
    if (ub) ub.classList.add('d-none');
    toast('已保存', 'ok');
    // Report stats: calculate words added this session
    try {
      const prevLen = parseInt(sessionStorage.getItem('ve_last_save_len') || '0', 10);
      const curLen = editor.content.length;
      const wordsAdded = Math.max(0, curLen - prevLen);
      sessionStorage.setItem('ve_last_save_len', String(curLen));
      const today = new Date().toISOString().slice(0, 10);
      await apiFetch('/stats/report', {
        method: 'POST',
        body: JSON.stringify({ date: today, words_added: wordsAdded })
      });
    } catch (e) { /* non-fatal: don't block save */ }
  }
}

async function menuSaveAs() {
  showInput('另存为', '新文档名（如 copy.md）', 'copy.md', async name => {
    const r = await apiFetch('/docs', { method: 'POST', body: JSON.stringify({ name: name, content: editor.content }) });
    if (r) {
      await loadFiles();
      await openFile(r.id, r.name);
      toast('已另存为 ' + name, 'ok');
    }
  });
}

function needDoc() {
  if (!editor.activeDocId) { toast('请先打开一个文档', 'err'); return false; }
  return true;
}

async function menuGitConfig() {
  if (!needDoc()) return;
  const cfg = await apiFetch('/git/config?doc_id=' + encodeURIComponent(editor.activeDocId));
  showModal('设置 Git 基础信息',
    '<div class="mb-2"><label class="form-label small">user.name</label>' +
    '<input class="form-control form-control-sm" id="gName" value="' + esc(cfg.name) + '"></div>' +
    '<div class="mb-1"><label class="form-label small">user.email</label>' +
    '<input class="form-control form-control-sm" id="gEmail" value="' + esc(cfg.email) + '"></div>' +
    '<div class="text-secondary small">用于提交记录的作者身份，仅作用于当前文档仓库</div>',
    '<button class="btn btn-primary btn-sm" onclick="saveGitConfig()">保存</button>');
}

async function saveGitConfig() {
  const r = await apiFetch('/git/config', {
    method: 'POST',
    body: JSON.stringify({ doc_id: editor.activeDocId, name: document.getElementById('gName').value.trim(), email: document.getElementById('gEmail').value.trim() })
  });
  if (r && r.ok) { closeModal(); toast('Git 信息已保存', 'ok'); }
  else toast('保存失败', 'err');
}

async function menuRemotes() {
  if (!needDoc()) return;
  const status = await apiFetch('/sync/status?doc_id=' + encodeURIComponent(editor.activeDocId));
  const list = (status && status.remotes) || [];
  const tr = status && status.tracking;
  const body =
    (tr ?
      '<div class="border border-secondary-subtle rounded p-2 mb-3 small">' +
        '<div class="d-flex align-items-center mb-1"><i class="bi bi-diagram-3 me-1"></i><span class="fw-semibold">' + esc(tr.branch) + '</span>' +
          (tr.synced ? '<span class="badge text-bg-success ms-1">已同步</span>' :
           tr.ahead > 0 ? '<span class="badge text-bg-warning ms-1">↑' + tr.ahead + '</span>' :
           tr.behind > 0 ? '<span class="badge text-bg-info ms-1">↓' + tr.behind + '</span>' : '') + '</div>' +
        '<div class="text-secondary">' + (tr.remote ? '跟踪 ' + esc(tr.remote) + ' · 本地领先 ' + tr.ahead + ' · 远端领先 ' + tr.behind : '未设置上游分支') + '</div>' +
      '</div>' : '') +
    '<div class="input-group mb-3">' +
      '<input id="mRemoteUrl" class="form-control form-control-sm" placeholder="http://192.168.1.x:5000">' +
      '<button class="btn btn-primary btn-sm" onclick="modalAddRemote()"><i class="bi bi-plus-lg"></i></button>' +
    '</div>' +
    ((list || []).length ? list.map(r =>
      '<div class="d-flex align-items-center gap-2 py-1 border-bottom border-secondary-subtle small">' +
        '<i class="bi bi-router text-secondary"></i>' +
        '<span class="flex-grow-1 text-truncate">' + esc(r.name) + '</span>' +
        '<span class="text-secondary text-truncate" style="max-width:45%">' + esc(r.url) + '</span>' +
        '<button class="btn btn-sm btn-outline-secondary py-0" title="拉取" onclick="pullFromRemote(\'' + esc(r.name) + '\');closeModal()"><i class="bi bi-cloud-download"></i></button>' +
        '<button class="btn btn-sm btn-outline-secondary py-0" title="推送" onclick="pushToRemote(\'' + esc(r.name) + '\');closeModal()"><i class="bi bi-cloud-upload"></i></button>' +
        '<button class="btn btn-sm btn-outline-danger py-0" onclick="modalDelRemote(\'' + esc(r.name) + '\')"><i class="bi bi-x-lg"></i></button>' +
      '</div>').join('') : '<div class="text-secondary small">暂无远端设备</div>');
  showModal('配置远程仓库', body);
}

async function modalAddRemote() {
  const url = document.getElementById('mRemoteUrl').value.trim();
  if (!url) return;
  await apiFetch('/sync/remote', { method: 'POST', body: JSON.stringify({ doc_id: editor.activeDocId, name: 'remote-' + Date.now().toString(36), url: url }) });
  closeModal();
  await refreshSyncStatus();
  setTimeout(menuRemotes, 300);
}

async function modalDelRemote(name) {
  await apiFetch('/sync/remote/' + encodeURIComponent(name), { method: 'DELETE', body: JSON.stringify({ doc_id: editor.activeDocId }) });
  closeModal();
  await refreshSyncStatus();
  setTimeout(menuRemotes, 300);
}

async function menuNewBranch() {
  if (!needDoc()) return;
  showModal('添加新分支',
    '<div class="mb-1"><label class="form-label small">分支名</label>' +
    '<input class="form-control form-control-sm" id="nbName" placeholder="feature-xxx"></div>' +
    '<div class="text-secondary small">将从当前分支创建并切换过去</div>',
    '<button class="btn btn-primary btn-sm" onclick="createBranch()">创建</button>');
}

async function createBranch() {
  const name = document.getElementById('nbName').value.trim();
  if (!name) return;
  if (editor.unsaved) await saveNow();
  const r = await apiFetch('/git/branch', { method: 'POST', body: JSON.stringify({ doc_id: editor.activeDocId, name: name, action: 'create' }) });
  if (r && r.ok) { closeModal(); editor.gitBranch = name; renderEditor(); toast('已创建并切换到 ' + name, 'ok'); }
  else toast('创建失败：' + (r ? r.error : ''), 'err');
}

async function menuSwitchBranch() {
  if (!needDoc()) return;
  const list = await apiFetch('/git/branches?doc_id=' + encodeURIComponent(editor.activeDocId));
  const body = list.length ? list.map(b =>
    '<button class="btn btn-sm btn-outline-secondary w-100 text-start mb-1" onclick="switchBranch(\'' + esc(b.name) + '\')">' +
      '<i class="bi ' + (b.current ? 'bi-check2-circle' : 'bi-circle') + ' me-1"></i>' + esc(b.name) +
      (b.current ? '<span class="text-secondary small ms-1">（当前）</span>' : '') +
    '</button>').join('') : '<div class="text-secondary small">暂无分支</div>';
  showModal('切换分支', body);
}

async function switchBranch(name) {
  if (editor.unsaved) await saveNow();
  const r = await apiFetch('/git/branch', { method: 'POST', body: JSON.stringify({ doc_id: editor.activeDocId, name: name, action: 'switch' }) });
  if (r && r.ok) {
    closeModal();
    editor.gitBranch = name;
    if (editor.activeFilePath) {
      const cur = await apiFetch('/files/' + editor.activeDocId + '/' + encodeURIComponent(editor.activeFilePath));
      if (cur) { editor.content = cur.content; editor.fileSha = cur.sha; editor.unsaved = false; }
    }
    await loadGitData();
    renderEditor();
    toast('已切换到 ' + name, 'ok');
  } else toast('切换失败：' + (r ? r.error : ''), 'err');
}

async function menuMergeBranch() {
  if (!needDoc()) return;
  const list = await apiFetch('/git/branches?doc_id=' + encodeURIComponent(editor.activeDocId));
  const others = list.filter(b => !b.current);
  const body = others.length ? others.map(b =>
    '<button class="btn btn-sm btn-outline-secondary w-100 text-start mb-1" onclick="mergeBranch(\'' + esc(b.name) + '\')">' +
      '<i class="bi bi-sign-merge-left me-1"></i>合并 ' + esc(b.name) + ' 到当前分支' +
    '</button>').join('') : '<div class="text-secondary small">没有可合并的其他分支</div>';
  showModal('合并分支', body);
}

async function mergeBranch(name) {
  if (editor.unsaved) await saveNow();
  const r = await apiFetch('/git/merge', { method: 'POST', body: JSON.stringify({ doc_id: editor.activeDocId, branch: name }) });
  if (r && r.ok) {
    closeModal();
    await loadGitData();
    if (editor.activeFilePath) {
      const cur = await apiFetch('/files/' + editor.activeDocId + '/' + encodeURIComponent(editor.activeFilePath));
      if (cur) { editor.content = cur.content; editor.unsaved = false; }
    }
    renderEditor();
    toast('合并成功', 'ok');
  } else toast('合并失败：' + (r ? r.error : ''), 'err');
}

async function menuReset() {
  if (!needDoc()) return;
  const list = await apiFetch('/history/' + editor.activeDocId + '?count=30');
  const body = list.length ? list.map(c =>
    '<div class="d-flex align-items-center gap-2 py-1 border-bottom border-secondary-subtle small">' +
      '<i class="bi bi-circle-fill text-secondary" style="font-size:7px"></i>' +
      '<span class="flex-grow-1 text-truncate">' + esc(c.message) + '</span>' +
      '<span class="text-secondary">' + esc(c.sha.slice(0, 7)) + '</span>' +
      '<button class="btn btn-sm btn-outline-warning py-0" onclick="resetTo(\'' + esc(c.sha) + '\')">回退</button>' +
    '</div>').join('') : '<div class="text-secondary small">暂无提交记录</div>';
  showModal('回退版本（--hard，未提交的更改会丢失）', body);
}

async function resetTo(sha) {
  showConfirm('回退版本（危险）', '确定回退到 ' + sha.slice(0, 7) + '？\n当前未提交的更改将丢失，此操作不可撤销。', async () => {
    const r = await apiFetch('/git/reset', { method: 'POST', body: JSON.stringify({ doc_id: editor.activeDocId, sha: sha }) });
    if (r && r.ok) {
      if (editor.activeFilePath) {
        const cur = await apiFetch('/files/' + editor.activeDocId + '/' + encodeURIComponent(editor.activeFilePath));
        if (cur) { editor.content = cur.content; editor.unsaved = false; }
      }
      await loadGitData();
      renderEditor();
      toast('已回退到 ' + sha.slice(0, 7), 'ok');
    } else toast('回退失败：' + (r ? r.error : ''), 'err');
  });
}

// ── Layout ───────────────────────────────────────────────────
const layout = {
  sidebarW: parseInt(localStorage.getItem('ve_sidebar_w') || '280', 10),
  editorPct: parseInt(localStorage.getItem('ve_editor_pct') || '50', 10)
};

function applyLayout() {
  const sb = document.getElementById('veSidebar');
  if (sb) sb.style.width = layout.sidebarW + 'px';
  const ed = document.getElementById('veEditorPane');
  if (!ed) return;
  // v0.5.6：移动端（<768px）为编辑/预览二选一全屏，pane 需 flex:1 占满——
  // 不应用桌面保存的分屏比例（旧代码无条件设 flex:0 0 editorPct%，把编辑 pane 钉在半屏）
  if (window.innerWidth < 768) { ed.style.flex = ''; return; }
  ed.style.flex = '0 0 ' + layout.editorPct + '%';
}

function initResizers() {
  const s1 = document.getElementById('veSidebarResizer');
  if (s1) s1.onpointerdown = e => startResize(e, 'sidebar');
  const s2 = document.getElementById('veSplitResizer');
  if (s2) s2.onpointerdown = e => startResize(e, 'split');
}

function startResize(e, kind) {
  e.preventDefault();
  const handle = e.currentTarget;
  handle.classList.add('active');
  handle.setPointerCapture && handle.setPointerCapture(e.pointerId);
  const startX = e.clientX;
  const startW = layout.sidebarW, startPct = layout.editorPct;
  const onMove = ev => {
    if (kind === 'sidebar') {
      layout.sidebarW = Math.min(600, Math.max(160, startW + ev.clientX - startX));
      const sb = document.getElementById('veSidebar');
      if (sb) sb.style.width = layout.sidebarW + 'px';
    } else {
      const split = document.querySelector('.ve-split');
      if (split) {
        const rect = split.getBoundingClientRect();
        layout.editorPct = Math.min(85, Math.max(15, ((ev.clientX - rect.left) / rect.width) * 100));
        const ed = document.getElementById('veEditorPane');
        if (ed) ed.style.flex = '0 0 ' + layout.editorPct + '%';
      }
    }
  };
  const onUp = () => {
    handle.classList.remove('active');
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    localStorage.setItem('ve_sidebar_w', String(Math.round(layout.sidebarW)));
    localStorage.setItem('ve_editor_pct', String(Math.round(layout.editorPct)));
  };
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
}

function onFontSizeChange(val) {
  fontSize = parseInt(val, 10);
  localStorage.setItem('ve_font_size', String(fontSize));
  document.documentElement.style.setProperty('--ed-font-size', fontSize + 'px');
}

function toggleMobilePreview() {
  if (window.innerWidth >= 768) return;
  mobilePreviewMode = !mobilePreviewMode;
  localStorage.setItem('ve_mobile_preview', mobilePreviewMode ? '1' : '0');
  applyMobilePreviewState();
}

function applyMobilePreviewState() {
  const ep = document.getElementById('veEditorPane');
  const pr = document.getElementById('vePreview');
  const btn = document.getElementById('vePreviewToggle');
  if (!ep || !pr) return;
  if (window.innerWidth < 768) {
    if (mobilePreviewMode) {
      ep.classList.add('d-none');
      pr.classList.remove('d-none');
      pr.style.display = '';
      const scrollEl = pr.querySelector('.ve-scroll');
      if (scrollEl) scrollEl.innerHTML = parseMd(editor.content || '');
      else pr.innerHTML = '<div class="ve-scroll">' + parseMd(editor.content || '') + '</div>';
    } else {
      ep.classList.remove('d-none');
      pr.classList.add('d-none');
      pr.style.display = '';
    }
    if (btn) btn.innerHTML = '<i class="bi bi-' + (mobilePreviewMode ? 'pencil' : 'eye') + '"></i>' + (mobilePreviewMode ? ' 编辑' : ' 预览');
  } else {
    ep.classList.remove('d-none');
  }
}

// ── Tab state persistence ────────────────────────────────────
function saveTabState() {
  try {
    const state = {
      tabs: openTabs.map(t => ({ id: t.id, docId: t.docId, filePath: t.filePath, label: t.label, unsaved: t.unsaved, scrollPos: t.scrollPos || 0 })),
      activeTabId: activeTabId
    };
    localStorage.setItem('ve_tab_state', JSON.stringify(state));
    // 同时保存到服务器（工作区状态）
    if (editor.activeDocId) {
      saveWorkspaceState();
    }
  } catch (e) {}
}

let autoSaveTimer = null;

function startAutoSave() {
  // 每 30 秒自动保存一次工作区状态
  if (autoSaveTimer) clearInterval(autoSaveTimer);
  autoSaveTimer = setInterval(() => {
    if (auth.isLoggedIn && editor.activeDocId) {
      saveWorkspaceState();
    }
  }, 30000);
}

async function saveWorkspaceState() {
  if (!editor.activeDocId) return;
  try {
    await apiFetch('/workspace/save', {
      method: 'POST',
      body: JSON.stringify({
        doc_id: editor.activeDocId,
        tabs: openTabs.map(t => ({ id: t.id, docId: t.docId, filePath: t.filePath, label: t.label, unsaved: t.unsaved, scrollPos: t.scrollPos || 0 })),
        activeTabId: activeTabId,
        expandedWorkspaces: expandedWorkspaces,
        expandedDocs: expandedDocs,
        sidebarW: layout.sidebarW,
        editorPct: layout.editorPct,
        layoutMode: layoutMode,
        fontSize: fontSize,
        mobilePreview: mobilePreviewMode,
        autoSync: autoSyncEnabled,
      })
    });
  } catch (e) { /* silently fail */ }
}

async function restoreWorkspaceState() {
  if (!editor.activeDocId) return false;
  try {
    const data = await apiFetch('/workspace/state?doc_id=' + encodeURIComponent(editor.activeDocId));
    if (data) {
      if (data.tabs && data.tabs.length > 0) {
        openTabs = data.tabs;
        activeTabId = data.activeTabId;
        expandedWorkspaces = data.expandedWorkspaces || {};
        expandedDocs = data.expandedDocs || {};
        layout.sidebarW = data.sidebarW || 280;
        layout.editorPct = data.editorPct || 50;
        layoutMode = data.layoutMode || 'default';
        fontSize = data.fontSize || 14;
        mobilePreviewMode = data.mobilePreview || false;
        autoSyncEnabled = data.autoSync || false;
        return true;
      }
    }
  } catch (e) {}
  return false;
}

function restoreTabState() {
  try {
    const raw = localStorage.getItem('ve_tab_state');
    if (!raw) return false;
    const state = JSON.parse(raw);
    if (!state.tabs || state.tabs.length === 0) return false;
    openTabs = state.tabs;
    activeTabId = state.activeTabId;
    if (openTabs.length > 0) {
      const first = openTabs.find(t => t.id === activeTabId) || openTabs[0];
      editor.activeDocId = first.docId;
      editor.activeFilePath = first.filePath;
      editor.content = first.content || '';
      // 持久化恢复不采纳 unsaved：显示干净状态，真实输入会重新置位（DESIGN 3.7）
      editor.unsaved = false;
    }
    return true;
  } catch (e) { return false; }
}

window.addEventListener('beforeunload', () => {
  saveTabState();
  if (editor.activeDocId) saveWorkspaceState();
});

// ── Sync / Extensions panels ─────────────────────────────────
let autoSyncEnabled = localStorage.getItem('ve_auto_sync') === '1';

function syncPanel() {
  const tr = syncStatus && syncStatus.tracking;
  const cf = syncStatus ? syncStatus.conflicts : [];
  const badge = !tr ? '<span class="badge text-bg-secondary">未跟踪</span>' :
    (cf.length > 0 ? '<span class="badge text-bg-danger"><i class="bi bi-exclamation-triangle"></i> 冲突</span>' :
    tr.synced ? '<span class="badge text-bg-success">已同步</span>' :
    tr.ahead > 0 ? '<span class="badge text-bg-warning">↑' + tr.ahead + '</span>' :
    tr.behind > 0 ? '<span class="badge text-bg-info">↓' + tr.behind + '</span>' : '');
  return '<div class="d-flex justify-content-between align-items-center px-3 py-2 border-bottom border-secondary-subtle">' +
      '<span class="text-uppercase text-secondary" style="font-size:11px;letter-spacing:1px">同步</span>' +
      '<div class="form-check form-switch mb-0">' +
        '<input class="form-check-input" type="checkbox" role="switch" ' + (autoSyncEnabled ? 'checked' : '') + ' onchange="toggleAutoSync(this.checked)" title="自动同步">' +
      '</div>' +
    '</div>' +
    '<div class="ve-scroll p-3">' +
      (editor.activeDocId ?
        '<div class="border border-secondary-subtle rounded p-2 mb-3 small">' +
          '<div class="d-flex align-items-center gap-1 mb-1 flex-wrap">' +
            '<i class="bi bi-journal-text"></i><span class="fw-semibold">' + esc(activeWorkspaceName()) + '</span>' +
            '<span class="text-secondary">· ' + esc(editor.gitBranch || 'main') + '</span>' + badge +
          '</div>' +
          (tr && tr.remote ?
            '<div class="text-secondary">跟踪 ' + esc(tr.remote) + ' · 本地领先 ' + tr.ahead + ' · 远端领先 ' + tr.behind + '</div>' :
            '<div class="text-secondary">未设置上游分支</div>') +
        '</div>' :
        '<div class="text-secondary small mb-3">未打开文档</div>') +
      '<div class="d-flex gap-2 mb-3 flex-wrap">' +
        '<button class="btn btn-sm btn-outline-secondary" onclick="pullGit()"><i class="bi bi-cloud-download me-1"></i>拉取</button>' +
        '<button class="btn btn-sm btn-outline-secondary" onclick="pushGit()"><i class="bi bi-cloud-upload me-1"></i>推送</button>' +
        '<button class="btn btn-sm btn-primary" onclick="syncRemote()"><i class="bi bi-arrow-repeat me-1"></i>立即同步</button>' +
        '<button class="btn btn-sm btn-outline-secondary" onclick="fetchAllRemotes()"><i class="bi bi-arrow-clockwise me-1"></i>获取状态</button>' +
      '</div>' +
      '<div class="d-flex justify-content-between align-items-center mb-1">' +
        '<span class="text-uppercase text-secondary" style="font-size:11px;letter-spacing:1px">设备</span>' +
        '<button class="btn btn-sm btn-outline-secondary py-0" onclick="addDeviceModal()"><i class="bi bi-plus"></i> 添加设备</button>' +
      '</div>' +
      (remotes.length === 0 ?
        '<div class="text-secondary small mb-2">暂无已配对设备</div>' :
        remotes.map(r =>
          '<div class="d-flex align-items-center gap-2 py-1 border-bottom border-secondary-subtle small">' +
            '<i class="bi bi-pc-display text-secondary"></i>' +
            '<span class="flex-grow-1 text-truncate">' + esc(r.name) + '</span>' +
            '<button class="btn btn-sm btn-outline-secondary py-0" title="拉取" onclick="pullFromRemote(\'' + esc(r.name) + '\')"><i class="bi bi-cloud-download"></i></button>' +
            '<button class="btn btn-sm btn-outline-secondary py-0" title="推送" onclick="pushToRemote(\'' + esc(r.name) + '\')"><i class="bi bi-cloud-upload"></i></button>' +
          '</div>').join('')) +
      '<button class="btn btn-sm btn-outline-success w-100 my-2" onclick="syncAllDevices()"><i class="bi bi-send me-1"></i>同步到所有设备</button>' +
      (cf.length > 0 ?
        '<div class="alert alert-danger py-2 small mb-3">' +
          '<div class="d-flex align-items-center mb-1"><i class="bi bi-exclamation-triangle me-1"></i><strong>冲突文件（' + cf.length + '）</strong></div>' +
          cf.map(f => '<div class="text-truncate cursor-pointer" onclick="openFile(editor.activeDocId,\'' + esc(f) + '\')"><i class="bi bi-file-earmark-text me-1"></i>' + esc(f) + '</div>').join('') +
        '</div>' : '') +
    '</div>';
}

function extensionsPanel() {
  const builtin = [
    { id: 'wordcount', name: '字数统计', desc: '状态栏显示字数', def: true },
    { id: 'imagepaste', name: '图片粘贴', desc: '粘贴图片自动存入 assets/', def: false },
    { id: 'autosave', name: '自动保存', desc: '停止输入 1.5 秒后自动保存', def: true },
    { id: 'spellcheck', name: '拼写检查', desc: '中英文基础拼写提示（规划）', def: false },
    { id: 'motivation', name: '创作激励', desc: 'ESP-32摆件联动 + 写作热力图', def: false },
    { id: 'ai', name: 'AI 助手', desc: '编辑器内 AI 聊天 + MCP 服务器（外部 AI 接入，DESIGN 4.10）', def: false },
  ];
  return '<div class="d-flex justify-content-between align-items-center px-3 py-2 border-bottom border-secondary-subtle">' +
      '<span class="text-uppercase text-secondary" style="font-size:11px;letter-spacing:1px">扩展</span>' +
    '</div>' +
    '<div class="ve-scroll p-3">' +
      '<div class="text-uppercase text-secondary mb-1" style="font-size:11px;letter-spacing:1px">内置扩展</div>' +
      builtin.map(x => {
        const on = localStorage.getItem('ve_ext_' + x.id) !== '0' && (x.def || localStorage.getItem('ve_ext_' + x.id) === '1');
        return '<div class="d-flex align-items-center gap-2 py-2 border-bottom border-secondary-subtle">' +
          '<div class="flex-grow-1"><div class="small fw-semibold">' + x.name + '</div><div class="text-secondary" style="font-size:12px">' + x.desc + '</div></div>' +
          '<div class="form-check form-switch mb-0">' +
            '<input class="form-check-input" type="checkbox" role="switch" ' + (on ? 'checked' : '') + ' onchange="toggleExt(\'' + x.id + '\', this.checked)">' +
          '</div>' +
        '</div>';
      }).join('') +
      '<button class="btn btn-sm btn-outline-secondary w-100 mt-3" onclick="toast(\'本地 zip 扩展安装为规划功能，见 DESIGN.md 4.8\', \'info\')"><i class="bi bi-file-earmark-zip me-1"></i>从 zip 安装...</button>' +
    '</div>';
}

function toggleExt(id, on) {
  localStorage.setItem('ve_ext_' + id, on ? '1' : '0');
  toast('已' + (on ? '启用' : '禁用') + '扩展', 'ok');
  // Motivation extension auto-enables stats reporting if not already active
  if (id === 'motivation' && on) {
    sessionStorage.setItem('ve_motivation_enabled', '1');
  }
  if (location.hash !== '#/editor') return;
  // 移动端抽屉打开时整体重绘会销毁 offcanvas DOM 导致 backdrop 残留锁死页面：
  // 此时仅保存设置并保持抽屉打开（可继续开关扩展），抽屉收起后再应用
  const sidebar = document.getElementById('veSidebar');
  if (sidebar && sidebar.classList.contains('show')) {
    sidebar.addEventListener('hidden.bs.offcanvas', () => renderEditor(), { once: true });
    return;
  }
  renderEditor();
}

// ── AI 助手扩展（DESIGN 3.3.5 / 4.10）────────────────────────

function aiExtEnabled() {
  return localStorage.getItem('ve_ext_ai') === '1';
}

async function aiLoadState() {
  // 拉取 AI API 配置与 MCP 状态（聊天面板与设置页共用缓存）
  const cfg = await apiFetch('/ai/config');
  const mcp = await apiFetch('/ai/mcp/status');
  if (cfg) aiState.cfg = cfg;
  if (mcp) aiState.mcp = mcp;
  aiRenderPanel();
}

function aiTraceBlock(trace) {
  const rows = trace.map(x =>
    '<div class="ve-ai-trace-row' + (x.ok ? '' : ' ve-ai-trace-err') + '">' +
      '<i class="bi bi-' + (x.ok ? 'check2-circle' : 'x-octagon') + '"></i>' +
      '<code>' + esc(x.tool) + '</code>' +
      '<span class="text-secondary">' + x.ms + 'ms</span>' +
    '</div>').join('');
  return '<details class="ve-ai-trace"><summary><i class="bi bi-terminal me-1"></i>工具调用 ' + trace.length + ' 次</summary>' + rows + '</details>';
}

function aiBubble(m, idx) {
  if (m.role === 'user') {
    return '<div class="ve-ai-msg ve-ai-msg-user"><div class="ve-ai-bubble">' + esc(m.content) + '</div></div>';
  }
  const trace = (m.trace && m.trace.length) ? aiTraceBlock(m.trace) : '';
  const ops = m.pending ? '' :
    '<div class="ve-ai-ops">' +
      '<button class="btn btn-sm btn-outline-secondary py-0" onclick="aiCopyReply(' + idx + ')"><i class="bi bi-clipboard me-1"></i>复制</button>' +
      '<button class="btn btn-sm btn-outline-secondary py-0" onclick="aiInsertReply(' + idx + ')"><i class="bi bi-box-arrow-in-down me-1"></i>插入光标</button>' +
      '<button class="btn btn-sm btn-outline-secondary py-0" onclick="aiReplaceSel(' + idx + ')"><i class="bi bi-arrow-left-right me-1"></i>替换选区</button>' +
    '</div>';
  return '<div class="ve-ai-msg ve-ai-msg-ai"><div class="ve-ai-bubble">' +
    (m.pending ? '<span class="spinner-border spinner-border-sm me-1"></span><span class="text-secondary">思考中…</span>' : parseMd(m.content || '')) +
    trace + ops + '</div></div>';
}

function aiPanel() {
  const head = '<div class="d-flex justify-content-between align-items-center px-3 py-2 border-bottom border-secondary-subtle">' +
      '<span class="text-uppercase text-secondary" style="font-size:11px;letter-spacing:1px">AI 助手</span>' +
      (aiChat.messages.length ? '<button class="btn btn-sm btn-outline-secondary py-0" title="清空会话" onclick="aiClearChat()"><i class="bi bi-eraser"></i></button>' : '') +
    '</div>';
  if (!aiExtEnabled()) {
    return head +
      '<div class="ve-scroll p-3 text-secondary small">在「扩展」面板启用「AI 助手」后，这里提供编辑器内 AI 聊天：AI 可直接读写工作区文件、提交版本、同步远端（DESIGN 4.10）。</div>';
  }
  if (!aiState.cfg || !aiState.mcp) {
    aiLoadState();
    return head + '<div class="ve-scroll p-3 text-secondary small">加载配置中…</div>';
  }
  const apiReady = aiState.cfg.has_api_key && aiState.cfg.base_url && aiState.cfg.model;
  if (!apiReady) {
    return head +
      '<div class="ve-scroll p-3">' +
        '<div class="text-secondary small mb-3">尚未配置 AI API。在设置页填写 OpenAI 兼容接口（Base URL、API Key、模型名）后即可开始聊天，AI 将能够直接操作你的工作区。</div>' +
        '<button class="btn btn-sm btn-outline-primary w-100" onclick="aiGoSettings()"><i class="bi bi-gear me-1"></i>去设置</button>' +
      '</div>';
  }
  const msgs = aiChat.messages.length ?
    aiChat.messages.map((m, i) => aiBubble(m, i)).join('') :
    '<div class="text-secondary small px-3 py-2">向 AI 描述你想做的事，例如：<br>「把当前文件开头改得更有悬念」<br>「新建 weekly-review.md 写本周复盘模板」<br>「提交当前修改」</div>' +
    (aiChat.busy ? aiBubble({ role: 'assistant', pending: true }, -1) : '');
  const busyMsg = (aiChat.busy && aiChat.messages.length) ?
    aiBubble({ role: 'assistant', pending: true }, -1) : '';
  return head +
    '<div class="ve-ai-scroll ve-scroll flex-grow-1">' + msgs + busyMsg + '</div>' +
    '<div class="ve-ai-input px-3 py-2 border-top border-secondary-subtle">' +
      '<div class="d-flex gap-3 mb-2 small">' +
        '<div class="form-check mb-0"><input class="form-check-input" type="checkbox" id="veAiCtxFile" ' + (aiChat.ctxFile ? 'checked' : '') + ' onchange="aiChat.ctxFile=this.checked"><label class="form-check-label" for="veAiCtxFile">附加当前文件</label></div>' +
        '<div class="form-check mb-0"><input class="form-check-input" type="checkbox" id="veAiCtxSel" ' + (aiChat.ctxSelection ? 'checked' : '') + ' onchange="aiChat.ctxSelection=this.checked"><label class="form-check-label" for="veAiCtxSel">仅选区</label></div>' +
      '</div>' +
      '<div class="d-flex gap-2">' +
        '<textarea class="form-control form-control-sm" id="veAiInput" rows="2" placeholder="向 AI 描述任务，Enter 发送…" onkeydown="if(event.key===\'Enter\'&&!event.shiftKey){event.preventDefault();aiSend();}"></textarea>' +
        '<button class="btn btn-sm btn-primary align-self-end" onclick="aiSend()" title="发送"' + (aiChat.busy ? ' disabled' : '') + '><i class="bi bi-send"></i></button>' +
      '</div>' +
      (aiState.mcp.mcp_enabled ? '<div class="text-secondary mt-2" style="font-size:10px"><i class="bi bi-plug me-1"></i>MCP 服务器已开启（外部 AI 客户端可接入，管理见设置页）</div>' : '') +
    '</div>';
}

function aiRenderPanel() {
  if (location.hash !== '#/editor' || activePanel !== 'ai') return;
  const panel = document.querySelector('#veSidebar .panel');
  if (!panel) return;
  panel.innerHTML = aiPanel();
  const input = document.getElementById('veAiInput');
  if (input && !aiChat.busy) input.focus();
  const box = panel.querySelector('.ve-ai-scroll');
  if (box) box.scrollTop = box.scrollHeight;
}

async function aiSend() {
  if (aiChat.busy) return;
  const input = document.getElementById('veAiInput');
  if (!input) return;
  const text = (input.value || '').trim();
  if (!text) return;
  let context = null;
  if (aiChat.ctxSelection) {
    const ta = document.getElementById('veEditor');
    const sel = ta ? ta.value.slice(ta.selectionStart, ta.selectionEnd) : '';
    if (sel) context = { selection: sel, path: editor.activeFilePath, doc_id: editor.activeDocId };
  } else if (aiChat.ctxFile && editor.activeDocId && editor.content) {
    context = { content: editor.content, path: editor.activeFilePath, doc_id: editor.activeDocId };
  }
  aiChat.messages.push({ role: 'user', content: text });
  aiChat.busy = true;
  aiRenderPanel();
  try {
    const r = await apiFetch('/ai/chat', {
      method: 'POST',
      body: JSON.stringify({
        messages: aiChat.messages.map(m => ({ role: m.role, content: m.content })),
        context,
      }),
    });
    if (!r || r.error) {
      aiChat.messages.push({ role: 'assistant', content: '（请求失败：' + ((r && r.error) || '未知错误') + '）' });
    } else {
      aiChat.messages.push({ role: 'assistant', content: r.reply || '', trace: r.tool_trace || [] });
    }
  } catch (e) {
    aiChat.messages.push({ role: 'assistant', content: '（请求异常：' + e.message + '）' });
  }
  aiChat.busy = false;
  aiRenderPanel();
}

function aiApplyToEditor(text, mode) {
  const ta = document.getElementById('veEditor');
  if (!ta) return toast('请先回到编辑器', 'err');
  if (mode === 'replace' && ta.selectionStart === ta.selectionEnd) return toast('当前无选区，请先选中文字', 'err');
  const s = ta.selectionStart, e = ta.selectionEnd;
  ta.value = ta.value.slice(0, s) + text + ta.value.slice(e);
  ta.selectionStart = ta.selectionEnd = s + text.length;
  ta.dispatchEvent(new Event('input', { bubbles: true }));
  toast(mode === 'replace' ? '已替换选区' : '已插入到光标处', 'ok');
}

function aiCopyReply(idx) {
  const m = aiChat.messages[idx];
  if (!m) return;
  navigator.clipboard.writeText(m.content || '').then(
    () => toast('已复制', 'ok'),
    () => toast('复制失败', 'err'));
}

function aiInsertReply(idx) {
  const m = aiChat.messages[idx];
  if (m) aiApplyToEditor(m.content || '', 'insert');
}

function aiReplaceSel(idx) {
  const m = aiChat.messages[idx];
  if (m) aiApplyToEditor(m.content || '', 'replace');
}

function aiClearChat() {
  showConfirm('清空会话', '将清空当前聊天历史（仅存内存，不影响工作区文件）。', () => {
    aiChat.messages = [];
    aiRenderPanel();
  });
}

async function aiGoSettings() {
  currentSettingTab = 'ai';
  Router.go('#/setting');
}

// ── 设置页 AI 助手组（DESIGN 3.4 AI 助手）────────────────────

async function loadAiSettings() {
  const cfg = await apiFetch('/ai/config');
  const mcp = await apiFetch('/ai/mcp/status');
  if (cfg) aiState.cfg = cfg;
  if (mcp) aiState.mcp = mcp;
  const apiBody = document.getElementById('veAiApiBody');
  if (apiBody && cfg) {
    apiBody.innerHTML =
      '<div class="mb-2"><label class="form-label small fw-semibold mb-1">Base URL</label>' +
        '<input class="form-control form-control-sm" id="veAiBaseUrl" placeholder="https://api.deepseek.com/v1" value="' + esc(cfg.base_url || '') + '"></div>' +
      '<div class="mb-2"><label class="form-label small fw-semibold mb-1">API Key</label>' +
        '<input class="form-control form-control-sm" id="veAiApiKey" type="password" placeholder="' + (cfg.has_api_key ? '已保存（留空表示不修改）' : 'sk-…') + '"></div>' +
      '<div class="row g-2 mb-3"><div class="col-7"><label class="form-label small fw-semibold mb-1">模型</label>' +
        '<input class="form-control form-control-sm" id="veAiModel" placeholder="deepseek-chat" value="' + esc(cfg.model || '') + '"></div>' +
      '<div class="col-5"><label class="form-label small fw-semibold mb-1">温度（0–2）</label>' +
        '<input class="form-control form-control-sm" id="veAiTemp" type="number" step="0.1" min="0" max="2" value="' + (typeof cfg.temperature === 'number' ? cfg.temperature : 0.7) + '"></div></div>' +
      '<div class="d-flex gap-2 align-items-center">' +
        '<button class="btn btn-sm btn-outline-secondary" onclick="testAiConn()"><i class="bi bi-lightning me-1"></i>测试连接</button>' +
        '<button class="btn btn-sm btn-primary" onclick="saveAiSettings()"><i class="bi bi-save me-1"></i>保存配置</button>' +
        '<span class="small text-secondary" id="veAiTestResult"></span>' +
      '</div>';
  }
  const mcpBody = document.getElementById('veAiMcpBody');
  if (mcpBody && mcp) {
    mcpBody.innerHTML =
      '<div class="form-check form-switch mb-2">' +
        '<input class="form-check-input" type="checkbox" role="switch" id="veMcpEnabled" ' + (mcp.mcp_enabled ? 'checked' : '') + ' onchange="toggleMcpServer(this.checked)">' +
        '<label class="form-check-label small" for="veMcpEnabled">开启 MCP 服务器（外部 AI 客户端经 /api/mcp 访问，令牌鉴权）</label>' +
      '</div>' +
      (mcp.mcp_enabled ?
        '<div class="small mb-1">接入地址：<code id="veMcpEndpoint">' + esc(mcp.endpoint || '') + '</code> ' +
          '<button class="btn btn-sm btn-outline-secondary py-0" onclick="aiCopyText(document.getElementById(\'veMcpEndpoint\').textContent)"><i class="bi bi-clipboard"></i></button></div>' +
        '<div class="small mb-2">访问令牌：' + (mcp.has_token ? '<code>' + esc(mcp.token_masked || 've-ai-…') + '</code>' : '<span class="text-warning">未生成</span>') +
          ' <button class="btn btn-sm btn-outline-secondary py-0" onclick="regenMcpToken()">重新生成令牌</button></div>' +
        '<div class="small text-secondary mb-1">客户端配置示例（ZCode / 通用 Streamable HTTP）：</div>' +
        '<pre class="border border-secondary-subtle rounded p-2 mb-2" style="font-size:11px" id="veMcpExample">' + esc(mcpExampleJson()) + '</pre>' +
        '<button class="btn btn-sm btn-outline-secondary" onclick="aiCopyText(document.getElementById(\'veMcpExample\').textContent)"><i class="bi bi-clipboard me-1"></i>复制配置示例</button>' +
        '<div class="text-secondary mt-2" style="font-size:10px">完整令牌仅在生成时显示一次；远程访问关闭时 MCP 仅限本机来源（DESIGN 4.10.3）。</div>' : '') +
    '';
  }
}

function mcpExampleJson() {
  const ep = (aiState.mcp && aiState.mcp.endpoint) || 'http://<主机地址>:58446/api/mcp';
  const tok = aiState.lastToken || 've-ai-…（粘贴你生成时保存的完整令牌）';
  return JSON.stringify({ mcpServers: { vanillaeditor: { url: ep, headers: { Authorization: 'Bearer ' + tok } } } }, null, 2);
}

async function saveAiSettings() {
  const body = {
    base_url: document.getElementById('veAiBaseUrl').value.trim(),
    model: document.getElementById('veAiModel').value.trim(),
    temperature: parseFloat(document.getElementById('veAiTemp').value),
    api_key: document.getElementById('veAiApiKey').value,
  };
  const r = await apiFetch('/ai/config', { method: 'POST', body: JSON.stringify(body) });
  if (r && !r.error) toast('AI 配置已保存', 'ok');
  else toast('保存失败：' + ((r && r.error) || '未知错误'), 'err');
  await loadAiSettings();
}

async function testAiConn() {
  const el = document.getElementById('veAiTestResult');
  if (el) el.textContent = '测试中…';
  const r = await apiFetch('/ai/test', {
    method: 'POST',
    body: JSON.stringify({
      base_url: document.getElementById('veAiBaseUrl').value.trim(),
      model: document.getElementById('veAiModel').value.trim(),
      api_key: document.getElementById('veAiApiKey').value,
    }),
  });
  if (el) el.textContent = (r && r.ok) ? ('✓ 连接成功：' + (r.model || '') + (r.provider ? '（' + r.provider + '）' : '')) : ('✗ ' + ((r && r.error) || '连接失败'));
}

async function toggleMcpServer(on) {
  const r = await apiFetch('/ai/mcp/toggle', { method: 'POST', body: JSON.stringify({ enabled: on }) });
  if (r && !r.error) {
    if (r.token) showNewToken(r.token);
    toast('MCP 服务器已' + (on ? '开启' : '关闭'), 'ok');
  } else toast('操作失败：' + ((r && r.error) || '未知错误'), 'err');
  await loadAiSettings();
}

function regenMcpToken() {
  showConfirm('重新生成 MCP 令牌', '旧令牌将立即失效，已接入的外部 AI 客户端需要更新配置。确定继续？', async () => {
    const r = await apiFetch('/ai/mcp/token', { method: 'POST', body: '{}' });
    if (r && r.token) showNewToken(r.token);
    await loadAiSettings();
  });
}

function showNewToken(token) {
  aiState.lastToken = token;
  showModal('MCP 访问令牌（仅显示一次）',
    '<div class="small text-secondary mb-2">请立即复制保存。此后只显示脱敏形式，丢失只能重新生成。</div>' +
    '<pre class="border border-secondary-subtle rounded p-2 mb-2" style="font-size:12px;word-break:break-all" id="veNewMcpToken">' + esc(token) + '</pre>',
    '<button class="btn btn-sm btn-outline-secondary" onclick="aiCopyText(document.getElementById(\'veNewMcpToken\').textContent)"><i class="bi bi-clipboard me-1"></i>复制</button>' +
    '<button class="btn btn-sm btn-primary" data-bs-dismiss="modal">完成</button>');
}

function aiCopyText(t) {
  navigator.clipboard.writeText(t || '').then(() => toast('已复制', 'ok'), () => toast('复制失败', 'err'));
}

function toggleAutoSync(on) {
  autoSyncEnabled = on;
  localStorage.setItem('ve_auto_sync', on ? '1' : '0');
  toast('自动同步已' + (on ? '开启' : '关闭'), 'ok');
}

async function syncAllDevices() {
  if (!editor.activeDocId) return toast('请先选择文档', 'err');
  if (remotes.length === 0) return toast('暂无已配对设备', 'err');
  if (editor.unsaved) await saveNow();
  toast('开始同步到 ' + remotes.length + ' 个设备…', 'info');
  for (const r of remotes) {
    const res = await apiFetch('/sync/push/' + encodeURIComponent(r.name), { method: 'POST', body: JSON.stringify({ doc_id: editor.activeDocId }) });
    toast((res && res.ok !== false ? '已推送到 ' : '推送失败：') + r.name, res && res.ok !== false ? 'ok' : 'err');
  }
  await refreshSyncStatus();
}

function addDeviceModal() {
  showModal('添加 VE 设备',
    '<div class="text-secondary small mb-2">设备配对流程（DESIGN.md 7.3）：在对端 VE 生成配对码，在本机输入对方地址完成配对。当前版本可先通过 Git 远端地址添加。</div>' +
    '<label class="form-label small">设备名称</label>' +
    '<input class="form-control form-control-sm mb-2" id="devName" placeholder="orange-pi">' +
    '<label class="form-label small">地址（Git 远端 URL）</label>' +
    '<input class="form-control form-control-sm" id="devUrl" placeholder="http://192.168.1.100:5000/api/sync/git/user/doc">',
    '<button class="btn btn-primary btn-sm" onclick="addDeviceConfirm()">添加</button>');
}

async function addDeviceConfirm() {
  const name = document.getElementById('devName').value.trim() || 'device';
  const url = document.getElementById('devUrl').value.trim();
  if (!url) return toast('请输入设备地址', 'err');
  const r = await apiFetch('/sync/remote', { method: 'POST', body: JSON.stringify({ doc_id: editor.activeDocId, name, url }) });
  if (r && !r.error) { closeModal(); await refreshSyncStatus(); renderEditor(); toast('设备已添加', 'ok'); }
  else toast('添加失败：' + (r ? r.error : '未知错误'), 'err');
}

// ── Edit menu actions ────────────────────────────────────────
function execCmd(cmd) {
  const ta = document.getElementById('veEditor');
  if (!ta) return;
  const s = ta.selectionStart, e = ta.selectionEnd;
  const sel = ta.value.slice(s, e);
  const wrap = (before, after) => {
    ta.value = ta.value.slice(0, s) + before + sel + after + ta.value.slice(e);
    ta.selectionStart = s + before.length;
    ta.selectionEnd = s + before.length + sel.length;
    ta.dispatchEvent(new Event('input', { bubbles: true }));
    ta.focus();
  };
  switch (cmd) {
    case 'undo': document.execCommand('undo'); break;
    case 'redo': document.execCommand('redo'); break;
    case 'cut': if (sel) { navigator.clipboard.writeText(sel); ta.value = ta.value.slice(0, s) + ta.value.slice(e); ta.dispatchEvent(new Event('input', { bubbles: true })); } break;
    case 'copy': if (sel) navigator.clipboard.writeText(sel); break;
    case 'paste': navigator.clipboard.readText().then(t => wrap(t, '')).catch(() => toast('浏览器不允许读取剪贴板，请用 Ctrl+V', 'err')); break;
  }
}

function wrapSelection(before, after) {
  const ta = document.getElementById('veEditor');
  if (!ta) return;
  const s = ta.selectionStart, e = ta.selectionEnd;
  const sel = ta.value.slice(s, e);
  ta.value = ta.value.slice(0, s) + before + sel + (after !== undefined ? after : before) + ta.value.slice(e);
  ta.selectionStart = s + before.length;
  ta.selectionEnd = s + before.length + sel.length;
  ta.dispatchEvent(new Event('input', { bubbles: true }));
  ta.focus();
}

function insertBold() { wrapSelection('**'); }
function insertItalic() { wrapSelection('*'); }

function insertCodeBlock() {
  const ta = document.getElementById('veEditor');
  if (!ta) return;
  const s = ta.selectionStart;
  const sel = ta.value.slice(ta.selectionStart, ta.selectionEnd);
  const block = '\n```\n' + sel + '\n```\n';
  ta.value = ta.value.slice(0, s) + block + ta.value.slice(ta.selectionEnd);
  ta.selectionStart = ta.selectionEnd = s + 5;
  ta.dispatchEvent(new Event('input', { bubbles: true }));
  ta.focus();
}

function insertLink() {
  const ta = document.getElementById('veEditor');
  if (!ta) return;
  const s = ta.selectionStart, e = ta.selectionEnd;
  const sel = ta.value.slice(s, e) || '链接文字';
  const link = '[' + sel + '](url)';
  ta.value = ta.value.slice(0, s) + link + ta.value.slice(e);
  ta.selectionStart = s + sel.length + 3;
  ta.selectionEnd = s + sel.length + 6;
  ta.dispatchEvent(new Event('input', { bubbles: true }));
  ta.focus();
}

function insertImage() {
  const ta = document.getElementById('veEditor');
  if (!ta) return;
  const s = ta.selectionStart, e = ta.selectionEnd;
  const sel = ta.value.slice(s, e) || '图片描述';
  const img = '![' + sel + '](assets/img.png)';
  ta.value = ta.value.slice(0, s) + img + ta.value.slice(e);
  ta.selectionStart = ta.selectionEnd = s + img.length;
  ta.dispatchEvent(new Event('input', { bubbles: true }));
  ta.focus();
}

function execFind() {
  const ta = document.getElementById('veEditor');
  if (!ta) return;
  const kw = prompt('查找：');
  if (!kw) return;
  const idx = ta.value.indexOf(kw, ta.selectionEnd);
  const found = idx >= 0 ? idx : ta.value.indexOf(kw);
  if (found < 0) return toast('未找到「' + kw + '」', 'err');
  ta.focus();
  ta.setSelectionRange(found, found + kw.length);
  updateCursorPos();
}

function execReplace() {
  const ta = document.getElementById('veEditor');
  if (!ta) return;
  const from = prompt('查找：');
  if (!from) return;
  const to = prompt('替换为：') || '';
  if (!ta.value.includes(from)) return toast('未找到「' + from + '」', 'err');
  ta.value = ta.value.split(from).join(to);
  ta.dispatchEvent(new Event('input', { bubbles: true }));
  toast('已替换', 'ok');
}

function closeActiveTab() {
  if (activeTabId) closeTab(activeTabId);
}

async function menuViewHistory() {
  if (!needDoc()) return;
  const list = await apiFetch('/history/' + editor.activeDocId + '?count=30');
  const body = list.length ? list.map(c =>
    '<div class="d-flex align-items-center gap-2 py-1 border-bottom border-secondary-subtle small">' +
      '<i class="bi bi-circle-fill text-secondary" style="font-size:7px"></i>' +
      '<span class="flex-grow-1 text-truncate" title="' + esc(c.message) + '">' + esc(c.message) + '</span>' +
      '<span class="text-secondary">' + esc(c.sha.slice(0, 7)) + '</span>' +
      '<span class="text-secondary">' + esc(c.date ? String(c.date).split(' ')[0] : '') + '</span>' +
    '</div>').join('') : '<div class="text-secondary small">暂无提交记录</div>';
  showModal('提交历史', body);
}

// ── Theme / Layout ───────────────────────────────────────────
function setTheme(mode) {
  localStorage.setItem('ve_theme', mode);
  applyTheme();
  toast('主题：' + (mode === 'dark' ? '暗色' : mode === 'light' ? '亮色' : '跟随系统'), 'ok');
}

function applyTheme() {
  let mode = localStorage.getItem('ve_theme') || 'dark';
  if (mode === 'auto') {
    mode = window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  }
  document.documentElement.setAttribute('data-bs-theme', mode);
}

// ── Editor page ──────────────────────────────────────────────
function renderEditor() {
  // v0.5.6：移动端（<768px）布局为编辑/预览二选一全屏（DESIGN 3.6），
  // 由 mobilePreviewMode 决定，不受桌面"默认工作区布局"设置影响——
  // 旧代码渲染时只看 layoutMode，移动端也渲染上下分屏导致编辑区只占半屏
  const effLayout = window.innerWidth < 768 ? (mobilePreviewMode ? 'preview-only' : 'editor-only') : layoutMode;
  // v0.6.1：重建前记录移动端侧边栏抽屉的 show 状态——renderEditor 重建整个 #app（含 offcanvas 本体），
  // 任何调用点（展开文件夹/切换面板/定时刷新）都会让抽屉消失；现统一在重建后恢复，
  // 抽屉打开期间浏览文件树不再被打断，「打开文件」由 openFile 主动收起（DESIGN 3.6）
  const oldSidebar = document.getElementById('veSidebar');
  const drawerWasShown = !!(oldSidebar && oldSidebar.classList.contains('show') && window.innerWidth < 992);
  // 防御：清理残留的 offcanvas backdrop——仅当抽屉本来就未展开时才清（避免误删保持中的遮罩）
  if (!drawerWasShown) {
    document.querySelectorAll('.offcanvas-backdrop').forEach(b => b.remove());
    document.body.classList.remove('modal-open');
    document.body.style.overflow = '';
  }
  const app = document.getElementById('app');
  const fileName = editor.activeFilePath ? editor.activeFilePath.split('/').pop() : '';

  const filesPanel =
    '<div class="d-flex justify-content-between align-items-center px-3 py-2 border-bottom border-secondary-subtle">' +
      '<span class="text-uppercase text-secondary" style="font-size:11px;letter-spacing:1px">资源管理器</span>' +
      '<span>' +
        '<button class="btn btn-sm btn-outline-secondary me-1" title="更换工作区" onclick="openWorkspaceModal()"><i class="bi bi-folder-symlink"></i></button>' +
        '<button class="btn btn-sm btn-outline-secondary me-1" title="新建文件夹" onclick="createFolder()"><i class="bi bi-folder-plus"></i></button>' +
        '<button class="btn btn-sm btn-outline-secondary" title="新建文件" onclick="createFile()"><i class="bi bi-file-earmark-plus"></i></button>' +
      '</span>' +
    '</div>' +
    '<div class="ve-scroll py-1">' +
       (workspaces.length > 0 ?
          '<div class="px-3 py-2 border-bottom border-secondary-subtle">' +
            '<span class="text-uppercase text-secondary" style="font-size:11px;letter-spacing:1px">工作区</span>' +
          '</div>' +
          workspaces.filter((ws, i, arr) => {
            return arr.findIndex(x => x.id === ws.id || (x.source_path && x.source_path === ws.source_path)) === i;
          }).map(ws => {
            const showHidden = localStorage.getItem('ve_show_hidden') === '1';
            // 隐藏文件开关（DESIGN 545）：路径任一段以 . 开头且开关关闭时不显示
            const wsFiles = (wsFileCache[ws.id] || []).filter(f => showHidden || !f.path.split('/').some(seg => seg.startsWith('.')));
            const isActive = editor.activeDocId === ws.id;
            const expanded = !!expandedWorkspaces[ws.id];
            return '<div>' +
              '<div class="ve-tree-item' + (isActive ? ' on' : '') + '" onclick="toggleWorkspace(\'' + esc(ws.id) + '\')">' +
                '<i class="bi ' + (expanded ? 'bi-folder2-open' : 'bi-folder2') + '"></i>' +
                '<span class="nm" title="' + esc(ws.source_path || '') + '">' + esc(ws.name) + '</span>' +
                '<span class="text-secondary small">' + wsFiles.length + '</span>' +
                '<button class="ve-ws-close" onclick="event.stopPropagation();closeWorkspace(\'' + esc(ws.id) + '\')" title="关闭工作区"><i class="bi bi-x"></i></button>' +
              '</div>' +
              (expanded && wsFiles.length > 0 ? wsFiles.map(f =>
                '<div class="ve-tree-item ps-4' + (editor.activeFilePath === f.path ? ' on' : '') + '" onclick="openFile(\'' + esc(ws.id) + '\',\'' + esc(f.path) + '\')">' +
                  '<i class="bi ' + (f.path.endsWith('.md') ? 'bi-file-earmark-text' : 'bi-file-earmark') + '"></i>' +
                  '<span class="nm">' + esc(f.path.split('/').pop()) + '</span>' +
                '</div>').join('') : '') +
            '</div>';
          }).join('') :
          '<div class="px-3 py-2 text-secondary small">点击右上角 <i class="bi bi-folder-open"></i> 按钮打开工作区</div>') +
    '</div>';

  const tr = syncStatus && syncStatus.tracking;
  const cf = syncStatus ? syncStatus.conflicts : [];
  const syncBadge = !tr ? '' :
    (cf.length > 0 ? '<span class="badge text-bg-danger ms-1" title="存在冲突"><i class="bi bi-exclamation-triangle"></i> 冲突</span>' :
    tr.synced ? '<span class="badge text-bg-success ms-1" title="已与远端同步">已同步</span>' :
    tr.ahead > 0 ? '<span class="badge text-bg-warning ms-1" title="本地领先 ' + tr.ahead + ' 个提交">↑' + tr.ahead + '</span>' :
    tr.behind > 0 ? '<span class="badge text-bg-info ms-1" title="远端领先 ' + tr.behind + ' 个提交">↓' + tr.behind + '</span>' : '');

  const gitPanel =
    '<div class="d-flex justify-content-between align-items-center px-3 py-2 border-bottom border-secondary-subtle">' +
      '<span class="text-uppercase text-secondary" style="font-size:11px;letter-spacing:1px">版本管理 Git</span>' +
      '<span class="badge text-bg-secondary"><i class="bi bi-diagram-3 me-1"></i>' + esc(editor.gitBranch || 'main') + '</span>' +
    '</div>' +
    '<div class="ve-scroll p-3">' +
      '<div class="d-flex gap-2 mb-2">' +
        '<button class="btn btn-sm btn-primary flex-fill" onclick="commitGit()"><i class="bi bi-check2-circle me-1"></i>提交</button>' +
        '<button class="btn btn-sm btn-outline-secondary flex-fill" onclick="pullGit()"><i class="bi bi-cloud-download me-1"></i>拉取</button>' +
        '<button class="btn btn-sm btn-outline-secondary flex-fill" onclick="pushGit()"><i class="bi bi-cloud-upload me-1"></i>推送</button>' +
      '</div>' +
      '<label class="form-label small text-secondary">提交信息</label>' +
      '<textarea class="form-control form-control-sm mb-2" rows="2" placeholder="描述本次更改..." oninput="commitMsg=this.value">' + esc(commitMsg) + '</textarea>' +
      '<button class="btn btn-sm btn-outline-success w-100 mb-2" onclick="syncRemote()"><i class="bi bi-arrow-repeat me-1"></i>保存并同步</button>' +
      '<button class="btn btn-sm btn-outline-secondary w-100 mb-3" onclick="fetchAllRemotes()"><i class="bi bi-arrow-clockwise me-1"></i>获取远端状态</button>' +
      (tr ?
        '<div class="border border-secondary-subtle rounded p-2 mb-3 small">' +
          '<div class="d-flex align-items-center mb-1">' +
            '<i class="bi bi-diagram-3 me-1"></i><span class="fw-semibold">' + esc(tr.branch) + '</span>' + syncBadge +
          '</div>' +
          (tr.remote ?
            '<div class="text-secondary"><i class="bi bi-link-45deg me-1"></i>跟踪 ' + esc(tr.remote) +
            ' <span class="ms-1">本地领先 ' + tr.ahead + ' · 远端领先 ' + tr.behind + '</span></div>' :
            '<div class="text-secondary"><i class="bi bi-dash-circle me-1"></i>未设置上游分支</div>') +
        '</div>' : '') +
      (cf.length > 0 ?
        '<div class="alert alert-danger py-2 small mb-3">' +
          '<div class="d-flex align-items-center mb-1"><i class="bi bi-exclamation-triangle me-1"></i><strong>存在 ' + cf.length + ' 个冲突文件</strong></div>' +
          cf.map(f => '<div class="text-truncate"><i class="bi bi-file-earmark-text me-1"></i>' + esc(f) + '</div>').join('') +
        '</div>' : '') +
      '<div class="d-flex justify-content-between align-items-center mb-1">' +
        '<span class="text-uppercase text-secondary" style="font-size:11px;letter-spacing:1px">远端设备</span>' +
        '<button class="btn btn-sm btn-outline-secondary py-0" onclick="menuRemotes()"><i class="bi bi-gear"></i> 管理</button>' +
      '</div>' +
      (remotes.length === 0 ?
        '<div class="text-secondary small mb-3">暂无远端，点击"管理"添加</div>' :
        remotes.map(r =>
          '<div class="d-flex align-items-center gap-2 py-1 border-bottom border-secondary-subtle small">' +
            '<i class="bi bi-router text-secondary"></i>' +
            '<span class="flex-grow-1 text-truncate">' + esc(r.name) + '</span>' +
            '<button class="btn btn-sm btn-outline-secondary py-0" title="拉取" onclick="pullFromRemote(\'' + esc(r.name) + '\')"><i class="bi bi-cloud-download"></i></button>' +
            '<button class="btn btn-sm btn-outline-secondary py-0" title="推送" onclick="pushToRemote(\'' + esc(r.name) + '\')"><i class="bi bi-cloud-upload"></i></button>' +
          '</div>').join('')) +
      '<div class="text-uppercase text-secondary mb-1 mt-3" style="font-size:11px;letter-spacing:1px">最近提交</div>' +
      (commits.length === 0 ?
        '<div class="text-secondary small">暂无提交记录</div>' :
        commits.map(c =>
          '<div class="d-flex align-items-center gap-2 py-1 border-bottom border-secondary-subtle small">' +
            '<i class="bi bi-circle-fill text-secondary" style="font-size:7px"></i>' +
            '<span class="flex-grow-1 text-truncate">' + esc(c.message) + '</span>' +
            '<span class="text-secondary">' + esc(c.date ? String(c.date).split(' ')[0] : '') + '</span>' +
          '</div>').join('')) +
    '</div>';

  app.innerHTML =
    '<nav class="navbar navbar-expand-lg bg-body-tertiary border-bottom border-secondary-subtle px-2 py-1 flex-shrink-0">' +
      '<div class="container-fluid">' +
        '<a class="navbar-brand ve-brand mb-0" href="#/editor"><i class="bi bi-journal-richtext me-1"></i><span class="ve-logo-text">VanillaEditor</span></a>' +
        '<button class="navbar-toggler border-0 shadow-none d-lg-none" type="button" id="veMenuToggler" aria-label="打开菜单">' +
          '<i class="bi bi-list"></i>' +
        '</button>' +
        '<div class="collapse navbar-collapse" id="veNav">' +
          '<ul class="navbar-nav me-auto">' +
            '<li class="nav-item dropdown">' +
              '<a class="nav-link dropdown-toggle" href="#" data-bs-toggle="dropdown" role="button" aria-expanded="false"><i class="bi bi-folder2 me-1"></i>文件</a>' +
              '<ul class="dropdown-menu">' +
                '<li><a class="dropdown-item" href="#" onclick="createFile();closeMenuOffcanvas()"><i class="bi bi-file-earmark-plus me-2"></i>新建文件</a></li>' +
                '<li><a class="dropdown-item" href="#" onclick="createFolder();closeMenuOffcanvas()"><i class="bi bi-folder-plus me-2"></i>新建文件夹</a></li>' +
                '<li><a class="dropdown-item" href="#" onclick="openWorkspaceModal();closeMenuOffcanvas()"><i class="bi bi-folder2-open me-2"></i>打开...</a></li>' +
                '<li><a class="dropdown-item" href="#" onclick="menuImport();closeMenuOffcanvas()"><i class="bi bi-box-arrow-in-down me-2"></i>导入</a></li>' +
                '<li><hr class="dropdown-divider"></li>' +
                '<li><a class="dropdown-item" href="#" onclick="saveNow();closeMenuOffcanvas()"><i class="bi bi-save me-2"></i>保存 <span class="text-secondary small">Ctrl+S</span></a></li>' +
                '<li><a class="dropdown-item" href="#" onclick="menuSaveAs();closeMenuOffcanvas()"><i class="bi bi-save2 me-2"></i>另存为</a></li>' +
                '<li><hr class="dropdown-divider"></li>' +
                '<li><a class="dropdown-item" href="#" onclick="closeActiveTab();closeMenuOffcanvas()"><i class="bi bi-x me-2"></i>关闭标签页 <span class="text-secondary small">Ctrl+W</span></a></li>' +
              '</ul>' +
            '</li>' +
            '<li class="nav-item dropdown">' +
              '<a class="nav-link dropdown-toggle" href="#" data-bs-toggle="dropdown" role="button" aria-expanded="false"><i class="bi bi-pencil-square me-1"></i>编辑</a>' +
              '<ul class="dropdown-menu">' +
                '<li><a class="dropdown-item" href="#" onclick="execCmd(\'undo\');closeMenuOffcanvas()"><i class="bi bi-arrow-counterclockwise me-2"></i>撤销 <span class="text-secondary small">Ctrl+Z</span></a></li>' +
                '<li><a class="dropdown-item" href="#" onclick="execCmd(\'redo\');closeMenuOffcanvas()"><i class="bi bi-arrow-clockwise me-2"></i>重做 <span class="text-secondary small">Ctrl+Y</span></a></li>' +
                '<li><hr class="dropdown-divider"></li>' +
                '<li><a class="dropdown-item" href="#" onclick="execCmd(\'cut\');closeMenuOffcanvas()"><i class="bi bi-scissors me-2"></i>剪切 <span class="text-secondary small">Ctrl+X</span></a></li>' +
                '<li><a class="dropdown-item" href="#" onclick="execCmd(\'copy\');closeMenuOffcanvas()"><i class="bi bi-copy me-2"></i>复制 <span class="text-secondary small">Ctrl+C</span></a></li>' +
                '<li><a class="dropdown-item" href="#" onclick="execCmd(\'paste\');closeMenuOffcanvas()"><i class="bi bi-clipboard me-2"></i>粘贴 <span class="text-secondary small">Ctrl+V</span></a></li>' +
                '<li><hr class="dropdown-divider"></li>' +
                '<li><a class="dropdown-item" href="#" onclick="execFind();closeMenuOffcanvas()"><i class="bi bi-search me-2"></i>查找 <span class="text-secondary small">Ctrl+F</span></a></li>' +
                '<li><a class="dropdown-item" href="#" onclick="execReplace();closeMenuOffcanvas()"><i class="bi bi-box-arrow-up-right me-2"></i>替换 <span class="text-secondary small">Ctrl+H</span></a></li>' +
                '<li><hr class="dropdown-divider"></li>' +
                '<li><a class="dropdown-item" href="#" onclick="insertBold();closeMenuOffcanvas()"><i class="bi bi-type-bold me-2"></i>加粗 <span class="text-secondary small">Ctrl+B</span></a></li>' +
                '<li><a class="dropdown-item" href="#" onclick="insertItalic();closeMenuOffcanvas()"><i class="bi bi-type-italic me-2"></i>斜体 <span class="text-secondary small">Ctrl+I</span></a></li>' +
                '<li><a class="dropdown-item" href="#" onclick="insertCodeBlock();closeMenuOffcanvas()"><i class="bi bi-code-square me-2"></i>插入代码块</a></li>' +
                '<li><a class="dropdown-item" href="#" onclick="insertLink();closeMenuOffcanvas()"><i class="bi bi-link-45deg me-2"></i>插入链接 <span class="text-secondary small">Ctrl+K</span></a></li>' +
                '<li><a class="dropdown-item" href="#" onclick="insertImage();closeMenuOffcanvas()"><i class="bi bi-image me-2"></i>插入图片</a></li>' +
              '</ul>' +
            '</li>' +
            '<li class="nav-item dropdown">' +
              '<a class="nav-link dropdown-toggle" href="#" data-bs-toggle="dropdown" role="button" aria-expanded="false"><i class="bi bi-git me-1"></i>Git</a>' +
              '<ul class="dropdown-menu">' +
                '<li><a class="dropdown-item" href="#" onclick="menuGitConfig();closeMenuOffcanvas()"><i class="bi bi-person-vcard me-2"></i>设置 Git 基础信息</a></li>' +
                '<li><a class="dropdown-item" href="#" onclick="menuRemotes();closeMenuOffcanvas()"><i class="bi bi-hdd-network me-2"></i>配置远程仓库</a></li>' +
                '<li><hr class="dropdown-divider"></li>' +
                '<li><a class="dropdown-item" href="#" onclick="menuNewBranch();closeMenuOffcanvas()"><i class="bi bi-plus-square me-2"></i>添加新分支</a></li>' +
                '<li><a class="dropdown-item" href="#" onclick="menuSwitchBranch();closeMenuOffcanvas()"><i class="bi bi-arrow-left-right me-2"></i>切换分支</a></li>' +
                '<li><a class="dropdown-item" href="#" onclick="menuMergeBranch();closeMenuOffcanvas()"><i class="bi bi-sign-merge-left me-2"></i>合并分支</a></li>' +
                '<li><hr class="dropdown-divider"></li>' +
                '<li><a class="dropdown-item" href="#" onclick="menuViewHistory();closeMenuOffcanvas()"><i class="bi bi-clock-history me-2"></i>查看历史</a></li>' +
                '<li><a class="dropdown-item" href="#" onclick="menuReset();closeMenuOffcanvas()"><i class="bi bi-arrow-counterclockwise me-2"></i>回退版本</a></li>' +
              '</ul>' +
            '</li>' +
            '<li class="nav-item dropdown">' +
              '<a class="nav-link dropdown-toggle" href="#" data-bs-toggle="dropdown" role="button" aria-expanded="false"><i class="bi bi-arrow-repeat me-1"></i>同步</a>' +
              '<ul class="dropdown-menu">' +
                '<li><a class="dropdown-item" href="#" onclick="syncRemote();closeMenuOffcanvas()"><i class="bi bi-arrow-repeat me-2"></i>立即同步</a></li>' +
                '<li><a class="dropdown-item" href="#" onclick="pullGit();closeMenuOffcanvas()"><i class="bi bi-cloud-download me-2"></i>拉取</a></li>' +
                '<li><a class="dropdown-item" href="#" onclick="pushGit();closeMenuOffcanvas()"><i class="bi bi-cloud-upload me-2"></i>推送</a></li>' +
                '<li><a class="dropdown-item" href="#" onclick="fetchAllRemotes();closeMenuOffcanvas()"><i class="bi bi-arrow-clockwise me-2"></i>获取状态</a></li>' +
                '<li><hr class="dropdown-divider"></li>' +
                '<li><a class="dropdown-item" href="#" onclick="syncAllDevices();closeMenuOffcanvas()"><i class="bi bi-send me-2"></i>同步到所有设备</a></li>' +
                '<li><hr class="dropdown-divider"></li>' +
                '<li><a class="dropdown-item" href="#/setting" onclick="closeMenuOffcanvas()"><i class="bi bi-hdd-network me-2"></i>管理同步设备</a></li>' +
              '</ul>' +
            '</li>' +
            '<li class="nav-item dropdown">' +
              '<a class="nav-link dropdown-toggle" href="#" data-bs-toggle="dropdown" role="button" aria-expanded="false"><i class="bi bi-palette me-1"></i>主题</a>' +
              '<ul class="dropdown-menu">' +
                '<li><a class="dropdown-item" href="#" onclick="setTheme(\'dark\');closeMenuOffcanvas()"><i class="bi bi-moon-stars me-2"></i>暗色</a></li>' +
                '<li><a class="dropdown-item" href="#" onclick="setTheme(\'light\');closeMenuOffcanvas()"><i class="bi bi-sun me-2"></i>亮色</a></li>' +
                '<li><a class="dropdown-item" href="#" onclick="setTheme(\'auto\');closeMenuOffcanvas()"><i class="bi bi-circle-half me-2"></i>跟随系统</a></li>' +
              '</ul>' +
            '</li>' +
            '<li class="nav-item"><a class="nav-link" href="#/setting"><i class="bi bi-gear me-1"></i>设置</a></li>' +
          '</ul>' +
          '<div class="dropdown me-2">' +
            '<a class="nav-link dropdown-toggle p-0" href="#" data-bs-toggle="dropdown" role="button" aria-expanded="false">' +
              '<i class="bi bi-layout-split me-1"></i>默认' +
            '</a>' +
            '<ul class="dropdown-menu dropdown-menu-end">' +
              '<li><a class="dropdown-item" href="#" onclick="setLayout(\'default\');closeMenuOffcanvas()"><i class="bi bi-layout-split me-2"></i>默认（分屏）</a></li>' +
              '<li><a class="dropdown-item" href="#" onclick="setLayout(\'editor-only\');closeMenuOffcanvas()"><i class="bi bi-layout-text-window me-2"></i>仅编辑区</a></li>' +
              '<li><a class="dropdown-item" href="#" onclick="setLayout(\'preview-only\');closeMenuOffcanvas()"><i class="bi bi-file-earmark-text me-2"></i>仅预览区</a></li>' +
            '</ul>' +
          '</div>' +
          '<div class="dropdown">' +
            '<a class="nav-link dropdown-toggle p-0" href="#" data-bs-toggle="dropdown" role="button" aria-expanded="false">' +
              '<i class="bi bi-person-circle me-1"></i>' + esc(auth.username) +
            '</a>' +
            '<ul class="dropdown-menu dropdown-menu-end">' +
              '<li><a class="dropdown-item" href="#/setting"><i class="bi bi-person-badge me-2"></i>用户信息与设置</a></li>' +
              '<li><hr class="dropdown-divider"></li>' +
              '<li><a class="dropdown-item" href="#" onclick="logout();closeMenuOffcanvas();return false"><i class="bi bi-box-arrow-right me-2"></i>退出登录</a></li>' +
            '</ul>' +
          '</div>' +
        '</div>' +
      '</div>' +
    '</nav>' +
    '<div class="offcanvas offcanvas-start d-lg-none" tabindex="-1" id="veMenuOffcanvas" aria-labelledby="veMenuOffcanvasLabel">' +
      '<div class="offcanvas-header border-bottom border-secondary-subtle">' +
        '<h6 class="offcanvas-title text-uppercase text-secondary" id="veMenuOffcanvasLabel" style="font-size:11px;letter-spacing:1px">菜单</h6>' +
        '<button type="button" class="btn-close" id="veMenuClose" aria-label="关闭"></button>' +
      '</div>' +
      '<div class="offcanvas-body p-0">' +
        '<ul class="list-unstyled mb-0">' +
          '<li class="px-4 pt-3 pb-1 text-uppercase text-secondary" style="font-size:11px;letter-spacing:1px">文件</li>' +
          '<li><a class="dropdown-item d-block py-3 px-4 text-body" href="#" onclick="createFile();closeMenuOffcanvas();return false"><i class="bi bi-file-earmark-plus me-2"></i>新建文件</a></li>' +
          '<li><a class="dropdown-item d-block py-3 px-4 text-body" href="#" onclick="createFolder();closeMenuOffcanvas();return false"><i class="bi bi-folder-plus me-2"></i>新建文件夹</a></li>' +
          '<li><a class="dropdown-item d-block py-3 px-4 text-body" href="#" onclick="menuImport();closeMenuOffcanvas();return false"><i class="bi bi-box-arrow-in-down me-2"></i>导入</a></li>' +
          '<li><a class="dropdown-item d-block py-3 px-4 text-body" href="#" onclick="saveNow();closeMenuOffcanvas();return false"><i class="bi bi-save me-2"></i>保存</a></li>' +
          '<li><a class="dropdown-item d-block py-3 px-4 text-body" href="#" onclick="menuSaveAs();closeMenuOffcanvas();return false"><i class="bi bi-save2 me-2"></i>另存为</a></li>' +
          '<li><hr class="dropdown-divider my-0"></li>' +
          '<li class="px-4 pt-2 pb-1 text-uppercase text-secondary" style="font-size:11px;letter-spacing:1px">Git</li>' +
          '<li><a class="dropdown-item d-block py-3 px-4 text-body" href="#" onclick="menuGitConfig();closeMenuOffcanvas();return false"><i class="bi bi-person-vcard me-2"></i>设置 Git 基础信息</a></li>' +
          '<li><a class="dropdown-item d-block py-3 px-4 text-body" href="#" onclick="menuRemotes();closeMenuOffcanvas();return false"><i class="bi bi-hdd-network me-2"></i>配置远程仓库</a></li>' +
          '<li><a class="dropdown-item d-block py-3 px-4 text-body" href="#" onclick="menuNewBranch();closeMenuOffcanvas();return false"><i class="bi bi-plus-square me-2"></i>添加新分支</a></li>' +
          '<li><a class="dropdown-item d-block py-3 px-4 text-body" href="#" onclick="menuSwitchBranch();closeMenuOffcanvas();return false"><i class="bi bi-arrow-left-right me-2"></i>切换分支</a></li>' +
          '<li><a class="dropdown-item d-block py-3 px-4 text-body" href="#" onclick="menuMergeBranch();closeMenuOffcanvas();return false"><i class="bi bi-sign-merge-left me-2"></i>合并分支</a></li>' +
          '<li><a class="dropdown-item d-block py-3 px-4 text-body" href="#" onclick="menuReset();closeMenuOffcanvas();return false"><i class="bi bi-arrow-counterclockwise me-2"></i>回退版本</a></li>' +
          '<li><hr class="dropdown-divider my-0"></li>' +
          '<li class="px-4 pt-2 pb-1 text-uppercase text-secondary" style="font-size:11px;letter-spacing:1px">同步</li>' +
          '<li><a class="dropdown-item d-block py-3 px-4 text-body" href="#" onclick="syncRemote();closeMenuOffcanvas();return false"><i class="bi bi-arrow-repeat me-2"></i>立即同步</a></li>' +
          '<li><a class="dropdown-item d-block py-3 px-4 text-body" href="#" onclick="pullGit();closeMenuOffcanvas();return false"><i class="bi bi-cloud-download me-2"></i>拉取</a></li>' +
          '<li><a class="dropdown-item d-block py-3 px-4 text-body" href="#" onclick="pushGit();closeMenuOffcanvas();return false"><i class="bi bi-cloud-upload me-2"></i>推送</a></li>' +
          '<li><a class="dropdown-item d-block py-3 px-4 text-body" href="#" onclick="fetchAllRemotes();closeMenuOffcanvas();return false"><i class="bi bi-arrow-clockwise me-2"></i>获取状态</a></li>' +
          '<li><hr class="dropdown-divider my-0"></li>' +
          '<li class="px-4 pt-2 pb-1 text-uppercase text-secondary" style="font-size:11px;letter-spacing:1px">主题</li>' +
          '<li><a class="dropdown-item d-block py-3 px-4 text-body" href="#" onclick="setTheme(\'dark\');closeMenuOffcanvas();return false"><i class="bi bi-moon-stars me-2"></i>暗色</a></li>' +
          '<li><a class="dropdown-item d-block py-3 px-4 text-body" href="#" onclick="setTheme(\'light\');closeMenuOffcanvas();return false"><i class="bi bi-sun me-2"></i>亮色</a></li>' +
          '<li><a class="dropdown-item d-block py-3 px-4 text-body" href="#" onclick="setTheme(\'auto\');closeMenuOffcanvas();return false"><i class="bi bi-circle-half me-2"></i>跟随系统</a></li>' +
          '<li><hr class="dropdown-divider my-0"></li>' +
          '<li><a class="dropdown-item d-block py-3 px-4 text-body" href="#/setting"><i class="bi bi-gear me-2"></i>设置</a></li>' +
          '<li><a class="dropdown-item d-block py-3 px-4 text-body" href="#" onclick="logout();closeMenuOffcanvas();return false"><i class="bi bi-box-arrow-right me-2"></i>退出登录</a></li>' +
        '</ul>' +
      '</div>' +
    '</div>' +
    '<div class="d-flex flex-grow-1 overflow-hidden">' +
      '<aside class="offcanvas-lg offcanvas-start border-end border-secondary-subtle ve-sidebar" tabindex="-1" id="veSidebar" aria-labelledby="veSidebarLabel">' +
        '<div class="offcanvas-header d-lg-none py-1 border-bottom border-secondary-subtle">' +
          '<span class="text-uppercase text-secondary" id="veSidebarLabel" style="font-size:11px">' + (activePanel === 'git' ? 'Git' : activePanel === 'sync' ? '同步' : activePanel === 'extensions' ? '扩展' : activePanel === 'ai' ? 'AI 助手' : '资源管理器') + '</span>' +
          '<button type="button" class="btn-close" id="veSidebarClose" aria-label="关闭"></button>' +
        '</div>' +
        '<div class="offcanvas-body d-flex p-0">' +
          '<div class="ve-abar d-none d-lg-flex">' +
            '<div class="ib' + (activePanel === 'files' ? ' on' : '') + '" title="资源管理器" onclick="setPanel(\'files\')"><i class="bi bi-files"></i></div>' +
            '<div class="ib' + (activePanel === 'git' ? ' on' : '') + '" title="版本管理 Git" onclick="setPanel(\'git\')"><i class="bi bi-git"></i></div>' +
            '<div class="ib' + (activePanel === 'sync' ? ' on' : '') + '" title="同步" onclick="setPanel(\'sync\')"><i class="bi bi-arrow-repeat"></i></div>' +
            '<div class="ib' + (activePanel === 'extensions' ? ' on' : '') + '" title="扩展" onclick="setPanel(\'extensions\')"><i class="bi bi-puzzle"></i></div>' +
            (localStorage.getItem('ve_ext_ai') === '1' ?
              '<div class="ib' + (activePanel === 'ai' ? ' on' : '') + '" title="AI 助手" onclick="setPanel(\'ai\')"><i class="bi bi-stars"></i></div>' : '') +
            '<div class="flex-grow-1"></div>' +
            '<div class="ib" title="设置" onclick="Router.go(\'#/setting\')"><i class="bi bi-gear"></i></div>' +
            '<div class="ib" title="' + esc(auth.username) + '" onclick="Router.go(\'#/setting\')"><i class="bi bi-person-circle"></i></div>' +
          '</div>' +
          '<div class="panel">' + (activePanel === 'git' ? gitPanel : activePanel === 'sync' ? syncPanel() : activePanel === 'extensions' ? extensionsPanel() : activePanel === 'ai' ? aiPanel() : filesPanel) + '</div>' +
        '</div>' +
      '</aside>' +
      '<div class="ve-resizer ve-resizer-v d-none d-lg-block" id="veSidebarResizer" title="拖动调整侧边栏宽度"></div>' +
      '<main class="flex-grow-1 d-flex flex-column overflow-hidden">' +
        '<div class="d-flex align-items-center gap-2 px-3 py-1 bg-body-tertiary border-bottom border-secondary-subtle flex-shrink-0">' +
          '<button class="btn btn-sm btn-outline-secondary py-0 d-lg-none" onclick="setPanel(\'files\')" title="文件资源管理器"><i class="bi bi-files"></i></button>' +
          '<button class="btn btn-sm btn-outline-secondary py-0 d-lg-none" onclick="setPanel(\'git\')" title="Git 面板"><i class="bi bi-git"></i></button>' +
          '<button class="btn btn-sm btn-outline-secondary py-0 d-lg-none" onclick="setPanel(\'sync\')" title="同步"><i class="bi bi-arrow-repeat"></i></button>' +
          '<button class="btn btn-sm btn-outline-secondary py-0 d-lg-none" onclick="setPanel(\'extensions\')" title="扩展"><i class="bi bi-puzzle"></i></button>' +
          (localStorage.getItem('ve_ext_ai') === '1' ?
            '<button class="btn btn-sm btn-outline-secondary py-0 d-lg-none" onclick="setPanel(\'ai\')" title="AI 助手"><i class="bi bi-stars"></i></button>' : '') +
          '<span class="ms-auto">' +
            '<button class="btn btn-sm btn-outline-secondary py-0 d-md-none" id="vePreviewToggle" onclick="toggleMobilePreview()" title="切换预览/编辑">' +
              '<i class="bi bi-' + (mobilePreviewMode ? 'pencil' : 'eye') + '"></i>' +
              (mobilePreviewMode ? ' 编辑' : ' 预览') +
            '</button>' +
          '</span>' +
        '</div>' +
        '<div class="d-flex align-items-end border-bottom flex-shrink-0 ve-tabs" style="overflow-x:auto;background:var(--bs-body-bg)">' +
          (openTabs.length === 0 ?
            '<div class="text-secondary small px-2 py-1">未打开文件</div>' :
            openTabs.map(t => {
              const isActive = t.id === activeTabId;
              const label = (t.unsaved ? '* ' : '') + esc(t.label);
              return '<div class="d-flex align-items-center gap-1 px-2 py-1 small ve-tab border-end border-secondary-subtle' + (isActive ? ' on' : '') + '" style="cursor:pointer;white-space:nowrap;min-width:80px;max-width:200px;border-bottom:2px solid ' + (isActive ? 'var(--ve-accent)' : 'transparent') + ';background:' + (isActive ? 'var(--bs-body-bg)' : 'transparent') + '" onclick="switchTab(\'' + esc(t.id) + '\')">' +
                '<i class="bi bi-file-earmark-text text-secondary" style="font-size:11px"></i>' +
                '<span class="flex-grow-1 text-truncate' + (isActive ? '' : ' text-secondary') + '">' + label + '</span>' +
                '<span class="ve-tab-close" onclick="event.stopPropagation();closeTab(\'' + esc(t.id) + '\')"><i class="bi bi-x"></i></span>' +
              '</div>';
            }).join('')
          ) +
        '</div>' +
        '<div class="ve-split">' +
          '<div class="pane d-flex flex-column ve-edp' + (effLayout === 'preview-only' ? ' d-none' : '') + '" id="veEditorPane">' +
            '<div class="ve-editor-area">' +
              '<div class="ve-lngutter"><div class="ve-lngutter-inner" id="veLnNums"></div></div>' +
              '<div class="ve-editor-scroll">' +
                '<pre class="ve-hl" id="veHighlight" aria-hidden="true"></pre>' +
                '<textarea class="ve-editor" id="veEditor" spellcheck="false" placeholder="在此输入 Markdown..."></textarea>' +
              '</div>' +
            '</div>' +
          '</div>' +
          // v0.5.6：移动端（<768px）双 pane 始终渲染、以 d-none 切换（编辑/预览二选一全屏），
          // 否则 editor-only 初始态下 #vePreview 不在 DOM，「预览」按钮无处可切
          (effLayout !== 'editor-only' || window.innerWidth < 768 ?
            (effLayout === 'default' ? '<div class="ve-resizer ve-resizer-v d-none d-md-block" id="veSplitResizer" title="拖动调整编辑/预览宽度"></div>' : '') +
            '<div class="pane ve-preview' + (window.innerWidth < 768 && !mobilePreviewMode ? ' d-none' : '') + '" id="vePreview"><div class="ve-scroll">' + parseMd(editor.content || '') + '</div></div>' : '') +
        '</div>' +
      '</main>' +
    '</div>' +
    '<div class="ve-statusbar d-flex align-items-center gap-3 px-3 flex-shrink-0 small">' +
      '<span class="cursor-pointer" onclick="menuSwitchBranch()" title="切换分支"><i class="bi bi-diagram-3 me-1"></i>' + esc(editor.gitBranch || 'main') + '</span>' +
      '<span class="d-flex align-items-center' + (editor.unsaved ? '' : ' d-none') + '" id="veUnsavedBar"><span class="text-warning me-1">*</span>未保存</span>' +
      '<span id="veWordCount" title="字数（含空白符）"></span>' +
      '<span class="ms-auto" id="veCursorPos">第 1 行 1 列</span>' +
      '<span class="d-none d-md-inline">VanillaEditor ' + VE_VERSION + '</span>' +
      '<span class="d-none d-md-inline" id="veClock"></span><button class="btn btn-sm py-0 d-md-none" onclick="toggleFullscreen()" title="全屏"><i class="bi bi-arrows-fullscreen"></i></button>' +
    '</div>';

  // v0.6.1：重建后恢复移动端抽屉（浏览文件树期间保持打开；打开文件走 openFile 主动收起）
  if (drawerWasShown) {
    const sbNew = document.getElementById('veSidebar');
    if (sbNew) {
      sbNew.classList.add('show');
      if (!document.querySelector('.offcanvas-backdrop')) {
        const bp = document.createElement('div');
        bp.className = 'offcanvas-backdrop fade';
        document.body.appendChild(bp);
        requestAnimationFrame(() => bp.classList.add('show'));
      }
      document.body.classList.add('modal-open');
    }
  }

  const ta = document.getElementById('veEditor');
  if (ta) {
    ta.value = editor.content;
    renderHighlight(ta.value);
    updateWordCount();
    updateCursorPos();
    ta.addEventListener('input', e => {
      editor.content = e.target.value;
      editor.unsaved = true;
      const pv = document.getElementById('vePreview');
      if (pv && effLayout !== 'editor-only') {
        const scrollEl = pv.querySelector('.ve-scroll');
        if (scrollEl) scrollEl.innerHTML = parseMd(editor.content);
        else pv.innerHTML = '<div class="ve-scroll">' + parseMd(editor.content) + '</div>';
      }
      renderHighlight(editor.content);
      updateWordCount();
      updateCursorPos();
      const tab = openTabs.find(t => t.id === activeTabId);
      if (tab) { tab.unsaved = editor.unsaved; const et = document.getElementById('veEditor'); if (et) tab.scrollPos = et.scrollTop; }
      updateTabLabel(tab);
      const ub = document.getElementById('veUnsavedBar');
      if (ub) ub.classList.toggle('d-none', !editor.unsaved);
      clearTimeout(saveTimer);
      saveTimer = setTimeout(async () => {
        if (!editor.activeDocId || !editor.activeFilePath) return;
        const r = await apiFetch('/files/' + editor.activeDocId + '/' + encodeURIComponent(editor.activeFilePath), {
          method: 'PUT', body: JSON.stringify({ content: editor.content })
        });
        if (r) {
          editor.unsaved = false;
          if (tab) { tab.unsaved = false; updateTabLabel(tab); }
          if (ub) ub.classList.add('d-none');
          toast('已保存', 'ok');
        }
      }, 1500);
    });
    ta.addEventListener('keyup', updateCursorPos);
    ta.addEventListener('click', updateCursorPos);
    ta.addEventListener('keydown', e => {
      // Tab 缩进（保留）
      if (e.key === 'Tab') {
        e.preventDefault();
        const s = ta.selectionStart, en = ta.selectionEnd;
        ta.value = ta.value.slice(0, s) + '  ' + ta.value.slice(en);
        ta.selectionStart = ta.selectionEnd = s + 2;
        ta.dispatchEvent(new Event('input', { bubbles: true }));
        return;
      }
      // 快捷键（DESIGN 4.7）
      if (e.ctrlKey || e.metaKey) {
        switch (e.key.toLowerCase()) {
          case 's': e.preventDefault(); saveNow(); return;
          case 'b': e.preventDefault(); insertBold(); return;
          case 'i': e.preventDefault(); insertItalic(); return;
          case 'k': e.preventDefault(); insertLink(); return;
          case 'z': e.preventDefault(); execCmd('undo'); return;
          case 'y': e.preventDefault(); execCmd('redo'); return;
          case 'f': e.preventDefault(); execFind(); return;
          case 'h': e.preventDefault(); execReplace(); return;
          case 'w': e.preventDefault(); closeActiveTab(); return;
          case 'o': e.preventDefault(); openWorkspaceModal(); return;
        }
      }
    });
    const lnEl = document.getElementById('veLnNums');
    ta.addEventListener('scroll', () => {
      const hlEl = document.getElementById('veHighlight');
      if (hlEl) { hlEl.scrollTop = ta.scrollTop; hlEl.scrollLeft = ta.scrollLeft; }
      if (lnEl) { lnEl.scrollTop = ta.scrollTop; }
      const pvScroll = document.querySelector('#vePreview .ve-scroll');
      if (pvScroll) { pvScroll.scrollTop = ta.scrollTop; pvScroll.scrollLeft = ta.scrollLeft; }
      const tab = openTabs.find(t => t.id === activeTabId);
      if (tab) tab.scrollPos = ta.scrollTop;
    });
  }
  applyLayout();
  initResizers();
  applyMobilePreviewState();
  startAutoSave();
  if (activePanel === 'git' || activePanel === 'sync') loadGitData();
}

// ── Editor helpers: word count / cursor pos / tab label ──────
function updateWordCount() {
  const el = document.getElementById('veWordCount');
  if (!el) return;
  const n = (editor.content || '').length;
  el.textContent = n + ' 个字';
}

function updateCursorPos() {
  const el = document.getElementById('veCursorPos');
  const ta = document.getElementById('veEditor');
  if (!el || !ta) return;
  const pos = ta.selectionStart || 0;
  const before = (ta.value || '').slice(0, pos);
  const lines = before.split('\n');
  const row = lines.length;
  const col = lines[lines.length - 1].length + 1;
  el.textContent = '第 ' + row + ' 行 ' + col + ' 列';
}

function updateTabLabel(tab) {
  if (!tab) return;
  const idx = openTabs.indexOf(tab);
  const el = document.querySelectorAll('.ve-tab .text-truncate')[idx];
  if (el) el.textContent = (tab.unsaved ? '* ' : '') + tab.label;
}

// ── Settings page ────────────────────────────────────────────
let currentSettingTab = 'workspace';
let settingSidebarCollapsed = false;

async function renderSetting() {
  const app = document.getElementById('app');
  let me = null;
  try { me = await apiFetch('/auth/me'); } catch (e) {}
  if (!me) return;

  const menuItems = [
    { id: 'workspace', icon: 'bi-speedometer2', label: '工作台' },
    { id: 'account', icon: 'bi-person-badge', label: '账号管理' },
    { id: 'appearance', icon: 'bi-palette', label: '外观' },
    { id: 'network', icon: 'bi-shield-lock', label: '网络和安全' },
    { id: 'ai', icon: 'bi-stars', label: 'AI 助手' },
    { id: 'git', icon: 'bi-git', label: 'Git' },
    { id: 'about', icon: 'bi-info-circle', label: '关于' },
  ];

  function renderContent(tab) {
    return renderSettingContent(tab);
  }

  app.innerHTML =
    '<nav class="navbar navbar-expand-lg bg-body-tertiary border-bottom border-secondary-subtle px-2 py-1 flex-shrink-0">' +
      '<div class="container-fluid">' +
        '<span class="ve-settings-hamburger-spacer d-lg-none"></span>' +
        '<a class="navbar-brand ve-brand mb-0 mx-lg-0 mx-auto" href="#/editor"><i class="bi bi-journal-richtext me-1"></i><span class="ve-logo-text">VanillaEditor</span></a>' +
        '<button class="navbar-toggler border-0 shadow-none d-lg-none" type="button" id="veSettingsToggler" aria-label="展开菜单">' +
          '<i class="bi bi-list"></i>' +
        '</button>' +
        '<div class="collapse navbar-collapse" id="veSettingsNav">' +
          '<ul class="navbar-nav me-auto">' +
            '<li class="nav-item"><a class="nav-link" href="#/editor"><i class="bi bi-pencil-square me-1"></i>编辑器</a></li>' +
            '<li class="nav-item"><a class="nav-link" href="#/setting"><i class="bi bi-gear me-1"></i>设置</a></li>' +
          '</ul>' +
          '<div class="dropdown">' +
            '<a class="nav-link dropdown-toggle p-0" href="#" data-bs-toggle="dropdown" role="button" aria-expanded="false">' +
              '<i class="bi bi-person-circle me-1"></i>' + esc(auth.username) +
            '</a>' +
            '<ul class="dropdown-menu dropdown-menu-end">' +
              '<li><a class="dropdown-item" href="#" onclick="logout();return false"><i class="bi bi-box-arrow-right me-2"></i>退出登录</a></li>' +
            '</ul>' +
          '</div>' +
        '</div>' +
      '</div>' +
    '</nav>' +
      '<div class="offcanvas offcanvas-end d-lg-none" tabindex="-1" id="veSettingsMenuOffcanvas" aria-labelledby="veSettingsMenuOffcanvasLabel">' +
      '<div class="offcanvas-header border-bottom border-secondary-subtle">' +
        '<h6 class="offcanvas-title text-uppercase text-secondary" id="veSettingsMenuOffcanvasLabel" style="font-size:11px;letter-spacing:1px">设置</h6>' +
        '<button type="button" class="btn-close" id="veSettingsMenuClose" aria-label="关闭"></button>' +
      '</div>' +
      '<div class="offcanvas-body p-0">' +
        '<ul class="list-unstyled mb-0">' +
          menuItems.map(m => '<li><a class="dropdown-item d-block py-3 px-4 text-body" href="#" onclick="switchSettingTab(\'' + m.id + '\');closeSettingsMenu();return false"><i class="bi bi-' + m.icon + ' me-2"></i>' + m.label + '</a></li>').join('') +
          '<li><hr class="dropdown-divider my-0"></li>' +
          '<li><a class="dropdown-item d-block py-3 px-4 text-body" href="#/editor" onclick="closeSettingsMenu()"><i class="bi bi-pencil-square me-2"></i>编辑器</a></li>' +
          '<li><hr class="dropdown-divider my-0"></li>' +
          '<li><a class="dropdown-item d-block py-3 px-4 text-body" href="#" onclick="logout();closeSettingsMenu();return false"><i class="bi bi-box-arrow-right me-2"></i>退出登录</a></li>' +
        '</ul>' +
      '</div>' +
    '</div>' +
    '<div class="d-flex flex-grow-1 overflow-hidden">' +
      '<nav class="d-flex flex-column flex-shrink-0 border-end border-secondary-subtle ve-setting-sidebar"' +
        ' id="veSettingSidebar"' +
        ' style="width:' + (settingSidebarCollapsed ? '48px' : '200px') + '">' +
        '<div class="d-flex align-items-center gap-1 px-2 py-2 border-bottom border-secondary-subtle">' +
          '<button class="btn btn-sm border-0 shadow-none flex-shrink-0" type="button" id="veSettingSidebarToggle" title="收起/展开侧边栏">' +
            '<i class="bi bi-' + (settingSidebarCollapsed ? 'chevron-right' : 'chevron-left') + '"></i>' +
          '</button>' +
          '<span class="text-uppercase text-secondary" style="font-size:11px;letter-spacing:1px;white-space:nowrap;overflow:hidden"' +
            ' id="veSettingSidebarTitle"' + (settingSidebarCollapsed ? ' hidden' : '') + '>设置</span>' +
        '</div>' +
        '<div class="flex-grow-1 overflow-auto py-2" id="veSettingMenuList"' + (settingSidebarCollapsed ? ' hidden' : '') + '>' +
          menuItems.map(m =>
            '<div class="ve-setting-menu-item px-3 py-2 cursor-pointer d-flex align-items-center gap-2' +
              (currentSettingTab === m.id ? ' active text-body bg-body-tertiary border-start border-primary' : ' text-secondary') + '"' +
              ' onclick="switchSettingTab(\'' + m.id + '\')">' +
              '<i class="bi bi-' + m.icon + '"></i>' +
              '<span class="small">' + m.label + '</span>' +
            '</div>'
          ).join('') +
        '</div>' +
      '</nav>' +
      '<div class="flex-grow-1 overflow-auto p-4" id="veSettingContent">' +
        renderContent(currentSettingTab) +
      '</div>' +
    '</div>' +
    '<div class="ve-statusbar d-flex align-items-center gap-3 px-3 flex-shrink-0 small">' +
      '<span class="ms-auto d-none d-md-inline">VanillaEditor ' + VE_VERSION + '</span>' +
      '<span class="d-none d-md-inline" id="veClock"></span><button class="btn btn-sm py-0 d-md-none" onclick="toggleFullscreen()" title="全屏"><i class="bi bi-arrows-fullscreen"></i></button>' +
    '</div>';

  const sc = document.getElementById('veSettingsMenuClose');
  if (sc) sc.addEventListener('click', closeSettingsMenu);
  // 汉堡按钮 #veSettingsToggler 的开合由全局委托监听器处理（initOffcanvasDelegate 同块，见 865 行）；
  // v0.5.2 修复：此前此处又注册了一个同名监听器，两次 toggle 互相抵消（先开后关），
  // 导致移动端设置分组抽屉永远打不开、分组菜单收起按钮无从进入。
  const ssb = document.getElementById('veSettingSidebarToggle');
  if (ssb) ssb.addEventListener('click', e => {
    e.preventDefault();
    toggleSettingSidebar();
  });
  document.addEventListener('click', e => {
    if (!e.target.closest('#veSettingsMenuOffcanvas') && !e.target.closest('#veSettingsToggler') && !e.target.closest('#veSettingSidebarToggle')) {
      closeSettingsMenu();
    }
  });
  if (currentSettingTab === 'network' || currentSettingTab === 'git') {
    loadRemoteListIntoSetting();
    loadAccessControl();
  }
  if (currentSettingTab === 'ai') {
    loadAiSettings();
  }
  if (currentSettingTab === 'workspace') {
    loadWorkspaceStats();  // v0.6.0 修复：默认 tab 即工作台，初次渲染也要加载（此前统计卡/热力图空白）
  }
}

function switchSettingTab(tab) {
  currentSettingTab = tab;
  const items = document.querySelectorAll('.ve-setting-menu-item');
  const menuIds = ['workspace', 'account', 'appearance', 'network', 'ai', 'git', 'about'];
  items.forEach((el, i) => {
    const isActive = menuIds[i] === tab;
    el.className = 've-setting-menu-item px-3 py-2 cursor-pointer d-flex align-items-center gap-2' +
      (isActive ? ' active text-body bg-body-tertiary border-start border-primary' : ' text-secondary');
  });
  const content = document.getElementById('veSettingContent');
  if (content) content.innerHTML = renderSettingContent(tab);
  if (tab === 'network' || tab === 'git') {
    loadRemoteListIntoSetting();
    loadAccessControl();
  }
  if (tab === 'workspace') {
    loadWorkspaceStats();
  }
}

function toggleSettingSidebar() {
  settingSidebarCollapsed = !settingSidebarCollapsed;
  localStorage.setItem('ve_setting_sidebar_collapsed', settingSidebarCollapsed ? '1' : '0');
  // v0.5.4：收起时侧栏缩为 48px 窄条（仅剩展开按钮），标题与菜单列表隐藏——
  // 按钮固定在"设置"标题左侧左对齐，收起后仍有展开入口（旧方案 display:none 导致按钮随列消失）
  const sidebar = document.getElementById('veSettingSidebar');
  if (sidebar) sidebar.style.width = settingSidebarCollapsed ? '48px' : '200px';
  const title = document.getElementById('veSettingSidebarTitle');
  if (title) title.hidden = settingSidebarCollapsed;
  const list = document.getElementById('veSettingMenuList');
  if (list) list.hidden = settingSidebarCollapsed;
  const btn = document.getElementById('veSettingSidebarToggle');
  if (btn) btn.innerHTML = '<i class="bi bi-' + (settingSidebarCollapsed ? 'chevron-right' : 'chevron-left') + '"></i>';
}

async function loadWorkspaceStats() {
  try {
    const summary = await apiFetch('/stats/summary');
    if (summary) {
      const totalEl = document.getElementById('ve-stats-total');
      const todayEl = document.getElementById('ve-stats-today');
      if (totalEl) totalEl.textContent = (summary.total_words || 0).toLocaleString();
      if (todayEl) todayEl.textContent = (summary.today_words || 0).toLocaleString();
    }
    const days = await apiFetch('/stats?days=365');
    if (days && days.stats) {
      renderHeatmap(days.stats);
    }
  } catch (e) { /* non-fatal */ }
}

function renderHeatmap(stats) {
  const container = document.getElementById('ve-heatmap');
  if (!container || !stats.length) return;
  const sorted = [...stats].sort((a, b) => (a.date || '').localeCompare(b.date || ''));
  const map = {};
  for (const s of sorted) { map[s.date] = s.words_added || 0; }
  const today = new Date();
  const dayOfWeek = today.getDay() || 7;
  const monday = new Date(today);
  monday.setDate(today.getDate() - dayOfWeek + 1);
  let html = '<div class="d-flex flex-wrap" style="gap:2px">';
  for (let week = 0; week < 52; week++) {
    html += '<div class="d-flex flex-column gap-1" style="gap:2px">';
    for (let day = 0; day < 7; day++) {
      const d = new Date(monday);
      d.setDate(monday.getDate() + week * 7 + day);
      const ds = d.toISOString().slice(0, 10);
      const wc = map[ds] || 0;
      let color = 'var(--bs-secondary-bg)';
      if (wc > 0) {
        if (wc < 500) color = '#9be9a8';
        else if (wc < 1500) color = '#40c463';
        else if (wc < 3000) color = '#30a14e';
        else if (wc < 6000) color = '#216e39';
        else color = '#1a4d2e';
      }
      const title = ds + ': ' + wc.toLocaleString() + ' characters';
      html += '<div title="' + title + '" style="width:11px;height:11px;background:' + color + ';border-radius:2px;display:block;"></div>';
    }
    html += '</div>';
  }
  html += '</div>';
  container.innerHTML = html;
}

function renderSettingContent(tab) {
  if (tab === 'workspace') {
    // 写作统计（从服务端加载）
    return '<div class="card h-100" style="max-width:720px">' +
      '<div class="card-header bg-transparent border-secondary-subtle"><i class="bi bi-speedometer2 me-1"></i>工作台</div>' +
      '<div class="card-body">' +
        '<div class="row g-3 mb-4">' +
          '<div class="col-6 col-md-4"><div class="border border-secondary-subtle rounded p-3 text-center"><div class="text-secondary small">累计写字数</div><div class="fs-4 fw-semibold" id="ve-stats-total">-</div></div></div>' +
          '<div class="col-6 col-md-4"><div class="border border-secondary-subtle rounded p-3 text-center"><div class="text-secondary small">今日写字数</div><div class="fs-4 fw-semibold" id="ve-stats-today">-</div></div></div>' +
          '<div class="col-6 col-md-4"><div class="border border-secondary-subtle rounded p-3 text-center"><div class="text-secondary small">打开文件数</div><div class="fs-4 fw-semibold">' + openTabs.length + '</div></div></div>' +
        '</div>' +
        '<div class="text-uppercase text-secondary mb-2" style="font-size:11px;letter-spacing:1px">写作格子（近一年）</div>' +
        '<div id="ve-heatmap" class="p-2"></div>' +
        '<div class="mt-2 text-secondary small" style="font-size:10px">深绿=多，浅绿=少，灰=无写作</div>' +
      '</div>' +
    '</div>';
  }
  if (tab === 'account') {
    return '<div class="card h-100" style="max-width:520px">' +
      '<div class="card-header bg-transparent border-secondary-subtle"><i class="bi bi-person-badge me-1"></i>账号管理</div>' +
      '<div class="card-body">' +
        '<div class="d-flex align-items-center mb-4">' +
          '<i class="bi bi-person-circle fs-1 me-3 text-secondary"></i>' +
          '<div>' +
            '<div class="fw-semibold fs-5 d-flex align-items-center gap-2">' + esc(auth.username) +
              '<span class="badge text-bg-primary" title="角色（多用户体系为规划功能）">超级管理员</span>' +
            '</div>' +
            '<div class="text-secondary small">本地账号，数据存储于 data/' + esc(auth.username) + '/</div>' +
          '</div>' +
        '</div>' +
        '<div class="d-flex gap-2">' +
          '<button class="btn btn-outline-primary flex-fill" onclick="menuChangePassword()"><i class="bi bi-key me-1"></i>修改密码</button>' +
          '<button class="btn btn-outline-danger flex-fill" onclick="logout()"><i class="bi bi-box-arrow-right me-1"></i>退出登录</button>' +
        '</div>' +
        '<div class="text-secondary small mt-4"><i class="bi bi-info-circle me-1"></i>登录设备管理（白/黑名单、锁定）依赖第 6 章 Devices API，为规划功能。</div>' +
      '</div>' +
    '</div>';
  }
  if (tab === 'appearance') {
    const theme = localStorage.getItem('ve_theme') || 'dark';
    const layout = localStorage.getItem('ve_layout') || 'default';
    const showHidden = localStorage.getItem('ve_show_hidden') === '1';
    return '<div class="card h-100" style="max-width:520px">' +
      '<div class="card-header bg-transparent border-secondary-subtle"><i class="bi bi-palette me-1"></i>外观</div>' +
      '<div class="card-body">' +
        '<div class="mb-3">' +
          '<label class="form-label small fw-semibold">主题</label>' +
          '<select class="form-select form-select-sm" onchange="setTheme(this.value)">' +
            '<option value="dark"' + (theme === 'dark' ? ' selected' : '') + '>暗色</option>' +
            '<option value="light"' + (theme === 'light' ? ' selected' : '') + '>亮色</option>' +
            '<option value="auto"' + (theme === 'auto' ? ' selected' : '') + '>跟随系统</option>' +
          '</select>' +
        '</div>' +
        '<div class="mb-3">' +
          '<label class="form-label small fw-semibold">编辑器字号 <span class="text-secondary" id="veFontSizeLabel">' + fontSize + 'px</span></label>' +
          '<input type="range" class="form-range" min="12" max="24" value="' + fontSize + '" oninput="onFontSizeChange(this.value)">' +
          '<div class="d-flex justify-content-between text-secondary" style="font-size:11px"><span>12px</span><span>24px</span></div>' +
        '</div>' +
        '<div class="mb-3">' +
          '<label class="form-label small fw-semibold">默认工作区布局</label>' +
          '<select class="form-select form-select-sm" onchange="setLayout(this.value)">' +
            '<option value="default"' + (layout === 'default' ? ' selected' : '') + '>默认（分屏）</option>' +
            '<option value="editor-only"' + (layout === 'editor-only' ? ' selected' : '') + '>仅编辑区</option>' +
            '<option value="preview-only"' + (layout === 'preview-only' ? ' selected' : '') + '>仅预览区</option>' +
          '</select>' +
        '</div>' +
        '<div class="form-check form-switch">' +
          '<input class="form-check-input" type="checkbox" role="switch" id="veShowHidden" ' + (showHidden ? 'checked' : '') + ' onchange="localStorage.setItem(\'ve_show_hidden\', this.checked ? \'1\' : \'0\')">' +
          '<label class="form-check-label small" for="veShowHidden">显示隐藏文件（. 开头的文件和文件夹）</label>' +
        '</div>' +
      '</div>' +
    '</div>';
  }
  if (tab === 'ai') {
    // AI 助手设置（DESIGN 3.4 AI 助手组 / 4.10）：API 配置卡 + MCP 服务器卡，内容异步填充
    return '<div class="card h-100" style="max-width:640px">' +
      '<div class="card-header bg-transparent border-secondary-subtle"><i class="bi bi-stars me-1"></i>AI API（OpenAI 兼容）</div>' +
      '<div class="card-body" id="veAiApiBody"><div class="text-secondary small">加载中…</div></div>' +
      '<div class="card-header bg-transparent border-secondary-subtle border-top"><i class="bi bi-plug me-1"></i>MCP 服务器（外部 AI 客户端接入）</div>' +
      '<div class="card-body" id="veAiMcpBody"><div class="text-secondary small">加载中…</div></div>' +
    '</div>';
  }
  if (tab === 'network') {
    return '<div class="card h-100" style="max-width:640px">' +
      '<div class="card-header bg-transparent border-secondary-subtle"><i class="bi bi-shield-lock me-1"></i>网络和安全</div>' +
      '<div class="card-body" id="veAccessControlBody" style="min-height:120px"></div>' +
      '<div class="card-header bg-transparent border-secondary-subtle border-top"><i class="bi bi-hdd-network me-1"></i>同步设备管理</div>' +
      '<div class="card-body" id="veRemoteListBody" style="min-height:60px">' +
        '<div class="text-secondary small">设备配对协议（一次性配对码 + 90 天设备令牌）为规划功能（DESIGN.md 第 7 章）。当前版本通过 Git 远端管理同步设备，入口见「Git」设置页。</div>' +
      '</div>' +
      '<div class="card-header bg-transparent border-secondary-subtle border-top"><i class="bi bi-cloud-arrow-up me-1"></i>SMB/NAS 备份</div>' +
      '<div class="card-body" id="veBackupBody" style="min-height:60px">' +
        '<div class="small text-secondary mb-3">将完整数据目录打包并上传至 NAS/SMB 共享文件夹进行离线备份。</div>' +
        '<div id="veBackupConfig" class="mb-3"></div>' +
        '<button class="btn btn-outline-primary btn-sm" onclick="showSmbConfig()"><i class="bi bi-gear me-1"></i>配置备份</button> ' +
        '<button class="btn btn-outline-success btn-sm ms-2" onclick="runBackup()"><i class="bi bi-cloud-upload me-1"></i>立即备份</button>' +
      '</div>' +
    '</div>';
  }
  if (tab === 'git') {
    return '<div class="card h-100" style="max-width:560px">' +
      '<div class="card-header bg-transparent border-secondary-subtle"><i class="bi bi-git me-1"></i>Git</div>' +
      '<div class="card-body">' +
        '<p class="text-secondary small mb-3">当前作用文档：' +
          (editor.activeDocId ? '<span class="badge text-bg-secondary ms-1">' + esc(activeWorkspaceName()) + '</span>' : '<span class="text-warning ms-1">未选择</span>') +
        '</p>' +
        '<div class="mb-3">' +
          '<label class="form-label small fw-semibold">自动推送</label>' +
          '<div class="form-check form-switch">' +
            '<input class="form-check-input" type="checkbox" role="switch" id="veAutoPush" ' + (localStorage.getItem('ve_auto_push') === '1' ? 'checked' : '') + ' onchange="localStorage.setItem(\'ve_auto_push\', this.checked ? \'1\' : \'0\');toast(this.checked ? \'自动推送已开启\' : \'自动推送已关闭\', \'info\')">' +
            '<label class="form-check-label small" for="veAutoPush">每次保存成功后自动 push 到默认远端</label>' +
          '</div>' +
        '</div>' +
        '<div class="d-grid gap-2">' +
          '<button class="btn btn-outline-secondary text-start" onclick="menuGitConfig()"><i class="bi bi-person-vcard me-2"></i>Git 个人信息（user.name / user.email）</button>' +
          '<button class="btn btn-outline-secondary text-start" onclick="menuRemotes()"><i class="bi bi-hdd-network me-2"></i>远端仓库管理</button>' +
          '<button class="btn btn-outline-secondary text-start" onclick="menuViewHistory()"><i class="bi bi-clock-history me-2"></i>查看历史</button>' +
          '<button class="btn btn-outline-secondary text-start" onclick="menuNewBranch()"><i class="bi bi-plus-square me-2"></i>添加新分支</button>' +
          '<button class="btn btn-outline-secondary text-start" onclick="menuSwitchBranch()"><i class="bi bi-arrow-left-right me-2"></i>切换分支</button>' +
          '<button class="btn btn-outline-secondary text-start" onclick="menuMergeBranch()"><i class="bi bi-sign-merge-left me-2"></i>合并分支</button>' +
          '<button class="btn btn-outline-warning text-start" onclick="menuReset()"><i class="bi bi-arrow-counterclockwise me-2"></i>回退版本</button>' +
        '</div>' +
      '</div>' +
    '</div>';
  }
  if (tab === 'about') {
    return '<div class="card h-100" style="max-width:520px">' +
      '<div class="card-header bg-transparent border-secondary-subtle"><i class="bi bi-info-circle me-1"></i>关于</div>' +
      '<div class="card-body">' +
        '<div class="d-flex align-items-center mb-3">' +
          '<i class="bi bi-journal-richtext fs-1 me-3" style="color:var(--ve-accent)"></i>' +
          '<div>' +
            '<div class="fw-semibold fs-5" style="color:var(--ve-accent)">VanillaEditor</div>' +
            '<div class="text-secondary small">' + VE_VERSION + ' — 分布式多用户离线 Markdown 编辑器</div>' +
          '</div>' +
        '</div>' +
        '<p class="text-secondary small">每台设备独立运行，数据完全存储在本地，通过 Git 协议实现设备间端到端同步，无需任何第三方服务器。</p>' +
        '<hr class="border-secondary-subtle">' +
        '<div class="text-secondary small mb-1"><i class="bi bi-person me-2"></i>作者：SanmiaoDiary</div>' +
        '<div class="text-secondary small mb-1"><i class="bi bi-c-circle me-2"></i>版权：© 2026 VanillaEditor</div>' +
        '<div class="text-secondary small mb-3"><i class="bi bi-file-earmark-text me-2"></i>设计文档：DESIGN.md（唯一设计文档，实现差异见 UI_STATUS.md）</div>' +
        '<hr class="border-secondary-subtle">' +
        '<div class="text-secondary" style="font-size:12px">' +
          '<div class="mb-1 fw-semibold">依赖</div>' +
          '<div>· Python 3.10+ / Flask 3</div>' +
          '<div>· Bootstrap 5.3.3 + Bootstrap Icons 1.11.3（本地）</div>' +
          '<div>· Git（subprocess 调用 CLI）</div>' +
          '<div>· bcrypt + PyJWT</div>' +
        '</div>' +
      '</div>' +
    '</div>';
  }
  return '';
}

function menuChangePassword() {
  showModal('修改密码',
    '<div class="mb-2">' +
      '<label class="form-label small">旧密码</label>' +
      '<input type="password" class="form-control form-control-sm" id="pwOld">' +
    '</div>' +
    '<div class="mb-2">' +
      '<label class="form-label small">新密码</label>' +
      '<input type="password" class="form-control form-control-sm" id="pwNew">' +
    '</div>' +
    '<div class="mb-2">' +
      '<label class="form-label small">确认新密码</label>' +
      '<input type="password" class="form-control form-control-sm" id="pwNew2">' +
    '</div>' +
    '<div class="text-secondary small"><i class="bi bi-exclamation-triangle me-1"></i>新密码长度至少 8 位；修改后其他设备需重新登录。</div>',
    '<button class="btn btn-primary btn-sm" onclick="saveChangePassword()">保存</button>');
}

async function saveChangePassword() {
  const oldPw = document.getElementById('pwOld').value;
  const newPw = document.getElementById('pwNew').value;
  const newPw2 = document.getElementById('pwNew2').value;
  if (newPw !== newPw2) return toast('两次输入的新密码不一致', 'err');
  if (newPw.length < 8) return toast('新密码长度至少 8 位', 'err');
  try {
    const r = await apiFetch('/auth/password', { method: 'POST', body: JSON.stringify({ old_password: oldPw, new_password: newPw }) });
    if (r && r.ok) {
      closeModal();
      toast('密码已修改，正在刷新令牌…', 'ok');
      const t = await apiFetch('/auth/refresh', { method: 'POST' });
      if (t && t.token) { auth.login(t.token, auth.username); }
    }
  } catch (e) {
    toast(e.message || '修改失败', 'err');
  }
}

async function loadRemoteListIntoSetting() {
  const body = document.getElementById('veRemoteListBody');
  if (!body) return;
  let remoteList = [];
  if (editor.activeDocId) {
    try { const r = await apiFetch('/sync/status?doc_id=' + encodeURIComponent(editor.activeDocId)); if (r) { remoteList = r.remotes || []; syncStatus = r; } } catch (e) {}
  }
  body.innerHTML = remoteList.length === 0
    ? '<div class="text-secondary small">暂无远端设备</div>'
    : remoteList.map(r =>
        '<div class="d-flex align-items-center gap-2 py-1 border-bottom border-secondary-subtle small">' +
          '<i class="bi bi-router text-secondary"></i>' +
          '<span class="flex-grow-1 text-truncate">' + esc(r.name) + '</span>' +
          '<span class="text-secondary text-truncate" style="max-width:45%">' + esc(r.url) + '</span>' +
          (editor.activeDocId ?
            '<button class="btn btn-sm btn-outline-secondary py-0" title="拉取" onclick="pullFromRemote(\'' + esc(r.name) + '\')"><i class="bi bi-cloud-download"></i></button>' +
            '<button class="btn btn-sm btn-outline-secondary py-0" title="推送" onclick="pushToRemote(\'' + esc(r.name) + '\')"><i class="bi bi-cloud-upload"></i></button>' : '') +
          '<button class="btn btn-sm btn-outline-danger py-0" title="移除" onclick="removeRemote(\'' + esc(r.name) + '\')"><i class="bi bi-x-lg"></i></button>' +
        '</div>').join('');
}

let accessStatusCache = null;

async function loadAccessControl() {
  const body = document.getElementById('veAccessControlBody');
  if (!body) return;
  try {
    const data = await apiFetch('/access/status');
    if (!data) return;
    accessStatusCache = data;
    const enabled = data.enabled;
    const auth2 = data.auth2_enabled !== false;
    body.innerHTML =
      '<div class="d-flex align-items-center justify-content-between mb-2">' +
        '<div>' +
          '<div class="fw-semibold">远程访问</div>' +
          '<div class="text-secondary small">允许局域网内其他设备通过浏览器访问本机的 VE</div>' +
        '</div>' +
        '<div class="form-check form-switch mb-0">' +
          '<input class="form-check-input" type="checkbox" role="switch" id="veAccessToggle" ' + (enabled ? 'checked' : '') + ' onchange="toggleAccess(this.checked)">' +
        '</div>' +
      '</div>' +
      '<div class="d-flex align-items-center justify-content-between mb-2">' +
        '<div>' +
          '<div class="fw-semibold">二次认证</div>' +
          '<div class="text-secondary small">开启后，开关远程访问需输入认证口令</div>' +
        '</div>' +
        '<div class="form-check form-switch mb-0">' +
          '<input class="form-check-input" type="checkbox" role="switch" ' + (auth2 ? 'checked' : '') + ' onchange="toggleAuth2(this.checked)">' +
        '</div>' +
      '</div>' +
      '<div class="d-flex align-items-center justify-content-between mb-3">' +
        '<div>' +
          '<div class="fw-semibold">认证口令</div>' +
          '<div class="text-secondary small">与登录密码独立，用于二次认证</div>' +
        '</div>' +
        '<button class="btn btn-sm btn-outline-secondary" onclick="menuAuthCode()"><i class="bi bi-key me-1"></i>设置</button>' +
      '</div>' +
      '<div class="alert alert-warning py-2 small mb-3"><i class="bi bi-exclamation-triangle me-1"></i>远程访问仅限局域网；暴露公网十分危险，需自行配置防火墙。</div>' +
      (enabled ?
        '<div class="alert alert-info py-2 small mb-3">' +
          '<div><i class="bi bi-link-45deg me-1"></i>访问地址：<strong>' + esc(data.url) + '</strong></div>' +
          '<div class="mt-1"><i class="bi bi-key me-1"></i>访问码：<strong class="font-monospace">' + esc(data.access_code) + '</strong> <button class="btn btn-sm py-0 ms-1" onclick="copyAccessCode(\'' + esc(data.access_code) + '\')"><i class="bi bi-clipboard"></i></button></div>' +
          '<div class="mt-1 text-secondary">将此地址和访问码发给局域网内的其他设备，在登录页输入即可远程访问</div>' +
        '</div>' :
        '<div class="text-secondary small">关闭远程访问后，其他设备无法通过浏览器访问本机</div>');
  } catch (e) {
    body.innerHTML = '<div class="text-danger small">加载失败</div>';
  }
}

async function toggleAuth2(on) {
  const r = await apiFetch('/access/auth2-toggle', { method: 'POST', body: JSON.stringify({ enabled: on }) });
  if (r && r.ok) toast('二次认证已' + (on ? '开启' : '关闭'), on ? 'ok' : 'info');
  else toast('操作失败', 'err');
}

// ── SMB/NAS Backup Functions ─────────────────────────────────────

let smbConfig = null;

async function loadSmbConfig() {
  try {
    smbConfig = await apiFetch('/backup/smb');
    renderSmbConfig();
  } catch (e) { /* non-fatal */ }
}

function renderSmbConfig() {
  const container = document.getElementById('veBackupConfig');
  if (!container || !smbConfig) return;
  if (!smbConfig.configured) {
    container.innerHTML = '<div class="text-secondary small">未配置 SMB 备份。点击「配置备份」填写 NAS 信息。</div>';
    return;
  }
  container.innerHTML = '<div class="small text-success mb-2"><i class="bi bi-check-circle me-1"></i>SMB 已配置：//' + esc(smbConfig.host) + '/' + esc(smbConfig.share) + ' (用户: ' + esc(smbConfig.username) + ')</div>';
}

async function showSmbConfig() {
  await loadSmbConfig();
  const host = smbConfig?.host || '';
  const share = smbConfig?.share || '';
  const username = smbConfig?.username || '';
  showInput('配置 SMB 备份', '', '', async () => {
    const input = document.getElementById('smb-config-input');
    if (!input) return;
    try {
      const cfg = JSON.parse(input.value);
      await apiFetch('/backup/smb', { method: 'POST', body: JSON.stringify(cfg) });
      smbConfig = await apiFetch('/backup/smb');
      renderSmbConfig();
      toast('SMB 配置已保存', 'ok');
    } catch (e) {
      toast('配置格式错误', 'err');
    }
  }, '<label class="form-label small fw-semibold">主机地址</label><input id="smb-host" class="form-control form-control-sm mb-2" value="' + esc(host) + '" placeholder="例如：192.168.1.100"><label class="form-label small fw-semibold">共享文件夹名</label><input id="smb-share" class="form-control form-control-sm mb-2" value="' + esc(share) + '" placeholder="例如：backups"><label class="form-label small fw-semibold">用户名</label><input id="smb-user" class="form-control form-control-sm mb-2" value="' + esc(username) + '" placeholder="SMB 用户名"><label class="form-label small fw-semibold">密码</label><input id="smb-pass" type="password" class="form-control form-control-sm mb-3" placeholder="SMB 密码">');
  // Pre-populate fields
  setTimeout(() => {
    const hostEl = document.getElementById('smb-host');
    const shareEl = document.getElementById('smb-share');
    const userEl = document.getElementById('smb-user');
    const passEl = document.getElementById('smb-pass');
    if (hostEl) hostEl.value = host;
    if (shareEl) shareEl.value = share;
    if (userEl) userEl.value = username;
  }, 100);
}

async function runBackup() {
  if (!smbConfig?.configured) {
    toast('请先配置 SMB 备份', 'err');
    return;
  }
  try {
    await apiFetch('/backup/run', { method: 'POST' });
    toast('备份任务已启动', 'ok');
    loadSmbConfig();
  } catch (e) {
    toast(e.message || '备份失败', 'err');
  }
}

function menuAuthCode() {
  showModal('设置认证口令',
    '<div class="text-secondary small mb-2">认证口令用于开启/关闭远程访问时的二次认证，与登录密码相互独立。</div>' +
    '<label class="form-label small">旧口令</label>' +
    '<input type="password" class="form-control form-control-sm mb-2" id="acOld" placeholder="首次设置可留空">' +
    '<label class="form-label small">新口令（至少 4 位）</label>' +
    '<input type="password" class="form-control form-control-sm" id="acNew">',
    '<button class="btn btn-primary btn-sm" onclick="saveAuthCode()">保存</button>');
}

async function saveAuthCode() {
  const oldCode = document.getElementById('acOld').value;
  const newCode = document.getElementById('acNew').value;
  if (!newCode || newCode.length < 4) return toast('口令长度至少 4 位', 'err');
  const r = await apiFetch('/access/auth-code', { method: 'PUT', body: JSON.stringify({ old_code: oldCode, new_code: newCode }) });
  if (r && r.ok) { closeModal(); toast('认证口令已保存', 'ok'); loadAccessControl(); }
  else toast('保存失败：' + (r ? r.error : '未知错误'), 'err');
}

async function toggleAccess(enabled) {
  const auth2 = accessStatusCache && accessStatusCache.auth2_enabled !== false;
  // 首次开启且从未设置认证口令：直接引导设置（DESIGN 4.5.1）
  if (auth2 && enabled && accessStatusCache && !accessStatusCache.has_auth_code) {
    toast('请先设置认证口令', 'err');
    menuAuthCode();
    return;
  }
  if (auth2) {
    // 二次认证：先弹模态框验证口令（开启和关闭都需要）
    showModal('二次认证确认',
      '<div class="text-secondary small mb-2"><i class="bi bi-shield-lock me-1"></i>' + (enabled ? '开启' : '关闭') + '远程访问前，请输入认证口令。</div>' +
      '<label class="form-label small">认证口令</label>' +
      '<input type="password" class="form-control form-control-sm" id="veAuthCodeInput" autofocus>',
      '<button class="btn btn-sm btn-outline-secondary" onclick="closeModal()">取消</button>' +
      '<button class="btn btn-sm btn-primary" onclick="confirmToggleAccess(' + !!enabled + ')">确认</button>');
    return;
  }
  await doToggleAccess(enabled, '');
}

async function confirmToggleAccess(enabled) {
  const code = document.getElementById('veAuthCodeInput').value;
  if (!code) return toast('请输入认证口令', 'err');
  await doToggleAccess(enabled, code);
}

async function doToggleAccess(enabled, authCode) {
  try {
    if (enabled) {
      const r = await apiFetch('/access/enable', { method: 'POST', body: JSON.stringify({ auth_code: authCode }) });
      if (r) { closeModal(); toast('远程访问已开启，访问码：' + r.access_code, 'ok'); }
    } else {
      const auth2 = accessStatusCache && accessStatusCache.auth2_enabled !== false;
      const r = await apiFetch('/access/disable', { method: 'POST', body: JSON.stringify(auth2 ? { auth_code: authCode } : {}) });
      if (r) { closeModal(); toast('远程访问已关闭', 'info'); }
    }
    loadAccessControl();
  } catch (e) {
    toast(e.message || '操作失败', 'err');
    // 未设置口令被后端 401 拒绝：引导打开口令设置模态框
    if (e.message && e.message.includes('请先设置认证口令')) menuAuthCode();
    loadAccessControl();
  }
}

function copyAccessCode(code) {
  navigator.clipboard.writeText(code).then(() => toast('访问码已复制', 'ok')).catch(() => toast('复制失败', 'err'));
}

function closeSettingsMenu() {
  const el = document.getElementById('veSettingsMenuOffcanvas');
  if (el) el.classList.remove('show');
  document.querySelector('.offcanvas-backdrop')?.remove();
  document.body.classList.remove('modal-open');
}

// ── Routes ───────────────────────────────────────────────────
Router.register('#/login', () => {
  if (auth.isLoggedIn) { Router.go('#/editor'); return; }
  renderLogin();
});
Router.register('#/editor', async () => {
  if (!auth.isLoggedIn) { Router.go('#/login'); return; }
  // v0.6.0 恢复顺序（DESIGN 4.3.5）：
  // ① 服务端"上次工作区"记录（跨设备）→ ② 该工作区服务端 ui 状态（tabs/滚动，.ve 在服务器上一份、跨浏览器共享）
  // → ③ localStorage ve_tab_state 回退 → ④ 兜底（loadFiles 取第一个工作区）
  let lastWs = null;
  try { lastWs = await apiFetch('/workspace/last'); } catch (e) {}
  if (lastWs && lastWs.doc_id) editor.activeDocId = lastWs.doc_id;
  const restored = editor.activeDocId ? await restoreWorkspaceState() : false;
  if (!restored) {
    // localStorage 回退（v0.6.0 修复：原内联版本 `return true` 提前退出跳过渲染）
    try {
      const raw = localStorage.getItem('ve_tab_state');
      if (raw) {
        const state = JSON.parse(raw);
        if (state.tabs && state.tabs.length > 0) {
          openTabs = state.tabs;
          activeTabId = state.activeTabId;
          const first = openTabs.find(t => t.id === activeTabId) || openTabs[0];
          if (first) {
            editor.activeDocId = first.docId;
            editor.activeFilePath = first.filePath;
            editor.content = first.content || '';
            editor.unsaved = false; // 持久化恢复不采纳 unsaved
          }
        }
      }
    } catch (e) {}
  }
  renderEditor();
  await Promise.all([loadFiles(), loadWorkspaces()]);
  if (restored && openTabs.length > 0) {
    const active = openTabs.find(t => t.id === activeTabId) || openTabs[0];
    if (active) {
      editor.activeDocId = active.docId;
      editor.activeFilePath = active.filePath;
      editor.content = active.content || '';
      editor.unsaved = false; // 持久化恢复不采纳 unsaved
      renderEditor();
      if (active.scrollPos != null && active.scrollPos > 0) {
        setTimeout(() => {
          const ta = document.getElementById('veEditor');
          if (ta) ta.scrollTop = active.scrollPos;
        }, 100);
      }
    }
  } else if (editor.activeDocId && openTabs.length === 0 && !editor.activeFilePath) {
    // 上次工作区存在但从未保存过 ui 状态（如刚打开未开文件）：自动展开其文件树，不强制打开文件（DESIGN 4.3.5）
    expandedWorkspaces[editor.activeDocId] = true;
    if (!wsFileCache[editor.activeDocId]) {
      try { wsFileCache[editor.activeDocId] = await apiFetch('/files/' + editor.activeDocId) || []; } catch (e) { wsFileCache[editor.activeDocId] = []; }
    }
    renderEditor();
  }
});
Router.register('#/setting', async () => {
  if (!auth.isLoggedIn) { Router.go('#/login'); return; }
  const saved = localStorage.getItem('ve_setting_sidebar_collapsed');
  if (saved === '1') settingSidebarCollapsed = true;
  await renderSetting();
});

// ── Init ─────────────────────────────────────────────────────
let fullscreenRequested = false;

function requestFullscreen() {
  const el = document.documentElement;
  if (el.requestFullscreen) el.requestFullscreen();
  else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
  else if (el.msRequestFullscreen) el.msRequestFullscreen();
}

function exitFullscreen() {
  if (document.exitFullscreen) document.exitFullscreen();
  else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
  else if (document.msExitFullscreen) document.msExitFullscreen();
}

function toggleFullscreen() {
  if (!document.fullscreenElement) requestFullscreen();
  else exitFullscreen();
}

// 首次触摸/点击时自动请求全屏（移动端），避免页面被浏览器地址栏遮挡
function initFullscreenOnFirstTouch() {
  if (fullscreenRequested) return;
  const handler = () => {
    if (window.innerWidth < 992) {
      requestFullscreen();
      fullscreenRequested = true;
    }
    document.removeEventListener('touchstart', handler);
    document.removeEventListener('click', handler);
  };
  document.addEventListener('touchstart', handler, { once: true });
  document.addEventListener('click', handler, { once: true });
}

applyTheme();
initFullscreenOnFirstTouch();
window.addEventListener('error', e => console.error('[VE Error]', e.message));
if (!location.hash) location.hash = auth.isLoggedIn ? '#/editor' : '#/login';
Router.render();

window.addEventListener('resize', () => {
  if (location.hash === '#/editor') applyMobilePreviewState();
});

// ── 右键上下文菜单（编辑器）──────────────────────────────────────
let ctxMenuVisible = false;

function showContextMenu(x, y) {
  let menu = document.getElementById('veCtxMenu');
  if (!menu) {
    menu = document.createElement('div');
    menu.id = 'veCtxMenu';
    menu.className = 've-context-menu';
    menu.innerHTML =
      '<div class="ve-ctx-item" data-action="cut" title="剪切 (Ctrl+X)"><i class="bi bi-scissors"></i> 剪切</div>' +
      '<div class="ve-ctx-item" data-action="copy" title="复制 (Ctrl+C)"><i class="bi bi-copy"></i> 复制</div>' +
      '<div class="ve-ctx-item" data-action="paste" title="粘贴 (Ctrl+V)"><i class="bi bi-clipboard"></i> 粘贴</div>' +
      '<div class="ve-ctx-divider"></div>' +
      '<div class="ve-ctx-item" data-action="undo" title="撤销 (Ctrl+Z)"><i class="bi bi-arrow-counterclockwise"></i> 撤销</div>' +
      '<div class="ve-ctx-item" data-action="redo" title="重做 (Ctrl+Y)"><i class="bi bi-arrow-clockwise"></i> 重做</div>';
    document.body.appendChild(menu);
    menu.addEventListener('click', handleContextMenuClick);
  }
  // 定位：确保不超出视口
  const mw = menu.offsetWidth || 160;
  const mh = menu.offsetHeight || 180;
  const wx = Math.min(x, window.innerWidth - mw - 10);
  const wy = Math.min(y, window.innerHeight - mh - 10);
  menu.style.left = wx + 'px';
  menu.style.top = wy + 'px';
  menu.classList.add('show');
  ctxMenuVisible = true;
}

function hideContextMenu() {
  const menu = document.getElementById('veCtxMenu');
  if (menu) menu.classList.remove('show');
  ctxMenuVisible = false;
}

function handleContextMenuClick(e) {
  const item = e.target.closest('.ve-ctx-item');
  if (!item) return;
  const action = item.dataset.action;
  const ta = document.getElementById('veEditor');
  if (!ta) { hideContextMenu(); return; }
  ta.focus();
  switch (action) {
    case 'cut': execCmd('cut'); break;
    case 'copy': execCmd('copy'); break;
    case 'paste': execCmd('paste'); break;
    case 'undo': execCmd('undo'); break;
    case 'redo': execCmd('redo'); break;
  }
  hideContextMenu();
}

// 全局：点击其他地方关闭菜单
document.addEventListener('click', () => hideContextMenu());
document.addEventListener('contextmenu', e => {
  // 仅在编辑器 textarea 内右击时显示自定义菜单
  const ta = document.getElementById('veEditor');
  if (ta && ta.contains(e.target)) {
    e.preventDefault();
    showContextMenu(e.clientX, e.clientY);
  } else {
    hideContextMenu();
  }
});
