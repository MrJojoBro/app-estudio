// Ejecuta Claude Code en modo no interactivo («headless»: claude -p) con la sesión de la suscripción.
//
// Reglas de este módulo:
// - La aplicación NUNCA lee, guarda ni pasa credenciales. Usa el programa claude sin modificar,
//   con la sesión que el usuario inició él mismo en Claude Code (claude → /login, o claude auth login).
// - Nunca se usa la API de pago: el proceso hijo se lanza sin ANTHROPIC_API_KEY ni otras variables
//   de autenticación, y se comprueba que la sesión es de claude.ai (authMethod «claude.ai») y que
//   Claude Code no está usando ninguna clave (apiKeySource «none»). Si no es así, se para.
// - No se usa --bare: en ese modo Claude Code no lee la sesión de la suscripción y necesita una clave de API.
// - Claude trabaja dentro de materiales/<asignatura>/ y solo con las herramientas que se le dan.
const { spawn, execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

/* ---------------- Ejecutable y entorno ---------------- */

const WIN = process.platform === 'win32';

// Variables que harían que Claude Code use otra cuenta o la API de pago en vez de la suscripción
// (clave de API, token de API, token OAuth de setup-token, Bedrock/Vertex/Foundry, otra URL de API…).
const VARIABLES_FUERA = /^(ANTHROPIC_|CLAUDE_CODE_OAUTH|CLAUDE_CODE_USE_|CLAUDE_CODE_API_KEY|AWS_BEARER_TOKEN_BEDROCK)/i;

function entornoLimpio() {
  const env = {};
  for (const [k, v] of Object.entries(process.env)) if (!VARIABLES_FUERA.test(k)) env[k] = v;
  return env;
}

function esFichero(ruta) {
  try { return fs.statSync(ruta).isFile(); } catch (e) { return false; }
}

// Busca el ejecutable de Claude Code. En Windows se busca claude.exe (el instalador nativo y npm lo
// instalan así); no se lanza claude.cmd, porque eso obligaría a pasar por la consola (shell).
function buscarEjecutable(rutaConfig) {
  if (rutaConfig) return esFichero(rutaConfig) ? rutaConfig : null;
  const carpetas = (process.env.PATH || process.env.Path || '').split(path.delimiter).filter(Boolean);
  const candidatos = [];
  for (const c of carpetas) {
    if (WIN) {
      candidatos.push(path.join(c, 'claude.exe'));
      // npm deja claude.cmd en la carpeta global y el ejecutable de verdad en node_modules
      if (esFichero(path.join(c, 'claude.cmd'))) candidatos.push(path.join(c, 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe'));
    } else {
      candidatos.push(path.join(c, 'claude'));
    }
  }
  const casa = os.homedir();
  if (WIN) {
    candidatos.push(path.join(casa, '.local', 'bin', 'claude.exe'));
    if (process.env.APPDATA) candidatos.push(path.join(process.env.APPDATA, 'npm', 'node_modules', '@anthropic-ai', 'claude-code', 'bin', 'claude.exe'));
  } else {
    candidatos.push(path.join(casa, '.local', 'bin', 'claude'), path.join(casa, '.claude', 'local', 'claude'));
  }
  return candidatos.find(esFichero) || null;
}

function ejecutarCorto(exe, args, limiteMs = 30000) {
  return new Promise(resolve => {
    execFile(exe, args, { env: entornoLimpio(), timeout: limiteMs, windowsHide: true, maxBuffer: 1024 * 1024 }, (error, stdout, stderr) => {
      resolve({ codigo: error ? (typeof error.code === 'number' ? error.code : -1) : 0, stdout: String(stdout || ''), stderr: String(stderr || ''), error });
    });
  });
}

/* ---------------- Comprobación de la sesión ---------------- */

// Devuelve { listo, motivo, mensaje, version, ejecutable, cuenta }.
// motivo: 'no-instalado' | 'sin-sesion' | 'no-suscripcion' | 'error' | null
async function comprobarSesion(rutaConfig) {
  const exe = buscarEjecutable(rutaConfig);
  if (!exe) {
    return { listo: false, motivo: 'no-instalado', mensaje: rutaConfig
      ? `No existe el ejecutable de Claude Code que pone en data/claude.json (${rutaConfig}).`
      : 'No se encuentra Claude Code en este ordenador. Instálalo (https://code.claude.com/docs) y abre una terminal nueva.' };
  }
  const v = await ejecutarCorto(exe, ['--version']);
  if (v.codigo !== 0) return { listo: false, motivo: 'error', ejecutable: exe, mensaje: 'Claude Code no arranca: ' + (v.stderr || v.stdout || (v.error && v.error.message) || '').trim().slice(0, 300) };
  const version = v.stdout.trim().split(/\s+/)[0];

  const a = await ejecutarCorto(exe, ['auth', 'status']);
  let info;
  try { info = JSON.parse(a.stdout); } catch (e) {
    return { listo: false, motivo: 'error', ejecutable: exe, version, mensaje: 'No se ha podido leer el estado de la sesión de Claude Code (claude auth status). Actualiza Claude Code con «claude update».' };
  }
  if (!info.loggedIn) {
    return { listo: false, motivo: 'sin-sesion', ejecutable: exe, version,
      mensaje: 'Claude Code no tiene ninguna sesión iniciada. Abre una terminal, escribe «claude auth login» (o «claude» y luego /login), elige tu cuenta de Claude (Pro) y vuelve a pulsar «Conectar».' };
  }
  const suscripcion = info.authMethod === 'claude.ai' && (info.apiProvider || 'firstParty') === 'firstParty' && !info.apiKeySource;
  if (!suscripcion) {
    const como = info.apiKeySource ? `una clave de API (${info.apiKeySource})` : `«${info.authMethod}»${info.apiProvider && info.apiProvider !== 'firstParty' ? ' con ' + info.apiProvider : ''}`;
    return { listo: false, motivo: 'no-suscripcion', ejecutable: exe, version,
      mensaje: `Claude Code está configurado para usar ${como} y no la sesión de tu suscripción. Esta aplicación solo usa la suscripción: cierra esa sesión («claude auth logout»), quita la clave de la configuración de Claude Code si la hay e inicia sesión con tu cuenta de Claude («claude auth login»).` };
  }
  const cuenta = { email: info.email || null, plan: info.subscriptionType || null };
  return { listo: true, motivo: null, ejecutable: exe, version, cuenta, mensaje: null };
}

/* ---------------- Ejecución de una tarea ---------------- */

class ErrorClaude extends Error {
  constructor(mensaje, codigo) { super(mensaje); this.codigo = codigo || 'claude-error'; }
}

// Claude Code no tiene la conversación que se quiere continuar (--resume): se borró su historial,
// se cambió la carpeta de trabajo… Se comprueba antes que los demás errores, porque el mensaje lleva
// el id de la sesión y un id puede contener por azar cifras como «401» o «403».
function sinConversacion(texto) {
  return /No conversation found/i.test(texto || '');
}

// Saturación temporal de los servidores («Server is temporarily limiting requests (not your usage limit)»,
// «Overloaded»): no es el límite del plan y basta con reintentar en un rato. Se comprueba antes que
// mensajeLimite, porque el texto contiene «usage limit».
function saturado(texto) {
  return /not your usage limit|temporarily limiting|overloaded/i.test(texto || '');
}

function mensajeLimite(texto) {
  return /usage limit|limit reached|hit your|rate.?limit|5-hour|weekly limit|out of usage|spend limit/i.test(texto || '');
}

// Lanza «claude -p» y devuelve { texto, sesion, estructurado, denegados }.
// opciones:
//   exe, cwd               ejecutable y carpeta de trabajo (materiales/<asignatura>)
//   prompt                 el encargo (se pasa por la entrada estándar, no por la línea de órdenes)
//   sistema                texto que se añade al prompt de sistema de Claude Code
//   herramientas           herramientas disponibles (por defecto solo lectura: Read, Glob, Grep)
//   permitir               reglas que se aprueban sin preguntar, p. ej. «Edit(./generado/**)»
//   esquema                JSON Schema de la respuesta (salida estructurada)
//   sesion                 id de una conversación anterior para continuarla (chat)
//   persistir              guardar la conversación para poder continuarla (solo el chat)
//   modelo                 alias o nombre del modelo (null = el de tu plan)
//   onTexto(trozo)         texto de la respuesta a medida que llega
//   onEvento({ tipo, … })  herramientas usadas, reintentos…
//   senal                  AbortSignal para cancelar
//   limiteMs               tiempo máximo
function ejecutar(op) {
  const herramientas = op.herramientas || ['Read', 'Glob', 'Grep'];
  const args = [
    '-p',
    '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
    // Todo lo que no esté permitido expresamente se deniega (no hay nadie para aprobarlo).
    '--permission-mode', 'dontAsk',
    '--tools', herramientas.join(','),
    // Sin ningún fichero de ajustes (ni del usuario ni de materiales/<SIGLAS>/.claude/), hooks, plugins
    // ni servidores MCP: solo lo que se pasa aquí. Con «project», un .claude/settings.json dentro de la
    // carpeta de la asignatura podía cambiar el modelo, ejecutar hooks o mandar la sesión a otro servidor
    // (env.ANTHROPIC_BASE_URL) sin que lo detectara ninguna comprobación.
    '--setting-sources', '',
    '--strict-mcp-config',
    '--disable-slash-commands'
  ];
  if (op.permitir && op.permitir.length) args.push('--allowedTools', op.permitir.join(','));
  if (op.modelo) args.push('--model', op.modelo);
  if (op.sistema) args.push('--append-system-prompt', op.sistema);
  if (op.esquema) args.push('--json-schema', JSON.stringify(op.esquema));
  if (op.sesion) args.push('--resume', op.sesion);
  if (!op.persistir) args.push('--no-session-persistence');

  return new Promise((resolve, reject) => {
    let hijo;
    try {
      hijo = spawn(op.exe, args, { cwd: op.cwd, env: entornoLimpio(), windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    } catch (e) {
      return reject(new ErrorClaude('No se ha podido lanzar Claude Code: ' + e.message));
    }
    let terminado = false;
    let resultado = null;
    let errorPropio = null;
    let resto = '';
    let stderr = '';
    let temporizador = null;

    const parar = motivo => {
      if (terminado || errorPropio) return;
      errorPropio = motivo;
      try { hijo.kill('SIGINT'); } catch (e) { /* ya terminado */ }
      setTimeout(() => { try { hijo.kill('SIGTERM'); } catch (e) { /* ya terminado */ } }, 4000).unref();
    };
    if (op.senal) {
      if (op.senal.aborted) parar(new ErrorClaude('Cancelado.', 'cancelado'));
      else op.senal.addEventListener('abort', () => parar(new ErrorClaude('Cancelado.', 'cancelado')), { once: true });
    }
    if (op.limiteMs) temporizador = setTimeout(() => parar(new ErrorClaude('Claude ha tardado demasiado y se ha parado la tarea.', 'tiempo')), op.limiteMs);

    const evento = e => { try { op.onEvento && op.onEvento(e); } catch (err) { /* el que escucha no debe romper la tarea */ } };

    const linea = texto => {
      if (!texto.trim()) return;
      let m;
      try { m = JSON.parse(texto); } catch (e) { return; }
      if (m.type === 'system' && m.subtype === 'init') {
        // Comprobación final: si Claude Code fuera a usar una clave de API, se para antes de la primera petición.
        if (m.apiKeySource && m.apiKeySource !== 'none') {
          return parar(new ErrorClaude(`Claude Code iba a usar una clave de API (${m.apiKeySource}) en vez de tu suscripción. Se ha parado la tarea.`, 'no-suscripcion'));
        }
        evento({ tipo: 'inicio', modelo: m.model, version: m.claude_code_version, sesion: m.session_id });
      } else if (m.type === 'system' && m.subtype === 'api_retry') {
        evento({ tipo: 'reintento', intento: m.attempt, maximo: m.max_retries, error: m.error, esperaMs: m.retry_delay_ms });
      } else if (m.type === 'stream_event' && !m.parent_tool_use_id) {
        const d = m.event && m.event.delta;
        if (d && d.type === 'text_delta' && op.onTexto) { try { op.onTexto(d.text); } catch (err) { /* nada */ } }
      } else if (m.type === 'assistant' && m.message && Array.isArray(m.message.content)) {
        for (const b of m.message.content) if (b.type === 'tool_use') evento({ tipo: 'herramienta', nombre: b.name, entrada: b.input || {} });
      } else if (m.type === 'result') {
        resultado = m;
      }
    };

    hijo.stdout.setEncoding('utf8');
    hijo.stdout.on('data', trozo => {
      resto += trozo;
      let i;
      while ((i = resto.indexOf('\n')) >= 0) { linea(resto.slice(0, i)); resto = resto.slice(i + 1); }
    });
    hijo.stderr.setEncoding('utf8');
    hijo.stderr.on('data', t => { stderr = (stderr + t).slice(-4000); });
    hijo.stdin.on('error', () => { /* el proceso pudo terminar antes de leer */ });
    hijo.on('error', e => { errorPropio = errorPropio || new ErrorClaude('No se ha podido lanzar Claude Code: ' + e.message); });
    hijo.on('close', codigo => {
      terminado = true;
      if (temporizador) clearTimeout(temporizador);
      if (resto) linea(resto);
      if (errorPropio) return reject(errorPropio);
      if (!resultado) {
        if (op.sesion && sinConversacion(stderr)) return reject(new ErrorClaude('No se encuentra la conversación de Claude Code que se quería continuar.', 'sin-conversacion'));
        const detalle = (stderr || '').trim().split('\n').slice(-3).join(' ').slice(0, 400);
        return reject(new ErrorClaude(`Claude Code ha terminado sin respuesta (código ${codigo}).${detalle ? ' ' + detalle : ''}`));
      }
      const textoError = [resultado.result, ...(resultado.errors || [])].filter(Boolean).join(' ');
      if (resultado.is_error || resultado.subtype !== 'success') {
        if (op.sesion && sinConversacion(textoError)) return reject(new ErrorClaude('No se encuentra la conversación de Claude Code que se quería continuar.', 'sin-conversacion'));
        if (saturado(textoError)) return reject(new ErrorClaude('Los servidores de Claude están saturados ahora mismo (no es el límite de tu plan). Vuelve a intentarlo en un par de minutos.', 'saturado'));
        if (mensajeLimite(textoError)) return reject(new ErrorClaude('Has llegado al límite de uso de tu plan de Claude. Vuelve a intentarlo cuando se renueve (lo ves en claude.ai → Ajustes → Uso).', 'limite'));
        if (/authenticat|not logged in|log ?in again|oauth|\b401\b|\b403\b/i.test(textoError)) return reject(new ErrorClaude('Claude Code no ha podido usar tu sesión (puede haber caducado o ser un fallo de red). Vuelve a intentarlo y, si sigue igual, inicia sesión otra vez en una terminal con «claude auth login».', 'sesion'));
        if (resultado.subtype === 'error_max_turns') return reject(new ErrorClaude('Claude no ha terminado la tarea en el número de pasos permitido.'));
        return reject(new ErrorClaude('Claude no ha podido completar la tarea: ' + (textoError || resultado.subtype).slice(0, 500)));
      }
      resolve({
        texto: resultado.result || '',
        sesion: resultado.session_id || null,
        estructurado: resultado.structured_output,
        denegados: resultado.permission_denials || []
      });
    });

    hijo.stdin.end(op.prompt, 'utf8');
  });
}

module.exports = { buscarEjecutable, comprobarSesion, ejecutar, entornoLimpio, ErrorClaude };
