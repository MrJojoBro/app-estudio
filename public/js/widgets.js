/* Simuladores y utilidades de las guías (extraídos de la guía de PSP Tema 1).
   Expone window.Guia.preparar(raiz): botones Copiar + widgets [data-widget]. */
(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var NUM = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 2 });
  var NUM1 = new Intl.NumberFormat('es-ES', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  var NUM2 = new Intl.NumberFormat('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  /* Crea elementos: h('div', {class: 'x', onclick: fn}, 'texto', otroNodo) */
  function h(tag, attrs) {
    var el = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        var v = attrs[k];
        if (v == null || v === false) return;
        if (k.indexOf('on') === 0 && typeof v === 'function') el.addEventListener(k.slice(2), v);
        else if (k === 'html') el.innerHTML = v;
        else el.setAttribute(k, v === true ? '' : v);
      });
    }
    for (var i = 2; i < arguments.length; i++) anadir(el, arguments[i]);
    return el;
  }
  function anadir(el, c) {
    if (c == null || c === false) return;
    if (Array.isArray(c)) { c.forEach(function (x) { anadir(el, x); }); return; }
    el.appendChild(typeof c === 'string' || typeof c === 'number' ? document.createTextNode(String(c)) : c);
  }
  var SVGNS = 'http://www.w3.org/2000/svg';
  function s(tag, attrs, texto) {
    var el = document.createElementNS(SVGNS, tag);
    if (attrs) Object.keys(attrs).forEach(function (k) { if (attrs[k] != null) el.setAttribute(k, attrs[k]); });
    if (texto != null) el.textContent = texto;
    return el;
  }
  function escapar(t) { return String(t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function sinTildes(t) { return t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }
  function ponerBotonesCopiar(raiz) {
    $$('figure.codigo, pre.terminal', raiz).forEach(function (bloque) {
      if ($('.copiar', bloque)) return;
      var codigo = bloque.tagName === 'PRE' ? $('code', bloque) || bloque : $('pre code', bloque) || $('pre', bloque);
      if (!codigo) return;
      var boton = h('button', { type: 'button', class: 'copiar', 'aria-label': 'Copiar el código' }, 'Copiar');
      boton.addEventListener('click', function () {
        var texto = codigo.textContent;
        var hecho = function () { boton.textContent = 'Copiado'; setTimeout(function () { boton.textContent = 'Copiar'; }, 1600); };
        var seleccionar = function () {
          try { var r = document.createRange(); r.selectNodeContents(codigo); var sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r); boton.textContent = 'Pulsa Ctrl+C'; } catch (e) { /* nada */ }
        };
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(texto).then(hecho, seleccionar);
          else seleccionar();
        } catch (e) { seleccionar(); }
      });
      bloque.appendChild(boton);
    });
  }
  function copiarTexto(texto, boton, etiqueta) {
    var hecho = function () { boton.textContent = 'Copiado'; setTimeout(function () { boton.textContent = etiqueta; }, 1600); };
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(texto).then(hecho, function () { boton.textContent = 'No se pudo copiar'; });
    } catch (e) { boton.textContent = 'No se pudo copiar'; }
  }

  /* ================================================================
     Gráfico de líneas reutilizable (con cruceta y tooltip)
     ================================================================ */
  function ticksBonitos(min, max, cuantos) {
    if (max <= min) max = min + 1;
    var paso = (max - min) / Math.max(1, cuantos);
    var mag = Math.pow(10, Math.floor(Math.log10(paso)));
    var norm = paso / mag;
    paso = (norm >= 5 ? 10 : norm >= 2 ? 5 : norm >= 1 ? 2 : 1) * mag;
    if (norm < 1.5) paso = mag; else if (norm < 3) paso = 2 * mag; else if (norm < 7) paso = 5 * mag; else paso = 10 * mag;
    var ticks = [];
    for (var v = Math.ceil(min / paso) * paso; v <= max + paso * 1e-9; v += paso) ticks.push(+v.toFixed(10));
    return ticks;
  }

  function graficoLineas(contenedor, o) {
    var W = o.ancho || 640, H = o.alto || 300;
    var m = { i: 54, d: o.etiquetasDirectas === false ? 16 : 118, s: 14, a: 44 };
    var xs = [], ys = [];
    o.series.forEach(function (se) { se.puntos.forEach(function (p) { xs.push(p[0]); ys.push(p[1]); }); });
    var xMin = o.xMin != null ? o.xMin : Math.min.apply(null, xs), xMax = o.xMax != null ? o.xMax : Math.max.apply(null, xs);
    var yMin = o.yMin != null ? o.yMin : 0, yMax = o.yMax != null ? o.yMax : Math.max.apply(null, ys) * 1.08;
    var ty = ticksBonitos(yMin, yMax, 5);
    if (o.yMax == null && ty.length > 1 && ty[ty.length - 1] < yMax) ty.push(+(ty[ty.length - 1] + (ty[1] - ty[0])).toFixed(10));
    yMax = Math.max(yMax, ty[ty.length - 1]);
    var tx = o.ticksX || ticksBonitos(xMin, xMax, 7);
    var X = function (v) { return m.i + (v - xMin) / (xMax - xMin || 1) * (W - m.i - m.d); };
    var Y = function (v) { return H - m.a - (v - yMin) / (yMax - yMin || 1) * (H - m.s - m.a); };
    var fx = o.formatoX || function (v) { return NUM.format(v); }, fy = o.formatoY || function (v) { return NUM.format(v); };

    var svg = s('svg', { viewBox: '0 0 ' + W + ' ' + H, class: 'w-svg', role: 'img', 'aria-label': o.titulo || 'Gráfico' });
    var idClip = 'clip' + Math.random().toString(36).slice(2, 8);
    var defs = s('defs');
    var cp = s('clipPath', { id: idClip });
    cp.appendChild(s('rect', { x: m.i, y: m.s - 4, width: W - m.i - m.d + 4, height: H - m.s - m.a + 8 }));
    defs.appendChild(cp); svg.appendChild(defs);
    // rejilla y ejes
    ty.forEach(function (v) {
      svg.appendChild(s('line', { x1: m.i, x2: W - m.d, y1: Y(v), y2: Y(v), style: 'stroke: var(--linea); stroke-width: 1' }));
      svg.appendChild(s('text', { x: m.i - 8, y: Y(v) + 4, 'text-anchor': 'end', style: 'fill: var(--tinta-tenue); font-size: 11px' }, fy(v)));
    });
    tx.forEach(function (v) {
      if (v < xMin || v > xMax) return;
      svg.appendChild(s('line', { x1: X(v), x2: X(v), y1: H - m.a, y2: H - m.a + 4, style: 'stroke: var(--linea-fuerte)' }));
      svg.appendChild(s('text', { x: X(v), y: H - m.a + 17, 'text-anchor': 'middle', style: 'fill: var(--tinta-tenue); font-size: 11px' }, fx(v)));
    });
    svg.appendChild(s('line', { x1: m.i, x2: W - m.d, y1: H - m.a, y2: H - m.a, style: 'stroke: var(--linea-fuerte); stroke-width: 1' }));
    if (o.ejeX) svg.appendChild(s('text', { x: (m.i + W - m.d) / 2, y: H - 6, 'text-anchor': 'middle', style: 'fill: var(--tinta-suave); font-size: 12px' }, o.ejeX));
    if (o.ejeY) svg.appendChild(s('text', { x: 12, y: m.s + (H - m.s - m.a) / 2, transform: 'rotate(-90 12 ' + (m.s + (H - m.s - m.a) / 2) + ')', 'text-anchor': 'middle', style: 'fill: var(--tinta-suave); font-size: 12px' }, o.ejeY));
    // marca vertical opcional
    if (o.marcaX != null) svg.appendChild(s('line', { x1: X(o.marcaX), x2: X(o.marcaX), y1: m.s, y2: H - m.a, style: 'stroke: var(--tinta-tenue); stroke-dasharray: 3 3' }));
    // series
    var capa = s('g', { 'clip-path': 'url(#' + idClip + ')' });
    o.series.forEach(function (se) {
      var d = se.puntos.map(function (p, i) { return (i ? 'L' : 'M') + X(p[0]).toFixed(1) + ' ' + Y(p[1]).toFixed(1); }).join(' ');
      capa.appendChild(s('path', { d: d, style: 'fill: none; stroke: ' + se.color + '; stroke-width: 2; stroke-linejoin: round; stroke-linecap: round' + (se.discontinua ? '; stroke-dasharray: 6 5' : '') }));
      if (se.puntos.length <= 24 && !se.sinPuntos) se.puntos.forEach(function (p) {
        capa.appendChild(s('circle', { cx: X(p[0]), cy: Y(p[1]), r: 4, style: 'fill: ' + se.color + '; stroke: var(--superficie); stroke-width: 2' }));
      });
    });
    if (o.resaltar) o.resaltar.forEach(function (r) {
      capa.appendChild(s('circle', { cx: X(r[0]), cy: Y(r[1]), r: 6, style: 'fill: ' + r[2] + '; stroke: var(--superficie); stroke-width: 2' }));
    });
    svg.appendChild(capa);
    // etiquetas directas al final de cada serie (máx. 4), separadas para que no choquen
    if (o.etiquetasDirectas !== false && o.series.length <= 4) {
      var etiq = o.series.map(function (se) {
        var visibles = se.puntos.filter(function (p) { return p[1] <= yMax && p[1] >= yMin; });
        var u = visibles[visibles.length - 1] || se.puntos[se.puntos.length - 1];
        return { y: Y(Math.min(Math.max(u[1], yMin), yMax)), x: X(u[0]), texto: se.nombre, color: se.color };
      }).sort(function (a, b) { return a.y - b.y; });
      for (var i = 1; i < etiq.length; i++) if (etiq[i].y - etiq[i - 1].y < 14) etiq[i].y = etiq[i - 1].y + 14;
      etiq.forEach(function (e) {
        svg.appendChild(s('line', { x1: e.x + 6, x2: e.x + 12, y1: e.y, y2: e.y, style: 'stroke: ' + e.color + '; stroke-width: 2' }));
        svg.appendChild(s('text', { x: e.x + 15, y: e.y + 4, style: 'fill: var(--tinta-suave); font-size: 11.5px' }, e.texto));
      });
    }
    // cruceta + tooltip
    var envoltorio = h('div', { class: 'w-grafico' });
    var tip = h('div', { class: 'w-tooltip', hidden: true });
    var cruz = s('line', { y1: m.s, y2: H - m.a, style: 'stroke: var(--tinta-tenue); stroke-width: 1; visibility: hidden' });
    svg.appendChild(cruz);
    var zona = s('rect', { x: m.i, y: m.s, width: W - m.i - m.d, height: H - m.s - m.a, style: 'fill: transparent' });
    svg.appendChild(zona);
    var todosX = xs.filter(function (v, i, a) { return a.indexOf(v) === i; }).sort(function (a, b) { return a - b; });
    function mover(ev) {
      var r = svg.getBoundingClientRect();
      var px = (ev.clientX - r.left) / r.width * W;
      var vx = xMin + (px - m.i) / (W - m.i - m.d) * (xMax - xMin);
      var cerca = todosX.reduce(function (a, b) { return Math.abs(b - vx) < Math.abs(a - vx) ? b : a; }, todosX[0]);
      cruz.setAttribute('x1', X(cerca)); cruz.setAttribute('x2', X(cerca)); cruz.style.visibility = 'visible';
      var filas = o.series.map(function (se) {
        var p = se.puntos.filter(function (q) { return q[0] === cerca; })[0];
        return p ? '<div><i style="background:' + se.color + '"></i>' + escapar(se.nombre) + ': <b>' + escapar(fy(p[1], true)) + '</b></div>' : '';
      }).join('');
      tip.innerHTML = '<div><b>' + escapar((o.nombreX || '') + fx(cerca)) + '</b></div>' + filas;
      tip.hidden = false;
      var izquierda = X(cerca) / W * r.width + 12;
      if (izquierda + 190 > r.width) izquierda = X(cerca) / W * r.width - 200;
      tip.style.left = Math.max(0, izquierda) + 'px';
      tip.style.top = '8px';
    }
    zona.addEventListener('pointermove', mover);
    zona.addEventListener('pointerleave', function () { tip.hidden = true; cruz.style.visibility = 'hidden'; });
    envoltorio.appendChild(svg);
    envoltorio.appendChild(tip);
    contenedor.appendChild(envoltorio);
    if (o.series.length >= 2) {
      contenedor.appendChild(h('ul', { class: 'w-leyenda' }, o.series.map(function (se) {
        return h('li', null, h('i', { style: 'background:' + se.color + (se.discontinua ? '; height: 0; border-top: 2px dashed ' + se.color : '') }), se.nombre);
      })));
    }
  }

  function marcoWidget(el, titulo, etiqueta) {
    el.innerHTML = '';
    el.appendChild(h('div', { class: 'w-cabecera' }, h('p', { class: 'w-titulo' }, titulo), etiqueta ? h('span', { class: 'w-etiqueta' }, etiqueta) : null));
    var cuerpo = h('div', { class: 'w-cuerpo' });
    el.appendChild(cuerpo);
    return cuerpo;
  }

  /* ================================================================
     Widget: planificador de CPU
     ================================================================ */
  function simular(procs, alg, q) {
    var n = procs.length;
    var resta = procs.map(function (p) { return p.rafaga; });
    var primera = procs.map(function () { return null; }), fin = procs.map(function () { return null; });
    var admitido = procs.map(function () { return false; });
    var orden = procs.map(function (p, i) { return i; }).sort(function (a, b) { return procs[a].llegada - procs[b].llegada || a - b; });
    var cola = [], linea = [], actual = -1, cuanto = 0, t = 0, hechos = 0;
    function elegir() {
      if (!cola.length) return -1;
      if (alg === 'FCFS' || alg === 'RR') return cola[0];
      return cola.reduce(function (mejor, i) {
        var a = alg === 'PRIO' ? procs[i].prioridad : resta[i], b = alg === 'PRIO' ? procs[mejor].prioridad : resta[mejor];
        return a < b ? i : mejor;
      }, cola[0]);
    }
    while (hechos < n && t < 600) {
      orden.forEach(function (i) { if (!admitido[i] && procs[i].llegada <= t) { admitido[i] = true; cola.push(i); } });
      if (actual !== -1 && alg === 'RR' && cuanto >= q) { cola.push(actual); actual = -1; }
      if (actual !== -1 && alg === 'SRTF') {
        var candidato = elegir();
        if (candidato !== -1 && resta[candidato] < resta[actual]) { cola.push(actual); actual = -1; }
      }
      if (actual === -1 && cola.length) { var e = elegir(); cola.splice(cola.indexOf(e), 1); actual = e; cuanto = 0; }
      if (actual === -1) { linea.push(-1); t++; continue; }
      if (primera[actual] === null) primera[actual] = t;
      linea.push(actual); resta[actual]--; cuanto++; t++;
      if (resta[actual] === 0) { fin[actual] = t; hechos++; actual = -1; }
    }
    var tramos = [];
    linea.forEach(function (i, tt) {
      var u = tramos[tramos.length - 1];
      if (u && u.i === i) u.fin = tt + 1; else tramos.push({ i: i, ini: tt, fin: tt + 1 });
    });
    var filas = procs.map(function (p, i) {
      var retorno = fin[i] - p.llegada;
      return { id: p.id, llegada: p.llegada, rafaga: p.rafaga, prioridad: p.prioridad, fin: fin[i], retorno: retorno, espera: retorno - p.rafaga, respuesta: primera[i] - p.llegada };
    });
    var cambios = tramos.filter(function (x) { return x.i !== -1; }).length - 1;
    return { tramos: tramos, filas: filas, total: linea.length, cambios: Math.max(0, cambios) };
  }

  function widgetPlanificador(el) {
    var cuerpo = marcoWidget(el, 'Simulador de planificación de CPU', 'FCFS · SJF · SRTF · RR · Prioridades');
    var EJEMPLOS = {
      clase: [{ id: 'A', llegada: 0, rafaga: 8, prioridad: 3 }, { id: 'B', llegada: 1, rafaga: 4, prioridad: 1 }, { id: 'C', llegada: 2, rafaga: 2, prioridad: 4 }, { id: 'D', llegada: 3, rafaga: 1, prioridad: 2 }],
      convoy: [{ id: 'A', llegada: 0, rafaga: 12, prioridad: 2 }, { id: 'B', llegada: 1, rafaga: 2, prioridad: 1 }, { id: 'C', llegada: 1, rafaga: 1, prioridad: 3 }, { id: 'D', llegada: 2, rafaga: 2, prioridad: 2 }]
    };
    var procs = EJEMPLOS.clase.map(function (p) { return Object.assign({}, p); });
    var alg = 'FCFS', q = 2;
    var selAlg = h('select', { id: 'pl-alg' },
      h('option', { value: 'FCFS' }, 'FCFS (por orden de llegada)'), h('option', { value: 'SJF' }, 'SJF (el más corto, no apropiativo)'),
      h('option', { value: 'SRTF' }, 'SRTF (el que menos le queda, apropiativo)'), h('option', { value: 'RR' }, 'Round Robin'),
      h('option', { value: 'PRIO' }, 'Prioridades (1 = más prioritario, no apropiativo)'));
    var inQ = h('input', { type: 'number', id: 'pl-q', min: 1, max: 10, value: q });
    var etQ = h('label', { for: 'pl-q' }, 'Cuanto', inQ);
    var tabla = h('div', { class: 'w-desplaza' });
    var gantt = h('div');
    var metricas = h('div', { class: 'w-desplaza' });
    var cifras = h('div', { class: 'w-cifras' });
    cuerpo.appendChild(h('div', { class: 'w-controles' },
      h('label', { for: 'pl-alg' }, 'Algoritmo', selAlg), etQ,
      h('button', { type: 'button', class: 'boton', onclick: function () { procs = EJEMPLOS.clase.map(function (p) { return Object.assign({}, p); }); pintarTabla(); calcular(); } }, 'Datos del ejercicio resuelto'),
      h('button', { type: 'button', class: 'boton', onclick: function () { procs = EJEMPLOS.convoy.map(function (p) { return Object.assign({}, p); }); pintarTabla(); calcular(); } }, 'Ejemplo efecto convoy')));
    cuerpo.appendChild(tabla);
    cuerpo.appendChild(gantt);
    cuerpo.appendChild(cifras);
    cuerpo.appendChild(metricas);
    cuerpo.appendChild(h('p', { class: 'w-nota' }, 'Retorno = fin − llegada · Espera = retorno − ráfaga · Respuesta = primera vez en CPU − llegada. En Round Robin, si un proceso llega justo cuando a otro se le acaba el cuanto, el que llega entra en la cola antes. Los empates se resuelven por orden de llegada.'));
    selAlg.addEventListener('change', function () { alg = selAlg.value; calcular(); });
    inQ.addEventListener('input', function () { q = Math.max(1, Math.min(10, parseInt(inQ.value, 10) || 1)); calcular(); });

    function pintarTabla() {
      tabla.innerHTML = '';
      var t = h('table', { class: 'w-tabla w-tabla-entrada' }, h('thead', null, h('tr', null, h('th', null, 'Proceso'), h('th', null, 'Llegada'), h('th', null, 'Ráfaga de CPU'), h('th', null, 'Prioridad'), h('th', null, ''))));
      var tb = h('tbody');
      procs.forEach(function (p, i) {
        var campo = function (clave, min, max) {
          var inp = h('input', { type: 'number', min: min, max: max, value: p[clave], id: 'pl-' + clave + '-' + i, 'aria-label': clave + ' de ' + p.id });
          inp.addEventListener('input', function () { var v = parseInt(inp.value, 10); if (!isNaN(v)) { p[clave] = Math.max(min, Math.min(max, v)); calcular(); } });
          return inp;
        };
        tb.appendChild(h('tr', null, h('td', null, h('b', { style: 'color: var(--tinta)' }, p.id), ' ', h('i', { style: 'display:inline-block;width:.7rem;height:.7rem;border-radius:2px;background:var(--s' + (i + 1) + ')' })),
          h('td', null, campo('llegada', 0, 40)), h('td', null, campo('rafaga', 1, 20)), h('td', null, campo('prioridad', 1, 9)),
          h('td', null, procs.length > 1 ? h('button', { type: 'button', class: 'boton', onclick: function () { procs.splice(i, 1); renombrar(); pintarTabla(); calcular(); } }, 'Quitar') : null)));
      });
      t.appendChild(tb);
      tabla.appendChild(t);
      if (procs.length < 6) tabla.appendChild(h('button', { type: 'button', class: 'boton', style: 'margin-top: .5rem', onclick: function () { procs.push({ id: '?', llegada: 0, rafaga: 3, prioridad: 5 }); renombrar(); pintarTabla(); calcular(); } }, 'Añadir proceso'));
    }
    function renombrar() { procs.forEach(function (p, i) { p.id = 'ABCDEF'[i]; }); }

    function calcular() {
      etQ.hidden = alg !== 'RR';
      var r = simular(procs, alg, q);
      // Gantt
      gantt.innerHTML = '';
      var W = 640, H = 92, mi = 12, md = 12, top = 18, alto = 36;
      var esc = function (t) { return mi + t / r.total * (W - mi - md); };
      var svg = s('svg', { viewBox: '0 0 ' + W + ' ' + H, class: 'w-svg', role: 'img', 'aria-label': 'Diagrama de Gantt' });
      svg.appendChild(s('text', { x: mi, y: 12, style: 'fill: var(--tinta-tenue); font-size: 11px' }, 'CPU'));
      r.tramos.forEach(function (tr) {
        var x = esc(tr.ini), w = esc(tr.fin) - esc(tr.ini);
        var color = tr.i === -1 ? 'var(--superficie-3)' : 'var(--s' + (tr.i + 1) + ')';
        var rect = s('rect', { x: x, y: top, width: Math.max(1, w), height: alto, rx: 3, style: 'fill: color-mix(in srgb, ' + color + ' 38%, var(--superficie)); stroke: var(--superficie); stroke-width: 2' });
        rect.appendChild(s('title', null, (tr.i === -1 ? 'CPU libre' : procs[tr.i].id) + ': de t=' + tr.ini + ' a t=' + tr.fin));
        svg.appendChild(rect);
        if (tr.i !== -1) svg.appendChild(s('rect', { x: x + 1, y: top + alto - 4, width: Math.max(1, w - 2), height: 4, style: 'fill: ' + color }));
        if (w >= 14) svg.appendChild(s('text', { x: x + w / 2, y: top + alto / 2 + 4, 'text-anchor': 'middle', style: 'fill: var(--tinta); font-size: 12.5px; font-weight: 700' }, tr.i === -1 ? '·' : procs[tr.i].id));
      });
      var cada = r.total > 40 ? 5 : r.total > 20 ? 2 : 1;
      for (var t = 0; t <= r.total; t++) {
        if (t % cada && t !== r.total) continue;
        svg.appendChild(s('line', { x1: esc(t), x2: esc(t), y1: top + alto, y2: top + alto + 5, style: 'stroke: var(--linea-fuerte)' }));
        svg.appendChild(s('text', { x: esc(t), y: top + alto + 18, 'text-anchor': 'middle', style: 'fill: var(--tinta-tenue); font-size: 11px' }, t));
      }
      gantt.appendChild(svg);
      // cifras
      var media = function (k) { return r.filas.reduce(function (a, f) { return a + f[k]; }, 0) / r.filas.length; };
      cifras.innerHTML = '';
      [['Espera media', media('espera')], ['Retorno medio', media('retorno')], ['Respuesta media', media('respuesta')], ['Cambios de contexto', r.cambios]].forEach(function (c) {
        cifras.appendChild(h('div', { class: 'w-cifra' }, h('b', null, NUM2.format(c[1]).replace(',00', '')), h('span', null, c[0])));
      });
      // tabla de métricas
      metricas.innerHTML = '';
      var tm = h('table', { class: 'w-tabla' }, h('thead', null, h('tr', null, ['Proceso', 'Llegada', 'Ráfaga', 'Fin', 'Retorno', 'Espera', 'Respuesta'].map(function (x) { return h('th', null, x); }))));
      var tb = h('tbody');
      r.filas.forEach(function (f) { tb.appendChild(h('tr', null, [f.id, f.llegada, f.rafaga, f.fin, f.retorno, f.espera, f.respuesta].map(function (x) { return h('td', null, String(x)); }))); });
      tm.appendChild(tb);
      metricas.appendChild(tm);
    }
    pintarTabla();
    calcular();
  }

  /* ================================================================
     Widget: ley de Amdahl
     ================================================================ */
  function widgetAmdahl(el) {
    var cuerpo = marcoWidget(el, 'Calculadora de la ley de Amdahl', 'aceleración = T secuencial / T paralelo');
    var est = { p: 90, n: 4, t1: 7000, k: 100 };
    var deslizador = function (id, texto, min, max, paso, clave, sufijo) {
      var salida = h('output', { for: id, class: 'w-num' });
      var inp = h('input', { type: 'range', id: id, min: min, max: max, step: paso, value: est[clave] });
      var pinta = function () { salida.textContent = NUM.format(est[clave]) + sufijo; };
      inp.addEventListener('input', function () { est[clave] = parseFloat(inp.value); pinta(); calcular(); });
      pinta();
      return h('label', { for: id }, texto, inp, salida);
    };
    cuerpo.appendChild(h('div', { class: 'w-controles' },
      deslizador('am-p', 'Parte paralelizable', 0, 100, 1, 'p', ' %'),
      deslizador('am-n', 'Procesos', 1, 32, 1, 'n', ''),
      deslizador('am-k', 'Coste por proceso', 0, 600, 10, 'k', ' ms'),
      deslizador('am-t', 'Tiempo secuencial', 1000, 20000, 500, 't1', ' ms')));
    var cifras = h('div', { class: 'w-cifras' });
    var zona = h('div');
    cuerpo.appendChild(cifras);
    cuerpo.appendChild(zona);
    cuerpo.appendChild(h('p', { class: 'w-nota' }, 'Modelo: T(n) = T₁ · ((1 − p) + p / n) + k · n para n > 1. El término k · n es un modelo simplificado del coste de arrancar y coordinar cada proceso (en Java, sobre todo arrancar cada JVM). Con k = 0 es la ley de Amdahl pura.'));
    function calcular() {
      var p = est.p / 100, T1 = est.t1, k = est.k;
      var tAmdahl = function (n) { return T1 * ((1 - p) + p / n); };
      var tReal = function (n) { return n === 1 ? T1 : tAmdahl(n) + k * n; };
      var ideal = [], amdahl = [], real = [], mejor = 1;
      for (var n = 1; n <= 32; n++) {
        ideal.push([n, n]); amdahl.push([n, T1 / tAmdahl(n)]); real.push([n, T1 / tReal(n)]);
        if (T1 / tReal(n) > T1 / tReal(mejor)) mejor = n;
      }
      var limite = p >= 1 ? Infinity : 1 / (1 - p);
      var sA = T1 / tAmdahl(est.n), sR = T1 / tReal(est.n);
      cifras.innerHTML = '';
      [['Aceleración (Amdahl)', NUM2.format(sA) + 'x'], ['Con coste por proceso', NUM2.format(sR) + 'x'], ['Eficiencia (con coste)', Math.round(100 * sR / est.n) + ' %'],
        ['Tiempo con ' + est.n + (est.n === 1 ? ' proceso' : ' procesos'), NUM.format(Math.round(tReal(est.n))) + ' ms'], ['Límite teórico', limite === Infinity ? '∞' : NUM2.format(limite) + 'x'], ['Mejor nº de procesos', String(mejor)]].forEach(function (c) {
        cifras.appendChild(h('div', { class: 'w-cifra' }, h('b', null, c[1]), h('span', null, c[0])));
      });
      zona.innerHTML = '';
      var yMax = Math.max(2, Math.min(32, Math.max.apply(null, amdahl.map(function (x) { return x[1]; })) * 1.25));
      graficoLineas(zona, {
        titulo: 'Aceleración según el número de procesos', ejeX: 'Número de procesos', ejeY: 'Aceleración (veces)', nombreX: 'n = ',
        xMin: 1, xMax: 32, yMin: 0, yMax: yMax, ticksX: [1, 4, 8, 12, 16, 20, 24, 28, 32], marcaX: est.n,
        formatoY: function (v, tip) { return tip ? NUM2.format(v) + 'x' : NUM.format(v); },
        series: [
          { nombre: 'Ideal (S = n)', color: 'var(--s7)', puntos: ideal, discontinua: true, sinPuntos: true },
          { nombre: 'Amdahl', color: 'var(--s1)', puntos: amdahl, sinPuntos: true },
          { nombre: 'Amdahl + coste', color: 'var(--s2)', puntos: real, sinPuntos: true }
        ],
        resaltar: [[est.n, sA, 'var(--s1)'], [est.n, sR, 'var(--s2)']]
      });
    }
    calcular();
  }

  /* ================================================================
     Widget: condición de carrera (saldo = saldo + 1)
     ================================================================ */
  function widgetCarrera(el) {
    var cuerpo = marcoWidget(el, 'Condición de carrera paso a paso', 'saldo = saldo + 1');
    var conMutex = false, est;
    var PASOS_SIN = ['LEER saldo → registro', 'SUMAR registro = registro + 1', 'ESCRIBIR registro → saldo'];
    var PASOS_CON = ['wait(mutex)', 'LEER saldo → registro', 'SUMAR registro = registro + 1', 'ESCRIBIR registro → saldo', 'signal(mutex)'];
    function reiniciar() {
      est = { saldo: 10, mutex: 1, log: [], P: [{ pc: 0, reg: null, bloqueado: false }, { pc: 0, reg: null, bloqueado: false }], t: 0 };
      pintar();
    }
    var pasos = function () { return conMutex ? PASOS_CON : PASOS_SIN; };
    function paso(i) {
      var p = est.P[i], otro = est.P[1 - i], nombre = 'P' + (i + 1);
      if (p.pc >= pasos().length || p.bloqueado) return;
      var instr = pasos()[p.pc], t = 'T' + est.t++;
      if (instr === 'wait(mutex)') {
        if (est.mutex === 1) { est.mutex = 0; est.log.push(t + ': ' + nombre + ' wait(mutex): estaba libre, entra en la sección crítica'); p.pc++; }
        else { p.bloqueado = true; est.log.push(t + ': ' + nombre + ' wait(mutex): ocupado → ' + nombre + ' queda BLOQUEADO'); }
      } else if (instr === 'signal(mutex)') {
        est.mutex = 1; p.pc++;
        est.log.push(t + ': ' + nombre + ' signal(mutex): libera la sección crítica');
        if (otro.bloqueado) { otro.bloqueado = false; est.mutex = 0; otro.pc++; est.log.push('    P' + (2 - i) + ' se despierta y entra en la sección crítica'); }
      } else if (instr.indexOf('LEER') === 0) { p.reg = est.saldo; p.pc++; est.log.push(t + ': ' + nombre + ' lee saldo (registro = ' + p.reg + ')'); }
      else if (instr.indexOf('SUMAR') === 0) { p.reg = p.reg + 1; p.pc++; est.log.push(t + ': ' + nombre + ' incrementa (registro = ' + p.reg + ')'); }
      else { est.saldo = p.reg; p.pc++; est.log.push(t + ': ' + nombre + ' escribe saldo = ' + est.saldo); }
      pintar();
    }
    function apuntes() {
      reiniciar();
      var orden = conMutex ? [0, 1, 0, 1, 0, 0, 0, 1, 1, 1, 1] : [0, 1, 0, 1, 0, 1];
      orden.forEach(function (i) { paso(i); });
    }
    var chk = h('input', { type: 'checkbox', id: 'ca-mutex' });
    chk.addEventListener('change', function () { conMutex = chk.checked; reiniciar(); });
    var b1 = h('button', { type: 'button', class: 'boton primario', onclick: function () { paso(0); } }, 'Paso de P1');
    var b2 = h('button', { type: 'button', class: 'boton primario', onclick: function () { paso(1); } }, 'Paso de P2');
    cuerpo.appendChild(h('div', { class: 'w-controles' }, b1, b2,
      h('button', { type: 'button', class: 'boton', onclick: apuntes }, 'Orden de los apuntes (T0–T5)'),
      h('button', { type: 'button', class: 'boton', onclick: reiniciar }, 'Reiniciar'),
      h('label', { for: 'ca-mutex' }, chk, 'Proteger con un mutex')));
    var rejilla = h('div', { class: 'w-carrera' });
    var resultado = h('p', { class: 'w-nota' });
    var registro = h('pre', { class: 'w-registro' });
    cuerpo.appendChild(rejilla); cuerpo.appendChild(resultado); cuerpo.appendChild(registro);
    function columnaProceso(i) {
      var p = est.P[i];
      var estado = p.pc >= pasos().length ? 'terminado' : p.bloqueado ? 'BLOQUEADO esperando el mutex' : 'listo';
      return h('div', { class: 'w-carrera-col' }, h('h4', null, 'Proceso P' + (i + 1)),
        h('ol', null, pasos().map(function (x, k) { return h('li', { class: k < p.pc ? 'hecho' : k === p.pc && !p.bloqueado ? 'actual' : '' }, x); })),
        h('p', { class: 'w-nota' }, 'registro = ', h('b', null, p.reg == null ? '—' : String(p.reg)), ' · ', estado));
    }
    function pintar() {
      rejilla.innerHTML = '';
      rejilla.appendChild(columnaProceso(0));
      rejilla.appendChild(h('div', { class: 'w-carrera-col w-memoria' }, h('h4', null, 'Memoria compartida'), h('span', null, 'saldo'), h('b', null, String(est.saldo)),
        conMutex ? h('span', null, 'mutex = ' + est.mutex + (est.mutex ? ' (libre)' : ' (ocupado)')) : h('span', null, 'sin protección')));
      rejilla.appendChild(columnaProceso(1));
      var fin = est.P.every(function (p) { return p.pc >= pasos().length; });
      resultado.textContent = fin ? (est.saldo === 12 ? 'Resultado: saldo = 12. Correcto: los dos incrementos cuentan.' : 'Resultado: saldo = ' + est.saldo + '. ¡Se ha perdido un incremento! Debería ser 12.') : 'Elige qué proceso avanza en cada paso: tú haces de planificador.';
      registro.textContent = est.log.length ? est.log.join('\n') : 'Aquí aparecerá lo que pasa en cada instante.';
      b1.disabled = est.P[0].pc >= pasos().length || est.P[0].bloqueado;
      b2.disabled = est.P[1].pc >= pasos().length || est.P[1].bloqueado;
    }
    reiniciar();
  }

  /* ================================================================
     Widget: tubería con búfer limitado (interbloqueo)
     ================================================================ */
  function widgetTuberia(el) {
    var cuerpo = marcoWidget(el, 'Tuberías con búfer limitado', 'el padre escribe, el hijo responde');
    var cfg = { cap: 4, lineas: 10, lector: false }, est;
    function reiniciar() {
      est = { pendientes: cfg.lineas, entrada: 0, salida: 0, cerrada: false, hijoTiene: false, hijoFin: false, recibidas: 0, paso: 0, log: [], estadoPadre: 'escribiendo', estadoHijo: 'esperando datos' };
      pintar();
    }
    function avanzar() {
      if (terminado() || interbloqueo()) return;
      est.paso++;
      var notas = [];
      // padre (hilo principal): escribe todo y luego lee (o lo lee un hilo aparte)
      if (est.pendientes > 0) {
        if (est.entrada < cfg.cap) { est.entrada++; est.pendientes--; est.estadoPadre = 'escribiendo'; notas.push('el padre escribe una línea'); }
        else { est.estadoPadre = 'BLOQUEADO: la tubería de entrada del hijo está llena'; }
      } else if (!est.cerrada) { est.cerrada = true; est.estadoPadre = cfg.lector ? 'ha cerrado la entrada; espera al hijo' : 'ha cerrado la entrada; ahora lee'; notas.push('el padre cierra la entrada del hijo (fin de datos)'); }
      else if (!cfg.lector) {
        if (est.salida > 0) { est.salida--; est.recibidas++; est.estadoPadre = 'leyendo respuestas'; notas.push('el padre lee una respuesta'); }
        else est.estadoPadre = est.hijoFin ? 'ha terminado' : 'esperando respuestas';
      }
      // hilo lector del padre (si existe)
      if (cfg.lector && est.salida > 0) { est.salida--; est.recibidas++; notas.push('el hilo lector del padre lee una respuesta'); }
      // hijo: lee una línea, la procesa y escribe una respuesta
      if (est.hijoTiene) {
        if (est.salida < cfg.cap) { est.salida++; est.hijoTiene = false; est.estadoHijo = 'escribiendo respuestas'; notas.push('el hijo escribe una respuesta'); }
        else est.estadoHijo = 'BLOQUEADO: su tubería de salida está llena';
      } else if (est.entrada > 0) { est.entrada--; est.hijoTiene = true; est.estadoHijo = 'procesando una línea'; notas.push('el hijo lee una línea'); }
      else if (est.cerrada) { est.hijoFin = true; est.estadoHijo = 'terminado (leyó el fin de datos)'; }
      else est.estadoHijo = 'esperando datos';
      if (est.hijoFin && est.salida === 0 && est.pendientes === 0) est.estadoPadre = 'ha terminado';
      est.log.push('Paso ' + est.paso + ': ' + (notas.length ? notas.join('; ') : 'nadie puede avanzar'));
      pintar();
    }
    function interbloqueo() { return est.pendientes > 0 && est.entrada >= cfg.cap && est.hijoTiene && est.salida >= cfg.cap && !cfg.lector; }
    function terminado() { return est.hijoFin && est.salida === 0 && est.pendientes === 0; }
    function hastaElFinal() { var g = 0; while (!terminado() && !interbloqueo() && g++ < 400) avanzar(); }
    var num = function (id, texto, min, max, clave) {
      var inp = h('input', { type: 'number', id: id, min: min, max: max, value: cfg[clave] });
      inp.addEventListener('input', function () { var v = parseInt(inp.value, 10); if (!isNaN(v)) { cfg[clave] = Math.max(min, Math.min(max, v)); reiniciar(); } });
      return h('label', { for: id }, texto, inp);
    };
    var chk = h('input', { type: 'checkbox', id: 'tu-lector' });
    chk.addEventListener('change', function () { cfg.lector = chk.checked; reiniciar(); });
    var bPaso = h('button', { type: 'button', class: 'boton primario', onclick: avanzar }, 'Un paso');
    var bTodo = h('button', { type: 'button', class: 'boton', onclick: hastaElFinal }, 'Hasta el final');
    cuerpo.appendChild(h('div', { class: 'w-controles' }, num('tu-cap', 'Capacidad de cada tubería', 1, 12, 'cap'), num('tu-lin', 'Líneas a enviar', 1, 30, 'lineas'),
      h('label', { for: 'tu-lector' }, chk, 'El padre lee con otro hilo'), bPaso, bTodo, h('button', { type: 'button', class: 'boton', onclick: reiniciar }, 'Reiniciar')));
    var dibujo = h('div', { class: 'w-desplaza' });
    var mensaje = h('p', { class: 'w-nota' });
    var registro = h('pre', { class: 'w-registro' });
    cuerpo.appendChild(dibujo); cuerpo.appendChild(mensaje); cuerpo.appendChild(registro);
    function huecos(svg, x, y, llenos, cap, rotulo) {
      var ancho = Math.min(26, 260 / cap);
      svg.appendChild(s('text', { x: x, y: y - 8, style: 'fill: var(--tinta-suave); font-size: 12px' }, rotulo));
      for (var i = 0; i < cap; i++) {
        svg.appendChild(s('rect', { x: x + i * (ancho + 3), y: y, width: ancho, height: 22, rx: 3, style: i < llenos ? 'fill: var(--s1); stroke: var(--superficie); stroke-width: 1' : 'fill: var(--superficie-2); stroke: var(--linea-fuerte); stroke-width: 1' }));
      }
    }
    function caja(svg, x, y, titulo, estado, mal) {
      svg.appendChild(s('rect', { x: x, y: y, width: 170, height: 96, rx: 6, class: mal ? 'd-caja-mal' : 'd-caja' }));
      svg.appendChild(s('text', { x: x + 12, y: y + 24, style: 'fill: var(--tinta); font-size: 15px; font-weight: 700' }, titulo));
      var palabras = estado.split(' '), linea = '', yy = y + 46;
      palabras.forEach(function (p) {
        if ((linea + ' ' + p).length > 22) { svg.appendChild(s('text', { x: x + 12, y: yy, style: 'fill: var(--tinta-suave); font-size: 12px' }, linea)); yy += 16; linea = p; }
        else linea = linea ? linea + ' ' + p : p;
      });
      svg.appendChild(s('text', { x: x + 12, y: yy, style: 'fill: var(--tinta-suave); font-size: 12px' }, linea));
    }
    function pintar() {
      dibujo.innerHTML = '';
      var svg = s('svg', { viewBox: '0 0 640 200', class: 'w-svg', role: 'img', 'aria-label': 'Estado de las tuberías', style: 'min-width: 520px' });
      var bloqP = est.estadoPadre.indexOf('BLOQUEADO') === 0, bloqH = est.estadoHijo.indexOf('BLOQUEADO') === 0;
      caja(svg, 8, 52, 'Padre', est.estadoPadre, bloqP && interbloqueo());
      caja(svg, 462, 52, 'Hijo', est.estadoHijo, bloqH && interbloqueo());
      huecos(svg, 196, 52, est.entrada, cfg.cap, 'entrada estándar del hijo  →');
      huecos(svg, 196, 128, est.salida, cfg.cap, '←  salida estándar del hijo');
      svg.appendChild(s('text', { x: 8, y: 24, style: 'fill: var(--tinta-tenue); font-size: 12px' }, 'Por enviar: ' + est.pendientes + ' · respuestas recibidas: ' + est.recibidas + ' de ' + cfg.lineas + (est.hijoTiene ? ' · el hijo tiene una respuesta lista' : '')));
      dibujo.appendChild(svg);
      if (interbloqueo()) mensaje.innerHTML = '<b style="color: var(--c-fallo)">INTERBLOQUEO.</b> El padre espera a que el hijo vacíe su entrada; el hijo espera a que el padre vacíe su salida. Ninguno puede avanzar nunca. Activa «El padre lee con otro hilo» o aumenta la capacidad.';
      else if (terminado()) mensaje.textContent = 'Terminado sin problemas: ' + est.recibidas + ' respuestas recibidas.';
      else mensaje.textContent = 'Pulsa «Un paso» para avanzar. Prueba primero con 10 líneas y capacidad 4, y después con capacidad 12.';
      registro.textContent = est.log.slice(-40).join('\n') || 'Aquí aparecerá lo que pasa en cada paso.';
      bPaso.disabled = bTodo.disabled = interbloqueo() || terminado();
    }
    reiniciar();
  }

  /* ================================================================
     Widget: transformaciones PGM
     ================================================================ */
  function widgetPgm(el) {
    var cuerpo = marcoWidget(el, 'Laboratorio de píxeles', 'H · V · N · T · R · O');
    var BASE = [[0, 60, 120, 180], [30, 90, 150, 210], [255, 200, 100, 20]];
    var MAX = 255;
    var OPS = {
      H: { nombre: 'Espejo horizontal', formula: 'destino[f][c] = origen[f][Ancho - 1 - c]', fuente: function (f, c, A, Al) { return [f, A - 1 - c]; }, dims: function (A, Al) { return [A, Al]; } },
      V: { nombre: 'Espejo vertical', formula: 'destino[f][c] = origen[Alto - 1 - f][c]', fuente: function (f, c, A, Al) { return [Al - 1 - f, c]; }, dims: function (A, Al) { return [A, Al]; } },
      N: { nombre: 'Negativo', formula: 'destino[f][c] = maxGris - origen[f][c]', fuente: function (f, c) { return [f, c]; }, dims: function (A, Al) { return [A, Al]; }, negativo: true },
      T: { nombre: 'Transposición', formula: 'destino[f][c] = origen[c][f]', fuente: function (f, c) { return [c, f]; }, dims: function (A, Al) { return [Al, A]; } },
      R: { nombre: 'Rotación 90° (horario)', formula: 'destino[f][c] = origen[Alto - 1 - c][f]', fuente: function (f, c, A, Al) { return [Al - 1 - c, f]; }, dims: function (A, Al) { return [Al, A]; } },
      O: { nombre: 'Rotación 180°', formula: 'destino[f][c] = origen[Alto - 1 - f][Ancho - 1 - c]', fuente: function (f, c, A, Al) { return [Al - 1 - f, A - 1 - c]; }, dims: function (A, Al) { return [A, Al]; } }
    };
    var antes, despues, historia, ultima;
    function reiniciar() { antes = null; despues = BASE.map(function (r) { return r.slice(); }); historia = ''; ultima = null; pintar(); }
    function aplicar(letra) {
      var op = OPS[letra];
      antes = despues;
      var Al = antes.length, A = antes[0].length, d = op.dims(A, Al), nA = d[0], nAl = d[1];
      var res = [];
      for (var f = 0; f < nAl; f++) {
        res.push([]);
        for (var c = 0; c < nA; c++) { var o = op.fuente(f, c, A, Al); var v = antes[o[0]][o[1]]; res[f].push(op.negativo ? MAX - v : v); }
      }
      despues = res; historia += letra; ultima = letra;
      pintar();
    }
    var botones = h('div', { class: 'w-controles' });
    Object.keys(OPS).forEach(function (l) { botones.appendChild(h('button', { type: 'button', class: 'boton', title: OPS[l].nombre, onclick: function () { aplicar(l); } }, l + ' · ' + OPS[l].nombre)); });
    botones.appendChild(h('button', { type: 'button', class: 'boton', onclick: reiniciar }, 'Reiniciar'));
    var zona = h('div', { class: 'w-pixeles' });
    var formula = h('p', { class: 'w-formula' });
    var explica = h('p', { class: 'w-nota' });
    cuerpo.appendChild(botones); cuerpo.appendChild(zona); cuerpo.appendChild(formula); cuerpo.appendChild(explica);
    function matriz(m, titulo, id) {
      var cont = h('div');
      cont.appendChild(h('p', { class: 'w-matriz-titulo' }, titulo + ' · ' + m[0].length + ' de ancho × ' + m.length + ' de alto'));
      var g = h('div', { class: 'w-matriz', id: id, style: 'grid-template-columns: repeat(' + m[0].length + ', 2.4rem)' });
      m.forEach(function (fila, f) {
        fila.forEach(function (v, c) {
          g.appendChild(h('div', { 'data-f': f, 'data-c': c, title: '[' + f + '][' + c + '] = ' + v, style: 'background: rgb(' + v + ',' + v + ',' + v + '); color: ' + (v < 128 ? '#ffffff' : '#000000') + '; box-shadow: inset 0 0 0 1px rgba(127,127,127,.35)' }, String(v)));
        });
      });
      cont.appendChild(g);
      return cont;
    }
    function pintar() {
      zona.innerHTML = '';
      if (antes) zona.appendChild(matriz(antes, 'origen', 'pgm-antes'));
      zona.appendChild(matriz(despues, antes ? 'destino' : 'imagen de partida', 'pgm-despues'));
      if (ultima) {
        formula.hidden = false;
        formula.textContent = OPS[ultima].nombre + ':  ' + OPS[ultima].formula + '\nOperaciones aplicadas hasta ahora: -t ' + historia;
        explica.textContent = 'Pasa el ratón por una casilla del destino para ver de qué casilla del origen sale.';
        var A = antes[0].length, Al = antes.length;
        $$('#pgm-despues div', zona).forEach(function (celda) {
          var marcar = function (encender) {
            var f = +celda.getAttribute('data-f'), c = +celda.getAttribute('data-c');
            var o = OPS[ultima].fuente(f, c, A, Al);
            var src = $('#pgm-antes div[data-f="' + o[0] + '"][data-c="' + o[1] + '"]', zona);
            [celda, src].forEach(function (x) { if (x) x.style.outline = encender ? '3px solid var(--acento)' : ''; });
            if (encender) explica.textContent = 'destino[' + f + '][' + c + '] = ' + (OPS[ultima].negativo ? MAX + ' − ' : '') + 'origen[' + o[0] + '][' + o[1] + ']  →  ' + despues[f][c];
          };
          celda.addEventListener('pointerenter', function () { marcar(true); });
          celda.addEventListener('pointerleave', function () { marcar(false); });
          celda.addEventListener('focus', function () { marcar(true); });
          celda.addEventListener('blur', function () { marcar(false); });
          celda.tabIndex = 0;
        });
      } else {
        formula.hidden = true;
        explica.textContent = 'Pulsa una operación. Puedes encadenar varias: es lo que hace -t con varias letras (por ejemplo TN).';
      }
    }
    reiniciar();
  }

  /* ================================================================
     Widget: gráfica a partir del CSV de Medicion
     ================================================================ */
  function widgetGrafica(el) {
    var cuerpo = marcoWidget(el, 'Tu tabla de tiempos en gráfica', 'pega el CSV de Medicion');
    var ejemplo = el.getAttribute('data-ejemplo') || window.PSP_CSV_EJEMPLO || 'imagenes;secuencial_ms;p2_ms;p4_ms\n20;1172;1160;1624\n80;3830;2737;3509\n140;6714;3973;4663';
    var area = h('textarea', { id: 'gr-csv', spellcheck: 'false', 'aria-label': 'Datos CSV' });
    area.value = ejemplo;
    var bCopiar = h('button', { type: 'button', class: 'boton' }, 'Copiar tabla de aceleraciones');
    cuerpo.appendChild(h('p', { class: 'w-nota' }, 'Datos de ejemplo medidos en el ordenador de pruebas (2 núcleos). Sustitúyelos por el contenido de tu medicion.csv o escribe tu tabla: primera columna = nº de imágenes, el resto = milisegundos. Separador ; , o tabulador.'));
    cuerpo.appendChild(area);
    cuerpo.appendChild(h('div', { class: 'w-controles' }, h('button', { type: 'button', class: 'boton primario', onclick: dibujar }, 'Dibujar'), bCopiar,
      h('button', { type: 'button', class: 'boton', onclick: function () { area.value = ejemplo; dibujar(); } }, 'Volver al ejemplo')));
    var error = h('p', { class: 'w-error', hidden: true });
    var g1 = h('div'), g2 = h('div'), tablaZona = h('div', { class: 'w-desplaza' });
    cuerpo.appendChild(error); cuerpo.appendChild(g1); cuerpo.appendChild(g2); cuerpo.appendChild(tablaZona);
    var ultimaTabla = '';
    bCopiar.addEventListener('click', function () { if (ultimaTabla) copiarTexto(ultimaTabla, bCopiar, 'Copiar tabla de aceleraciones'); });
    area.addEventListener('input', function () { clearTimeout(area._t); area._t = setTimeout(dibujar, 400); });
    function leer(texto) {
      var lineas = texto.split(/\r?\n/).map(function (l) { return l.trim(); }).filter(Boolean);
      if (lineas.length < 2) throw new Error('Hacen falta una fila de títulos y al menos una fila de datos.');
      var sep = lineas[0].indexOf(';') >= 0 ? ';' : lineas[0].indexOf('\t') >= 0 ? '\t' : ',';
      var cab = lineas[0].split(sep).map(function (x) { return x.trim(); });
      if (cab.length < 2) throw new Error('No encuentro columnas. ¿Has usado ; o tabulador como separador?');
      var filas = lineas.slice(1).map(function (l, i) {
        var celdas = l.split(sep).map(function (x) { return parseFloat(x.trim().replace(/\./g, '').replace(',', '.')); });
        if (celdas.length !== cab.length || celdas.some(isNaN)) throw new Error('La fila ' + (i + 2) + ' no tiene ' + cab.length + ' números.');
        return celdas;
      });
      filas.sort(function (a, b) { return a[0] - b[0]; });
      return { cab: cab, filas: filas };
    }
    function nombreSerie(c) { var m = /^p(\d+)/i.exec(c); return m ? m[1] + ' procesos' : c.replace(/_ms$/i, ''); }
    function dibujar() {
      error.hidden = true; g1.innerHTML = ''; g2.innerHTML = ''; tablaZona.innerHTML = '';
      var d;
      try { d = leer(area.value); } catch (e) { error.textContent = e.message; error.hidden = false; return; }
      var colores = ['var(--s1)', 'var(--s2)', 'var(--s3)', 'var(--s4)', 'var(--s5)', 'var(--s6)'];
      var columnas = d.cab.slice(1, 7);
      graficoLineas(g1, {
        titulo: 'Tiempo según el número de imágenes', ejeX: 'Número de imágenes', ejeY: 'Tiempo (segundos)', nombreX: '', yMin: 0,
        formatoX: function (v) { return NUM.format(v); }, formatoY: function (v, tip) { return tip ? NUM2.format(v) + ' s' : NUM.format(v); },
        series: columnas.map(function (c, k) { return { nombre: nombreSerie(c), color: colores[k], puntos: d.filas.map(function (f) { return [f[0], f[k + 1] / 1000]; }) }; })
      });
      var ref = 0;
      d.cab.slice(1).forEach(function (c, k) { if (/secuencial|^seq|^p1_/i.test(c)) ref = k; });
      var otras = columnas.map(function (c, k) { return k; }).filter(function (k) { return k !== ref; });
      if (otras.length) {
        g2.appendChild(h('p', { class: 'w-nota', style: 'margin-top: .6rem' }, 'Aceleración respecto a «' + nombreSerie(d.cab[ref + 1]) + '» (más alto = mejor; 1 = igual de rápido):'));
        graficoLineas(g2, {
          titulo: 'Aceleración', ejeX: 'Número de imágenes', ejeY: 'Aceleración (veces)', yMin: 0, nombreX: '',
          formatoY: function (v, tip) { return tip ? NUM2.format(v) + 'x' : NUM.format(v); },
          series: otras.map(function (k) { return { nombre: nombreSerie(d.cab[k + 1]), color: colores[k], puntos: d.filas.map(function (f) { return [f[0], f[ref + 1] / f[k + 1]]; }) }; })
        });
      }
      // tabla
      var t = h('table', { class: 'w-tabla' });
      var cabecera = ['Imágenes'].concat(columnas.map(function (c) { return nombreSerie(c) + ' (s)'; })).concat(otras.map(function (k) { return 'Aceleración ' + nombreSerie(d.cab[k + 1]); })).concat(otras.map(function (k) { var m = /^p(\d+)/i.exec(d.cab[k + 1]); return m ? 'Eficiencia ' + m[1] + ' proc.' : null; }).filter(Boolean));
      t.appendChild(h('thead', null, h('tr', null, cabecera.map(function (x) { return h('th', null, x); }))));
      var tb = h('tbody'), tsv = [cabecera.join('\t')];
      d.filas.forEach(function (f) {
        var celdas = [String(f[0])].concat(columnas.map(function (c, k) { return NUM2.format(f[k + 1] / 1000); }))
          .concat(otras.map(function (k) { return NUM2.format(f[ref + 1] / f[k + 1]); }))
          .concat(otras.map(function (k) { var m = /^p(\d+)/i.exec(d.cab[k + 1]); return m ? Math.round(100 * f[ref + 1] / f[k + 1] / parseInt(m[1], 10)) + ' %' : null; }).filter(function (x) { return x != null; }));
        tb.appendChild(h('tr', null, celdas.map(function (x) { return h('td', null, x); })));
        tsv.push(celdas.join('\t'));
      });
      t.appendChild(tb);
      tablaZona.appendChild(t);
      ultimaTabla = tsv.join('\n');
    }
    dibujar();
  }

  var WIDGETS = { planificador: widgetPlanificador, amdahl: widgetAmdahl, carrera: widgetCarrera, tuberia: widgetTuberia, pgm: widgetPgm, grafica: widgetGrafica };

  function iniciarWidgets(raiz) {
    $$('.widget[data-widget]', raiz).forEach(function (w) {
      if (w.getAttribute('data-listo')) return;
      w.setAttribute('data-listo', '1');
      var f = WIDGETS[w.getAttribute('data-widget')];
      if (!f) { w.innerHTML = '<p class="w-error" style="padding: .8rem">Simulador desconocido: ' + escapar(w.getAttribute('data-widget')) + '</p>'; return; }
      try { f(w); } catch (e) { w.innerHTML = '<p class="w-error" style="padding: .8rem">Este simulador no se ha podido cargar: ' + escapar(e.message) + '</p>'; }
    });
  }

  window.Guia = {
    h: h, escapar: escapar, sinTildes: sinTildes, copiarTexto: copiarTexto,
    preparar: function (raiz) { iniciarWidgets(raiz); ponerBotonesCopiar(raiz); }
  };
})();
