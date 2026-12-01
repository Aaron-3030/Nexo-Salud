// Reglas de negocio de las citas (funciones puras).
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const R = require(path.join(__dirname, '..', '..', 'src/services/reglas-cita.js'));
const AHORA = '2026-11-23 12:00:00';
const base = { estado: 'PROGRAMADA', fecha_hora: '2026-12-01 09:00:00', motivo: 'Control', id_medico: 1, id_paciente: 1, id_sede: 1 };
const plan = (cita, payload) => R.planificarActualizacion({ ...base, ...cita }, payload, AHORA);

describe('transiciones de estado', () => {
  const casos = [['PROGRAMADA', 'ATENDIDA', true], ['PROGRAMADA', 'CANCELADA', true], ['PROGRAMADA', 'PROGRAMADA', true],
    ['CANCELADA', 'PROGRAMADA', true], ['CANCELADA', 'ATENDIDA', false], ['CANCELADA', 'CANCELADA', true],
    ['ATENDIDA', 'CANCELADA', false], ['ATENDIDA', 'PROGRAMADA', false], ['ATENDIDA', 'ATENDIDA', true]];
  for (const [a, b, esperado] of casos) it(`${a} → ${b}: ${esperado ? 'permitida' : 'rechazada'}`, () => assert.equal(R.puedeTransicionar(a, b), esperado));
  it('los mensajes explican la regla', () => {
    assert.match(R.mensajeTransicion('ATENDIDA', 'CANCELADA'), /registro cerrado/);
    assert.match(R.mensajeTransicion('PROGRAMADA', 'X'), /ATENDIDA, CANCELADA/);
  });
});

describe('fechas y hora de Lima', () => {
  it('esFechaPasada', () => {
    assert.equal(R.esFechaPasada('2026-11-22 23:59:59', AHORA), true);
    assert.equal(R.esFechaPasada('2026-11-24 00:00:00', AHORA), false);
    assert.equal(R.esFechaPasada(AHORA, AHORA), false);
  });
  it('ahoraLima usa la hora de Lima y la medianoche es 00:xx (no 24:xx)', () => {
    assert.equal(R.ahoraLima(new Date('2026-11-24T05:00:05Z')), '2026-11-24 00:00:05');
    assert.equal(R.ahoraLima(new Date('2026-11-24T04:59:59Z')), '2026-11-23 23:59:59');
    assert.match(R.ahoraLima(), /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
  });
});

describe('validarCreacion (R1)', () => {
  it('una PROGRAMADA en el pasado se rechaza e indica la hora de Lima', () => {
    const e = R.validarCreacion({ estado: 'PROGRAMADA', fecha_hora: '2026-01-01 10:00:00' }, AHORA);
    assert.equal(e.status, 400); assert.match(e.mensaje, /12:00, hora de Lima/);
  });
  it('ATENDIDA y CANCELADA pueden registrarse en el pasado', () => {
    for (const estado of ['ATENDIDA', 'CANCELADA']) assert.equal(R.validarCreacion({ estado, fecha_hora: '2026-01-01 10:00:00' }, AHORA), null);
  });
  it('una PROGRAMADA a futuro es válida', () => assert.equal(R.validarCreacion({ estado: 'PROGRAMADA', fecha_hora: '2026-12-01 10:00:00' }, AHORA), null));
});

describe('planificarActualizacion', () => {
  it('PROGRAMADA → ATENDIDA permite anotar el motivo', () => {
    const p = plan({}, { estado: 'ATENDIDA', motivo: 'Evaluación completada' });
    assert.deepEqual(p.cambios, { estado: 'ATENDIDA', motivo: 'Evaluación completada' });
  });
  it('PROGRAMADA → CANCELADA permite anotar el motivo', () => assert.equal(plan({}, { estado: 'CANCELADA', motivo: 'Paciente avisó' }).cambios.estado, 'CANCELADA'));
  it('solo se incluyen los campos que REALMENTE cambian', () => assert.deepEqual(plan({}, { motivo: 'Control', fecha_hora: '2026-12-01 09:00:00', id_medico: '1', estado: 'PROGRAMADA' }).cambios, {}));
  it('permite reprogramar fecha y médico de una PROGRAMADA', () => assert.deepEqual(plan({}, { fecha_hora: '2026-12-15 10:00:00', id_medico: 2 }).cambios, { fecha_hora: '2026-12-15 10:00:00', id_medico: 2 }));
  it('R5: no se puede cambiar la sede (pero enviar la misma no es un cambio)', () => {
    assert.equal(plan({}, { id_sede: 2 }).error.status, 400);
    assert.equal(plan({}, { id_sede: '1', motivo: 'Otro' }).cambios.motivo, 'Otro');
  });
  it('R2: transiciones inválidas → 409', () => {
    assert.equal(plan({ estado: 'ATENDIDA' }, { estado: 'CANCELADA' }).error.status, 409);
    assert.equal(plan({ estado: 'CANCELADA' }, { estado: 'ATENDIDA' }).error.status, 409);
  });
  it('R3: una ATENDIDA no se modifica; con los mismos datos no hay error', () => {
    assert.match(plan({ estado: 'ATENDIDA' }, { motivo: 'x' }).error.mensaje, /registro cerrado/);
    assert.deepEqual(plan({ estado: 'ATENDIDA' }, { estado: 'ATENDIDA', motivo: 'Control' }).cambios, {});
  });
  it('R3: una CANCELADA solo se edita si se reprograma', () => {
    assert.match(plan({ estado: 'CANCELADA' }, { motivo: 'x' }).error.mensaje, /CANCELADA no puede editarse/);
    const p = plan({ estado: 'CANCELADA' }, { estado: 'PROGRAMADA', fecha_hora: '2026-12-20 10:00:00', motivo: 'Reprogramada' });
    assert.deepEqual(p.cambios, { estado: 'PROGRAMADA', fecha_hora: '2026-12-20 10:00:00', motivo: 'Reprogramada' });
  });
  it('R1: reactivar una CANCELADA con fecha futura no exige nueva fecha', () => {
    const p = plan({ estado: 'CANCELADA', fecha_hora: '2026-12-05 10:00:00' }, { estado: 'PROGRAMADA' });
    assert.equal(p.cambios.estado, 'PROGRAMADA'); assert.equal(p.cambios.fecha_hora, undefined);
  });
  it('R1: reactivar con fecha pasada exige una nueva fecha futura', () => {
    assert.match(plan({ estado: 'CANCELADA', fecha_hora: '2026-10-05 10:00:00' }, { estado: 'PROGRAMADA' }).error.mensaje, /nueva fecha/);
    assert.match(plan({ estado: 'CANCELADA' }, { estado: 'PROGRAMADA', fecha_hora: '2026-10-05 10:00:00' }).error.mensaje, /ya pasó/);
  });
  it('R1: mover una PROGRAMADA al pasado se rechaza; editar solo el motivo de una vencida no', () => {
    assert.equal(plan({}, { fecha_hora: '2026-11-01 09:00:00' }).error.status, 400);
    assert.equal(plan({ fecha_hora: '2026-11-10 09:00:00' }, { motivo: 'Corrección' }).cambios.motivo, 'Corrección');
  });
  it('R4: al marcar ATENDIDA/CANCELADA no se cambian fecha, médico ni paciente a la vez', () => {
    assert.equal(plan({}, { estado: 'ATENDIDA', fecha_hora: '2026-12-10 09:00:00' }).error.status, 400);
    assert.equal(plan({}, { estado: 'CANCELADA', id_medico: 2 }).error.status, 400);
  });
});
