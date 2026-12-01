// Comprueba que no se suben credenciales de Claude/Anthropic ni datos locales.
//
// - Sin argumentos (lo usa el hook .githooks/pre-commit): revisa lo preparado para el commit.
// - Con --todo («npm run comprobar-secretos»): revisa todos los ficheros versionados.
//
// La conexión con Claude usa la sesión de Claude Code de cada usuario, que está fuera del proyecto,
// así que normalmente no salta nunca. Está por si alguien copia ahí un token o un .env por error.
const { execFileSync } = require('child_process');

const git = args => execFileSync('git', args, { maxBuffer: 256 * 1024 * 1024 });

const NOMBRES = [
  [/(^|\/)\.?credentials\.json$/i, 'fichero de credenciales'],
  [/(^|\/)\.claude\.json$/i, 'configuración personal de Claude Code'],
  [/(^|\/)\.claude\/settings\.local\.json$/i, 'ajustes locales de Claude Code'],
  [/(^|\/)\.env(\.(?!example$)[^/]*)?$/i, 'fichero de variables de entorno (.env)'],
  [/^data\//, 'datos locales y progreso (data/)'],
  [/\.(db|sqlite|sqlite3)(-wal|-shm|-journal)?$/i, 'base de datos']
];

const CONTENIDO = [
  [/sk-ant-[a-z]{2,}\d*-[A-Za-z0-9_-]{20,}/, 'clave o token de Anthropic (sk-ant-…)'],
  [/\b(ANTHROPIC_API_KEY|ANTHROPIC_AUTH_TOKEN|CLAUDE_CODE_OAUTH_TOKEN)\s*[=:]\s*["']?[A-Za-z0-9_-]{8,}/, 'variable con una credencial de Claude'],
  [/"(accessToken|refreshToken)"\s*:\s*"[^"]{16,}"/, 'token OAuth (accessToken / refreshToken)'],
  [/"claudeAiOauth"\s*:/, 'credenciales de Claude Code (claudeAiOauth)']
];

const todo = process.argv.includes('--todo');
let ficheros;
try {
  ficheros = git(todo ? ['ls-files', '-z'] : ['diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z'])
    .toString('utf8').split('\0').filter(Boolean);
} catch (e) {
  console.error('comprobar-secretos: no se puede leer la lista de ficheros de git: ' + e.message);
  process.exit(1);
}

const problemas = [];
for (const f of ficheros) {
  const nombre = NOMBRES.find(([re]) => re.test(f));
  if (nombre) { problemas.push(`${f}: ${nombre[1]}`); continue; }
  let datos;
  try { datos = git(['show', ':' + f]); } catch (e) { continue; } // eliminado o no está en el índice
  if (datos.length > 20 * 1024 * 1024 || datos.subarray(0, 8000).includes(0)) continue; // binario o enorme
  const texto = datos.toString('utf8');
  const lineas = texto.split('\n');
  for (const [re, que] of CONTENIDO) {
    const i = lineas.findIndex(l => re.test(l));
    if (i >= 0) problemas.push(`${f}:${i + 1}: ${que}`);
  }
}

if (problemas.length) {
  console.error('\n✖ No se puede hacer el commit: hay credenciales o datos locales que no deben subirse.\n');
  problemas.forEach(p => console.error('  - ' + p));
  console.error('\nQuítalos del commit (git restore --staged <fichero>) y, si son secretos de verdad, bórralos del fichero.');
  console.error('Si estás seguro de que es un falso positivo, revisa el fichero antes de saltarte la comprobación con git commit --no-verify.\n');
  process.exit(1);
}
if (todo) console.log(`comprobar-secretos: ${ficheros.length} ficheros revisados, sin credenciales ni datos locales.`);
