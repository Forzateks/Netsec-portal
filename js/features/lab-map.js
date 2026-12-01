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

var LAB_DEVICES = [];        // the devices of the map being shown
var LAB_ALL = [];            // every device, all maps
var _labMapName = '';        // which map is showing
var LAB_DEFAULT_MAP = 'NetSec Lab Setup';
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
var _labVlan     = null;      // VLAN picked in the filter, or null

var LAB_NODE_W = 260, LAB_NODE_H = 96, LAB_PAD = 16, LAB_LABEL_H = 28, LAB_SITE_PAD = 44, LAB_SITE_HEAD = 60;
var LAB_ZOOM_MIN = 0.35, LAB_ZOOM_MAX = 1.6, LAB_ZOOM_READABLE = 0.62;

// Standard network symbols, drawn on a 24x24 grid. Own drawings: vendor logos
// are trademarks, so they are deliberately not used.
var LAB_ICONS = {
  pc:         { label: 'PC',                  d: ['M5 4h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2Z', 'M8 20h8M12 16v4'] },
  router:     { label: 'Router / SD-WAN edge', d: ['M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z', 'M12 10V5.8m-1.7 1.7L12 5.8l1.7 1.7', 'M12 14v4.2m-1.7-1.7 1.7 1.7 1.7-1.7', 'M5.8 12H10m-1.7-1.7L10 12l-1.7 1.7', 'M18.2 12H14m1.7-1.7L14 12l1.7 1.7'] },
  sdwan:      { label: 'SD-WAN appliance',     d: ['M4 4h16a1.5 1.5 0 0 1 1.5 1.5v13a1.5 1.5 0 0 1-1.5 1.5H4a1.5 1.5 0 0 1-1.5-1.5v-13A1.5 1.5 0 0 1 4 4Z', 'M12 8l4.5 8h-9Z'] },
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
  if (/overlay|cloud|internet/.test(t) && !_labIp(d)) return 'cloud';
  if (/firewall|\bfw\b/.test(t)) return 'firewall';
  if (/switch|\bsw\b/.test(t)) return 'switch';
  if (/orchestrator|controller|manager/.test(t)) return 'controller';
  if (/edgeconnect|silver ?peak|sd-?wan|-ec-|\bec\b/.test(t)) return 'sdwan';
  if (/router|\brtr\b/.test(t)) return 'router';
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
    if (typeof labMotionReset === 'function') labMotionReset();
    wrap.textContent = '';
    var box = _labEl('div', 'lab-empty');
    box.appendChild(_labEl('div', null, 'Could not load the lab map. Check your connection.'));
    box.appendChild(_labButton('btn btn-ghost btn-sm', 'rotate-cw', 'Try again', loadLabMap));
    wrap.appendChild(box);
    renderIcons();
    return;
  }
  LAB_ALL = res.data || [];
  _labUseMap();
  _labLoaded = true;
  if (_labSelected != null && !_labFind(_labSelected)) _labSelected = null;
  renderLabMap();
  renderLabPanel();
}

// == MAPS ==
// One table holds several diagrams; each device says which one it is on.
function _labMapOf(d) { return String((d && d.map) || LAB_DEFAULT_MAP); }
function _labMapNames() {
  var names = [];
  LAB_ALL.forEach(function(d){ if (names.indexOf(_labMapOf(d)) === -1) names.push(_labMapOf(d)); });
  return names;
}
// Keeps the current map if it still exists, else the one last chosen on this
// device, else the first. Then narrows LAB_DEVICES to it.
function _labUseMap() {
  var names = _labMapNames();
  if (names.indexOf(_labMapName) === -1) {
    var saved = '';
    try { saved = localStorage.getItem('labMapChoice') || ''; } catch (e) { /* private window */ }
    _labMapName = names.indexOf(saved) !== -1 ? saved : (names[0] || LAB_DEFAULT_MAP);
  }
  LAB_DEVICES = LAB_ALL.filter(function(d){ return _labMapOf(d) === _labMapName; });
  _labMapTabs(names);
}
function _labMapTabs(names) {
  var box = document.getElementById('lab-maps');
  if (!box) return;
  box.textContent = '';
  box.style.display = names.length > 1 ? '' : 'none';
  names.forEach(function(n) {
    var b = _labEl('button', null, n);
    b.type = 'button';
    b.setAttribute('aria-pressed', n === _labMapName ? 'true' : 'false');
    b.addEventListener('click', function(){ selectLabMap(n); });
    box.appendChild(b);
  });
}
function selectLabMap(name) {
  if (name === _labMapName || _labMapNames().indexOf(name) === -1) return;
  if (typeof labMotionStop === 'function') labMotionStop();
  // The next map starts at its first flow and composes itself again.
  if (typeof _labFilm !== 'undefined' && _labFilm) { _labFilm.index = 0; _labFilm.entered = false; }
  _labMapName = name;
  try { localStorage.setItem('labMapChoice', name); } catch (e) { /* private window */ }
  _labSelected = null; _labVlan = null; _labQuery = ''; _labAutoFit = true;
  var q = document.getElementById('lab-search'); if (q) q.value = '';
  var f = document.getElementById('lab-found'); if (f) f.textContent = '';
  var wrap = document.getElementById('lab-canvas'); if (wrap) { wrap.textContent = ''; wrap.scrollLeft = 0; wrap.scrollTop = 0; }
  _labUseMap();
  renderLabMap();
  renderLabPanel();
  var btn = document.querySelector('#lab-maps [aria-pressed="true"]'); if (btn) btn.focus({ preventScroll: true });
}

// Called on logout: the next person on this device must not see old data.
function resetLabMap() {
  if (typeof labMotionReset === 'function') labMotionReset();
  _labLoadSeq++;
  document.body.classList.remove('lab-full');
  LAB_DEVICES = []; LAB_ALL = []; _labMapName = ''; _labSelected = null; _labEditMode = false; _labEditing = null; _labLoaded = false; _labUsers = {};
  _labQuery = ''; _labAutoFit = true; _labZoom = 1; _labVlan = null;
  var q = document.getElementById('lab-search'); if (q) q.value = '';
  var ts = document.getElementById('lab-topscroll'); if (ts) ts.style.display = 'none';
  var fc = document.getElementById('lab-found'); if (fc) fc.textContent = '';
  ['lab-canvas', 'lab-panel', 'lab-f-links', 'lab-f-groups', 'lab-f-sites', 'lab-f-runs', 'lab-vlan-chips', 'lab-tables', 'lab-maps'].forEach(function(id){ var e = document.getElementById(id); if (e) e.textContent = ''; });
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
    w = Math.max(w, d.x + LAB_NODE_W + LAB_SITE_PAD + 24);
    h = Math.max(h, d.y + LAB_NODE_H + LAB_SITE_PAD + 20);
  });
  return { w: w, h: h };
}
function _labList(v) { return Array.isArray(v) ? v : []; }
function _labRows(v) { return _labList(v).filter(function(r){ return r && typeof r === 'object'; }); }
function _labVlansOf(d) { return _labList(d.vlans).map(Number).filter(function(v){ return v >= 1 && v <= 4094; }); }
function _labInfo(a, b) {
  var li = a.link_info, i = li && typeof li === 'object' ? li[String(b.id)] : null;
  i = i && typeof i === 'object' ? i : {};
  return { from: String(i.from || ''), to: String(i.to || ''), fromIp: String(i.from_ip || ''), toIp: String(i.to_ip || ''),
           vlan: Number(i.vlan) || null, mgmt: !!i.mgmt,
           virtual: !!i.virtual };
}
function _labAllVlans() {
  var seen = {};
  LAB_DEVICES.forEach(function(d) {
    _labVlansOf(d).forEach(function(v){ seen[v] = 1; });
    _labLinksFrom(d).forEach(function(l){ if (l.info.vlan) seen[l.info.vlan] = 1; });
  });
  return Object.keys(seen).map(Number).sort(function(x, y){ return x - y; });
}
function _labLinksFrom(a) {
  var out = [];
  (a.connects_to || []).forEach(function(id) {
    var b = _labFind(Number(id));
    if (b && b.id !== a.id) out.push({ a: a, b: b, info: _labInfo(a, b) });
  });
  return out;
}

// Every port name and address on a device's lines, so search finds them.
function _labIfaces(d) {
  var out = [];
  LAB_DEVICES.forEach(function(x) {
    _labLinksFrom(x).forEach(function(l) {
      if (l.a.id === d.id) out.push(l.info.from, l.info.fromIp);
      if (l.b.id === d.id) out.push(l.info.to, l.info.toIp);
    });
  });
  return out.filter(Boolean).join(' ');
}

// Works out every line at once so lines that share a side of a box leave from
// different points, and bent lines in the same gap each get their own lane.
function _labRoutes() {
  var W = LAB_NODE_W, H = LAB_NODE_H, links = [], sides = {};
  LAB_DEVICES.forEach(function(d){ links = links.concat(_labLinksFrom(d)); });
  function end(d, side, other, name, ip) {
    var e = { d: d, side: side, off: 0, other: other, label: !!(name || ip), w: Math.max(name.length * 6.6, ip.length * 6.2) };
    var k = d.id + side; (sides[k] = sides[k] || []).push(e);
    return e;
  }
  links.forEach(function(l) {
    var a = l.a, b = l.b, i = l.info;
    if (b.x >= a.x + W + 16)      { l.dir = 'h'; l.p = end(a, 'R', b, i.from, i.fromIp); l.q = end(b, 'L', a, i.to, i.toIp); }
    else if (a.x >= b.x + W + 16) { l.dir = 'h'; l.p = end(a, 'L', b, i.from, i.fromIp); l.q = end(b, 'R', a, i.to, i.toIp); }
    else if (b.y >= a.y + H + 4)  { l.dir = 'v'; l.p = end(a, 'B', b, i.from, i.fromIp); l.q = end(b, 'T', a, i.to, i.toIp); }
    else if (a.y >= b.y + H + 4)  { l.dir = 'v'; l.p = end(a, 'T', b, i.from, i.fromIp); l.q = end(b, 'B', a, i.to, i.toIp); }
  });
  // Both ends of a labelled line use the same spacing, so pairs stay parallel.
  links.forEach(function(l){ if (l.p) { l.p.far = l.q.label; l.q.far = l.p.label; } });
  Object.keys(sides).forEach(function(k) {
    var list = sides[k], vert = /[TB]$/.test(k), room = (vert ? W : H) - 20;
    list.sort(function(m, n){ return vert ? m.other.x - n.other.x : m.other.y - n.other.y; });
    var lab = list.some(function(e){ return e.label || e.far; });
    var step = list.length > 1 ? Math.min(vert ? (lab ? 112 : 30) : (lab ? 34 : 20), room / (list.length - 1)) : 0;
    list.forEach(function(e, i){ e.off = (i - (list.length - 1) / 2) * step; e.alone = list.length === 1; });
  });
  function pos(e) {
    var d = e.d;
    if (e.side === 'L') return { x: d.x,         y: d.y + H / 2 + e.off };
    if (e.side === 'R') return { x: d.x + W,     y: d.y + H / 2 + e.off };
    if (e.side === 'T') return { x: d.x + W / 2 + e.off, y: d.y };
    return { x: d.x + W / 2 + e.off, y: d.y + H };
  }
  var lanes = {};
  links.forEach(function(l) {
    if (!l.p) return;
    var p = pos(l.p), q = pos(l.q), ax = l.dir === 'h' ? 'y' : 'x', gap = p[ax] - q[ax];
    // Straighten small steps when one end is free to move along its side.
    if (gap && Math.abs(gap) <= (l.dir === 'h' ? H / 2 - 10 : W / 2 - 14)) {
      if (l.q.alone)      { l.q.off += gap; }
      else if (l.p.alone) { l.p.off -= gap; }
    }
    l.P = pos(l.p); l.Q = pos(l.q);
    if (Math.abs(l.P[ax] - l.Q[ax]) > 1) {
      var key = l.dir + Math.round(l.dir === 'h' ? l.P.x : l.P.y) + l.p.side;
      (lanes[key] = lanes[key] || []).push(l);
    }
  });
  Object.keys(lanes).forEach(function(k) {
    var ax = k.charAt(0) === 'h' ? 'y' : 'x';
    // The longest jump turns first, nearest its own box, so lines do not cross.
    lanes[k].sort(function(m, n){ return Math.abs(n.P[ax] - n.Q[ax]) - Math.abs(m.P[ax] - m.Q[ax]); });
    // Only lines whose turns sit side by side need separate lanes.
    var done = [];
    lanes[k].forEach(function(l) {
      var lo = Math.min(l.P[ax], l.Q[ax]) - 4, hi = Math.max(l.P[ax], l.Q[ax]) + 4, at = ax === 'y' && l.p.label ? l.p.w + 18 : 24;
      done.forEach(function(o){ if (lo < o.hi && hi > o.lo) at = Math.max(at, o.at + 16); });
      done.push({ lo: lo, hi: hi, at: at });
      l.lane = at;
    });
  });
  links.forEach(function(l) {
    if (!l.p) {
      l.P = { x: l.a.x + W / 2, y: l.a.y + H / 2 }; l.Q = { x: l.b.x + W / 2, y: l.b.y + H / 2 };
      l.path = 'M' + l.P.x + ' ' + l.P.y + 'L' + l.Q.x + ' ' + l.Q.y;
      l.mid = { x: (l.P.x + l.Q.x) / 2, y: (l.P.y + l.Q.y) / 2 };
      return;
    }
    var P = l.P, Q = l.Q, h = l.dir === 'h';
    if (l.lane == null) {
      l.path = 'M' + P.x + ' ' + P.y + (h ? 'H' + Q.x : 'V' + Q.y);
      l.mid = { x: (P.x + Q.x) / 2, y: (P.y + Q.y) / 2 };
      return;
    }
    var s1 = h ? (Q.x > P.x ? 1 : -1) : (Q.y > P.y ? 1 : -1), s2 = h ? (Q.y > P.y ? 1 : -1) : (Q.x > P.x ? 1 : -1);
    var span = h ? Math.abs(Q.x - P.x) : Math.abs(Q.y - P.y), cross = h ? Math.abs(Q.y - P.y) : Math.abs(Q.x - P.x);
    var ln = Math.max(10, Math.min(l.lane, span - 12)), r = Math.min(20, ln, span - ln, cross / 2);
    if (h) {
      var mx = P.x + s1 * ln;
      l.path = 'M' + P.x + ' ' + P.y + 'H' + (mx - s1 * r) + 'Q' + mx + ' ' + P.y + ' ' + mx + ' ' + (P.y + s2 * r) + 'V' + (Q.y - s2 * r) + 'Q' + mx + ' ' + Q.y + ' ' + (mx + s1 * r) + ' ' + Q.y + 'H' + Q.x;
      l.mid = { x: mx, y: (P.y + Q.y) / 2 };
    } else {
      var my = P.y + s1 * ln;
      l.path = 'M' + P.x + ' ' + P.y + 'V' + (my - s1 * r) + 'Q' + P.x + ' ' + my + ' ' + (P.x + s2 * r) + ' ' + my + 'H' + (Q.x - s2 * r) + 'Q' + Q.x + ' ' + my + ' ' + Q.x + ' ' + (my + s1 * r) + 'V' + Q.y;
      l.mid = { x: (P.x + Q.x) / 2, y: my };
    }
  });
  return links;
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
    if (typeof labMotionReset === 'function') labMotionReset();
    wrap.appendChild(_labEl('div', 'lab-empty', _labCanEdit() ? 'No devices yet. Turn on Edit mode and add the first one.' : 'No devices have been added yet.'));
    renderLabTables();
    _labSyncScroll();
    return;
  }
  _labVlanChips();
  renderLabTables();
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
  if (typeof labMotionAttach === 'function') labMotionAttach();
}

// == ZOOM + SCROLL ==
function _labFitZoom() {
  var wrap = document.getElementById('lab-canvas');
  if (!wrap || !wrap.clientWidth) return 1;
  var ext = _labExtent();
  var z = Math.min((wrap.clientWidth - 4) / ext.w, (wrap.clientHeight - 4) / ext.h);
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
  if (typeof labMotionZoomed === 'function') labMotionZoomed(svg);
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

function toggleLabFull(on) {
  var full = on != null ? on : !document.body.classList.contains('lab-full');
  document.body.classList.toggle('lab-full', full);
  var b = document.getElementById('lab-full-text');
  if (b) b.textContent = full ? 'Exit full screen' : 'Full screen';
  // A playing flow keeps its own framing; otherwise show the whole map.
  if (_labLoaded && !(typeof _labFilm !== 'undefined' && _labFilm && _labFilm.state === 'playing')) labZoomFit();
  else _labSyncScroll();
}
document.addEventListener('keydown', function(e) {
  if (e.key !== 'Escape' || !document.body.classList.contains('lab-full')) return;
  if (document.querySelector('.modal-overlay.show') || (e.target && e.target.id === 'lab-search')) return;
  toggleLabFull(false);
});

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
      if (_labAutoFit && _labLoaded && wrap.clientWidth) { _labZoom = Math.max(document.body.classList.contains('lab-full') ? LAB_ZOOM_MIN : LAB_ZOOM_READABLE, _labFitZoom()); _labApplyZoom(); }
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
  return [d.name, d.role, _labIp(d), d.lan_ip, d.device_group, d.site, _labIfaces(d), _labVlansOf(d).map(function(v){ return 'vlan ' + v; }).join(' '), (d.protocols || []).join(' '), LAB_ICONS[_labIconKey(d)].label, d.notes]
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
  var byVlan = _labVlan != null;
  svg.classList.toggle('lab-searching', !!_labQuery || byVlan);
  svg.querySelectorAll('.lab-node').forEach(function(g) {
    var d = _labFind(Number(g.getAttribute('data-id')));
    var hit = !!d && (!!_labQuery || byVlan) && (!_labQuery || _labMatches(d, _labQuery)) && (!byVlan || _labVlansOf(d).indexOf(_labVlan) !== -1);
    if (hit) n++;
    g.classList.toggle('hit', hit);
  });
  svg.querySelectorAll('.lab-linkset').forEach(function(l) {
    l.classList.toggle('hit', byVlan && !_labQuery && Number(l.getAttribute('data-vlan')) === _labVlan);
  });
  if (found) found.textContent = _labQuery || byVlan ? (n ? n + ' found' : 'No device found') : '';
  if (typeof labMotionFilter === 'function') labMotionFilter();
}

// == VLANS ==
function _labVlanName(v) {
  for (var i = 0; i < LAB_DEVICES.length; i++) {
    var rows = _labRows(LAB_DEVICES[i].vlan_table);
    for (var j = 0; j < rows.length; j++) if (rows[j] && Number(rows[j].id) === v) return String(rows[j].name || '');
  }
  return '';
}
function _labVlanChips() {
  var box = document.getElementById('lab-vlan-chips');
  if (!box) return;
  box.textContent = '';
  var all = _labAllVlans();
  if (_labVlan != null && all.indexOf(_labVlan) === -1) _labVlan = null;
  all.forEach(function(v) {
    var name = _labVlanName(v);
    var b = _labEl('button', 'lab-vchip' + (v === _labVlan ? ' on' : ''), 'VLAN ' + v);
    b.type = 'button';
    b.setAttribute('aria-pressed', v === _labVlan ? 'true' : 'false');
    b.title = v === _labVlan ? 'Show everything' : 'Show only VLAN ' + v + (name ? ' (' + name + ')' : '');
    b.addEventListener('click', function(){ _labVlan = _labVlan === v ? null : v; _labVlanChips(); _labApplySearch(); });
    box.appendChild(b);
  });
  [['lab-key-cable', 'Cable'], ['lab-key-virtual', 'Virtual'], ['lab-key-mgmt', 'Management']].forEach(function(k) {
    var sp = _labEl('span', 'lab-key');
    sp.appendChild(_labEl('span', 'lab-key-line ' + k[0]));
    sp.appendChild(document.createTextNode(k[1]));
    box.appendChild(sp);
  });
}
function _labTable(heads, rows) {
  var wrap = _labEl('div', 'lab-tablewrap'), t = _labEl('table', 'lab-table'), tr = _labEl('tr'), th = _labEl('thead'), tb = _labEl('tbody');
  heads.forEach(function(h){ tr.appendChild(_labEl('th', null, h)); });
  th.appendChild(tr); t.appendChild(th);
  rows.forEach(function(r) {
    var row = _labEl('tr');
    r.forEach(function(c) {
      var td = _labEl('td');
      if (c && c.vlan) td.appendChild(_labEl('span', 'lab-vtag', 'VLAN ' + c.vlan)); else td.textContent = c || '-';
      row.appendChild(td);
    });
    tb.appendChild(row);
  });
  t.appendChild(tb); wrap.appendChild(t);
  return wrap;
}
function _labVlanCell(v) { var n = /^\d{1,4}$/.test(String(v || '').trim()) ? Number(v) : 0; return n ? { vlan: n } : String(v || ''); }
// The VLAN and port tables under the diagram, one block per device that has them.
function renderLabTables() {
  var box = document.getElementById('lab-tables');
  if (!box) return;
  box.textContent = '';
  LAB_DEVICES.forEach(function(d) {
    var vl = _labRows(d.vlan_table), po = _labRows(d.port_table);
    if (!vl.length && !po.length) return;
    var card = _labEl('div', 'card lab-tcard');
    var head = _labEl('div', 'lab-tcard-head');
    head.appendChild(_labEl('span', 'lab-tcard-title', d.name));
    head.appendChild(_labEl('span', 'lab-hint', 'Kept by hand, not read live from the switch'));
    card.appendChild(head);
    var cols = _labEl('div', 'lab-tcols');
    if (po.length) cols.appendChild(_labTable(['Port', 'VLAN', 'Connected to'], po.map(function(r){ return [String(r.port || ''), _labVlanCell(r.vlan), String(r.to || '')]; })));
    if (vl.length) cols.appendChild(_labTable(['VLAN', 'Name', 'Purpose'], vl.map(function(r){ return [_labVlanCell(r.id), String(r.name || ''), String(r.purpose || '')]; })));
    card.appendChild(cols);
    box.appendChild(card);
  });
}

// Site frames, group boxes and lines - redrawn on their own while dragging.
function _labDrawBackdrop() {
  var gGroups = document.getElementById('lab-g-groups'), gLinks = document.getElementById('lab-g-links');
  if (!gGroups || !gLinks) return;
  gGroups.textContent = ''; gLinks.textContent = '';
  var groups = {}, sites = {};
  function grow(map, key, name, d, site) {
    var g = map['k:' + key] || (map['k:' + key] = { name: name, site: site, x1: Infinity, y1: Infinity, x2: -Infinity, y2: -Infinity });
    g.x1 = Math.min(g.x1, d.x); g.y1 = Math.min(g.y1, d.y);
    g.x2 = Math.max(g.x2, d.x + LAB_NODE_W); g.y2 = Math.max(g.y2, d.y + LAB_NODE_H);
    return g;
  }
  LAB_DEVICES.forEach(function(d) {
    var k = d.device_group || 'Other';
    grow(groups, (d.site || '') + '|' + k, k, d, d.site || '');
  });
  // A site frame goes round its group boxes, so it always has room for them.
  Object.keys(groups).forEach(function(k) {
    var g = groups[k];
    if (!g.site) return;
    var plain = g.name === g.site;
    var top = g.y1 - (plain ? 0 : LAB_PAD + LAB_LABEL_H), pad = plain ? 4 : LAB_PAD;
    var s = sites['k:' + g.site] || (sites['k:' + g.site] = { name: g.site, x1: Infinity, y1: Infinity, x2: -Infinity, y2: -Infinity });
    s.x1 = Math.min(s.x1, g.x1 - pad); s.y1 = Math.min(s.y1, top); s.x2 = Math.max(s.x2, g.x2 + pad); s.y2 = Math.max(s.y2, g.y2 + pad);
  });
  Object.keys(sites).forEach(function(k) {
    var s = sites[k], p = 28;
    var f = _labSvg('g', { class: 'lab-site' });
    f.appendChild(_labSvg('rect', { class: 'lab-site-box', x: s.x1 - p, y: s.y1 - LAB_SITE_HEAD, rx: 32, width: s.x2 - s.x1 + p * 2, height: s.y2 - s.y1 + LAB_SITE_HEAD + p }));
    f.appendChild(_labSvg('text', { class: 'lab-site-label', x: s.x1 + LAB_PAD, y: s.y1 - LAB_SITE_HEAD + 46 }, s.name));
    gGroups.appendChild(f);
  });
  Object.keys(groups).forEach(function(k) {
    var g = groups[k], same = LAB_DEVICES.some(function(d){ return d.device_group === g.name && d.name.toLowerCase() === g.name.toLowerCase(); });
    if (same || (g.site && g.name === g.site)) return;   // the card already says it
    gGroups.appendChild(_labSvg('text', { class: 'lab-group-label', x: g.x1 + 2, y: g.y1 - 13 }, g.name));
  });
  _labRoutes().forEach(function(l) {
    var on = _labSelected != null && (l.a.id === _labSelected || l.b.id === _labSelected), i = l.info;
    var g = _labSvg('g', { class: 'lab-linkset' + (on ? ' on' : '') + (i.virtual ? ' virtual' : '') + (i.mgmt ? ' mgmt' : ''), 'data-a': l.a.id, 'data-b': l.b.id, 'data-vlan': i.vlan || '' });
    g.appendChild(_labSvg('path', { class: 'lab-link', d: l.path }));
    g.appendChild(_labSvg('circle', { class: 'lab-end', cx: l.P.x, cy: l.P.y, r: 3 }));
    g.appendChild(_labSvg('circle', { class: 'lab-end', cx: l.Q.x, cy: l.Q.y, r: 3 }));
    [[l.P, l.p, i.from, i.fromIp], [l.Q, l.q, i.to, i.toIp]].forEach(function(e) {
      if (!e[1] || !(e[2] || e[3])) return;
      var side = e[1].side, at = e[0], h = side === 'L' || side === 'R';
      var x = side === 'L' ? at.x - 8 : side === 'R' ? at.x + 8 : at.x + 9, anchor = side === 'L' ? 'end' : 'start';
      var y1 = h ? at.y - 6 : side === 'B' ? at.y + 17 : at.y - (e[3] ? 22 : 9);
      if (e[2]) g.appendChild(_labSvg('text', { class: 'lab-port', x: x, y: y1, 'text-anchor': anchor }, _labClip(e[2], 20)));
      if (e[3]) g.appendChild(_labSvg('text', { class: 'lab-port lab-port-ip', x: x, y: h ? at.y + 14 : y1 + (e[2] ? 13 : 0), 'text-anchor': anchor }, _labClip(e[3], 24)));
    });
    if (i.vlan && !i.virtual && (i.from || i.to)) {
      var t = 'VLAN ' + i.vlan, w = t.length * 6.6 + 12;
      if (l.p && l.dir === 'h' && l.lane == null) l.mid.x += ((l.Q.x > l.P.x ? 1 : -1) * (l.p.w - l.q.w)) / 2;
      var by = l.mid.y;
      g.appendChild(_labSvg('rect', { class: 'lab-vbadge', x: l.mid.x - w / 2, y: by - 9, width: w, height: 18, rx: 9 }));
      g.appendChild(_labSvg('text', { class: 'lab-vbadge-text', x: l.mid.x, y: by + 3.8, 'text-anchor': 'middle' }, t));
    }
    gLinks.appendChild(g);
  });
  if (typeof labMotionRedraw === 'function') labMotionRedraw();
}

function _labNode(d) {
  var ip = _labIp(d), protos = d.protocols || [];
  var label = d.name + (ip ? ', ' + ip : '') + (protos.length ? ', ' + protos.join(', ').toUpperCase() : '');
  var g = _labSvg('g', { class: 'lab-node' + (ip ? '' : ' lab-node-plain') + (d.site ? '' : ' lab-node-out') + (d.id === _labSelected ? ' selected' : ''),
    transform: 'translate(' + d.x + ',' + d.y + ')', tabindex: '0', role: 'button', 'aria-label': label, 'data-id': d.id });
  var hv = d.runs_on != null ? _labFind(Number(d.runs_on)) : null;
  g.appendChild(_labSvg('title', {}, d.name + (d.role ? ' - ' + d.role : '') + (hv ? ' - virtual machine on ' + hv.name : '')));
  g.appendChild(_labSvg('rect', { class: 'lab-node-box', width: LAB_NODE_W, height: LAB_NODE_H, rx: 18 }));
  g.appendChild(_labSvg('rect', { class: 'lab-icon-tile', x: 16, y: 26, width: 44, height: 44, rx: 12 }));
  g.appendChild(_labGlyph(d, { class: 'lab-glyph', transform: 'translate(26,36)' }));
  var host = d.runs_on != null ? _labFind(Number(d.runs_on)) : null;
  var tags = protos.map(function(p){ return p.toUpperCase(); }).concat(_labVlansOf(d).map(function(v){ return 'VLAN ' + v; }));
  if (host) tags.push('VM');
  var lines = [];
  if (ip) lines.push(['lab-node-ip', ip]); else if (d.role) lines.push(['lab-node-ip', _labClip(d.role, 26)]);
  if (d.lan_ip) lines.push(['lab-node-ip', _labClip(d.lan_ip, 27)]);
  if (tags.length) lines.push(['lab-node-tags', _labClip(tags.join('  \u00b7  '), 36)]);
  // Centre the block of text, however many lines the device has.
  var step = 18, y0 = LAB_NODE_H / 2 - (lines.length * step) / 2 + 5;
  g.appendChild(_labSvg('text', { class: 'lab-node-name', x: 72, y: y0 }, _labClip(d.name, 25)));
  lines.forEach(function(l, n){ g.appendChild(_labSvg('text', { class: l[0], x: 72, y: y0 + step * (n + 1) }, l[1])); });
  if (ip) {
    var dot = _labSvg('circle', { class: 'lab-dot', cx: 58, cy: 68, r: 5 });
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
    d.x = Math.min(3600, Math.max(48, Math.round((start.x + dx) / 4) * 4));
    d.y = Math.min(3600, Math.max(112, Math.round((start.y + dy) / 4) * 4));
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
  var ip = _labIp(d), main = 0;
  function btnCls() { return 'btn btn-block ' + (main++ ? 'lab-btn-2' : 'btn-primary'); }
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
  var x = _labButton('lab-x', 'x', '', closeLabPanel);
  x.title = 'Close'; x.setAttribute('aria-label', 'Close device panel');
  head.appendChild(x);
  panel.appendChild(head);

  if (ip) {
    var row = _labEl('div', 'lab-ip');
    row.appendChild(_labEl('span', 'lab-ip-val', ip));
    row.appendChild(_labButton('lab-link-btn', null, 'Copy IP', function(){ _labCopy(ip, 'IP address'); }));
    panel.appendChild(row);
    if (d.lan_ip) panel.appendChild(_labEl('div', 'lab-panel-role', d.lan_ip));
    var st = _labEl('div', 'lab-status');
    st.appendChild(_labEl('span', 'lab-status-dot'));
    st.appendChild(document.createTextNode('Status unknown (not monitored)'));
    panel.appendChild(st);
  }

  if (ip && _labHas(d, 'rdp')) {
    var rs = _labEl('div', 'lab-action');
    var ru = _labUserField(d, 'rdp', 'Remote Desktop');
    rs.appendChild(ru.wrap);
    rs.appendChild(_labButton(btnCls(), 'monitor', 'Open RDP', function() {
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
      ss.appendChild(_labButton(btnCls(), 'terminal', 'Open SSH', function() {
        var u = _labReadUser(su.input, LAB_SSH_USER_RE, false);
        if (u !== null) labOpenSsh(d, u);
      }));
      ss.appendChild(_labButton('btn btn-block lab-btn-2', 'copy', 'Copy SSH command', function() {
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
    webs.forEach(function(w) {
      var a = _labEl('a', btnCls());
      a.href = w.url; a.target = '_blank'; a.rel = 'noopener noreferrer';
      a.appendChild(_labIcon('external-link'));
      a.appendChild(document.createTextNode(w.label));
      ws.appendChild(a);
    });
    if (webs.some(function(w){ return w.url.indexOf('https:') === 0; })) ws.appendChild(_labEl('div', 'lab-hint', 'The browser may warn about the lab certificate.'));
    panel.appendChild(ws);
  }

  _labPanelNet(panel, d);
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

function _labPanelNet(panel, d) {
  var rows = [];
  LAB_DEVICES.forEach(function(x) {
    _labLinksFrom(x).forEach(function(l) {
      if (l.a.id === d.id)      rows.push({ o: l.b, mine: l.info.from, mineIp: l.info.fromIp, theirs: l.info.to, theirsIp: l.info.toIp, i: l.info });
      else if (l.b.id === d.id) rows.push({ o: l.a, mine: l.info.to, mineIp: l.info.toIp, theirs: l.info.from, theirsIp: l.info.fromIp, i: l.info });
    });
  });
  var host = d.runs_on != null ? _labFind(Number(d.runs_on)) : null;
  var vms = LAB_DEVICES.filter(function(x){ return x.runs_on != null && Number(x.runs_on) === d.id; });
  var vl = _labVlansOf(d);
  if (!rows.length && !host && !vms.length && !vl.length) return;
  var box = _labEl('div', 'lab-notes');
  if (vl.length) {
    box.appendChild(_labEl('div', 'lab-notes-label', 'VLANs'));
    var vr = _labEl('div', 'lab-vtags');
    vl.forEach(function(v){ var nm = _labVlanName(v); vr.appendChild(_labEl('span', 'lab-vtag', 'VLAN ' + v + (nm ? ' ' + nm : ''))); });
    box.appendChild(vr);
  }
  if (host) { box.appendChild(_labEl('div', 'lab-notes-label', 'Runs on')); box.appendChild(_labEl('div', 'lab-conn', host.name)); }
  if (vms.length) { box.appendChild(_labEl('div', 'lab-notes-label', 'Virtual machines')); box.appendChild(_labEl('div', 'lab-conn', vms.map(function(v){ return v.name; }).join(', '))); }
  if (rows.length) {
    box.appendChild(_labEl('div', 'lab-notes-label', 'Connections'));
    rows.forEach(function(r) {
      var c = _labEl('div', 'lab-crow');
      var left = _labEl('div', 'lab-cport');
      left.appendChild(_labEl('div', null, r.mine || (r.i.virtual ? 'Virtual' : 'Cable')));
      if (r.mineIp) left.appendChild(_labEl('div', 'lab-cip', r.mineIp));
      var right = _labEl('div', 'lab-cdev');
      right.appendChild(_labEl('div', null, r.o.name));
      var det = [r.theirs, r.theirsIp, r.i.vlan ? 'VLAN ' + r.i.vlan : '', r.i.mgmt ? 'Management' : ''].filter(Boolean).join('  \u00b7  ');
      if (det) right.appendChild(_labEl('div', 'lab-cip', det));
      c.appendChild(left); c.appendChild(right);
      box.appendChild(c);
    });
  }
  panel.appendChild(box);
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
    t.className = 'lab-tb' + (_labEditMode ? ' on' : '');
    var tx = document.getElementById('lab-edit-text');
    if (tx) tx.textContent = _labEditMode ? 'Done editing' : 'Edit mode';
  }
  if (add)  add.style.display  = _labEditMode ? '' : 'none';
  if (hint) hint.style.display = _labEditMode ? '' : 'none';
}

function openLabForm(id) {
  if (!_labCanEdit()) return;
  if (typeof labMotionStop === 'function') labMotionStop();
  var d = id != null ? _labFind(id) : null;
  if (id != null && !d) return;
  _labEditing = d ? d.id : null;
  document.getElementById('lab-modal-title').textContent = d ? 'Edit device' : 'Add device';
  document.getElementById('lab-modal-error').style.display = 'none';
  var set = function(k, v){ document.getElementById('lab-f-' + k).value = v == null ? '' : v; };
  set('name', d && d.name); set('role', d && d.role); set('ip', d ? _labIp(d) : ''); set('group', d ? d.device_group : '');
  set('web', d && d.web_url); set('sshuser', d && d.ssh_user); set('rdpuser', d && d.rdp_user); set('notes', d && d.notes);
  _labFillIcons(d);
  set('site', d && d.site);
  set('lanip', d && d.lan_ip);
  set('vlans', d ? _labVlansOf(d).join(', ') : '');
  set('vtable', d ? _labRows(d.vlan_table).map(function(r){ return [r.id, r.name, r.purpose].map(function(v){ return v || ''; }).join(' | '); }).join('\n') : '');
  set('ptable', d ? _labRows(d.port_table).map(function(r){ return [r.port, r.vlan, r.to].map(function(v){ return v || ''; }).join(' | '); }).join('\n') : '');
  var ro = document.getElementById('lab-f-runs'); ro.textContent = '';
  var none = _labEl('option', null, 'Not a virtual machine'); none.value = ''; ro.appendChild(none);
  LAB_DEVICES.forEach(function(r) {
    if (d && r.id === d.id) return;
    if (_labIconKey(r) !== 'hypervisor' && !(d && Number(d.runs_on) === r.id)) return;
    var op = _labEl('option', null, 'VM on ' + r.name); op.value = r.id; ro.appendChild(op);
  });
  ro.value = d && d.runs_on != null && _labFind(Number(d.runs_on)) ? String(d.runs_on) : '';
  var ds = document.getElementById('lab-f-sites'); ds.textContent = '';
  var sseen = {};
  LAB_DEVICES.forEach(function(r) {
    if (!r.site || sseen['k:' + r.site]) return;
    sseen['k:' + r.site] = 1;
    var o = _labEl('option'); o.value = r.site; ds.appendChild(o);
  });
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
    var rowEl = _labEl('div', 'lab-lrow');
    var lb = _labEl('label', 'lab-check');
    var c = _labEl('input'); c.type = 'checkbox'; c.value = r.id;
    c.checked = !!d && (d.connects_to || []).map(Number).indexOf(r.id) !== -1;
    lb.appendChild(c); lb.appendChild(document.createTextNode(r.name));
    rowEl.appendChild(lb);
    var inf = c.checked ? _labInfo(d, r) : { from: '', to: '', fromIp: '', toIp: '', vlan: null };
    var raw = c.checked && d.link_info && d.link_info[String(r.id)] ? d.link_info[String(r.id)] : {};
    var det = _labEl('div', 'lab-ldet');
    [['from', 'My port', inf.from, 20], ['from_ip', 'My port IP', inf.fromIp, 24], ['to', 'Their port', inf.to, 20], ['to_ip', 'Their port IP', inf.toIp, 24], ['vlan', 'VLAN', inf.vlan || '', 4]].forEach(function(f) {
      var i = _labEl('input'); i.type = 'text'; i.placeholder = f[1]; i.maxLength = f[3]; i.value = f[2];
      i.setAttribute('data-k', f[0]); i.setAttribute('aria-label', f[1] + ' for ' + r.name);
      det.appendChild(i);
    });
    [['virtual', 'Virtual'], ['mgmt', 'Management']].forEach(function(f) {
      var vl = _labEl('label', 'lab-check'), vc = _labEl('input');
      vc.type = 'checkbox'; vc.checked = !!raw[f[0]]; vc.setAttribute('data-k', f[0]);
      vl.appendChild(vc); vl.appendChild(document.createTextNode(f[1])); det.appendChild(vl);
    });
    det.style.display = c.checked ? '' : 'none';
    c.addEventListener('change', function(){ det.style.display = c.checked ? '' : 'none'; });
    rowEl.appendChild(det);
    box.appendChild(rowEl);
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
    site: val('site') || null, lan_ip: val('lanip') || null, runs_on: val('runs') ? Number(val('runs')) : null,
    extra_links: [], connects_to: [], link_info: {}, vlans: [], vlan_table: [], port_table: [],
    map: _labMapName || LAB_DEFAULT_MAP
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
  function vlanOk(v) { return /^\d{1,4}$/.test(v) && Number(v) >= 1 && Number(v) <= 4094; }
  var vs = val('vlans').split(/[\s,]+/).filter(Boolean);
  for (var k = 0; k < vs.length; k++) {
    if (!vlanOk(vs[k])) return { error: 'VLANs: numbers from 1 to 4094, separated by commas.' };
    if (row.vlans.indexOf(Number(vs[k])) === -1) row.vlans.push(Number(vs[k]));
  }
  function parse(id, keys) {
    var out = [], ls = val(id).split('\n');
    for (var n = 0; n < ls.length; n++) {
      if (!ls[n].trim()) continue;
      var parts = ls[n].split('|').map(function(p){ return p.trim(); });
      if (!parts[0] || parts.length > keys.length || parts.some(function(p){ return p.length > 200; })) return null;
      var o2 = {};
      keys.forEach(function(key, ix){ o2[key] = parts[ix] || ''; });
      out.push(o2);
    }
    return out.length > 100 ? null : out;
  }
  row.vlan_table = parse('vtable', ['id', 'name', 'purpose']);
  if (!row.vlan_table || row.vlan_table.some(function(r){ return !vlanOk(r.id); })) return { error: 'VLAN list: one per line, as 100 | Name | Purpose' };
  row.port_table = parse('ptable', ['port', 'vlan', 'to']);
  if (!row.port_table) return { error: 'Port list: one per line, as Port | VLAN | Connected to' };
  var bad = null;
  document.querySelectorAll('#lab-f-links .lab-lrow').forEach(function(r) {
    var c = r.querySelector('.lab-check input');
    if (!c.checked) return;
    row.connects_to.push(Number(c.value));
    var inf = {}, get = function(key){ return r.querySelector('[data-k="' + key + '"]'); };
    var f = get('from').value.trim(), t = get('to').value.trim(), v = get('vlan').value.trim();
    var fi = get('from_ip').value.trim(), ti = get('to_ip').value.trim();
    if (f) inf.from = f;
    if (fi) inf.from_ip = fi;
    if (t) inf.to = t;
    if (ti) inf.to_ip = ti;
    if (v) { if (vlanOk(v)) inf.vlan = Number(v); else bad = 'Line VLAN must be a number from 1 to 4094.'; }
    if (get('virtual').checked) inf.virtual = true;
    if (get('mgmt').checked) inf.mgmt = true;
    if (Object.keys(inf).length) row.link_info[c.value] = inf;
  });
  if (bad) return { error: bad };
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
  for (var y = 112; y < 3000; y += 116) {
    for (var x = 64; x <= 1268; x += 400) {
      var clash = LAB_DEVICES.some(function(d){ return Math.abs(d.x - x) < LAB_NODE_W + 10 && Math.abs(d.y - y) < LAB_NODE_H + 10; });
      if (!clash) return { x: x, y: y };
    }
  }
  return { x: 64, y: 100 };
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
