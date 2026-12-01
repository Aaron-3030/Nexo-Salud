const { Router } = require('express');
const { wrapAsync } = require('../middlewares/error-handler');
const { requiere } = require('../middlewares/permisos');
const c = require('../controllers/actividad.controller');

const router = Router();
router.use(requiere('actividad'));
router.get('/', wrapAsync(c.listar));
router.get('/responsables', wrapAsync(c.responsables));
router.get('/:id', wrapAsync(c.obtener));
module.exports = router;
