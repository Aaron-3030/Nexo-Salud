// =====================================================================
// BD-CLINICA · Capa de Enrutamiento
// Archivo: src/routes/medico.routes.js
// =====================================================================

const { Router } = require('express');
const medicoController = require('../controllers/medico.controller');
const { wrapAsync } = require('../middlewares/error-handler');
const { validarParamId } = require('../middlewares/validators');

const router = Router();

// GET /api/medicos/:sedeId (ambigua: parecía pedir "el médico :id") se retiró; se usa ?sede=ID
router.get('/', wrapAsync(medicoController.listarMedicos)); // admite ?sede=ID
router.get('/sede/:sedeId', validarParamId('sedeId', 'ID de sede'), wrapAsync(medicoController.listarMedicosPorSede));
router.get('/detalle/:id', validarParamId('id', 'ID de médico'), wrapAsync(medicoController.obtenerMedicoPorId));

module.exports = router;
