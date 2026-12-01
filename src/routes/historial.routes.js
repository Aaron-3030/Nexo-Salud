const { Router } = require('express');
const { wrapAsync } = require('../middlewares/error-handler');
const { validarParamId } = require('../middlewares/validators');
const { requiere } = require('../middlewares/permisos');
const c = require('../controllers/historial.controller');

const router = Router();
router.use(requiere('historial'));
router.get('/pacientes', wrapAsync(c.pacientes));
router.get('/', wrapAsync(c.listar));
router.get('/:id', validarParamId('id', 'Atención'), wrapAsync(c.obtener));
router.post('/', wrapAsync(c.registrar));
router.put('/:id', validarParamId('id', 'Atención'), wrapAsync(c.corregir));

module.exports = router;
