// =====================================================================
// BD-CLINICA · Capa de Enrutamiento
// Archivo: src/routes/paciente.routes.js
// =====================================================================

const { Router } = require('express');
const pacienteController = require('../controllers/paciente.controller');
const { wrapAsync } = require('../middlewares/error-handler');
const { validarParamId } = require('../middlewares/validators');
const { requiere } = require('../middlewares/permisos');

const router = Router();
router.use(requiere('pacientes'));

router.get('/', wrapAsync(pacienteController.listarPacientes));
router.get('/:id', validarParamId('id', 'ID de paciente'), wrapAsync(pacienteController.obtenerPacientePorId));
router.post('/consultar-dni', pacienteController.consultarDni);
router.post('/', wrapAsync(pacienteController.crearPaciente));
router.put('/:id', validarParamId('id', 'ID de paciente'), wrapAsync(pacienteController.actualizarPaciente));
router.delete('/:id', requiere('pacientes:eliminar'), validarParamId('id', 'ID de paciente'), wrapAsync(pacienteController.eliminarPaciente));

module.exports = router;
