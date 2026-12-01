// =====================================================================
// BD-CLINICA · Capa de Middlewares
// Archivo: src/middlewares/sedes-cache.js
// Propósito: Catálogo de sedes válidas leído desde la base de datos
//            (tabla sede) y guardado en memoria con vigencia limitada.
//
// Por qué existe: antes las sedes válidas estaban escritas a mano como
// [1, 2, 3] en el código. Si se agregaba una sede en la BD, había que
// modificar el backend. Ahora la fuente de verdad es la tabla `sede`.
//
// Cómo funciona:
//   1. El middleware `asegurarSedes` se ejecuta antes de las rutas que
//      escriben (POST, PUT, PATCH) y se asegura de que el catálogo esté
//      cargado y vigente (5 minutos).
//   2. Los validadores (síncronos) consultan `idsSedesValidas()`.
//   3. Si la BD no responde pero ya hay un catálogo en memoria, se sigue
//      usando el último conocido (no se bloquea el sistema por un fallo
//      momentáneo de red).
// =====================================================================

const VIGENCIA_MS = 5 * 60 * 1000;
const METODOS_DE_ESCRITURA = new Set(['POST', 'PUT', 'PATCH']);

let sedes = null;     // [{ id_sede: Number, nombre: String }] o null si aún no se cargó
let cargadoEn = 0;    // Marca de tiempo de la última carga exitosa
let pendiente = null; // Promesa de carga en curso (evita consultas simultáneas duplicadas)

/**
 * Crea un error operacional 503 (no depende de validators.js para evitar
 * una importación circular).
 */
function errorCatalogoNoDisponible() {
  const err = new Error('El catálogo de sedes aún no está disponible. Intenta nuevamente en unos segundos.');
  err.status = 503;
  err.expose = true;
  return err;
}

/**
 * Devuelve los ids de sede válidos (síncrono).
 * @throws {Error} 503 si el catálogo todavía no se ha cargado.
 */
function idsSedesValidas() {
  if (!sedes) throw errorCatalogoNoDisponible();
  return sedes.map(s => s.id_sede);
}

/**
 * Texto legible para mensajes de error. Ej: "1 (Sede Ica), 2 (Sede Lima)".
 */
function descripcionSedes() {
  return sedes ? sedes.map(s => `${s.id_sede} (${s.nombre})`).join(', ') : '';
}

/**
 * Consulta la tabla sede y actualiza el catálogo en memoria.
 * El repositorio se importa aquí (y no al inicio del archivo) para que los
 * validadores puedan probarse sin necesidad de conexión a la base de datos.
 */
function cargarSedes() {
  if (pendiente) return pendiente;

  pendiente = (async () => {
    const sedeRepo = require('../repositories/sede.repository');
    const filas = await sedeRepo.obtenerTodas();
    sedes = filas.map(f => ({ id_sede: Number(f.id_sede), nombre: f.nombre }));
    cargadoEn = Date.now();
    return sedes;
  })().finally(() => {
    pendiente = null;
  });

  return pendiente;
}

/**
 * Garantiza un catálogo vigente. Si la recarga falla y existe uno anterior,
 * lo reutiliza; si nunca se cargó, propaga el error de conexión.
 */
async function asegurarCatalogo() {
  const vigente = sedes && (Date.now() - cargadoEn) < VIGENCIA_MS;
  if (vigente) return sedes;

  try {
    return await cargarSedes();
  } catch (error) {
    if (sedes) {
      console.warn(`[SEDES] No se pudo refrescar el catálogo (${error.message}). Se usa el último conocido.`);
      return sedes;
    }
    throw error;
  }
}

/**
 * Middleware Express: solo actúa en peticiones que escriben datos.
 */
function asegurarSedes(req, res, next) {
  if (!METODOS_DE_ESCRITURA.has(req.method)) return next();
  asegurarCatalogo().then(() => next(), next);
}

/**
 * Carga inicial al arrancar el servidor. Nunca lanza: si falla, el
 * middleware lo reintentará en la primera petición de escritura.
 */
async function precargarSedes() {
  try {
    await cargarSedes();
  } catch (error) {
    console.warn(`[SEDES] Precarga omitida: ${error.message}`);
  }
}

/**
 * Solo para pruebas automatizadas: fija el catálogo sin consultar la BD.
 * @param {Array<{id_sede:number, nombre:string}>} lista
 */
function establecerSedes(lista) {
  sedes = lista.map(s => ({ id_sede: Number(s.id_sede), nombre: s.nombre }));
  cargadoEn = Date.now();
}

/**
 * Solo para pruebas automatizadas: vacía el catálogo.
 */
function invalidarSedes() {
  sedes = null;
  cargadoEn = 0;
}

module.exports = {
  asegurarCatalogo,
  asegurarSedes,
  precargarSedes,
  idsSedesValidas,
  descripcionSedes,
  establecerSedes,
  invalidarSedes
};
