// Ajustes de la conexión con Claude de ESTE ordenador.
//
// Se guardan en data/claude.json, que no se sube al repositorio (data/ está en .gitignore).
// Así, quien clone el proyecto lo tiene desconectado hasta que lo active con su propio Claude Code.
// Aquí NO se guarda ninguna credencial: la sesión la guarda Claude Code en su carpeta
// (%USERPROFILE%\.claude en Windows, ~/.claude en Linux y macOS).
const fs = require('fs');
const path = require('path');
const { RAIZ } = require('../db');

const FICHERO = path.join(RAIZ, 'data', 'claude.json');

const POR_DEFECTO = {
  activado: false,   // el usuario ha pulsado «Conectar»
  modelo: null,      // null = el modelo por defecto de tu plan; o un alias de Claude Code: "sonnet", "opus"…
  rutaClaude: null   // null = buscar el ejecutable de Claude Code; o la ruta completa a claude.exe / claude
};

function leer() {
  try {
    const datos = JSON.parse(fs.readFileSync(FICHERO, 'utf8'));
    return { ...POR_DEFECTO, ...datos };
  } catch (e) {
    return { ...POR_DEFECTO };
  }
}

function guardar(cambios) {
  const datos = { ...leer(), ...cambios };
  // Por si alguien lo intenta: este fichero no guarda claves ni tokens.
  for (const k of Object.keys(datos)) if (/key|token|secret|password|credential/i.test(k)) delete datos[k];
  fs.mkdirSync(path.dirname(FICHERO), { recursive: true });
  fs.writeFileSync(FICHERO, JSON.stringify(datos, null, 2) + '\n');
  return datos;
}

module.exports = { leer, guardar, FICHERO };
