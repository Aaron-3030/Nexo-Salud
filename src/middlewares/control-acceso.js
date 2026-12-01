const { createHash, randomBytes } = require('node:crypto');
const { httpError } = require('./validators');
const { conActor } = require('../config/database');
const usuarios = require('../repositories/usuario.repository');
const { comprobarClave } = require('../services/credenciales');

const LECTURAS = new Set(['GET', 'HEAD', 'OPTIONS']);
const COOKIE = 'clinica_sesion';
const DURACION_MS = 8 * 60 * 60 * 1000;
const VENTANA_MS = 15 * 60 * 1000;
const resumen = (valor) => createHash('sha256').update(valor).digest();

function leerToken(req) {
  const cookies = req.get('Cookie') || '';
  return /(?:^|;\s*)clinica_sesion=([A-Za-z0-9_-]{43})(?:;|$)/.exec(cookies)?.[1];
}

function verificarEscritura(req, res, next) {
  const sitio = req.get('Sec-Fetch-Site');
  if (sitio && sitio !== 'same-origin') {
    return next(httpError(403, 'Abre la aplicación para realizar esta operación.'));
  }
  if (req.method !== 'DELETE' && !req.is('application/json')) {
    return next(httpError(415, 'Envía la solicitud con el formato application/json.'));
  }
  return next();
}

function crearControlAcceso(entorno = process.env) {
  const intentos = new Map();
  const opcionesCookie = (req) => ({
    path: '/', httpOnly: true, sameSite: 'strict',
    secure: req.secure || entorno.NODE_ENV === 'production'
  });

  async function cargarSesion(req, _res, next) {
    const token = leerToken(req);
    if (!token) return next();
    const cuenta = await usuarios.recuperarSesion(resumen(token).toString('hex'));
    if (!cuenta) return next();
    req.rolClinica = cuenta.rol;
    req.cuentaClinica = cuenta;
    return conActor(cuenta.id_usuario, next);
  }

  function exigirAcceso(req, _res, next) {
    if (!req.cuentaClinica) return next(httpError(401, 'Inicia sesión para continuar.'));
    if (LECTURAS.has(req.method)) return next();
    return verificarEscritura(req, _res, next);
  }

  async function iniciar(req, res, next) {
    const { usuario, clave } = req.body || {};
    if (typeof usuario !== 'string' || typeof clave !== 'string' || usuario.length > 32 || clave.length > 1024) {
      return next(httpError(400, 'Completa el usuario y la contraseña.'));
    }
    const ahora = Date.now();
    const origen = req.ip;
    for (const [ip, intento] of intentos) {
      if (intento.vence <= ahora) intentos.delete(ip);
    }
    const acceso = intentos.get(origen) || { cantidad: 0, vence: ahora + VENTANA_MS };
    if (acceso.cantidad >= 20 || (!intentos.has(origen) && intentos.size >= 5000)) {
      res.set('Retry-After', String(Math.max(1, Math.ceil((acceso.vence - ahora) / 1000))));
      return next(httpError(429, 'Hubo demasiados intentos. Espera unos minutos y vuelve a intentar.'));
    }
    acceso.cantidad += 1;
    intentos.set(origen, acceso);

    const nombre = usuario.trim().toLowerCase();
    const cuenta = await usuarios.autenticar(nombre);
    const valida = await comprobarClave(clave, cuenta?.clave_hash);
    if (!valida || !cuenta?.acceso_activo) return next(httpError(401, 'Usuario o contraseña incorrectos.'));
    intentos.delete(origen);

    const token = randomBytes(32).toString('base64url');
    const anterior = leerToken(req);
    if (anterior) await usuarios.retirarSesion(resumen(anterior).toString('hex'));
    await usuarios.guardarSesion(resumen(token).toString('hex'), cuenta, new Date(ahora + DURACION_MS));
    res.cookie(COOKIE, token, { ...opcionesCookie(req), maxAge: DURACION_MS });
    return res.json({ rol: cuenta.rol });
  }

  async function cerrar(req, res) {
    const token = leerToken(req);
    if (token) await usuarios.retirarSesion(resumen(token).toString('hex'));
    res.clearCookie(COOKIE, opcionesCookie(req));
    res.json({ ok: true });
  }

  return { cargarSesion, exigirAcceso, iniciar, cerrar };
}

module.exports = { crearControlAcceso, verificarEscritura };
