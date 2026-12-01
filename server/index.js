// Estudio DAM — servidor local
const path = require('path');
const express = require('express');
const { RAIZ } = require('./db');
const M = require('./materiales');
const api = require('./api');
const claude = require('./claude/puente');

const PUERTO = Number(process.env.PORT) || 3000;
const HOST = '127.0.0.1'; // solo accesible desde este ordenador

const app = express();
app.disable('x-powered-by');

app.use('/api', api);
app.use('/vendor/prism', express.static(path.join(RAIZ, 'node_modules', 'prismjs')));
app.use(express.static(path.join(RAIZ, 'public')));

app.use('/api', (err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: err.message });
});

// Al arrancar se importa lo que haya en generado/ de cada asignatura
// (el análisis de ficheros nuevos se hace con el botón "Registrar").
for (const a of M.listarAsignaturas()) {
  try {
    const r = M.importarGenerado(a.siglas);
    r.avisos.forEach(x => console.warn(`[${a.siglas}] ${x}`));
  } catch (e) {
    console.error(`[${a.siglas}] No se pudo importar generado/: ${e.message}`);
  }
}

app.listen(PUERTO, HOST, () => {
  console.log(`Estudio DAM en http://localhost:${PUERTO}`);
  claude.comprobar().then(e => {
    console.log('Conexión con Claude: ' + (e.conectado ? 'activa. ' : e.activado ? 'activada, pero con un problema. ' : 'desactivada. ') + (e.activado ? e.mensaje : 'Se activa en la aplicación con «Conectar».'));
  }).catch(e => console.log('Conexión con Claude: no se ha podido comprobar (' + e.message + ').'));
});
