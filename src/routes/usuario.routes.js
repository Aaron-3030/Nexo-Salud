const { Router } = require('express');
const { wrapAsync } = require('../middlewares/error-handler');
const { validarParamId } = require('../middlewares/validators');
const { requiere } = require('../middlewares/permisos');
const controller = require('../controllers/usuario.controller');

const router = Router();
const admin = requiere('usuarios');
const id = validarParamId('id', 'Usuario');

router.put('/mi-clave', wrapAsync(controller.cambiarPropia));
router.get('/', admin, wrapAsync(controller.listar));
router.post('/', admin, wrapAsync(controller.crear));
router.put('/:id', admin, id, wrapAsync(controller.editar));
router.put('/:id/clave', admin, id, wrapAsync(controller.restablecer));

module.exports = router;
