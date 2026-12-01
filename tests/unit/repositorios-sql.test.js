// Repositorios: se comprueba el SQL que GENERAN y sus parámetros, sin ejecutarlo
// (la ejecución real se prueba en tests/sql y tests/e2e).
const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const RAIZ = path.join(__dirname, '..', '..');

// Conexión que solo registra lo que se le pide
const registro = [];
let respuesta = { rows: [], rowCount: 0 };
const consulta = async (sql, params = []) => { registro.push({ sql: sql.replace(/\s+/g, ' ').trim(), params }); return respuesta; };
const archivoBd = require.resolve(path.join(RAIZ, 'src/config/database.js'));
require.cache[archivoBd] = { id: archivoBd, filename: archivoBd, loaded: true, exports: { query: consulta, tx: async (f) => f({ query: consulta }), pool: {} } };

const cita = require(path.join(RAIZ, 'src/repositories/cita.repository.js'));
const paciente = require(path.join(RAIZ, 'src/repositories/paciente.repository.js'));
const medico = require(path.join(RAIZ, 'src/repositories/medico.repository.js'));
const distribucion = require(path.join(RAIZ, 'src/repositories/distribucion.repository.js'));

beforeEach(() => { registro.length = 0; respuesta = { rows: [], rowCount: 0 }; });
const ultimo = () => registro[registro.length - 1];

describe('cita.repository · lectura', () => {
  it('sin filtros consulta los TRES fragmentos', async () => {
    await cita.obtenerTodas();
    for (const t of ['cita_ica', 'cita_lima', 'cita_arequipa']) assert.ok(ultimo().sql.includes(t), t);
    assert.match(ultimo().sql, /ORDER BY c\.fecha_hora DESC, c\.id_cita DESC/);
  });
  it('con una sede consulta SOLO el fragmento de esa sede', async () => {
    await cita.obtenerTodas({ idSede: 2 });
    assert.ok(ultimo().sql.includes('cita_lima')); assert.ok(!ultimo().sql.includes('cita_ica')); assert.ok(!ultimo().sql.includes('cita_arequipa'));
    await cita.obtenerTodas({ idSede: '3' });
    assert.ok(ultimo().sql.includes('cita_arequipa') && !ultimo().sql.includes('cita_lima'));
  });
  it('una sede sin fragmento devuelve [] sin consultar la BD', async () => {
    assert.deepEqual(await cita.obtenerTodas({ idSede: 99 }), []);
    assert.equal(registro.length, 0);
  });
  it('estado y límite viajan como parámetros (nunca dentro del texto SQL)', async () => {
    await cita.obtenerTodas({ estado: "X'; DROP TABLE cita_ica; --", limit: 5 });
    assert.deepEqual(ultimo().params, ["X'; DROP TABLE cita_ica; --", 5]);
    assert.doesNotMatch(ultimo().sql, /DROP/);
    assert.match(ultimo().sql, /c\.estado = \$1/); assert.match(ultimo().sql, /LIMIT \$2/);
  });
  it('un límite inválido se ignora y uno enorme se recorta a 1000', async () => {
    for (const limit of ['abc', 0, -1, '1; DROP TABLE x']) { await cita.obtenerTodas({ limit }); assert.doesNotMatch(ultimo().sql, /LIMIT/); }
    await cita.obtenerTodas({ limit: 99999 }); assert.deepEqual(ultimo().params, [1000]);
  });
  it('obtenerPorId usa UNA consulta con el filtro en cada fragmento', async () => {
    await cita.obtenerPorId(5);
    assert.equal(registro.length, 1); assert.equal((ultimo().sql.match(/WHERE id_cita = \$1/g) || []).length, 3); assert.deepEqual(ultimo().params, [5]);
  });
  it('localizarFragmento y contarPorPaciente también son una sola consulta', async () => {
    await cita.localizarFragmento(5); assert.equal(registro.length, 1);
    await cita.contarPorPaciente(5); assert.equal(registro.length, 2);
    assert.match(ultimo().sql, /COUNT\(\*\)::int AS total/);
  });
});

describe('cita.repository · escritura', () => {
  it('rechaza cualquier nombre de tabla fuera de la lista blanca (inyección SQL)', async () => {
    const malos = ['cita_ica; DROP TABLE paciente_publico', 'paciente_publico', '', 'CITA_ICA', undefined, 'cita_ica --'];
    for (const t of malos) {
      await assert.rejects(() => cita.insertarEnFragmento(t, {}), /Fragmento no permitido/);
      await assert.rejects(() => cita.actualizarEnFragmento(t, 1, { motivo: 'x' }), /Fragmento no permitido/);
      await assert.rejects(() => cita.eliminarEnFragmento(t, 1), /Fragmento no permitido/);
    }
    assert.equal(registro.length, 0);
  });
  it('INSERT guarda el estado enviado (PROGRAMADA si no se envía)', async () => {
    respuesta = { rows: [{ id_cita: 9 }], rowCount: 1 };
    await cita.insertarEnFragmento('cita_ica', { id_paciente: 1, id_medico: 1, id_sede: 1, fecha_hora: 'f', motivo: 'm' });
    assert.equal(ultimo().params[5], 'PROGRAMADA');
    await cita.insertarEnFragmento('cita_ica', { id_paciente: 1, id_medico: 1, id_sede: 1, fecha_hora: 'f', motivo: 'm', estado: 'ATENDIDA' });
    assert.equal(ultimo().params[5], 'ATENDIDA');
  });
  it('UPDATE solo incluye las columnas enviadas e ignora las no permitidas', async () => {
    respuesta = { rows: [], rowCount: 1 };
    await cita.actualizarEnFragmento('cita_lima', 7, { motivo: 'Nuevo', estado: undefined, id_sede: 3, id_cita: 99, hack: 'x' });
    assert.equal(ultimo().sql, 'UPDATE cita_lima SET motivo = $1 WHERE id_cita = $2');
    assert.deepEqual(ultimo().params, ['Nuevo', 7]);
  });
  it('UPDATE sin columnas válidas solo comprueba que la cita exista', async () => {
    respuesta = { rows: [{}], rowCount: 1 };
    assert.equal(await cita.actualizarEnFragmento('cita_ica', 1, { id_sede: 3 }), true);
    assert.equal(ultimo().sql, 'SELECT 1 FROM cita_ica WHERE id_cita = $1');
  });
});

describe('paciente.repository', () => {
  it('la vista pública no toca paciente_sensible', async () => {
    await paciente.obtenerSoloPublicos(); assert.ok(!ultimo().sql.includes('paciente_sensible'));
    await paciente.obtenerPublicoPorId(1); assert.ok(!ultimo().sql.includes('paciente_sensible'));
  });
  it('la vista completa une ambos fragmentos', async () => {
    await paciente.obtenerReconstruidos(); assert.match(ultimo().sql, /JOIN paciente_sensible s ON s\.id_paciente = p\.id_paciente/);
  });
  it('actualizar: undefined no toca, null borra', async () => {
    respuesta = { rows: [], rowCount: 1 };
    await paciente.actualizarSensible({ query: consulta }, 4, { telefono: null, correo: undefined, alergias: 'Polen' });
    assert.equal(ultimo().sql, 'UPDATE paciente_sensible SET telefono = $1, alergias = $2 WHERE id_paciente = $3');
    assert.deepEqual(ultimo().params, [null, 'Polen', 4]);
  });
  it('actualizar sin cambios solo comprueba la existencia', async () => {
    respuesta = { rows: [{}], rowCount: 1 };
    assert.equal(await paciente.actualizarPublico({ query: consulta }, 4, {}), 1);
    assert.equal(ultimo().sql, 'SELECT 1 FROM paciente_publico WHERE id_paciente = $1');
  });
  it('existe(..., { bloquear: true }) usa FOR UPDATE', async () => {
    await paciente.existe({ query: consulta }, 1); assert.doesNotMatch(ultimo().sql, /FOR UPDATE/);
    await paciente.existe({ query: consulta }, 1, { bloquear: true }); assert.match(ultimo().sql, /FOR UPDATE$/);
  });
  it('eliminar usa el cliente de la transacción si se le entrega', async () => {
    const propio = []; await paciente.eliminar(3, { query: async (sql, p) => { propio.push(sql); return { rowCount: 1 }; } });
    assert.equal(propio.length, 1); assert.equal(registro.length, 0);
  });
});

describe('medico.repository y distribucion.repository', () => {
  it('médicos devuelve el nombre ya unido y la sede', async () => {
    await medico.obtenerPorSede(2);
    assert.match(ultimo().sql, /m\.nombres \|\| ' ' \|\| m\.apellidos AS nombre/); assert.match(ultimo().sql, /s\.nombre AS sede_nombre/);
    assert.deepEqual(ultimo().params, [2]);
  });
  it('la paridad vertical compara identificadores (NOT EXISTS), no solo conteos', async () => {
    respuesta = { rows: [{ publico: 3, sensible: 3, reconstruidos: 3, publicos_sin_sensible: 0, sensibles_sin_publico: 0 }], rowCount: 1 };
    const r = await distribucion.obtenerParidadVertical();
    assert.match(ultimo().sql, /NOT EXISTS/); assert.equal(r.paridad_exacta, true);
    respuesta = { rows: [{ publico: 3, sensible: 3, reconstruidos: 3, publicos_sin_sensible: 1, sensibles_sin_publico: 1 }], rowCount: 1 };
    assert.equal((await distribucion.obtenerParidadVertical()).paridad_exacta, false, 'mismos conteos pero ids distintos');
  });
});
