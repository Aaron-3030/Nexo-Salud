// =====================================================================
// BD-CLINICA · Capa de Middlewares
// Archivo: src/middlewares/validators.js
// Propósito: Validación y sanitización estrictas de los datos de entrada
//
// Reglas de diseño de esta versión:
//   1. Se validan TODOS los campos y se responde con todos los errores
//      juntos (400), no solo con el primero que se encuentre.
//   2. Los largos máximos coinciden con las columnas de la BD (sql/01 y
//      sql/03), así un texto demasiado largo se rechaza con un mensaje
//      claro en vez de provocar un error 500 de PostgreSQL.
//   3. En actualizaciones se distingue entre:
//        · campo AUSENTE  -> undefined  (no se toca el valor guardado)
//        · campo VACÍO    -> null       (el usuario quiere borrar el valor)
//        · campo con dato -> el dato validado
//      (Los repositorios usan esta diferencia desde la Capa 2.)
//   4. Las sedes válidas se leen de la BD (ver sedes-cache.js).
// =====================================================================

const { idsSedesValidas, descripcionSedes } = require('./sedes-cache');

// ── Constantes de dominio ──
const SEXOS_VALIDOS = ['M', 'F'];
const ESTADOS_CITA = ['PROGRAMADA', 'ATENDIDA', 'CANCELADA'];
const GRUPOS_SANGUINEOS = ['O+', 'O-', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-'];

// Largos máximos (en caracteres). Los de VARCHAR(n) salen de los scripts SQL;
// `alergias` es TEXT en la BD, el límite de 500 es una regla de la aplicación.
const LIMITES = {
  nombres: 80,
  apellidos: 80,
  telefono: 15,
  correo: 100,
  direccion: 150,
  alergias: 500,
  motivo: 150
};

const ID_MAXIMO = 2147483647; // Límite de INTEGER en PostgreSQL

const REGEX_DNI = /^[0-9]{8}$/;
const esDniValido = (valor) => typeof valor === 'string' && valor.length === 8 && REGEX_DNI.test(valor);
const REGEX_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// Empieza con letra; admite letras (con tildes), espacios, apóstrofe, punto y guion
const REGEX_NOMBRE = /^\p{L}[\p{L}\p{M}'’.\- ]*$/u;
const REGEX_TELEFONO = /^(?=(?:[^0-9]*[0-9]){6})\+?[0-9()\- ]+$/;
const REGEX_FECHA = /^(\d{4})-(\d{2})-(\d{2})$/;
const REGEX_FECHA_HORA = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?$/;
// Caracteres de control (incluye NUL, que PostgreSQL no admite en texto)
const REGEX_CONTROL = /[\u0000-\u001F\u007F]/;
// En campos multilínea se permiten tabulación y saltos de línea
const REGEX_CONTROL_MULTILINEA = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

// ─────────────────────────────────────────────────────────────────────
// Utilidades generales
// ─────────────────────────────────────────────────────────────────────

/**
 * Crea un Error operacional con código HTTP.
 * `expose = true` indica al manejador de errores que el mensaje es seguro
 * para mostrarlo al usuario. `detalles` es la lista de errores individuales.
 */
function httpError(status, message, detalles) {
  const err = new Error(message);
  err.status = status;
  err.expose = true;
  if (detalles) err.detalles = detalles;
  return err;
}

/**
 * Convierte a entero positivo seguro. Acepta números y cadenas numéricas
 * ("12"); rechaza "1e2", "12abc", true, objetos y valores fuera del rango
 * de INTEGER. Devuelve NaN si no es válido.
 */
function aEnteroPositivo(valor) {
  let n = NaN;
  if (typeof valor === 'number') {
    n = valor;
  } else if (typeof valor === 'string' && /^\d{1,10}$/.test(valor.trim())) {
    n = Number(valor.trim());
  }
  return Number.isInteger(n) && n > 0 && n <= ID_MAXIMO ? n : NaN;
}

/**
 * Valida que un valor sea un identificador numérico entero y positivo.
 * @returns {number}
 */
function validarId(valor, nombreCampo = 'ID') {
  const num = aEnteroPositivo(valor);
  if (Number.isNaN(num)) {
    throw httpError(400, `El ${nombreCampo} proporcionado no es un identificador válido (debe ser un número entero positivo).`);
  }
  return num;
}

/**
 * Middleware para validar parámetros de ruta (:id, :sedeId).
 */
function validarParamId(nombreParam, etiqueta = 'ID') {
  return (req, res, next) => {
    try {
      req.params[nombreParam] = validarId(req.params[nombreParam], etiqueta);
      next();
    } catch (err) {
      next(err);
    }
  };
}

/** Elimina espacios sobrantes de una cadena. */
function sanitizarString(valor) {
  return typeof valor === 'string' ? valor.trim() : valor;
}

/** Convierte cadenas vacías, undefined y null en null. */
function sanitizarNulo(valor) {
  if (valor === '' || valor === undefined || valor === null) return null;
  return typeof valor === 'string' ? valor.trim() : valor;
}

/**
 * Verifica que año/mes/día formen una fecha que existe en el calendario
 * (rechaza 30 de febrero, 31 de abril, etc.).
 */
function esFechaReal(anio, mes, dia) {
  const f = new Date(Date.UTC(anio, mes - 1, dia));
  return f.getUTCFullYear() === anio && f.getUTCMonth() === mes - 1 && f.getUTCDate() === dia;
}

/**
 * Fecha de hoy en Lima (zona horaria de la clínica) con formato AAAA-MM-DD.
 * Se usa Lima y no UTC para que de noche no "salte" al día siguiente.
 */
function hoyLima() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Lima' });
}

function esVacio(valor) {
  return valor === null || (typeof valor === 'string' && valor.trim() === '');
}

// ─────────────────────────────────────────────────────────────────────
// Lectores de campos (acumulan errores en ctx.errores)
// ─────────────────────────────────────────────────────────────────────

/**
 * Prepara el contexto de validación y verifica que el cuerpo sea un objeto JSON.
 */
function crearContexto(body, esActualizacion) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw httpError(400, 'El cuerpo de la solicitud debe ser un objeto JSON.');
  }
  return { body, esActualizacion, errores: [] };
}

/**
 * Lee un campo de texto.
 *
 * Devuelve:
 *   - undefined  -> campo ausente en una actualización (no modificar)
 *   - null       -> campo opcional vacío (guardar NULL / borrar el valor)
 *   - string     -> texto validado y limpio
 *
 * Opciones: requerido, max, regex, permitidos (lista, compara en mayúsculas),
 *           msgInvalido, multilinea, colapsar (junta espacios repetidos).
 */
function leerCampo(ctx, campo, etiqueta, opciones = {}) {
  const { requerido = false, max, regex, permitidos, msgInvalido, multilinea = false, colapsar = false, estricto = false } = opciones;
  const { body, esActualizacion, errores } = ctx;
  const crudo = body[campo];

  // Ausente
  if (crudo === undefined) {
    if (requerido && !esActualizacion) {
      errores.push(`Falta el campo obligatorio: ${campo}.`);
      return undefined;
    }
    return esActualizacion ? undefined : null;
  }

  // Vacío (null o solo espacios)
  if (esVacio(crudo)) {
    if (requerido) {
      errores.push(esActualizacion
        ? `El campo ${campo} no puede quedar vacío.`
        : `Falta el campo obligatorio: ${campo}.`);
      return undefined;
    }
    return null;
  }

  if (typeof crudo !== 'string') {
    errores.push(`${etiqueta} debe enviarse como texto.`);
    return undefined;
  }

  const patronControl = multilinea ? REGEX_CONTROL_MULTILINEA : REGEX_CONTROL;
  if (patronControl.test(crudo)) {
    errores.push(`${etiqueta} contiene caracteres no permitidos.`);
    return undefined;
  }

  let texto = estricto ? crudo : crudo.trim();
  if (colapsar) texto = texto.replace(/ +/g, ' ');

  // Array.from cuenta caracteres Unicode igual que PostgreSQL (un emoji = 1)
  if (max && Array.from(texto).length > max) {
    errores.push(`${etiqueta} no puede superar ${max} caracteres.`);
    return undefined;
  }

  if (permitidos) {
    const normalizado = texto.toUpperCase();
    if (!permitidos.includes(normalizado)) {
      errores.push(msgInvalido || `${etiqueta} no es válido. Valores permitidos: ${permitidos.join(', ')}.`);
      return undefined;
    }
    return normalizado;
  }

  if (regex && !regex.test(texto)) {
    errores.push(msgInvalido || `${etiqueta} tiene un formato inválido.`);
    return undefined;
  }

  return texto;
}

/**
 * Lee un identificador (id_paciente, id_medico...). Obligatorio al crear.
 */
function leerId(ctx, campo, etiqueta) {
  const { body, esActualizacion, errores } = ctx;
  const crudo = body[campo];

  if (crudo === undefined || esVacio(crudo)) {
    if (!esActualizacion) errores.push(`Falta el campo obligatorio: ${campo}.`);
    else if (crudo !== undefined) errores.push(`El campo ${campo} no puede quedar vacío.`);
    return undefined;
  }

  const n = aEnteroPositivo(crudo);
  if (Number.isNaN(n)) {
    errores.push(`El ${etiqueta} no es un identificador válido (debe ser un número entero positivo).`);
    return undefined;
  }
  return n;
}

/**
 * Lee una sede y la contrasta con el catálogo de sedes de la BD.
 */
function leerSede(ctx, campo, etiqueta) {
  const { body, esActualizacion, errores } = ctx;
  const crudo = body[campo];

  if (crudo === undefined || esVacio(crudo)) {
    if (!esActualizacion) errores.push(`Falta el campo obligatorio: ${campo}.`);
    else if (crudo !== undefined) errores.push(`El campo ${campo} no puede quedar vacío.`);
    return undefined;
  }

  const n = aEnteroPositivo(crudo);
  if (Number.isNaN(n) || !idsSedesValidas().includes(n)) {
    errores.push(`${etiqueta} no es válida. Sedes disponibles: ${descripcionSedes()}.`);
    return undefined;
  }
  return n;
}

/**
 * Lee la fecha de nacimiento: formato AAAA-MM-DD, fecha real, no futura
 * y no anterior a 1900.
 */
function leerFechaNacimiento(ctx) {
  const { body, esActualizacion, errores } = ctx;
  const crudo = body.fecha_nacimiento;

  if (crudo === undefined || esVacio(crudo)) {
    if (!esActualizacion) errores.push('Falta el campo obligatorio: fecha_nacimiento.');
    else if (crudo !== undefined) errores.push('El campo fecha_nacimiento no puede quedar vacío.');
    return undefined;
  }

  const texto = typeof crudo === 'string' ? crudo.trim() : '';
  const m = REGEX_FECHA.exec(texto);
  if (!m || !esFechaReal(Number(m[1]), Number(m[2]), Number(m[3]))) {
    errores.push('La fecha de nacimiento no es válida (formato AAAA-MM-DD y fecha existente).');
    return undefined;
  }
  if (texto > hoyLima()) {
    errores.push('La fecha de nacimiento no puede ser futura.');
    return undefined;
  }
  if (texto < '1900-01-01') {
    errores.push('La fecha de nacimiento no puede ser anterior a 1900.');
    return undefined;
  }
  return texto;
}

/**
 * Lee la fecha y hora de una cita. Acepta "AAAA-MM-DD HH:MM[:SS]" o con "T".
 * Devuelve siempre "AAAA-MM-DD HH:MM:SS" (formato que espera la BD).
 */
function leerFechaHora(ctx) {
  const { body, esActualizacion, errores } = ctx;
  const crudo = body.fecha_hora;

  if (crudo === undefined || esVacio(crudo)) {
    if (!esActualizacion) errores.push('Falta el campo obligatorio: fecha_hora.');
    else if (crudo !== undefined) errores.push('El campo fecha_hora no puede quedar vacío.');
    return undefined;
  }

  const m = typeof crudo === 'string' ? REGEX_FECHA_HORA.exec(crudo.trim()) : null;
  if (!m) {
    errores.push('La fecha y hora de la cita no tienen un formato válido (AAAA-MM-DD HH:MM).');
    return undefined;
  }

  const [anio, mes, dia, hora, min] = [m[1], m[2], m[3], m[4], m[5]].map(Number);
  const seg = m[6] === undefined ? 0 : Number(m[6]);

  const valida = esFechaReal(anio, mes, dia)
    && hora <= 23 && min <= 59 && seg <= 59
    && anio >= 2000 && anio <= 2100;

  if (!valida) {
    errores.push('La fecha y hora de la cita no son válidas (la fecha no existe o está fuera de rango).');
    return undefined;
  }

  return `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}:${m[6] === undefined ? '00' : m[6]}`;
}

/** Si hay errores acumulados, responde 400 con todos ellos. */
function lanzarSiHayErrores(ctx) {
  if (ctx.errores.length > 0) {
    throw httpError(400, ctx.errores.join(' '), ctx.errores);
  }
}

// ─────────────────────────────────────────────────────────────────────
// Validadores de payload
// ─────────────────────────────────────────────────────────────────────

/**
 * Valida los datos de un paciente (fragmentos paciente_publico y paciente_sensible).
 *
 * @param {object}  body            Cuerpo de la petición.
 * @param {boolean} esActualizacion true en PUT: los campos ausentes devuelven undefined.
 * @returns {object} Payload sanitizado.
 */
function validarPacientePayload(body, esActualizacion = false) {
  const ctx = crearContexto(body, esActualizacion);

  const payload = {
    nombres: leerCampo(ctx, 'nombres', 'Los nombres', {
      requerido: true, max: LIMITES.nombres, regex: REGEX_NOMBRE, colapsar: true,
      msgInvalido: 'Los nombres solo pueden contener letras, espacios, apóstrofes, puntos y guiones.'
    }),
    apellidos: leerCampo(ctx, 'apellidos', 'Los apellidos', {
      requerido: true, max: LIMITES.apellidos, regex: REGEX_NOMBRE, colapsar: true,
      msgInvalido: 'Los apellidos solo pueden contener letras, espacios, apóstrofes, puntos y guiones.'
    }),
    fecha_nacimiento: leerFechaNacimiento(ctx),
    sexo: leerCampo(ctx, 'sexo', 'El sexo', {
      requerido: true, permitidos: SEXOS_VALIDOS,
      msgInvalido: `El sexo debe ser 'M' (Masculino) o 'F' (Femenino).`
    }),
    id_sede_registro: leerSede(ctx, 'id_sede_registro', 'La sede de registro'),
    dni: leerCampo(ctx, 'dni', 'El DNI', {
      requerido: true, regex: REGEX_DNI, estricto: true,
      msgInvalido: 'El DNI debe tener exactamente 8 dígitos numéricos.'
    }),
    telefono: leerCampo(ctx, 'telefono', 'El teléfono', {
      max: LIMITES.telefono, regex: REGEX_TELEFONO,
      msgInvalido: 'Ingresa un teléfono con al menos 6 dígitos. Puedes usar espacios, guiones, paréntesis y un + al inicio.'
    }),
    correo: leerCampo(ctx, 'correo', 'El correo electrónico', {
      max: LIMITES.correo, regex: REGEX_EMAIL,
      msgInvalido: 'El formato del correo electrónico es inválido.'
    }),
    direccion: leerCampo(ctx, 'direccion', 'La dirección', { max: LIMITES.direccion }),
    grupo_sanguineo: leerCampo(ctx, 'grupo_sanguineo', 'El grupo sanguíneo', {
      permitidos: GRUPOS_SANGUINEOS,
      msgInvalido: `Grupo sanguíneo no permitido. Válidos: ${GRUPOS_SANGUINEOS.join(', ')}.`
    }),
    alergias: leerCampo(ctx, 'alergias', 'Las alergias', { max: LIMITES.alergias, multilinea: true })
  };

  lanzarSiHayErrores(ctx);
  return payload;
}

/**
 * Valida los datos de una cita (fragmentos cita_ica, cita_lima, cita_arequipa).
 *
 * Nota: esta capa solo valida el formato. Las reglas de negocio (por ejemplo,
 * "no agendar en el pasado" o las transiciones de estado) se aplican en los
 * servicios (Capa 3).
 */
function validarCitaPayload(body, esActualizacion = false) {
  const ctx = crearContexto(body, esActualizacion);

  const payload = {
    id_paciente: leerId(ctx, 'id_paciente', 'ID de paciente'),
    id_medico: leerId(ctx, 'id_medico', 'ID de médico'),
    id_sede: leerSede(ctx, 'id_sede', 'La sede de la cita'),
    fecha_hora: leerFechaHora(ctx),
    motivo: leerCampo(ctx, 'motivo', 'El motivo', { requerido: true, max: LIMITES.motivo }),
    estado: leerCampo(ctx, 'estado', 'El estado', {
      permitidos: ESTADOS_CITA,
      msgInvalido: `Estado no permitido. Debe ser: ${ESTADOS_CITA.join(', ')}.`
    })
  };

  // `estado` no es obligatorio: al crear, null/ausente significa "PROGRAMADA";
  // en una actualización, ausente significa "no cambiar".
  if (!esActualizacion && (payload.estado === null || payload.estado === undefined)) {
    payload.estado = 'PROGRAMADA';
  }
  // La columna estado es NOT NULL: en una actualización no se puede "borrar".
  if (esActualizacion && payload.estado === null) {
    ctx.errores.push('El campo estado no puede quedar vacío.');
  }

  lanzarSiHayErrores(ctx);
  return payload;
}

// ─────────────────────────────────────────────────────────────────────
// Validadores de parámetros de consulta (query string) de las peticiones GET
// ─────────────────────────────────────────────────────────────────────

/**
 * Lee un parámetro de la URL. Devuelve undefined si no viene o viene vacío
 * (?estado=). Si viene repetido (?estado=A&estado=B) o como objeto (?a[b]=1)
 * se registra un error: cada parámetro admite un único valor de texto.
 */
function leerParametro(query, nombre, errores) {
  const valor = query[nombre];
  if (valor === undefined || valor === '') return undefined;
  if (typeof valor !== 'string') {
    errores.push(`El parámetro ${nombre} debe enviarse una sola vez y como texto.`);
    return undefined;
  }
  const limpio = valor.trim();
  return limpio === '' ? undefined : limpio;
}

/**
 * Lee un parámetro que identifica una sede y lo contrasta con el catálogo
 * de sedes de la BD. Requiere que el catálogo esté cargado
 * (ver asegurarCatalogo en sedes-cache.js).
 */
function leerSedeDeConsulta(query, nombre, errores) {
  const texto = leerParametro(query, nombre, errores);
  if (texto === undefined) return undefined;
  const n = aEnteroPositivo(texto);
  if (Number.isNaN(n) || !idsSedesValidas().includes(n)) {
    errores.push(`El parámetro ${nombre} no es válido. Sedes disponibles: ${descripcionSedes()}.`);
    return undefined;
  }
  return n;
}

function leerLimite(query, errores) {
  const limite = leerParametro(query, 'limit', errores);
  const limit = limite !== undefined && /^\d{1,4}$/.test(limite) ? Number(limite) : undefined;
  if (limite !== undefined && !(limit >= 1 && limit <= 1000)) {
    errores.push('El parámetro limit debe ser un número entero entre 1 y 1000.');
  }
  return limit;
}

function leerCursorCitas(query, errores) {
  const cursor = leerParametro(query, 'antes_de', errores);
  if (cursor === undefined) return undefined;
  const partes = /^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2})(\.\d{1,6})?\|(\d{1,10})$/.exec(cursor);
  if (partes) {
    const [, fecha, fraccion = '', id] = partes;
    const ctx = crearContexto({ fecha_hora: fecha }, false);
    const fechaHora = leerFechaHora(ctx);
    const idCita = aEnteroPositivo(id);
    if (fechaHora && idCita) return { fechaHora: fechaHora + fraccion, idCita };
  }
  errores.push('El parámetro antes_de debe tener la fecha y el identificador de una cita.');
  return undefined;
}

function validarFiltrosPacientes(query = {}) {
  const errores = [];
  const q = leerParametro(query, 'q', errores);
  if (q !== undefined && (Array.from(q).length > 161 || REGEX_CONTROL.test(q))) {
    errores.push('La búsqueda admite hasta 161 caracteres de texto.');
  }
  const limit = leerLimite(query, errores);
  const cursor = leerParametro(query, 'despues_de', errores);
  const despuesDe = cursor === undefined ? undefined : aEnteroPositivo(cursor);
  if (cursor !== undefined && !despuesDe) errores.push('El parámetro despues_de debe ser un identificador de paciente válido.');
  if (cursor !== undefined && limit === undefined) errores.push('Envía limit para usar el parámetro despues_de.');
  if (errores.length > 0) throw httpError(400, errores.join(' '), errores);
  return { q, limit, despuesDe };
}

/**
 * Valida los filtros de GET /api/citas y su paginación.
 * Todos son opcionales. Los parámetros desconocidos se ignoran.
 * @returns {{ idSede?: number, estado?: string, limit?: number }}
 */
function validarFiltrosCitas(query = {}) {
  const errores = [];
  const idSede = leerSedeDeConsulta(query, 'id_sede', errores);

  let estado = leerParametro(query, 'estado', errores);
  if (estado !== undefined) {
    estado = estado.toUpperCase();
    if (!ESTADOS_CITA.includes(estado)) {
      errores.push(`El parámetro estado no es válido. Valores permitidos: ${ESTADOS_CITA.join(', ')}.`);
      estado = undefined;
    }
  }

  const limit = leerLimite(query, errores);
  const antesDe = leerCursorCitas(query, errores);
  if (antesDe && limit === undefined) errores.push('Envía limit para usar el parámetro antes_de.');
  if (errores.length > 0) throw httpError(400, errores.join(' '), errores);
  return { idSede, estado, limit, ...(antesDe ? { antesDe } : {}) };
}

/**
 * Valida el parámetro `sede` de GET /api/medicos?sede=ID.
 * @returns {number|undefined}
 */
function validarSedeDeMedicos(query = {}) {
  const errores = [];
  const idSede = leerSedeDeConsulta(query, 'sede', errores);
  if (errores.length > 0) throw httpError(400, errores.join(' '), errores);
  return idSede;
}

/**
 * Determina qué fragmento de pacientes debe leerse.
 *   ?vista=publica  -> solo paciente_publico (sin DNI, contacto ni salud)
 *   ?vista=completa -> reconstrucción vertical (JOIN de ambos fragmentos)
 * Si no se indica nada se devuelve la vista PÚBLICA (mínimo privilegio): los datos
 * confidenciales solo se entregan cuando el cliente los pide de forma explícita.
 * Por compatibilidad se siguen aceptando ?solo=publico y ?tipo=publico.
 * @returns {{ soloPublico: boolean }}
 */
function validarVistaPacientes(query = {}) {
  const errores = [];
  const vista = leerParametro(query, 'vista', errores);
  leerParametro(query, 'solo', errores); // alias antiguos: se aceptan, pero la vista pública ya es la predeterminada
  leerParametro(query, 'tipo', errores);

  let soloPublico = true; // sin parámetros: vista pública (solo cambia con vista=completa)

  if (vista !== undefined) {
    const v = vista.toLowerCase();
    if (v !== 'publica' && v !== 'completa') {
      errores.push("El parámetro vista no es válido. Valores permitidos: publica, completa.");
    } else {
      soloPublico = v === 'publica'; // el parámetro explícito manda sobre los alias antiguos
    }
  }

  if (errores.length > 0) throw httpError(400, errores.join(' '), errores);
  return { soloPublico };
}

module.exports = {
  validarId,
  validarParamId,
  sanitizarString,
  sanitizarNulo,
  validarPacientePayload,
  validarCitaPayload,
  validarFiltrosPacientes,
  validarFiltrosCitas,
  validarSedeDeMedicos,
  validarVistaPacientes,
  httpError,
  hoyLima,
  esFechaReal,
  esDniValido,
  REGEX_NOMBRE,
  REGEX_TELEFONO,
  REGEX_EMAIL,
  REGEX_CONTROL_MULTILINEA,
  LIMITES,
  SEXOS_VALIDOS,
  ESTADOS_CITA,
  GRUPOS_SANGUINEOS
};
