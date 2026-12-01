// Revisión estática del frontend: evita que reaparezcan prácticas inseguras.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const PUBLICO = path.join(__dirname, '..', '..', 'public');
function archivos(carpeta, extension) {
  return fs.readdirSync(carpeta, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? archivos(path.join(carpeta, e.name), extension) : e.name.endsWith(extension) ? [path.join(carpeta, e.name)] : []));
}
const js = archivos(path.join(PUBLICO, 'js'), '.js');
const leer = (f) => fs.readFileSync(f, 'utf8');
const nombre = (f) => path.relative(PUBLICO, f).replace(/\\/g, '/');
const sinComentarios = (t) => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');

describe('frontend: prácticas seguras', () => {
  it('innerHTML solo se usa dentro de UI.render (que solo acepta fragmentos escapados)', () => {
    for (const f of js) {
      const usos = (sinComentarios(leer(f)).match(/\.innerHTML\s*=/g) || []).length;
      assert.equal(usos, nombre(f) === 'js/ui.js' ? 1 : 0, `${nombre(f)} usa innerHTML directamente`);
    }
  });
  it('no hay insertAdjacentHTML, document.write, eval ni new Function', () => {
    for (const f of js) assert.doesNotMatch(sinComentarios(leer(f)), /insertAdjacentHTML|document\.write|\beval\s*\(|new Function\s*\(/, nombre(f));
  });
  it('ningún JavaScript escribe manejadores de eventos en línea (onclick=...)', () => {
    for (const f of js) assert.doesNotMatch(sinComentarios(leer(f)), /\bon(click|change|input|submit|load|error)\s*=/i, nombre(f));
  });
  it('index.html no tiene manejadores en línea, <script> en línea ni enlaces javascript:', () => {
    const html = leer(path.join(PUBLICO, 'index.html'));
    assert.doesNotMatch(html, /\son(click|change|input|submit|load|error)=/i);
    assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>/i);
    assert.doesNotMatch(html, /javascript:/i);
  });
  it('index.html solo carga scripts propios, en el orden que necesitan', () => {
    const origenes = [...leer(path.join(PUBLICO, 'index.html')).matchAll(/<script[^>]*\bsrc="([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(origenes, ['/js/tema.js', 'js/api.js', 'js/ui.js', 'js/sedes.js', 'js/gestion.js', 'js/modules/dashboard.js', 'js/modules/pacientes.js',
      'js/modules/citas.js', 'js/modules/distribucion.js', 'js/modules/usuarios.js',
      'js/modules/profesionales.js', 'js/modules/historial.js', 'js/modules/agenda.js', 'js/modules/reportes.js',
      'js/modules/actividad.js', 'js/main.js']);
  });
  it('los datos de las plantillas pasan por UI.html (no hay plantillas con innerHTML propio)', () => {
    for (const f of js.filter((x) => x.includes('modules'))) assert.match(leer(f), /UI\.render\(/, nombre(f));
  });
  it('los encabezados de tabla declaran scope="col"', () => {
    const html = leer(path.join(PUBLICO, 'index.html'));
    const sinAlcance = (html.match(/<th(?![^>]*\bscope=)[\s>]/g) || []);
    assert.equal(sinAlcance.length, 0);
  });
  it('los textos y acciones conservan al menos 4.5:1 en ambos temas', () => {
    const css = leer(path.join(PUBLICO, 'css', 'variables.css'));
    const [claro, oscuro] = css.split(':root[data-tema="oscuro"]');
    const color = (tema, n) => `${tema}\n${claro}`.match(new RegExp(`--${n}:\\s*(#[0-9a-fA-F]{6})(?![0-9a-fA-F])`))[1];
    const luz = (hx) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(hx.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
    const contraste = (a, b) => { const [x, y] = [luz(a), luz(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
    for (const tema of [claro, oscuro]) {
      for (const fondo of ['bg-card', 'bg-card-hover', 'bg-app', 'bg-input', 'primary-dim']) {
        assert.ok(contraste(color(tema, 'text-faint'), color(tema, fondo)) >= 4.5, `--text-faint sobre --${fondo}`);
      }
      for (const [texto, fondo] of [['nav-text', 'bg-sidebar'], ['nav-strong', 'nav-active'], ['action-text', 'action-bg'], ['action-text', 'action-hover']]) {
        assert.ok(contraste(color(tema, texto), color(tema, fondo)) >= 4.5, `--${texto} sobre --${fondo}`);
      }
    }
  });
});
