// Activa los hooks de .githooks/ en este clon del repositorio (git config core.hooksPath .githooks).
// Se ejecuta solo con «npm install» (script «prepare») y con «npm run hooks».
// Si la carpeta no es un repositorio git (por ejemplo, un .zip descargado), no hace nada.
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const raiz = path.join(__dirname, '..');
if (!fs.existsSync(path.join(raiz, '.git'))) process.exit(0);
try {
  if (process.platform !== 'win32') fs.chmodSync(path.join(raiz, '.githooks', 'pre-commit'), 0o755);
  execFileSync('git', ['config', 'core.hooksPath', '.githooks'], { cwd: raiz, stdio: 'ignore' });
  console.log('Hooks de git activados: antes de cada commit se comprueba que no subes credenciales (.githooks/pre-commit).');
} catch (e) {
  console.warn('Aviso: no se han podido activar los hooks de git (' + e.message + '). Hazlo a mano con: git config core.hooksPath .githooks');
}
