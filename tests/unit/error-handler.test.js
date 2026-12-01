// Manejador de errores: traduce errores de PostgreSQL, de red y de formato a respuestas HTTP.
const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const RAIZ = path.join(__dirname, '..', '..');
const express = require(path.join(RAIZ, 'node_modules/express'));
const { errorHandler, notFoundHandler, wrapAsync } = require(path.join(RAIZ, 'src/middlewares/error-handler.js'));

let servidor, base;
before(async () => {
  const app = express();
  app.use(express.json({ limit: '1kb' }));
  app.get('/error', (req, res, next) => next(Object.assign(new Error(req.query.m || 'detalle interno secreto'), JSON.parse(req.query.p || '{}'))));
  app.post('/json', (req, res) => res.json({ ok: true }));
  app.get('/asincrono', wrapAsync(async () => { throw Object.assign(new Error('x'), { code: '23505', constraint: 'uq_paciente_sensible_dni' }); }));
  app.use('/api', notFoundHandler);
  app.use(errorHandler);
  servidor = await new Promise((r) => { const s = app.listen(0, '127.0.0.1', () => r(s)); });
  base = `http://127.0.0.1:${servidor.address().port}`;
});
after(() => new Promise((r) => servidor.close(r)));

async function provocar(props, mensaje) {
  const r = await fetch(`${base}/error?p=${encodeURIComponent(JSON.stringify(props))}&m=${encodeURIComponent(mensaje || 'detalle interno secreto')}`);
  return { status: r.status, cuerpo: await r.json(), reintento: r.headers.get('retry-after') };
}

const matriz = [
  ['23505 DNI duplicado', { code: '23505', constraint: 'uq_paciente_sensible_dni' }, 409, /Conflicto de unicidad: ya existe un paciente.*DNI/],
  ['23505 médico ocupado (Lima)', { code: '23505', constraint: 'uq_cita_lima_medico_hora' }, 409, /médico ya tiene una cita activa/],
  ['23505 clave primaria', { code: '23505', constraint: 'cita_ica_pkey' }, 409, /clave primaria/],
  ['23505 genérica', { code: '23505', constraint: 'otra' }, 409, /Conflicto de unicidad/],
  ['23503 borrar paciente con citas', { code: '23503', table: 'paciente_publico', constraint: 'cita_ica_id_paciente_fkey', detail: 'Key (id_paciente)=(1) is still referenced from table "cita_ica".' }, 409, /tiene citas asociadas/],
  ['23503 médico de otra sede', { code: '23503', table: 'cita_ica', constraint: 'fk_cita_ica_medico_sede', detail: 'is not present in table "medico".' }, 400, /médico indicado no existe/],
  ['23503 paciente inexistente', { code: '23503', table: 'cita_lima', constraint: 'cita_lima_id_paciente_fkey', detail: 'is not present in table "paciente_publico".' }, 400, /paciente indicado no existe/],
  ['23503 sede inexistente', { code: '23503', table: 'paciente_publico', constraint: 'paciente_publico_id_sede_registro_fkey', detail: 'is not present in table "sede".' }, 400, /sede indicada no existe/],
  ['23514 criterio de fragmentación', { code: '23514', constraint: 'ck_cita_lima_sede' }, 400, /fragmentación horizontal/],
  ['23502 valor obligatorio', { code: '23502' }, 400, /obligatorio/],
  ['22001 texto demasiado largo', { code: '22001' }, 400, /longitud máxima/],
  ['22008 fecha inexistente', { code: '22008' }, 400, /no existe o está fuera de rango/],
  ['22007 formato de fecha', { code: '22007' }, 400, /formato de fecha/],
  ['22P02 tipo inválido', { code: '22P02' }, 400, /Formato de dato inválido/],
  ['22003 número fuera de rango', { code: '22003' }, 400, /fuera del rango/],
  ['22021 caracteres no permitidos', { code: '22021' }, 400, /caracteres no permitidos/],
  ['40P01 deadlock', { code: '40P01' }, 409, /concurrencia/],
  ['ECONNREFUSED', { code: 'ECONNREFUSED' }, 503, /No se pudo conectar/],
  ['clase 08 (conexión)', { code: '08006' }, 503, /No se pudo conectar/],
  ['57P01 servidor apagándose', { code: '57P01' }, 503, /No se pudo conectar/],
  ['error desconocido', {}, 500, /Error interno/],
  ['código de PG desconocido (42P01)', { code: '42P01' }, 500, /Error interno/]
];

describe('errores de PostgreSQL y de red', () => {
  for (const [nombre, props, status, patron] of matriz) {
    it(`${nombre} → ${status}`, async () => {
      const r = await provocar(props);
      assert.equal(r.status, status);
      assert.match(r.cuerpo.error, patron);
      assert.equal(r.cuerpo.success, false);
      assert.ok(!JSON.stringify(r.cuerpo).includes('secreto'), 'no debe filtrar el mensaje interno');
      if (status === 503) assert.equal(r.reintento, '5');
    });
  }
  it('el timeout del pool de conexiones es un 503', async () => {
    const r = await provocar({}, 'timeout exceeded when trying to connect');
    assert.equal(r.status, 503);
  });
  it('los errores de PostgreSQL incluyen SQLSTATE y el nombre de la restricción (evidencia para la demo)', async () => {
    const r = await provocar({ code: '23505', constraint: 'uq_paciente_sensible_dni' });
    assert.equal(r.cuerpo.codigo_pg, '23505'); assert.equal(r.cuerpo.restriccion, 'uq_paciente_sensible_dni'); assert.equal(r.cuerpo.tipo, 'DatabaseConstraintError');
  });
  it('los errores operacionales (httpError) conservan su mensaje y su lista `detalles`', async () => {
    const r = await provocar({ status: 400, expose: true, detalles: ['a', 'b'] }, 'Mensaje propio');
    assert.equal(r.status, 400); assert.equal(r.cuerpo.error, 'Mensaje propio'); assert.deepEqual(r.cuerpo.detalles, ['a', 'b']);
  });
  it('wrapAsync entrega al manejador los errores de funciones asíncronas', async () => {
    const r = await fetch(`${base}/asincrono`);
    assert.equal(r.status, 409);
  });
});

describe('cuerpo de la petición y rutas inexistentes', () => {
  it('JSON mal formado → 400 sin detalles técnicos del parser', async () => {
    const r = await fetch(`${base}/json`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"nombres": ' });
    const cuerpo = await r.json();
    assert.equal(r.status, 400); assert.equal(cuerpo.tipo, 'InvalidJson'); assert.doesNotMatch(cuerpo.error, /Unexpected|position/i);
  });
  it('cuerpo demasiado grande → 413', async () => {
    const r = await fetch(`${base}/json`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ x: 'a'.repeat(5000) }) });
    assert.equal(r.status, 413);
  });
  it('el 404 de la API no refleja HTML del cliente', async () => {
    const r = await fetch(`${base}/api/ruta<img src=x>/zzz`);
    const cuerpo = await r.json();
    assert.equal(r.status, 404); assert.doesNotMatch(cuerpo.error, /[<>]/);
  });
});
