// =====================================================================
// BD-CLINICA · Capa de Controladores (Controladores HTTP)
// Archivo: src/controllers/paciente.controller.js
// Propósito: Manejo de peticiones HTTP para el recurso 'paciente' (fragmentos verticales)
// =====================================================================

const pacienteService = require('../services/paciente.service');
const { httpError, validarPacientePayload, validarVistaPacientes, validarFiltrosPacientes, esDniValido } = require('../middlewares/validators');
const { autorizado, exigirSede } = require('../middlewares/permisos');

function vistaPermitida(req) {
  const opciones = validarVistaPacientes(req.query);
  if (!opciones.soloPublico && !autorizado(req,'pacientes:contacto')) {
    throw httpError(403, 'La ficha completa requiere la cuenta de operación.');
  }
  return opciones;
}

function fichaAdministrativa(paciente, cuenta) {
  if (!cuenta || !Object.hasOwn(paciente, 'dni')) return paciente;
  const { grupo_sanguineo, alergias, ...ficha } = paciente;
  return ficha;
}

function verificarCamposAdministrativos(req, payload) {
  if (!req.cuentaClinica) return;
  if (payload.id_sede_registro !== undefined) exigirSede(req.cuentaClinica, payload.id_sede_registro);
  if (payload.alergias != null || payload.grupo_sanguineo != null) {
    throw httpError(403, 'La cuenta de recepción solo puede editar los datos administrativos.');
  }
  delete payload.alergias;
  delete payload.grupo_sanguineo;
}

/**
 * GET /api/pacientes?vista=publica|completa
 *   publica  -> solo el fragmento paciente_publico (sin datos sensibles)
 *   completa -> reconstrucción vertical (JOIN de ambos fragmentos)
 * Siguen funcionando los alias antiguos ?solo=publico y ?tipo=publico.
 */
async function listarPacientes(req, res) {
  const { soloPublico } = vistaPermitida(req);
  const cuenta = req.cuentaClinica;
  const pacientes = await pacienteService.listarPacientes(soloPublico, { ...validarFiltrosPacientes(req.query), idSede: cuenta?.id_sede });
  res.status(200).json(pacientes.map((paciente) => fichaAdministrativa(paciente, cuenta)));
}

/**
 * GET /api/pacientes/:id?vista=publica|completa
 */
async function obtenerPacientePorId(req, res) {
  const { soloPublico } = vistaPermitida(req);
  const paciente = await pacienteService.obtenerPacientePorId(req.params.id, { soloPublico });
  exigirSede(req.cuentaClinica, paciente.id_sede_registro);
  res.status(200).json(fichaAdministrativa(paciente, req.cuentaClinica));
}

/**
 * POST /api/pacientes
 */
async function crearPaciente(req, res) {
  const payloadSanitizado = validarPacientePayload(req.body, false);
  verificarCamposAdministrativos(req, payloadSanitizado);
  const resultado = await pacienteService.registrarPaciente(payloadSanitizado);
  res.status(201).json(resultado);
}

function consultaDniDisponible(req) {
  return req.cuentaClinica?.rol === 'recepcion' && process.env.NEXO_DNI_DEMO === 'true';
}

function consultarDni(req, res) {
  if (!consultaDniDisponible(req)) throw httpError(404, 'La consulta de DNI de demostración no está habilitada.');
  const { dni } = req.body || {};
  if (!esDniValido(dni)) {
    throw httpError(400, 'Ingresa exactamente 8 dígitos para consultar el DNI.');
  }
  const sugerencia = dni === '00000000' ? { nombres: 'Andrea', apellidos: 'Ríos Ejemplo' } : null;
  res.status(200).json({ sugerencia });
}

/**
 * PUT /api/pacientes/:id
 */
async function actualizarPaciente(req, res) {
  const id = req.params.id;
  const payloadSanitizado = validarPacientePayload(req.body, true);
  if (req.cuentaClinica) {
    if (payloadSanitizado.dni !== undefined) throw httpError(400, 'El DNI de una ficha registrada se conserva al editarla.');
    const paciente = await pacienteService.obtenerPacientePorId(id, { soloPublico: true });
    exigirSede(req.cuentaClinica, paciente.id_sede_registro);
    verificarCamposAdministrativos(req, payloadSanitizado);
  }
  const resultado = await pacienteService.actualizarPaciente(id, payloadSanitizado);
  res.status(200).json(resultado);
}

/**
 * DELETE /api/pacientes/:id
 */
async function eliminarPaciente(req, res) {
  const id = req.params.id;
  const resultado = await pacienteService.eliminarPaciente(id);
  res.status(200).json(resultado);
}

module.exports = {
  listarPacientes,
  obtenerPacientePorId,
  crearPaciente,
  consultaDniDisponible,
  consultarDni,
  actualizarPaciente,
  eliminarPaciente
};
