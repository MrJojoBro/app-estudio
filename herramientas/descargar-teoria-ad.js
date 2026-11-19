// Descarga las páginas de teoría de AD (UT1 y UT2) de la web del profesor, tal cual (HTML),
// a _importar/teoria-ad-html/. Después se convierten a Markdown en materiales/AD/teoria/.
// Uso (desde la carpeta estudio-dam):  node herramientas/descargar-teoria-ad.js
const fs = require('fs');
const path = require('path');

const BASE = 'https://rgmf.codeberg.page/2dam/ad/';
const PAGINAS = {
  ut1: ['', '01_intro.html', '02_io_basico.html', '03_streams.html', '04_io_java.html', '05_io_caracteres.html',
        '06_io_binario.html', '07_serialization.html', '08_json_parser.html'],
  ut2: ['', '01_jdbc.html', '02_java_app_db.html']
};
const DESTINO = path.join(__dirname, '..', '_importar', 'teoria-ad-html');

(async () => {
  let errores = 0;
  for (const [tema, lista] of Object.entries(PAGINAS)) {
    fs.mkdirSync(path.join(DESTINO, tema), { recursive: true });
    for (const pagina of lista) {
      const url = BASE + tema + '/' + pagina;
      const nombre = pagina || '00_index.html';
      try {
        const r = await fetch(url);
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const html = await r.text();
        fs.writeFileSync(path.join(DESTINO, tema, nombre), html, 'utf8');
        console.log('OK   ' + tema + '/' + nombre + '  (' + html.length + ' caracteres)');
        // Imágenes que usa la página (src="img/...")
        for (const m of html.matchAll(/src="(img\/[^"]+)"/g)) {
          const img = m[1];
          const destinoImg = path.join(DESTINO, tema, img);
          if (fs.existsSync(destinoImg)) continue;
          try {
            const ri = await fetch(BASE + tema + '/' + img);
            if (!ri.ok) throw new Error('HTTP ' + ri.status);
            fs.mkdirSync(path.dirname(destinoImg), { recursive: true });
            fs.writeFileSync(destinoImg, Buffer.from(await ri.arrayBuffer()));
            console.log('     + ' + tema + '/' + img);
          } catch (e) {
            errores++;
            console.log('FALLO imagen ' + BASE + tema + '/' + img + ': ' + e.message);
          }
        }
      } catch (e) {
        errores++;
        console.log('FALLO ' + url + ': ' + e.message);
      }
    }
  }
  console.log(errores ? errores + ' páginas no se pudieron descargar.' : 'Listo: todas las páginas descargadas.');
})();
