const repo = require('../repositories/usuario.repository');
const { obtenerPorId } = require('../repositories/medico.repository');
const { crearHash, comprobarClave } = require('./credenciales');
const { httpError, validarId } = require('../middlewares/validators');
const { ROLES } = require('../middlewares/permisos');

function validarClave(clave) {
  if (typeof clave !== 'string' || clave.length < 12 || clave.length > 128) {
    throw httpError(400, 'Usa una contraseña de 12 a 128 caracteres.');
  }
  return clave;
}

function validarIdentidad(datos) {
  const nombre = typeof datos.nombre === 'string' ? datos.nombre.trim() : '';
  const usuario = typeof datos.usuario === 'string' ? datos.usuario.trim().toLowerCase() : '';
  if (!nombre || nombre.length > 100 || !/^[a-z0-9][a-z0-9._-]{2,31}$/.test(usuario)) {
    throw httpError(400, 'Ingresa un nombre y un usuario de 3 a 32 caracteres. El usuario admite letras, números, puntos, guiones y guiones bajos.');
  }
  return { usuario, nombre };
}

async function asignacion(datos) {
  const { rol } = datos;
  if (typeof rol !== 'string' || !Object.hasOwn(ROLES, rol)) throw httpError(400, 'Selecciona un rol válido.');
  const requiereSede = rol === 'recepcion' || rol === 'medico';
  const id_sede = requiereSede ? validarId(datos.id_sede, 'Sede') : null;
  const id_medico = rol === 'medico' ? validarId(datos.id_medico, 'Médico') : null;
  if (id_medico) {
    const medico = await obtenerPorId(id_medico);
    if (!medico || medico.id_sede !== id_sede) throw httpError(400, 'El médico debe pertenecer a la sede elegida.');
    if (datos.activo !== false && !medico.activo) throw httpError(400, 'Selecciona un profesional activo.');
  }
  return { rol, id_sede, id_medico };
}

async function listar(query) {
  const { q, rol, activo, desde } = query;
  if ((q !== undefined && (typeof q !== 'string' || q.length > 100))
    || (rol !== undefined && (typeof rol !== 'string' || !Object.hasOwn(ROLES, rol)))
    || (activo !== undefined && !['true', 'false'].includes(activo))) {
    throw httpError(400, 'Revisa los filtros de usuarios.');
  }
  const filas = await repo.listar({
    q: q?.trim() || null, rol: rol || null, activo: activo === undefined ? null : activo === 'true',
    desde: desde === undefined ? 0 : validarId(desde, 'Página')
  });
  return { filas: filas.slice(0, 50), siguiente: filas.length > 50 ? filas[49].id_usuario : null };
}

async function crear(datos = {}) {
  const identidad = validarIdentidad(datos);
  const rol = await asignacion(datos);
  const claveHash = await crearHash(validarClave(datos.clave));
  return repo.crear({ ...identidad, ...rol, claveHash });
}

async function editar(id, datos = {}, actor) {
  const nombre = typeof datos.nombre === 'string' ? datos.nombre.trim() : '';
  if (!nombre || nombre.length > 100 || typeof datos.activo !== 'boolean') {
    throw httpError(400, 'Ingresa el nombre y el estado de la cuenta.');
  }
  const rol = await asignacion(datos);
  if (actor.id_usuario === id && (rol.rol !== actor.rol || !datos.activo)) {
    throw httpError(409, 'Pide a otro administrador que cambie tu rol o desactive tu cuenta.');
  }
  const resultado = await repo.editar(id, { nombre, activo: datos.activo, ...rol });
  if (resultado.ultimoAdministrador) throw httpError(409, 'El sistema debe conservar al menos un administrador activo.');
  if (!resultado.cuenta) throw httpError(404, 'No se encontró la cuenta.');
  return resultado.cuenta;
}

async function cambiarClavePropia(cuenta, datos = {}) {
  const clave = validarClave(datos.nueva);
  if (typeof datos.actual !== 'string' || datos.actual.length > 128) throw httpError(400, 'Ingresa tu contraseña actual.');
  const vigente = await repo.autenticar(cuenta.usuario);
  if (!vigente?.acceso_activo || !await comprobarClave(datos.actual, vigente.clave_hash)) {
    throw httpError(400, 'La contraseña actual es incorrecta.');
  }
  const hash = await crearHash(clave);
  if (!await repo.cambiarClave(cuenta.id_usuario, hash, vigente.version_sesion)) {
    throw httpError(409, 'La cuenta cambió mientras guardabas. Vuelve a iniciar sesión.');
  }
}

async function restablecerClave(id, datos = {}) {
  const hash = await crearHash(validarClave(datos.nueva));
  if (!await repo.cambiarClave(id, hash, null)) throw httpError(404, 'No se encontró una cuenta activa.');
}

module.exports = { listar, crear, editar, cambiarClavePropia, restablecerClave, validarClave, validarIdentidad };
