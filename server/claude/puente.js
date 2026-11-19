// Puente con Claude.
//
// TODAVÍA NO ESTÁ CONECTADO. Este módulo define la interfaz que usa el resto de la
// aplicación; cuando se conecte, aquí se invocará Claude Code con la sesión de la
// suscripción (Agent SDK o `claude -p --output-format stream-json`), quitando
// ANTHROPIC_API_KEY del entorno del proceso hijo y limitando las herramientas a
// Read, Glob y Grep dentro de materiales/<asignatura>/.
//
// Mientras tanto, todas las funciones lanzan ClaudeNoConectado y las rutas
// responden 503 con un mensaje que la interfaz enseña al usuario.

class ClaudeNoConectado extends Error {
  constructor() {
    super('La conexión con Claude todavía no está activada.');
    this.codigo = 'claude-no-conectado';
  }
}

// Estado que se enseña en la interfaz
function estado() {
  return {
    conectado: false,
    mensaje: 'La conexión con Claude todavía no está activada. El chat, la generación de preguntas y el generador de exámenes funcionarán cuando se conecte.'
  };
}

// Chat: pregunta dentro de una asignatura/tema. onTrozo recibe el texto en streaming.
// Devuelve { texto, sesion } (sesion = id para continuar la conversación).
async function preguntar(/* { asignatura, tema, mensaje, sesion, onTrozo } */) {
  throw new ClaudeNoConectado();
}

// Registro: analiza ficheros nuevos o modificados y escribe en generado/.
async function analizarMaterial(/* { asignatura, ficheros, onLog } */) {
  throw new ClaudeNoConectado();
}

// Preguntas nuevas de un tema que no repitan las existentes. Devuelve una lista de preguntas.
async function generarPreguntas(/* { asignatura, tema, existentes, cuantas } */) {
  throw new ClaudeNoConectado();
}

// Examen según parámetros. Devuelve { titulo, enunciado, solucion } en Markdown.
async function generarExamen(/* { asignatura, parametros } */) {
  throw new ClaudeNoConectado();
}

module.exports = { ClaudeNoConectado, estado, preguntar, analizarMaterial, generarPreguntas, generarExamen };
