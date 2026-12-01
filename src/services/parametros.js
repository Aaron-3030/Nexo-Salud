const { httpError, validarId, esFechaReal, REGEX_CONTROL_MULTILINEA } = require('../middlewares/validators');

function texto(valor, etiqueta, max, requerido = false) {
  if (valor == null && !requerido) return null;
  if (typeof valor !== 'string' || Array.from(valor.trim()).length > max || (requerido && !valor.trim())) {
    throw httpError(400, `${etiqueta} debe tener ${requerido ? 'entre 1 y' : 'hasta'} ${max} caracteres.`);
  }
  if (REGEX_CONTROL_MULTILINEA.test(valor)) throw httpError(400, `${etiqueta} contiene caracteres no permitidos.`);
  return valor.trim() || null;
}

function idOpcional(valor, etiqueta) {
  return valor === undefined || valor === null || valor === '' ? null : validarId(valor, etiqueta);
}

function booleano(valor, etiqueta) {
  if (typeof valor !== 'boolean') throw httpError(400, `Selecciona el estado de ${etiqueta}.`);
  return valor;
}

function estadoFiltro(valor) {
  if (valor === undefined || valor === '') return null;
  if (valor !== 'true' && valor !== 'false') throw httpError(400, 'El filtro de estado no es válido.');
  return valor === 'true';
}

function fecha(valor, etiqueta) {
  const m = typeof valor === 'string' && /^(\d{4})-(\d{2})-(\d{2})$/.exec(valor);
  if (!m || Number(m[1]) < 1900 || !esFechaReal(Number(m[1]), Number(m[2]), Number(m[3]))) {
    throw httpError(400, `Selecciona una fecha válida para ${etiqueta}.`);
  }
  return valor;
}

module.exports = { texto, idOpcional, booleano, estadoFiltro, fecha };
