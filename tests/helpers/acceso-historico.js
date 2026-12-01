const { randomBytes } = require('node:crypto');
const { verificarEscritura } = require('../../src/middlewares/control-acceso');
const { httpError } = require('../../src/middlewares/validators');

// Fixture del contrato anterior. No se importa desde el servidor real y no utiliza .env.
function accesoHistorico() {
  const claves = { operador:randomBytes(24).toString('base64url'), consulta:randomBytes(24).toString('base64url') };
  const permisos = {
    consulta: ['pacientes','citas:leer','academico'],
    operador: ['pacientes','pacientes:contacto','pacientes:eliminar','citas:leer','citas:motivo',
      'citas:gestionar','citas:eliminar','academico','demo:ejecutar']
  };
  const sesiones = new Map();
  const cookie = 'clinica_sesion';
  const tokenActual = (req)=>/(?:^|;\s*)clinica_sesion=([A-Za-z0-9_-]+)/.exec(req.get('Cookie') || '')?.[1];
  const opciones = {path:'/',httpOnly:true,sameSite:'strict'};
  return {
    claveDe: (rol)=>claves[rol],
    cargarSesion(req,_res,next) {
      req.rolClinica = sesiones.get(tokenActual(req));
      if (req.rolClinica) req.permisosClinica = permisos[req.rolClinica];
      next();
    },
    exigirAcceso(req,res,next) {
      if (!req.rolClinica) return next(httpError(401,'Inicia sesión para continuar.'));
      if (['GET','HEAD','OPTIONS'].includes(req.method)) return next();
      if (req.rolClinica!=='operador') return next(httpError(403,'La sesión es de solo lectura.'));
      return verificarEscritura(req,res,next);
    },
    iniciar(req,res,next) {
      const {usuario,clave}=req.body || {};
      if (!Object.hasOwn(claves,usuario) || claves[usuario]!==clave) return next(httpError(401,'Usuario o contraseña incorrectos.'));
      sesiones.delete(tokenActual(req));
      const token=randomBytes(32).toString('base64url');
      sesiones.set(token,usuario);
      res.cookie(cookie,token,opciones).json({rol:usuario});
    },
    cerrar(req,res) {
      sesiones.delete(tokenActual(req));
      res.clearCookie(cookie,opciones).json({ok:true});
    }
  };
}

module.exports = { accesoHistorico };
