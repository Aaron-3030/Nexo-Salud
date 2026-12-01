// Validadores de entrada (src/middlewares/validators.js): no necesitan base de datos.
const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const RAIZ = path.join(__dirname, '..', '..');
const V = require(path.join(RAIZ, 'src/middlewares/validators.js'));
const sedes = require(path.join(RAIZ, 'src/middlewares/sedes-cache.js'));

const SEDES = [{ id_sede: 1, nombre: 'Sede Ica' }, { id_sede: 2, nombre: 'Sede Lima' }, { id_sede: 3, nombre: 'Sede Arequipa' }];
beforeEach(() => sedes.establecerSedes(SEDES));

const lanza = (fn) => { try { fn(); } catch (e) { return e; } return null; };
const base = { nombres: 'Ana', apellidos: 'Pérez', fecha_nacimiento: '1990-01-01', sexo: 'f', id_sede_registro: '2', dni: '12345678' };
const cita = { id_paciente: 1, id_medico: 1, id_sede: 1, fecha_hora: '2026-12-14 10:00:00', motivo: 'Control' };

describe('validarPacientePayload · creación', () => {
  it('normaliza sexo, grupo sanguíneo y sede', () => {
    const r = V.validarPacientePayload({ ...base, grupo_sanguineo: 'o+', telefono: '+51 987 654 321' });
    assert.equal(r.sexo, 'F'); assert.equal(r.grupo_sanguineo, 'O+'); assert.equal(r.id_sede_registro, 2);
    assert.equal(r.correo, null); assert.equal(r.alergias, null);
  });

  for (const nombre of ["D'Angelo", 'María Elena', 'Ana-Lucía', 'O’Brien', 'Jr. Pérez']) {
    it(`acepta el nombre ${nombre}`, () => assert.equal(lanza(() => V.validarPacientePayload({ ...base, nombres: nombre })), null));
  }
  for (const nombre of ['<img src=x onerror=alert(1)>', '<script>', 'Test E2E', '1Ana', '"; DROP TABLE x']) {
    it(`rechaza el nombre ${nombre}`, () => assert.equal(lanza(() => V.validarPacientePayload({ ...base, nombres: nombre })).status, 400));
  }
  it('junta espacios repetidos', () => assert.equal(V.validarPacientePayload({ ...base, nombres: '  Ana   María ' }).nombres, 'Ana María'));

  it('valida las fechas de nacimiento', () => {
    const hoy = V.hoyLima();
    assert.match(lanza(() => V.validarPacientePayload({ ...base, fecha_nacimiento: '2999-01-01' })).message, /futura/);
    assert.match(lanza(() => V.validarPacientePayload({ ...base, fecha_nacimiento: '1899-12-31' })).message, /1900/);
    for (const f of ['abc', '2026-02-30', '31/12/1990', '1990-13-01']) assert.equal(lanza(() => V.validarPacientePayload({ ...base, fecha_nacimiento: f })).status, 400, f);
    assert.equal(lanza(() => V.validarPacientePayload({ ...base, fecha_nacimiento: hoy })), null);
  });

  it('respeta los largos de las columnas', () => {
    assert.equal(lanza(() => V.validarPacientePayload({ ...base, nombres: 'A'.repeat(80) })), null);
    assert.match(lanza(() => V.validarPacientePayload({ ...base, nombres: 'A'.repeat(81) })).message, /80/);
    assert.match(lanza(() => V.validarPacientePayload({ ...base, telefono: '9'.repeat(40) })).message, /15/);
    assert.match(lanza(() => V.validarPacientePayload({ ...base, direccion: 'x'.repeat(151) })).message, /150/);
    assert.match(lanza(() => V.validarPacientePayload({ ...base, alergias: 'x'.repeat(501) })).message, /500/);
  });

  it('valida teléfono, correo, DNI y caracteres de control', () => {
    assert.equal(lanza(() => V.validarPacientePayload({ ...base, telefono: '98a654321' })).status, 400);
    assert.equal(lanza(() => V.validarPacientePayload({ ...base, correo: 'no-es-correo' })).status, 400);
    assert.match(lanza(() => V.validarPacientePayload({ ...base, dni: '123' })).message, /8 dígitos/);
    assert.equal(lanza(() => V.validarPacientePayload({ ...base, dni: 12345678 })).status, 400);
    assert.match(lanza(() => V.validarPacientePayload({ ...base, direccion: 'Av\u0000x' })).message, /no permitidos/);
    assert.equal(lanza(() => V.validarPacientePayload({ ...base, alergias: 'Penicilina\nPolen' })), null);
  });

  it('conserva los ceros iniciales y rechaza teléfonos sin suficientes dígitos y nombres con controles', () => {
    assert.equal(V.validarPacientePayload({ ...base, dni: '01234567' }).dni, '01234567');
    for (const dni of ['012345678', '0123A567', '0123 567', '０１２３４５６７', ' 01234567']) {
      assert.equal(lanza(() => V.validarPacientePayload({ ...base, dni })).status, 400);
    }
    for (const telefono of ['(   )-', '+51 (12)', '123-45', '12345+6789']) {
      assert.equal(lanza(() => V.validarPacientePayload({ ...base, telefono })).status, 400);
    }
    assert.equal(lanza(() => V.validarPacientePayload({ ...base, nombres: 'Ana\tMaría' })).status, 400);
  });

  for (const sede of ['1abc', true, 99, 0, '', '1e0']) {
    it(`rechaza la sede ${JSON.stringify(sede)}`, () => assert.equal(lanza(() => V.validarPacientePayload({ ...base, id_sede_registro: sede })).status, 400));
  }

  it('devuelve todos los errores juntos, con la lista `detalles`', () => {
    const e = lanza(() => V.validarPacientePayload({ nombres: '<b>', apellidos: '', fecha_nacimiento: 'x', sexo: 'Z', id_sede_registro: 99, dni: '1' }));
    assert.ok(Array.isArray(e.detalles) && e.detalles.length >= 5);
  });
  it('rechaza cuerpos que no son un objeto', () => {
    assert.equal(lanza(() => V.validarPacientePayload([], false)).status, 400);
    assert.equal(lanza(() => V.validarPacientePayload(null, false)).status, 400);
  });
  it('sin catálogo de sedes responde 503 (no valida a ciegas)', () => {
    sedes.invalidarSedes();
    assert.equal(lanza(() => V.validarPacientePayload(base)).status, 503);
  });
});

describe('validarPacientePayload · actualización (ausente vs vacío)', () => {
  it('campo ausente = undefined; vacío o null = null (borrar)', () => {
    const r = V.validarPacientePayload({ telefono: '', alergias: null, nombres: 'Luz' }, true);
    assert.equal(r.correo, undefined); assert.equal(r.dni, undefined); assert.equal(r.sexo, undefined);
    assert.equal(r.telefono, null); assert.equal(r.alergias, null); assert.equal(r.nombres, 'Luz');
  });
  it('los obligatorios no pueden quedar vacíos', () => assert.match(lanza(() => V.validarPacientePayload({ nombres: '   ' }, true)).message, /no puede quedar vacío/));
  it('un cuerpo vacío es válido (no hay nada que cambiar)', () => assert.equal(lanza(() => V.validarPacientePayload({}, true)), null));
});

describe('validarCitaPayload', () => {
  it('crea con estado PROGRAMADA por defecto y normaliza la fecha', () => {
    const r = V.validarCitaPayload(cita);
    assert.equal(r.estado, 'PROGRAMADA');
    assert.equal(V.validarCitaPayload({ ...cita, fecha_hora: '2026-12-01T09:30' }).fecha_hora, '2026-12-01 09:30:00');
  });
  it('respeta el estado enviado', () => assert.equal(V.validarCitaPayload({ ...cita, estado: 'atendida' }).estado, 'ATENDIDA'));
  it('el pasado se valida en los servicios, no aquí', () => assert.equal(lanza(() => V.validarCitaPayload({ ...cita, fecha_hora: '2020-01-01 10:00:00' })), null));
  for (const f of ['2026-02-30 10:00:00', '2026-12-14 25:00:00', '2026-12-14 10:61:00', '14/12/2026 10:00', 'mañana', 1999]) {
    it(`rechaza la fecha_hora ${JSON.stringify(f)}`, () => assert.equal(lanza(() => V.validarCitaPayload({ ...cita, fecha_hora: f })).status, 400));
  }
  it('limita el motivo, valida la sede y los ids', () => {
    assert.match(lanza(() => V.validarCitaPayload({ ...cita, motivo: 'M'.repeat(151) })).message, /150/);
    assert.match(lanza(() => V.validarCitaPayload({ ...cita, id_sede: 99 })).message, /sede/);
    assert.equal(lanza(() => V.validarCitaPayload({ ...cita, id_paciente: '1e2' })).status, 400);
    assert.equal(lanza(() => V.validarCitaPayload({ ...cita, id_medico: true })).status, 400);
  });
  it('en una actualización solo viene lo enviado; el estado vacío se rechaza', () => {
    const r = V.validarCitaPayload({ estado: 'CANCELADA' }, true);
    assert.equal(r.estado, 'CANCELADA'); assert.equal(r.fecha_hora, undefined); assert.equal(r.motivo, undefined);
    assert.match(lanza(() => V.validarCitaPayload({ estado: '' }, true)).message, /estado/);
    assert.equal(lanza(() => V.validarCitaPayload({ estado: 'X' }, true)).status, 400);
  });
});

describe('validarId', () => {
  it('acepta enteros positivos', () => assert.equal(V.validarId('7'), 7));
  for (const v of ['1e2', true, '99999999999', '-1', '0', ' ', 'abc', 1.5]) {
    it(`rechaza ${JSON.stringify(v)}`, () => assert.equal(lanza(() => V.validarId(v)).status, 400));
  }
});

describe('parámetros de consulta (query string)', () => {
  it('validarFiltrosCitas: filtros válidos', () => {
    assert.deepEqual(V.validarFiltrosCitas({ id_sede: '2', estado: 'programada', limit: '5' }), { idSede: 2, estado: 'PROGRAMADA', limit: 5 });
    assert.deepEqual(V.validarFiltrosCitas({ id_sede: '', estado: '', limit: '' }), { idSede: undefined, estado: undefined, limit: undefined });
    assert.deepEqual(V.validarFiltrosCitas({ otro: 'x' }), { idSede: undefined, estado: undefined, limit: undefined });
  });
  for (const q of [{ id_sede: '99' }, { id_sede: 'abc' }, { id_sede: '1e2' }, { estado: 'XX' }, { limit: '0' }, { limit: '1001' }, { limit: 'abc' }, { limit: '-5' }, { estado: ['A', 'B'] }, { id_sede: { a: '1' } }]) {
    it(`validarFiltrosCitas rechaza ${JSON.stringify(q)}`, () => assert.equal(lanza(() => V.validarFiltrosCitas(q)).status, 400));
  }
  it('validarFiltrosCitas junta los errores y lista las sedes disponibles', () => {
    const e = lanza(() => V.validarFiltrosCitas({ id_sede: '99', estado: 'XX', limit: '0' }));
    assert.equal(e.detalles.length, 3);
    assert.match(e.message, /1 \(Sede Ica\), 2 \(Sede Lima\), 3 \(Sede Arequipa\)/);
  });
  it('validarSedeDeMedicos', () => {
    assert.equal(V.validarSedeDeMedicos({ sede: '3' }), 3);
    assert.equal(V.validarSedeDeMedicos({}), undefined);
    assert.equal(lanza(() => V.validarSedeDeMedicos({ sede: '99' })).status, 400);
  });
  it('validarVistaPacientes: la vista PÚBLICA es la predeterminada', () => {
    assert.deepEqual(V.validarVistaPacientes({}), { soloPublico: true });
    assert.deepEqual(V.validarVistaPacientes({ vista: 'completa' }), { soloPublico: false });
    assert.deepEqual(V.validarVistaPacientes({ vista: 'PUBLICA' }), { soloPublico: true });
    assert.deepEqual(V.validarVistaPacientes({ solo: 'publico' }), { soloPublico: true });
    assert.deepEqual(V.validarVistaPacientes({ tipo: 'publico' }), { soloPublico: true });
    assert.deepEqual(V.validarVistaPacientes({ vista: 'completa', solo: 'publico' }), { soloPublico: false });
    assert.equal(lanza(() => V.validarVistaPacientes({ vista: 'otra' })).status, 400);
    assert.equal(lanza(() => V.validarVistaPacientes({ vista: ['publica', 'completa'] })).status, 400);
  });
});
