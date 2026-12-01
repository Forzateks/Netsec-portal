// == LAB MAP ICONS (v224) ==========================================
// Own drawings of generic equipment. Vendor logos are trademarks and are not used.

// One material library per drawing. Paint references are inherited so a cloned
// instrument can move between the map and the independently mounted panel.
function labIconDefs(svg, scope) {
  if (svg.querySelector('defs.lab-art-materials')) return;
  var defs = _labSvg('defs', {class: 'lab-art-materials'});
  svg.appendChild(defs);
  function gradient(name, coords, stops) {
    var id = 'lab-art-' + scope + '-' + name;
    var gradient = _labSvg(coords.r ? 'radialGradient' : 'linearGradient', coords);
    gradient.id = id;
    stops.forEach(function(stop) {
      gradient.appendChild(_labSvg('stop', {offset: stop[0], 'stop-color': 'var(--lab-art-' + stop[1] + ')'}));
    });
    defs.appendChild(gradient);
    svg.style.setProperty('--lab-art-' + name, 'url(#' + id + ')');
  }
  gradient('metal', {x2: '.82', y2: '1'}, [[0, 'light'], [.42, 'silver'], [1, 'alloy']]);
  gradient('fascia', {x2: '0', y2: '1'}, [[0, 'slate'], [1, 'carbon']]);
  gradient('barrel', {x2: '1', y2: '0'}, [[0, 'slate'], [.27, 'silver'], [.61, 'alloy'], [1, 'graphite']]);
  gradient('glass', {x2: '.85', y2: '1'}, [[0, 'slate'], [.52, 'graphite'], [1, 'carbon']]);
  gradient('pearl', {cx: '.31', cy: '.23', r: '.85'}, [[0, 'light'], [.5, 'silver'], [1, 'alloy']]);
}

var labIconArt = (function() {
  function paint(name) { return name === 'none' ? name : 'var(--lab-art-' + name + ')'; }
  function part(parent, tag, attrs, material, edge) {
    attrs.fill = paint(material);
    if (edge) attrs.stroke = paint(edge);
    var el = _labSvg(tag, attrs);
    parent.appendChild(el);
    return el;
  }
  function face(g, d, material, edge) {
    return part(g, 'path', {d: d}, material, edge);
  }
  function line(g, d, ink, width) {
    return part(g, 'path', {d: d, 'stroke-width': width}, 'none', ink);
  }
  function rect(g, x, y, width, height, rx, material, edge) {
    return part(g, 'rect', {x: x, y: y, width: width, height: height, rx: rx}, material, edge);
  }
  function oval(g, cx, cy, rx, ry, material, edge) {
    return part(g, 'ellipse', {cx: cx, cy: cy, rx: rx, ry: ry}, material, edge);
  }
  function working(el) { el.setAttribute('class', 'lab-art-act'); return el; }
  function group(g, transform) {
    var layer = _labSvg('g', transform ? {transform: transform} : {});
    g.appendChild(layer);
    return layer;
  }
  function foot(g, x, y, width) {
    oval(g, x, y, width, 2, 'shadow');
  }

  var drawings = {
    pc: function(g) {
      foot(g, 24, 42, 15);
      face(g, 'M20 29h8l1 9h-10z', 'barrel', 'slate');
      face(g, 'M19 37h10l6 3v2H13v-2z', 'metal', 'slate');
      rect(g, 3, 6, 42, 27, 3, 'metal', 'slate');
      rect(g, 5.2, 8, 37.6, 21.5, 1.6, 'glass');
      face(g, 'M7 9h17L10 27H7z', 'reflection');
      line(g, 'M10 13l3 2-3 2m6 0h5', 'silver', 1.5);
      working(line(g, 'M8 22h32', 'blue', 2));
      oval(g, 24, 31, .9, .9, 'graphite');
    },
    router: function(g) {
      foot(g, 24, 38.5, 19);
      face(g, 'M3 18a21 9 0 0 1 42 0v12a21 9 0 0 1-42 0z', 'barrel', 'graphite');
      face(g, 'M3 25c7 11 35 11 42 0v4c-7 11-35 11-42 0z', 'fascia');
      oval(g, 24, 18, 21, 9.5, 'metal', 'slate');
      // Turn the arrows in their own plane, then project onto the elliptical lid.
      var dial = group(g, 'translate(24 18) scale(1 .49)');
      working(face(dial, 'M-2-4v-7h-3l5-5 5 5H2v7z M4-2h7v-3l5 5-5 5V2H4z M2 4v7h3l-5 5-5-5h3V4z M-4 2h-7v3l-5-5 5-5v3h7z', 'graphite'));
      line(g, 'M10 32l4 1', 'blue', 2);
    },
    // The team's own diagram symbol for an SD-WAN appliance.
    sdwan: function(g) {
      var flat = function(x, y, w, h, fill, stroke) {
        var r = _labSvg('rect', {x: x, y: y, width: w, height: h, fill: fill});
        if (stroke) { r.setAttribute('stroke', stroke); r.setAttribute('stroke-width', '1.1'); }
        g.appendChild(r);
      };
      flat(5, 10, 42, 32, 'var(--lab-art-shadow)');
      flat(3, 8, 42, 32, '#fff', '#26282a');
      var tri = _labSvg('path', {d: 'M24 13.5 35.5 33h-23z', fill: '#ed7d31', stroke: '#26282a', 'stroke-width': '.8'});
      g.appendChild(working(tri));
    },
    switch: function(g) {
      foot(g, 24, 34.5, 21);
      face(g, 'M2 21l7-9h32l5 9v12H2z', 'metal', 'slate');
      rect(g, 2, 21, 44, 12, 1.8, 'fascia', 'graphite');
      line(g, 'M5 22h38', 'alloy', 1);
      face(g, 'M5 25h6v5H5zm8 0h6v5h-6zm8 0h6v5h-6zm8 0h6v5h-6z', 'carbon', 'alloy');
      line(g, 'M7 26h2m6 0h2m6 0h2m6 0h2', 'alloy', 1);
      line(g, 'M38 25h4m-4 3h4', 'blue', 1.8);
      working(line(g, 'M6 23.4h2m14 0h2', 'blue', 1.8));
      line(g, 'M30 15h8m-9 2h10', 'alloy', 1.3);
    },
    firewall: function(g) {
      foot(g, 24, 40.5, 19);
      face(g, 'M4 14l7-5h33v25l-6 6H4z', 'metal', 'graphite');
      face(g, 'M38 14l6-5v25l-6 6z', 'fascia', 'slate');
      rect(g, 4, 14, 34, 25, 1, 'metal', 'slate');
      line(g, 'M5 22h32M5 31h32M18 15v7m-7 0v9m17-9v9m-10 0v7', 'graphite', 2);
      line(g, 'M6 15h29M6 24h3m4 0h13m4 0h6', 'light', .9);
      working(rect(g, 13, 24, 13, 5, 1, 'blue'));
      line(g, 'M40 20l2-2m-2 6 2-2m-2 6 2-2', 'alloy', 1);
    },
    lb: function(g) {
      foot(g, 24, 40, 18);
      // A machined distribution manifold with a single inlet and three outlets.
      face(g, 'M7 18l7-4 15-8 8 2v29l-5 4-18-9-7-2z', 'fascia', 'graphite');
      face(g, 'M7 18l7-2L31 8l3 1v28l-3 1-17-8-7-2z', 'metal', 'slate');
      rect(g, 2, 19, 9, 10, 2, 'fascia', 'slate');
      [9, 21, 33].forEach(function(y) {
        rect(g, 31, y, 13, 7, 1.5, 'fascia', 'slate');
      });
      line(g, 'M9 24h9q2 0 4-3l4-6q2-3 5-3m-13 12h13m-13 0q2 0 4 3l4 6q2 3 5 3', 'graphite', 2.4);
      working(line(g, 'M36 12h5m-5 12h5m-5 12h5', 'blue', 2.6));
    },
    cloud: function(g) {
      foot(g, 24, 40, 16);
      var body = working(group(g));
      face(body, 'M12 37a10 10 0 0 1-3-19 14 14 0 0 1 27-3 11 11 0 0 1 0 22z', 'barrel', 'slate');
      face(body, 'M12 33a8 8 0 0 1-1-16 12 12 0 0 1 24-2 9 9 0 1 1 1 18z', 'pearl', 'slate');
      line(body, 'M14 16q2-7 9-7', 'light', 2.2);
      line(body, 'M27 30h7q4 0 6-3', 'blue', 2.1);
    },
    globe: function(g) {
      foot(g, 24, 44, 10);
      face(g, 'M20 36h7v4l7 2v2H15v-2l5-2z', 'fascia', 'slate');
      line(g, 'M34 5c16 13 7 34-10 34', 'slate', 3.8);
      oval(g, 22, 21, 16.5, 16.5, 'pearl', 'slate');
      var grid = group(g, 'rotate(-16 22 21)');
      oval(grid, 22, 21, 7, 16, 'none', 'slate').setAttribute('stroke-width', '1.45');
      line(grid, 'M6 21q16 7 32 0M9 12q13 5 26 0m-26 18q13 5 26 0', 'slate', 1.4);
      working(oval(grid, 20, 24.4, 2.6, 2.6, 'blue', 'light'));
    },
    web: function(g) {
      foot(g, 24, 41, 19);
      face(g, 'M4 32l5-6h31l5 6-3 8H6z', 'metal', 'slate');
      face(g, 'M4 32h41l-3 8H6z', 'fascia', 'graphite');
      line(g, 'M10 36h14m8 0h5', 'alloy', 1.7);
      rect(g, 7, 6, 33, 26, 2.7, 'metal', 'slate');
      rect(g, 9, 12, 29, 18, 1, 'glass');
      line(g, 'M11 9h1m3 0h1', 'graphite', 1.6);
      line(g, 'M18 17l-4 4 4 4m6-8 4 4-4 4', 'light', 2);
      working(line(g, 'M29 26h5', 'blue', 2.5));
    },
    server: function(g) {
      foot(g, 24, 43, 16);
      face(g, 'M8 10l8-7h24v34l-7 6H8z', 'metal', 'slate');
      face(g, 'M33 10l7-7v34l-7 6z', 'barrel', 'slate');
      rect(g, 8, 10, 25, 32.5, 1.3, 'fascia', 'graphite');
      [13, 22, 31].forEach(function(y) {
        rect(g, 10.5, y, 20, 7, 1, 'carbon', 'alloy');
      });
      line(g, 'M13 16.5h8m-8 9h8m-8 9h8', 'silver', 1.7);
      working(line(g, 'M26 16.5h2', 'blue', 2.4));
      line(g, 'M26 25.5h2m-2 9h2', 'alloy', 1.5);
    },
    windows: function(g) {
      // Pedestal workstation, with a side intake and a vertical power rail.
      foot(g, 24, 43, 15);
      face(g, 'M7 10l17-7 16 5v32l-17 5-16-5z', 'metal', 'slate');
      face(g, 'M7 10l16 4v31L7 40z', 'fascia', 'graphite');
      face(g, 'M23 14l17-6v32l-17 5z', 'metal', 'slate');
      line(g, 'M10 15l10 2m-10 2 10 2', 'alloy', 1.4);
      oval(g, 31.4, 25, 5.7, 8, 'fascia', 'slate');
      line(g, 'M28 24l7-3m-8 7 8-3m-6 6 5-2', 'alloy', 1.2);
      line(g, 'M12 27v9', 'carbon', 3.8);
      working(line(g, 'M12 28v7', 'blue', 2.5));
    },
    monitoring: function(g) {
      foot(g, 24, 39, 18);
      face(g, 'M13 13V9q0-4 4-4h14q4 0 4 4v4h-3V9q0-1-2-1H18q-2 0-2 1v4z', 'fascia', 'slate');
      rect(g, 3, 12, 42, 26, 4, 'metal', 'slate');
      rect(g, 6, 15, 27, 19, 2, 'glass', 'graphite');
      line(g, 'M8 25h5l3-6 4 12 4-8 2 2h5', 'blue', 2);
      working(oval(g, 29, 25, 1.6, 1.6, 'light'));
      oval(g, 38.5, 20, 3.2, 3.2, 'fascia', 'slate');
      line(g, 'M38.5 20l1-1.5', 'silver', 1);
      line(g, 'M37 28h3m-3 3h3', 'graphite', 1.5);
    },
    controller: function(g) {
      foot(g, 24, 39, 19);
      face(g, 'M3 31l8-20h28l6 20v7H3z', 'fascia', 'graphite');
      face(g, 'M3 31l8-21h28l6 21z', 'metal', 'slate');
      line(g, 'M15 15l-4 12m13-12v12m9-12 4 12', 'graphite', 2.6);
      face(g, 'M10 20h7l-1 4H9zm21-4h6l1 4h-6z', 'fascia', 'slate');
      working(rect(g, 20, 21, 8, 4.5, 1, 'blue', 'graphite'));
      line(g, 'M7 34.5h7m20 0h6', 'alloy', 1.5);
    },
    hypervisor: function(g) {
      foot(g, 24, 44, 15);
      face(g, 'M4 29l19-8 21 7v6l-20 10-20-9z', 'fascia', 'graphite');
      face(g, 'M4 29l19-9 21 8-20 10z', 'metal', 'slate');
      line(g, 'M8 34l6 2.7', 'blue', 1.9);
      face(g, 'M6 20l17-8 19 7v4l-18 9-18-8z', 'barrel', 'slate');
      face(g, 'M6 20l17-8 19 7-18 9z', 'metal', 'slate');
      var board = working(group(g));
      face(board, 'M7 12l16-8 18 7v3l-17 9-17-8z', 'fascia', 'slate');
      face(board, 'M7 12l16-8 18 7-17 9z', 'metal', 'slate');
      face(board, 'M17 12l6-3 7 2.5-6.5 3.5z', 'graphite');
    },
    storage: function(g) {
      foot(g, 24, 42, 15);
      face(g, 'M7 12h34v22c0 11-34 11-34 0z', 'barrel', 'graphite');
      face(g, 'M7 18c4 8 30 8 34 0v3c-4 8-30 8-34 0zm0 10c4 8 30 8 34 0v3c-4 8-30 8-34 0z', 'fascia');
      oval(g, 24, 12, 17, 7.3, 'metal', 'slate');
      oval(g, 24, 12, 8.5, 3.4, 'none', 'alloy');
      oval(g, 24, 12, 2.6, 1.25, 'slate');
      working(line(g, 'M12 21q3 1.8 7 2.1', 'blue', 2.5));
    },
    device: function(g) {
      foot(g, 24, 38, 19);
      face(g, 'M3 19l7-9h29l6 9-3 16H6z', 'metal', 'slate');
      rect(g, 4, 18, 40, 17, 3, 'fascia', 'graphite');
      face(g, 'M3 17h5l2 19H4zm37 0h5l-1 19h-6z', 'slate', 'graphite');
      oval(g, 15, 26.5, 4.5, 4.5, 'metal', 'slate');
      oval(g, 15, 26.5, 2.1, 2.1, 'carbon');
      oval(g, 25, 26.5, 4.5, 4.5, 'metal', 'slate');
      oval(g, 25, 26.5, 2.1, 2.1, 'carbon');
      rect(g, 31, 21, 5, 11, 1, 'carbon');
      working(line(g, 'M32.5 24h2m-2 3h2m-2 3h2', 'blue', 1.6));
      line(g, 'M14 13h13m-14 2h13', 'alloy', 1.3);
    }
  };

  // Store only the sixteen unmounted masters. Timings belong to the clone.
  var masters = Object.create(null);
  return function labIconArt(key, deviceId) {
    if (!Object.prototype.hasOwnProperty.call(drawings, key)) key = 'device';
    if (!masters[key]) {
      var art = _labSvg('g', {class: 'lab-art lab-art-' + key, 'aria-hidden': 'true',
        'pointer-events': 'none', 'stroke-width': .9, 'stroke-linecap': 'round', 'stroke-linejoin': 'round'});
      drawings[key](art);
      masters[key] = art;
    }
    var icon = masters[key].cloneNode(true);
    var id = String(deviceId), hash = 0;
    for (var i = 0; i < id.length; i++) hash = (Math.imul(hash, 31) + id.charCodeAt(i)) | 0;
    // An odd stride separates consecutive IDs on a shared quarter-second grid.
    icon.style.setProperty('--lab-art-delay', -((hash * 13) & 31) * 250 + 'ms');
    return icon;
  };
})();

// One document listener for every render, with no references to device nodes.
function _labArtVisibility() {
  document.documentElement.classList.toggle('lab-art-page-hidden', document.hidden);
}
document.addEventListener('visibilitychange', _labArtVisibility);
_labArtVisibility();
