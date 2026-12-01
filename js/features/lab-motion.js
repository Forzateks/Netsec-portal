// == LAB MAP MOTION (v221) =========================================
// Plays traffic flows over the Lab Map as an illustration (not live traffic).
// Flow rows come from lab_flows after login; nothing about the lab is in code.
﻿// Playback uses the rendered cable as its coordinate system. Every stroke in
// the packet has the same d as that cable, including on the return journey.
var _labFilm = null;

function _labById(id) { return document.getElementById(id); }
function _labClamp(n, lo, hi) { return Math.max(lo, Math.min(hi, n)); }
function _labFlow(s) { return s.flows[s.index]; }
function _labStep(s) { return _labFlow(s).steps[s.step]; }
function _labBlocked() { return _labEditMode || !!_labQuery || _labVlan != null || _labLayer !== 'all'; }

function labMotionWake() {
  if (_labFilm && !_labFilm.active) labMotionAttach();
}

function labMotionAttach() {
  var s = _labFilm;
  if (!s) {
    var screen = _labById('screen-labmap'), player = _labById('lab-player');
    if (!screen || !player) return;
    s = _labFilm = {
      screen: screen, player: player, choice: _labById('lab-flow-choice'),
      speed: _labById('lab-flow-speed'), bar: _labById('lab-film-time'),
      caption: _labById('lab-flow-caption'), count: _labById('lab-flow-count'),
      canvas: _labById('lab-canvas'), media: matchMedia('(prefers-reduced-motion: reduce)'),
      rows: [], flows: [], index: 0, step: 0, elapsed: 0, state: 'idle',
      rate: 1, seq: -1, ticket: 0, active: false, tour: false, moved: false,
      frame: 0, timer: 0, introTimer: 0, clock: null, entered: false, packets: [], lights: [], streams: new Map(), breaths: new Set(),
      senders: new Map(), rings: new Map(), idleFrame: 0, streamTime: 0, phase: 'hop', view: null
    };
    s.actions = {};
    player.querySelectorAll('[data-lab-action]').forEach(function(b) {
      s.actions[b.getAttribute('data-lab-action')] = b;
      var icon = b.querySelector('svg');
      if (icon) icon.setAttribute('aria-hidden', 'true');
    });
    s.lifecycle = new MutationObserver(labMotionAttach);
  }
  if (document.hidden || !s.screen.classList.contains('active')) {
    if (!s.screen.classList.contains('active')) s.entered = false;
    _labSleep(s);
    if (document.hidden && s.screen.classList.contains('active')) {
      document.addEventListener('visibilitychange', labMotionWake, {once: true});
    }
    return;
  }
  if (!s.active) {
    s.active = true;
    s.events = new AbortController();
    var opts = {signal: s.events.signal};
    s.lifecycle.observe(s.screen, {attributes: true, attributeFilter: ['class']});
    document.addEventListener('visibilitychange', labMotionAttach, opts);
    s.player.addEventListener('click', _labTransport, opts);
    s.player.addEventListener('change', _labChoiceChange, opts);
    s.media.addEventListener('change', _labPreference, opts);
    s.player.addEventListener('keydown', _labSpace, opts);
    s.canvas.addEventListener('keydown', _labSpace, opts);
    s.hover = s.player.matches(':hover');
    s.player.addEventListener('pointerenter', function() { s.hover = true; _labAmbient(s); }, opts);
    s.player.addEventListener('pointerleave', function() { s.hover = false; _labAmbient(s); }, opts);
  }
  var svg = _labById('lab-svg');
  if (!svg) return;
  if (_labBlocked()) labMotionStop();
  if (s.svg !== svg) {
    _labEndEntrance(s);
    _labDropCamera(s, false);
    s.svg = svg;
    _labBindDrawing(s);
    if (!s.entered && !_labBlocked() && !s.media.matches) _labEntrance(s);
    s.entered = true;
  }
  _labAmbient(s);
  if (s.seq !== _labLoadSeq) _labLoadFlows(s);
  _labControls(s);
}

async function _labLoadFlows(s) {
  var ticket = ++s.ticket;
  s.seq = _labLoadSeq;
  s.pending = true;
  s.error = false;
  try {
    var query = sb.from('lab_flows').select('*').order('sort_order');
    if (typeof query.abortSignal === 'function') query = query.abortSignal(s.events.signal);
    var result = await query;
    if (_labFilm !== s || ticket !== s.ticket || !s.active) return;
    if (!result || result.error) throw new Error();
    s.rows = _labRows(result.data);
  } catch (e) {
    if (_labFilm !== s || ticket !== s.ticket || !s.active) return;
    s.rows = [];
    s.error = true;
  }
  s.ready = true;
  s.pending = false;
  _labCompile(s);
  _labDisplay(s);
}

function _labCancelClock(s) {
  cancelAnimationFrame(s.frame);
  clearTimeout(s.timer);
  s.frame = s.timer = 0;
  s.clock = null;
}

function _labEndEntrance(s) {
  clearTimeout(s.introTimer);
  s.introTimer = 0;
  if (s.svg) s.svg.classList.remove('lab-composing');
  if (s.wave) { s.wave.remove(); s.wave = null; }
  _labInputScope(s);
}

function _labEntrance(s) {
  var adjacent = new Map(), depth = new Map(), last = -1;
  s.nodes.forEach(function(_, id) { adjacent.set(id, []); });
  s.cables.forEach(function(e) {
    adjacent.get(e.a).push(e.b);
    adjacent.get(e.b).push(e.a);
  });
  // Walk the topology from the leftmost device, restarting for disconnected islands.
  Array.from(s.nodes.keys()).sort(function(a, b) {
    return _labFind(Number(a)).x - _labFind(Number(b)).x;
  }).forEach(function(root) {
    if (depth.has(root)) return;
    var queue = [root];
    depth.set(root, ++last);
    for (var i = 0; i < queue.length; i++) {
      var id = queue[i], next = depth.get(id) + 1;
      adjacent.get(id).forEach(function(other) {
        if (depth.has(other)) return;
        depth.set(other, next);
        last = Math.max(last, next);
        queue.push(other);
      });
    }
  });
  s.nodes.forEach(function(g, id) {
    var device = _labFind(Number(id));
    g.style.setProperty('--lab-x', device.x + 'px');
    g.style.setProperty('--lab-y', device.y + 'px');
    g.style.setProperty('--lab-delay', (270 + 440 * depth.get(id) / Math.max(last, 1)) + 'ms');
  });
  s.wave = _labSvg('g', {class: 'lab-wave', 'pointer-events': 'none', 'aria-hidden': 'true'});
  s.stage.appendChild(s.wave);
  s.cables.forEach(function(e) {
    var level = Math.min(depth.get(e.a), depth.get(e.b)) / Math.max(last, 1);
    var reverse = depth.get(e.a) > depth.get(e.b);
    e.g.style.setProperty('--lab-draw-delay', (90 + 330 * level) + 'ms');
    e.g.style.setProperty('--lab-length', e.length + 2);
    e.g.style.setProperty('--lab-start', (reverse ? -1 : 1) * (e.length + 2));
    var wave = _labStroke(s.wave, e.d, 'lab-wave-line', 36, e.length + 80);
    wave.style.setProperty('--lab-wave-start', reverse ? -e.length : 36);
    wave.style.setProperty('--lab-wave-end', reverse ? 36 : -e.length);
    wave.style.animationDelay = (970 + 200 * level) + 'ms';
  });
  s.svg.classList.add('lab-composing');
  s.introTimer = setTimeout(function() { _labEndEntrance(s); _labAmbient(s); }, 1570);
  _labAmbient(s);
  _labInputScope(s);
  document.addEventListener('pointermove', _labUserInput, {once: true, passive: true, signal: s.inputs.signal});
}

function _labAmbient(s) {
  var allowed = s.active && s.layer && s.traffic && s.traffic.length && !s.hover &&
    !s.introTimer && !_labBlocked() && !s.media.matches && s.state === 'idle';
  if (allowed) {
    if (!s.idleFrame) {
      s.nextLight = performance.now() + 380;
      s.idleFrame = requestAnimationFrame(_labIdleTick);
    }
  } else _labClearAmbient(s);
}

function _labClearAmbient(s) {
  cancelAnimationFrame(s.idleFrame);
  s.idleFrame = 0;
  s.lights.forEach(function(light) { light.group.remove(); });
  s.lights = [];
  s.breaths.forEach(function(animation) { animation.cancel(); });
  s.breaths.clear();
}

function _labIdleTick(now) {
  var s = _labFilm;
  if (!s || !s.active) return;
  if (now >= s.nextLight && s.lights.length < 5) {
    var edge = s.traffic[Math.floor(Math.random() * s.traffic.length)];
    var group = _labSvg('g', {class: 'lab-idle-light'});
    s.layer.appendChild(group);
    var gap = edge.length * LAB_ZOOM_MAX + 80;
    s.lights.push({group: group, edge: edge, reverse: Math.random() < .5, start: now,
      duration: _labClamp(edge.length * _labZoom * 9, 1900, 4200),
      halo: _labStroke(group, edge.d, 'lab-idle-halo', 9, gap),
      head: _labStroke(group, edge.d, 'lab-idle-head', 3, gap)});
    s.nextLight = now + 520 + Math.random() * 320;
  }
  for (var i = s.lights.length - 1; i >= 0; i--) {
    var p = s.lights[i], t = _labClamp((now - p.start) / p.duration, 0, 1);
    var travel = _labEase(t);
    var distance = p.edge.length * _labZoom * (p.reverse ? 1 - travel : travel);
    p.halo.style.strokeDashoffset = -distance + 4.5;
    p.head.style.strokeDashoffset = -distance + 1.5;
    p.group.style.opacity = Math.min(1, t * 8, (1 - t) * 8);
    if (t === 1) {
      p.group.remove();
      s.lights.splice(i, 1);
      var tile = s.nodes.get(p.reverse ? p.edge.a : p.edge.b).querySelector('.lab-breath');
      var breath = tile.animate([{opacity: 0}, {opacity: .13, offset: .3}, {opacity: 0}],
        {duration: 720, easing: 'ease-in-out'});
      s.breaths.add(breath);
      breath.onfinish = function(event) { s.breaths.delete(event.target); };
    }
  }
  s.idleFrame = requestAnimationFrame(_labIdleTick);
}

function _labUserInput(e) {
  var s = _labFilm;
  if (!s) return;
  if (s.introTimer) { _labEndEntrance(s); _labAmbient(s); }
  if (s.state !== 'idle' && (e.type === 'wheel' || !s.player.contains(e.target)) && !_labSpaceTarget(s, e)) _labManualCamera();
}

function _labInputScope(s) {
  var needed = s.active && (s.introTimer || s.view || s.state !== 'idle' && s.state !== 'ended' && !s.moved && !s.media.matches);
  if (!needed) {
    if (s.inputs) s.inputs.abort();
    s.inputs = null;
    return;
  }
  if (s.inputs) return;
  s.inputs = new AbortController();
  var capture = {signal: s.inputs.signal, capture: true, passive: true};
  ['pointerdown', 'touchstart', 'wheel', 'keydown', 'input', 'click'].forEach(function(type) {
    document.addEventListener(type, _labUserInput, capture);
  });
  window.addEventListener('resize', _labManualCamera, capture);
  s.canvas.addEventListener('scroll', function() {
    if (!s.introTimer && s.state !== 'idle' && s.canvas.scrollLeft === s.scrollX && s.canvas.scrollTop === s.scrollY) return;
    if (s.introTimer) { _labEndEntrance(s); _labAmbient(s); }
    _labManualCamera();
  }, {signal: s.inputs.signal, passive: true});
}

function _labManualCamera() {
  var s = _labFilm;
  if (s && s.state !== 'idle') {
    s.moved = true;
    _labDropCamera(s, true);
    if (s.phase !== 'hop') s.hold = 0;
    _labInputScope(s);
  }
}

function _labPreference() {
  var s = _labFilm;
  _labEndEntrance(s);
  _labDropCamera(s, true);
  _labCancelClock(s);
  if (s.state !== 'idle') {
    s.phase = 'hop';
    _labShowStep(s);
  }
  _labAmbient(s);
  _labControls(s);
  _labSchedule(s);
}

function _labSleep(s) {
  if (!s.active) return;
  s.active = false;
  s.events.abort();
  s.lifecycle.disconnect();
  _labStop(s, false);
  if (s.pending) s.seq = -1;
  s.ticket++;
  _labForgetDrawing(s);
  s.player.hidden = true;
}

function labMotionReset() {
  var s = _labFilm;
  if (!s) return;
  _labSleep(s);
  s.lifecycle.disconnect();
  document.removeEventListener('visibilitychange', labMotionWake);
  s.choice.replaceChildren();
  s.rows = [];
  s.caption.firstElementChild.textContent = s.caption.lastElementChild.textContent = s.count.textContent = '';
  s.caption.removeAttribute('title');
  s.speed.value = '1';
  s.bar.replaceChildren();
  s.bar.setAttribute('aria-valuenow', '0');
  s.bar.setAttribute('aria-valuetext', '');
  _labFilm = null;
}

function _labForgetDrawing(s) {
  s.svg = s.stage = s.layer = s.edges = s.nodes = s.traffic = s.cables = null;
  s.flows = [];
}

function labMotionFilter() {
  var s = _labFilm;
  if (!s || !s.active) return;
  if (_labBlocked()) labMotionStop();
  else { _labAmbient(s); _labControls(s); }
}

function labMotionStop() {
  if (_labFilm && _labFilm.active) _labStop(_labFilm, true);
}

function _labStop(s, keepView) {
  _labEndEntrance(s);
  _labCancelClock(s);
  _labDropCamera(s, keepView);
  s.state = 'idle';
  s.phase = 'hop';
  s.streamTime = 0;
  _labInputScope(s);
  s.tour = s.moved = false;
  s.step = s.elapsed = 0;
  _labClearStage(s);
  _labAmbient(s);
  _labControls(s);
}

function _labClearStage(s) {
  if (s.svg) {
    s.svg.classList.remove('lab-showing', 'lab-holding');
    s.svg.querySelectorAll('.lab-on-route,.lab-used,.lab-received,.lab-visited').forEach(function(g) {
      g.classList.remove('lab-on-route', 'lab-used', 'lab-received', 'lab-visited');
    });
  }
  _labClearAmbient(s);
  s.streams.clear();
  s.senders.forEach(function(tile) { tile.style.removeProperty('transform'); });
  s.senders.clear();
  s.rings.forEach(function(_, rim) { rim.style.removeProperty('transform'); rim.style.removeProperty('opacity'); });
  s.rings.clear();
  if (s.layer) s.layer.replaceChildren();
  s.packets = [];
}

function labMotionRedraw() {
  var s = _labFilm;
  if (s && s.active && !_labEditMode && s.svg && s.svg === _labById('lab-svg')) _labBindDrawing(s);
}

function _labBindDrawing(s) {
  var svg = s.svg;
  _labClearStage(s);
  s.stage = svg.querySelector('.lab-camera-stage');
  if (!s.stage) {
    s.stage = _labSvg('g', {class: 'lab-camera-stage'});
    s.stage.append(...Array.from(svg.children));
    svg.appendChild(s.stage);
  }
  s.layer = svg.querySelector('.lab-film-layer');
  if (!s.layer) {
    s.layer = _labSvg('g', {class: 'lab-film-layer', 'aria-hidden': 'true', 'pointer-events': 'none'});
    s.stage.appendChild(s.layer);
  }
  s.nodes = new Map();
  svg.querySelectorAll('.lab-node').forEach(function(g) {
    s.nodes.set(g.dataset.id, g);
    if (!g.querySelector('.lab-arrival')) {
      var tile = g.querySelector('.lab-icon-tile') || g.querySelector('.lab-node-box'), breath = tile.cloneNode(false);
      breath.setAttribute('class', 'lab-breath');
      tile.after(breath);
      g.appendChild(_labSvg('rect', {class: 'lab-arrival', x: -3, y: -3, rx: 20,
        width: _labFind(Number(g.dataset.id)).w + 6, height: _labFind(Number(g.dataset.id)).h + 6, 'aria-hidden': 'true', 'pointer-events': 'none'}));
    }
  });
  s.edges = new Map();
  s.cables = [];
  svg.querySelectorAll('.lab-linkset').forEach(function(g) {
    var a = g.dataset.a, b = g.dataset.b, path = g.querySelector('.lab-link');
    var from = _labFind(Number(a)), to = _labFind(Number(b));
    if (!from || !to || !path) return;
    var length;
    try { length = path.getTotalLength(); } catch (e) { return; }
    if (!Number.isFinite(length) || length <= 0) return;
    var edge = {g: g, path: path, length: length,
      a: a, b: b, from: from, to: to, info: _labInfo(from, to), d: path.getAttribute('d'), bounds: g.getBBox()};
    s.cables.push(edge);
    _labOfferEdge(s.edges, a, b, edge);
    _labOfferEdge(s.edges, b, a, edge);
  });
  _labCompile(s);
  _labDisplay(s);
}

function _labOfferEdge(edges, a, b, edge) {
  var key = a + '>' + b;
  var pair = edges.get(key) || {};
  var kind = edge.info.mgmt ? 'management' : 'data';
  if (!pair[kind] || edge.a === a) pair[kind] = {edge: edge, reverse: edge.a !== a};
  edges.set(key, pair);
}

function _labValidId(v) {
  return typeof v === 'string' || typeof v === 'number' && Number.isFinite(v);
}

function _labCompile(s) {
  var previous = _labFlow(s);
  s.flows = [];
  s.rows.forEach(function(row) {
    if (typeof row.name !== 'string' || !row.name.trim()) return;
    var beats = [], ids = new Set(), edges = new Set();
    _labList(row.paths).forEach(function(path) {
      if (!Array.isArray(path)) return;
      for (var i = 1; i < path.length; i++) {
        if (!_labValidId(path[i-1]) || !_labValidId(path[i])) continue;
        var pair = s.edges.get(path[i-1] + '>' + path[i]);
        var hop = pair && (row.prefer_mgmt === true ? pair.management || pair.data : pair.data || pair.management);
        if (!hop) continue;
        if (!beats[i-1]) beats[i-1] = new Set();
        beats[i-1].add(hop);
        ids.add(hop.edge.a); ids.add(hop.edge.b); edges.add(hop.edge);
      }
    });
    var steps = beats.filter(Boolean).map(function(beat) { return Array.from(beat); });
    if (steps.length) s.flows.push({row: row, steps: steps, ids: ids, edges: edges});
  });
  s.traffic = s.cables.filter(function(e) { return !e.info.mgmt && !e.g.classList.contains('inhost'); });
  s.flows.forEach(function(flow) {
    flow.edges.forEach(function(e) { if (!e.info.mgmt && !e.g.classList.contains('inhost')) s.traffic.push(e, e); });
  });
  var match = previous ? s.flows.findIndex(function(f) { return f.row === previous.row; }) : -1;
  s.index = match >= 0 ? match : _labClamp(s.index, 0, Math.max(0, s.flows.length - 1));
  if (s.state !== 'idle' && (match < 0 || _labBlocked())) _labStop(s, false);
  var flow = _labFlow(s);
  if (flow) s.step = Math.min(s.step, flow.steps.length - 1);
  s.choice.replaceChildren();
  s.flows.forEach(function(f, i) {
    var option = _labEl('option', '', f.row.name);
    option.setAttribute('value', i);
    s.choice.appendChild(option);
  });
  if (!flow) s.choice.appendChild(_labEl('option', '', s.ready ? 'No flows available' : 'Loading flows…'));
  s.choice.selectedIndex = s.index;
}

function _labDisplay(s) {
  if (s.state !== 'idle') _labShowStep(s);
  _labControls(s);
  _labAmbient(s);
}

function _labEndpoint(device, port, address) {
  var ip = _labIp(device) || device.lan_ip;
  var detail = address || (port && ip ? 'device address ' + ip : ip);
  return device.name + (port || detail ? ' (' + [port, detail].filter(Boolean).join(' · ') + ')' : '');
}

function _labHopText(hop) {
  var e = hop.edge, i = e.info;
  var a = _labEndpoint(e.from, i.from, i.fromIp), b = _labEndpoint(e.to, i.to, i.toIp);
  return (hop.reverse ? b + ' → ' + a : a + ' → ' + b) + (i.vlan ? ' · VLAN ' + i.vlan : '');
}

function _labProgress(s, fraction) {
  if (s.fill) s.fill.style.transform = 'scaleX(' + fraction + ')';
}

function _labSegments(s, count, active) {
  if (s.bar.childElementCount !== count) {
    s.bar.replaceChildren();
    for (var i = 0; i < count; i++) {
      var segment = _labEl('span', 'lab-segment');
      segment.appendChild(_labEl('span', 'lab-fill'));
      s.bar.appendChild(segment);
    }
  }
  Array.from(s.bar.children).forEach(function(segment, i) {
    segment.firstElementChild.style.transform = i < active ? 'scaleX(1)' : 'scaleX(0)';
  });
  s.fill = active >= 0 ? s.bar.children[active].firstElementChild : null;
}

function _labSummary(hops) {
  if (hops.length === 1) return _labHopText(hops[0]);
  var from = new Set(), into = new Set(), vlans = new Set();
  hops.forEach(function(h) {
    from.add(h.reverse ? h.edge.to : h.edge.from);
    into.add(h.reverse ? h.edge.from : h.edge.to);
    vlans.add(h.edge.info.vlan);
  });
  var text = hops.length + ' paths';
  if (into.size === 1) text += ' into ' + into.values().next().value.name;
  else if (from.size === 1) text += ' from ' + from.values().next().value.name;
  else text += ' across ' + new Set([...from, ...into]).size + ' devices';
  var vlan = vlans.values().next().value;
  return text + (vlans.size === 1 && vlan ? ' · VLAN ' + vlan : '');
}

function _labSpaceTarget(s, e) {
  if (e.type !== 'keydown' || e.key !== ' ' || e.altKey || e.ctrlKey || e.metaKey ||
      e.target.isContentEditable || e.target.closest('input,textarea,[role="textbox"]')) return false;
  return s.player.contains(e.target) || e.target === s.canvas || e.target === s.svg;
}

function _labSpace(e) {
  var s = _labFilm;
  if (!_labSpaceTarget(s, e) || s.actions.play.disabled) return;
  e.preventDefault();
  if (!e.repeat) s.actions.play.click();
}

function _labControls(s) {
  s.player.hidden = !s.active || !s.svg;
  var flow = _labFlow(s), idle = s.state === 'idle', playing = s.state === 'playing';
  var disabled = !flow || _labEditMode, a = s.actions;
  s.player.classList.toggle('lab-active', !idle);
  s.choice.disabled = !flow || _labEditMode;
  s.speed.disabled = a.tour.disabled = a.play.disabled = a.replay.disabled = disabled;
  a.previous.disabled = disabled || idle || s.step === 0;
  a.next.disabled = disabled || !idle && s.step >= flow.steps.length - 1;
  a.stop.disabled = idle;
  var playLabel = playing ? 'Pause' : s.state === 'ended' ? 'Play again' : 'Play';
  a.play.setAttribute('aria-label', playLabel);
  a.play.setAttribute('title', playLabel);
  a.tour.textContent = s.tour ? 'Stop tour' : 'Play all';
  s.player.classList.toggle('lab-playing', playing);
  if (s.svg) s.svg.classList.toggle('lab-holding', s.state === 'paused');
  _labInputScope(s);
  var count = flow ? (idle ? flow.steps.length + (flow.steps.length === 1 ? ' step' : ' steps')
    : 'Step ' + (s.step + 1) + ' of ' + flow.steps.length) : '';
  s.count.textContent = count;
  var caption;
  if (_labEditMode) caption = 'Finish editing to play a flow.';
  else if (!flow) caption = s.error ? 'Flows could not be loaded.' : s.ready ? 'No connected paths are available.' : '';
  else if (idle) caption = typeof flow.row.description === 'string' ? flow.row.description : '';
  else caption = _labSummary(_labStep(s));
  var full = flow && !idle ? _labStep(s).map(_labHopText).join('\n') : caption;
  if (s.caption.firstElementChild.textContent !== caption) s.caption.firstElementChild.textContent = caption;
  if (s.caption.lastElementChild.textContent !== full) s.caption.lastElementChild.textContent = full;
  s.caption.setAttribute('title', full);
  s.caption.tabIndex = !idle && flow && _labStep(s).length > 1 ? 0 : -1;
  var fraction = idle ? 0 : s.media.matches ? 1 : Math.min(1, s.elapsed / (s.duration || 1));
  _labSegments(s, flow ? flow.steps.length : 0, flow && !idle ? s.step : -1);
  _labProgress(s, fraction);
  s.bar.setAttribute('aria-valuenow', flow && !idle ? Math.round(100 * (s.step + fraction) / flow.steps.length) : 0);
  s.bar.setAttribute('aria-valuetext', count);
}

function _labChoiceChange(e) {
  var s = _labFilm;
  if (e.target === s.choice) {
    _labStop(s, true);
    s.index = s.choice.selectedIndex;
    _labControls(s);
  } else if (e.target === s.speed) {
    if (s.state === 'playing') _labSettle(s);
    s.rate = Number(s.speed.value) || 1;
    _labSchedule(s);
  }
}

function _labTransport(e) {
  var s = _labFilm, btn = e.target.closest('[data-lab-action]');
  if (!btn || btn.disabled || !_labFlow(s) || _labEditMode) return;
  if (_labBlocked()) labClearView();
  var action = btn.dataset.labAction;
  if (action === 'stop' || action === 'tour' && s.tour) { labMotionStop(); return; }
  if (action === 'play' && s.state === 'playing') {
    _labSettle(s);
    s.state = 'paused';
    _labControls(s);
    return;
  }
  if (action === 'play' && s.state === 'paused') {
    s.state = 'playing';
    _labControls(s);
    _labSchedule(s);
    return;
  }
  if (action === 'previous' || action === 'next') {
    var step = s.state === 'idle' ? 0 : s.step + (action === 'next' ? 1 : -1);
    _labCancelClock(s);
    s.camera = null;
    s.step = _labClamp(step, 0, _labFlow(s).steps.length - 1);
    s.state = 'paused';
    s.phase = 'hop';
    s.tour = false;
    s.elapsed = Infinity;
    _labShowStep(s);
    s.elapsed = s.travel;
    _labControls(s);
    _labFrameRoute(s, 'inspect');
    _labSchedule(s);
    return;
  }
  _labStop(s, true);
  s.tour = action === 'tour';
  if (s.tour) s.index = 0;
  _labBeginFlow(s);
}

function _labBeginFlow(s) {
  s.choice.selectedIndex = s.index;
  s.step = s.elapsed = s.streamTime = 0;
  s.state = 'playing';
  s.phase = 'establish';
  _labShowStep(s);
  _labControls(s);
  _labFrameRoute(s, 'establish');
  if (s.media.matches || s.moved || !s.follow && !s.camera) {
    s.phase = 'hop';
    _labShowStep(s);
  } else s.hold = (s.camera ? s.camera.duration : 0) + (s.follow ? 900 : 0);
  _labSchedule(s);
}

function _labStroke(parent, d, cls, dash, gap) {
  var path = _labSvg('path', {class: cls, d: d, 'stroke-dasharray': dash + ' ' + gap});
  parent.appendChild(path);
  return path;
}

function _labPacket(s, hop, animate) {
  var e = hop.edge, length = e.length, gap = length * LAB_ZOOM_MAX + 180;
  var p = {hop: hop, time: _labClamp(length * 3, 950, 2200), arrived: false};
  if (animate) {
    p.trace = _labStroke(s.layer, e.d, 'lab-trace', gap, gap);
    p.light = _labSvg('g', {class: 'lab-packet'});
    s.layer.appendChild(p.light);
    // Non-scaling strokes express the inverse zoom in the SVG viewport itself.
    // Offsets use the same screen-space metric through every frame of a push.
    p.layers = [[148, 1.5, .11], [112, 2.4, .16], [80, 3.3, .22],
      [49, 4.3, .28], [22, 5.5, .42], [.1, 21, .08], [.1, 14, .15],
      [.1, 8, 1], [.1, 3.2, 1]].map(function(spec, i) {
      var path = _labStroke(p.light, e.d, i === 8 ? 'lab-core' : 'lab-light', spec[0], gap);
      path.setAttribute('stroke-width', spec[1]);
      path.setAttribute('opacity', spec[2]);
      return {path: path, dash: spec[0]};
    });
    p.traceSpan = gap;
  }
  return p;
}

function _labMarkTravel(s, hop) {
  hop.edge.g.classList.add('lab-used');
  if (!s.media.matches && !s.streams.has(hop)) {
    var stream = _labStroke(s.layer, hop.edge.d, 'lab-stream', 7, 65);
    s.layer.prepend(stream);
    s.streams.set(hop, stream);
  }
}

function _labShowStep(s) {
  _labClearStage(s);
  var flow = _labFlow(s);
  s.svg.classList.add('lab-showing');
  flow.ids.forEach(function(id) { s.nodes.get(id).classList.add('lab-on-route'); });
  flow.edges.forEach(function(edge) { edge.g.classList.add('lab-on-route'); });
  for (var i = 0; i < s.step; i++) {
    flow.steps[i].forEach(function(hop) {
      _labMarkTravel(s, hop);
      s.nodes.get(hop.reverse ? hop.edge.b : hop.edge.a).classList.add('lab-visited');
      var node = s.nodes.get(hop.reverse ? hop.edge.a : hop.edge.b);
      node.classList.add('lab-visited');
      if (i === s.step - 1) node.classList.add('lab-received');
    });
  }
  s.travel = 0;
  s.firstArrival = true;
  s.depart = 155;
  s.rateLimit = Infinity;
  _labStep(s).forEach(function(hop, index) {
    var moving = s.phase !== 'establish' && !s.media.matches && index < 6;
    var p = _labPacket(s, hop, moving);
    var sender = s.nodes.get(hop.reverse ? hop.edge.b : hop.edge.a);
    if (s.phase === 'hop' && s.elapsed < s.depart && !s.media.matches) s.senders.set(sender, sender.querySelector('.lab-icon-tile') || sender.querySelector('.lab-art'));
    s.packets.push(p);
    s.travel = Math.max(s.travel, p.time + s.depart);
  });
  s.duration = s.travel + 750;
  s.elapsed = Math.min(s.elapsed, s.duration);
  if (s.phase !== 'establish') _labPaint(s);
}

function _labPaint(s) {
  var zoom = _labClamp(s.view ? s.view.z : _labZoom, .01, LAB_ZOOM_MAX);
  s.packets.forEach(function(p) {
    if (p.arrived) return;
    var t = s.media.matches ? 1 : _labClamp((s.elapsed - s.depart) / p.time, 0, 1);
    var hop = p.hop, e = hop.edge;
    if (t >= 1) {
      p.arrived = true;
      if (p.light) { p.light.remove(); p.trace.remove(); }
      _labMarkTravel(s, hop);
      if (s.firstArrival) {
        s.svg.querySelectorAll('.lab-received').forEach(function(g) { g.classList.remove('lab-received'); });
        s.firstArrival = false;
      }
      var receiver = s.nodes.get(hop.reverse ? e.a : e.b);
      s.nodes.get(hop.reverse ? e.b : e.a).classList.add('lab-visited');
      receiver.classList.add('lab-received', 'lab-visited');
      if (!s.media.matches && s.state === 'playing' && s.phase === 'hop') {
        s.rings.set(receiver.querySelector('.lab-arrival'), s.depart + p.time);
      }
      return;
    }
    if (!p.light) return;
    var distance = e.length * zoom * (hop.reverse ? 1 - t : t);
    p.light.style.opacity = Math.min(1, t * 18);
    p.trace.style.strokeDashoffset = (hop.reverse ? 0 : p.traceSpan) - distance;
    p.layers.forEach(function(layer) {
      layer.path.style.strokeDashoffset = (hop.reverse ? 0 : layer.dash) - distance;
    });
  });
  s.senders.forEach(function(tile, node) {
    var t = Math.min(1, s.elapsed / s.depart);
    if (t < 1) tile.style.transform = 'scale(' + (1 - .065 * Math.sin(t * Math.PI)) + ')';
    else { tile.style.removeProperty('transform'); s.senders.delete(node); }
  });
  s.rings.forEach(function(start, rim) {
    var t = _labClamp((s.elapsed - start) / 560, 0, 1), bloom = 1 - (1 - t) ** 3;
    if (t < 1) {
      rim.style.transform = 'scale(' + (1 + .04 * bloom) + ')';
      rim.style.opacity = .72 * (1 - t) ** 2;
    } else {
      rim.style.removeProperty('transform');
      rim.style.removeProperty('opacity');
      s.rings.delete(rim);
    }
  });
  s.streams.forEach(function(stream, hop) {
    stream.style.strokeDashoffset = (hop.reverse ? 1 : -1) * (s.streamTime * .014 % 72);
  });
  _labProgress(s, Math.min(1, s.elapsed / s.duration));
}

function labMotionZoomed(svg) {
  var s = _labFilm;
  if (s && s.svg === svg && s.state === 'paused' && s.phase === 'hop') _labPaint(s);
}

function _labSettle(s) {
  if (s.clock !== null && s.state === 'playing') _labClockStep(s, Math.max(0, performance.now() - s.clock));
  _labCancelClock(s);
}

function _labSchedule(s) {
  if (!s.active || s.frame || s.timer || (s.state !== 'playing' && !(s.camera && s.camera.inspect))) return;
  s.clock = performance.now();
  if (s.media.matches) {
    s.timer = setTimeout(function() {
      s.timer = 0;
      s.clock = null;
      s.elapsed = s.duration;
      _labAdvance(s);
    }, Math.max(0, s.duration - s.elapsed) / s.rate);
  } else s.frame = requestAnimationFrame(_labTick);
}

function _labClockStep(s, dt) {
  var playing = s.state === 'playing';
  if (playing) {
    s.streamTime += dt;
    if (s.phase === 'hop') {
      var rate = s.camera && s.camera.track ? Math.min(s.rate, s.rateLimit) : s.rate;
      s.elapsed = Math.min(s.duration, s.elapsed + dt * rate);
    } else s.hold = Math.max(0, s.hold - dt);
  }
  if (s.camera) {
    var c = s.camera;
    c.elapsed += dt;
    var t = c.track ? (s.elapsed - s.depart) / (s.travel - s.depart) : c.elapsed / c.duration;
    _labMoveCamera(s, _labClamp(t, 0, 1));
  }
  if (playing && s.phase !== 'establish') _labPaint(s);
}

function _labTick(now) {
  var s = _labFilm;
  if (!s || !s.active) return;
  s.frame = 0;
  _labClockStep(s, Math.max(0, now - s.clock));
  s.clock = now;
  if (s.state === 'playing' && (s.phase === 'hop' ? s.elapsed >= s.duration : s.hold <= 0)) {
    _labAdvance(s);
    return;
  }
  if (s.state === 'playing' || s.camera && s.camera.inspect) s.frame = requestAnimationFrame(_labTick);
  else s.clock = null;
}

function _labAdvance(s) {
  var more = s.step + 1 < _labFlow(s).steps.length;
  if (s.phase === 'establish' || s.phase === 'hop' && more) {
    if (s.phase === 'hop') s.step++;
    s.phase = 'hop';
    s.elapsed = 0;
    _labShowStep(s);
    if (s.follow) _labFrameRoute(s, 'track');
  } else if (s.phase === 'hop' && s.follow && !s.moved && !s.media.matches) {
    s.phase = 'outro';
    _labFrameRoute(s, 'outro');
    s.hold = (s.camera ? s.camera.duration : 0) + 900;
  } else if (s.tour && s.index + 1 < s.flows.length) {
    s.index++;
    _labBeginFlow(s);
    return;
  } else {
    s.state = 'ended';
    s.tour = false;
    _labCancelClock(s);
  }
  _labControls(s);
  _labSchedule(s);
}

function _labBounds(ids) {
  var box = {left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity};
  ids.forEach(function(id) {
    var d = _labFind(Number(id));
    box.left = Math.min(box.left, d.x - 26);
    box.top = Math.min(box.top, d.y - 34);
    box.right = Math.max(box.right, d.x + d.w + 26);
    box.bottom = Math.max(box.bottom, d.y + d.h + 26);
  });
  return box;
}

function _labEase(t) { return t * t * (3 - 2 * t); }

// Include the rendered cable and its port labels, even when a bend leaves the device bounds.
function _labShotBox(ids, edges) {
  var box = _labBounds(ids);
  edges.forEach(function(edge) {
    var r = edge.bounds;
    box.left = Math.min(box.left, r.x - 24);
    box.top = Math.min(box.top, r.y - 24);
    box.right = Math.max(box.right, r.x + r.width + 24);
    box.bottom = Math.max(box.bottom, r.y + r.height + 24);
  });
  return box;
}

function _labFitBox(box, w, h) {
  return .97 * Math.min(w / (box.right - box.left), h / (box.bottom - box.top));
}

// Keep some of the preceding composition when both endpoints fit with room to spare.
function _labShotCenter(lo, hi, previous, halfView, rate) {
  var middle = (lo + hi) / 2;
  if (hi - lo >= 2 * halfView) return middle;
  var nearest = _labClamp(previous, hi - halfView, lo + halfView);
  return middle + (nearest - middle) * (rate > 1 ? .85 : .50);
}
// Camera mode: the SVG becomes exactly the size of the visible area and only
// the drawing inside it moves. It is entered once per playback and left once,
// when the person takes over or the flow is stopped. Swapping the SVG's size
// for every hop (v221) made the whole map jump as each device was reached.
function _labEnterView(s) {
  if (s.view) return true;
  var wrap = s.canvas, w = wrap.clientWidth, h = wrap.clientHeight;
  if (!w || !h) return false;
  var rect = s.svg.getBoundingClientRect(), frame = wrap.getBoundingClientRect();
  s.view = {x: rect.left - frame.left - wrap.clientLeft, y: rect.top - frame.top - wrap.clientTop,
    z: rect.width / _labExtent().w, w: w, h: h, label: ''};
  s.svg.setAttribute('viewBox', '0 0 ' + w + ' ' + h);
  s.svg.setAttribute('width', w);
  s.svg.setAttribute('height', h);
  _labApplyView(s);
  wrap.scrollLeft = wrap.scrollTop = 0;
  s.scrollX = s.scrollY = 0;
  return true;
}

function _labApplyView(s) {
  var v = s.view, label = Math.round(v.z * 100) + '%';
  s.stage.setAttribute('transform', 'translate(' + v.x + ' ' + v.y + ') scale(' + v.z + ')');
  if (label !== v.label) {
    v.label = label;
    var out = _labById('lab-zoom-val');
    if (out) out.textContent = label;
  }
}

function _labFrameRoute(s, shot) {
  if (s.media.matches || s.moved) return;
  s.camera = null;
  if (!_labEnterView(s)) return;
  var view = s.view, w = view.w, h = view.h;
  var flow = _labFlow(s), box = _labShotBox(flow.ids, flow.edges);
  var fit = _labFitBox(box, w, h);
  s.follow = fit < .70;
  var track = s.follow && (shot === 'track' || shot === 'inspect');
  var x = view.x, y = view.y, z = view.z;
  if (track) {
    var ids = new Set(), edges = new Set();
    _labStep(s).forEach(function(hop) { ids.add(hop.edge.a); ids.add(hop.edge.b); edges.add(hop.edge); });
    box = _labShotBox(ids, edges);
    fit = Math.min(_labFitBox(box, w, h), s.rate > 1 ? .86 : .97);
  }
  // A temporary overview may need to go wider than the manual zoom control on a phone.
  var endZ = _labClamp(fit, .01, 1);
  var cx = (box.left + box.right) / 2, cy = (box.top + box.bottom) / 2;
  var startCX = (w / 2 - x) / z, startCY = (h / 2 - y) / z;
  if (track) {
    cx = _labShotCenter(box.left, box.right, startCX, w / (2 * endZ), s.rate);
    cy = _labShotCenter(box.top, box.bottom, startCY, h / (2 * endZ), s.rate);
  }
  var ext = _labExtent(), scaledW = Math.floor(ext.w * endZ), scaledH = Math.floor(ext.h * endZ);
  var endX = scaledW < w ? (w - scaledW) / 2 : _labClamp(w / 2 - cx * endZ, w - scaledW, 0);
  var endY = _labClamp(h / 2 - cy * endZ, Math.min(0, h - scaledH), 0);
  _labInputScope(s);
  if (Math.abs(endX - x) + Math.abs(endY - y) < 1 && Math.abs(z - endZ) < .002) return;
  // Bound the screen displacement of the centre and the zoom at the perimeter.
  var shift = Math.hypot(endX + startCX * endZ - w / 2, endY + startCY * endZ - h / 2);
  var zoomShift = Math.abs(Math.log(endZ / z)) * Math.hypot(w, h) / 2;
  var minimum = Math.max(620, (shift + zoomShift) * 1.5 / .75);
  var duration = track ? Math.max(minimum, (s.travel - s.depart) / s.rate) : minimum;
  s.rateLimit = (s.travel - s.depart) / minimum;
  _labAutoFit = false;
  s.camera = {startX: x, startY: y, startZ: z, endX: endX, endY: endY, endZ: endZ,
    elapsed: 0, duration: duration, track: shot === 'track', inspect: shot === 'inspect'};
}

function _labMoveCamera(s, time) {
  var c = s.camera, v = s.view, k = _labEase(time);
  if (!c || !v) return;
  v.x = c.startX + (c.endX - c.startX) * k;
  v.y = c.startY + (c.endY - c.startY) * k;
  v.z = c.startZ + (c.endZ - c.startZ) * k;
  _labApplyView(s);
  if (time === 1) s.camera = null;       // the move is over; camera mode stays
}

// Leave camera mode: hand the same picture back to native zoom and scroll.
function _labDropCamera(s, keepView) {
  s.camera = null;
  var v = s.view;
  if (!v) return;
  s.view = null;
  if (s.stage) s.stage.removeAttribute('transform');
  if (s.svg !== _labById('lab-svg')) return;
  var wrap = s.canvas;
  if (keepView) _labZoom = v.z;
  _labApplyZoom();
  if (keepView) {
    wrap.scrollLeft = -v.x;
    wrap.scrollTop = -v.y;
  }
  s.scrollX = wrap.scrollLeft;
  s.scrollY = wrap.scrollTop;
  _labSyncScroll();
}
