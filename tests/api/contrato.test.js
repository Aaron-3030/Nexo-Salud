// El contrato documentado (docs/API_CONTRATO.md) debe coincidir con las rutas que Express registra.
const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { memoria } = require('../helpers/app');

const RAIZ = path.join(__dirname, '..', '..');
const app = require(path.join(RAIZ, 'src/app.js'));

/** Recorre el router de Express y lista "MÉTODO /ruta". */
function rutasRegistradas() {
  const rutas = new Set();
  const visitar = (pila, prefijo) => {
    for (const capa of pila) {
      if (capa.route) {
        for (const metodo of Object.keys(capa.route.methods)) rutas.add(`${metodo.toUpperCase()} ${prefijo}${capa.route.path}`.replace(/\/$/, '').replace(/\/\//g, '/'));
      } else if (capa.name === 'router' && capa.handle.stack) {
        const tramo = capa.regexp.source.replace('^\\/', '/').replace('\\/?(?=\\/|$)', '').replace(/\\\//g, '/').replace(/\$$/, '');
        visitar(capa.handle.stack, prefijo + tramo);
      }
    }
  };
  visitar(app._router.stack, '');
  return rutas;
}

let reales, documentadas;
before(() => {
  reales = rutasRegistradas();
  const doc = fs.readFileSync(path.join(RAIZ, 'docs/API_CONTRATO.md'), 'utf8');
  documentadas = new Set([...doc.matchAll(/^\| `((?:GET|POST|PUT|DELETE) [^`]+)`/gm)].map((m) => m[1].trim()));
});

describe('contrato de la API', () => {
  it('todas las rutas de /api registradas están documentadas', () => {
    const sinDocumentar = [...reales].filter((r) => r.includes('/api') && !documentadas.has(r));
    assert.deepEqual(sinDocumentar, []);
  });
  it('no hay rutas documentadas que no existan', () => {
    assert.deepEqual([...documentadas].filter((r) => !reales.has(r)), []);
  });
  it('/health está registrada y documentada', () => {
    assert.ok(reales.has('GET /health')); assert.ok(documentadas.has('GET /health'));
  });
  it('hay un conjunto razonable de rutas (no se pierde ninguna por un cambio en el recorrido)', () => {
    assert.ok(reales.size >= 18, `solo se encontraron ${reales.size}`);
  });
});
