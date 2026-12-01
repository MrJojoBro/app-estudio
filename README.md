# Estudio DAM

Aplicación web local para estudiar las asignaturas de 2º DAM: temario en formato guía, preguntas de repaso con seguimiento, ejemplos, ejercicios registrados, chat con Claude y generador de exámenes.

> **Claude:** el chat, las preguntas nuevas, el análisis del material nuevo y el generador de exámenes usan **tu Claude Code con la sesión de tu suscripción** (Pro, Max…), no la API de pago. Viene **desconectado**: se activa con el botón «Conectar» (ver «Conectar Claude»). Todo lo demás funciona sin Claude.

## Requisitos

- Node.js 20 o superior (`node -v`).
- Para usar Claude: [Claude Code](https://code.claude.com/docs) instalado y con sesión iniciada con tu cuenta de Claude (Pro, Max…). No hace falta ninguna clave de API.

## Instalación y arranque

```bash
npm install
npm start
```

`npm install` también activa el hook de git que impide subir credenciales (ver «Qué no se sube nunca»). Si ya tenías el proyecto instalado, actívalo con `npm run hooks`.

Abre <http://localhost:3000>. El servidor solo escucha en `127.0.0.1`, es decir, solo es accesible desde tu ordenador. Para usar otro puerto: `PORT=3100 npm start` (en PowerShell: `$env:PORT=3100; npm start`).

## Dónde se guarda el progreso

En `data/estudio.db` (SQLite), que se crea solo la primera vez. Ahí quedan las páginas marcadas como estudiadas, las respuestas a las preguntas, el último acceso a cada asignatura, el registro de ficheros, los chats y los exámenes. Si cierras el navegador o reinicias el servidor, no se pierde nada. Para empezar de cero, para el servidor y borra ese fichero.

## Estructura

```
estudio-dam/
├─ server/
│  ├─ index.js          arranque del servidor
│  ├─ api.js            rutas /api
│  ├─ db.js             esquema SQLite
│  ├─ materiales.js     lectura de materiales/, hash de ficheros e importación de generado/
│  └─ claude/
│     ├─ puente.js      lo que la aplicación le pide a Claude (chat, análisis, preguntas, exámenes)
│     ├─ cli.js         lanza Claude Code en modo no interactivo (claude -p) con tu suscripción
│     └─ config.js      si la conexión está activada en este ordenador (data/claude.json)
├─ public/              interfaz (HTML, CSS y JS sin framework)
├─ scripts/             comprobación de credenciales antes de cada commit
├─ .githooks/           hook pre-commit (se activa con npm install)
├─ data/                progreso (estudio.db) y ajustes de este ordenador; se crea solo y no se sube
└─ materiales/
   ├─ AD/  PMDM/  DI/  PSP/  MO/  SGE/  SOS/  DSP/
   └─ <SIGLAS>/
      ├─ asignatura.json
      ├─ teoria/        tus apuntes (pdf, docx, md, html…)
      ├─ ejercicios/    tus prácticas, una carpeta por práctica
      ├─ examenes/      enunciados de exámenes reales (modelo para el generador de exámenes)
      └─ generado/      lo que genera Claude (formato abajo)
```

Las asignaturas se detectan solas: cualquier carpeta de `materiales/` con un `asignatura.json` aparece en el inicio.

### asignatura.json

```json
{
  "siglas": "PSP",
  "nombre": "Programación de Servicios y Procesos",
  "curso": "2º DAM",
  "color": "#0d6c66",
  "orden": 4,
  "ra": [
    { "codigo": "RA1", "descripcion": "…", "criterios": [ { "letra": "a", "descripcion": "…" } ] }
  ]
}
```

Opcional: `"examenPorDefecto"` elige la modalidad con la que se abre el generador de exámenes de esa asignatura: `"mixto"` (tipo test, desarrollo y práctico; es la que se usa si no se pone), `"papel"` (programas escritos a mano) o `"practico"` (un programa en el ordenador, con el IDE pero sin Internet ni documentación).

Algunas asignaturas ya traen los RA del currículo oficial (DI completo; AD y PSP en parte). En el resto están vacíos para que los completes tú.

## Formato de `generado/`

La aplicación lee esta carpeta al arrancar y cada vez que pulsas **Registrar / actualizar material**. Es el formato en el que tendrá que escribir Claude (prompts 2 y 3).

```
generado/
├─ temas/
│  └─ tema-1/
│     ├─ tema.json
│     └─ paginas/
│        ├─ inicio.html
│        └─ leccion-1.html …
├─ preguntas/
│  └─ tema-1.json
├─ chuleta.html
├─ glosario.html
├─ enlaces.html
├─ ejemplos/           cualquier fichero de código (se muestra con resaltado)
└─ practicas/
   └─ <nombre-de-la-carpeta-de-ejercicios>.md   ficha de cada práctica (Markdown)
```

**tema.json**

```json
{
  "id": "tema-1",
  "numero": 1,
  "titulo": "Programación multiproceso",
  "descripcion": "Resumen de una o dos frases.",
  "paginas": [
    { "id": "leccion-1", "titulo": "1 · Del código al proceso", "grupo": "Lecciones del Tema 1", "fichero": "paginas/leccion-1.html" }
  ]
}
```

**Páginas (`paginas/*.html`)**: un fragmento HTML, sin `<html>` ni `<body>`, con las clases de la guía: `cabecera-pagina`, `antetitulo`, `entradilla`, `meta`, cajas `caja idea|analogia|java|cuidado|fallo|futuro|comprueba|apuntes|nota`, `figure.codigo` con `figcaption`, `pre.terminal`, `div.tabla`, `figure.diagrama` con SVG, `details.pista`, `div.test`, `ul.checklist`, `a.doc` con `data-lang` y simuladores `div.widget[data-widget]`. Los `h2` y `h3` llevan un `id` único dentro de la asignatura. Los enlaces internos se escriben como `href="#id"` y la aplicación los lleva a la página que contiene ese id.

**Preguntas (`preguntas/*.json`)**: una lista. El `id` tiene que ser estable, porque las respuestas guardadas se asocian a él.

```json
[
  { "id": "psp-t1-l1-01", "tema": "tema-1", "pagina": "leccion-1", "ancla": "leccion-1-pcb",
    "tipo": "corta", "enunciado": "¿Qué es el PCB?", "respuesta": "<p>…</p>", "explicacion": "", "origen": "teoria" },
  { "id": "psp-t1-l2-t01", "tema": "tema-1", "tipo": "test", "enunciado": "…",
    "opciones": ["A", "B", "C"], "correcta": 1, "explicacion": "<p>…</p>" },
  { "id": "psp-t1-l2-vf01", "tema": "tema-1", "tipo": "vf", "enunciado": "…", "correcta": true },
  { "id": "psp-t1-l7-c01", "tema": "tema-1", "tipo": "completar", "enunciado": "pb.<b>____</b>() lanza el proceso",
    "correcta": "start|start()", "origen": "practica" }
]
```

Tipos: `test` (`correcta` = índice de la opción), `vf` (`true`/`false`), `completar` (respuestas válidas separadas por `|`; no distingue tildes ni mayúsculas) y `corta` (se enseña la respuesta modelo y tú dices si la sabías). `origen` puede ser `teoria` o `practica`.

## Tu material (no viene en el repositorio)

El repositorio solo trae la aplicación y la estructura de cada asignatura: su `asignatura.json` y las carpetas `teoria/`, `ejercicios/`, `examenes/` y `generado/` vacías (con un `.gitkeep`). Los apuntes, las prácticas, los exámenes y las guías generadas son de cada usuario y **no se suben** (están en `.gitignore`), igual que tu progreso en `data/`. Así el repositorio pesa poco y cada uno trabaja solo con lo suyo.

Para añadir tu teoría:

1. Copia tus apuntes (pdf, docx, md, html…) en `materiales/<SIGLAS>/teoria/`. Si quieres separarlos por temas, usa `teoria/tema-1/`, `teoria/tema-2/`…
2. Copia tus prácticas en `materiales/<SIGLAS>/ejercicios/`, una carpeta por práctica.
3. Si tienes enunciados de exámenes reales, cópialos en `materiales/<SIGLAS>/examenes/`: el generador de exámenes los usará como modelo de formato, puntuación y penalizaciones.
4. Rellena los RA y criterios en `materiales/<SIGLAS>/asignatura.json` si están vacíos.
5. Genera la guía en `materiales/<SIGLAS>/generado/` con el formato de arriba (con Claude o a mano).
6. En la app, entra en la asignatura y pulsa **Registrar / actualizar material**.

Para añadir una asignatura nueva, crea `materiales/<SIGLAS>/` con su `asignatura.json` y las cuatro carpetas.

## Cómo funciona cada apartado

- **Inicio**: una tarjeta por asignatura con el % de temario estudiado, las preguntas dominadas y el último acceso.
- **Resumen y registro**: el temario, tus cifras, los RA y el botón **Registrar / actualizar material**. Ese botón calcula el hash de cada fichero de `teoria/` y `ejercicios/`, muestra en directo los nuevos, modificados y eliminados, y vuelve a cargar `generado/`.
- **Temas**: cada página tiene la casilla «Marcar como estudiada» y los enlaces Anterior/Siguiente. El buscador del menú busca en toda la asignatura sin distinguir tildes ni mayúsculas.
- **Preguntas de repaso**: muestra un resumen por tema y te deja elegir qué repasar (las que no dominas, solo las falladas, solo las que no has respondido…). Una pregunta cuenta como dominada si la última vez la acertaste.
- **Ejemplos**: los ficheros de `generado/ejemplos/` y los ejemplos que guardes desde el chat.
- **Ejercicios registrados**: cada carpeta de `ejercicios/`, con su ficha si existe.
- **Chat** y **Generador de exámenes** (con Claude conectado): el chat guarda cada conversación y la continúa; el generador tiene tres modalidades:
  - **Tipo test/mixto**: preguntas de test, de desarrollo y prácticas, con su peso.
  - **A papel**: ejercicios para escribir el programa a mano, con líneas para responder y rúbrica por puntos.
  - **Práctico (sin Internet)**: un programa para hacer en el ordenador con el IDE, sin Internet ni documentación, con el formato de los exámenes reales de `examenes/`: RA y criterios con su peso, requisitos y penalizaciones, enunciado por apartados con datos de ejemplo, chuleta con los nombres de la API y, si se pide, un proyecto base que se descarga en un `.zip`.
- **Impresión**: temas y exámenes se pueden imprimir o guardar en PDF desde el navegador.

## Conectar Claude

La aplicación usa **Claude Code en modo no interactivo** (`claude -p`) con la sesión que tú inicias en Claude Code con tu cuenta de Claude. Lo que hace Claude aquí gasta del **uso de tu plan** (el mismo límite que compartes con claude.ai y Claude Code), **no** de la API de pago.

1. Instala Claude Code (<https://code.claude.com/docs>) y abre una terminal nueva.
2. Inicia sesión con tu cuenta de Claude: `claude auth login` (o `claude` y luego `/login`). El inicio de sesión lo hace Claude Code en el navegador; la aplicación no ve tu contraseña ni tu token.
3. Arranca la aplicación (`npm start`) y pulsa **Conectar** en el aviso de Claude.

Al pulsar «Conectar», la aplicación comprueba con `claude auth status` que la sesión es de una suscripción de claude.ai. Si Claude Code tiene configurada una clave de API, no se conecta.

Cómo trabaja Claude:

- Se lanza `claude -p` dentro de `materiales/<SIGLAS>/`, con el encargo por la entrada estándar.
- Lo hace **sin** `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN`, `CLAUDE_CODE_OAUTH_TOKEN` ni otras variables de autenticación (se quitan del entorno del proceso). Así nunca usa la API aunque tengas una clave en el sistema.
- Antes de la primera petición, Claude Code dice qué credencial usa. Si no es la de la suscripción, la tarea se para.
- No se usa `--bare`, porque en ese modo Claude Code no lee la sesión de la suscripción.
- Funciona con `--permission-mode dontAsk` y sin tus ajustes, hooks, plugins ni servidores MCP de Claude Code (`--setting-sources "" --strict-mcp-config`). Tampoco lee ningún `.claude/settings.json` de las carpetas de `materiales/`.
- Solo tiene las herramientas que necesita cada tarea:
  - **Chat, preguntas y exámenes:** solo lectura (Read, Glob, Grep).
  - **Análisis del material:** además puede escribir, pero solo dentro de `generado/`, y buscar en Internet las fuentes oficiales de las erratas.
- Solo hay una tarea de Claude a la vez. Si cierras la página, la tarea se para.

| Función de `puente.js` | La usa | Hace |
|---|---|---|
| `comprobar()` / `activar()` / `desactivar()` | `/api/estado`, `POST /api/claude/activar` y `/desactivar` | estado de la conexión: `{ activado, conectado, mensaje }` |
| `preguntar({ asignatura, tema, mensaje, sesion })` | `POST /api/asignaturas/:s/chat` | responde y devuelve la sesión de Claude Code para continuar la conversación (`--resume`) |
| `analizarMaterial({ asignatura, ficheros, onLog })` | Registro con «Analizar con Claude» marcado | escribe la guía en `generado/`; si falla o se para el servidor a mitad, esos ficheros se vuelven a analizar en el próximo registro |
| `generarPreguntas({ asignatura, tema, existentes, cuantas })` | `POST /api/asignaturas/:s/preguntas/generar` | 10 preguntas nuevas, que se guardan en `generado/preguntas/<tema>-claude.json` |
| `generarExamen({ asignatura, modalidad, parametros, temas })` | `POST /api/asignaturas/:s/examenes` | `{ titulo, enunciado, solucion }` en Markdown y, en el práctico con proyecto base, `adjuntos` |

Opcional, en `data/claude.json`: `"modelo"` (un alias de Claude Code como `"sonnet"` u `"opus"`; si no se pone, el de tu plan) y `"rutaClaude"` (la ruta a `claude.exe` si no lo encuentra solo).

Cada persona usa **su propia cuenta**: quien clone el repositorio tiene que instalar Claude Code e iniciar sesión con la suya. No compartas tu sesión ni tu cuenta.

## Qué no se sube nunca

- **Tu sesión de Claude.** La guarda Claude Code fuera del proyecto (`%USERPROFILE%\.claude\` en Windows y `~/.claude/` en Linux y macOS), así que `git add` no la puede coger. La aplicación no la lee ni la copia.
- **`data/`.** Ahí están tu progreso y `data/claude.json`, que solo dice si la conexión está activada en tu ordenador; no tiene credenciales. Por eso un clon nuevo arranca desconectado.
- **Por si acaso**, `.gitignore` excluye también `.env`, `*.credentials.json`, `.claude.json` y `.claude/settings.local.json`.
- **Antes de cada commit**, el hook `.githooks/pre-commit` revisa lo que vas a subir. Bloquea el commit si encuentra:
  - una clave o un token de Anthropic (`sk-ant-…`);
  - una variable de credenciales con valor;
  - un token OAuth;
  - un `.env`, la base de datos o algo de `data/`.

  Para revisar todo el repositorio, usa `npm run comprobar-secretos`.
- **GitHub** también bloquea las claves de Anthropic al hacer push, pero solo en los repositorios **públicos**. En un repositorio privado, el hook es la protección.
