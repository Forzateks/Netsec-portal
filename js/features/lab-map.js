// == LAB MAP (v217) ================================================
// Network diagram of the demo lab, drawn from the lab_devices table.
// Clicking a device opens a panel with the actions it supports.
//
// Security rules for this file:
//   - No device data lives here: rows come from Supabase after login (RLS:
//     team members read, lab admins write). The repo and site are public.
//   - No passwords, keys or tokens anywhere - not in rows, links or .rdp files.
//   - Device text is only ever written with textContent / setAttribute,
//     never innerHTML.

var LAB_DEVICES = [];
var _labSelected = null;     // device id shown in the panel
var _labEditMode = false;
var _labEditing  = null;     // device id open in the form (null = new)
var _labLoaded   = false;
var _labLoadSeq  = 0;
var _labUsers    = {};       // usernames typed this session, per device + protocol

var _labZoom     = 1;
var _labAutoFit  = true;     // until the user zooms by hand
var _labQuery    = '';
var _labWired    = false;

var LAB_NODE_W = 248, LAB_NODE_H = 88, LAB_PAD = 16, LAB_LABEL_H = 28;
var LAB_ZOOM_MIN = 0.35, LAB_ZOOM_MAX = 1.6, LAB_ZOOM_READABLE = 0.72;

// Standard network symbols, drawn on a 24x24 grid. Own drawings: vendor logos
// are trademarks, so they are deliberately not used.
var LAB_ICONS = {
  pc:         { label: 'PC',                  d: ['M5 4h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z', 'M8 20h8M12 16v4'] },
  router:     { label: 'Router / SD-WAN edge', d: ['M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z', 'M12 10V5.8m-1.7 1.7L12 5.8l1.7 1.7', 'M12 14v4.2m-1.7-1.7 1.7 1.7 1.7-1.7', 'M5.8 12H10m-1.7-1.7L10 12l-1.7 1.7', 'M18.2 12H14m1.7-1.7L14 12l1.7 1.7'] },
  switch:     { label: 'Switch',              d: ['M4 6h16a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2Z', 'M7 10h9.5m-1.8-1.8 1.8 1.8-1.8 1.8', 'M17 14.2H7.5m1.8-1.8-1.8 1.8L9.3 16'] },
  firewall:   { label: 'Firewall',            d: ['M3 5h18v14H3Z', 'M3 9.7h18M3 14.3h18M12 5v4.7M8 9.7v4.6M16 9.7v4.6M12 14.3V19'] },
  lb:         { label: 'Load balancer',       d: ['M7 12a2.2 2.2 0 1 1-4.4 0 2.2 2.2 0 0 1 4.4 0Z', 'M21.4 5a2.2 2.2 0 1 1-4.4 0 2.2 2.2 0 0 1 4.4 0Z', 'M21.4 12a2.2 2.2 0 1 1-4.4 0 2.2 2.2 0 0 1 4.4 0Z', 'M21.4 19a2.2 2.2 0 1 1-4.4 0 2.2 2.2 0 0 1 4.4 0Z', 'M7 12h10M6.7 11l10.5-5M6.7 13l10.5 5'] },
  cloud:      { label: 'Cloud / overlay',     d: ['M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z'] },
  globe:      { label: 'Website / VIP',       d: ['M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z', 'M3 12h18', 'M12 3a14 14 0 0 1 0 18 14 14 0 0 1 0-18Z'] },
  web:        { label: 'Web server',          d: ['M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z', 'M3 9h18', 'M6.5 6.5h.01M9.5 6.5h.01', 'M9.5 12.5 7.5 14.5l2 2M14.5 12.5l2 2-2 2'] },
  server:     { label: 'Server',              d: ['M5 4h14a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z', 'M5 13h14a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2Z', 'M7 7.5h.01M7 16.5h.01M12 7.5h5M12 16.5h5'] },
  windows:    { label: 'Windows server',      d: ['M4 4h16v16H4Z', 'M12 4v16M4 12h16'] },
  monitoring: { label: 'Monitoring / SIEM',   d: ['M2.5 12h4l3-8 5 16 3-8h4'] },
  controller: { label: 'Controller',          d: ['M4 7h8.5M17.5 7H20M4 17h2.5M11.5 17H20', 'M17.5 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Z', 'M11.5 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Z'] },
  hypervisor: { label: 'Virtualisation host', d: ['M12 3 3 8l9 5 9-5-9-5Z', 'm3 12.5 9 5 9-5', 'm3 17 9 5 9-5'] },
  storage:    { label: 'Storage / database',  d: ['M20 6c0 1.7-3.6 3-8 3S4 7.7 4 6s3.6-3 8-3 8 1.3 8 3Z', 'M4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6', 'M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3'] },
  device:     { label: 'Other device',        d: ['M6 4h12a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z', 'M9 9h6v6H9Z'] }
};
function _labHasIcon(k) { return Object.prototype.hasOwnProperty.call(LAB_ICONS, k); }
// The icon saved on the device, else a guess from its name and role.
function _labIconKey(d) {
  if (d.icon && _labHasIcon(d.icon)) return d.icon;
  var t = ((d.name || '') + ' ' + (d.role || '')).toLowerCase();
  if (/overlay|cloud|internet|\bwan\b/.test(t) && !_labIp(d)) return 'cloud';
  if (/firewall|\bfw\b/.test(t)) return 'firewall';
  if (/switch|\bsw\b/.test(t)) return 'switch';
  if (/orchestrator|controller|manager/.test(t)) return 'controller';
  if (/edgeconnect|router|silver ?peak|-ec-/.test(t)) return 'router';
  if (/load ?balanc|\blb\b|vapv/.test(t)) return 'lb';
  if (/\bvip\b|virtual ip/.test(t)) return 'globe';
  if (/wazuh|monitor|siem|syslog/.test(t)) return 'monitoring';
  if (/esxi|vmware|hyper-?v|proxmox|vcenter/.test(t)) return 'hypervisor';
  if (/storage|\bnas\b|\bsan\b|database|\bsql\b/.test(t)) return 'storage';
  if (/web|nginx|apache|\biis\b/.test(t)) return 'web';
  if (/windows|\bwin\b/.test(t)) return 'windows';
  if (/\bpc\b|laptop|desktop|client/.test(t)) return 'pc';
  if (/server|linux/.test(t)) return 'server';
  return 'device';
}
function _labGlyph(d, attrs) {
  var g = _labSvg('g', attrs);
  LAB_ICONS[_labIconKey(d)].d.forEach(function(p){ g.appendChild(_labSvg('path', { d: p })); });
  return g;
}
var LAB_PROTOCOLS = ['rdp', 'ssh', 'https', 'http'];
var LAB_SSH_OPTIONS = [
  '-oKexAlgorithms=+diffie-hellman-group1-sha1',
  '-oHostKeyAlgorithms=+ssh-rsa',
  '-oCiphers=+aes128-cbc',
  '-oMACs=+hmac-sha1'
];
var LAB_SSH_USER_RE = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,63}$/;
var LAB_RDP_USER_RE = /^[A-Za-z0-9._@\\-]{1,100}$/;
var LAB_IP_RE = /^(?:(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)\.){3}(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)$/;

// == HELPERS ==
function _labEl(tag, cls, text) {
  var e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
function _labSvg(tag, attrs, text) {
  var e = document.createElementNS('http://www.w3.org/2000/svg', tag);
  Object.keys(attrs || {}).forEach(function(k){ e.setAttribute(k, attrs[k]); });
  if (text != null) e.textContent = text;
  return e;
}
function _labIcon(name, cls) {
  var i = _labEl('i', cls || 'btn-icon');
  i.setAttribute('data-lucide', name);
  return i;
}
function _labButton(cls, icon, text, onClick) {
  var b = _labEl('button', cls);
  b.type = 'button';
  if (icon) b.appendChild(_labIcon(icon));
  b.appendChild(document.createTextNode(text));
  b.addEventListener('click', onClick);
  return b;
}
function _labFind(id) {
  for (var i = 0; i < LAB_DEVICES.length; i++) if (LAB_DEVICES[i].id === id) return LAB_DEVICES[i];
  return null;
}
function _labIp(d) {
  var ip = String((d && d.ip) || '').replace(/\/32$/, '');
  return LAB_IP_RE.test(ip) ? ip : '';
}
function _labHas(d, p) { return (d.protocols || []).indexOf(p) !== -1; }
function _labCanEdit() { return !!(isManager || isLabAdmin); }

// Only plain http(s) addresses without a username in them may become links.
function _labSafeUrl(u) {
  try {
    var x = new URL(String(u || ''));
    if ((x.protocol !== 'http:' && x.protocol !== 'https:') || x.username || x.password) return '';
    return x.href;
  } catch (e) { return ''; }
}
function _labWebLinks(d) {
  var out = [], ip = _labIp(d);
  if (_labHas(d, 'https') || _labHas(d, 'http')) {
    var main = _labSafeUrl(d.web_url) || (ip ? (_labHas(d, 'https') ? 'https://' : 'http://') + ip + '/' : '');
    if (main) out.push({ label: 'Open Web GUI', url: main });
  }
  (Array.isArray(d.extra_links) ? d.extra_links : []).forEach(function(l) {
    var u = _labSafeUrl(l && l.url);
    if (u) out.push({ label: 'Open ' + (l.label || 'link'), url: u });
  });
  return out;
}
// Returns the option list, or null when a stored option is not on the allow-list.
function _labSshOptions(d) {
  var list = String(d.ssh_options || '').split(' ').filter(Boolean);
  return list.every(function(o){ return LAB_SSH_OPTIONS.indexOf(o) !== -1; }) ? list : null;
}
function labSshLink(d, user) {
  var ip = _labIp(d), opts = _labSshOptions(d);
  if (!ip || !opts || (user && !LAB_SSH_USER_RE.test(user))) return '';
  return 'netsecssh://' + (user ? user + '@' : '') + ip + (opts.length ? '?opts=' + encodeURIComponent(opts.join(' ')) : '');
}
function labSshCommand(d, user) {
  var ip = _labIp(d), opts = _labSshOptions(d);
  if (!ip || !opts || !LAB_SSH_USER_RE.test(user || '')) return '';
  return ['ssh'].concat(opts, [user + '@' + ip]).join(' ');
}
function labRdpText(d, user) {
  var ip = _labIp(d);
  if (!ip || (user && !LAB_RDP_USER_RE.test(user))) return '';
  var lines = ['full address:s:' + ip];
  if (user) lines.push('username:s:' + user);
  return lines.join('\r\n') + '\r\n';
}
function _labFileName(name) {
  return (String(name || '').replace(/[^A-Za-z0-9._-]+/g, '-').replace(/^[.-]+|[.-]+$/g, '') || 'device') + '.rdp';
}
async function _labCopy(text, what) {
  var ok = await _invCopyText(text);
  showToast(ok ? what + ' copied' : 'Could not copy. Select and copy it by hand.', ok ? undefined : { type: 'error' });
}

// == LOAD ==
async function loadLabMap() {
  var wrap = document.getElementById('lab-canvas');
  if (!wrap) return;
  var seq = ++_labLoadSeq;
  _labApplyEditMode();
  if (!_labLoaded) {
    wrap.textContent = '';
    var l = _labEl('div', 'loading');
    l.appendChild(_labEl('div', 'spinner'));
    l.appendChild(document.createTextNode('Loading lab map...'));
    wrap.appendChild(l);
  }
  var res;
  try {
    res = await sb.from('lab_devices').select('*').order('sort_order').order('id');
  } catch (e) { res = { data: null, error: e }; }
  if (seq !== _labLoadSeq || !currentUser) return;   // newer load, or logged out meanwhile
  if (res.error) {
    wrap.textContent = '';
    var box = _labEl('div', 'lab-empty');
    box.appendChild(_labEl('div', null, 'Could not load the lab map. Check your connection.'));
    box.appendChild(_labButton('btn btn-ghost btn-sm', 'rotate-cw', 'Try again', loadLabMap));
    wrap.appendChild(box);
    renderIcons();
    return;
  }
  LAB_DEVICES = res.data || [];
  _labLoaded = true;
  if (_labSelected != null && !_labFind(_labSelected)) _labSelected = null;
  renderLabMap();
  renderLabPanel();
}

// Called on logout: the next person on this device must not see old data.
function resetLabMap() {
  _labLoadSeq++;
  LAB_DEVICES = []; _labSelected = null; _labEditMode = false; _labEditing = null; _labLoaded = false; _labUsers = {};
  _labQuery = ''; _labAutoFit = true; _labZoom = 1;
  var q = document.getElementById('lab-search'); if (q) q.value = '';
  var ts = document.getElementById('lab-topscroll'); if (ts) ts.style.display = 'none';
  var fc = document.getElementById('lab-found'); if (fc) fc.textContent = '';
  ['lab-canvas', 'lab-panel', 'lab-f-links', 'lab-f-groups'].forEach(function(id){ var e = document.getElementById(id); if (e) e.textContent = ''; });
  var m = document.getElementById('lab-modal');
  if (m) {
    m.classList.remove('show');
    m.querySelectorAll('input, textarea').forEach(function(i){ if (i.type === 'checkbox') i.checked = false; else i.value = ''; });
  }
}

// == DIAGRAM ==
function _labExtent() {
  var w = 560, h = 260;
  LAB_DEVICES.forEach(function(d) {
    w = Math.max(w, d.x + LAB_NODE_W + 40);
    h = Math.max(h, d.y + LAB_NODE_H + 32);
  });
  return { w: w, h: h };
}
// A right-angled line between two boxes with rounded corners: sideways when
// there is a gap between them left-to-right, otherwise up/down.
function _labRoute(a, b) {
  var W = LAB_NODE_W, H = LAB_NODE_H, r = 10;
  var ax = a.x + W / 2, ay = a.y + H / 2, bx = b.x + W / 2, by = b.y + H / 2;
  if (b.x >= a.x + W + 16 || a.x >= b.x + W + 16) {
    var sx = b.x > a.x ? 1 : -1;
    var x1 = sx > 0 ? a.x + W : a.x, x2 = sx > 0 ? b.x : b.x + W;
    if (Math.abs(ay - by) < 2) return { x1: x1, y1: ay, x2: x2, y2: ay, d: 'M' + x1 + ' ' + ay + 'H' + x2 };
    var mx = x1 + sx * Math.min(Math.abs(x2 - x1) / 2, 30), sy = by > ay ? 1 : -1;
    var q = Math.min(r, Math.abs(mx - x1), Math.abs(x2 - mx), Math.abs(by - ay) / 2);
    return { x1: x1, y1: ay, x2: x2, y2: by, d: 'M' + x1 + ' ' + ay + 'H' + (mx - sx * q) + 'Q' + mx + ' ' + ay + ' ' + mx + ' ' + (ay + sy * q) +
      'V' + (by - sy * q) + 'Q' + mx + ' ' + by + ' ' + (mx + sx * q) + ' ' + by + 'H' + x2 };
  }
  if (b.y >= a.y + H + 4 || a.y >= b.y + H + 4) {
    var dn = b.y > a.y ? 1 : -1;
    var y1 = dn > 0 ? a.y + H : a.y, y2 = dn > 0 ? b.y : b.y + H;
    if (Math.abs(ax - bx) < 2) return { x1: ax, y1: y1, x2: ax, y2: y2, d: 'M' + ax + ' ' + y1 + 'V' + y2 };
    var my = y2 - dn * Math.min(Math.abs(y2 - y1) / 2, 70), hx = bx > ax ? 1 : -1;
    var p = Math.min(r, Math.abs(my - y1), Math.abs(y2 - my), Math.abs(bx - ax) / 2);
    return { x1: ax, y1: y1, x2: bx, y2: y2, d: 'M' + ax + ' ' + y1 + 'V' + (my - dn * p) + 'Q' + ax + ' ' + my + ' ' + (ax + hx * p) + ' ' + my +
      'H' + (bx - hx * p) + 'Q' + bx + ' ' + my + ' ' + bx + ' ' + (my + dn * p) + 'V' + y2 };
  }
  return { x1: ax, y1: ay, x2: bx, y2: by, d: 'M' + ax + ' ' + ay + 'L' + bx + ' ' + by };
}
function _labClip(s, max) { s = String(s || ''); return s.length > max ? s.slice(0, max - 1) + '…' : s; }

function renderLabMap() {
  var wrap = document.getElementById('lab-canvas');
  if (!wrap) return;
  _labWire();
  var keepX = wrap.scrollLeft, keepY = wrap.scrollTop;
  wrap.textContent = '';
  var has = LAB_DEVICES.length > 0;
  var tools = document.getElementById('lab-tools');
  if (tools) tools.style.display = has ? '' : 'none';
  if (!has) {
    wrap.appendChild(_labEl('div', 'lab-empty', _labCanEdit() ? 'No devices yet. Turn on Edit mode and add the first one.' : 'No devices have been added yet.'));
    _labSyncScroll();
    return;
  }
  var svg = _labSvg('svg', { id: 'lab-svg', role: 'group', 'aria-label': 'Lab network diagram', 'font-family': 'Inter,sans-serif' });
  if (_labEditMode) svg.setAttribute('class', 'lab-editing');
  var gGroups = _labSvg('g', { id: 'lab-g-groups' }), gLinks = _labSvg('g', { id: 'lab-g-links' }), gNodes = _labSvg('g', { id: 'lab-g-nodes' });
  svg.appendChild(gGroups); svg.appendChild(gNodes); svg.appendChild(gLinks);
  LAB_DEVICES.forEach(function(d){ gNodes.appendChild(_labNode(d)); });
  wrap.appendChild(svg);
  _labDrawBackdrop();
  if (_labAutoFit) _labZoom = Math.max(LAB_ZOOM_READABLE, _labFitZoom());
  _labApplyZoom();
  wrap.scrollLeft = keepX; wrap.scrollTop = keepY;
  _labApplySearch();
}

// == ZOOM + SCROLL ==
function _labFitZoom() {
  var wrap = document.getElementById('lab-canvas');
  if (!wrap || !wrap.clientWidth) return 1;
  var ext = _labExtent();
  var maxH = parseFloat(getComputedStyle(wrap).maxHeight) || 600;
  var z = Math.min((wrap.offsetWidth - 4) / ext.w, (maxH - 4) / ext.h);
  return Math.min(1.15, Math.max(LAB_ZOOM_MIN, z));
}
function _labApplyZoom() {
  var svg = document.getElementById('lab-svg');
  if (!svg) return;
  var ext = _labExtent();
  svg.setAttribute('viewBox', '0 0 ' + ext.w + ' ' + ext.h);
  svg.setAttribute('width', Math.floor(ext.w * _labZoom));
  svg.setAttribute('height', Math.floor(ext.h * _labZoom));
  var t = document.getElementById('lab-zoom-val');
  if (t) t.textContent = Math.round(_labZoom * 100) + '%';
  _labSyncScroll();
}
function _labSetZoom(z) {
  var wrap = document.getElementById('lab-canvas');
  if (!wrap) return;
  z = Math.min(LAB_ZOOM_MAX, Math.max(LAB_ZOOM_MIN, z));
  // Keep whatever is in the middle of the view in the middle.
  var cx = (wrap.scrollLeft + wrap.clientWidth / 2) / _labZoom, cy = (wrap.scrollTop + wrap.clientHeight / 2) / _labZoom;
  _labZoom = z;
  _labApplyZoom();
  wrap.scrollLeft = cx * z - wrap.clientWidth / 2;
  wrap.scrollTop  = cy * z - wrap.clientHeight / 2;
}
function labZoomBy(step) { _labAutoFit = false; _labSetZoom(Math.round((_labZoom + step) * 20) / 20); }
function labZoomFit() { _labAutoFit = true; _labSetZoom(_labFitZoom()); }

// The scroll bar above the diagram mirrors the one below. Both only appear
// when the diagram is wider than the space it has.
function _labSyncScroll() {
  var wrap = document.getElementById('lab-canvas'), top = document.getElementById('lab-topscroll');
  if (!wrap || !top) return;
  var over = wrap.scrollWidth > wrap.clientWidth + 1;
  top.style.display = over ? '' : 'none';
  if (over) {
    top.firstElementChild.style.width = wrap.scrollWidth + (top.clientWidth - wrap.clientWidth) + 'px';
    top.scrollLeft = wrap.scrollLeft;
  }
}
function _labWire() {
  if (_labWired) return;
  var wrap = document.getElementById('lab-canvas'), top = document.getElementById('lab-topscroll');
  if (!wrap || !top) return;
  _labWired = true;
  // Each bar ignores the echo of its own change, or a smooth scroll would be
  // cut short by the other bar's late event.
  var echoTop = -1, echoWrap = -1;
  wrap.addEventListener('scroll', function() {
    if (Math.abs(wrap.scrollLeft - echoWrap) < 1) { echoWrap = -1; return; }
    if (Math.abs(top.scrollLeft - wrap.scrollLeft) < 1) return;
    top.scrollLeft = wrap.scrollLeft; echoTop = top.scrollLeft;
  });
  top.addEventListener('scroll', function() {
    if (Math.abs(top.scrollLeft - echoTop) < 1) { echoTop = -1; return; }
    if (Math.abs(top.scrollLeft - wrap.scrollLeft) < 1) return;
    wrap.scrollLeft = top.scrollLeft; echoWrap = wrap.scrollLeft;
  });
  wrap.addEventListener('wheel', function(e) {
    if (!e.ctrlKey) return;            // plain wheel keeps scrolling normally
    e.preventDefault();
    labZoomBy(e.deltaY < 0 ? 0.1 : -0.1);
  }, { passive: false });
  // Drag the empty background with the mouse to move around.
  wrap.addEventListener('pointerdown', function(e) {
    if (e.pointerType !== 'mouse' || e.button !== 0 || !e.target.closest('#lab-svg') || e.target.closest('.lab-node')) return;
    var sx = e.clientX, sy = e.clientY, l = wrap.scrollLeft, t = wrap.scrollTop;
    wrap.classList.add('lab-panning');
    function mv(ev) { wrap.scrollLeft = l - (ev.clientX - sx); wrap.scrollTop = t - (ev.clientY - sy); }
    function up() {
      wrap.classList.remove('lab-panning');
      window.removeEventListener('pointermove', mv); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
    }
    window.addEventListener('pointermove', mv); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
  });
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(_labSyncScroll).observe(wrap);
  var lastW = window.innerWidth, timer = null;
  window.addEventListener('resize', function() {
    if (window.innerWidth === lastW) return;   // phone keyboards change height only
    lastW = window.innerWidth;
    clearTimeout(timer);
    timer = setTimeout(function(){
      if (_labAutoFit && _labLoaded && wrap.clientWidth) { _labZoom = Math.max(LAB_ZOOM_READABLE, _labFitZoom()); _labApplyZoom(); }
    }, 150);
  });
}
function _labShowNode(id) {
  var wrap = document.getElementById('lab-canvas'), d = _labFind(id);
  if (!wrap || !d) return;
  var z = _labZoom, m = 24;
  var x1 = d.x * z - m, x2 = (d.x + LAB_NODE_W) * z + m, y1 = d.y * z - m - LAB_LABEL_H, y2 = (d.y + LAB_NODE_H) * z + m;
  var left = wrap.scrollLeft, topY = wrap.scrollTop;
  if (x2 > left + wrap.clientWidth) left = x2 - wrap.clientWidth;
  if (x1 < left) left = x1;
  if (y2 > topY + wrap.clientHeight) topY = y2 - wrap.clientHeight;
  if (y1 < topY) topY = y1;
  if (left !== wrap.scrollLeft || topY !== wrap.scrollTop) wrap.scrollTo({ left: left, top: topY, behavior: 'smooth' });
}

// == SEARCH ==
function _labMatches(d, q) {
  return [d.name, d.role, _labIp(d), d.device_group, (d.protocols || []).join(' '), LAB_ICONS[_labIconKey(d)].label, d.notes]
    .some(function(t){ return String(t || '').toLowerCase().indexOf(q) !== -1; });
}
function labSearch() {
  var i = document.getElementById('lab-search');
  _labQuery = i ? i.value.trim().toLowerCase() : '';
  _labApplySearch();
}
function labSearchKey(e) {
  if (e.key === 'Escape') { e.target.value = ''; labSearch(); return; }
  if (e.key !== 'Enter' || !_labQuery) return;
  e.preventDefault();
  var hits = LAB_DEVICES.filter(function(d){ return _labMatches(d, _labQuery); });
  if (!hits.length) return;
  // Enter again steps to the next match.
  var at = hits.map(function(d){ return d.id; }).indexOf(_labSelected);
  selectLabDevice(hits[(at + 1) % hits.length].id);
}
function _labApplySearch() {
  var svg = document.getElementById('lab-svg'), found = document.getElementById('lab-found'), n = 0;
  if (!svg) return;
  svg.classList.toggle('lab-searching', !!_labQuery);
  svg.querySelectorAll('.lab-node').forEach(function(g) {
    var d = _labFind(Number(g.getAttribute('data-id')));
    var hit = !!(_labQuery && d && _labMatches(d, _labQuery));
    if (hit) n++;
    g.classList.toggle('hit', hit);
  });
  if (found) found.textContent = _labQuery ? (n ? n + ' found' : 'No device found') : '';
}

// Group boxes and link lines - redrawn on their own while a device is dragged.
function _labDrawBackdrop() {
  var gGroups = document.getElementById('lab-g-groups'), gLinks = document.getElementById('lab-g-links');
  if (!gGroups || !gLinks) return;
  gGroups.textContent = ''; gLinks.textContent = '';
  var groups = {};
  LAB_DEVICES.forEach(function(d) {
    var k = d.device_group || 'Other';
    var g = groups['k:' + k] || (groups['k:' + k] = { name: k, x1: Infinity, y1: Infinity, x2: -Infinity, y2: -Infinity });
    g.x1 = Math.min(g.x1, d.x); g.y1 = Math.min(g.y1, d.y);
    g.x2 = Math.max(g.x2, d.x + LAB_NODE_W); g.y2 = Math.max(g.y2, d.y + LAB_NODE_H);
  });
  Object.keys(groups).forEach(function(k) {
    var g = groups[k];
    gGroups.appendChild(_labSvg('rect', { class: 'lab-group', x: g.x1 - LAB_PAD, y: g.y1 - LAB_PAD - LAB_LABEL_H, rx: 14,
      width: g.x2 - g.x1 + LAB_PAD * 2, height: g.y2 - g.y1 + LAB_PAD * 2 + LAB_LABEL_H }));
    gGroups.appendChild(_labSvg('text', { class: 'lab-group-label', x: g.x1, y: g.y1 - 18 }, g.name));
  });
  LAB_DEVICES.forEach(function(a) {
    (a.connects_to || []).forEach(function(id) {
      var b = _labFind(Number(id));
      if (!b || b.id === a.id) return;
      var r = _labRoute(a, b);
      var on = _labSelected != null && (a.id === _labSelected || b.id === _labSelected);
      var virtual = _labIconKey(a) === 'cloud' || _labIconKey(b) === 'cloud';
      var g = _labSvg('g', { class: 'lab-linkset' + (on ? ' on' : '') + (virtual ? ' virtual' : ''), 'data-a': a.id, 'data-b': b.id });
      g.appendChild(_labSvg('path', { class: 'lab-link', d: r.d }));
      g.appendChild(_labSvg('circle', { class: 'lab-end', cx: r.x1, cy: r.y1, r: 4 }));
      g.appendChild(_labSvg('circle', { class: 'lab-end', cx: r.x2, cy: r.y2, r: 4 }));
      gLinks.appendChild(g);
    });
  });
}

function _labNode(d) {
  var ip = _labIp(d), protos = d.protocols || [];
  var label = d.name + (ip ? ', ' + ip : '') + (protos.length ? ', ' + protos.join(', ').toUpperCase() : '');
  var g = _labSvg('g', { class: 'lab-node' + (ip ? '' : ' lab-node-plain') + (d.id === _labSelected ? ' selected' : ''),
    transform: 'translate(' + d.x + ',' + d.y + ')', tabindex: '0', role: 'button', 'aria-label': label, 'data-id': d.id });
  g.appendChild(_labSvg('title', {}, d.name + (d.role ? ' - ' + d.role : '')));
  g.appendChild(_labSvg('rect', { class: 'lab-node-box', width: LAB_NODE_W, height: LAB_NODE_H, rx: 10 }));
  g.appendChild(_labSvg('rect', { class: 'lab-icon-tile', x: 12, y: 14, width: 40, height: 40, rx: 8 }));
  g.appendChild(_labGlyph(d, { class: 'lab-glyph', transform: 'translate(20,22)' }));
  g.appendChild(_labSvg('text', { class: 'lab-node-name', x: 62, y: 29 }, _labClip(d.name, 25)));
  g.appendChild(_labSvg('text', { class: 'lab-node-ip', x: 62, y: 47 }, ip || _labClip(d.role, 26)));
  var x = 62;
  protos.forEach(function(p) {
    var t = p.toUpperCase(), w = t.length * 7 + 12;
    g.appendChild(_labSvg('rect', { class: 'lab-pill', x: x, y: 58, width: w, height: 18, rx: 9 }));
    g.appendChild(_labSvg('text', { class: 'lab-pill-text', x: x + w / 2, y: 70.5, 'text-anchor': 'middle' }, t));
    x += w + 5;
  });
  if (ip) {
    var dot = _labSvg('circle', { class: 'lab-dot', cx: 32, cy: 68, r: 4.5 });
    dot.appendChild(_labSvg('title', {}, 'Status unknown (not monitored)'));
    g.appendChild(dot);
  }
  g.addEventListener('keydown', function(e) {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); selectLabDevice(d.id, true); }
  });
  g.addEventListener('click', function(){ if (!g._labDragged) selectLabDevice(d.id); g._labDragged = false; });
  g.addEventListener('pointerdown', function(e){ if (_labEditMode && _labCanEdit() && e.button === 0) _labStartDrag(e, g, d); });
  return g;
}

function selectLabDevice(id, focusPanel) {
  _labSelected = id;
  document.querySelectorAll('#lab-svg .lab-node').forEach(function(n){ n.classList.toggle('selected', Number(n.getAttribute('data-id')) === id); });
  document.querySelectorAll('#lab-svg .lab-linkset').forEach(function(l) {
    l.classList.toggle('on', id != null && (Number(l.getAttribute('data-a')) === id || Number(l.getAttribute('data-b')) === id));
  });
  renderLabPanel();
  // The panel narrows the diagram, so bring the picked device back into view.
  if (id != null) requestAnimationFrame(function(){ _labSyncScroll(); _labShowNode(id); });
  if (focusPanel) { var t = document.querySelector('#lab-panel button, #lab-panel a'); if (t) t.focus(); }
}
function closeLabPanel() {
  var id = _labSelected;
  selectLabDevice(null);
  var n = id != null && document.querySelector('#lab-svg .lab-node[data-id="' + Number(id) + '"]');
  if (n) n.focus({ preventScroll: true });
}

// == DRAG (edit mode) ==
function _labStartDrag(e, g, d) {
  var svg = document.getElementById('lab-svg');
  var m = svg && svg.getScreenCTM();
  if (!m) return;
  e.preventDefault();
  var start = { px: e.clientX, py: e.clientY, x: d.x, y: d.y, scale: m.a || 1 };
  var moved = false;
  g._labDragged = false;
  try { g.setPointerCapture(e.pointerId); } catch (err) { /* capture is a nicety */ }
  function move(ev) {
    var dx = (ev.clientX - start.px) / start.scale, dy = (ev.clientY - start.py) / start.scale;
    if (!moved && Math.abs(dx) + Math.abs(dy) < 4) return;
    moved = true;
    // Snap to 4px so boxes line up; keep room for the group label above.
    d.x = Math.min(3600, Math.max(24, Math.round((start.x + dx) / 4) * 4));
    d.y = Math.min(3600, Math.max(52, Math.round((start.y + dy) / 4) * 4));
    g.setAttribute('transform', 'translate(' + d.x + ',' + d.y + ')');
    _labDrawBackdrop();
  }
  function end(ev) {
    g.removeEventListener('pointermove', move);
    g.removeEventListener('pointerup', end);
    g.removeEventListener('pointercancel', end);
    g._labDragged = moved;
    if (!moved) return;
    if (ev.type === 'pointercancel') { d.x = start.x; d.y = start.y; renderLabMap(); return; }
    _labSavePosition(d, start.x, start.y);
  }
  g.addEventListener('pointermove', move);
  g.addEventListener('pointerup', end);
  g.addEventListener('pointercancel', end);
}
async function _labSavePosition(d, oldX, oldY) {
  var ok = false;
  if (await requireAuth()) {
    var res;
    try { res = await sb.from('lab_devices').update({ x: d.x, y: d.y }).eq('id', d.id).select('id'); }
    catch (e) { res = { error: e }; }
    // RLS refusals come back as "no rows", not as an error.
    ok = !res.error && res.data && res.data.length === 1;
  }
  if (!ok) {
    d.x = oldX; d.y = oldY;
    showToast('Position not saved. Please try again.', { type: 'error' });
  }
  renderLabMap();
}

// == SIDE PANEL ==
function _labUserField(d, kind, label) {
  var key = kind + ':' + d.id, id = 'lab-user-' + kind;
  var saved = (kind === 'ssh' ? d.ssh_user : d.rdp_user) || '';
  var wrap = _labEl('div', 'lab-user');
  var lb = _labEl('label', null, label);
  lb.htmlFor = id;
  var inp = _labEl('input');
  inp.type = 'text'; inp.id = id; inp.maxLength = 100; inp.spellcheck = false;
  inp.autocomplete = 'off'; inp.setAttribute('autocapitalize', 'none');
  inp.placeholder = 'Username (optional)';
  inp.value = _labUsers[key] != null ? _labUsers[key] : saved;
  inp.addEventListener('input', function(){ _labUsers[key] = inp.value; inp.classList.remove('lab-bad'); });
  wrap.appendChild(lb); wrap.appendChild(inp);
  return { wrap: wrap, input: inp };
}
function _labReadUser(inp, re, required) {
  var v = inp.value.trim();
  if ((!v && required) || (v && !re.test(v))) {
    inp.classList.add('lab-bad'); inp.focus();
    showToast(v ? 'That username has characters that are not allowed.' : 'Type the username first.', { type: 'error' });
    return null;
  }
  return v;
}

function renderLabPanel() {
  var panel = document.getElementById('lab-panel');
  if (!panel) return;
  panel.textContent = '';
  var d = _labSelected != null ? _labFind(_labSelected) : null;
  panel.classList.toggle('open', !!d);
  var layout = document.getElementById('lab-layout');
  if (layout) layout.classList.toggle('has-panel', !!d);
  if (!d) return;
  var ip = _labIp(d);
  var head = _labEl('div', 'lab-panel-head');
  var ic = _labEl('div', 'lab-panel-icon');
  var isv = _labSvg('svg', { viewBox: '0 0 24 24', width: 22, height: 22, 'aria-hidden': 'true' });
  isv.appendChild(_labGlyph(d, { class: 'lab-glyph' }));
  ic.appendChild(isv);
  head.appendChild(ic);
  var t = _labEl('div', 'lab-panel-titles');
  t.appendChild(_labEl('div', 'lab-panel-name', d.name));
  if (d.role) t.appendChild(_labEl('div', 'lab-panel-role', d.role));
  head.appendChild(t);
  var x = _labButton('btn btn-ghost btn-sm btn-icon-only', 'x', '', closeLabPanel);
  x.title = 'Close'; x.setAttribute('aria-label', 'Close device panel');
  head.appendChild(x);
  panel.appendChild(head);

  if (ip) {
    var row = _labEl('div', 'lab-ip');
    row.appendChild(_labEl('span', 'lab-ip-val', ip));
    row.appendChild(_labButton('btn btn-ghost btn-sm', 'copy', 'Copy IP', function(){ _labCopy(ip, 'IP address'); }));
    panel.appendChild(row);
    var st = _labEl('div', 'lab-status');
    st.appendChild(_labEl('span', 'lab-status-dot'));
    st.appendChild(document.createTextNode('Status unknown (not monitored)'));
    panel.appendChild(st);
  }

  if (ip && _labHas(d, 'rdp')) {
    var rs = _labEl('div', 'lab-action');
    var ru = _labUserField(d, 'rdp', 'Remote Desktop');
    rs.appendChild(ru.wrap);
    rs.appendChild(_labButton('btn btn-primary btn-block', 'monitor', 'Open RDP', function() {
      var u = _labReadUser(ru.input, LAB_RDP_USER_RE, false);
      if (u !== null) labDownloadRdp(d, u);
    }));
    rs.appendChild(_labEl('div', 'lab-hint', 'Downloads a small file. Open it to start Remote Desktop.'));
    panel.appendChild(rs);
  }

  if (ip && _labHas(d, 'ssh')) {
    var ss = _labEl('div', 'lab-action');
    if (!_labSshOptions(d)) {
      ss.appendChild(_labEl('div', 'lab-hint', 'SSH is off: this device has an SSH option that is not allowed.'));
    } else {
      var su = _labUserField(d, 'ssh', 'SSH');
      ss.appendChild(su.wrap);
      ss.appendChild(_labButton('btn btn-primary btn-block', 'terminal', 'Open SSH', function() {
        var u = _labReadUser(su.input, LAB_SSH_USER_RE, false);
        if (u !== null) labOpenSsh(d, u);
      }));
      ss.appendChild(_labButton('btn btn-ghost btn-sm btn-block', 'copy', 'Copy SSH command', function() {
        var u = _labReadUser(su.input, LAB_SSH_USER_RE, true);
        if (u) _labCopy(labSshCommand(d, u), 'SSH command');
      }));
      var h = _labEl('div', 'lab-hint', 'Nothing happened? ');
      var b = _labEl('button', 'lab-link-btn', 'Set up SSH on this PC');
      b.type = 'button'; b.addEventListener('click', openLabSetup);
      h.appendChild(b);
      ss.appendChild(h);
    }
    panel.appendChild(ss);
  }

  var webs = _labWebLinks(d);
  if (webs.length) {
    var ws = _labEl('div', 'lab-action');
    webs.forEach(function(w, i) {
      var a = _labEl('a', 'btn btn-block ' + (i ? 'btn-ghost' : 'btn-primary'));
      a.href = w.url; a.target = '_blank'; a.rel = 'noopener noreferrer';
      a.appendChild(_labIcon('external-link'));
      a.appendChild(document.createTextNode(w.label));
      ws.appendChild(a);
    });
    if (webs.some(function(w){ return w.url.indexOf('https:') === 0; })) ws.appendChild(_labEl('div', 'lab-hint', 'The browser may warn about the lab certificate.'));
    panel.appendChild(ws);
  }

  if (d.notes) {
    var n = _labEl('div', 'lab-notes');
    n.appendChild(_labEl('div', 'lab-notes-label', 'Notes'));
    n.appendChild(_labEl('div', 'lab-notes-text', d.notes));
    panel.appendChild(n);
  }

  if (_labEditMode && _labCanEdit()) {
    var ed = _labEl('div', 'lab-edit-row');
    ed.appendChild(_labButton('btn btn-ghost btn-sm', 'pencil', 'Edit', function(){ openLabForm(d.id); }));
    ed.appendChild(_labButton('btn btn-danger btn-sm', 'trash-2', 'Delete', function(){ deleteLabDevice(d.id); }));
    panel.appendChild(ed);
  }
  renderIcons();
}

// == ACTIONS ==
function labDownloadRdp(d, user) {
  var text = labRdpText(d, user);
  if (!text) { showToast('This device has no valid IP address.', { type: 'error' }); return; }
  var url = URL.createObjectURL(new Blob([text], { type: 'application/x-rdp' }));
  var a = document.createElement('a');
  a.href = url; a.download = _labFileName(d.name);
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(function(){ URL.revokeObjectURL(url); }, 4000);
  showToast('Downloaded ' + a.download + '. Open it to connect.');
}
function labOpenSsh(d, user) {
  var link = labSshLink(d, user);
  if (!link) { showToast('This device cannot be opened over SSH.', { type: 'error' }); return; }
  _labNavigate(link);
}
// Custom-scheme link: the browser hands it to Windows and the page stays put.
function _labNavigate(link) {
  var a = document.createElement('a');
  a.href = link;
  document.body.appendChild(a); a.click(); a.remove();
}

// == SSH SETUP ==
function openLabSetup()  { var m = document.getElementById('lab-setup-modal'); if (m) { m.classList.add('show'); renderIcons(); } }
function closeLabSetup() { var m = document.getElementById('lab-setup-modal'); if (m) m.classList.remove('show'); }
function copyLabSetupCmd() {
  var c = document.getElementById('lab-setup-cmd');
  if (c) _labCopy(c.textContent.trim(), 'Command');
}

// == EDIT MODE ==
function toggleLabEdit() {
  if (!_labCanEdit()) return;
  _labEditMode = !_labEditMode;
  _labApplyEditMode();
  if (_labLoaded) { renderLabMap(); renderLabPanel(); }
}
function _labApplyEditMode() {
  var can = _labCanEdit();
  if (!can) _labEditMode = false;
  var t = document.getElementById('lab-edit-toggle'), add = document.getElementById('lab-add-btn'), hint = document.getElementById('lab-edit-hint');
  if (t) {
    t.style.display = can ? '' : 'none';
    t.setAttribute('aria-pressed', _labEditMode ? 'true' : 'false');
    t.className = 'btn btn-sm ' + (_labEditMode ? 'btn-primary' : 'btn-ghost');
    var tx = document.getElementById('lab-edit-text');
    if (tx) tx.textContent = _labEditMode ? 'Done editing' : 'Edit mode';
  }
  if (add)  add.style.display  = _labEditMode ? '' : 'none';
  if (hint) hint.style.display = _labEditMode ? '' : 'none';
}

function openLabForm(id) {
  if (!_labCanEdit()) return;
  var d = id != null ? _labFind(id) : null;
  if (id != null && !d) return;
  _labEditing = d ? d.id : null;
  document.getElementById('lab-modal-title').textContent = d ? 'Edit device' : 'Add device';
  document.getElementById('lab-modal-error').style.display = 'none';
  var set = function(k, v){ document.getElementById('lab-f-' + k).value = v == null ? '' : v; };
  set('name', d && d.name); set('role', d && d.role); set('ip', d ? _labIp(d) : ''); set('group', d ? d.device_group : '');
  set('web', d && d.web_url); set('sshuser', d && d.ssh_user); set('rdpuser', d && d.rdp_user); set('notes', d && d.notes);
  _labFillIcons(d);
  set('sort', d ? d.sort_order : (LAB_DEVICES.reduce(function(m, r){ return Math.max(m, r.sort_order || 0); }, 0) + 10));
  set('extra', (d && Array.isArray(d.extra_links) ? d.extra_links : []).map(function(l){ return l.label + ' | ' + l.url; }).join('\n'));
  LAB_PROTOCOLS.forEach(function(p){ document.getElementById('lab-f-p-' + p).checked = !!d && _labHas(d, p); });
  document.getElementById('lab-f-legacy').checked = !!(d && d.ssh_options);

  var dl = document.getElementById('lab-f-groups'); dl.textContent = '';
  var seen = {};
  LAB_DEVICES.forEach(function(r) {
    if (seen['k:' + r.device_group]) return;
    seen['k:' + r.device_group] = 1;
    var o = _labEl('option'); o.value = r.device_group; dl.appendChild(o);
  });
  var box = document.getElementById('lab-f-links'); box.textContent = '';
  LAB_DEVICES.forEach(function(r) {
    if (d && r.id === d.id) return;
    var lb = _labEl('label', 'lab-check');
    var c = _labEl('input'); c.type = 'checkbox'; c.value = r.id;
    c.checked = !!d && (d.connects_to || []).map(Number).indexOf(r.id) !== -1;
    lb.appendChild(c); lb.appendChild(document.createTextNode(r.name));
    box.appendChild(lb);
  });
  if (!box.firstChild) box.appendChild(_labEl('span', 'lab-hint', 'No other devices yet.'));
  document.getElementById('lab-modal').classList.add('show');
  renderIcons();
}
function _labFillIcons(d) {
  var sel = document.getElementById('lab-f-icon'); sel.textContent = '';
  var add = function(v, t){ var o = _labEl('option', null, t); o.value = v; sel.appendChild(o); };
  add('', 'Choose automatically');
  Object.keys(LAB_ICONS).forEach(function(k){ add(k, LAB_ICONS[k].label); });
  sel.value = d && d.icon && _labHasIcon(d.icon) ? d.icon : '';
}
function closeLabForm() { document.getElementById('lab-modal').classList.remove('show'); _labEditing = null; }

// Reads and checks the form. Returns {error} or {row}. The database enforces
// the same rules; this gives a readable message first.
function _labReadForm() {
  var val = function(k){ return document.getElementById('lab-f-' + k).value.trim(); };
  var row = {
    name: val('name'), role: val('role') || null, ip: val('ip') || null, device_group: val('group') || 'Other',
    web_url: val('web') || null, ssh_user: val('sshuser') || null, rdp_user: val('rdpuser') || null,
    notes: val('notes') || null, sort_order: parseInt(val('sort'), 10) || 0,
    protocols: LAB_PROTOCOLS.filter(function(p){ return document.getElementById('lab-f-p-' + p).checked; }),
    icon: document.getElementById('lab-f-icon').value || null,
    extra_links: [], connects_to: []
  };
  if (!row.name) return { error: 'Enter a device name.' };
  var lower = row.name.toLowerCase();
  if (LAB_DEVICES.some(function(r){ return r.id !== _labEditing && r.name.toLowerCase() === lower; })) return { error: 'Another device already has this name.' };
  if (row.ip) {
    if (!LAB_IP_RE.test(row.ip)) return { error: 'Enter the IP like 10.0.0.10.' };
    var o = row.ip.split('.').map(Number);
    if (!(o[0] === 10 || (o[0] === 172 && o[1] >= 16 && o[1] <= 31) || (o[0] === 192 && o[1] === 168))) return { error: 'Use a private (lab) IP address: 10.x, 172.16-31.x or 192.168.x.' };
  } else if (row.protocols.indexOf('rdp') !== -1 || row.protocols.indexOf('ssh') !== -1) {
    return { error: 'RDP and SSH need an IP address.' };
  }
  if (row.web_url && !_labSafeUrl(row.web_url)) return { error: 'The web address must start with http:// or https:// and have no username or password in it.' };
  if (row.ssh_user && !LAB_SSH_USER_RE.test(row.ssh_user)) return { error: 'SSH username: letters, numbers, dot, dash and underscore only.' };
  if (row.rdp_user && !LAB_RDP_USER_RE.test(row.rdp_user)) return { error: 'RDP username: letters, numbers and . - _ @ \\ only.' };
  row.ssh_options = document.getElementById('lab-f-legacy').checked ? LAB_SSH_OPTIONS.join(' ') : null;
  var lines = document.getElementById('lab-f-extra').value.split('\n');
  for (var i = 0; i < lines.length; i++) {
    var line = lines[i].trim();
    if (!line) continue;
    var cut = line.indexOf('|'), label = cut > 0 ? line.slice(0, cut).trim() : '', url = cut > 0 ? line.slice(cut + 1).trim() : '';
    if (!label || label.length > 60 || !_labSafeUrl(url)) return { error: 'Extra links: one per line, as Name | https://address' };
    row.extra_links.push({ label: label, url: url });
  }
  document.querySelectorAll('#lab-f-links input:checked').forEach(function(c){ row.connects_to.push(Number(c.value)); });
  return { row: row };
}

async function saveLabDevice() {
  var btn = document.getElementById('lab-save-btn'), err = document.getElementById('lab-modal-error');
  if (btn.disabled) return;
  var fail = function(m){ err.textContent = m; err.style.display = 'block'; };
  err.style.display = 'none';
  var r = _labReadForm();
  if (r.error) { fail(r.error); return; }
  btn.disabled = true;
  var editingId = _labEditing;
  try {
    if (!await requireAuth()) return;
    var res;
    if (editingId != null) {
      res = await sb.from('lab_devices').update(r.row).eq('id', editingId).select('id');
    } else {
      var spot = _labFreeSpot();
      r.row.x = spot.x; r.row.y = spot.y;
      res = await sb.from('lab_devices').insert([r.row]).select('id');
    }
    if (res.error) {
      fail(res.error.code === '23505' ? 'Another device already has this name.' : res.error.code === '42501' ? 'You do not have permission to edit the lab map.' : 'Could not save: ' + res.error.message);
      return;
    }
    if (!res.data || !res.data.length) { fail('Not saved. The device may have been deleted, or you cannot edit the lab map.'); return; }
    if (editingId == null) _labSelected = res.data[0].id;
    closeLabForm();
    showToast('Device saved');
    await loadLabMap();
  } catch (e) {
    fail('Could not save. Check your connection and try again.');
  } finally { btn.disabled = false; }
}

// First grid position that does not overlap an existing device.
function _labFreeSpot() {
  for (var y = 64; y < 3000; y += 112) {
    for (var x = 40; x <= 964; x += 308) {
      var clash = LAB_DEVICES.some(function(d){ return Math.abs(d.x - x) < LAB_NODE_W + 10 && Math.abs(d.y - y) < LAB_NODE_H + 10; });
      if (!clash) return { x: x, y: y };
    }
  }
  return { x: 40, y: 64 };
}

async function deleteLabDevice(id) {
  var d = _labFind(id);
  if (!d || !_labCanEdit()) return;
  var yes = await confirmAction({ title: 'Delete ' + d.name + '?', body: 'This removes the device and its lines from the Lab Map. It cannot be undone.', confirmText: 'Delete' });
  if (!yes || !await requireAuth()) return;
  var res;
  try { res = await sb.from('lab_devices').delete().eq('id', id).select('id'); }
  catch (e) { res = { error: e }; }
  if (res.error || !res.data || !res.data.length) { showToast('Could not delete the device.', { type: 'error' }); return; }
  if (_labSelected === id) _labSelected = null;
  showToast('Device deleted');
  await loadLabMap();
}
