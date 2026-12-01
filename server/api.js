// Rutas de la API (/api/...)
const express = require('express');
const path = require('path');
const fs = require('fs');
const { marked } = require('marked');
const { db, ahora } = require('./db');
const M = require('./materiales');
const claude = require('./claude/puente');
const { crearZip } = require('./zip');

const api = express.Router();

// Solo se aceptan peticiones de la propia aplicación. El servidor escucha en 127.0.0.1, pero cualquier
// página web abierta en el navegador puede hacer peticiones a http://127.0.0.1:3000 (activar Claude,
// lanzar un análisis que gasta del plan…) o, con «DNS rebinding», leer las respuestas.
// - Host: tiene que ser localhost / 127.0.0.1 / [::1]. Un dominio ajeno que apunte a 127.0.0.1 no pasa.
// - Sec-Fetch-Site (lo mandan los navegadores actuales): solo «same-origin» o «none» (escrito a mano).
// - Origin, si viene: tiene que ser el mismo servidor.
const HOSTS_LOCALES = new Set(['localhost', '127.0.0.1', '[::1]']);
function hostLocal(host) {
  return typeof host === 'string' && HOSTS_LOCALES.has(host.toLowerCase().replace(/:\d+$/, ''));
}
api.use((req, res, next) => {
  const host = req.headers.host;
  const sitio = req.headers['sec-fetch-site'];
  const origen = req.headers.origin;
  let origenValido = true;
  if (origen) { try { origenValido = new URL(origen).host === host; } catch (e) { origenValido = false; } }
  if (!hostLocal(host) || (sitio && sitio !== 'same-origin' && sitio !== 'none') || !origenValido) {
    return res.status(403).json({ error: 'origen', mensaje: 'Petición rechazada: solo se aceptan peticiones de la propia aplicación.' });
  }
  next();
});

api.use(express.json({ limit: '1mb' }));

/* ---------------- Utilidades ---------------- */

function sqlDominadas() {
  return `(SELECT r.acierto FROM respuestas r WHERE r.asignatura = p.asignatura AND r.pregunta = p.id ORDER BY r.id DESC LIMIT 1)`;
}

function progresoAsignatura(siglas) {
  const total = db.prepare('SELECT COUNT(*) n FROM paginas WHERE asignatura = ?').get(siglas).n;
  const estudiadas = db.prepare(`SELECT COUNT(*) n FROM estudiadas e JOIN paginas p
    ON p.asignatura = e.asignatura AND p.tema = e.tema AND p.id = e.pagina WHERE e.asignatura = ?`).get(siglas).n;
  const preguntas = db.prepare('SELECT COUNT(*) n FROM preguntas WHERE asignatura = ? AND activa = 1').get(siglas).n;
  const dominadas = db.prepare(`SELECT COUNT(*) n FROM preguntas p WHERE p.asignatura = ? AND p.activa = 1 AND ${sqlDominadas()} = 1`).get(siglas).n;
  const temas = db.prepare('SELECT COUNT(*) n FROM temas WHERE asignatura = ?').get(siglas).n;
  const ficheros = db.prepare('SELECT COUNT(*) n FROM ficheros WHERE asignatura = ?').get(siglas).n;
  const acceso = db.prepare('SELECT ultimo_acceso FROM accesos WHERE asignatura = ?').get(siglas);
  const registro = db.prepare('SELECT fecha FROM registros WHERE asignatura = ? ORDER BY id DESC LIMIT 1').get(siglas);
  return {
    temas, paginas: total, estudiadas, preguntas, dominadas, ficheros,
    porcentajeEstudiado: total ? Math.round(100 * estudiadas / total) : 0,
    porcentajeDominadas: preguntas ? Math.round(100 * dominadas / preguntas) : 0,
    ultimoAcceso: acceso ? acceso.ultimo_acceso : null,
    ultimoRegistro: registro ? registro.fecha : null,
    sinMaterial: temas === 0 && ficheros === 0
  };
}

function lenguajeDe(ruta) {
  const ext = path.extname(ruta).slice(1).toLowerCase();
  const mapa = { java: 'java', kt: 'kotlin', kts: 'kotlin', py: 'python', js: 'javascript', ts: 'typescript', sql: 'sql', xml: 'markup',
    html: 'markup', css: 'css', json: 'json', sh: 'bash', bat: 'batch', ps1: 'powershell', md: 'markdown', yml: 'yaml', yaml: 'yaml',
    gradle: 'groovy', c: 'c', cpp: 'cpp', cs: 'csharp', php: 'php', dockerfile: 'docker' };
  if (path.basename(ruta).toLowerCase() === 'dockerfile') return 'docker';
  return mapa[ext] || 'none';
}

// Respuesta para los errores de las tareas de Claude
function errorClaude(res, e, tipo) {
  if (res.headersSent) return;
  if (e instanceof claude.ClaudeNoConectado) return res.status(503).json({ error: 'claude-no-conectado', mensaje: e.message });
  if (e instanceof claude.ClaudeOcupado) return res.status(409).json({ error: 'claude-ocupado', mensaje: e.message });
  if (e instanceof claude.ErrorClaude) {
    const estado = e.codigo === 'limite' ? 429 : e.codigo === 'saturado' ? 503 : e.codigo === 'cancelado' ? 499 : 502;
    return res.status(estado).json({ error: 'claude', codigo: e.codigo, mensaje: e.message });
  }
  return res.status(500).json({ error: tipo || 'error', mensaje: e.message });
}

// Señal que se activa si el navegador cierra la petición antes de terminar (para parar a Claude)
function senalCierre(res) {
  const c = new AbortController();
  res.on('close', () => { if (!res.writableFinished) c.abort(); });
  return c.signal;
}

function temaDe(siglas, id) {
  return id ? db.prepare('SELECT id, numero, titulo FROM temas WHERE asignatura = ? AND id = ?').get(siglas, id) || null : null;
}

/* ---------------- Estado general ---------------- */

// Las rutas async pasan sus errores a Express con esto (Express 4 no recoge los de las promesas)
const asincrona = fn => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

api.get('/estado', asincrona(async (req, res) => {
  res.json({ claude: await claude.comprobar({ forzar: req.query.comprobar === '1' }) });
}));

/* ---------------- Conexión con Claude (Claude Code con la sesión de la suscripción) ---------------- */

api.post('/claude/activar', asincrona(async (req, res) => {
  const e = await claude.activar();
  res.status(e.conectado ? 200 : 409).json({ claude: e, mensaje: e.conectado ? null : e.mensaje });
}));

api.post('/claude/desactivar', (req, res) => {
  res.json({ claude: claude.desactivar() });
});

/* ---------------- Asignaturas ---------------- */

api.get('/asignaturas', (req, res) => {
  res.json(M.listarAsignaturas().map(a => ({ ...a, progreso: progresoAsignatura(a.siglas) })));
});

// Valida :s en todas las rutas de asignatura
api.param('s', (req, res, next, s) => {
  const a = M.leerAsignatura(s);
  if (!a) return res.status(404).json({ error: 'No existe la asignatura ' + s });
  req.asignatura = a;
  next();
});

api.get('/asignaturas/:s', (req, res) => {
  const s = req.params.s;
  const temas = db.prepare('SELECT id, numero, titulo, descripcion FROM temas WHERE asignatura = ? ORDER BY orden').all(s);
  const paginas = db.prepare('SELECT tema, id, titulo, grupo, anclas FROM paginas WHERE asignatura = ? ORDER BY orden').all(s);
  const hechas = new Set(db.prepare('SELECT tema, pagina FROM estudiadas WHERE asignatura = ?').all(s).map(r => r.tema + '/' + r.pagina));
  const anclas = {};
  for (const t of temas) {
    t.paginas = paginas.filter(p => p.tema === t.id).map(p => {
      for (const a of JSON.parse(p.anclas)) if (!anclas[a]) anclas[a] = { tema: t.id, pagina: p.id };
      return { id: p.id, titulo: p.titulo, grupo: p.grupo, estudiada: hechas.has(t.id + '/' + p.id) };
    });
    t.estudiadas = t.paginas.filter(p => p.estudiada).length;
  }
  const generado = path.join(M.carpetaAsignatura(s), 'generado');
  const referencias = {};
  for (const tipo of ['chuleta', 'glosario', 'enlaces']) {
    const f = path.join(generado, `${tipo}.html`);
    referencias[tipo] = fs.existsSync(f);
    if (referencias[tipo]) {
      const re = /\sid="([^"]+)"/g; let m; const html = fs.readFileSync(f, 'utf8');
      anclas[tipo] = anclas[tipo] || { referencia: tipo };
      while ((m = re.exec(html))) if (!anclas[m[1]]) anclas[m[1]] = { referencia: tipo };
    }
  }
  const ultimo = db.prepare('SELECT fecha, resumen FROM registros WHERE asignatura = ? ORDER BY id DESC LIMIT 1').get(s);
  res.json({
    ...req.asignatura,
    progreso: progresoAsignatura(s),
    temas, anclas, referencias,
    ultimoRegistro: ultimo ? { fecha: ultimo.fecha, resumen: JSON.parse(ultimo.resumen) } : null
  });
});

api.post('/asignaturas/:s/acceso', (req, res) => {
  db.prepare(`INSERT INTO accesos (asignatura, ultimo_acceso) VALUES (?, ?)
    ON CONFLICT(asignatura) DO UPDATE SET ultimo_acceso = excluded.ultimo_acceso`).run(req.params.s, ahora());
  res.json({ ok: true });
});

/* ---------------- Registro (streaming con Server-Sent Events) ---------------- */

// ?analizar=1: además, Claude analiza los ficheros nuevos o modificados y escribe la guía en generado/.
api.get('/asignaturas/:s/registrar', asincrona(async (req, res) => {
  res.set({ 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
  res.flushHeaders();
  const enviar = (evento, datos) => { if (!res.writableEnded) res.write(`event: ${evento}\ndata: ${JSON.stringify(datos)}\n\n`); };
  const log = linea => enviar('log', linea);
  const senal = senalCierre(res);
  const s = req.params.s;
  // Línea de vida mientras Claude trabaja (el análisis puede tardar mucho sin escribir nada)
  const latido = setInterval(() => { if (!res.writableEnded) res.write(': latido\n\n'); }, 25000);
  try {
    const resumen = M.registrar(s, log);
    const cambiados = [...resumen.ficheros.nuevos, ...resumen.ficheros.modificados, ...resumen.ficheros.pendientes];
    if (cambiados.length) {
      if (req.query.analizar !== '1') {
        M.marcarAnalizados(s, cambiados);
        const e = claude.estado();
        log(e.conectado
          ? 'Análisis con Claude: no pedido (la casilla estaba desmarcada). Estos ficheros ya quedan registrados.'
          : 'Análisis con Claude: la conexión con Claude no está activada. Prepara la guía de generado/ a mano o conecta Claude.');
      } else {
        log(`Análisis con Claude de ${cambiados.length} fichero(s). Puede tardar bastante y gasta del uso de tu plan.`);
        try {
          await claude.analizarMaterial({ asignatura: req.asignatura, ficheros: cambiados, onLog: log, senal });
          // Solo ahora dejan de estar pendientes. Si el servidor se para antes, siguen marcados.
          M.marcarAnalizados(s, cambiados);
          resumen.claude = 'hecho';
        } catch (e) {
          // Siguen pendientes: el próximo registro los vuelve a pasar a Claude.
          resumen.claude = 'error';
          log(`Aviso: el análisis con Claude no se ha completado: ${e.message}`);
          log('Aviso: esos ficheros se volverán a analizar en el próximo registro. Lo que Claude haya escrito ya en generado/ se ha quedado.');
        }
        // La importación va aparte: un fallo al importar no es un fallo de Claude ni hace repetir el análisis.
        log('Importando lo que ha escrito Claude en generado/…');
        try {
          resumen.contenido = M.importarGenerado(s, log);
          resumen.contenido.avisos.forEach(a => log(`Aviso: ${a}`));
        } catch (e) {
          log(`Aviso: no se ha podido importar generado/: ${e.message}. Revisa esos ficheros y vuelve a registrar (no hace falta volver a analizar).`);
        }
        db.prepare('UPDATE registros SET resumen = ? WHERE id = (SELECT MAX(id) FROM registros WHERE asignatura = ?)').run(JSON.stringify(resumen), s);
      }
    }
    enviar('fin', resumen);
  } catch (e) {
    enviar('error', e.message);
  }
  clearInterval(latido);
  res.end();
}));

api.get('/asignaturas/:s/registros', (req, res) => {
  const filas = db.prepare('SELECT id, fecha, resumen FROM registros WHERE asignatura = ? ORDER BY id DESC LIMIT 20').all(req.params.s);
  res.json(filas.map(f => ({ id: f.id, fecha: f.fecha, resumen: JSON.parse(f.resumen) })));
});

/* ---------------- Temas y páginas ---------------- */

api.get('/asignaturas/:s/temas/:t/paginas/:p', (req, res) => {
  const { s, t, p } = req.params;
  const paginas = db.prepare('SELECT id, titulo, grupo, fichero FROM paginas WHERE asignatura = ? AND tema = ? ORDER BY orden').all(s, t);
  const i = paginas.findIndex(x => x.id === p);
  if (i < 0) return res.status(404).json({ error: 'Página no encontrada' });
  const base = path.join(M.carpetaAsignatura(s), 'generado', 'temas');
  const ruta = M.rutaSegura(base, paginas[i].fichero);
  if (!ruta || !fs.existsSync(ruta)) return res.status(404).json({ error: 'Falta el fichero de la página' });
  const tema = db.prepare('SELECT id, numero, titulo FROM temas WHERE asignatura = ? AND id = ?').get(s, t);
  const estudiada = !!db.prepare('SELECT 1 FROM estudiadas WHERE asignatura = ? AND tema = ? AND pagina = ?').get(s, t, p);
  const resumir = x => x ? { id: x.id, titulo: x.titulo } : null;
  res.json({
    tema, id: p, titulo: paginas[i].titulo, grupo: paginas[i].grupo, estudiada,
    html: fs.readFileSync(ruta, 'utf8'),
    anterior: resumir(paginas[i - 1]), siguiente: resumir(paginas[i + 1])
  });
});

api.put('/asignaturas/:s/temas/:t/paginas/:p/estudiada', (req, res) => {
  const { s, t, p } = req.params;
  if (req.body && req.body.estudiada) {
    db.prepare('INSERT OR REPLACE INTO estudiadas (asignatura, tema, pagina, fecha) VALUES (?,?,?,?)').run(s, t, p, ahora());
  } else {
    db.prepare('DELETE FROM estudiadas WHERE asignatura = ? AND tema = ? AND pagina = ?').run(s, t, p);
  }
  res.json({ ok: true, progreso: progresoAsignatura(s) });
});

/* ---------------- Referencia: chuleta, glosario, enlaces ---------------- */

api.get('/asignaturas/:s/referencia/:tipo', (req, res) => {
  const { s, tipo } = req.params;
  if (!['chuleta', 'glosario', 'enlaces'].includes(tipo)) return res.status(404).json({ error: 'Tipo desconocido' });
  const f = path.join(M.carpetaAsignatura(s), 'generado', `${tipo}.html`);
  if (!fs.existsSync(f)) return res.json({ html: null });
  res.json({ html: fs.readFileSync(f, 'utf8') });
});

/* ---------------- Buscador ---------------- */

api.get('/asignaturas/:s/buscar', (req, res) => {
  const q = M.sinTildes(String(req.query.q || '').trim());
  if (q.length < 2) return res.json([]);
  const palabras = q.split(/\s+/).filter(Boolean);
  const filas = db.prepare('SELECT ubicacion, tema, pagina, ancla, titulo, texto FROM secciones WHERE asignatura = ?').all(req.params.s);
  const paginas = new Map(db.prepare('SELECT tema, id, titulo FROM paginas WHERE asignatura = ?').all(req.params.s).map(p => [p.tema + '/' + p.id, p.titulo]));
  const hits = [];
  for (const f of filas) {
    const tit = M.sinTildes(f.titulo), txt = M.sinTildes(f.texto);
    if (!palabras.every(w => tit.includes(w) || txt.includes(w))) continue;
    const puntos = palabras.reduce((n, w) => n + (tit.includes(w) ? 10 : 0) + (txt.split(w).length - 1), 0);
    const pos = Math.max(0, txt.indexOf(palabras[0]));
    const ini = Math.max(0, pos - 60);
    const fragmento = (ini > 0 ? '…' : '') + f.texto.slice(ini, pos + 120).trim() + (pos + 120 < f.texto.length ? '…' : '');
    hits.push({
      ubicacion: f.ubicacion, tema: f.tema, pagina: f.pagina, ancla: f.ancla, titulo: f.titulo,
      donde: f.ubicacion === 'tema' ? paginas.get(f.tema + '/' + f.pagina) : f.ubicacion,
      fragmento, puntos
    });
  }
  hits.sort((a, b) => b.puntos - a.puntos);
  res.json(hits.slice(0, 30));
});

/* ---------------- Preguntas de repaso ---------------- */

api.get('/asignaturas/:s/preguntas/resumen', (req, res) => {
  const s = req.params.s;
  const filas = db.prepare(`SELECT p.tema, COUNT(*) total,
      SUM(CASE WHEN ${sqlDominadas()} = 1 THEN 1 ELSE 0 END) dominadas,
      SUM(CASE WHEN ${sqlDominadas()} = 0 THEN 1 ELSE 0 END) falladas
    FROM preguntas p WHERE p.asignatura = ? AND p.activa = 1 GROUP BY p.tema`).all(s);
  const temas = db.prepare('SELECT id, numero, titulo FROM temas WHERE asignatura = ? ORDER BY orden').all(s);
  const titulo = new Map(temas.map(t => [t.id, t]));
  res.json(filas.map(f => ({
    tema: f.tema, titulo: titulo.get(f.tema) ? titulo.get(f.tema).titulo : (f.tema || 'Sin tema'),
    numero: titulo.get(f.tema) ? titulo.get(f.tema).numero : null,
    total: f.total, dominadas: f.dominadas, falladas: f.falladas, sinResponder: f.total - f.dominadas - f.falladas,
    porcentaje: f.total ? Math.round(100 * f.dominadas / f.total) : 0
  })).sort((a, b) => (a.numero ?? 999) - (b.numero ?? 999)));
});

api.get('/asignaturas/:s/preguntas', (req, res) => {
  const s = req.params.s;
  const temas = String(req.query.temas || '').split(',').filter(Boolean);
  const modo = req.query.modo || 'todas'; // todas | falladas | sin-responder | no-dominadas
  const origen = req.query.origen || '';
  let filas = db.prepare(`SELECT p.*, ${sqlDominadas()} ultima,
      (SELECT COUNT(*) FROM respuestas r WHERE r.asignatura = p.asignatura AND r.pregunta = p.id) intentos
    FROM preguntas p WHERE p.asignatura = ? AND p.activa = 1`).all(s);
  if (temas.length) filas = filas.filter(f => temas.includes(f.tema));
  if (origen) filas = filas.filter(f => f.origen === origen);
  if (modo === 'falladas') filas = filas.filter(f => f.ultima === 0);
  if (modo === 'sin-responder') filas = filas.filter(f => f.ultima == null);
  if (modo === 'no-dominadas') filas = filas.filter(f => f.ultima !== 1);
  res.json(filas.map(f => ({
    id: f.id, tema: f.tema, pagina: f.pagina, ancla: f.ancla, tipo: f.tipo, enunciado: f.enunciado,
    opciones: f.opciones ? JSON.parse(f.opciones) : null, correcta: f.correcta, respuesta: f.respuesta,
    explicacion: f.explicacion, origen: f.origen, ultima: f.ultima, intentos: f.intentos
  })));
});

api.post('/asignaturas/:s/preguntas/:id/respuesta', (req, res) => {
  const { s, id } = req.params;
  if (!db.prepare('SELECT 1 FROM preguntas WHERE asignatura = ? AND id = ?').get(s, id)) return res.status(404).json({ error: 'Pregunta no encontrada' });
  db.prepare('INSERT INTO respuestas (asignatura, pregunta, acierto, fecha) VALUES (?,?,?,?)').run(s, id, req.body && req.body.acierto ? 1 : 0, ahora());
  res.json({ ok: true });
});

// Preguntas nuevas de un tema con Claude. Se guardan en generado/preguntas/<tema>-claude.json
// (aparte de las del registro, para no tocar ese fichero) y se importan.
api.post('/asignaturas/:s/preguntas/generar', asincrona(async (req, res) => {
  const s = req.params.s;
  const tema = temaDe(s, (req.body || {}).tema);
  if (!tema) return res.status(400).json({ error: 'parametros', mensaje: 'Elige un tema.' });
  const existentes = db.prepare('SELECT tipo, enunciado FROM preguntas WHERE asignatura = ? AND tema = ? AND activa = 1').all(s, tema.id)
    .map(p => ({ tipo: p.tipo, enunciado: M.textoPlano(p.enunciado) }));
  try {
    const nuevas = await claude.generarPreguntas({ asignatura: req.asignatura, tema, existentes, cuantas: 10, senal: senalCierre(res) });
    if (!nuevas.length) return res.status(502).json({ error: 'claude', mensaje: 'Claude no ha devuelto preguntas válidas. Vuelve a intentarlo.' });
    const dir = path.join(M.carpetaAsignatura(s), 'generado', 'preguntas');
    const fichero = path.join(dir, tema.id + '-claude.json');
    let lista = [];
    try { lista = JSON.parse(fs.readFileSync(fichero, 'utf8')); } catch (e) { lista = []; }
    if (!Array.isArray(lista)) lista = [];
    const marca = Date.now().toString(36);
    nuevas.forEach((q, i) => lista.push({ id: `${s.toLowerCase()}-${tema.id}-c${marca}-${String(i + 1).padStart(2, '0')}`, tema: tema.id, ...q }));
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(fichero, JSON.stringify(lista, null, 2) + '\n');
    M.importarGenerado(s);
    res.json({ nuevas: nuevas.length, fichero: path.relative(M.carpetaAsignatura(s), fichero).split(path.sep).join('/') });
  } catch (e) {
    errorClaude(res, e, 'preguntas');
  }
}));

/* ---------------- Ejemplos ---------------- */

api.get('/asignaturas/:s/ejemplos', (req, res) => {
  const s = req.params.s;
  const carpeta = M.carpetaAsignatura(s);
  const ficheros = M.recorrer(path.join(carpeta, 'generado', 'ejemplos'), path.join(carpeta, 'generado', 'ejemplos'), [])
    .map(r => ({ ruta: r, lenguaje: lenguajeDe(r) }));
  const guardados = db.prepare('SELECT id, tema, titulo, lenguaje, fecha FROM ejemplos_guardados WHERE asignatura = ? ORDER BY id DESC').all(s);
  res.json({ ficheros, guardados });
});

api.get('/asignaturas/:s/ejemplos/fichero', (req, res) => {
  const base = path.join(M.carpetaAsignatura(req.params.s), 'generado', 'ejemplos');
  const ruta = M.rutaSegura(base, String(req.query.ruta || ''));
  if (!ruta || !fs.existsSync(ruta) || !fs.statSync(ruta).isFile()) return res.status(404).json({ error: 'No existe' });
  if (fs.statSync(ruta).size > 512 * 1024) return res.status(413).json({ error: 'Fichero demasiado grande para mostrarlo' });
  res.json({ ruta: req.query.ruta, lenguaje: lenguajeDe(ruta), contenido: fs.readFileSync(ruta, 'utf8') });
});

api.get('/asignaturas/:s/ejemplos/guardados/:id', (req, res) => {
  const f = db.prepare('SELECT * FROM ejemplos_guardados WHERE asignatura = ? AND id = ?').get(req.params.s, req.params.id);
  if (!f) return res.status(404).json({ error: 'No existe' });
  res.json(f);
});

api.post('/asignaturas/:s/ejemplos/guardados', (req, res) => {
  const { titulo, lenguaje, contenido, tema } = req.body || {};
  if (!titulo || !contenido) return res.status(400).json({ error: 'Faltan título o contenido' });
  const r = db.prepare('INSERT INTO ejemplos_guardados (asignatura, tema, titulo, lenguaje, contenido, fecha) VALUES (?,?,?,?,?,?)')
    .run(req.params.s, tema || null, titulo, lenguaje || 'none', contenido, ahora());
  res.json({ id: r.lastInsertRowid });
});

api.delete('/asignaturas/:s/ejemplos/guardados/:id', (req, res) => {
  db.prepare('DELETE FROM ejemplos_guardados WHERE asignatura = ? AND id = ?').run(req.params.s, req.params.id);
  res.json({ ok: true });
});

/* ---------------- Ejercicios (prácticas) ---------------- */

// Datos de una tarea conjunta en generado/practicas/<nombre>.json: { asignaturas, descripcion }
function leerDatosPractica(siglas, nombre) {
  const f = path.join(M.carpetaAsignatura(siglas), 'generado', 'practicas', nombre + '.json');
  if (!fs.existsSync(f)) return null;
  try {
    const d = JSON.parse(fs.readFileSync(f, 'utf8'));
    return { asignaturas: Array.isArray(d.asignaturas) ? d.asignaturas : [], descripcion: d.descripcion || '' };
  } catch (e) {
    return { asignaturas: [], descripcion: '', error: 'generado/practicas/' + nombre + '.json no es un JSON válido: ' + e.message };
  }
}

// Tareas de las carpetas de tipo "conjuntas" (p. ej. CONJUNTAS) que incluyen la asignatura indicada
function tareasConjuntasCon(siglas) {
  const salida = [];
  for (const p of M.listarAsignaturas().filter(a => a.tipo === 'conjuntas' && a.siglas !== siglas)) {
    const dir = path.join(M.carpetaAsignatura(p.siglas), 'ejercicios');
    if (!fs.existsSync(dir)) continue;
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name.startsWith('.')) continue;
      const datos = leerDatosPractica(p.siglas, e.isDirectory() ? e.name : e.name.replace(/\.[^.]+$/, ''));
      if (datos && datos.asignaturas.includes(siglas)) salida.push({ carpeta: p.siglas, nombreCarpeta: p.nombre, nombre: e.name, ...datos });
    }
  }
  return salida;
}

api.get('/asignaturas/:s/ejercicios', (req, res) => {
  const s = req.params.s;
  const carpeta = M.carpetaAsignatura(s);
  const dir = path.join(carpeta, 'ejercicios');
  const registrados = new Set(db.prepare("SELECT ruta FROM ficheros WHERE asignatura = ? AND carpeta = 'ejercicios'").all(s).map(r => r.ruta));
  const lista = !fs.existsSync(dir) ? [] : fs.readdirSync(dir, { withFileTypes: true })
    .filter(e => !e.name.startsWith('.'))
    .map(e => {
      const rel = 'ejercicios/' + e.name;
      const ficheros = e.isDirectory() ? M.recorrer(path.join(dir, e.name), carpeta, []) : [rel];
      const base = e.isDirectory() ? e.name : e.name.replace(/\.[^.]+$/, '');
      const ficha = path.join(carpeta, 'generado', 'practicas', base + '.md');
      return {
        nombre: e.name, carpeta: e.isDirectory(), ficheros: ficheros.length,
        registrados: ficheros.filter(f => registrados.has(f)).length,
        ficha: fs.existsSync(ficha) ? marked.parse(fs.readFileSync(ficha, 'utf8')) : null,
        practica: leerDatosPractica(s, base)
      };
    });
  res.json(lista);
});

api.get('/asignaturas/:s/ejercicios/conjuntas', (req, res) => {
  res.json(tareasConjuntasCon(req.params.s));
});

/* ---------------- Chat con Claude ---------------- */

api.get('/asignaturas/:s/chats', (req, res) => {
  res.json(db.prepare('SELECT id, tema, titulo, creado FROM chats WHERE asignatura = ? ORDER BY id DESC').all(req.params.s));
});

api.get('/asignaturas/:s/chats/:id', (req, res) => {
  const chat = db.prepare('SELECT * FROM chats WHERE asignatura = ? AND id = ?').get(req.params.s, req.params.id);
  if (!chat) return res.status(404).json({ error: 'No existe' });
  chat.mensajes = db.prepare('SELECT rol, contenido, fecha FROM mensajes WHERE chat = ? ORDER BY id').all(chat.id)
    .map(m => ({ ...m, html: m.rol === 'claude' ? marked.parse(m.contenido) : null }));
  res.json(chat);
});

// Mensaje al chat. Si no se pasa «chat», empieza una conversación nueva.
// Devuelve { chat, texto, html }.
api.post('/asignaturas/:s/chat', asincrona(async (req, res) => {
  const s = req.params.s;
  const p = req.body || {};
  const mensaje = typeof p.mensaje === 'string' ? p.mensaje.trim() : '';
  if (!mensaje || mensaje.length > 20000) return res.status(400).json({ error: 'parametros', mensaje: 'Escribe un mensaje (como mucho 20 000 caracteres).' });
  let chat = null;
  if (p.chat) {
    chat = db.prepare('SELECT * FROM chats WHERE asignatura = ? AND id = ?').get(s, p.chat);
    if (!chat) return res.status(404).json({ error: 'No existe la conversación' });
  }
  // Si no se dice el tema (undefined), el de la conversación; null es «toda la asignatura».
  const tema = temaDe(s, p.tema === undefined && chat ? chat.tema : p.tema);
  try {
    const r = await claude.preguntar({ asignatura: req.asignatura, tema, mensaje, sesion: chat ? chat.sesion_claude : null, senal: senalCierre(res) });
    const fecha = ahora();
    if (!chat) {
      const titulo = mensaje.replace(/\s+/g, ' ').slice(0, 60) + (mensaje.length > 60 ? '…' : '');
      const id = db.prepare('INSERT INTO chats (asignatura, tema, titulo, sesion_claude, creado) VALUES (?,?,?,?,?)').run(s, tema ? tema.id : null, titulo, r.sesion, fecha).lastInsertRowid;
      chat = { id };
    } else {
      db.prepare('UPDATE chats SET sesion_claude = COALESCE(?, sesion_claude), tema = ? WHERE id = ?').run(r.sesion || null, tema ? tema.id : null, chat.id);
    }
    const ins = db.prepare('INSERT INTO mensajes (chat, rol, contenido, fecha) VALUES (?,?,?,?)');
    ins.run(chat.id, 'usuario', mensaje, fecha);
    ins.run(chat.id, 'claude', r.texto, ahora());
    res.json({ chat: chat.id, texto: r.texto, html: marked.parse(r.texto), reiniciada: !!r.reiniciada });
  } catch (e) {
    errorClaude(res, e, 'chat');
  }
}));

/* ---------------- Exámenes ---------------- */

api.get('/asignaturas/:s/examenes', (req, res) => {
  res.json(db.prepare('SELECT id, titulo, parametros, fecha FROM examenes WHERE asignatura = ? ORDER BY id DESC').all(req.params.s)
    .map(e => ({ ...e, parametros: JSON.parse(e.parametros) })));
});

// Exámenes reales que sirven de modelo: materiales/<SIGLAS>/examenes/ (enunciados de cursos anteriores, etc.)
function modelosExamen(siglas) {
  const base = path.join(M.carpetaAsignatura(siglas), 'examenes');
  return M.recorrer(base, base, []).filter(r => !r.endsWith('.gitkeep'))
    .map(r => ({ ruta: 'examenes/' + r, tamano: fs.statSync(path.join(base, r)).size }));
}

api.get('/asignaturas/:s/examenes-modelo', (req, res) => {
  res.json(modelosExamen(req.params.s));
});

function adjuntosDe(e) {
  try { return e.adjuntos ? JSON.parse(e.adjuntos) : []; } catch (err) { return []; }
}

api.get('/asignaturas/:s/examenes/:id', (req, res) => {
  const e = db.prepare('SELECT * FROM examenes WHERE asignatura = ? AND id = ?').get(req.params.s, req.params.id);
  if (!e) return res.status(404).json({ error: 'No existe' });
  const adjuntos = adjuntosDe(e);
  delete e.adjuntos;
  res.json({
    ...e, parametros: JSON.parse(e.parametros),
    enunciadoHtml: marked.parse(e.enunciado), solucionHtml: e.solucion ? marked.parse(e.solucion) : null,
    adjuntos: adjuntos.map(a => ({ ruta: a.ruta, tamano: Buffer.byteLength(String(a.contenido), 'utf8') }))
  });
});

// Proyecto base y datos del examen práctico, en un .zip
api.get('/asignaturas/:s/examenes/:id/adjuntos.zip', (req, res) => {
  const e = db.prepare('SELECT id, titulo, adjuntos FROM examenes WHERE asignatura = ? AND id = ?').get(req.params.s, req.params.id);
  if (!e) return res.status(404).json({ error: 'No existe' });
  const adjuntos = adjuntosDe(e).filter(a => a && typeof a.ruta === 'string' && !a.ruta.split(/[\\/]/).includes('..'));
  if (!adjuntos.length) return res.status(404).json({ error: 'Este examen no tiene ficheros adjuntos' });
  const nombre = (req.params.s + '-examen-' + e.id).toLowerCase();
  res.set('Content-Type', 'application/zip');
  res.set('Content-Disposition', 'attachment; filename="' + nombre + '.zip"');
  res.send(crearZip(adjuntos.map(a => ({ ruta: nombre + '/' + a.ruta.replace(/^[\\/]+/, ''), contenido: a.contenido }))));
});

api.delete('/asignaturas/:s/examenes/:id', (req, res) => {
  db.prepare('DELETE FROM examenes WHERE asignatura = ? AND id = ?').run(req.params.s, req.params.id);
  res.json({ ok: true });
});

api.post('/asignaturas/:s/examenes', asincrona(async (req, res) => {
  const p = req.body || {};
  // Modalidad: «mixto» (test, desarrollo y práctico), «papel» (programas escritos a mano) o
  // «practico» (un programa en el ordenador, sin Internet ni documentación).
  // Los exámenes antiguos no la guardan: se tratan como «mixto».
  const modalidad = ['papel', 'practico'].includes(p.modalidad) ? p.modalidad : 'mixto';
  const errores = [];
  if (!Array.isArray(p.temas) || !p.temas.length) errores.push('Elige al menos un tema.');
  if (modalidad === 'papel') {
    if (!(Number.isInteger(p.ejercicios) && p.ejercicios >= 1 && p.ejercicios <= 6)) errores.push('El número de ejercicios debe estar entre 1 y 6.');
  } else if (modalidad === 'practico') {
    if (!(Number.isInteger(p.duracion) && p.duracion >= 30 && p.duracion <= 300)) errores.push('La duración debe estar entre 30 y 300 minutos.');
  } else {
    if (!(p.preguntas >= 1 && p.preguntas <= 50)) errores.push('El número de preguntas debe estar entre 1 y 50.');
    if (!Array.isArray(p.tipos) || !p.tipos.length) errores.push('Elige al menos un tipo de pregunta.');
  }
  if (errores.length) return res.status(400).json({ error: 'parametros', errores });
  const parametros = modalidad === 'papel'
    ? { modalidad, temas: p.temas, ejercicios: p.ejercicios, dificultad: p.dificultad, duracion: p.duracion, incluirSolucion: !!p.incluirSolucion }
    : modalidad === 'practico'
      ? { modalidad, temas: p.temas, dificultad: p.dificultad, duracion: p.duracion, chuleta: !!p.chuleta, proyectoBase: !!p.proyectoBase,
          incluirSolucion: !!p.incluirSolucion, modelos: modelosExamen(req.params.s).map(m => m.ruta) }
      : { ...p, modalidad };
  try {
    const temas = parametros.temas.map(id => temaDe(req.params.s, id)).filter(Boolean);
    const examen = await claude.generarExamen({ asignatura: req.asignatura, modalidad, parametros, temas, senal: senalCierre(res) });
    const adjuntos = modalidad === 'practico' && parametros.proyectoBase && Array.isArray(examen.adjuntos) ? examen.adjuntos : [];
    const r = db.prepare('INSERT INTO examenes (asignatura, titulo, parametros, enunciado, solucion, fecha, adjuntos) VALUES (?,?,?,?,?,?,?)')
      .run(req.params.s, examen.titulo, JSON.stringify(parametros), examen.enunciado, parametros.incluirSolucion ? (examen.solucion || null) : null, ahora(),
        adjuntos.length ? JSON.stringify(adjuntos) : null);
    res.json({ id: r.lastInsertRowid });
  } catch (e) {
    errorClaude(res, e, 'examen');
  }
}));

module.exports = api;
