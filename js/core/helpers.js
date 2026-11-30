// == HELPERS =======================================================
// ── Animated number counters ────────────────────────────────────────
// Tiny perceptual upgrade: stats count up from 0 to their final value
// on initial render. Declarative — emit markup with `data-counter="N"`
// (plus optional data-counter-decimals / -suffix / -prefix), then call
// animateCountersIn(scopeEl) right after the innerHTML assignment. The
// utility synchronously sets textContent to "0" before the first paint
// so the final value never flashes. easeOutQuart, ~600ms duration,
// 80ms stagger between siblings inside the same scope.
function _counterFormat(value, opts) {
  opts = opts || {};
  if (typeof value !== 'number' || !isFinite(value)) return String(value);
  var precision;
  if (opts.decimals != null) {
    precision = opts.decimals;
  } else if (Number.isInteger(value)) {
    precision = 0;
  } else {
    var s = String(value);
    var dot = s.indexOf('.');
    precision = dot === -1 ? 0 : Math.min(2, s.length - dot - 1);
  }
  // Locale-aware so animated counters get the same thousands separators
  // as the rest of the app's fmtNum-formatted numbers (e.g. "2,287.44").
  var n = value.toLocaleString('en-US', {
    minimumFractionDigits: precision,
    maximumFractionDigits: precision
  });
  return (opts.prefix || '') + n + (opts.suffix || '');
}
function animateCounter(el, value, opts) {
  if (!el) return;
  opts = opts || {};
  // Cancel any in-flight animation on this element so a fast re-render
  // can't leave two RAFs racing each other to write the textContent.
  if (el._counterRAF)   { cancelAnimationFrame(el._counterRAF); el._counterRAF = null; }
  if (el._counterTimer) { clearTimeout(el._counterTimer); el._counterTimer = null; }
  // Non-numeric / placeholder ('N/A', '—'): display as-is.
  if (typeof value !== 'number' || !isFinite(value)) {
    el.textContent = String(value);
    return;
  }
  // Respect prefers-reduced-motion — write the final value and exit.
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    el.textContent = _counterFormat(value, opts);
    return;
  }
  var duration = opts.duration || 600;
  var delay    = opts.delay || 0;
  // Immediate sync paint to "0" so the final value never flashes between
  // markup insertion and the first RAF tick.
  el.textContent = _counterFormat(0, opts);
  function start() {
    var startTs = null;
    function tick(ts) {
      if (startTs === null) startTs = ts;
      var t = Math.min(1, (ts - startTs) / duration);
      var eased = 1 - Math.pow(1 - t, 4); // easeOutQuart
      el.textContent = _counterFormat(value * eased, opts);
      if (t < 1) {
        el._counterRAF = requestAnimationFrame(tick);
      } else {
        el._counterRAF = null;
        el.textContent = _counterFormat(value, opts);  // settle to exact value
      }
    }
    el._counterRAF = requestAnimationFrame(tick);
  }
  if (delay > 0) el._counterTimer = setTimeout(start, delay);
  else start();
}
// Scan a container for data-counter elements and animate them with a
// staggered start. _counterAnimated guards against re-animating the
// same element so calling on a stable DOM is a no-op (only freshly-
// inserted markup ever animates).
function animateCountersIn(root, opts) {
  if (!root) return;
  opts = opts || {};
  var stagger  = opts.stagger != null ? opts.stagger : 80;
  var duration = opts.duration || 600;
  var els = root.querySelectorAll('[data-counter]');
  Array.prototype.forEach.call(els, function(el, i) {
    if (el._counterAnimated) return;
    el._counterAnimated = true;
    var raw    = el.getAttribute('data-counter');
    var target = parseFloat(raw);
    var decAttr= el.getAttribute('data-counter-decimals');
    var suffix = el.getAttribute('data-counter-suffix') || '';
    var prefix = el.getAttribute('data-counter-prefix') || '';
    if (isNaN(target)) { el.textContent = raw; return; }
    animateCounter(el, target, {
      duration: duration,
      delay:    i * stagger,
      decimals: decAttr != null ? parseInt(decAttr, 10) : undefined,
      suffix:   suffix,
      prefix:   prefix
    });
  });
}

function showAlert(id){
  const el=document.getElementById(id);
  if(!el) return false;
  el.classList.add('show');
  setTimeout(function(){el.classList.remove('show');},3500);
  return true;
}

// ── Toast notifications ───────────────────────────────────────────
// Single source of truth for "action result" feedback. Success toasts
// auto-dismiss in 3s, errors in 5s (longer because the user may need to
// read the message). Position is top-right on desktop, bottom-center on
// mobile — handled by CSS so JS doesn't need viewport detection.
function _toastContainer() {
  var el = document.getElementById('toast-container');
  if (!el) {
    el = document.createElement('div');
    el.id = 'toast-container';
    el.className = 'toast-container';
    el.setAttribute('aria-live', 'polite');
    el.setAttribute('aria-atomic', 'true');
    document.body.appendChild(el);
  }
  return el;
}
function showToast(message, opts) {
  opts = opts || {};
  var type = opts.type || 'success';
  var duration = opts.duration != null ? opts.duration : (type === 'error' ? 5000 : 3000);
  var t = document.createElement('div');
  t.className = 'toast toast-' + type;
  t.setAttribute('role', type === 'error' ? 'alert' : 'status');
  var msgSpan = document.createElement('span');
  msgSpan.className = 'toast-msg';
  msgSpan.textContent = message;
  var btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'toast-close';
  btn.setAttribute('aria-label', 'Dismiss');
  btn.textContent = '×';
  t.appendChild(msgSpan);
  t.appendChild(btn);
  var dismissed = false;
  function dismiss() {
    if (dismissed) return;
    dismissed = true;
    t.classList.add('toast-leaving');
    setTimeout(function(){ if (t.parentNode) t.parentNode.removeChild(t); }, 220);
  }
  btn.addEventListener('click', dismiss);
  _toastContainer().appendChild(t);
  setTimeout(dismiss, duration);
  return dismiss;
}
function showError(message) {
  return showToast(message || 'Something went wrong — please try again', { type:'error' });
}

// ── Sentry capture helper (v97) ──────────────────────────────────
// Centralised message-capture for v74-class silent failures. Callers
// that already detect "UPDATE/INSERT returned without writing what we
// sent" wrap the call here so the Sentry dashboard groups them under
// a stable label (tags.type='rls_silent_fail').
//
// Falls through silently if Sentry isn't loaded — no-op on localhost
// or if the CDN is blocked. Never throws; the calling branch is
// already in an error path.
function reportSilentFail(table, context) {
  try {
    if (typeof Sentry === 'undefined') return;
    Sentry.captureMessage(
      'Silent fail on ' + table + (context && context.op ? ' (' + context.op + ')' : ''),
      { level: 'warning', tags: { type: 'rls_silent_fail', table: table }, extra: context || {} }
    );
  } catch (e) { /* swallow */ }
}

// ── Relative time ────────────────────────────────────────────────
// "just now" / "5 minutes ago" / "yesterday" / "3 days ago" /
// "last week" — falls back to fmtDate after 14 days. For "when did
// this happen" timestamps only; never use for work dates.
function relativeTime(iso) {
  if (!iso) return '';
  var t = new Date(iso).getTime();
  if (isNaN(t)) return '';
  var diffMs = Date.now() - t;
  if (diffMs < 0) return fmtDate(iso); // future — fall back to absolute
  if (diffMs < 60000) return 'just now';
  var min = Math.floor(diffMs / 60000);
  if (min < 60) return min + ' minute' + (min===1?'':'s') + ' ago';
  var hrs = Math.floor(min / 60);
  if (hrs < 24) return hrs + ' hour' + (hrs===1?'':'s') + ' ago';
  var days = Math.floor(hrs / 24);
  if (days === 1) return 'yesterday';
  if (days < 7)   return days + ' days ago';
  if (days < 14)  return 'last week';
  return fmtDate(iso);
}
// Hover tooltip showing the raw timestamp (YYYY-MM-DD HH:MM) for precision.
function relativeTimeTitle(iso) {
  if (!iso) return '';
  return String(iso).replace('T', ' ').slice(0, 16);
}

// ── Confirmation modal ───────────────────────────────────────────
// Replaces window.confirm() across the app. Returns a Promise<boolean>.
// opts:
//   title          — modal title (required)
//   body           — body text; \n preserved via white-space:pre-wrap
//   confirmText    — button label (default 'Delete')
//   danger         — red Delete button (default true)
//   requireTyping  — if set, user must type this exact string before
//                    the confirm button enables. Used for high-stakes
//                    cascading deletes (engagement/customer/purge).
function confirmAction(opts) {
  opts = opts || {};
  return new Promise(function(resolve) {
    var modal       = document.getElementById('confirm-modal');
    var titleEl     = document.getElementById('confirm-modal-title');
    var bodyEl      = document.getElementById('confirm-modal-body');
    var typingWrap  = document.getElementById('confirm-modal-typing-wrap');
    var typingTgt   = document.getElementById('confirm-modal-typing-target');
    var typingInput = document.getElementById('confirm-modal-typing-input');
    var cancelBtn   = document.getElementById('confirm-modal-cancel');
    var okBtn       = document.getElementById('confirm-modal-ok');
    if (!modal || !okBtn) { resolve(window.confirm(opts.body || opts.title || 'Are you sure?')); return; }

    titleEl.textContent = opts.title || 'Are you sure?';
    bodyEl.textContent  = opts.body || '';
    okBtn.textContent   = opts.confirmText || 'Delete';
    // v168: cancelText is optional and defaults to 'Cancel', so the ~20
    // existing callers are unaffected.
    cancelBtn.textContent = opts.cancelText || 'Cancel';
    var danger = opts.danger !== false;
    okBtn.className = 'btn ' + (danger ? 'btn-danger' : 'btn-primary');

    if (opts.requireTyping) {
      typingTgt.textContent = opts.requireTyping;
      typingInput.value = '';
      typingWrap.style.display = 'block';
      okBtn.disabled = true;
      typingInput.oninput = function() {
        okBtn.disabled = typingInput.value !== opts.requireTyping;
      };
    } else {
      typingWrap.style.display = 'none';
      okBtn.disabled = false;
      typingInput.oninput = null;
    }

    function close(result) {
      modal.classList.remove('show');
      cancelBtn.onclick = null;
      okBtn.onclick = null;
      typingInput.oninput = null;
      document.removeEventListener('keydown', onKey);
      resolve(result);
    }
    function onKey(e) {
      if (e.key === 'Escape') close(false);
      else if (e.key === 'Enter' && !okBtn.disabled && document.activeElement !== typingInput) close(true);
    }
    cancelBtn.onclick = function(){ close(false); };
    okBtn.onclick     = function(){ if (!okBtn.disabled) close(true); };
    document.addEventListener('keydown', onKey);
    modal.classList.add('show');
    if (opts.requireTyping) setTimeout(function(){ typingInput.focus(); }, 80);
  });
}

// ── Themed single-field prompt ────────────────────────────────────
// Drop-in replacement for window.prompt() that matches the app's modal
// look. Returns a Promise that resolves to the trimmed string the user
// entered, or null if they cancelled / left the input blank.
// opts:
//   title        — modal title (e.g. "New vendor")
//   body         — optional explanatory line above the input
//   label        — label for the input (default "Value")
//   placeholder  — input placeholder
//   defaultValue — pre-filled value (used for rename flows)
//   confirmText  — primary button label (default "Save")
//   validate     — optional sync (val) => string|null; non-null = error msg
function promptInput(opts) {
  opts = opts || {};
  return new Promise(function(resolve) {
    var modal    = document.getElementById('prompt-modal');
    var titleEl  = document.getElementById('prompt-modal-title');
    var bodyEl   = document.getElementById('prompt-modal-body');
    var labelEl  = document.getElementById('prompt-modal-label');
    var input    = document.getElementById('prompt-modal-input');
    var errEl    = document.getElementById('prompt-modal-error');
    var cancel   = document.getElementById('prompt-modal-cancel');
    var ok       = document.getElementById('prompt-modal-ok');
    if (!modal || !ok) { resolve(window.prompt(opts.title || opts.label || '')); return; }

    titleEl.textContent = opts.title || 'Enter value';
    if (opts.body) { bodyEl.textContent = opts.body; bodyEl.style.display = ''; }
    else { bodyEl.textContent = ''; bodyEl.style.display = 'none'; }
    labelEl.textContent = opts.label || 'Value';
    // v171: optional input type (e.g. 'date'). Defaults to text, so the
    // existing callers are unaffected.
    input.type = opts.type || 'text';
    input.placeholder = opts.placeholder || '';
    input.value = opts.defaultValue || '';
    errEl.style.display = 'none'; errEl.textContent = '';
    ok.textContent = opts.confirmText || 'Save';

    function close(result) {
      modal.classList.remove('show');
      cancel.onclick = null;
      ok.onclick = null;
      input.onkeydown = null;
      document.removeEventListener('keydown', onKey);
      resolve(result);
    }
    function submit() {
      var val = (input.value || '').trim();
      if (!val) { errEl.textContent = 'Please enter a value.'; errEl.style.display = ''; input.focus(); return; }
      if (typeof opts.validate === 'function') {
        var msg = opts.validate(val);
        if (msg) { errEl.textContent = msg; errEl.style.display = ''; input.focus(); return; }
      }
      close(val);
    }
    function onKey(e) {
      if (e.key === 'Escape') close(null);
      else if (e.key === 'Enter' && document.activeElement === input) submit();
    }
    cancel.onclick = function(){ close(null); };
    ok.onclick     = submit;
    document.addEventListener('keydown', onKey);
    modal.classList.add('show');
    setTimeout(function(){ input.focus(); input.select(); }, 80);
  });
}

// ── Empty-state HTML helper ────────────────────────────────────────
// Single source of truth for empty-state markup so every list/table/
// section uses the same icon + heading + subtext + optional CTA shape.
// opts:
//   icon       — Lucide name (string), default 'inbox'
//   heading    — short title, 4-8 words
//   sub        — descriptive sentence explaining the section's purpose
//   btnText    — primary CTA label; omit for no button
//   btnOnclick — string of JS to run on click (caller controls escaping)
//   btnIcon    — Lucide name for the button glyph, default 'plus'
//   padding    — override inline padding (e.g. '32px 16px' for tight cards)
// Caller must run renderIcons() (or lucide.createIcons()) after inserting
// the returned HTML into the DOM so the Lucide tags hydrate.
function renderEmptyState(opts) {
  opts = opts || {};
  var icon       = opts.icon || 'inbox';
  var heading    = opts.heading || '';
  var sub        = opts.sub || '';
  var btnText    = opts.btnText || '';
  var btnOnclick = opts.btnOnclick || '';
  var btnIcon    = opts.btnIcon || 'plus';
  var padding    = opts.padding ? ' style="padding:'+opts.padding+'"' : '';
  return '<div class="empty-state"'+padding+'>' +
    '<i data-lucide="'+icon+'" class="empty-icon-svg"></i>' +
    (heading ? '<div class="empty-title">'+heading+'</div>' : '') +
    (sub     ? '<div class="empty-sub">'+sub+'</div>'       : '') +
    (btnText ? '<button class="btn btn-primary" onclick="'+btnOnclick+'"><i data-lucide="'+btnIcon+'" class="btn-icon"></i>'+btnText+'</button>' : '') +
    '</div>';
}
// Display format: 01-Jan-2026. Accepts ISO (YYYY-MM-DD) or ISO timestamps.
function fmtDate(str){
  if(!str) return '';
  const s = String(str).split('T')[0].split('-');
  if (s.length !== 3) return String(str);
  const months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  const m = parseInt(s[1],10);
  const monthName = (m>=1 && m<=12) ? months[m-1] : s[1];
  return s[2]+'-'+monthName+'-'+s[0];
}
// Trim a Postgres TIME (HH:MM:SS) or HH:MM string to HH:MM. Returns '' for null.
function fmtTime(t){
  if(!t) return '';
  return String(t).slice(0,5);
}
function r2(n){return Math.round((n||0)*100)/100;}

// ── Currency helpers (USD / AED) ──────────────────────────────────
// AED is pegged to USD at 3.6725 (fixed since 1997). Professional Services stores
// every amount in USD; AED is derived at display time, never persisted.
// That keeps the data clean if the peg ever changes — only this constant
// needs to flip.
const USD_TO_AED_RATE = 3.6725;
function usdToAed(usd) {
  if (usd === null || usd === undefined || usd === '' || isNaN(usd)) return null;
  return Number(usd) * USD_TO_AED_RATE;
}
function fmtUsd(v, withCents) {
  if (v === null || v === undefined || v === '' || isNaN(v)) return '—';
  var opts = (withCents === false)
    ? { minimumFractionDigits:0, maximumFractionDigits:0 }
    : { minimumFractionDigits:2, maximumFractionDigits:2 };
  return '$' + Number(v).toLocaleString('en-US', opts);
}
function fmtAed(v, withCents) {
  if (v === null || v === undefined || v === '' || isNaN(v)) return '—';
  var opts = (withCents === false)
    ? { minimumFractionDigits:0, maximumFractionDigits:0 }
    : { minimumFractionDigits:2, maximumFractionDigits:2 };
  return 'AED ' + Number(v).toLocaleString('en-US', opts);
}

// ── Number/date display formatters ────────────────────────────────
// Single source of truth for consistent number formatting across the
// app. Use these instead of inline +'h' or +' days' concatenation so
// hours, days, percentages, and counts all look the same everywhere.
//
//   fmtHours(2.5)  → "2.5h"
//   fmtHours(8)    → "8h"        (no trailing .0)
//   fmtHours(4.25) → "4.3h"      (rounds to 1 decimal max)
//   fmtDays(22)    → "22 days"
//   fmtDays(1)     → "1 day"     (singular)
//   fmtDays(0.5)   → "0.5 days"
//   fmtPct(74.56)  → "75%"       (no decimals)
//   fmtCount(59)   → "59"        (whole numbers only)
//
// fmtNumber is the shared rounder — keeps whole numbers whole and
// strips trailing zeros. The "h" / " days" / "%" suffixes live in
// each typed helper so callers never have to think about it.
function fmtNumber(n, maxDecimals) {
  if (n === null || n === undefined || n === '' || isNaN(n)) return '0';
  var max = (maxDecimals === undefined) ? 1 : maxDecimals;
  var v = Number(n);
  if (Math.abs(v - Math.round(v)) < 0.005) {
    return Math.round(v).toLocaleString('en-US');
  }
  return v.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: max });
}
function fmtHours(n) {
  return fmtNumber(n, 1) + 'h';
}
function fmtDays(n) {
  if (n === null || n === undefined || n === '' || isNaN(n)) return '0 days';
  var v = Number(n);
  var label = (Math.abs(v - 1) < 0.005) ? ' day' : ' days';
  return fmtNumber(v, 1) + label;
}
function fmtPct(n) {
  if (n === null || n === undefined || n === '' || isNaN(n)) return '0%';
  return Math.round(Number(n)) + '%';
}
function fmtCount(n) {
  if (n === null || n === undefined || n === '' || isNaN(n)) return '0';
  return Math.round(Number(n)).toLocaleString('en-US');
}
// Datetime display: "08-May-2026, 14:32", rendered in the VIEWER'S local time.
// Postgres timestamptz comes back from Supabase in UTC ("...T10:32:00+00:00"),
// so slicing the raw string would show a UAE viewer 10:32 for a 14:32 action.
// Going through Date() converts to whatever zone the viewer's device is in —
// correct for both UAE (UTC+4) and KSA (UTC+3) staff.
// Falls back to fmtDate for date-only strings (no T separator).
function fmtDateTime(iso) {
  if (!iso) return '';
  var s = String(iso);
  if (s.indexOf('T') === -1) return fmtDate(s);
  var d = new Date(s);
  if (isNaN(d.getTime())) return fmtDate(s);
  var months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  return String(d.getDate()).padStart(2,'0') + '-' + months[d.getMonth()] + '-' + d.getFullYear() +
    ', ' + String(d.getHours()).padStart(2,'0') + ':' + String(d.getMinutes()).padStart(2,'0');
}
// Date range display:
//   same year  → "08-May → 15-May-2026"  (year dropped from start)
//   diff years → "28-Dec-2025 → 03-Jan-2026"
//   missing    → falls back to whichever end is set
function fmtDateRange(startIso, endIso) {
  if (!startIso && !endIso) return '';
  if (!startIso) return fmtDate(endIso);
  if (!endIso)   return fmtDate(startIso);
  var s = String(startIso).split('T')[0].split('-');
  var e = String(endIso).split('T')[0].split('-');
  if (s.length !== 3 || e.length !== 3) return fmtDate(startIso) + ' → ' + fmtDate(endIso);
  if (s[0] === e[0]) {
    var months = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    var sm = parseInt(s[1], 10);
    var startShort = s[2] + '-' + (sm>=1 && sm<=12 ? months[sm-1] : s[1]);
    return startShort + ' → ' + fmtDate(endIso);
  }
  return fmtDate(startIso) + ' → ' + fmtDate(endIso);
}
function cap(s){return s?s.charAt(0).toUpperCase()+s.slice(1):'';}
function statusIcon(s){
  if (s==='approved') return '✅';
  if (s==='rejected') return '❌';
  if (s==='cancelled') return '🚫';
  if (s==='needs_review') return '💬';
  return '🟡';
}
function esc2(s){return (s||'').replace(/'/g,"\\'").replace(/"/g,'&quot;');}

// v197: the date and time on the office clock - UAE for UAE staff, KSA for
// KSA staff - NOT the browser's clock. A browser can report a timezone other
// than where the person is (privacy modes and remote desktops commonly say
// UTC), which showed 07:07 when it was 11:07 in Dubai. UAE (UTC+4) and KSA
// (UTC+3) keep no daylight saving, so a fixed IANA zone is exact.
function officeClock() {
  var ksa = (typeof KSA_EMP !== 'undefined' && typeof currentUser !== 'undefined' && KSA_EMP.indexOf(currentUser) !== -1);
  var tz = ksa ? 'Asia/Riyadh' : 'Asia/Dubai';
  var d = new Date();
  try {
    var parts = {};
    new Intl.DateTimeFormat('en-GB', {
      timeZone: tz, weekday: 'long', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
    }).formatToParts(d).forEach(function(p){ parts[p.type] = p.value; });
    return { iso: parts.year + '-' + parts.month + '-' + parts.day, weekday: parts.weekday,
             time: parts.hour + ':' + parts.minute, region: ksa ? 'KSA' : 'UAE' };
  } catch (e) {
    // Very old browser without timezone support: fall back to its own clock.
    return { iso: d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'),
             weekday: ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][d.getDay()],
             time: String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'), region: '' };
  }
}

// v195: "Tuesday, 13-Oct-2026". Shown on screens whose figures are relative
// to today (AMC days-remaining, revenue collected so far).
function fmtTodayLong() {
  var c = officeClock();
  return c.weekday + ', ' + fmtDate(c.iso);
}

// v196: plus the 24-hour time and whose clock it is:
// "Wednesday, 14-Oct-2026 · 11:07 UAE".
function fmtNowLong() {
  var c = officeClock();
  return c.weekday + ', ' + fmtDate(c.iso) + ' · ' + c.time + (c.region ? ' ' + c.region : '');
}

// v196: any element marked data-live-now shows fmtNowLong() and keeps
// ticking - one shared timer, so screens that render a stamp just add the
// attribute and call startLiveNow(). Also rolls the date over at midnight.
var _liveNowTimer = null;
function refreshLiveNow() {
  var els = document.querySelectorAll('[data-live-now]');
  if (!els.length) return;
  var txt = fmtNowLong();
  for (var i = 0; i < els.length; i++) if (els[i].textContent !== txt) els[i].textContent = txt;
}
function startLiveNow() {
  refreshLiveNow();
  if (!_liveNowTimer) _liveNowTimer = setInterval(refreshLiveNow, 10000);
}

// Render the band badge(s) for an OT session row. Stored band is one of the
// five enum values (Eve / Early / Mid / Wknd / Day), but a session that
// covers BOTH morning Early OT and evening Eve OT is stored as 'Eve' for
// schema simplicity — calcOT() picks Eve as the umbrella label and credits
// both portions correctly. Recompute morningOT/eveningOT here so mixed
// sessions render as TWO badges (Early + Eve) instead of hiding the morning
// part behind a single Eve label. Stored .credited_hours is unaffected.
function bandBadge(s) {
  if (!s) return '';
  var b = s.band || '';
  // v172: a leave-day session is stored with band 'Wknd' because it follows
  // weekend rules, which reads as wrong next to a Tuesday. Label it for what
  // it is instead — the credit maths is identical either way.
  if (s.on_leave) {
    // v193: the same flag covers a public holiday; name it for what it was.
    var dayType = (typeof isOnLeave === 'function') ? isOnLeave(s.employee || '', s.ot_date) : '';
    return '<span class="badge badge-Wknd">' + (dayType === 'holiday' ? 'Holiday' : 'On leave') + '</span>';
  }
  if (b !== 'Eve') return '<span class="badge badge-'+b+'">'+b+'</span>';
  if (!s.start_time || !s.end_time) return '<span class="badge badge-Eve">Eve</span>';
  var emp = s.employee || '';
  var t = (typeof getOTThresholds === 'function') ? getOTThresholds(emp) : { eveStart: 18.5, morningBlock: 7.5 };
  var sp = String(s.start_time).split(':').map(Number);
  var ep = String(s.end_time).split(':').map(Number);
  var sf = sp[0] + (sp[1]||0)/60;
  var ef = ep[0] + (ep[1]||0)/60;
  if (ef <= sf) return '<span class="badge badge-Eve">Eve</span>';
  var morningOT = (sf < t.morningBlock) ? Math.max(0, Math.min(ef, t.morningBlock) - sf) : 0;
  var eveningOT = (ef > t.eveStart)     ? Math.max(0, ef - Math.max(sf, t.eveStart))     : 0;
  if (morningOT > 0 && eveningOT > 0) {
    return '<span class="badge badge-Early">Early</span> <span class="badge badge-Eve">Eve</span>';
  }
  return '<span class="badge badge-Eve">Eve</span>';
}

// Paginate through a Supabase query in chunks of 1000 to work around the
// platform's server-side row cap. Pass a function that builds a fresh query
// (with filters/orders applied) — we append .range() per page and concat.
async function fetchAllRows(buildQuery) {
  var pageSize = 1000;
  var page = 0;
  var all = [];
  while (true) {
    var res = await buildQuery().range(page * pageSize, (page + 1) * pageSize - 1);
    if (res.error) return res;
    var rows = res.data || [];
    all = all.concat(rows);
    if (rows.length < pageSize) break;
    page++;
    if (page > 100) { console.warn('fetchAllRows: 100k-row safety cap hit'); break; }
  }
  return { data: all, error: null };
}

// Wrap a Supabase-style promise (resolves to {data, error, count}) with a
// timeout. If the network call doesn't return in `ms` milliseconds, resolve
// with the supplied fallback so the caller can still render something
// instead of hanging indefinitely. Logs to console so we can spot which
// query is slow.
function withTimeout(promise, ms, fallback, label) {
  return new Promise(function(resolve) {
    var done = false;
    var timer = setTimeout(function(){
      if (done) return;
      done = true;
      if (label) console.warn('Query timeout (' + ms + 'ms):', label);
      resolve(fallback);
    }, ms);
    Promise.resolve(promise).then(function(v){
      if (done) return; done = true; clearTimeout(timer); resolve(v);
    }).catch(function(err){
      if (done) return; done = true; clearTimeout(timer);
      if (label) console.warn('Query failed:', label, err);
      resolve(fallback);
    });
  });
}

// Reusable multi-select dropdown. Wrap an empty <div class="ms" id="..."></div>
// then call msInit(id, items, onChange). items is [{value,label}]; the chosen
// values are stored on the element as a Set. Read via msGetValues(id), reset
// via msSetValues(id, values). A global click handler closes any open ms when
// the user clicks outside of it.
function msInit(id, items, onChange) {
  var el = document.getElementById(id);
  if (!el) return;
  el.classList.add('ms');
  el.innerHTML = '<button class="ms-btn" type="button">'+
      '<span class="ms-label">All</span>'+
      '<span class="ms-caret">▾</span>'+
    '</button>'+
    '<div class="ms-pop">'+
      '<div class="ms-pop-head">'+
        '<input class="ms-search" placeholder="Search...">'+
        '<button class="ms-clear" type="button">Clear</button>'+
      '</div>'+
      '<div class="ms-list"></div>'+
    '</div>';
  el._items = items || [];
  if (!el._selected) el._selected = new Set();
  // Drop selections that are no longer in the items list (e.g. after a data
  // refresh removes a partner from the universe of values).
  var validValues = new Set(el._items.map(function(i){return i.value;}));
  Array.from(el._selected).forEach(function(v){ if (!validValues.has(v)) el._selected.delete(v); });
  el._onChange = onChange;

  el.querySelector('.ms-btn').addEventListener('click', function(e){
    e.stopPropagation();
    var wasOpen = el.classList.contains('open');
    document.querySelectorAll('.ms.open').forEach(function(o){ o.classList.remove('open'); });
    if (!wasOpen) el.classList.add('open');
  });
  el.querySelector('.ms-search').addEventListener('input', function(){ msRenderList(el); });
  el.querySelector('.ms-search').addEventListener('click', function(e){ e.stopPropagation(); });
  el.querySelector('.ms-clear').addEventListener('click', function(e){
    e.stopPropagation();
    el._selected.clear();
    msRenderList(el);
    msUpdateLabel(el);
    if (el._onChange) el._onChange();
  });
  msRenderList(el);
  msUpdateLabel(el);
}

function msRenderList(el) {
  var search = ((el.querySelector('.ms-search')||{}).value||'').toLowerCase();
  var list = el.querySelector('.ms-list');
  var filtered = el._items.filter(function(it){
    return !search || (String(it.label||'').toLowerCase().indexOf(search) !== -1);
  });
  if (!filtered.length) { list.innerHTML = '<div class="ms-empty">No matches</div>'; return; }
  list.innerHTML = filtered.map(function(it){
    var checked = el._selected.has(it.value) ? 'checked' : '';
    var v = String(it.value).replace(/"/g,'&quot;');
    return '<label class="ms-opt"><input type="checkbox" '+checked+' value="'+v+'"> <span>'+esc2(it.label)+'</span></label>';
  }).join('');
  list.querySelectorAll('input[type="checkbox"]').forEach(function(cb){
    cb.addEventListener('change', function(){
      if (cb.checked) el._selected.add(cb.value);
      else            el._selected.delete(cb.value);
      msUpdateLabel(el);
      if (el._onChange) el._onChange();
    });
  });
}

function msUpdateLabel(el) {
  var label = el.querySelector('.ms-label');
  var n = el._selected.size;
  if (n === 0)      label.textContent = 'All';
  else if (n === 1) label.textContent = Array.from(el._selected)[0];
  else              label.textContent = n + ' selected';
}

function msGetValues(id) {
  var el = document.getElementById(id);
  return (el && el._selected) ? Array.from(el._selected) : [];
}

function msSetValues(id, values) {
  var el = document.getElementById(id);
  if (!el) return;
  el._selected = new Set(values || []);
  if (el.querySelector('.ms-list')) msRenderList(el);
  if (el.querySelector('.ms-label')) msUpdateLabel(el);
}

// Close any open multi-select when the user clicks outside it.
document.addEventListener('click', function(e){
  document.querySelectorAll('.ms.open').forEach(function(el){
    if (!el.contains(e.target)) el.classList.remove('open');
  });
});

// Attach a synced horizontal scrollbar above a .table-wrap so users don't
// have to scroll to the bottom of a long table to find the native scrollbar.
// No-op when the inner table fits without overflow.
function attachTopScroll(wrap) {
  if (!wrap) return;
  var inner = wrap.querySelector('table');
  if (!inner) return;
  var sw = inner.scrollWidth;
  var cw = wrap.clientWidth;

  // Existing top mirror? Resize its spacer (e.g. after a re-render or filter).
  var prev = wrap.previousElementSibling;
  if (prev && prev.classList && prev.classList.contains('table-wrap-top-scroll')) {
    if (sw <= cw + 4) { prev.parentNode.removeChild(prev); return; }
    if (prev.firstElementChild) prev.firstElementChild.style.width = sw + 'px';
    return;
  }

  // Only add when the table actually overflows
  if (sw <= cw + 4) return;

  var top = document.createElement('div');
  top.className = 'table-wrap-top-scroll';
  var spacer = document.createElement('div');
  spacer.className = 'table-wrap-top-scroll-spacer';
  spacer.style.width = sw + 'px';
  top.appendChild(spacer);
  wrap.parentNode.insertBefore(top, wrap);

  // Two-way sync with re-entrancy guard
  var lock = false;
  top.addEventListener('scroll', function(){
    if (lock) return; lock = true;
    wrap.scrollLeft = top.scrollLeft;
    requestAnimationFrame(function(){ lock = false; });
  });
  wrap.addEventListener('scroll', function(){
    if (lock) return; lock = true;
    top.scrollLeft = wrap.scrollLeft;
    requestAnimationFrame(function(){ lock = false; });
  });
}




// ── ARCHIVED ITEM READ-ONLY MODAL HELPERS (v72) ───────────────────
// Soft-deleted (archived) AMC contracts, engagements, and PS deals
// shouldn't be edited via their normal modals. When openXxx is called
// on an archived row (rare — happens via direct URL, stale tab, or a
// cross-link from somewhere outside the Archived view), these helpers
// inject a banner and toggle .modal-readonly so inputs sink to
// pointer-events:none + dimmed. Save buttons hide.
function setModalArchivedBanner(modalEl, itemLabel) {
  if (!modalEl) return;
  var existing = modalEl.querySelector('.modal-archived-banner');
  if (existing) existing.remove();
  modalEl.classList.toggle('modal-readonly', !!itemLabel);
  // Hide every primary save button inside the modal-actions row.
  var actions = modalEl.querySelectorAll('.modal-actions .btn-primary');
  actions.forEach(function(b){ b.style.display = itemLabel ? 'none' : ''; });
  if (!itemLabel) return;
  var banner = document.createElement('div');
  banner.className = 'modal-archived-banner';
  banner.innerHTML = '⚠️ This ' + esc2(itemLabel) + ' is archived. Restore it from the Archived view to edit.';
  // Insert right after the modal-title so it sits at the top of the
  // visible content area below the gradient header.
  var title = modalEl.querySelector('.modal-title');
  if (title) title.insertAdjacentElement('afterend', banner);
  else modalEl.insertBefore(banner, modalEl.firstChild);
}

// == LONG UNDERSCORE NAMES (v216) =================================
// A name typed as ONE_VERY_LONG_UNDERSCORE_WORD gives the browser nowhere to
// break the line, so it spills out of its card or stretches a table column.
// Wherever such text appears on screen, add a <wbr> (an invisible "you may
// break here") after each underscore. The characters do not change, so search,
// copy and paste, and exports behave exactly as before. One central watcher
// instead of editing every list that shows an engagement or project name.
var LONG_NAME_RE = /[^\s]{23,}/;
function wrapLongNames(root) {
  if (!root || !root.ownerDocument) return;
  var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  var found = [], n;
  while ((n = walker.nextNode())) {
    // "an underscore followed by more text" - already-split pieces end in "_"
    // and are skipped, so a node is never processed twice.
    if (/_[^\s_]/.test(n.nodeValue) && LONG_NAME_RE.test(n.nodeValue)) found.push(n);
  }
  found.forEach(function(t){
    var p = t.parentNode;
    if (!p || /^(SCRIPT|STYLE|TEXTAREA|OPTION|TITLE)$/.test(p.nodeName) || (p.closest && p.closest('svg, [contenteditable]'))) return;
    // A line meant to stay on one line (cut off with "...") must stay that way:
    // Chrome honours <wbr> even under white-space:nowrap.
    var ws = getComputedStyle(p);
    if (ws.textOverflow === 'ellipsis' || (ws.whiteSpace === 'nowrap' && ws.overflow === 'hidden')) return;
    var frag = document.createDocumentFragment();
    var parts = t.nodeValue.split(/(?<=_)(?=[^_\s])/);
    parts.forEach(function(part, i){
      if (i) frag.appendChild(document.createElement('wbr'));
      frag.appendChild(document.createTextNode(part));
    });
    p.replaceChild(frag, t);
  });
}
if (typeof MutationObserver !== 'undefined' && document.body) {
  new MutationObserver(function(muts){
    muts.forEach(function(m){
      m.addedNodes.forEach(function(nd){
        if (nd.nodeType === 1) wrapLongNames(nd);
        else if (nd.nodeType === 3 && nd.parentNode) wrapLongNames(nd.parentNode);
      });
    });
  }).observe(document.body, { childList: true, subtree: true });
  wrapLongNames(document.body);
}

