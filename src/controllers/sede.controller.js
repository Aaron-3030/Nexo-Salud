// =====================================================================
// BD-CLINICA · Capa de Controladores (Controladores HTTP)
// Archivo: src/controllers/sede.controller.js
// Propósito: Manejo de peticiones HTTP para el recurso 'sede'
// =====================================================================

const sedeService = require('../services/sede.service');

/**
 * GET /api/sedes
 * Lista todas las sedes clínicas.
 */
async function listarSedes(req, res) {
  const sedes = await sedeService.listarSedes();
  res.status(200).json(sedes);
}

/**
 * GET /api/sedes/:id
 * Obtiene los detalles de una sede específica.
 */
async function obtenerSedePorId(req, res) {
  const idSede = req.params.id;
  const sede = await sedeService.obtenerSedePorId(idSede);
  res.status(200).json(sede);
}

module.exports = {
  listarSedes,
  obtenerSedePorId
};
