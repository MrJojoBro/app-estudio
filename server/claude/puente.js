// Puente con Claude.
//
// Usa Claude Code en modo no interactivo («headless»: claude -p) con la sesión de TU suscripción
// (Pro, Max…). No usa la API de pago ni guarda credenciales: ver cli.js.
// La conexión se activa en la aplicación con el botón «Conectar» y se guarda en data/claude.json,
// que no se sube al repositorio. Mientras no esté conectada, las funciones lanzan ClaudeNoConectado
// y las rutas responden 503 con un mensaje que la interfaz enseña al usuario.
const path = require('path');
const cli = require('./cli');
const config = require('./config');
const M = require('../materiales');

class ClaudeNoConectado extends Error {
  constructor(mensaje) {
    super(mensaje || 'La conexión con Claude no está activada.');
    this.codigo = 'claude-no-conectado';
  }
}

class ClaudeOcupado extends Error {
  constructor(tarea) {
    super(`Claude ya está trabajando en otra tarea (${tarea}). Espera a que termine.`);
    this.codigo = 'claude-ocupado';
  }
}

/* ---------------- Estado de la conexión ---------------- */

const MENSAJE_DESACTIVADO = 'Conéctala para usar tu Claude Code con la sesión de tu suscripción: el chat, las preguntas nuevas, el análisis del material y el generador de exámenes gastan del uso de tu plan, no de la API.';
const VIGENCIA_MS = 60 * 1000; // cada cuánto se vuelve a comprobar la sesión de Claude Code

let cache = null; // { cuando, estado, ejecutable }

function construirEstado(cfg, s) {
  if (!cfg.activado) return { activado: false, conectado: false, mensaje: MENSAJE_DESACTIVADO };
  if (!s.listo) return { activado: true, conectado: false, motivo: s.motivo, version: s.version || null, mensaje: s.mensaje };
  const plan = s.cuenta && s.cuenta.plan ? ` (plan ${s.cuenta.plan})` : '';
  return { activado: true, conectado: true, version: s.version,
    mensaje: `Claude Code ${s.version} con la sesión de tu cuenta de Claude${plan}. Lo que hagas aquí gasta del uso de tu plan.` };
}

// Último estado conocido, sin volver a comprobar
function estado() {
  const cfg = config.leer();
  if (!cfg.activado) return construirEstado(cfg);
  return cache ? cache.estado : { activado: true, conectado: false, mensaje: 'Comprobando la conexión con Claude Code…' };
}

// Comprueba la sesión de Claude Code (como mucho una vez por minuto, salvo que se fuerce)
async function comprobar({ forzar = false } = {}) {
  const cfg = config.leer();
  if (!cfg.activado) { cache = null; return construirEstado(cfg); }
  if (!forzar && cache && Date.now() - cache.cuando < VIGENCIA_MS) return cache.estado;
  const s = await cli.comprobarSesion(cfg.rutaClaude);
  cache = { cuando: Date.now(), estado: construirEstado(cfg, s), ejecutable: s.ejecutable };
  return cache.estado;
}

// «Conectar»: solo se guarda si Claude Code tiene una sesión de suscripción válida.
async function activar() {
  const cfg = config.leer();
  const s = await cli.comprobarSesion(cfg.rutaClaude);
  if (!s.listo) {
    cache = null;
    if (cfg.activado) config.guardar({ activado: false });
    return { activado: false, conectado: false, motivo: s.motivo, mensaje: s.mensaje };
  }
  const nuevo = config.guardar({ activado: true });
  cache = { cuando: Date.now(), estado: construirEstado(nuevo, s), ejecutable: s.ejecutable };
  return cache.estado;
}

function desactivar() {
  cache = null;
  return construirEstado(config.guardar({ activado: false }));
}

async function preparar() {
  const e = await comprobar();
  // Se lee el ejecutable justo después de comprobar: otra tarea que falle puede vaciar la caché.
  const exe = cache && cache.ejecutable;
  if (!e.conectado || !exe) throw new ClaudeNoConectado(e.activado ? e.mensaje : 'La conexión con Claude no está activada. ' + MENSAJE_DESACTIVADO);
  return { exe, modelo: config.leer().modelo || null };
}

// Una sola tarea de Claude a la vez: así no se gasta el uso del plan dos veces por un doble clic.
let tareaEnCurso = null;
async function conTurno(nombre, fn) {
  if (tareaEnCurso) throw new ClaudeOcupado(tareaEnCurso);
  tareaEnCurso = nombre;
  try {
    return await fn();
  } catch (e) {
    if (e instanceof cli.ErrorClaude && e.codigo !== 'cancelado') cache = null; // se vuelve a comprobar la sesión la próxima vez
    throw e;
  } finally {
    tareaEnCurso = null;
  }
}

/* ---------------- Contexto común ---------------- */

function contexto(a) {
  return [
    `Asignatura: ${a.nombre} (${a.siglas}), de 2º de DAM (Desarrollo de Aplicaciones Multiplataforma).`,
    'Tu carpeta de trabajo es la de la asignatura:',
    '- asignatura.json: datos de la asignatura, resultados de aprendizaje (RA) y criterios de evaluación.',
    '- teoria/: los apuntes (PDF, docx, md…), a veces separados por temas (teoria/tema-1/…).',
    '- ejercicios/: las prácticas del alumno, una carpeta por práctica.',
    '- examenes/: enunciados de exámenes reales, si los hay.',
    '- generado/: la guía de estudio (temas/<tema>/tema.json y paginas/*.html, preguntas/*.json, chuleta.html, glosario.html, enlaces.html, ejemplos/, practicas/).'
  ].join('\n');
}

const REGLAS = [
  'Normas:',
  '- Escribe en español de España.',
  '- Básate en los apuntes y en el material de esta carpeta. Lo que añadas que no esté en los apuntes, para que se entienda mejor, tiene que quedar marcado como añadido.',
  '- Si ves un error en los apuntes, no lo copies: avisa, explica lo correcto y di la fuente oficial (documentación del lenguaje o de la herramienta, BOE…).'
].join('\n');

const rel = (cwd, p) => (p ? path.relative(cwd, path.resolve(cwd, String(p))).split(path.sep).join('/') : '');

// Línea del registro para cada cosa que hace Claude
function describirEvento(e, cwd) {
  if (e.tipo === 'inicio') return `Claude Code ${e.version || ''} · modelo ${e.modelo || 'por defecto'}`;
  if (e.tipo === 'reintento') return `Claude: reintento ${e.intento} de ${e.maximo} (${e.error || 'error'}), espera ${Math.round((e.esperaMs || 0) / 1000)} s`;
  if (e.tipo !== 'herramienta') return null;
  const i = e.entrada || {};
  switch (e.nombre) {
    case 'Read': return `Claude lee ${rel(cwd, i.file_path)}${i.pages ? ' (págs. ' + i.pages + ')' : ''}`;
    case 'Write': return `Claude escribe ${rel(cwd, i.file_path)}`;
    case 'Edit': return `Claude modifica ${rel(cwd, i.file_path)}`;
    case 'Glob': return `Claude busca ficheros: ${i.pattern || ''}`;
    case 'Grep': return `Claude busca «${i.pattern || ''}»`;
    case 'WebSearch': return `Claude busca en Internet: ${i.query || ''}`;
    case 'WebFetch': return `Claude consulta ${i.url || ''}`;
    default: return `Claude usa ${e.nombre}`;
  }
}

/* ---------------- Chat ---------------- */

// Pregunta dentro de una asignatura (y, si se elige, de un tema). onTrozo recibe el texto en streaming.
// Devuelve { texto, sesion, reiniciada } (sesion = id de la conversación de Claude Code, para continuarla;
// reiniciada = la conversación anterior ya no estaba en Claude Code y se ha empezado otra sin su historial).
async function preguntar({ asignatura, tema, mensaje, sesion, onTrozo, senal } = {}) {
  const { exe, modelo } = await preparar();
  return conTurno('chat', async () => {
    const enfoque = tema
      ? `El alumno está estudiando el tema ${tema.numero != null ? tema.numero + ' · ' : ''}${tema.titulo} (generado/temas/${tema.id}/ y su parte de teoria/).`
      : 'El alumno pregunta sobre toda la asignatura.';
    const promptNuevo = [contexto(asignatura), '', REGLAS, '', enfoque, '', 'Mensaje del alumno:', mensaje].join('\n');
    // El enfoque se repite siempre al continuar: el alumno puede cambiar de tema (o a toda la asignatura)
    // a mitad de conversación y Claude tiene que saberlo.
    const promptSeguir = `[${enfoque}]\n\n` + mensaje;
    const op = {
      exe, modelo, cwd: M.carpetaAsignatura(asignatura.siglas), persistir: true, onTexto: onTrozo, senal, limiteMs: 15 * 60 * 1000,
      sistema: 'Eres el tutor de estudio de esta asignatura. Explica paso a paso, con ejemplos cortos, en Markdown (los bloques de código con su lenguaje). ' +
        'Antes de responder busca en la carpeta lo que haga falta (primero generado/, luego teoria/ y ejercicios/) y di de qué fichero sale. No modifiques ningún fichero.'
    };
    if (sesion) {
      try {
        const r = await cli.ejecutar({ ...op, prompt: promptSeguir, sesion });
        return { texto: r.texto, sesion: r.sesion || sesion, reiniciada: false };
      } catch (e) {
        // Solo si la conversación ya no está en Claude Code (se borró su historial) se empieza otra.
        // Cualquier otro error se muestra: reintentar desde cero gastaría el uso del plan dos veces.
        if (e.codigo !== 'sin-conversacion') throw e;
      }
    }
    const r = await cli.ejecutar({ ...op, prompt: promptNuevo });
    return { texto: r.texto, sesion: r.sesion, reiniciada: !!sesion };
  });
}

/* ---------------- Análisis del material (registro) ---------------- */

const FORMATO_GENERADO = [
  'FORMATO DE generado/ (es lo que lee la aplicación; respétalo exactamente):',
  '',
  '1. Teoría. Cada tema es una carpeta generado/temas/tema-N/ con:',
  '   - tema.json: { "id": "tema-N", "numero": N, "titulo": "…", "descripcion": "una o dos frases", "paginas": [ { "id": "…", "titulo": "…", "grupo": "Lecciones del Tema N", "fichero": "paginas/<id>.html" } ] }.',
  '     La primera página es la de inicio del tema (qué se va a ver y el índice); después, una página por lección, en el orden de los apuntes.',
  '   - paginas/<id>.html: un fragmento HTML, sin <html> ni <body>. Si ya hay páginas en generado/temas/, imita exactamente su HTML y sus clases. Si no, usa:',
  '       <header class="cabecera-pagina"><p class="antetitulo">2º DAM · <asignatura> · Tema N</p><h1>…</h1><p class="entradilla">…</p><ul class="meta"><li>…</li></ul></header>',
  '       <h2 id="…">…</h2> y <h3 id="…">…</h3>: cada id único en toda la asignatura (por ejemplo con el prefijo de la página: t1-leccion-2-hilos).',
  '       Cajas: <div class="caja TIPO"><p class="caja-titulo">…</p><p>…</p></div> con TIPO = idea | analogia | java | cuidado | fallo | futuro | comprueba | apuntes | nota.',
  '         nota y futuro: lo que añades tú y no está en los apuntes. cuidado: un error de los apuntes, con «Los apuntes dicen…», «Lo correcto…» y la fuente oficial con <a class="doc" data-lang="es|en" href="…">.',
  '       Código: <figure class="codigo"><figcaption>Fichero.java</figcaption><pre><code class="language-java">…</code></pre></figure> (escapa < > & en el código).',
  '       Terminal: <pre class="terminal"><code>$ orden\nsalida</code></pre>. Tablas: <div class="tabla"><table>…</table></div>.',
  '       Comprobación al final de cada lección: <div class="test"><p class="test-titulo">Comprueba que lo has entendido</p><details><summary>pregunta</summary><p>respuesta</p></details>…</div>.',
  '       Diagramas, si ayudan: <figure class="diagrama"><svg viewBox="…" role="img">…</svg></figure>. Pasos a seguir: <ul class="checklist">.',
  '       Enlaces internos: href="#id" (la aplicación busca la página que contiene ese id).',
  '2. Preguntas de repaso: generado/preguntas/tema-N.json, una lista. Cada pregunta: { "id", "tema": "tema-N", "pagina", "ancla", "tipo", "enunciado", … , "origen": "teoria" | "practica" }.',
  '   Tipos: test ("opciones": [..], "correcta": índice desde 0), vf ("correcta": true/false), completar ("correcta": "respuesta|otra válida"), corta ("respuesta": HTML con la respuesta modelo). "explicacion" opcional en HTML.',
  '   El id es estable (las respuestas del alumno se guardan por id): NO cambies ni reutilices los ids que ya existan; las nuevas con ids nuevos, por ejemplo <siglas>-t1-l2-05.',
  '3. Referencias de la asignatura (actualízalas con lo nuevo): generado/chuleta.html (lo que hay que tener a mano: clases, métodos, órdenes), generado/glosario.html (términos con id) y generado/enlaces.html (documentación oficial), en el mismo HTML de las páginas.',
  '4. Ejemplos de código completos y ejecutables de la teoría: generado/ejemplos/tema-N/… (ficheros de código normales).',
  '5. Prácticas (ejercicios/<carpeta>/…): una ficha en generado/practicas/<carpeta>.md (Markdown: qué pide, qué conceptos de la teoría usa y con enlaces a las lecciones, cómo está resuelta y qué revisar) y algunas preguntas con "origen": "practica" en el fichero de preguntas del tema que corresponda.'
].join('\n');

// Analiza los ficheros nuevos o modificados de teoria/ y ejercicios/ y escribe la guía en generado/.
// onLog recibe líneas de texto para el registro. Devuelve { resumen }.
async function analizarMaterial({ asignatura, ficheros = [], onLog = () => {}, senal } = {}) {
  const { exe, modelo } = await preparar();
  return conTurno('análisis del material', async () => {
    const cwd = M.carpetaAsignatura(asignatura.siglas);
    const prompt = [
      contexto(asignatura), '', REGLAS,
      '- No modifiques nada fuera de generado/ (los apuntes y las prácticas del alumno no se tocan).',
      '', 'ENCARGO',
      'Estos ficheros son nuevos o han cambiado desde el último registro:',
      ...ficheros.map(f => '- ' + f),
      '',
      'Léelos enteros (y lo que ya haya en generado/) y prepara o actualiza con ellos la guía de estudio en generado/:',
      '- Si un fichero de teoría corresponde a un tema que ya existe en generado/temas/, actualiza ese tema; si es un tema nuevo, créalo con el número siguiente.',
      '- Explica todo lo de los apuntes, lección a lección, de forma clara y ordenada, con ejemplos y la salida real de los programas cuando la sepas con seguridad.',
      '- asignatura.json no lo puedes modificar: si sus RA están vacíos y aparecen en los apuntes, cópialos al final del resumen para que el alumno los añada.',
      '',
      FORMATO_GENERADO,
      '',
      'Al terminar, responde con un resumen corto en texto plano (una línea por cosa): qué temas, páginas, preguntas, ejemplos y fichas has creado o cambiado, y la lista de errores de los apuntes que has corregido en cajas «cuidado».'
    ].join('\n');
    const r = await cli.ejecutar({
      exe, modelo, cwd, prompt, persistir: false, senal, limiteMs: 3 * 60 * 60 * 1000,
      sistema: 'Preparas guías de estudio para un alumno de FP. Trabajas solo en generado/. Antes de escribir, lee el material completo.',
      herramientas: ['Read', 'Glob', 'Grep', 'Write', 'Edit', 'WebSearch', 'WebFetch'],
      permitir: ['Edit(./generado/**)', 'WebSearch', 'WebFetch'],
      onEvento: e => { const t = describirEvento(e, cwd); if (t) onLog(t); }
    });
    r.texto.split('\n').map(l => l.trim()).filter(Boolean).forEach(l => onLog('Claude: ' + l));
    if (r.denegados.length) onLog(`Aviso: Claude ha intentado ${r.denegados.length} acción(es) no permitidas (fuera de generado/ o con otras herramientas) y se han denegado.`);
    return { resumen: r.texto };
  });
}

/* ---------------- Preguntas nuevas ---------------- */

const ESQUEMA_PREGUNTAS = {
  type: 'object',
  properties: {
    preguntas: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          tipo: { type: 'string', enum: ['test', 'vf', 'corta', 'completar'] },
          enunciado: { type: 'string' },
          opciones: { type: 'array', items: { type: 'string' } },
          correcta: { type: ['integer', 'boolean', 'string'] },
          respuesta: { type: 'string' },
          explicacion: { type: 'string' },
          pagina: { type: 'string' },
          ancla: { type: 'string' },
          origen: { type: 'string', enum: ['teoria', 'practica'] }
        },
        required: ['tipo', 'enunciado']
      }
    }
  },
  required: ['preguntas']
};

// Comprueba una pregunta y la deja con el formato de generado/preguntas/*.json (sin id). null si no vale.
function normalizarPregunta(q) {
  if (!q || typeof q.enunciado !== 'string' || !q.enunciado.trim()) return null;
  const base = { tipo: q.tipo, enunciado: q.enunciado.trim(), explicacion: q.explicacion || '', origen: q.origen === 'practica' ? 'practica' : 'teoria' };
  if (q.pagina) base.pagina = String(q.pagina);
  if (q.ancla) base.ancla = String(q.ancla);
  if (q.tipo === 'test') {
    const ops = Array.isArray(q.opciones) ? q.opciones.map(String) : [];
    const c = Number(q.correcta);
    if (ops.length < 2 || !Number.isInteger(c) || c < 0 || c >= ops.length) return null;
    return { ...base, opciones: ops, correcta: c };
  }
  if (q.tipo === 'vf') {
    const c = q.correcta === true || q.correcta === 'true' ? true : q.correcta === false || q.correcta === 'false' ? false : null;
    return c === null ? null : { ...base, correcta: c };
  }
  if (q.tipo === 'completar') {
    return typeof q.correcta === 'string' && q.correcta.trim() ? { ...base, correcta: q.correcta.trim() } : null;
  }
  if (q.tipo === 'corta') {
    return typeof q.respuesta === 'string' && q.respuesta.trim() ? { ...base, respuesta: q.respuesta.trim() } : null;
  }
  return null;
}

// Preguntas nuevas de un tema que no repitan las existentes. Devuelve una lista de preguntas válidas (sin id).
async function generarPreguntas({ asignatura, tema, existentes = [], cuantas = 10, senal } = {}) {
  const { exe, modelo } = await preparar();
  return conTurno('preguntas nuevas', async () => {
    const yaHay = existentes.slice(0, 400).map(e => `- (${e.tipo}) ${String(e.enunciado).replace(/\s+/g, ' ').slice(0, 200)}`);
    const prompt = [
      contexto(asignatura), '', REGLAS, '',
      `ENCARGO: prepara ${cuantas} preguntas de repaso NUEVAS del tema ${tema.numero != null ? tema.numero + ' · ' : ''}${tema.titulo} (id «${tema.id}»).`,
      `Lee antes generado/temas/${tema.id}/ (tema.json y las páginas) y la teoría de ese tema; si hay prácticas relacionadas en ejercicios/, haz también alguna con origen «practica».`,
      '- Mezcla los tipos: test (opciones y «correcta» = índice desde 0 de la buena), vf («correcta» true o false), completar («correcta» = respuestas válidas separadas por |, el hueco en el enunciado como <b>____</b>) y corta («respuesta» = respuesta modelo en HTML).',
      '- El enunciado, la respuesta y la explicación pueden llevar HTML sencillo (<p>, <code>, <b>, <pre><code>).',
      '- «pagina» = id de la página del tema de donde sale y «ancla» = id del apartado (h2/h3), si los sabes.',
      '- Que no repitan ni se parezcan a estas, que ya existen:',
      ...(yaHay.length ? yaHay : ['  (todavía no hay ninguna)']),
      '',
      'Devuelve las preguntas en la salida estructurada (campo «preguntas»). No escribas ficheros.'
    ].join('\n');
    const r = await cli.ejecutar({ exe, modelo, cwd: M.carpetaAsignatura(asignatura.siglas), prompt, esquema: ESQUEMA_PREGUNTAS, persistir: false, senal, limiteMs: 20 * 60 * 1000 });
    const lista = r.estructurado && Array.isArray(r.estructurado.preguntas) ? r.estructurado.preguntas : [];
    return lista.map(normalizarPregunta).filter(Boolean);
  });
}

// Instrucciones del examen a papel. Se añaden al prompt cuando modalidad === 'papel'.
// El formato de los títulos importa: la vista separa los ejercicios por los «## Ejercicio N (X puntos)»
// y deja detrás de cada uno un espacio con líneas proporcional a los puntos.
function instruccionesExamenPapel(p) {
  const temas = (p.temas || []).join(', ');
  return [
    `Prepara un EXAMEN A PAPEL de ${p.ejercicios} ejercicio(s) sobre ${temas}, de dificultad «${p.dificultad}», para hacer en ${p.duracion} minutos.`,
    'El alumno escribe el código a mano, sin IDE ni documentación. Por eso:',
    '- Cada ejercicio pide escribir un programa sencillo y completo centrado en los puntos más importantes de los temas elegidos (lo que más pesa en los apuntes y en los resultados de aprendizaje de asignatura.json).',
    '- No pidas nada que obligue a recordar de memoria detalles que no estén en los apuntes (nombres raros de métodos, firmas exactas poco usadas, constantes). Si hace falta una API, nómbrala en los requisitos.',
    '- Reparte 10 puntos entre los ejercicios según su dificultad y ajusta el tamaño de los ejercicios a la duración.',
    '- Usa solo lo que está en materiales/<asignatura>/ (teoría, guía generada y ejercicios registrados).',
    '',
    'ENUNCIADO (campo «enunciado», Markdown). Una línea de instrucciones generales si hace falta y luego, para cada ejercicio:',
    '## Ejercicio N (X puntos)        ← exactamente así; X puede llevar decimales (2,5)',
    'Un párrafo con qué tiene que hacer el programa.',
    '### Ejemplo de ejecución',
    'Un bloque ```text con la entrada y la salida esperadas (lo que escribe el usuario y lo que muestra el programa).',
    '### Requisitos mínimos',
    'Una lista con las clases o la API que hay que usar, cómo tratar las excepciones, cómo cerrar los recursos o sincronizar si aplica, y la estructura (clases, métodos) que se espera.',
    '',
    p.incluirSolucion
      ? 'SOLUCIÓN (campo «solucion», Markdown, aparte del enunciado). Para cada ejercicio: «## Ejercicio N», el código de referencia completo en un bloque ```java (o el lenguaje de la asignatura) y una rúbrica de corrección por puntos en una tabla | Criterio | Puntos | Qué se valora | con estas filas cuando apliquen: estructura del programa, uso correcto de la API, sincronización o cierre de recursos, tratamiento de excepciones y salida. Las filas suman los puntos del ejercicio.'
      : 'No incluyas solución (campo «solucion» vacío).',
    '',
    'TÍTULO (campo «titulo»): «Examen a papel · » seguido de los temas, por ejemplo «Examen a papel · Temas 1–3».'
  ].join('\n');
}

// Instrucciones del examen práctico: un programa hecho en el ordenador, con el IDE pero sin Internet ni
// documentación. El formato sigue el de los exámenes reales (por ejemplo materiales/AD/examenes/): RA y
// criterios con su peso, requisitos y penalizaciones, enunciado por apartados con datos de ejemplo y
// resultados comprobables, chuleta con los nombres de la API y, si se pide, un proyecto base para descargar.
// La vista reconoce los títulos «## Resultados de aprendizaje…», «## Requisitos del programa», «## Enunciado»
// y «## Chuleta», así que hay que respetarlos.
function instruccionesExamenPractico(p) {
  const temas = (p.temas || []).join(', ');
  const modelos = p.modelos && p.modelos.length
    ? 'Hay exámenes reales de esta asignatura en ' + p.modelos.join(', ') + ' (dentro de materiales/<asignatura>/). Léelos antes de nada e imita su estructura, su tono, sus penalizaciones y el tipo de programa que piden: es el formato del examen de verdad.'
    : 'No hay exámenes reales de esta asignatura en materiales/<asignatura>/examenes/: sigue la estructura de abajo.';
  return [
    `Prepara un EXAMEN PRÁCTICO sobre ${temas}, de dificultad «${p.dificultad}», para hacer en ${p.duracion} minutos.`,
    'El alumno lo hace en un ordenador con su IDE y el proyecto base, pero SIN Internet, SIN documentación y SIN IA. Por eso:',
    '- Pide UN programa completo (o dos como mucho si la duración es larga) que junte lo más importante de los temas: lo que más pesa en los apuntes, en la guía generada y en los resultados de aprendizaje de asignatura.json.',
    '- Usa el lenguaje, la herramienta de construcción y la API «moderna» que se enseñan en los apuntes y en ejercicios/ (por ejemplo Java con Gradle y java.nio.file en AD). No pidas nada que no esté en los apuntes.',
    '- Todo lo que haya que recordar de memoria y no sea lo esencial del tema va en la chuleta: el alumno no tiene documentación.',
    '- Ajusta el tamaño a la duración: un alumno que domina el tema debe acabar con tiempo para probar.',
    '- ' + modelos,
    '- Usa solo lo que está en materiales/<asignatura>/ (teoria/, generado/, ejercicios/ y examenes/).',
    '',
    'ENUNCIADO (campo «enunciado», Markdown), con estos apartados y en este orden:',
    '## Resultados de aprendizaje y criterios de evaluación',
    'El RA (o RA) de los temas elegidos copiado de asignatura.json y, debajo, una lista con cada criterio que se evalúa y su peso entre paréntesis, por ejemplo «CE1a. Se han utilizado clases para la gestión de ficheros y directorios. (15%)». Los pesos suman 100 %.',
    '## Requisitos del programa',
    '- Qué se entrega o adjunta (el proyecto base, si lo hay) y dónde está el punto de entrada (por ejemplo la clase App con el método main).',
    '- Cómo se ejecutará al corregir, en un bloque de código (por ejemplo ./gradlew run --args="<argumentos>").',
    '- Las penalizaciones de los exámenes reales; si no hay modelos, estas: si el programa no se puede ejecutar se corrige leyendo el código con un 50 % de penalización; validar la entrada (argumentos, que el fichero exista y sea un fichero…) es el criterio de pruebas con su peso; tratar las excepciones es el criterio de excepciones con su peso; mensajes al usuario claros y bien escritos (si no, −10 %); guía de estilo del lenguaje: nombres, sangrado… (si no, −10 %); usar la API vista en clase (si no, −50 %).',
    '## Enunciado',
    'Una lista numerada con lo que hace el programa y, después, un subapartado «### 1.1 …», «### 1.2 …» por cada paso, con todos los detalles:',
    '- Formatos de entrada exactos (cabeceras, separadores, tipos) y un ejemplo de datos en un bloque ```text (o ```csv, ```json…), con 4 o 5 registros.',
    '- Qué clases hay que crear y en qué fichero (por ejemplo «una clase Partido en un fichero fuente separado»).',
    '- Formato de salida exacto: si es un fichero binario, la lista ordenada de lo que se escribe con su tamaño en bytes («número de 8 bytes»); si es texto, la línea exacta.',
    '- Para cada dato de salida, el valor que sale con los datos del ejemplo («En el ejemplo de arriba: 90»), para que el alumno pueda comprobar su programa.',
    p.chuleta
      ? '## Chuleta\nRecordatorios de la API de los apuntes en tablas (| Escenario | Clase o método |, | Tipo | Método | Bytes | Descripción |…): nombres de clases y métodos, nunca el código de la solución.'
      : 'Sin apartado de chuleta.',
    '',
    p.proyectoBase
      ? 'PROYECTO BASE (campo «adjuntos»): una lista [{ "ruta", "contenido" }] solo con ficheros de texto: el proyecto recién creado como en los apuntes (por ejemplo settings.gradle.kts, app/build.gradle.kts y la clase principal con un main vacío) y los ficheros de datos del ejemplo. Sin la solución y sin binarios (el wrapper de Gradle no: se usa el del IDE o el que tenga el alumno).'
      : 'Sin proyecto base (campo «adjuntos» vacío).',
    '',
    p.incluirSolucion
      ? 'SOLUCIÓN (campo «solucion», Markdown, aparte del enunciado): «## Solución» con el código completo de cada fichero (un bloque de código por fichero con su ruta delante), «## Ejecución» con la orden y la salida esperada con los datos del ejemplo (para un binario, su volcado en hexadecimal, por ejemplo con xxd) y «## Rúbrica» con una tabla | Criterio | Peso | Qué se valora | por criterio de evaluación, más las penalizaciones.'
      : 'No incluyas solución (campo «solucion» vacío).',
    '',
    'TÍTULO (campo «titulo»): «Examen práctico · » seguido de los temas, por ejemplo «Examen práctico · UT1 Manejo de ficheros».'
  ].join('\n');
}


// Instrucciones del examen tipo test/mixto: preguntas de test, de desarrollo y prácticas de código,
// cada parte con su peso en la nota.
function instruccionesExamenMixto(p) {
  const temas = (p.temas || []).join(', ');
  const nombres = { test: 'Test', desarrollo: 'Desarrollo', practico: 'Práctico de código' };
  const partes = (p.tipos || []).map(t => `${nombres[t] || t} (${(p.pesos || {})[t] || 0} %)`).join(', ');
  return [
    `Prepara un EXAMEN de ${p.preguntas} pregunta(s) en total sobre ${temas}, de dificultad «${p.dificultad}», para hacer en ${p.duracion} minutos.`,
    `Partes y su peso en la nota: ${partes}. Reparte las preguntas entre las partes según su peso y ajusta su tamaño a la duración.`,
    '- Test: cuatro opciones (a, b, c, d) con una sola correcta y sin «todas las anteriores».',
    '- Desarrollo: explicar con tus palabras un concepto, comparar dos cosas o justificar una decisión.',
    '- Práctico de código: escribir o completar un fragmento corto, o decir qué muestra un programa y por qué.',
    p.basadoEnEjercicios
      ? '- Inspira las preguntas prácticas en los ejercicios del alumno (ejercicios/): el mismo tipo de programa y la misma API.'
      : '- No hace falta basarse en los ejercicios del alumno.',
    '- Pregunta por lo más importante de los apuntes, de la guía generada y de los resultados de aprendizaje de asignatura.json; nada que no esté en los apuntes.',
    '',
    'ENUNCIADO (campo «enunciado», Markdown): una línea de instrucciones y luego cada parte con su título «## Parte N · <tipo> (X %)» y sus preguntas numeradas de forma seguida en todo el examen (1., 2., 3.…), cada una con su puntuación entre paréntesis. En el test, las opciones en una lista «a) … b) … c) … d) …». Sin respuestas.',
    '',
    p.incluirSolucion
      ? 'SOLUCIÓN (campo «solucion», Markdown, aparte del enunciado): por cada número de pregunta, la respuesta correcta (test: la letra y por qué), la respuesta modelo (desarrollo) o el código de referencia (práctico); al final, una tabla | Pregunta | Puntos | Qué se valora |.'
      : 'No incluyas solución (campo «solucion» vacío).',
    '',
    'TÍTULO (campo «titulo»): «Examen · » seguido de los temas, por ejemplo «Examen · Temas 1 y 2».'
  ].join('\n');
}

// Instrucciones según la modalidad del examen
function instruccionesExamen(modalidad, parametros) {
  if (modalidad === 'papel') return instruccionesExamenPapel(parametros);
  if (modalidad === 'practico') return instruccionesExamenPractico(parametros);
  return instruccionesExamenMixto(parametros);
}

const ESQUEMA_EXAMEN = {
  type: 'object',
  properties: {
    titulo: { type: 'string' },
    enunciado: { type: 'string' },
    solucion: { type: 'string' },
    adjuntos: {
      type: 'array',
      items: { type: 'object', properties: { ruta: { type: 'string' }, contenido: { type: 'string' } }, required: ['ruta', 'contenido'] }
    }
  },
  required: ['titulo', 'enunciado']
};

// Examen según parámetros. modalidad: 'mixto' (test/mixto), 'papel' (examen a papel) o 'practico'
// (programa en el ordenador sin Internet). temas: [{ id, numero, titulo }] de los temas elegidos, para
// nombrarlos en el encargo. Devuelve { titulo, enunciado, solucion } en Markdown y, en el práctico con
// proyecto base, también adjuntos: [{ ruta, contenido }].
async function generarExamen({ asignatura, modalidad = 'mixto', parametros = {}, temas = [], senal } = {}) {
  const { exe, modelo } = await preparar();
  return conTurno('examen', async () => {
    const nombre = id => {
      const t = temas.find(x => x.id === id);
      return t ? `${t.numero != null ? 'Tema ' + t.numero + ' · ' : ''}${t.titulo} (generado/temas/${t.id}/)` : id;
    };
    const instrucciones = instruccionesExamen(modalidad, { ...parametros, temas: (parametros.temas || []).map(nombre) });
    const prompt = [
      contexto(asignatura), '', REGLAS, '',
      'ENCARGO', instrucciones, '',
      'Lee lo que necesites de la carpeta antes de escribir. Devuelve el examen en la salida estructurada (campos titulo, enunciado, solucion y adjuntos). No escribas ficheros.'
    ].join('\n');
    const r = await cli.ejecutar({ exe, modelo, cwd: M.carpetaAsignatura(asignatura.siglas), prompt, esquema: ESQUEMA_EXAMEN, persistir: false, senal, limiteMs: 30 * 60 * 1000 });
    const e = r.estructurado;
    if (!e || typeof e.titulo !== 'string' || typeof e.enunciado !== 'string' || !e.enunciado.trim()) {
      throw new cli.ErrorClaude('Claude no ha devuelto el examen con el formato esperado. Vuelve a intentarlo.');
    }
    return {
      titulo: e.titulo.trim() || 'Examen',
      enunciado: e.enunciado,
      solucion: typeof e.solucion === 'string' && e.solucion.trim() ? e.solucion : null,
      adjuntos: Array.isArray(e.adjuntos)
        ? e.adjuntos.filter(a => a && typeof a.ruta === 'string' && a.ruta.trim() && typeof a.contenido === 'string')
        : []
    };
  });
}

module.exports = {
  ClaudeNoConectado, ClaudeOcupado, ErrorClaude: cli.ErrorClaude,
  estado, comprobar, activar, desactivar,
  preguntar, analizarMaterial, generarPreguntas, generarExamen, instruccionesExamen
};
