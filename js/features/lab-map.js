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

var LAB_NODE_W = 196, LAB_NODE_H = 64, LAB_PAD = 14, LAB_LABEL_H = 20;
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
  ['lab-canvas', 'lab-panel', 'lab-f-links', 'lab-f-groups'].forEach(function(id){ var e = document.getElementById(id); if (e) e.textContent = ''; });
  var m = document.getElementById('lab-modal');
  if (m) {
    m.classList.remove('show');
    m.querySelectorAll('input, textarea').forEach(function(i){ if (i.type === 'checkbox') i.checked = false; else i.value = ''; });
  }
}

// == DIAGRAM ==
function _labExtent() {
  var w = 944, h = 520;
  LAB_DEVICES.forEach(function(d) {
    w = Math.max(w, d.x + LAB_NODE_W + 20);
    h = Math.max(h, d.y + LAB_NODE_H + 24);
  });
  return { w: w, h: h };
}
// Where the line from a box's centre towards (tx,ty) leaves the box.
function _labEdgePoint(d, tx, ty) {
  var cx = d.x + LAB_NODE_W / 2, cy = d.y + LAB_NODE_H / 2;
  var dx = tx - cx, dy = ty - cy;
  if (!dx && !dy) return { x: cx, y: cy };
  var s = Math.min(dx ? (LAB_NODE_W / 2) / Math.abs(dx) : Infinity, dy ? (LAB_NODE_H / 2) / Math.abs(dy) : Infinity);
  return { x: cx + dx * s, y: cy + dy * s };
}
function _labClip(s, max) { s = String(s || ''); return s.length > max ? s.slice(0, max - 1) + '…' : s; }

function renderLabMap() {
  var wrap = document.getElementById('lab-canvas');
  if (!wrap) return;
  wrap.textContent = '';
  if (!LAB_DEVICES.length) {
    wrap.appendChild(_labEl('div', 'lab-empty', _labCanEdit() ? 'No devices yet. Turn on Edit mode and add the first one.' : 'No devices have been added yet.'));
    return;
  }
  var ext = _labExtent();
  var svg = _labSvg('svg', { id: 'lab-svg', viewBox: '0 0 ' + ext.w + ' ' + ext.h, role: 'group', 'aria-label': 'Lab network diagram', 'font-family': 'Inter,sans-serif' });
  if (_labEditMode) svg.setAttribute('class', 'lab-editing');
  var gGroups = _labSvg('g', { id: 'lab-g-groups' }), gLinks = _labSvg('g', { id: 'lab-g-links' }), gNodes = _labSvg('g', { id: 'lab-g-nodes' });
  svg.appendChild(gGroups); svg.appendChild(gLinks); svg.appendChild(gNodes);
  LAB_DEVICES.forEach(function(d){ gNodes.appendChild(_labNode(d)); });
  wrap.appendChild(svg);
  _labDrawBackdrop();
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
    gGroups.appendChild(_labSvg('rect', { class: 'lab-group', x: g.x1 - LAB_PAD, y: g.y1 - LAB_PAD - LAB_LABEL_H, rx: 12,
      width: g.x2 - g.x1 + LAB_PAD * 2, height: g.y2 - g.y1 + LAB_PAD * 2 + LAB_LABEL_H }));
    gGroups.appendChild(_labSvg('text', { class: 'lab-group-label', x: g.x1 - LAB_PAD + 12, y: g.y1 - 15 }, g.name));
  });
  LAB_DEVICES.forEach(function(a) {
    (a.connects_to || []).forEach(function(id) {
      var b = _labFind(Number(id));
      if (!b || b.id === a.id) return;
      var p = _labEdgePoint(a, b.x + LAB_NODE_W / 2, b.y + LAB_NODE_H / 2);
      var q = _labEdgePoint(b, a.x + LAB_NODE_W / 2, a.y + LAB_NODE_H / 2);
      gLinks.appendChild(_labSvg('line', { class: 'lab-link', x1: p.x, y1: p.y, x2: q.x, y2: q.y }));
    });
  });
}

function _labNode(d) {
  var ip = _labIp(d);
  var label = d.name + (ip ? ', ' + ip : '') + (d.protocols && d.protocols.length ? ', ' + d.protocols.join(', ').toUpperCase() : '');
  var g = _labSvg('g', { class: 'lab-node' + (ip ? '' : ' lab-node-plain') + (d.id === _labSelected ? ' selected' : ''),
    transform: 'translate(' + d.x + ',' + d.y + ')', tabindex: '0', role: 'button', 'aria-label': label, 'data-id': d.id });
  g.appendChild(_labSvg('title', {}, d.name));
  g.appendChild(_labSvg('rect', { class: 'lab-node-box', width: LAB_NODE_W, height: LAB_NODE_H, rx: 8 }));
  if (ip) {
    var dot = _labSvg('circle', { class: 'lab-dot', cx: LAB_NODE_W - 13, cy: LAB_NODE_H - 13, r: 4 });
    dot.appendChild(_labSvg('title', {}, 'Status unknown (not monitored)'));
    g.appendChild(dot);
  }
  g.appendChild(_labSvg('text', { class: 'lab-node-name', x: 12, y: 21 }, _labClip(d.name, 25)));
  g.appendChild(_labSvg('text', { class: 'lab-node-ip', x: 12, y: 39 }, ip || _labClip(d.role, 28)));
  if (d.protocols && d.protocols.length) g.appendChild(_labSvg('text', { class: 'lab-node-proto', x: 12, y: 54 }, d.protocols.join(' · ').toUpperCase()));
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
  renderLabPanel();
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
    d.x = Math.min(3600, Math.max(16, Math.round((start.x + dx) / 4) * 4));
    d.y = Math.min(3600, Math.max(36, Math.round((start.y + dy) / 4) * 4));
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
  if (!d) {
    panel.appendChild(_labEl('div', 'lab-panel-empty', 'Click a device to connect to it.'));
    return;
  }
  var ip = _labIp(d);
  var head = _labEl('div', 'lab-panel-head');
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
  for (var y = 60; y < 3000; y += 100) {
    for (var x = 20; x <= 728; x += 236) {
      var clash = LAB_DEVICES.some(function(d){ return Math.abs(d.x - x) < LAB_NODE_W + 10 && Math.abs(d.y - y) < LAB_NODE_H + 10; });
      if (!clash) return { x: x, y: y };
    }
  }
  return { x: 20, y: 60 };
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
