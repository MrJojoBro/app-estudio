/* Estudio DAM — interfaz (JavaScript sin dependencias) */
(function () {
  'use strict';

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var h = window.Guia.h;
  var escapar = window.Guia.escapar;
  var sinTildes = window.Guia.sinTildes;

  var vista = $('#vista');
  var menu = $('#menu');

  var estado = {
    claude: null,          // { activado, conectado, mensaje }
    asignatura: null,      // detalle de la asignatura abierta
    rutaActual: null,
    plegados: {},          // { 'PSP': { 'tema-2': true } } temas plegados por el usuario en el menú
    menuTema: null         // 'PSP/tema-2': tema de la última página dibujada en el menú
  };

  /* ================================================================
     Utilidades
     ================================================================ */
  function api(url, opciones) {
    opciones = opciones || {};
    if (opciones.body && typeof opciones.body !== 'string') {
      opciones.body = JSON.stringify(opciones.body);
      opciones.headers = Object.assign({ 'Content-Type': 'application/json' }, opciones.headers || {});
    }
    return fetch(url, opciones).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (datos) {
        if (!r.ok) { var e = new Error(datos.mensaje || datos.error || ('Error ' + r.status)); e.estado = r.status; e.datos = datos; throw e; }
        return datos;
      });
    });
  }

  function fechaCorta(iso) {
    if (!iso) return 'nunca';
    var d = new Date(iso);
    var hoy = new Date();
    var dias = Math.floor((new Date(hoy.toDateString()) - new Date(d.toDateString())) / 86400000);
    var hora = d.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });
    if (dias === 0) return 'hoy, ' + hora;
    if (dias === 1) return 'ayer, ' + hora;
    if (dias < 7) return 'hace ' + dias + ' días';
    return d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  function html(cadena) {
    var t = document.createElement('template');
    t.innerHTML = cadena;
    return t.content;
  }

  function barra(porcentaje) {
    return h('div', { class: 'barra', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(porcentaje) },
      h('span', { style: 'width:' + porcentaje + '%' }));
  }

  function cabecera(antetitulo, titulo, entradilla, meta) {
    return h('header', { class: 'cabecera-pagina' },
      antetitulo ? h('p', { class: 'antetitulo' }, antetitulo) : null,
      h('h1', null, titulo),
      entradilla ? h('p', { class: 'entradilla' }, entradilla) : null,
      meta && meta.length ? h('ul', { class: 'meta' }, meta.map(function (m) { return h('li', null, m); })) : null);
  }

  function vacio(titulo, texto) {
    return h('div', { class: 'vacio' }, h('strong', null, titulo), texto ? h('span', null, texto) : null);
  }

  // Aviso del estado de la conexión con Claude, con los botones para conectar o desconectar.
  // La conexión usa Claude Code con la sesión de la suscripción del usuario (nunca la API).
  function avisoClaude(extra) {
    var c = estado.claude || { activado: false, conectado: false, mensaje: '' };
    var titulo = c.conectado ? 'Claude conectado. ' : c.activado ? 'Claude: hay un problema con la conexión. ' : 'Claude: desconectado. ';
    var botones = h('span', { class: 'aviso-claude-botones' });
    function boton(texto, url, metodo) {
      var b = h('button', { class: 'boton', type: 'button' }, texto);
      b.addEventListener('click', function () {
        $$('button', botones).forEach(function (x) { x.disabled = true; });
        b.textContent = 'Comprobando…';
        api(url, { method: metodo })
          .then(function (r) { estado.claude = r.claude; })
          .catch(function (e) { estado.claude = (e.datos && e.datos.claude) || { activado: false, conectado: false, mensaje: e.message }; })
          .then(enrutar);
      });
      return b;
    }
    if (!c.activado) botones.appendChild(boton('Conectar', '/api/claude/activar', 'POST'));
    else {
      if (!c.conectado) botones.appendChild(boton('Volver a comprobar', '/api/estado?comprobar=1', 'GET'));
      botones.appendChild(boton('Desconectar', '/api/claude/desactivar', 'POST'));
    }
    return h('div', { class: 'aviso-claude' + (c.conectado ? ' conectado' : '') },
      h('div', null, h('strong', null, titulo), c.mensaje || '', extra ? ' ' + extra : '', botones));
  }

  function resaltar(raiz) {
    if (window.Prism) {
      $$('pre code[class*="language-"]', raiz).forEach(function (c) { try { window.Prism.highlightElement(c); } catch (e) { /* nada */ } });
    }
  }

  function poner(nodos, titulo) {
    vista.innerHTML = '';
    (Array.isArray(nodos) ? nodos : [nodos]).forEach(function (n) { if (n) vista.appendChild(n); });
    document.title = (titulo ? titulo + ' · ' : '') + 'Estudio DAM';
    resaltar(vista);
    window.Guia.preparar(vista);
  }

  function ruta(s) { return '#/a/' + encodeURIComponent(s); }

  /* ================================================================
     Menú lateral
     ================================================================ */
  function enlaceNav(href, texto, actual, extra) {
    var a = h('a', { class: 'nav-enlace', href: href }, h('span', null, texto), extra || h('span'));
    if (actual) a.setAttribute('aria-current', 'page');
    return a;
  }

  function menuInicio(asignaturas) {
    menu.innerHTML = '';
    menu.appendChild(h('div', { class: 'marca' }, h('span', { class: 'marca-curso' }, '2º DAM'), h('a', { class: 'marca-nombre', href: '#/' }, 'Estudio DAM')));
    var grupos = [
      { titulo: 'Asignaturas', lista: (asignaturas || []).filter(function (a) { return a.tipo !== 'conjuntas'; }) },
      { titulo: 'Tareas conjuntas', lista: (asignaturas || []).filter(function (a) { return a.tipo === 'conjuntas'; }) }
    ];
    grupos.forEach(function (grupo) {
      if (!grupo.lista.length) return;
      var g = h('div', { class: 'nav-grupo' }, h('p', { class: 'nav-grupo-titulo' }, grupo.titulo));
      grupo.lista.forEach(function (a) {
        var e = enlaceNav(ruta(a.siglas), a.nombre, false, h('span', { class: 'nav-cuenta' }, a.siglas));
        e.style.setProperty('--color-asig', a.color || '');
        e.firstChild.prepend(h('span', { class: 'marca-color' }));
        g.appendChild(e);
      });
      menu.appendChild(g);
    });
    $('#marca-movil').textContent = 'Estudio DAM';
  }

  function menuAsignatura(seccion, temaActual, paginaActual) {
    var a = estado.asignatura;
    var base = ruta(a.siglas);
    menu.innerHTML = '';
    menu.style.setProperty('--color-asig', a.color || '');
    menu.appendChild(h('a', { class: 'volver', href: '#/' }, '← Todas las asignaturas'));
    menu.appendChild(h('div', { class: 'marca' },
      h('span', { class: 'marca-curso' }, h('span', { class: 'marca-color' }), (a.curso || '2º DAM') + ' · ' + a.siglas),
      h('a', { class: 'marca-nombre', href: base }, a.nombre)));

    var caja = h('input', { id: 'buscar', type: 'search', placeholder: 'Buscar en ' + a.siglas + '…', 'aria-label': 'Buscar en la asignatura', autocomplete: 'off' });
    var resultados = h('ul', { id: 'resultados', class: 'resultados' });
    menu.appendChild(h('div', { class: 'buscador' }, caja, resultados));
    prepararBuscador(caja, resultados);

    var p = a.progreso;
    menu.appendChild(h('div', { class: 'progreso-global' },
      h('span', { id: 'progreso-texto' }, p.paginas ? (p.estudiadas + ' de ' + p.paginas + ' páginas estudiadas') : 'Sin temas todavía'),
      h('div', { class: 'barra' }, h('span', { id: 'progreso-barra', style: 'width:' + p.porcentajeEstudiado + '%' }))));

    var nav = h('nav', { 'aria-label': 'Secciones de la asignatura' });

    var gTemario = h('div', { class: 'nav-grupo' }, h('p', { class: 'nav-grupo-titulo' }, 'Temario'));
    gTemario.appendChild(enlaceNav(base, 'Resumen y registro', seccion === 'resumen'));
    var plegados = estado.plegados[a.siglas] || (estado.plegados[a.siglas] = {});
    // Si llegas a una página de un tema plegado desde otro sitio (otro tema, el buscador, un enlace),
    // ese tema se despliega. Si cambias de página dentro del mismo tema, se respeta lo que plegaste.
    var claveMenu = paginaActual ? a.siglas + '/' + temaActual : null;
    if (claveMenu && claveMenu !== estado.menuTema) delete plegados[temaActual];
    estado.menuTema = claveMenu;
    a.temas.forEach(function (t) {
      var primera = t.paginas[0];
      var tieneSub = temaActual === t.id;
      var desplegado = tieneSub && !plegados[t.id];
      var flecha = h('span', { class: 'nav-flecha', 'aria-hidden': 'true' }, desplegado ? '▾' : '▸');
      var titulo = enlaceNav(primera ? base + '/tema/' + t.id + '/' + primera.id : base, (t.numero != null ? t.numero + ' · ' : '') + t.titulo,
        temaActual === t.id && !paginaActual, h('span', { class: 'nav-cuenta' }, t.estudiadas + '/' + t.paginas.length));
      titulo.classList.add('nav-tema');
      titulo.firstChild.prepend(flecha);
      titulo.setAttribute('aria-expanded', desplegado ? 'true' : 'false');
      gTemario.appendChild(titulo);
      if (!tieneSub) return; // plegado y sin páginas dibujadas: al pulsarlo se va a su primera página, como siempre
      var sub = h('div', { class: 'nav-subgrupo', id: 'nav-sub-' + t.id });
      sub.hidden = !desplegado;
      titulo.setAttribute('aria-controls', sub.id);
      var grupoPrevio = null;
      t.paginas.forEach(function (pg) {
        if (pg.grupo && pg.grupo !== grupoPrevio) { sub.appendChild(h('p', { class: 'nav-grupo-titulo' }, pg.grupo)); grupoPrevio = pg.grupo; }
        sub.appendChild(enlaceNav(base + '/tema/' + t.id + '/' + pg.id, pg.titulo, pg.id === paginaActual,
          h('span', { class: 'nav-hecho' + (pg.estudiada ? ' si' : ''), 'aria-hidden': 'true', 'data-hecho': t.id + '/' + pg.id })));
      });
      gTemario.appendChild(sub);
      // Pulsar el título de este tema lo pliega o lo despliega sin cambiar de página
      titulo.addEventListener('click', function (ev) {
        if (ev.button !== 0 || ev.ctrlKey || ev.metaKey || ev.shiftKey || ev.altKey) return;
        ev.preventDefault();
        var abrir = sub.hidden;
        sub.hidden = !abrir;
        if (abrir) delete plegados[t.id]; else plegados[t.id] = true;
        titulo.setAttribute('aria-expanded', abrir ? 'true' : 'false');
        flecha.textContent = abrir ? '▾' : '▸';
      });
    });
    nav.appendChild(gTemario);

    var gEstudiar = h('div', { class: 'nav-grupo' }, h('p', { class: 'nav-grupo-titulo' }, 'Estudiar'));
    gEstudiar.appendChild(enlaceNav(base + '/repaso', 'Preguntas de repaso', seccion === 'repaso', h('span', { class: 'nav-cuenta' }, p.dominadas + '/' + p.preguntas)));
    gEstudiar.appendChild(enlaceNav(base + '/ejemplos', 'Ejemplos', seccion === 'ejemplos'));
    gEstudiar.appendChild(enlaceNav(base + '/ejercicios', 'Ejercicios registrados', seccion === 'ejercicios'));
    nav.appendChild(gEstudiar);

    var gClaude = h('div', { class: 'nav-grupo' }, h('p', { class: 'nav-grupo-titulo' }, 'Con Claude'));
    gClaude.appendChild(enlaceNav(base + '/chat', 'Chat con Claude', seccion === 'chat'));
    gClaude.appendChild(enlaceNav(base + '/examenes', 'Generador de exámenes', seccion === 'examenes'));
    nav.appendChild(gClaude);

    var gRef = h('div', { class: 'nav-grupo' }, h('p', { class: 'nav-grupo-titulo' }, 'Referencia'));
    gRef.appendChild(enlaceNav(base + '/chuleta', 'Chuleta', seccion === 'chuleta'));
    gRef.appendChild(enlaceNav(base + '/glosario', 'Glosario español–inglés', seccion === 'glosario'));
    gRef.appendChild(enlaceNav(base + '/enlaces', 'Enlaces oficiales', seccion === 'enlaces'));
    nav.appendChild(gRef);

    menu.appendChild(nav);
    $('#marca-movil').textContent = a.siglas + ' · Estudio DAM';
  }

  function actualizarProgresoMenu(progreso) {
    if (!estado.asignatura) return;
    estado.asignatura.progreso = progreso;
    var t = $('#progreso-texto'), b = $('#progreso-barra');
    if (t) t.textContent = progreso.estudiadas + ' de ' + progreso.paginas + ' páginas estudiadas';
    if (b) b.style.width = progreso.porcentajeEstudiado + '%';
  }

  /* ---------------- Buscador ---------------- */
  function prepararBuscador(caja, lista) {
    var temporizador = null, ultima = '';
    caja.addEventListener('input', function () {
      clearTimeout(temporizador);
      temporizador = setTimeout(function () {
        var q = caja.value.trim();
        if (q === ultima) return;
        ultima = q;
        lista.innerHTML = '';
        if (q.length < 2) return;
        api('/api/asignaturas/' + estado.asignatura.siglas + '/buscar?q=' + encodeURIComponent(q)).then(function (hits) {
          if (caja.value.trim() !== q) return;
          lista.innerHTML = '';
          if (!hits.length) { lista.appendChild(h('li', null, h('small', null, 'Sin resultados'))); return; }
          var palabras = sinTildes(q).split(/\s+/).filter(Boolean);
          hits.forEach(function (hit) {
            var destino = hit.ubicacion === 'tema'
              ? ruta(estado.asignatura.siglas) + '/tema/' + hit.tema + '/' + hit.pagina + (hit.ancla && hit.ancla !== hit.pagina ? '/' + hit.ancla : '')
              : ruta(estado.asignatura.siglas) + '/' + hit.ubicacion + (hit.ancla && hit.ancla !== hit.ubicacion ? '/' + hit.ancla : '');
            var a = h('a', { href: destino }, h('small', null, hit.donde || ''), h('span', { html: marcar(hit.titulo, palabras) }),
              h('small', { html: marcar(hit.fragmento, palabras) }));
            lista.appendChild(h('li', null, a));
          });
        }).catch(function () { /* nada */ });
      }, 180);
    });
  }

  function marcar(texto, palabras) {
    var plano = sinTildes(texto);
    var trozos = [], i = 0;
    while (i < texto.length) {
      var mejor = -1, largo = 0;
      palabras.forEach(function (w) { var p = plano.indexOf(w, i); if (p >= 0 && (mejor < 0 || p < mejor)) { mejor = p; largo = w.length; } });
      if (mejor < 0) { trozos.push(escapar(texto.slice(i))); break; }
      trozos.push(escapar(texto.slice(i, mejor)), '<mark>' + escapar(texto.slice(mejor, mejor + largo)) + '</mark>');
      i = mejor + largo;
    }
    return trozos.join('');
  }

  /* ================================================================
     Enrutado
     ================================================================ */
  function cargarAsignatura(siglas, forzar) {
    if (!forzar && estado.asignatura && estado.asignatura.siglas === siglas) return Promise.resolve(estado.asignatura);
    var cambia = !estado.asignatura || estado.asignatura.siglas !== siglas;
    return api('/api/asignaturas/' + encodeURIComponent(siglas)).then(function (a) {
      estado.asignatura = a;
      if (cambia) api('/api/asignaturas/' + encodeURIComponent(siglas) + '/acceso', { method: 'POST' }).catch(function () {});
      return a;
    });
  }

  function enrutar() {
    var hash = location.hash || '#/';
    if (hash.indexOf('#/') !== 0) return; // anclas sueltas: las gestiona el navegador
    var partes = hash.slice(2).split('?')[0].split('/').map(decodeURIComponent);
    var query = new URLSearchParams(hash.split('?')[1] || '');
    $('.menu').classList.remove('abierto');
    $('#abrir-menu').setAttribute('aria-expanded', 'false');

    if (!partes[0]) { estado.asignatura = null; return vistaInicio(); }
    if (partes[0] !== 'a' || !partes[1]) return vistaNoEncontrada();
    var siglas = partes[1], seccion = partes[2] || 'resumen';

    cargarAsignatura(siglas).then(function () {
      switch (seccion) {
        case 'resumen': return vistaResumen();
        case 'tema': return vistaPagina(partes[3], partes[4], partes[5]);
        case 'repaso': return vistaRepaso();
        case 'ejemplos': return vistaEjemplos();
        case 'ejercicios': return vistaEjercicios(partes[3]);
        case 'chat': return vistaChat(query.get('tema'), partes[3]);
        case 'examenes': return partes[3] ? vistaExamen(partes[3]) : vistaExamenes();
        case 'chuleta': case 'glosario': case 'enlaces': return vistaReferencia(seccion, partes[3]);
        default: return vistaNoEncontrada();
      }
    }).catch(function (e) { mostrarError(e); });
  }

  function mostrarError(e) {
    menuInicio([]);
    poner([cabecera(null, 'Algo ha fallado'), h('p', { class: 'error-vista' }, e.message), h('p', null, h('a', { href: '#/' }, 'Volver al inicio'))], 'Error');
  }

  function vistaNoEncontrada() {
    poner([cabecera(null, 'Página no encontrada'), h('p', null, h('a', { href: '#/' }, 'Volver al inicio'))], 'No encontrada');
  }

  function irA(ancla) {
    if (!ancla) { window.scrollTo(0, 0); return; }
    var el = document.getElementById(ancla);
    if (el) el.scrollIntoView({ block: 'start' }); else window.scrollTo(0, 0);
  }

  // Los enlaces internos de las guías son "#id". Se traducen a la ruta de la página que contiene ese id.
  document.addEventListener('click', function (ev) {
    var a = ev.target.closest && ev.target.closest('a[href^="#"]');
    if (!a) return;
    var href = a.getAttribute('href');
    // Enlace a la misma ruta (p. ej. «Volver al repaso» desde una sesión): se vuelve a pintar la vista
    if (href.indexOf('#/') === 0 && href === (location.hash || '#/') && !a.target) { ev.preventDefault(); enrutar(); return; }
    if (!vista.contains(a)) return;
    if (href.indexOf('#/') === 0 || href === '#') return;
    var id = decodeURIComponent(href.slice(1));
    ev.preventDefault();
    var asig = estado.asignatura;
    var destino = asig && asig.anclas && asig.anclas[id];
    if (destino && destino.tema) {
      location.hash = ruta(asig.siglas) + '/tema/' + destino.tema + '/' + destino.pagina + (id !== destino.pagina ? '/' + id : '');
    } else if (destino && destino.referencia) {
      location.hash = ruta(asig.siglas) + '/' + destino.referencia + (id !== destino.referencia ? '/' + id : '');
    } else if (document.getElementById(id)) {
      irA(id);
    }
  });

  /* ================================================================
     Vista: inicio
     ================================================================ */
  function vistaInicio() {
    return api('/api/asignaturas').then(function (lista) {
      menuInicio(lista);
      var rejilla = h('div', { class: 'asignaturas' });
      var rejillaConjuntas = h('div', { class: 'asignaturas' });
      lista.forEach(function (a) {
        var p = a.progreso;
        var esConjuntas = a.tipo === 'conjuntas';
        var t = h('a', { class: 'tarjeta-asig', href: ruta(a.siglas) },
          h('span', { class: 'siglas' }, a.siglas),
          h('span', { class: 'nombre' }, a.nombre),
          esConjuntas && (a.asignaturas || []).length ? chipsAsignaturas(a.asignaturas, false) : null);
        t.style.setProperty('--color-asig', a.color || '');
        if (a.error) t.appendChild(h('span', { class: 'sin-material error-vista' }, a.error));
        if (p.sinMaterial) {
          t.appendChild(h('span', { class: 'sin-material' }, 'Sin material todavía: sube tus apuntes a teoria/ y pulsa Registrar.'));
        } else {
          t.appendChild(h('div', { class: 'medida' },
            h('div', { class: 'fila' }, h('span', null, 'Temario estudiado'), h('span', null, p.porcentajeEstudiado + ' %')), barra(p.porcentajeEstudiado)));
          t.appendChild(h('div', { class: 'medida' },
            h('div', { class: 'fila' }, h('span', null, 'Preguntas dominadas'), h('span', null, p.dominadas + ' de ' + p.preguntas)), barra(p.porcentajeDominadas)));
        }
        t.appendChild(h('span', { class: 'acceso' }, 'Último acceso: ' + fechaCorta(p.ultimoAcceso)));
        (esConjuntas ? rejillaConjuntas : rejilla).appendChild(t);
      });
      poner([
        cabecera('2º DAM · Estudio', 'Tus asignaturas', 'Elige una asignatura para estudiar su temario, repasar con preguntas, ver ejemplos y tus ejercicios. Tu progreso se guarda en esta aplicación.'),
        avisoClaude(),
        rejilla,
        rejillaConjuntas.childNodes.length ? h('h2', { id: 'inicio-conjuntas', class: 'titulo-seccion-conjuntas' }, 'Tareas conjuntas') : null,
        rejillaConjuntas.childNodes.length ? rejillaConjuntas : null,
        h('p', { class: 'nota-pequena' }, 'Para añadir una asignatura, crea una carpeta en materiales/ con su asignatura.json y las carpetas teoria/, ejercicios/ y generado/.')
      ], 'Inicio');
    }).catch(mostrarError);
  }

  /* ================================================================
     Vista: resumen de la asignatura y registro
     ================================================================ */
  function vistaResumen() {
    var a = estado.asignatura, p = a.progreso;
    menuAsignatura('resumen');
    var nodos = [cabecera((a.curso || '2º DAM') + ' · ' + a.siglas, a.nombre,
      p.sinMaterial ? 'Esta asignatura todavía no tiene material.' : 'Resumen de la asignatura: temario, tu progreso y el registro del material.')];

    nodos.push(h('div', { class: 'cifras' },
      cifra(p.temas, p.temas === 1 ? 'tema' : 'temas'),
      cifra(p.estudiadas + '/' + p.paginas, 'páginas estudiadas'),
      cifra(p.dominadas + '/' + p.preguntas, 'preguntas dominadas'),
      cifra(p.ficheros, 'ficheros registrados')));

    if (p.sinMaterial) {
      nodos.push(h('div', { class: 'caja nota' }, h('p', { class: 'caja-titulo' }, 'Sin material todavía'),
        h('p', null, 'Sube tus apuntes a ', h('code', null, 'materiales/' + a.siglas + '/teoria/'), ' y tus prácticas a ', h('code', null, 'materiales/' + a.siglas + '/ejercicios/'), ', y pulsa «Registrar / actualizar material».'),
        h('p', null, 'Las guías de los temas, las preguntas y los ejemplos se guardan en ', h('code', null, 'materiales/' + a.siglas + '/generado/'), '.')));
    }

    if (a.temas.length) {
      nodos.push(h('h2', { id: 'resumen-temario' }, 'Temario'));
      var lista = h('div', { class: 'lista-temas' });
      a.temas.forEach(function (t) {
        var pct = t.paginas.length ? Math.round(100 * t.estudiadas / t.paginas.length) : 0;
        lista.appendChild(h('a', { class: 'tema-fila', href: t.paginas[0] ? ruta(a.siglas) + '/tema/' + t.id + '/' + t.paginas[0].id : ruta(a.siglas) },
          h('span', { class: 'tema-num' }, t.numero != null ? String(t.numero) : '·'),
          h('div', null, h('strong', null, t.titulo), t.descripcion ? h('p', null, t.descripcion) : null,
            h('div', { class: 'medida' }, h('div', { class: 'fila' }, h('span', null, t.estudiadas + ' de ' + t.paginas.length + ' páginas estudiadas'), h('span', null, pct + ' %')), barra(pct)))));
      });
      nodos.push(lista);
    }

    // Registro
    nodos.push(h('h2', { id: 'resumen-registro' }, 'Registro del material'));
    nodos.push(h('p', null, 'Revisa ', h('code', null, 'teoria/'), ' y ', h('code', null, 'ejercicios/'), ' (detecta ficheros nuevos, modificados o eliminados por su hash) y vuelve a cargar lo que haya en ', h('code', null, 'generado/'), '.'));
    var conectado = !!(estado.claude && estado.claude.conectado);
    nodos.push(avisoClaude(conectado ? '' : 'Sin conexión, el registro solo detecta los cambios y carga el contenido de generado/.'));
    var log = h('pre', { class: 'terminal registro-log', hidden: true }, h('code'));
    var boton = h('button', { class: 'boton primario', type: 'button' }, 'Registrar / actualizar material');
    var ultimo = h('span', { class: 'nota-pequena' }, a.ultimoRegistro ? 'Último registro: ' + fechaCorta(a.ultimoRegistro.fecha) : 'Todavía no se ha registrado nunca.');
    var analizar = h('input', { type: 'checkbox', checked: true });
    boton.addEventListener('click', function () { registrar(boton, log, ultimo, conectado && analizar.checked); });
    nodos.push(h('div', { class: 'fila-botones' }, boton, ultimo));
    if (conectado) {
      nodos.push(h('label', { class: 'casilla-claude' }, analizar,
        ' Analizar con Claude los ficheros nuevos o modificados y escribir su guía en generado/ (puede tardar bastante y gasta del uso de tu plan).'));
    }
    nodos.push(log);

    // RA
    var ra = (a.ra || []).filter(function (r) { return r.descripcion || (r.criterios || []).some(function (c) { return c.descripcion; }); });
    nodos.push(h('h2', { id: 'resumen-ra' }, 'Resultados de aprendizaje'));
    if (!ra.length) {
      nodos.push(h('p', { class: 'nota-pequena' }, 'Todavía no hay RA. Rellénalos en ', h('code', null, 'materiales/' + a.siglas + '/asignatura.json'), '.'));
    } else {
      ra.forEach(function (r) {
        nodos.push(h('p', null, h('strong', null, r.codigo + '. '), r.descripcion));
        var crit = (r.criterios || []).filter(function (c) { return c.descripcion; });
        if (crit.length) {
          nodos.push(h('div', { class: 'tabla' }, h('table', null,
            h('thead', null, h('tr', null, h('th', null, 'Criterio'), h('th', null, 'Descripción'))),
            h('tbody', null, crit.map(function (c) { return h('tr', null, h('td', null, c.letra), h('td', null, c.descripcion)); })))));
        }
      });
    }
    poner(nodos, a.siglas);
  }

  function cifra(valor, texto) { return h('div', { class: 'cifra' }, h('b', null, String(valor)), h('span', null, texto)); }

  function registrar(boton, log, ultimo, conClaude) {
    var codigo = $('code', log);
    codigo.innerHTML = '';
    log.hidden = false;
    boton.disabled = true;
    var linea = function (texto, clase) {
      codigo.appendChild(h('span', { class: clase || '' }, texto + '\n'));
      log.scrollTop = log.scrollHeight;
    };
    linea('> Registrando ' + estado.asignatura.siglas + '…', 'ok');
    var fuente = new EventSource('/api/asignaturas/' + encodeURIComponent(estado.asignatura.siglas) + '/registrar' + (conClaude ? '?analizar=1' : ''));
    fuente.addEventListener('log', function (e) { var t = JSON.parse(e.data); linea(t, /^Aviso|pendiente/.test(t) ? 'aviso' : ''); });
    fuente.addEventListener('fin', function (e) {
      fuente.close();
      var r = JSON.parse(e.data);
      linea('Hecho: ' + r.ficheros.nuevos.length + ' nuevos, ' + r.ficheros.modificados.length + ' modificados, ' + r.ficheros.eliminados.length + ' eliminados' +
        ((r.ficheros.pendientes || []).length ? ', ' + r.ficheros.pendientes.length + ' pendientes de un análisis anterior' : '') + ' · ' +
        r.contenido.temas + ' temas, ' + r.contenido.paginas + ' páginas, ' + r.contenido.preguntas + ' preguntas.', 'ok');
      ultimo.textContent = 'Último registro: ' + fechaCorta(r.fecha);
      boton.disabled = false;
      cargarAsignatura(estado.asignatura.siglas, true).then(function () { menuAsignatura('resumen'); });
    });
    fuente.addEventListener('error', function (e) {
      fuente.close();
      linea('Error: ' + (e.data ? JSON.parse(e.data) : 'se ha cortado la conexión con el servidor'), 'aviso');
      boton.disabled = false;
    });
  }

  /* ================================================================
     Vista: página de un tema
     ================================================================ */
  function vistaPagina(idTema, idPagina, ancla) {
    var a = estado.asignatura;
    menuAsignatura('tema', idTema, idPagina);
    return api('/api/asignaturas/' + a.siglas + '/temas/' + encodeURIComponent(idTema) + '/paginas/' + encodeURIComponent(idPagina)).then(function (p) {
      var base = ruta(a.siglas) + '/tema/' + idTema + '/';
      var seccion = h('section', { class: 'pagina', id: p.id });
      seccion.appendChild(h('div', { class: 'herramientas-pagina' },
        h('a', { href: ruta(a.siglas) + '/chat?tema=' + encodeURIComponent(idTema) }, 'Preguntar a Claude sobre este tema')));
      seccion.appendChild(html(p.html));

      var casilla = h('input', { type: 'checkbox', id: 'hecha-' + p.id });
      casilla.checked = p.estudiada;
      casilla.addEventListener('change', function () {
        api('/api/asignaturas/' + a.siglas + '/temas/' + encodeURIComponent(idTema) + '/paginas/' + encodeURIComponent(idPagina) + '/estudiada',
          { method: 'PUT', body: { estudiada: casilla.checked } }).then(function (r) {
          var t = a.temas.filter(function (x) { return x.id === idTema; })[0];
          if (t) {
            t.paginas.forEach(function (pg) { if (pg.id === idPagina) pg.estudiada = casilla.checked; });
            t.estudiadas = t.paginas.filter(function (pg) { return pg.estudiada; }).length;
          }
          var punto = $('[data-hecho="' + idTema + '/' + idPagina + '"]');
          if (punto) punto.classList.toggle('si', casilla.checked);
          actualizarProgresoMenu(r.progreso);
        }).catch(function (e) { casilla.checked = !casilla.checked; alertaSuave(e.message); });
      });
      seccion.appendChild(h('div', { class: 'pie-pagina' },
        h('label', { class: 'marcar', for: 'hecha-' + p.id }, casilla, 'Marcar como estudiada'),
        h('nav', { class: 'paginacion', 'aria-label': 'Paginación' },
          p.anterior ? h('a', { href: base + p.anterior.id }, h('small', null, 'Anterior'), p.anterior.titulo) : null,
          p.siguiente ? h('a', { href: base + p.siguiente.id }, h('small', null, 'Siguiente'), p.siguiente.titulo) : null)));
      poner(seccion, p.titulo + ' · ' + a.siglas);
      irA(ancla);
    }).catch(function (e) { poner([cabecera(a.siglas, 'Página no encontrada'), h('p', { class: 'error-vista' }, e.message)], 'No encontrada'); });
  }

  function alertaSuave(texto) {
    var aviso = h('div', { class: 'caja cuidado', role: 'alert' }, h('p', { class: 'caja-titulo' }, 'No se ha podido guardar'), h('p', null, texto));
    vista.prepend(aviso);
    setTimeout(function () { aviso.remove(); }, 5000);
  }

  /* ================================================================
     Vista: referencia (chuleta, glosario, enlaces)
     ================================================================ */
  var NOMBRES_REF = { chuleta: 'Chuleta', glosario: 'Glosario español–inglés', enlaces: 'Enlaces oficiales' };
  function vistaReferencia(tipo, ancla) {
    var a = estado.asignatura;
    menuAsignatura(tipo);
    return api('/api/asignaturas/' + a.siglas + '/referencia/' + tipo).then(function (r) {
      if (!r.html) {
        return poner([cabecera(a.siglas, NOMBRES_REF[tipo]),
          vacio('Todavía no hay ' + NOMBRES_REF[tipo].toLowerCase(), 'Se genera al cargar la teoría de la asignatura (fichero generado/' + tipo + '.html).')], NOMBRES_REF[tipo]);
      }
      var seccion = h('section', { class: 'pagina', id: tipo });
      seccion.appendChild(html(r.html));
      poner(seccion, NOMBRES_REF[tipo] + ' · ' + a.siglas);
      irA(ancla);
    });
  }

  /* ================================================================
     Vista: preguntas de repaso
     ================================================================ */
  var TIPOS = { test: 'Test', vf: 'Verdadero o falso', corta: 'Respuesta corta', completar: 'Completar' };

  function vistaRepaso() {
    var a = estado.asignatura;
    menuAsignatura('repaso');
    return api('/api/asignaturas/' + a.siglas + '/preguntas/resumen').then(function (resumen) {
      var nodos = [cabecera(a.siglas + ' · Repaso', 'Preguntas de repaso', 'Responde, comprueba y repasa lo que falles. Cada respuesta se guarda: una pregunta está dominada cuando la última vez la acertaste.')];
      if (!resumen.length) {
        nodos.push(vacio('Todavía no hay preguntas', 'Se generan al cargar la teoría (ficheros de generado/preguntas/).'));
        nodos.push(botonGenerarPreguntas(a.temas[0] && a.temas[0].id));
        return poner(nodos, 'Repaso · ' + a.siglas);
      }
      nodos.push(h('div', { class: 'tabla' }, h('table', null,
        h('thead', null, h('tr', null, h('th', null, 'Tema'), h('th', null, 'Preguntas'), h('th', null, 'Dominadas'), h('th', null, 'Falladas'), h('th', null, 'Sin responder'), h('th', null, 'Progreso'))),
        h('tbody', null, resumen.map(function (r) {
          return h('tr', null, h('td', null, (r.numero != null ? r.numero + ' · ' : '') + r.titulo), h('td', null, String(r.total)), h('td', null, String(r.dominadas)),
            h('td', null, String(r.falladas)), h('td', null, String(r.sinResponder)),
            h('td', { style: 'white-space:nowrap' }, h('span', { class: 'mini-barra' }, barra(r.porcentaje)), ' ' + r.porcentaje + ' %'));
        })))));

      // Configuración de la sesión
      var temas = h('fieldset', null, h('legend', null, 'Temas'), resumen.map(function (r, i) {
        return h('label', null, h('input', { type: 'checkbox', name: 'tema', value: r.tema || '', checked: true }), (r.numero != null ? r.numero + ' · ' : '') + r.titulo);
      }));
      var modo = h('select', { name: 'modo' },
        h('option', { value: 'no-dominadas' }, 'Las que no domino'),
        h('option', { value: 'todas' }, 'Todas'),
        h('option', { value: 'falladas' }, 'Solo las falladas'),
        h('option', { value: 'sin-responder' }, 'Solo las que no he respondido'));
      var origen = h('select', { name: 'origen' }, h('option', { value: '' }, 'Teoría y prácticas'), h('option', { value: 'teoria' }, 'Solo teoría'), h('option', { value: 'practica' }, 'Solo prácticas'));
      var cuantas = h('select', { name: 'cuantas' }, h('option', { value: '10' }, '10'), h('option', { value: '20' }, '20'), h('option', { value: '0' }, 'Todas'));
      var errores = h('p', { class: 'errores' });
      var empezar = h('button', { class: 'boton primario', type: 'submit' }, 'Empezar');
      var form = h('form', { class: 'formulario' }, temas,
        h('div', { class: 'campos' },
          h('label', { class: 'campo' }, h('span', null, 'Qué preguntas'), modo),
          h('label', { class: 'campo' }, h('span', null, 'De dónde'), origen),
          h('label', { class: 'campo' }, h('span', null, 'Cuántas'), cuantas)),
        errores, h('div', null, empezar));
      form.addEventListener('submit', function (ev) {
        ev.preventDefault();
        var elegidos = $$('input[name="tema"]:checked', form).map(function (c) { return c.value; });
        if (!elegidos.length) { errores.textContent = 'Elige al menos un tema.'; return; }
        errores.textContent = '';
        api('/api/asignaturas/' + a.siglas + '/preguntas?temas=' + encodeURIComponent(elegidos.join(',')) + '&modo=' + modo.value + '&origen=' + origen.value)
          .then(function (lista) {
            if (!lista.length) { errores.textContent = 'No hay preguntas con esos filtros. ¡Puede que ya las domines todas!'; return; }
            barajar(lista);
            var n = Number(cuantas.value);
            sesionRepaso(n ? lista.slice(0, n) : lista);
          });
      });
      nodos.push(h('h2', { id: 'repaso-sesion' }, 'Nueva sesión'), form);
      nodos.push(h('h2', { id: 'repaso-generar' }, 'Más preguntas'));
      var selTema = h('select', { class: 'entrada' }, a.temas.map(function (t) { return h('option', { value: t.id }, (t.numero != null ? t.numero + ' · ' : '') + t.titulo); }));
      nodos.push(h('div', { class: 'fila-botones' }, selTema, botonGenerarPreguntas(null, selTema)));
      poner(nodos, 'Repaso · ' + a.siglas);
    });
  }

  function botonGenerarPreguntas(tema, selector) {
    var salida = h('span', { class: 'nota-pequena' });
    var b = h('button', { class: 'boton', type: 'button' }, 'Generar más preguntas de este tema');
    b.addEventListener('click', function () {
      b.disabled = true;
      salida.textContent = 'Claude está preparando 10 preguntas nuevas… (puede tardar unos minutos)';
      api('/api/asignaturas/' + estado.asignatura.siglas + '/preguntas/generar', { method: 'POST', body: { tema: selector ? selector.value : tema } })
        .then(function (r) { salida.textContent = r.nuevas + ' preguntas nuevas añadidas (en ' + r.fichero + '). Ya están en el repaso.'; })
        .catch(function (e) { salida.textContent = e.message; })
        .then(function () { b.disabled = false; });
    });
    return h('span', { class: 'fila-botones', style: 'margin:0' }, b, salida);
  }

  function barajar(lista) {
    for (var i = lista.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = lista[i]; lista[i] = lista[j]; lista[j] = t; }
    return lista;
  }

  function sesionRepaso(lista) {
    var a = estado.asignatura;
    var i = 0, aciertos = 0, falladas = [];
    var cont = h('div');
    poner([cabecera(a.siglas + ' · Repaso', 'Sesión de repaso', lista.length + ' preguntas. Responde primero y después comprueba.'), cont,
      h('p', null, h('a', { href: ruta(a.siglas) + '/repaso' }, 'Terminar y volver al repaso'))], 'Repaso · ' + a.siglas);

    function guardar(q, acierto) {
      if (acierto) aciertos++; else falladas.push(q);
      return api('/api/asignaturas/' + a.siglas + '/preguntas/' + encodeURIComponent(q.id) + '/respuesta', { method: 'POST', body: { acierto: acierto } })
        .catch(function (e) { alertaSuave(e.message); });
    }

    function mostrar() {
      cont.innerHTML = '';
      if (i >= lista.length) return final();
      var q = lista[i];
      var tarjeta = h('div', { class: 'tarjeta-pregunta' },
        h('div', { class: 'contador' }, h('span', null, 'Pregunta ' + (i + 1) + ' de ' + lista.length),
          h('span', null, (TIPOS[q.tipo] || q.tipo) + (q.origen === 'practica' ? ' · de práctica' : ''))),
        h('div', { class: 'enunciado', html: q.enunciado }));
      var zona = h('div');
      tarjeta.appendChild(zona);
      cont.appendChild(tarjeta);

      var siguiente = h('button', { class: 'boton primario', type: 'button' }, i + 1 < lista.length ? 'Siguiente' : 'Ver resultado');
      siguiente.addEventListener('click', function () { i++; mostrar(); window.scrollTo(0, 0); });

      function solucion(acierto, dudoso) {
        var caja = h('div', { class: 'solucion-pregunta' + (dudoso ? '' : acierto ? ' bien' : ' mal') });
        if (!dudoso) caja.appendChild(h('p', { class: 'veredicto' }, acierto ? '¡Bien!' : 'No es correcta.'));
        if (q.respuesta) caja.appendChild(h('div', { html: q.respuesta }));
        if (q.explicacion) caja.appendChild(h('div', { html: q.explicacion }));
        if (q.pagina) {
          caja.appendChild(h('p', null, h('a', { href: ruta(a.siglas) + '/tema/' + q.tema + '/' + q.pagina + (q.ancla ? '/' + q.ancla : ''), target: '_blank' }, 'Ver dónde se explica en el tema')));
        }
        resaltar(caja);
        return caja;
      }

      if (q.tipo === 'test' && q.opciones) {
        var ul = h('ul', { class: 'opciones' });
        q.opciones.forEach(function (op, k) {
          var b = h('button', { type: 'button', html: op });
          b.addEventListener('click', function () {
            var bien = String(k) === String(q.correcta);
            $$('button', ul).forEach(function (x, kk) { x.disabled = true; if (String(kk) === String(q.correcta)) x.classList.add('bien'); });
            if (!bien) b.classList.add('mal');
            guardar(q, bien);
            zona.appendChild(solucion(bien));
            zona.appendChild(siguiente);
          });
          ul.appendChild(h('li', null, b));
        });
        zona.appendChild(ul);
      } else if (q.tipo === 'vf') {
        var ulv = h('ul', { class: 'opciones' });
        [['true', 'Verdadero'], ['false', 'Falso']].forEach(function (par) {
          var b = h('button', { type: 'button' }, par[1]);
          b.addEventListener('click', function () {
            var bien = par[0] === String(q.correcta);
            $$('button', ulv).forEach(function (x, kk) { x.disabled = true; if ((kk === 0 ? 'true' : 'false') === String(q.correcta)) x.classList.add('bien'); });
            if (!bien) b.classList.add('mal');
            guardar(q, bien);
            zona.appendChild(solucion(bien));
            zona.appendChild(siguiente);
          });
          ulv.appendChild(h('li', null, b));
        });
        zona.appendChild(ulv);
      } else if (q.tipo === 'completar') {
        var entrada = h('input', { type: 'text', class: 'entrada', 'aria-label': 'Tu respuesta', style: 'width:100%' });
        var comprobar = h('button', { class: 'boton primario', type: 'button' }, 'Comprobar');
        var hacer = function () {
          var valida = String(q.correcta || '').split('|').map(function (x) { return sinTildes(x.trim()); });
          var bien = valida.indexOf(sinTildes(entrada.value.trim())) >= 0;
          entrada.disabled = true; comprobar.remove();
          guardar(q, bien);
          zona.appendChild(solucion(bien));
          zona.appendChild(siguiente);
        };
        comprobar.addEventListener('click', hacer);
        entrada.addEventListener('keydown', function (e) { if (e.key === 'Enter') hacer(); });
        zona.appendChild(h('div', { class: 'fila-botones' }, entrada, comprobar));
      } else {
        // corta: se escribe (opcional), se ve la respuesta modelo y uno mismo se evalúa
        var texto = h('textarea', { class: 'entrada', placeholder: 'Escribe tu respuesta (opcional) antes de verla…', 'aria-label': 'Tu respuesta' });
        var ver = h('button', { class: 'boton primario', type: 'button' }, 'Ver la respuesta');
        ver.addEventListener('click', function () {
          ver.remove(); texto.readOnly = true;
          zona.appendChild(solucion(null, true));
          var si = h('button', { class: 'boton', type: 'button' }, 'La sabía');
          var no = h('button', { class: 'boton', type: 'button' }, 'No la sabía');
          var elegir = function (bien) { si.disabled = no.disabled = true; (bien ? si : no).classList.add('primario'); guardar(q, bien); botones.appendChild(siguiente); };
          si.addEventListener('click', function () { elegir(true); });
          no.addEventListener('click', function () { elegir(false); });
          var botones = h('div', { class: 'fila-botones' }, h('span', { class: 'nota-pequena' }, '¿La sabías?'), si, no);
          zona.appendChild(botones);
        });
        zona.appendChild(texto);
        zona.appendChild(h('div', { class: 'fila-botones' }, ver));
      }
    }

    function final() {
      var pct = Math.round(100 * aciertos / lista.length);
      cont.appendChild(h('div', { class: 'tarjeta-pregunta' },
        h('p', { class: 'enunciado' }, aciertos + ' de ' + lista.length + ' acertadas (' + pct + ' %)'), barra(pct)));
      var botones = h('div', { class: 'fila-botones' });
      if (falladas.length) {
        var otra = h('button', { class: 'boton primario', type: 'button' }, 'Repetir las ' + falladas.length + ' falladas');
        otra.addEventListener('click', function () { sesionRepaso(barajar(falladas.slice())); });
        botones.appendChild(otra);
      }
      botones.appendChild(h('a', { class: 'boton', href: ruta(a.siglas) + '/repaso', style: 'text-decoration:none' }, 'Volver al repaso'));
      cont.appendChild(botones);
      cargarAsignatura(a.siglas, true).catch(function () {});
    }
    mostrar();
  }

  /* ================================================================
     Vista: ejemplos
     ================================================================ */
  function vistaEjemplos() {
    var a = estado.asignatura;
    menuAsignatura('ejemplos');
    return api('/api/asignaturas/' + a.siglas + '/ejemplos').then(function (datos) {
      var nodos = [cabecera(a.siglas + ' · Ejemplos', 'Ejemplos', 'Programas de ejemplo de la teoría (generado/ejemplos/) y los ejemplos que guardes desde el chat con Claude.')];
      var visor = h('div');
      if (!datos.ficheros.length && !datos.guardados.length) {
        nodos.push(vacio('Todavía no hay ejemplos', 'Se crean al cargar la teoría y las prácticas, o al guardarlos desde el chat.'));
        return poner(nodos, 'Ejemplos · ' + a.siglas);
      }
      function abrir(boton, promesa) {
        $$('.lista-ficheros button', vista).forEach(function (b) { b.removeAttribute('aria-current'); });
        boton.setAttribute('aria-current', 'true');
        promesa.then(function (f) {
          visor.innerHTML = '';
          var codigo = h('code', { class: 'language-' + (f.lenguaje || 'none') });
          codigo.textContent = f.contenido;
          var fig = h('figure', { class: 'codigo' }, h('figcaption', null, f.ruta || f.titulo), h('pre', null, codigo));
          visor.appendChild(fig);
          resaltar(visor);
          window.Guia.preparar(visor);
          if (f.id) {
            var borrar = h('button', { class: 'boton', type: 'button' }, 'Borrar este ejemplo');
            borrar.addEventListener('click', function () {
              if (!confirm('¿Borrar el ejemplo «' + f.titulo + '»?')) return;
              api('/api/asignaturas/' + a.siglas + '/ejemplos/guardados/' + f.id, { method: 'DELETE' }).then(vistaEjemplos);
            });
            visor.appendChild(h('div', { class: 'fila-botones' }, borrar));
          }
          visor.scrollIntoView({ block: 'start', behavior: 'smooth' });
        }).catch(function (e) { visor.textContent = e.message; });
      }
      if (datos.ficheros.length) {
        nodos.push(h('h2', { id: 'ejemplos-teoria' }, 'De la teoría'));
        nodos.push(h('ul', { class: 'lista-ficheros' }, datos.ficheros.map(function (f) {
          var b = h('button', { type: 'button' }, f.ruta);
          b.addEventListener('click', function () { abrir(b, api('/api/asignaturas/' + a.siglas + '/ejemplos/fichero?ruta=' + encodeURIComponent(f.ruta))); });
          return h('li', null, b);
        })));
      }
      if (datos.guardados.length) {
        nodos.push(h('h2', { id: 'ejemplos-guardados' }, 'Guardados desde el chat'));
        nodos.push(h('ul', { class: 'lista-ficheros' }, datos.guardados.map(function (g) {
          var b = h('button', { type: 'button' }, g.titulo + ' · ' + fechaCorta(g.fecha));
          b.addEventListener('click', function () { abrir(b, api('/api/asignaturas/' + a.siglas + '/ejemplos/guardados/' + g.id)); });
          return h('li', null, b);
        })));
      }
      nodos.push(visor);
      poner(nodos, 'Ejemplos · ' + a.siglas);
    });
  }

  /* ================================================================
     Vista: ejercicios registrados
     ================================================================ */
  // Siglas de asignaturas como etiquetas; con enlaces, cada una lleva a su asignatura
  function chipsAsignaturas(lista, conEnlaces) {
    return h('span', { class: 'chips' }, (lista || []).map(function (s) {
      return conEnlaces ? h('a', { class: 'chip-asig', href: ruta(s) }, s) : h('span', { class: 'chip-asig' }, s);
    }));
  }

  function vistaEjercicios(abrir) {
    var a = estado.asignatura;
    menuAsignatura('ejercicios');
    var conjuntas = a.tipo === 'conjuntas' ? Promise.resolve(null) : api('/api/asignaturas/' + a.siglas + '/ejercicios/conjuntas');
    return Promise.all([api('/api/asignaturas/' + a.siglas + '/ejercicios'), conjuntas]).then(function (r) {
      var lista = r[0], combinadas = r[1];
      var nodos = [cabecera(a.siglas + ' · Ejercicios', 'Ejercicios registrados', 'Tus prácticas y ejercicios de materiales/' + a.siglas + '/ejercicios/, con su ficha cuando la haya generado Claude.')];
      if (!lista.length) {
        nodos.push(vacio('Todavía no hay ejercicios', 'Copia cada práctica en su propia carpeta dentro de materiales/' + a.siglas + '/ejercicios/ y pulsa «Registrar / actualizar material» en el resumen.'));
      }
      var abierta = null;
      lista.forEach(function (e) {
        var datos = e.ficheros + ' fichero' + (e.ficheros === 1 ? '' : 's') + ' · ' + (e.registrados === e.ficheros ? 'registrado' : (e.registrados + ' registrados'));
        var d = h('details', { class: 'ficha-practica', id: 'practica-' + e.nombre, open: e.nombre === abrir }, h('summary', null, h('span', null, e.nombre), h('span', { class: 'datos' }, datos)));
        if (e.nombre === abrir) abierta = d;
        if (e.practica) {
          if (e.practica.asignaturas.length) d.appendChild(h('div', { class: 'datos-practica' },
            h('span', null, 'Combina: '), chipsAsignaturas(e.practica.asignaturas, true)));
          if (e.practica.descripcion) d.appendChild(h('p', null, e.practica.descripcion));
          if (e.practica.error) d.appendChild(h('p', { class: 'error-vista' }, e.practica.error));
        }
        if (e.ficha) d.appendChild(h('div', { html: e.ficha }));
        else d.appendChild(h('p', { class: 'nota-pequena' }, 'Todavía no tiene ficha (generado/practicas/' + e.nombre.replace(/\.[^.]+$/, '') + '.md).'));
        if (e.registrados < e.ficheros) d.appendChild(h('p', { class: 'nota-pequena' }, 'Hay ficheros sin registrar: pulsa «Registrar / actualizar material» en el resumen.'));
        nodos.push(d);
      });
      if (combinadas) {
        nodos.push(h('h2', { id: 'ejercicios-conjuntas' }, 'También en Tareas conjuntas'));
        if (!combinadas.length) {
          nodos.push(h('p', { class: 'nota-pequena' }, 'Ninguna tarea conjunta incluye ' + a.siglas + ' todavía.'));
        } else {
          nodos.push(h('ul', { class: 'tambien-conjuntas' }, combinadas.map(function (c) {
            return h('li', null,
              h('a', { href: ruta(c.carpeta) + '/ejercicios/' + encodeURIComponent(c.nombre) }, c.nombre),
              chipsAsignaturas(c.asignaturas, true),
              c.descripcion ? h('span', { class: 'nota-pequena' }, c.descripcion) : null);
          })));
        }
      }
      poner(nodos, 'Ejercicios · ' + a.siglas);
      if (abierta) abierta.scrollIntoView({ block: 'start' });
    });
  }

  /* ================================================================
     Vista: chat con Claude
     ================================================================ */
  function vistaChat(temaInicial, idChat) {
    var a = estado.asignatura;
    menuAsignatura('chat');
    var conectado = estado.claude && estado.claude.conectado;
    return api('/api/asignaturas/' + a.siglas + '/chats').then(function (chats) {
      var selTema = h('select', { class: 'entrada', 'aria-label': 'Tema' }, h('option', { value: '' }, 'Toda la asignatura'),
        a.temas.map(function (t) { return h('option', { value: t.id, selected: t.id === temaInicial }, (t.numero != null ? t.numero + ' · ' : '') + t.titulo); }));
      var mensajes = h('div', { class: 'chat-mensajes', 'aria-live': 'polite' });
      var texto = h('textarea', { class: 'entrada', placeholder: conectado ? 'Escribe tu pregunta…' : 'Disponible cuando se conecte Claude', disabled: !conectado, 'aria-label': 'Mensaje' });
      var enviar = h('button', { class: 'boton primario', type: 'button', disabled: !conectado }, 'Enviar');
      var rapidas = ['Explícamelo poco a poco', 'Genera un ejemplo de esta teoría', 'Genera un ejercicio parecido a mis ejercicios', 'Hazme preguntas sobre esto'];
      var botonesRapidos = h('div', { class: 'chat-rapidas' }, rapidas.map(function (r) {
        var b = h('button', { class: 'boton', type: 'button', disabled: !conectado }, r);
        b.addEventListener('click', function () { texto.value = r; mandar(); });
        return b;
      }));

      function pintarMensaje(rol, contenido, htmlRender) {
        var m = h('div', { class: 'mensaje ' + rol });
        if (htmlRender) m.innerHTML = htmlRender; else m.textContent = contenido;
        mensajes.appendChild(m);
        mensajes.scrollTop = mensajes.scrollHeight;
        resaltar(m);
        return m;
      }

      var esperando = false;
      function mandar() {
        var t = texto.value.trim();
        if (!t || esperando) return;
        esperando = true;
        enviar.disabled = true;
        pintarMensaje('usuario', t);
        texto.value = '';
        var espera = pintarMensaje('sistema', 'Claude está pensando… (puede tardar un poco)');
        api('/api/asignaturas/' + a.siglas + '/chat', { method: 'POST', body: { tema: selTema.value || null, mensaje: t, chat: idChat || null } })
          .then(function (r) {
            espera.remove();
            // Si el alumno se ha ido a otra página mientras Claude respondía, esta vista ya no está:
            // no se toca la dirección (la respuesta ya está guardada en la conversación).
            if (!document.body.contains(mensajes)) return;
            if (r.reiniciada) pintarMensaje('sistema', 'Claude Code ya no tenía la conversación anterior, así que ha empezado una nueva: no recuerda los mensajes de antes.');
            pintarMensaje('claude', r.texto, r.html);
            // Conversación nueva: los siguientes mensajes continúan esta (sin volver a dibujar la vista)
            if (!idChat && r.chat) {
              idChat = r.chat;
              history.replaceState(null, '', ruta(a.siglas) + '/chat/' + r.chat);
              // La conversación nueva aparece en la lista de la izquierda
              var vacia = $('.nota-pequena', lista);
              if (vacia) vacia.remove();
              tituloLista.after(enlaceNav(ruta(a.siglas) + '/chat/' + r.chat, t.replace(/\s+/g, ' ').slice(0, 60) + (t.length > 60 ? '…' : ''), true,
                h('span', { class: 'nav-cuenta' }, fechaCorta(new Date().toISOString()))));
            }
          })
          .catch(function (e) { espera.remove(); pintarMensaje('sistema', e.message); })
          .then(function () { esperando = false; enviar.disabled = false; });
      }
      enviar.addEventListener('click', mandar);
      texto.addEventListener('keydown', function (e) { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) mandar(); });

      if (idChat) {
        // Mientras se carga la conversación no se puede enviar (el selector aún no tiene su tema)
        esperando = true;
        api('/api/asignaturas/' + a.siglas + '/chats/' + idChat).then(function (c) {
          if (!temaInicial) selTema.value = c.tema || '';
          c.mensajes.forEach(function (m) { pintarMensaje(m.rol, m.contenido, m.html); });
        }).catch(function (e) { pintarMensaje('sistema', e.message); })
          .then(function () { esperando = false; });
      } else {
        pintarMensaje('sistema', conectado ? 'Pregunta lo que quieras sobre ' + a.nombre + '.' : 'El chat estará disponible cuando se conecte Claude.');
      }

      var tituloLista = h('p', { class: 'nav-grupo-titulo' }, 'Conversaciones');
      var lista = h('div', { class: 'chat-lista' },
        h('a', { class: 'boton', href: ruta(a.siglas) + '/chat', style: 'text-decoration:none;text-align:center' }, 'Nueva conversación'),
        tituloLista,
        chats.length ? chats.map(function (c) {
          return enlaceNav(ruta(a.siglas) + '/chat/' + c.id, c.titulo || ('Conversación ' + c.id), String(c.id) === String(idChat), h('span', { class: 'nav-cuenta' }, fechaCorta(c.creado)));
        }) : h('p', { class: 'nota-pequena' }, 'Aún no hay conversaciones.'));

      poner([
        cabecera(a.siglas + ' · Chat', 'Chat con Claude', 'Pregunta poco a poco o pide ejemplos y ejercicios a partir de la teoría y tus ejercicios registrados.'),
        avisoClaude(),
        h('div', { class: 'chat' }, lista, h('div', { class: 'chat-principal' },
          h('div', { class: 'chat-contexto' }, h('span', null, 'Contexto:'), selTema),
          mensajes, botonesRapidos, h('div', { class: 'chat-entrada' }, texto, enviar)))
      ], 'Chat · ' + a.siglas);
    });
  }

  /* ================================================================
     Vista: generador de exámenes
     ================================================================ */
  function vistaExamenes() {
    var a = estado.asignatura;
    menuAsignatura('examenes');
    return Promise.all([api('/api/asignaturas/' + a.siglas + '/examenes'),
      api('/api/asignaturas/' + a.siglas + '/examenes-modelo').catch(function () { return []; })]).then(function (r) {
      var historial = r[0], modelos = r[1];
      var nodos = [cabecera(a.siglas + ' · Exámenes', 'Generador de exámenes', 'Elige los parámetros y Claude preparará un examen de prueba a partir de la teoría y tus ejercicios registrados.'), avisoClaude()];

      // Modalidad: «mixto» (test, desarrollo y práctico), «papel» (programas escritos a mano) o «practico»
      // (un programa en el ordenador sin Internet ni documentación).
      // Arranca con el examenPorDefecto de asignatura.json; si no lo tiene, «mixto».
      var modalidadInicial = ['papel', 'practico'].indexOf(a.examenPorDefecto) >= 0 ? a.examenPorDefecto : 'mixto';
      var modalidad = h('fieldset', { class: 'modalidad' }, h('legend', null, 'Modalidad'),
        [['mixto', 'Examen tipo test/mixto'], ['papel', 'Examen a papel'], ['practico', 'Examen práctico (sin Internet)']].map(function (m) {
          return h('label', null, h('input', { type: 'radio', name: 'modalidad', value: m[0], checked: m[0] === modalidadInicial }), m[1]);
        }));
      var temas = h('fieldset', null, h('legend', null, 'Temas incluidos'),
        a.temas.length ? a.temas.map(function (t) { return h('label', null, h('input', { type: 'checkbox', name: 'tema', value: t.id, checked: true }), (t.numero != null ? t.numero + ' · ' : '') + t.titulo); })
          : h('span', { class: 'nota-pequena' }, 'Todavía no hay temas en esta asignatura.'));
      var tipos = h('fieldset', null, h('legend', null, 'Tipos de pregunta'),
        [['test', 'Test'], ['desarrollo', 'Desarrollo'], ['practico', 'Práctico de código']].map(function (t) {
          return h('label', null, h('input', { type: 'checkbox', name: 'tipo', value: t[0], checked: true }), t[1]);
        }));
      var num = h('input', { type: 'number', name: 'preguntas', min: '1', max: '50', value: '10' });
      var numEj = h('input', { type: 'number', name: 'ejercicios-papel', min: '1', max: '6', value: '3' });
      var dificultad = h('select', { name: 'dificultad' }, ['Fácil', 'Media', 'Difícil', 'Como el examen real'].map(function (d, i) { return h('option', { value: d.toLowerCase(), selected: i === 1 }, d); }));
      var duracion = h('input', { type: 'number', name: 'duracion', min: '10', max: '300', step: '5', value: '60' });
      var pTest = h('input', { type: 'number', name: 'peso-test', min: '0', max: '100', value: '30' });
      var pDes = h('input', { type: 'number', name: 'peso-desarrollo', min: '0', max: '100', value: '30' });
      var pPra = h('input', { type: 'number', name: 'peso-practico', min: '0', max: '100', value: '40' });
      var ejercicios = h('input', { type: 'checkbox', name: 'ejercicios', checked: true });
      var solucion = h('input', { type: 'checkbox', name: 'solucion', checked: true });
      var errores = h('p', { class: 'errores' });
      var generar = h('button', { class: 'boton primario', type: 'submit' }, 'Generar examen');
      var chuleta = h('input', { type: 'checkbox', name: 'chuleta', checked: true });
      var proyectoBase = h('input', { type: 'checkbox', name: 'proyecto-base', checked: true });
      var ayudaPractico = h('div', { class: 'nota-pequena solo-practico' },
        h('p', null, 'Un programa para hacer en el ordenador con tu IDE, pero sin Internet ni documentación, como en el examen real: resultados de aprendizaje con su peso, requisitos y penalizaciones, enunciado por apartados con datos de ejemplo y los valores que deben salir, y una chuleta con los nombres de la API. Puede traer un proyecto base para descargar.'),
        modelos.length
          ? h('p', null, 'Se tomarán como modelo los exámenes reales de ', h('code', null, 'examenes/'), ': ', modelos.map(function (m) { return m.ruta.replace(/^examenes\//, ''); }).join(', '), '.')
          : h('p', null, 'Si guardas enunciados de exámenes reales en ', h('code', null, 'materiales/' + a.siglas + '/examenes/'), ', se usarán como modelo.'));
      var ayudaPapel = h('p', { class: 'nota-pequena solo-papel' }, 'Cada ejercicio pide escribir a mano un programa sencillo sobre lo más importante de los temas elegidos: puntuación, qué debe hacer, un ejemplo de ejecución y los requisitos mínimos. La solución lleva el código de referencia y una rúbrica por puntos.');
      var campoPreguntas = h('label', { class: 'campo solo-mixto' }, h('span', null, 'Nº de preguntas'), num);
      var campoEjercicios = h('label', { class: 'campo solo-papel' }, h('span', null, 'Nº de ejercicios'), numEj);
      var pesos = h('fieldset', { class: 'solo-mixto' }, h('legend', null, 'Peso de cada parte (%)'),
          h('div', { class: 'campos', style: 'width:100%' },
            h('label', { class: 'campo' }, h('span', null, 'Test'), pTest),
            h('label', { class: 'campo' }, h('span', null, 'Desarrollo'), pDes),
            h('label', { class: 'campo' }, h('span', null, 'Práctico'), pPra)));
      tipos.classList.add('solo-mixto');
      var form = h('form', { class: 'formulario' }, modalidad, ayudaPapel, ayudaPractico, temas, tipos,
        h('div', { class: 'campos' }, campoPreguntas, campoEjercicios,
          h('label', { class: 'campo' }, h('span', null, 'Dificultad'), dificultad),
          h('label', { class: 'campo' }, h('span', null, 'Duración (min)'), duracion)),
        pesos,
        h('fieldset', null, h('legend', null, 'Opciones'),
          h('label', { class: 'solo-mixto' }, ejercicios, 'Basarlo en mis ejercicios registrados'),
          h('label', { class: 'solo-practico' }, chuleta, 'Incluir chuleta con los nombres de la API'),
          h('label', { class: 'solo-practico' }, proyectoBase, 'Incluir proyecto base y datos de ejemplo para descargar'),
          h('label', null, solucion, 'Incluir solución y criterios de corrección')),
        errores, h('div', null, generar));
      function modalidadElegida() { return ($('input[name="modalidad"]:checked', form) || {}).value || 'mixto'; }
      function mostrarModalidad() {
        var m = modalidadElegida();
        form.setAttribute('data-modalidad', m);
        $$('.solo-mixto', form).forEach(function (n) { n.hidden = m !== 'mixto'; });
        $$('.solo-papel', form).forEach(function (n) { n.hidden = m !== 'papel'; });
        $$('.solo-practico', form).forEach(function (n) { n.hidden = m !== 'practico'; });
        // Duración propuesta según la modalidad, mientras no se haya cambiado a mano
        if (!duracion.dataset.tocado) duracion.value = m === 'practico' ? '120' : '60';
        errores.textContent = '';
      }
      duracion.addEventListener('input', function () { duracion.dataset.tocado = '1'; });
      modalidad.addEventListener('change', mostrarModalidad);
      mostrarModalidad();
      form.addEventListener('submit', function (ev) {
        ev.preventDefault();
        var temasElegidos = $$('input[name="tema"]:checked', form).map(function (c) { return c.value; });
        if (modalidadElegida() === 'papel') {
          var papel = { modalidad: 'papel', temas: temasElegidos, ejercicios: Number(numEj.value), dificultad: dificultad.value,
            duracion: Number(duracion.value), incluirSolucion: solucion.checked };
          if (!(papel.ejercicios >= 1 && papel.ejercicios <= 6) || papel.ejercicios % 1) { errores.textContent = 'El número de ejercicios debe estar entre 1 y 6.'; return; }
          return enviar(papel);
        }
        if (modalidadElegida() === 'practico') {
          var practico = { modalidad: 'practico', temas: temasElegidos, dificultad: dificultad.value, duracion: Number(duracion.value),
            chuleta: chuleta.checked, proyectoBase: proyectoBase.checked, incluirSolucion: solucion.checked };
          if (!temasElegidos.length) { errores.textContent = 'Elige al menos un tema.'; return; }
          if (!(practico.duracion >= 30 && practico.duracion <= 300) || practico.duracion % 1) { errores.textContent = 'La duración debe estar entre 30 y 300 minutos.'; return; }
          return enviar(practico);
        }
        var params = {
          modalidad: 'mixto',
          temas: temasElegidos,
          tipos: $$('input[name="tipo"]:checked', form).map(function (c) { return c.value; }),
          preguntas: Number(num.value), dificultad: dificultad.value, duracion: Number(duracion.value),
          pesos: { test: Number(pTest.value), desarrollo: Number(pDes.value), practico: Number(pPra.value) },
          basadoEnEjercicios: ejercicios.checked, incluirSolucion: solucion.checked
        };
        var avisos = [];
        var suma = 0;
        params.tipos.forEach(function (t) { suma += params.pesos[t] || 0; });
        if (params.tipos.length && suma !== 100) avisos.push('Los pesos de los tipos elegidos suman ' + suma + ' %, no 100 %.');
        if (avisos.length) { errores.textContent = avisos.join(' '); return; }
        enviar(params);
      });
      function enviar(params) {
        errores.textContent = '';
        generar.disabled = true;
        generar.textContent = 'Claude está preparando el examen… (puede tardar unos minutos)';
        api('/api/asignaturas/' + a.siglas + '/examenes', { method: 'POST', body: params })
          .then(function (r) { location.hash = ruta(a.siglas) + '/examenes/' + r.id; })
          .catch(function (e) { errores.textContent = e.datos && e.datos.errores ? e.datos.errores.join(' ') : e.message; })
          .then(function () { generar.disabled = false; generar.textContent = 'Generar examen'; });
      }
      nodos.push(form);

      nodos.push(h('h2', { id: 'examenes-historial' }, 'Historial'));
      if (!historial.length) nodos.push(h('p', { class: 'nota-pequena' }, 'Todavía no has generado ningún examen.'));
      else nodos.push(h('ul', { class: 'historial' }, historial.map(function (e) {
        var m = (e.parametros && e.parametros.modalidad) || 'mixto';
        var etiqueta = { papel: 'A papel', practico: 'Práctico' }[m] || 'Tipo test/mixto';
        return h('li', null, h('a', { href: ruta(a.siglas) + '/examenes/' + e.id }, e.titulo),
          h('span', { class: 'historial-datos' },
            h('span', { class: 'etiqueta-modalidad' + (m !== 'mixto' ? ' ' + m : '') }, etiqueta),
            h('span', { class: 'nota-pequena' }, fechaCorta(e.fecha))));
      })));
      poner(nodos, 'Exámenes · ' + a.siglas);
    });
  }

  function vistaExamen(id) {
    var a = estado.asignatura;
    menuAsignatura('examenes');
    return api('/api/asignaturas/' + a.siglas + '/examenes/' + encodeURIComponent(id)).then(function (e) {
      var p = e.parametros;
      if (p.modalidad === 'papel') return vistaExamenPapel(a, e);
      if (p.modalidad === 'practico') return vistaExamenPractico(a, e);
      var hoja = h('article', { class: 'examen-hoja' },
        h('div', { class: 'examen-cabecera' },
          h('strong', null, a.nombre + ' (' + a.siglas + ')'), h('span', null, 'Duración: ' + p.duracion + ' min'),
          h('span', null, e.titulo), h('span', null, 'Nombre: ______________________')),
        h('div', { html: e.enunciadoHtml }));
      var nodos = [h('div', { class: 'fila-botones' },
        h('a', { class: 'boton', href: ruta(a.siglas) + '/examenes', style: 'text-decoration:none' }, '← Volver'),
        (function () { var b = h('button', { class: 'boton', type: 'button' }, 'Imprimir o guardar en PDF'); b.addEventListener('click', function () { window.print(); }); return b; })(),
        (function () {
          var b = h('button', { class: 'boton', type: 'button' }, 'Borrar');
          b.addEventListener('click', function () { if (confirm('¿Borrar este examen?')) api('/api/asignaturas/' + a.siglas + '/examenes/' + e.id, { method: 'DELETE' }).then(function () { location.hash = ruta(a.siglas) + '/examenes'; }); });
          return b;
        })()), hoja];
      if (e.solucionHtml) nodos.push(h('details', { class: 'examen-solucion' }, h('summary', null, 'Solución y criterios de corrección'), h('div', { html: e.solucionHtml })));
      poner(nodos, e.titulo);
    });
  }

  // Botones de la vista de un examen (volver, imprimir, borrar)
  function botonesExamen(a, e) {
    var imprimir = h('button', { class: 'boton', type: 'button' }, 'Imprimir o guardar en PDF');
    imprimir.addEventListener('click', function () { window.print(); });
    var borrar = h('button', { class: 'boton', type: 'button' }, 'Borrar');
    borrar.addEventListener('click', function () { if (confirm('¿Borrar este examen?')) api('/api/asignaturas/' + a.siglas + '/examenes/' + e.id, { method: 'DELETE' }).then(function () { location.hash = ruta(a.siglas) + '/examenes'; }); });
    return h('div', { class: 'fila-botones' },
      h('a', { class: 'boton', href: ruta(a.siglas) + '/examenes', style: 'text-decoration:none' }, '← Volver'), imprimir, borrar);
  }

  // Examen a papel. El enunciado (Markdown) tiene un «## Ejercicio N (X puntos)» por ejercicio; cada uno se
  // envuelve en su sección y lleva detrás un espacio con líneas para escribir, más largo cuantos más puntos vale.
  function vistaExamenPapel(a, e) {
    var p = e.parametros;
    var fecha = new Date(e.fecha).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' });
    var cuerpo = h('div', { html: e.enunciadoHtml });
    var intro = h('div', { class: 'examen-intro' });
    var ejercicios = [];
    Array.prototype.slice.call(cuerpo.childNodes).forEach(function (n) {
      if (n.nodeType === 1 && n.tagName === 'H2') ejercicios.push(h('section', { class: 'ejercicio-papel' }));
      (ejercicios.length ? ejercicios[ejercicios.length - 1] : intro).appendChild(n);
    });
    ejercicios.forEach(function (sec) {
      var m = /\(\s*(\d+(?:[.,]\d+)?)\s*puntos?\s*\)/i.exec(sec.firstChild.textContent);
      var puntos = m ? Number(m[1].replace(',', '.')) : 2;
      var lineas = Math.max(8, Math.min(24, Math.round(puntos * 4)));
      sec.appendChild(h('div', { class: 'espacio-respuesta', style: '--lineas:' + lineas, 'aria-label': 'Espacio para escribir la respuesta' }));
    });
    var hoja = h('article', { class: 'examen-hoja examen-papel' },
      h('div', { class: 'examen-cabecera' },
        h('strong', null, a.nombre + ' (' + a.siglas + ')'), h('span', null, 'Fecha: ' + fecha),
        h('span', null, e.titulo), h('span', null, 'Duración: ' + p.duracion + ' min'),
        h('span', { class: 'examen-nombre' }, 'Nombre y apellidos:')),
      intro.childNodes.length ? intro : null);
    ejercicios.forEach(function (sec) { hoja.appendChild(sec); });
    var nodos = [botonesExamen(a, e), hoja];
    // La solución solo se imprime si está desplegada (no la abre el «beforeprint» de abajo)
    if (e.solucionHtml) nodos.push(h('details', { class: 'examen-solucion solucion-papel' }, h('summary', null, 'Solución y rúbrica de corrección'), h('div', { html: e.solucionHtml })));
    poner(nodos, e.titulo);
  }

  // Examen práctico (en el ordenador, sin Internet ni documentación). Se presenta como el enunciado de un
  // examen real: cabecera, RA y criterios, requisitos, enunciado y chuleta (los «##» del Markdown), y el
  // enlace para descargar el proyecto base si lo hay.
  function vistaExamenPractico(a, e) {
    var p = e.parametros;
    var fecha = new Date(e.fecha).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' });
    var botones = botonesExamen(a, e);
    if (e.adjuntos && e.adjuntos.length) {
      botones.insertBefore(h('a', { class: 'boton primario', href: '/api/asignaturas/' + a.siglas + '/examenes/' + e.id + '/adjuntos.zip',
        download: '', style: 'text-decoration:none' }, 'Descargar proyecto base (.zip)'), botones.children[1]);
    }
    var cuerpo = h('div', { class: 'examen-practico-cuerpo', html: e.enunciadoHtml });
    // La chuleta va en su propia página al imprimir, como en el examen real
    $$('h2', cuerpo).forEach(function (t) { if (/chuleta/i.test(t.textContent)) t.classList.add('chuleta-examen'); });
    var hoja = h('article', { class: 'examen-hoja examen-practico' },
      h('div', { class: 'examen-cabecera' },
        h('strong', null, a.nombre + ' (' + a.siglas + ')'), h('span', null, 'Fecha: ' + fecha),
        h('span', null, e.titulo), h('span', null, 'Duración: ' + p.duracion + ' min'),
        h('span', { class: 'examen-condiciones' }, 'En el ordenador, con tu IDE, sin Internet, sin documentación y sin IA.')),
      cuerpo);
    var nodos = [botones];
    if (e.adjuntos && e.adjuntos.length) {
      nodos.push(h('details', { class: 'examen-adjuntos' }, h('summary', null, 'Ficheros del proyecto base (' + e.adjuntos.length + ')'),
        h('ul', null, e.adjuntos.map(function (f) { return h('li', null, h('code', null, f.ruta)); }))));
    }
    nodos.push(hoja);
    if (e.solucionHtml) nodos.push(h('details', { class: 'examen-solucion solucion-papel' }, h('summary', null, 'Solución, ejecución y rúbrica'), h('div', { html: e.solucionHtml })));
    poner(nodos, e.titulo);
  }

  /* ================================================================
     Arranque
     ================================================================ */
  $('#abrir-menu').addEventListener('click', function (ev) {
    ev.stopPropagation();
    var abierto = $('.menu').classList.toggle('abierto');
    this.setAttribute('aria-expanded', abierto ? 'true' : 'false');
  });
  document.addEventListener('click', function (ev) {
    var m = $('.menu');
    if (m.classList.contains('abierto') && !m.contains(ev.target)) m.classList.remove('abierto');
  });
  window.addEventListener('hashchange', enrutar);
  window.addEventListener('beforeprint', function () { $$('details:not(.solucion-papel)', vista).forEach(function (d) { d.setAttribute('data-cerrado', d.open ? '' : '1'); d.open = true; }); });
  window.addEventListener('afterprint', function () { $$('details[data-cerrado="1"]', vista).forEach(function (d) { d.open = false; }); });

  api('/api/estado').then(function (e) { estado.claude = e.claude; }).catch(function () {}).then(enrutar);
})();
