// Lectura de la carpeta materiales/: asignaturas, ficheros y contenido generado.
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { parse } = require('node-html-parser');
const { db, ahora, RAIZ } = require('./db');

const MATERIALES = path.join(RAIZ, 'materiales');
const SIGLAS_VALIDAS = /^[A-Za-z0-9_-]{1,20}$/;

/* ---------------- Asignaturas ---------------- */

// Lista las carpetas de materiales/ que tienen asignatura.json
function listarAsignaturas() {
  if (!fs.existsSync(MATERIALES)) return [];
  return fs.readdirSync(MATERIALES, { withFileTypes: true })
    .filter(d => d.isDirectory() && SIGLAS_VALIDAS.test(d.name))
    .map(d => leerAsignatura(d.name))
    .filter(Boolean)
    .sort((a, b) => (a.orden ?? 99) - (b.orden ?? 99) || a.siglas.localeCompare(b.siglas));
}

function leerAsignatura(siglas) {
  if (!SIGLAS_VALIDAS.test(siglas)) return null;
  const fichero = path.join(MATERIALES, siglas, 'asignatura.json');
  if (!fs.existsSync(fichero)) return null;
  try {
    const datos = JSON.parse(fs.readFileSync(fichero, 'utf8'));
    return { ...datos, siglas };
  } catch (e) {
    return { siglas, nombre: siglas, error: 'asignatura.json no es un JSON válido: ' + e.message };
  }
}

function carpetaAsignatura(siglas) { return path.join(MATERIALES, siglas); }

// Une una ruta relativa a una carpeta base sin dejar salir de ella
function rutaSegura(base, relativa) {
  const destino = path.resolve(base, relativa);
  if (destino !== base && !destino.startsWith(base + path.sep)) return null;
  return destino;
}

/* ---------------- Ficheros de teoria/ y ejercicios/ ---------------- */

const IGNORAR = new Set(['.git', 'node_modules', 'build', 'out', 'target', '.gradle', '.idea', 'bin', 'obj', '.DS_Store']);

function recorrer(dir, base, salida) {
  if (!fs.existsSync(dir)) return salida;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORAR.has(e.name) || e.name.startsWith('.')) continue;
    const completo = path.join(dir, e.name);
    if (e.isDirectory()) recorrer(completo, base, salida);
    else if (e.isFile()) salida.push(path.relative(base, completo).split(path.sep).join('/'));
  }
  return salida;
}

function hashFichero(ruta) {
  return crypto.createHash('sha256').update(fs.readFileSync(ruta)).digest('hex');
}

/* ---------------- Utilidades de texto ---------------- */

function sinTildes(t) { return String(t).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase(); }

function textoPlano(html) {
  const raiz = parse(html, { blockTextElements: { script: false, style: false } });
  raiz.querySelectorAll('svg, script, style').forEach(n => n.remove());
  return raiz.textContent.replace(/\s+/g, ' ').trim();
}

// Parte un fragmento HTML en apartados (por h1/h2/h3 con id) para el buscador
function partirEnApartados(html, tituloPagina, idPagina) {
  const raiz = parse(html);
  raiz.querySelectorAll('svg, script, style').forEach(n => n.remove());
  const apartados = [];
  let actual = { ancla: idPagina, titulo: tituloPagina, partes: [] };
  const visitar = (nodo) => {
    for (const hijo of nodo.childNodes) {
      if (hijo.nodeType === 1) {
        const tag = hijo.tagName;
        if ((tag === 'H2' || tag === 'H3') && hijo.getAttribute('id')) {
          apartados.push(actual);
          actual = { ancla: hijo.getAttribute('id'), titulo: hijo.textContent.trim(), partes: [] };
          continue;
        }
        if (/^(P|LI|TD|TH|SUMMARY|FIGCAPTION|PRE|DT|DD|H1|H4|CODE)$/.test(tag) && !hijo.querySelector('p, li, table, div, pre')) {
          actual.partes.push(hijo.textContent);
          continue;
        }
        visitar(hijo);
      }
    }
  };
  visitar(raiz);
  apartados.push(actual);
  return apartados
    .map(a => ({ ancla: a.ancla, titulo: a.titulo, texto: a.partes.join(' ').replace(/\s+/g, ' ').trim() }))
    .filter(a => a.texto);
}

function anclasDe(html) {
  const ids = [];
  const re = /\sid="([^"]+)"/g;
  let m;
  while ((m = re.exec(html))) ids.push(m[1]);
  return ids;
}

/* ---------------- Importar generado/ a la base de datos ---------------- */

// Lee generado/ de una asignatura y deja temas, páginas, preguntas y apartados en SQLite.
// No borra respuestas ni progreso: solo sustituye el contenido.
function importarGenerado(siglas, log = () => {}) {
  const base = path.join(carpetaAsignatura(siglas), 'generado');
  const resumen = { temas: 0, paginas: 0, preguntas: 0, preguntasNuevas: 0, referencias: [], avisos: [] };
  const existentes = new Set(db.prepare('SELECT id FROM preguntas WHERE asignatura = ?').all(siglas).map(r => r.id));

  const tx = db.transaction(() => {
    db.prepare('DELETE FROM temas WHERE asignatura = ?').run(siglas);
    db.prepare('DELETE FROM paginas WHERE asignatura = ?').run(siglas);
    db.prepare('DELETE FROM secciones WHERE asignatura = ?').run(siglas);
    db.prepare('UPDATE preguntas SET activa = 0 WHERE asignatura = ?').run(siglas);

    const insTema = db.prepare('INSERT INTO temas (asignatura, id, numero, titulo, descripcion, orden) VALUES (?,?,?,?,?,?)');
    const insPagina = db.prepare('INSERT INTO paginas (asignatura, tema, id, titulo, grupo, orden, fichero, anclas) VALUES (?,?,?,?,?,?,?,?)');
    const insSeccion = db.prepare('INSERT INTO secciones (asignatura, ubicacion, tema, pagina, ancla, titulo, texto) VALUES (?,?,?,?,?,?,?)');
    const upPregunta = db.prepare(`INSERT INTO preguntas (asignatura, id, tema, pagina, ancla, tipo, enunciado, opciones, correcta, respuesta, explicacion, origen, activa)
      VALUES (@asignatura, @id, @tema, @pagina, @ancla, @tipo, @enunciado, @opciones, @correcta, @respuesta, @explicacion, @origen, 1)
      ON CONFLICT(asignatura, id) DO UPDATE SET tema=excluded.tema, pagina=excluded.pagina, ancla=excluded.ancla, tipo=excluded.tipo,
        enunciado=excluded.enunciado, opciones=excluded.opciones, correcta=excluded.correcta, respuesta=excluded.respuesta,
        explicacion=excluded.explicacion, origen=excluded.origen, activa=1`);

    // Temas: generado/temas/<id>/tema.json + paginas/*.html
    const dirTemas = path.join(base, 'temas');
    if (fs.existsSync(dirTemas)) {
      const temas = fs.readdirSync(dirTemas, { withFileTypes: true }).filter(d => d.isDirectory());
      const leidos = [];
      for (const d of temas) {
        const fTema = path.join(dirTemas, d.name, 'tema.json');
        if (!fs.existsSync(fTema)) { resumen.avisos.push(`temas/${d.name}: falta tema.json`); continue; }
        try { leidos.push({ dir: d.name, datos: JSON.parse(fs.readFileSync(fTema, 'utf8')) }); }
        catch (e) { resumen.avisos.push(`temas/${d.name}/tema.json: ${e.message}`); }
      }
      leidos.sort((a, b) => (a.datos.numero ?? 999) - (b.datos.numero ?? 999));
      const idsTema = new Set();
      leidos.forEach(({ dir, datos }, i) => {
        const idTema = datos.id || dir;
        // Un id repetido rompería la clave primaria y, con ella, toda la importación
        if (idsTema.has(idTema)) { resumen.avisos.push(`temas/${dir}: el id «${idTema}» ya lo usa otro tema; se ha saltado`); return; }
        idsTema.add(idTema);
        const idsPagina = new Set();
        insTema.run(siglas, idTema, datos.numero ?? null, datos.titulo || idTema, datos.descripcion || '', i);
        resumen.temas++;
        (datos.paginas || []).forEach((p, j) => {
          if (!p || !p.id) { resumen.avisos.push(`temas/${dir}: hay una página sin id; se ha saltado`); return; }
          if (idsPagina.has(p.id)) { resumen.avisos.push(`temas/${dir}: la página «${p.id}» está repetida; se ha saltado`); return; }
          idsPagina.add(p.id);
          const ruta = rutaSegura(path.join(dirTemas, dir), p.fichero || `paginas/${p.id}.html`);
          if (!ruta || !fs.existsSync(ruta)) { resumen.avisos.push(`temas/${dir}: no existe ${p.fichero}`); return; }
          const html = fs.readFileSync(ruta, 'utf8');
          const relativo = path.relative(path.join(dirTemas, dir), ruta).split(path.sep).join('/');
          insPagina.run(siglas, idTema, p.id, p.titulo || p.id, p.grupo || null, j, `${dir}/${relativo}`, JSON.stringify([p.id, ...anclasDe(html)]));
          resumen.paginas++;
          for (const a of partirEnApartados(html, p.titulo || p.id, p.id)) {
            insSeccion.run(siglas, 'tema', idTema, p.id, a.ancla, a.titulo, a.texto);
          }
        });
        log(`Tema importado: ${datos.titulo || idTema} (${(datos.paginas || []).length} páginas)`);
      });
    }

    // Páginas de referencia de la asignatura
    for (const tipo of ['chuleta', 'glosario', 'enlaces']) {
      const f = path.join(base, `${tipo}.html`);
      if (!fs.existsSync(f)) continue;
      const html = fs.readFileSync(f, 'utf8');
      for (const a of partirEnApartados(html, tipo, tipo)) insSeccion.run(siglas, tipo, null, null, a.ancla, a.titulo, a.texto);
      resumen.referencias.push(tipo);
    }
    if (resumen.referencias.length) log(`Referencia: ${resumen.referencias.join(', ')}`);

    // Preguntas: generado/preguntas/*.json (lista de preguntas)
    const dirPreg = path.join(base, 'preguntas');
    if (fs.existsSync(dirPreg)) {
      for (const f of fs.readdirSync(dirPreg).filter(n => n.endsWith('.json')).sort()) {
        let lista;
        try { lista = JSON.parse(fs.readFileSync(path.join(dirPreg, f), 'utf8')); }
        catch (e) { resumen.avisos.push(`preguntas/${f}: ${e.message}`); continue; }
        if (!Array.isArray(lista)) { resumen.avisos.push(`preguntas/${f}: debe ser una lista`); continue; }
        for (const q of lista) {
          if (!q.id || !q.enunciado || !q.tipo) { resumen.avisos.push(`preguntas/${f}: pregunta sin id, tipo o enunciado`); continue; }
          upPregunta.run({
            asignatura: siglas, id: String(q.id), tema: q.tema || null, pagina: q.pagina || null, ancla: q.ancla || null,
            tipo: q.tipo, enunciado: q.enunciado, opciones: q.opciones ? JSON.stringify(q.opciones) : null,
            correcta: q.correcta == null ? null : String(q.correcta), respuesta: q.respuesta || null,
            explicacion: q.explicacion || null, origen: q.origen || 'teoria'
          });
          resumen.preguntas++;
          if (!existentes.has(String(q.id))) resumen.preguntasNuevas++;
        }
      }
      log(`Preguntas de repaso: ${resumen.preguntas} (${resumen.preguntasNuevas} nuevas)`);
    }
  });
  tx();
  return resumen;
}

/* ---------------- Registro completo (sin Claude) ---------------- */

// Calcula el hash de teoria/ y ejercicios/, detecta cambios y vuelve a importar generado/.
// Si Claude está conectado, la ruta del registro le pasa después los ficheros nuevos o modificados.
function registrar(siglas, log = () => {}) {
  const carpeta = carpetaAsignatura(siglas);
  const anteriores = new Map(db.prepare('SELECT ruta, hash FROM ficheros WHERE asignatura = ?').all(siglas).map(r => [r.ruta, r.hash]));
  const cambios = { nuevos: [], modificados: [], sinCambios: 0, eliminados: [], pendientes: [] };
  const pendientesAntes = new Set(db.prepare('SELECT ruta FROM ficheros WHERE asignatura = ? AND pendiente_claude = 1').all(siglas).map(r => r.ruta));
  const vistos = new Set();

  for (const sub of ['teoria', 'ejercicios']) {
    const lista = recorrer(path.join(carpeta, sub), carpeta, []);
    log(`Revisando ${sub}/: ${lista.length} fichero${lista.length === 1 ? '' : 's'}`);
    for (const ruta of lista) {
      vistos.add(ruta);
      const completo = path.join(carpeta, ruta);
      const hash = hashFichero(completo);
      const tamano = fs.statSync(completo).size;
      const previo = anteriores.get(ruta);
      if (!previo) cambios.nuevos.push(ruta);
      else if (previo !== hash) cambios.modificados.push(ruta);
      else {
        cambios.sinCambios++;
        // Sin cambios, pero un análisis anterior no terminó (por ejemplo, se paró el servidor)
        if (pendientesAntes.has(ruta)) cambios.pendientes.push(ruta);
        continue;
      }
      db.prepare(`INSERT INTO ficheros (asignatura, ruta, carpeta, hash, tamano, registrado_en, pendiente_claude) VALUES (?,?,?,?,?,?,1)
        ON CONFLICT(asignatura, ruta) DO UPDATE SET hash=excluded.hash, tamano=excluded.tamano, registrado_en=excluded.registrado_en, pendiente_claude=1`)
        .run(siglas, ruta, sub, hash, tamano, ahora());
    }
  }
  for (const ruta of anteriores.keys()) {
    if (!vistos.has(ruta)) {
      cambios.eliminados.push(ruta);
      db.prepare('DELETE FROM ficheros WHERE asignatura = ? AND ruta = ?').run(siglas, ruta);
    }
  }
  cambios.nuevos.forEach(r => log(`+ nuevo: ${r}`));
  cambios.modificados.forEach(r => log(`~ modificado: ${r}`));
  cambios.eliminados.forEach(r => log(`- eliminado: ${r}`));
  cambios.pendientes.forEach(r => log(`! pendiente de un análisis con Claude que no terminó: ${r}`));
  if (!cambios.nuevos.length && !cambios.modificados.length && !cambios.eliminados.length && !cambios.pendientes.length) log('No hay ficheros nuevos ni modificados.');

  log('Importando el contenido de generado/…');
  let contenido;
  try {
    contenido = importarGenerado(siglas, log);
  } catch (e) {
    // generado/ con algo que no se puede importar: el registro sigue (y Claude puede corregirlo)
    contenido = { temas: 0, paginas: 0, preguntas: 0, preguntasNuevas: 0, referencias: [], avisos: [`no se ha podido importar generado/: ${e.message}`] };
  }
  contenido.avisos.forEach(a => log(`Aviso: ${a}`));

  const resumen = { fecha: ahora(), ficheros: cambios, contenido, claude: 'pendiente' };
  db.prepare('INSERT INTO registros (asignatura, fecha, resumen) VALUES (?,?,?)').run(siglas, resumen.fecha, JSON.stringify(resumen));
  return resumen;
}

// Marca ficheros como ya tratados: el análisis con Claude ha terminado bien, o no se ha pedido
// (en ese caso la guía de generado/ se prepara a mano). Los que no se marquen siguen pendientes
// y el próximo registro con «Analizar con Claude» los vuelve a pasar a Claude.
function marcarAnalizados(siglas, rutas) {
  const marcar = db.prepare('UPDATE ficheros SET pendiente_claude = 0 WHERE asignatura = ? AND ruta = ?');
  db.transaction(() => rutas.forEach(r => marcar.run(siglas, r)))();
}

module.exports = {
  MATERIALES, listarAsignaturas, leerAsignatura, carpetaAsignatura, rutaSegura,
  recorrer, importarGenerado, registrar, marcarAnalizados, sinTildes, textoPlano
};
