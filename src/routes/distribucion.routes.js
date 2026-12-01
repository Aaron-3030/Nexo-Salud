// =====================================================================
// BD-CLINICA · Capa de Enrutamiento
// Archivo: src/routes/distribucion.routes.js
// =====================================================================

const { Router } = require('express');
const distController = require('../controllers/distribucion.controller');
const { wrapAsync } = require('../middlewares/error-handler');
const { requiere } = require('../middlewares/permisos');

const router = Router();
router.use(requiere('academico'));

router.get('/', wrapAsync(distController.obtenerDistribucion));
router.get('/verificacion', wrapAsync(distController.obtenerVerificacion));
router.post('/simulacion-rollback', requiere('demo:ejecutar'), wrapAsync(distController.simularRollback));

module.exports = router;
