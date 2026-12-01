// =====================================================================
// BD-CLINICA · Pruebas · Servidor de pruebas con base en memoria
// Archivo: tests/helpers/app.js
// =====================================================================

const path = require('path');
const memoria = require('./memoria');

memoria.instalar(); // debe ejecutarse ANTES de cargar src/app
process.env.CLINICA_DEMO_ROLLBACK = 'false';

const RAIZ = path.join(__dirname, '..', '..');
const { crearAplicacion } = require(path.join(RAIZ, 'src/app.js'));
const { accesoHistorico } = require('./acceso-historico');
const sedesCache = require(path.join(RAIZ, 'src/middlewares/sedes-cache.js'));

/**
 * Levanta la aplicación real en un puerto libre, con datos iniciales nuevos.
 * @returns {Promise<{ url: string, llamar: Function, cerrar: Function, datos: object, bd: object }>}
 */
async function iniciar() {
  memoria.reiniciar();
  memoria.baseDeDatos.caida = false;
  sedesCache.invalidarSedes();
  const acceso=accesoHistorico();
  const app=crearAplicacion(acceso);

  const servidor = await new Promise((resolver) => {
    const s = app.listen(0, '127.0.0.1', () => resolver(s));
  });
  const url = `http://127.0.0.1:${servidor.address().port}`;
  const cookies = {};

  /**
   * Hace una petición y devuelve { status, cuerpo, cabeceras }.
   * `cuerpo` se envía como JSON; usa `crudo` para mandar texto tal cual.
   */
  async function llamar(metodo, ruta, cuerpo, { crudo, rol = 'operador', cabeceras } = {}) {
    const respuesta = await fetch(url + ruta, {
      method: metodo,
      redirect: 'manual',
      headers: {
        'Content-Type': 'application/json',
        ...(rol && cookies[rol] ? { Cookie: cookies[rol] } : {}),
        ...cabeceras
      },
      body: crudo !== undefined ? crudo : (cuerpo === undefined ? undefined : JSON.stringify(cuerpo))
    });
    const texto = await respuesta.text();
    let json = null;
    try { json = texto ? JSON.parse(texto) : null; } catch (e) { json = texto; }
    return { status: respuesta.status, cuerpo: json, texto, cabeceras: respuesta.headers };
  }

  async function autenticar(usuario) {
    return llamar('POST', '/api/acceso/iniciar', { usuario, clave: acceso.claveDe(usuario) }, { rol: null });
  }

  for (const rol of ['operador', 'consulta']) {
    const resultado = await autenticar(rol);
    if (resultado.status !== 200) throw new Error('No se pudo iniciar la sesión de prueba.');
    cookies[rol] = resultado.cabeceras.get('set-cookie').split(';')[0];
  }

  return {
    url,
    llamar,
    autenticar,
    datos: memoria.datos,
    bd: memoria.baseDeDatos,
    fechaFutura: memoria.fechaFutura,
    cerrar: () => new Promise((resolver) => servidor.close(resolver))
  };
}

module.exports = { iniciar, memoria };
