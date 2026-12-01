// =====================================================================
// BD-CLINICA · Capa de Enrutamiento
// Archivo: src/routes/cita.routes.js
// =====================================================================

const { Router } = require('express');
const citaController = require('../controllers/cita.controller');
const { wrapAsync } = require('../middlewares/error-handler');
const { validarParamId } = require('../middlewares/validators');
const { requiere } = require('../middlewares/permisos');

const router = Router();
const leer = requiere('citas:leer');
const gestionar = requiere('citas:gestionar');

router.get('/', leer, wrapAsync(citaController.listarCitas));
router.get('/:id', leer, validarParamId('id', 'ID de cita'), wrapAsync(citaController.obtenerCitaPorId));
router.post('/', gestionar, wrapAsync(citaController.crearCita));
router.put('/:id', gestionar, validarParamId('id', 'ID de cita'), wrapAsync(citaController.actualizarCita));
router.delete('/:id', requiere('citas:eliminar'), validarParamId('id', 'ID de cita'), wrapAsync(citaController.eliminarCita));

module.exports = router;
