// =====================================================================
// BD-CLINICA · Capa de Servicios (Lógica de Negocio)
// Archivo: src/services/reglas-cita.js
// Propósito: Reglas de negocio de las citas escritas como FUNCIONES PURAS
//            (no consultan la base de datos), de modo que se puedan probar
//            de forma aislada y explicar con facilidad.
//
// Reglas:
//   R1. Una cita PROGRAMADA no puede quedar en una fecha/hora que ya pasó
//       (hora de Lima). Las citas ATENDIDA o CANCELADA sí pueden registrarse
//       con fecha pasada (carga retroactiva).
//   R2. Transiciones de estado permitidas:
//         PROGRAMADA -> ATENDIDA | CANCELADA
//         CANCELADA  -> PROGRAMADA   (reprogramación)
//         ATENDIDA   -> (ninguna)    (registro cerrado)
//   R3. Una cita ATENDIDA no se modifica. Una CANCELADA solo se modifica si
//       en la misma operación se reprograma (estado -> PROGRAMADA).
//   R4. Fecha, médico y paciente solo cambian mientras la cita queda
//       PROGRAMADA. El motivo sí puede cambiar al marcarla ATENDIDA/CANCELADA
//       (por ejemplo, para anotar la razón de la cancelación).
//   R5. La sede de una cita no se puede cambiar: implicaría moverla a otro
//       fragmento horizontal.
// =====================================================================

const TRANSICIONES = {
  PROGRAMADA: ['ATENDIDA', 'CANCELADA'],
  ATENDIDA: [],
  CANCELADA: ['PROGRAMADA']
};

/**
 * Fecha y hora actual en Lima con el mismo formato que usa la BD:
 * "AAAA-MM-DD HH:MM:SS". Se usa hourCycle h23 para que la medianoche sea 00:xx
 * y no 24:xx.
 * @param {Date} [fecha] Instante a convertir (por defecto, ahora). Útil en pruebas.
 */
function ahoraLima(fecha = new Date()) {
  return fecha.toLocaleString('sv-SE', { timeZone: 'America/Lima', hourCycle: 'h23' });
}

/**
 * ¿La fecha/hora (formato AAAA-MM-DD HH:MM:SS) ya pasó respecto de `ahora`?
 * Al tener el mismo formato, la comparación de texto equivale a la cronológica.
 */
function esFechaPasada(fechaHora, ahora = ahoraLima()) {
  return String(fechaHora) < ahora;
}

/**
 * ¿Se permite pasar de un estado a otro? (Quedarse en el mismo estado siempre es válido.)
 */
function puedeTransicionar(actual, nuevo) {
  if (actual === nuevo) return true;
  return (TRANSICIONES[actual] || []).includes(nuevo);
}

function mensajeTransicion(actual, nuevo) {
  const permitidos = TRANSICIONES[actual] || [];
  if (permitidos.length === 0) {
    return `Transición de estado no permitida (${actual} → ${nuevo}): una cita ${actual} es un registro cerrado y no puede cambiar de estado.`;
  }
  return `Transición de estado no permitida (${actual} → ${nuevo}). Desde ${actual} solo se puede pasar a: ${permitidos.join(', ')}.`;
}

/**
 * R1 al CREAR una cita.
 * @returns {{status:number, mensaje:string}|null} Error de negocio o null si es válida.
 */
function validarCreacion({ estado, fecha_hora }, ahora = ahoraLima()) {
  if (estado === 'PROGRAMADA' && esFechaPasada(fecha_hora, ahora)) {
    return {
      status: 400,
      mensaje: `No se puede programar una cita en una fecha y hora que ya pasó (ahora son las ${ahora.slice(11, 16)}, hora de Lima). Elige una fecha futura.`
    };
  }
  return null;
}

/**
 * Evalúa una ACTUALIZACIÓN contra el estado actual de la cita y calcula
 * únicamente los campos que realmente cambian.
 *
 * @param {object} cita     Cita actual (de la BD): estado, fecha_hora, motivo, id_medico, id_paciente, id_sede.
 * @param {object} payload  Datos validados del PUT (undefined = no enviado).
 * @param {string} [ahora]  Hora actual de Lima (inyectable para pruebas).
 * @returns {{cambios: object}|{error: {status:number, mensaje:string}}}
 */
function planificarActualizacion(cita, payload, ahora = ahoraLima()) {
  const fallo = (status, mensaje) => ({ error: { status, mensaje } });
  const actual = cita.estado;
  const nuevoEstado = payload.estado !== undefined ? payload.estado : actual;

  // R5 · La sede no se puede cambiar
  if (payload.id_sede !== undefined && Number(payload.id_sede) !== Number(cita.id_sede)) {
    return fallo(400, 'No se puede cambiar la sede de una cita porque implicaría moverla a otro fragmento horizontal. Cancela esta cita y registra una nueva en la sede deseada.');
  }

  // R2 · Transición de estado
  if (!puedeTransicionar(actual, nuevoEstado)) {
    return fallo(409, mensajeTransicion(actual, nuevoEstado));
  }

  // Qué campos de contenido cambian realmente
  const cambios = {};
  if (nuevoEstado !== actual) cambios.estado = nuevoEstado;
  if (payload.motivo !== undefined && payload.motivo !== cita.motivo) cambios.motivo = payload.motivo;
  if (payload.fecha_hora !== undefined && payload.fecha_hora !== cita.fecha_hora) cambios.fecha_hora = payload.fecha_hora;
  if (payload.id_medico !== undefined && Number(payload.id_medico) !== Number(cita.id_medico)) cambios.id_medico = Number(payload.id_medico);
  if (payload.id_paciente !== undefined && Number(payload.id_paciente) !== Number(cita.id_paciente)) cambios.id_paciente = Number(payload.id_paciente);

  const contenidoCambia = ['motivo', 'fecha_hora', 'id_medico', 'id_paciente'].some(c => cambios[c] !== undefined);
  const reprogramando = actual === 'CANCELADA' && nuevoEstado === 'PROGRAMADA';

  // R3 · Registros cerrados
  if (actual === 'ATENDIDA' && contenidoCambia) {
    return fallo(409, 'Una cita ATENDIDA es un registro cerrado y no puede modificarse.');
  }
  if (actual === 'CANCELADA' && !reprogramando && contenidoCambia) {
    return fallo(409, 'Una cita CANCELADA no puede editarse. Para reprogramarla, cambia su estado a PROGRAMADA.');
  }

  // R4 · Fecha, médico y paciente solo cambian si la cita queda PROGRAMADA
  const programacionCambia = ['fecha_hora', 'id_medico', 'id_paciente'].some(c => cambios[c] !== undefined);
  if (nuevoEstado !== 'PROGRAMADA' && programacionCambia) {
    return fallo(400, `Al marcar la cita como ${nuevoEstado} no se puede cambiar su fecha, médico ni paciente en la misma operación.`);
  }

  // R1 · Una cita que queda PROGRAMADA no puede estar en el pasado
  if (nuevoEstado === 'PROGRAMADA' && (reprogramando || cambios.fecha_hora !== undefined)) {
    const fechaEfectiva = cambios.fecha_hora !== undefined ? cambios.fecha_hora : cita.fecha_hora;
    if (esFechaPasada(fechaEfectiva, ahora)) {
      return fallo(400, reprogramando && cambios.fecha_hora === undefined
        ? 'La fecha de esta cita ya pasó. Para reprogramarla indica una nueva fecha y hora futuras.'
        : `No se puede programar una cita en una fecha y hora que ya pasó (ahora son las ${ahora.slice(11, 16)}, hora de Lima). Elige una fecha futura.`);
    }
  }

  return { cambios };
}

module.exports = {
  TRANSICIONES,
  ahoraLima,
  esFechaPasada,
  puedeTransicionar,
  mensajeTransicion,
  validarCreacion,
  planificarActualizacion
};
