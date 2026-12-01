// =====================================================================
// BD-CLINICA · Capa de Middlewares
// Archivo: src/middlewares/error-handler.js
// Propósito: Manejador centralizado de errores. Traduce los errores de
//            PostgreSQL (SQLSTATE), de red y de formato a respuestas HTTP
//            con el código y el mensaje que corresponden.
//
// Orden de evaluación:
//   1. Errores del parser JSON de Express (JSON mal formado, cuerpo grande)
//   2. Errores operacionales propios (httpError: 400, 404, 409...)
//   3. Errores de PostgreSQL con código SQLSTATE conocido
//   4. Errores de conexión con la base de datos (503)
//   5. Cualquier otro error -> 500 con mensaje genérico
//
// Referencia SQLSTATE: https://www.postgresql.org/docs/current/errcodes-appendix.html
// =====================================================================

// ── Detección de fallos de conexión (Neon puede tardar al "despertar") ──
const CODIGOS_RED = new Set(['ECONNREFUSED', 'ENOTFOUND', 'ETIMEDOUT', 'ECONNRESET', 'EAI_AGAIN', 'EPIPE']);
const SQLSTATE_NO_DISPONIBLE = new Set(['57P01', '57P02', '57P03', '53300', '53400']);
const MENSAJES_RED = /timeout exceeded when trying to connect|connection terminated|connection timeout|server closed the connection/i;

function esErrorDeConexion(err) {
  const codigo = typeof err.code === 'string' ? err.code : '';
  return CODIGOS_RED.has(codigo)
    || SQLSTATE_NO_DISPONIBLE.has(codigo)
    || /^08[0-9A-Z]{3}$/.test(codigo) // Clase 08: excepciones de conexión
    || MENSAJES_RED.test(err.message || '');
}

// ── 23505 · Violación de unicidad ──
// Los nombres de restricción son los de sql/03_fragmentos.sql.
function describirUnicidad(err) {
  const restriccion = err.constraint || '';
  let detalle;
  if (/dni/i.test(restriccion)) {
    detalle = 'ya existe un paciente registrado con ese DNI.';
  } else if (/medico_hora/i.test(restriccion)) {
    detalle = 'el médico ya tiene una cita activa en ese horario.';
  } else if (/pkey$/i.test(restriccion)) {
    detalle = 'el identificador ya existe (clave primaria duplicada).';
  } else {
    detalle = 'ya existe un registro con esos datos.';
  }
  return { status: 409, error: `Conflicto de unicidad: ${detalle}` };
}

// ── 23503 · Violación de clave foránea ──
function describirClaveForanea(err) {
  const restriccion = err.constraint || '';
  const detalle = err.detail || '';

  // Se intentó borrar un registro que otros registros todavía referencian
  const bloqueaBorrado = /still referenced/i.test(detalle)
    || (err.table === 'paciente_publico' && /^cita_.*_id_paciente_fkey$/.test(restriccion));
  if (bloqueaBorrado) {
    return {
      status: 409,
      error: 'Operación no permitida por integridad referencial: el registro tiene citas asociadas y no puede eliminarse.'
    };
  }

  // Se intentó guardar una referencia a algo que no existe
  if (/medico_sede/.test(restriccion)) {
    return { status: 400, error: 'El médico indicado no existe o no pertenece a la sede de la cita.' };
  }
  if (/id_paciente_fkey$/.test(restriccion)) {
    return { status: 400, error: 'El paciente indicado no existe.' };
  }
  if (/id_sede/.test(restriccion)) {
    return { status: 400, error: 'La sede indicada no existe.' };
  }
  return { status: 400, error: 'La operación hace referencia a un registro que no existe.' };
}

// ── 23514 · Violación de CHECK (criterio de fragmentación o reglas de dominio) ──
function describirCheck(err) {
  const restriccion = err.constraint || '';
  let mensaje = 'Los datos no cumplen las reglas definidas en la base de datos.';
  if (restriccion === 'ck_nexo_cita_horario') {
    mensaje = 'Elige un horario disponible dentro del horario de atención.';
  } else if (restriccion === 'ck_nexo_medico_disponible') {
    mensaje = 'Ese profesional o su especialidad no están disponibles para nuevas citas.';
  } else if (/^ck_cita_.*_sede$/.test(restriccion)) {
    mensaje = 'La cita no cumple el criterio de fragmentación horizontal: la sede no corresponde a este fragmento.';
  } else if (/estado/.test(restriccion)) {
    mensaje = 'Estado de cita no permitido.';
  } else if (/dni/.test(restriccion)) {
    mensaje = 'El DNI debe tener exactamente 8 dígitos numéricos.';
  } else if (/_gs$/.test(restriccion)) {
    mensaje = 'Grupo sanguíneo no permitido.';
  } else if (/sexo/.test(restriccion)) {
    mensaje = `El sexo debe ser 'M' o 'F'.`;
  }
  return { status: 400, error: mensaje };
}

// ── Tabla de códigos SQLSTATE -> respuesta ──
// `describir` recibe el error y devuelve { status, error }.
const ERRORES_PG = {
  // Clase 23 · Violación de restricciones de integridad
  '23505': { tipo: 'DatabaseConstraintError', describir: describirUnicidad },
  '23503': { tipo: 'DatabaseConstraintError', describir: describirClaveForanea },
  '23514': { tipo: 'DatabaseConstraintError', describir: describirCheck },
  '23502': { tipo: 'DatabaseConstraintError', describir: () => ({ status: 400, error: 'Falta un valor obligatorio requerido por la base de datos.' }) },
  '23P01': { tipo: 'DatabaseConstraintError', describir: () => ({ status: 409, error: 'El horario se superpone con otro registro. Elige un horario disponible.' }) },

  // Clase 22 · Datos inválidos (el cliente envió algo que la BD no puede almacenar)
  '22001': { tipo: 'DatabaseDataError', describir: () => ({ status: 400, error: 'Uno de los textos enviados supera la longitud máxima permitida.' }) },
  '22003': { tipo: 'DatabaseDataError', describir: () => ({ status: 400, error: 'Un valor numérico está fuera del rango permitido.' }) },
  '22007': { tipo: 'DatabaseDataError', describir: () => ({ status: 400, error: 'El formato de fecha u hora proporcionado no es válido.' }) },
  '22008': { tipo: 'DatabaseDataError', describir: () => ({ status: 400, error: 'La fecha u hora no existe o está fuera de rango (por ejemplo, 30 de febrero).' }) },
  '22021': { tipo: 'DatabaseDataError', describir: () => ({ status: 400, error: 'El texto contiene caracteres no permitidos.' }) },
  '22P02': { tipo: 'DatabaseDataError', describir: () => ({ status: 400, error: 'Formato de dato inválido para el tipo esperado.' }) },

  // Clase 40 · Conflictos de concurrencia (conviene reintentar)
  '40001': { tipo: 'DatabaseConcurrencyError', describir: () => ({ status: 409, error: 'Conflicto de concurrencia. Intenta la operación nuevamente.' }) },
  '40P01': { tipo: 'DatabaseConcurrencyError', describir: () => ({ status: 409, error: 'Conflicto de concurrencia (deadlock). Intenta la operación nuevamente.' }) }
};

/**
 * Arma y envía la respuesta de error con formato estándar.
 */
function responder(res, status, cuerpo) {
  return res.status(status).json({
    success: false,
    status: status >= 500 ? 'error' : 'fail',
    ...cuerpo
  });
}

/**
 * Registra el estado y el código sin volcar mensajes que puedan contener
 * datos de la solicitud o valores incluidos por PostgreSQL.
 */
function registrar(req, err, status) {
  const plantilla = req.route?.path || '(sin ruta)';
  const codigo = err.code || err.type || 'APP_ERR';
  const base = `[${req.method} ${plantilla}] HTTP ${status} · ${codigo}`;
  // 503 (BD inaccesible, catálogo no listo) es una condición esperada: se avisa sin volcar el stack
  if (status >= 500 && status !== 503) {
    console.error(`[ERROR] ${base}`);
  } else {
    console.warn(`[WARN] ${base}`);
  }
}

/**
 * Middleware central de captura y formateo de errores para Express.
 */
function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);

  // 1. Errores del parser de cuerpo (body-parser)
  if (err.type === 'entity.parse.failed') {
    registrar(req, err, 400);
    return responder(res, 400, { tipo: 'InvalidJson', error: 'El cuerpo de la solicitud no es un JSON válido.' });
  }
  if (err.type === 'entity.too.large') {
    registrar(req, err, 413);
    return responder(res, 413, { tipo: 'PayloadTooLarge', error: 'El cuerpo de la solicitud supera el tamaño máximo permitido (1 MB).' });
  }
  if (err.type === 'encoding.unsupported' || err.type === 'charset.unsupported') {
    registrar(req, err, 415);
    return responder(res, 415, { tipo: 'UnsupportedMediaType', error: 'La codificación de la solicitud no es compatible.' });
  }

  // 2. Error operacional propio con mensaje seguro para el usuario
  if (err.status && err.expose) {
    registrar(req, err, err.status);
    const cuerpo = { error: err.message };
    if (Array.isArray(err.detalles)) cuerpo.detalles = err.detalles;
    if (err.status === 503) res.set('Retry-After', '5');
    return responder(res, err.status, cuerpo);
  }

  // 3. Error de PostgreSQL con código SQLSTATE conocido
  const reglaPg = typeof err.code === 'string' ? ERRORES_PG[err.code] : undefined;
  if (reglaPg) {
    const { status, error } = reglaPg.describir(err);
    registrar(req, err, status);
    const cuerpo = { tipo: reglaPg.tipo, codigo_pg: err.code, error };
    if (err.constraint) cuerpo.restriccion = err.constraint;
    return responder(res, status, cuerpo);
  }

  // 4. Base de datos inaccesible o conexión caída
  if (esErrorDeConexion(err)) {
    registrar(req, err, 503);
    res.set('Retry-After', '5');
    return responder(res, 503, {
      tipo: 'DatabaseUnavailable',
      error: 'No se pudo conectar con la base de datos en la nube. Si Neon estaba inactivo, espera unos segundos e intenta de nuevo.'
    });
  }

  // 5. Error interno no controlado: mensaje genérico (el detalle queda solo en el log)
  registrar(req, err, 500);
  return responder(res, 500, {
    error: 'Error interno en el servidor. Revisa los registros de la consola.'
  });
}

/**
 * Wrapper para controladores asíncronos que captura excepciones y las delega a next(err).
 */
function wrapAsync(fn) {
  return (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

/**
 * Middleware para rutas de la API no encontradas (404).
 * La ruta se limpia antes de mostrarla: no se devuelve texto arbitrario del cliente.
 */
function notFoundHandler(req, res) {
  const ruta = String(req.originalUrl).split('?')[0].replace(/[^A-Za-z0-9/_\-.%]/g, '?').slice(0, 120);
  responder(res, 404, {
    error: `La ruta solicitada [${req.method} ${ruta}] no existe en la API.`
  });
}

module.exports = {
  errorHandler,
  wrapAsync,
  notFoundHandler
};
