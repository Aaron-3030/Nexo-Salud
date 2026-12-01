// =====================================================================
// BD-CLINICA · Capa de Servicios (Lógica de Negocio)
// Archivo: src/services/sede.service.js
// Propósito: Reglas de negocio y gestión de sedes clínicas
// =====================================================================

const sedeRepo = require('../repositories/sede.repository');
const { httpError } = require('../middlewares/validators');

/**
 * Obtiene la lista completa de sedes clínicas registradas.
 */
async function listarSedes() {
  return await sedeRepo.obtenerTodas();
}

/**
 * Obtiene una sede por ID o lanza 404 si no existe.
 */
async function obtenerSedePorId(idSede) {
  const sede = await sedeRepo.obtenerPorId(idSede);
  if (!sede) {
    throw httpError(404, `No se encontró la sede clínica con ID ${idSede}.`);
  }
  return sede;
}

module.exports = {
  listarSedes,
  obtenerSedePorId
};
