# Estudio DAM

Aplicación web local para estudiar las asignaturas de 2º DAM: temario en formato guía, preguntas de repaso con seguimiento, ejemplos, ejercicios registrados, chat con Claude y generador de exámenes.

> **Estado:** la conexión con Claude **todavía no está activada**. El chat, la generación de preguntas, el análisis de material nuevo y el generador de exámenes muestran un aviso hasta que se conecte (ver «Conectar Claude más adelante»). Todo lo demás funciona.

## Requisitos

- Node.js 20 o superior (`node -v`).
- Para más adelante: Claude Code instalado y con sesión iniciada con tu suscripción.

## Instalación y arranque

```bash
npm install
npm start
```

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
│  └─ claude/puente.js  puente con Claude (pendiente de conectar)
├─ public/              interfaz (HTML, CSS y JS sin framework)
├─ data/estudio.db      progreso (se crea solo)
└─ materiales/
   ├─ AD/  PMDM/  DI/  PSP/  MO/  SGE/  SOS/  DSP/
   └─ <SIGLAS>/
      ├─ asignatura.json
      ├─ teoria/        tus apuntes (pdf, docx, md, html…)
      ├─ ejercicios/    tus prácticas, una carpeta por práctica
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

El repositorio solo trae la aplicación y la estructura de cada asignatura: su `asignatura.json` y las carpetas `teoria/`, `ejercicios/` y `generado/` vacías (con un `.gitkeep`). Los apuntes, las prácticas y las guías generadas son de cada usuario y **no se suben** (están en `.gitignore`), igual que tu progreso en `data/`. Así el repositorio pesa poco y cada uno trabaja solo con lo suyo.

Para añadir tu teoría:

1. Copia tus apuntes (pdf, docx, md, html…) en `materiales/<SIGLAS>/teoria/`. Si quieres separarlos por temas, usa `teoria/tema-1/`, `teoria/tema-2/`…
2. Copia tus prácticas en `materiales/<SIGLAS>/ejercicios/`, una carpeta por práctica.
3. Rellena los RA y criterios en `materiales/<SIGLAS>/asignatura.json` si están vacíos.
4. Genera la guía en `materiales/<SIGLAS>/generado/` con el formato de arriba (con Claude o a mano).
5. En la app, entra en la asignatura y pulsa **Registrar / actualizar material**.

Para añadir una asignatura nueva, crea `materiales/<SIGLAS>/` con su `asignatura.json` y las tres carpetas.

## Cómo funciona cada apartado

- **Inicio**: una tarjeta por asignatura con el % de temario estudiado, las preguntas dominadas y el último acceso.
- **Resumen y registro**: el temario, tus cifras, los RA y el botón **Registrar / actualizar material**. Ese botón calcula el hash de cada fichero de `teoria/` y `ejercicios/`, muestra en directo los nuevos, modificados y eliminados, y vuelve a cargar `generado/`.
- **Temas**: cada página tiene la casilla «Marcar como estudiada» y los enlaces Anterior/Siguiente. El buscador del menú busca en toda la asignatura sin distinguir tildes ni mayúsculas.
- **Preguntas de repaso**: muestra un resumen por tema y te deja elegir qué repasar (las que no dominas, solo las falladas, solo las que no has respondido…). Una pregunta cuenta como dominada si la última vez la acertaste.
- **Ejemplos**: los ficheros de `generado/ejemplos/` y los ejemplos que guardes desde el chat.
- **Ejercicios registrados**: cada carpeta de `ejercicios/`, con su ficha si existe.
- **Chat** y **Generador de exámenes**: la interfaz, el historial y la validación de parámetros ya están hechos. Falta conectar Claude.
- **Impresión**: temas y exámenes se pueden imprimir o guardar en PDF desde el navegador.

## Conectar Claude más adelante

Todo pasa por `server/claude/puente.js`, que ahora lanza `ClaudeNoConectado`. Hay que implementar:

| Función | La usa | Devuelve |
|---|---|---|
| `estado()` | `/api/estado` | `{ conectado, mensaje }` |
| `preguntar({ asignatura, tema, mensaje, sesion, onTrozo })` | `POST /api/asignaturas/:s/chat` | `{ texto, sesion }` |
| `analizarMaterial({ asignatura, ficheros, onLog })` | Registro (ficheros nuevos o modificados) | escribe en `generado/` |
| `generarPreguntas({ asignatura, tema, existentes, cuantas })` | `POST /api/asignaturas/:s/preguntas/generar` | lista de preguntas |
| `generarExamen({ asignatura, parametros })` | `POST /api/asignaturas/:s/examenes` | `{ titulo, enunciado, solucion }` en Markdown |

Las tablas `chats`, `mensajes`, `examenes` y `ejemplos_guardados` ya existen en la base de datos.
