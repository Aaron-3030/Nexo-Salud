// Catálogo de sedes en memoria: vigencia, uso del último catálogo conocido y errores 503.
const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const RAIZ = path.join(__dirname, '..', '..');
const SEDES = [{ id_sede: 1, nombre: 'Sede Ica', region: 'Ica' }, { id_sede: 2, nombre: 'Sede Lima', region: 'Lima' }];

// Repositorio de sedes controlable (se instala antes de cargar el módulo bajo prueba)
const estado = { falla: false, consultas: 0 };
const archivoRepo = require.resolve(path.join(RAIZ, 'src/repositories/sede.repository.js'));
require.cache[archivoRepo] = {
  id: archivoRepo, filename: archivoRepo, loaded: true,
  exports: {
    obtenerTodas: async () => {
      estado.consultas++;
      if (estado.falla) throw Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' });
      return SEDES;
    }
  }
};
const S = require(path.join(RAIZ, 'src/middlewares/sedes-cache.js'));

const ahoraOriginal = Date.now;
let reloj = ahoraOriginal();
beforeEach(() => { estado.falla = false; estado.consultas = 0; S.invalidarSedes(); reloj = ahoraOriginal(); Date.now = () => reloj; });
afterEach(() => { Date.now = ahoraOriginal; });

describe('catálogo de sedes', () => {
  it('antes de cargar, idsSedesValidas responde 503 controlado', () => {
    assert.throws(() => S.idsSedesValidas(), (e) => e.status === 503 && e.expose === true);
  });
  it('carga desde la BD una sola vez mientras esté vigente (5 minutos)', async () => {
    await S.asegurarCatalogo(); await S.asegurarCatalogo(); await S.asegurarCatalogo();
    assert.equal(estado.consultas, 1);
    assert.deepEqual(S.idsSedesValidas(), [1, 2]);
    assert.equal(S.descripcionSedes(), '1 (Sede Ica), 2 (Sede Lima)');
  });
  it('vuelve a consultar cuando vence la vigencia', async () => {
    await S.asegurarCatalogo(); reloj += 6 * 60 * 1000; await S.asegurarCatalogo();
    assert.equal(estado.consultas, 2);
  });
  it('si el refresco falla, usa el último catálogo conocido', async () => {
    await S.asegurarCatalogo(); reloj += 6 * 60 * 1000; estado.falla = true;
    const lista = await S.asegurarCatalogo();
    assert.equal(lista.length, 2);
  });
  it('si nunca se cargó y la BD falla, propaga el error de conexión', async () => {
    estado.falla = true;
    await assert.rejects(() => S.asegurarCatalogo(), (e) => e.code === 'ECONNREFUSED');
  });
  it('las peticiones simultáneas comparten una única consulta', async () => {
    await Promise.all([S.asegurarCatalogo(), S.asegurarCatalogo(), S.asegurarCatalogo()]);
    assert.equal(estado.consultas, 1);
  });
  it('el middleware solo actúa en POST, PUT y PATCH', async () => {
    const llamar = (metodo) => new Promise((resolver) => S.asegurarSedes({ method: metodo }, {}, (error) => resolver(error)));
    for (const m of ['GET', 'HEAD', 'DELETE', 'OPTIONS']) await llamar(m);
    assert.equal(estado.consultas, 0);
    assert.equal(await llamar('POST'), undefined);
    assert.equal(estado.consultas, 1);
  });
  it('el middleware entrega el error al manejador si la BD no responde', async () => {
    estado.falla = true;
    const error = await new Promise((resolver) => S.asegurarSedes({ method: 'PUT' }, {}, resolver));
    assert.equal(error.code, 'ECONNREFUSED');
  });
  it('precargarSedes nunca lanza', async () => {
    estado.falla = true;
    await S.precargarSedes();
  });
});
