// =====================================================================
// BD-CLINICA · Capa de Servicios (Lógica de Negocio)
// Archivo: src/services/paciente.service.js
// Propósito: Orquestación de TRANSACCIONES ATÓMICAS (ACID) sobre los fragmentos
//            verticales 'paciente_publico' y 'paciente_sensible'
// =====================================================================

const { tx } = require('../config/database');
const pacienteRepo = require('../repositories/paciente.repository');
const citaRepo = require('../repositories/cita.repository');
const sedeRepo = require('../repositories/sede.repository');
const { httpError } = require('../middlewares/validators');

/**
 * Consulta la lista de pacientes según el nivel de visibilidad requerido.
 * @param {boolean} soloPublico - Si es true, retorna solo el fragmento 'paciente_publico'.
 *                                Si es false, realiza el JOIN de reconstrucción vertical.
 * @param {object} filtros - Búsqueda y paginación de la lista.
 */
async function listarPacientes(soloPublico = false, filtros = {}) {
  if (soloPublico) {
    return await pacienteRepo.obtenerSoloPublicos(filtros);
  }
  return await pacienteRepo.obtenerReconstruidos(filtros);
}

/**
 * Obtiene un paciente específico por su ID.
 * @param {number}  idPaciente
 * @param {object}  [opciones]
 * @param {boolean} [opciones.soloPublico=false] Lee únicamente el fragmento público
 *                                               (sin DNI, contacto ni datos de salud).
 */
async function obtenerPacientePorId(idPaciente, { soloPublico = false } = {}) {
  const paciente = soloPublico
    ? await pacienteRepo.obtenerPublicoPorId(idPaciente)
    : await pacienteRepo.obtenerPorId(idPaciente);

  if (!paciente) {
    throw httpError(404, `No se encontró ningún paciente con el ID ${idPaciente}.`);
  }
  return paciente;
}

/**
 * TRANSACCIÓN ATÓMICA DE REGISTRO VERTICAL:
 * Inserta en 'paciente_publico', obtiene el ID generado por la secuencia
 * compartida e inserta en 'paciente_sensible'.
 * 
 * Si cualquiera de los dos INSERT falla (por ejemplo, si el DNI ya existe en el
 * fragmento sensible), la transacción ejecuta ROLLBACK automáticamente y NADA
 * queda registrado a medias (Cumple el requerimiento de transacciones del proyecto).
 */
async function registrarPaciente(payload) {
  // Validar que la sede de registro exista
  const sedeExiste = await sedeRepo.obtenerPorId(payload.id_sede_registro);
  if (!sedeExiste) {
    throw httpError(400, `La sede de registro especificada (${payload.id_sede_registro}) no existe.`);
  }

  // Ejecución atómica controlada por el Pool
  const nuevoId = await tx(async (client) => {
    // 1. Inserción en fragmento público (general)
    const idGenerado = await pacienteRepo.insertarPublico(client, {
      nombres: payload.nombres,
      apellidos: payload.apellidos,
      fecha_nacimiento: payload.fecha_nacimiento,
      sexo: payload.sexo,
      id_sede_registro: payload.id_sede_registro
    });

    // 2. Inserción en fragmento sensible (confidencial) usando el ID obtenido
    await pacienteRepo.insertarSensible(client, idGenerado, {
      dni: payload.dni,
      telefono: payload.telefono,
      correo: payload.correo,
      direccion: payload.direccion,
      grupo_sanguineo: payload.grupo_sanguineo,
      alergias: payload.alergias
    });

    return idGenerado;
  });

  return { id_paciente: nuevoId };
}

/**
 * TRANSACCIÓN ATÓMICA DE ACTUALIZACIÓN VERTICAL:
 * Modifica ambos fragmentos de forma coordinada.
 *
 * La existencia del paciente se comprueba DENTRO de la transacción y la fila
 * queda bloqueada (FOR UPDATE) hasta el final: ninguna otra petición puede
 * borrarla o modificarla mientras se actualizan los dos fragmentos.
 *
 * Semántica de los campos del payload: undefined = no tocar, null = borrar
 * el valor (solo campos opcionales), otro valor = modificar.
 */
async function actualizarPaciente(idPaciente, payload) {
  if (payload.id_sede_registro !== undefined) {
    const sede = await sedeRepo.obtenerPorId(payload.id_sede_registro);
    if (!sede) throw httpError(400, 'Sede de registro inválida.');
  }

  await tx(async (client) => {
    const existe = await pacienteRepo.existe(client, idPaciente, { bloquear: true });
    if (!existe) {
      throw httpError(404, `No se encontró ningún paciente con el ID ${idPaciente}.`);
    }

    await pacienteRepo.actualizarPublico(client, idPaciente, {
      nombres: payload.nombres,
      apellidos: payload.apellidos,
      fecha_nacimiento: payload.fecha_nacimiento,
      sexo: payload.sexo,
      id_sede_registro: payload.id_sede_registro
    });

    await pacienteRepo.actualizarSensible(client, idPaciente, {
      dni: payload.dni,
      telefono: payload.telefono,
      correo: payload.correo,
      direccion: payload.direccion,
      grupo_sanguineo: payload.grupo_sanguineo,
      alergias: payload.alergias
    });
  });

  return { ok: true, mensaje: 'Paciente actualizado correctamente en ambos fragmentos.' };
}

/**
 * Eliminación de paciente.
 * Gracias a la integridad referencial configurada con ON DELETE CASCADE,
 * borrar en paciente_publico elimina automáticamente el registro en paciente_sensible.
 *
 * Si el paciente tiene citas en algún fragmento horizontal, la operación se
 * rechaza (409) explicando cuántas son y en qué sede. Aunque otra petición
 * creara una cita justo después de esta comprobación, la clave foránea de la
 * BD seguiría impidiendo el borrado.
 */
async function eliminarPaciente(idPaciente) {
  const paciente = await pacienteRepo.obtenerPublicoPorId(idPaciente);
  if (!paciente) {
    throw httpError(404, `No se pudo eliminar: El paciente ${idPaciente} no existe.`);
  }

  const citasPorFragmento = await citaRepo.contarPorPaciente(idPaciente);
  const conCitas = citasPorFragmento.filter(f => f.total > 0);

  if (conCitas.length > 0) {
    const sedes = await sedeRepo.obtenerTodas();
    const nombreSede = new Map(sedes.map(s => [Number(s.id_sede), s.nombre]));
    const total = conCitas.reduce((acc, f) => acc + f.total, 0);
    const detalle = conCitas
      .map(f => `${f.total} en ${nombreSede.get(Number(f.id_sede)) || `la sede ${f.id_sede}`}`)
      .join(', ');

    throw httpError(409, `No se puede eliminar a ${paciente.nombres} ${paciente.apellidos}: tiene ${total} cita(s) registrada(s) (${detalle}). Elimina primero esas citas.`);
  }

  const eliminado = await pacienteRepo.eliminar(idPaciente);
  if (!eliminado) {
    throw httpError(404, `No se pudo eliminar: El paciente ${idPaciente} no existe.`);
  }
  return { ok: true, mensaje: 'Paciente eliminado de ambos fragmentos.' };
}

module.exports = {
  listarPacientes,
  obtenerPacientePorId,
  registrarPaciente,
  actualizarPaciente,
  eliminarPaciente
};
