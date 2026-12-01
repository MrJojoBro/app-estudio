// Base de datos local (SQLite). Se crea sola en data/estudio.db la primera vez.
const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');

const RAIZ = path.join(__dirname, '..');
const CARPETA_DATOS = path.join(RAIZ, 'data');
fs.mkdirSync(CARPETA_DATOS, { recursive: true });

const db = new Database(path.join(CARPETA_DATOS, 'estudio.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
-- Último acceso a cada asignatura (para las tarjetas del inicio)
CREATE TABLE IF NOT EXISTS accesos (
  asignatura TEXT PRIMARY KEY,
  ultimo_acceso TEXT NOT NULL
);

-- Ficheros de teoria/ y ejercicios/ ya registrados, con su hash
CREATE TABLE IF NOT EXISTS ficheros (
  asignatura TEXT NOT NULL,
  ruta TEXT NOT NULL,            -- relativa a la carpeta de la asignatura (p. ej. teoria/tema1.pdf)
  carpeta TEXT NOT NULL,         -- teoria | ejercicios
  hash TEXT NOT NULL,
  tamano INTEGER NOT NULL,
  registrado_en TEXT NOT NULL,
  PRIMARY KEY (asignatura, ruta)
);

-- Historial de registros
CREATE TABLE IF NOT EXISTS registros (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  asignatura TEXT NOT NULL,
  fecha TEXT NOT NULL,
  resumen TEXT NOT NULL          -- JSON
);

-- Contenido importado desde generado/
CREATE TABLE IF NOT EXISTS temas (
  asignatura TEXT NOT NULL,
  id TEXT NOT NULL,
  numero INTEGER,
  titulo TEXT NOT NULL,
  descripcion TEXT,
  orden INTEGER NOT NULL,
  PRIMARY KEY (asignatura, id)
);

CREATE TABLE IF NOT EXISTS paginas (
  asignatura TEXT NOT NULL,
  tema TEXT NOT NULL,
  id TEXT NOT NULL,
  titulo TEXT NOT NULL,
  grupo TEXT,
  orden INTEGER NOT NULL,
  fichero TEXT NOT NULL,         -- relativo a generado/temas/<tema>/
  anclas TEXT NOT NULL DEFAULT '[]', -- JSON: ids que contiene la página
  PRIMARY KEY (asignatura, tema, id)
);

-- Trozos de texto por apartado, para el buscador
CREATE TABLE IF NOT EXISTS secciones (
  asignatura TEXT NOT NULL,
  ubicacion TEXT NOT NULL,       -- 'tema' | 'chuleta' | 'glosario' | 'enlaces'
  tema TEXT,
  pagina TEXT,
  ancla TEXT,
  titulo TEXT NOT NULL,
  texto TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_secciones_asig ON secciones(asignatura);

-- Progreso: páginas marcadas como estudiadas
CREATE TABLE IF NOT EXISTS estudiadas (
  asignatura TEXT NOT NULL,
  tema TEXT NOT NULL,
  pagina TEXT NOT NULL,
  fecha TEXT NOT NULL,
  PRIMARY KEY (asignatura, tema, pagina)
);

-- Banco de preguntas de repaso
CREATE TABLE IF NOT EXISTS preguntas (
  asignatura TEXT NOT NULL,
  id TEXT NOT NULL,
  tema TEXT,
  pagina TEXT,
  ancla TEXT,
  tipo TEXT NOT NULL,            -- test | vf | corta | completar
  enunciado TEXT NOT NULL,       -- HTML
  opciones TEXT,                 -- JSON (test)
  correcta TEXT,                 -- índice (test), "true"/"false" (vf), texto (completar)
  respuesta TEXT,                -- HTML con la respuesta modelo
  explicacion TEXT,              -- HTML
  origen TEXT NOT NULL DEFAULT 'teoria', -- teoria | practica
  activa INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (asignatura, id)
);

CREATE TABLE IF NOT EXISTS respuestas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  asignatura TEXT NOT NULL,
  pregunta TEXT NOT NULL,
  acierto INTEGER NOT NULL,
  fecha TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_respuestas ON respuestas(asignatura, pregunta, id);

-- Ejemplos guardados desde el chat
CREATE TABLE IF NOT EXISTS ejemplos_guardados (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  asignatura TEXT NOT NULL,
  tema TEXT,
  titulo TEXT NOT NULL,
  lenguaje TEXT,
  contenido TEXT NOT NULL,
  fecha TEXT NOT NULL
);

-- Chat con Claude (se usará al conectar Claude)
CREATE TABLE IF NOT EXISTS chats (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  asignatura TEXT NOT NULL,
  tema TEXT,
  titulo TEXT,
  sesion_claude TEXT,            -- id de sesión para continuar (resume)
  creado TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS mensajes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  chat INTEGER NOT NULL REFERENCES chats(id) ON DELETE CASCADE,
  rol TEXT NOT NULL,             -- usuario | claude
  contenido TEXT NOT NULL,
  fecha TEXT NOT NULL
);

-- Exámenes generados
CREATE TABLE IF NOT EXISTS examenes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  asignatura TEXT NOT NULL,
  titulo TEXT NOT NULL,
  parametros TEXT NOT NULL,      -- JSON
  enunciado TEXT NOT NULL,       -- Markdown
  solucion TEXT,                 -- Markdown
  fecha TEXT NOT NULL
  -- adjuntos TEXT (se añade abajo si falta)
);
`);

// Columnas añadidas después de crear la tabla (las bases de datos antiguas no las tienen).
// adjuntos: JSON [{ ruta, contenido }] con el proyecto base y los datos de un examen práctico.
if (!db.prepare('PRAGMA table_info(examenes)').all().some(c => c.name === 'adjuntos')) {
  db.exec('ALTER TABLE examenes ADD COLUMN adjuntos TEXT');
}

// pendiente_claude: 1 mientras el fichero (nuevo o modificado) no haya pasado por un análisis con Claude
// que terminara bien. Se guarda en la base de datos para que, si el servidor se para a mitad del
// análisis (se cierra la ventana, el PC se suspende…), el próximo registro lo vuelva a analizar.
if (!db.prepare('PRAGMA table_info(ficheros)').all().some(c => c.name === 'pendiente_claude')) {
  db.exec('ALTER TABLE ficheros ADD COLUMN pendiente_claude INTEGER NOT NULL DEFAULT 0');
}

function ahora() { return new Date().toISOString(); }

module.exports = { db, ahora, RAIZ };
