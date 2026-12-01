// Utilidades para armar sentencias SQL dinámicas de forma segura.
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const { construirAsignaciones, limiteSeguro } = require(path.join(__dirname, '..', '..', 'src/repositories/sql-util.js'));
const COLUMNAS = ['nombres', 'telefono', 'correo'];

describe('construirAsignaciones', () => {
  it('undefined = no tocar la columna', () => {
    assert.deepEqual(construirAsignaciones(COLUMNAS, { nombres: 'Ana', telefono: undefined }), { asignaciones: ['nombres = $1'], valores: ['Ana'] });
  });
  it('null = borrar el valor (se envía como NULL)', () => {
    assert.deepEqual(construirAsignaciones(COLUMNAS, { telefono: null }), { asignaciones: ['telefono = $1'], valores: [null] });
  });
  it('numera los parámetros en orden y respeta el orden de la lista blanca', () => {
    const r = construirAsignaciones(COLUMNAS, { correo: 'a@b.pe', nombres: 'Ana' });
    assert.deepEqual(r.asignaciones, ['nombres = $1', 'correo = $2']); assert.deepEqual(r.valores, ['Ana', 'a@b.pe']);
  });
  it('ignora las columnas que no están en la lista blanca (nunca llegan al SQL)', () => {
    const r = construirAsignaciones(COLUMNAS, { id_paciente: 50, 'nombres; DROP TABLE x': 'a', hack: 1 });
    assert.deepEqual(r, { asignaciones: [], valores: [] });
  });
  it('sin datos devuelve listas vacías', () => assert.deepEqual(construirAsignaciones(COLUMNAS), { asignaciones: [], valores: [] }));
});

describe('limiteSeguro', () => {
  it('acepta enteros y cadenas numéricas, y recorta al máximo', () => {
    assert.equal(limiteSeguro(5, 1000), 5); assert.equal(limiteSeguro('7', 1000), 7); assert.equal(limiteSeguro(99999, 1000), 1000);
  });
  for (const v of ['abc', 0, -1, 1.5, '1; DROP TABLE x', null, undefined, '', {}]) {
    it(`ignora ${JSON.stringify(v)}`, () => assert.equal(limiteSeguro(v, 1000), null));
  }
});
