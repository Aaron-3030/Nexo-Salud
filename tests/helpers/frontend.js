// =====================================================================
// BD-CLINICA · Pruebas · Entorno mínimo para ejecutar el frontend en Node
// Archivo: tests/helpers/frontend.js
//
// Carga api.js, ui.js y sedes.js (los mismos archivos que usa el navegador) dentro
// de un contexto aislado (node:vm) con un "document" y un "fetch" simulados.
// =====================================================================

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const PUBLICO = path.join(__dirname, '..', '..', 'public', 'js');

class Element {
  constructor(propiedades = {}) { Object.assign(this, propiedades); }
  closest(selector) { return this.coincide && this.coincide(selector) ? this : (this.padre ? this.padre.closest(selector) : null); }
}

/** Respuesta falsa de fetch. */
function respuesta(status, cuerpo, { json = true } = {}) {
  const texto = cuerpo === undefined ? '' : (json ? JSON.stringify(cuerpo) : String(cuerpo));
  return { ok: status >= 200 && status < 300, status, text: async () => texto };
}

/**
 * Crea un contexto con UI, API y Sedes cargados.
 * `manejador(url, opciones)` decide qué responde fetch (devuelve una respuesta o lanza).
 */
function crearEntorno(manejador = async () => respuesta(200, [])) {
  const peticiones = [];
  const temporizadores = [];
  const elementos = {};

  const document = {
    addEventListener() {},
    getElementById: (id) => elementos[id] || null,
    createElement: (etiqueta) => ({ etiqueta, value: '', textContent: '', options: [] }),
    contains: () => true,
    body: { style: {} }
  };

  const contexto = {
    console: { log() {}, warn() {}, error() {} },     // el frontend registra los fallos: aquí se silencian
    structuredClone, document, Element, AbortController, JSON, Promise, Date, String, Number, Array, Object, Map,
    fetch: async (url, opciones) => { peticiones.push({ url, opciones }); return manejador(url, opciones); },
    setTimeout: (funcion, ms) => { temporizadores.push({ funcion, ms }); return temporizadores.length; },
    clearTimeout: () => {}
  };
  vm.createContext(contexto);

  for (const archivo of ['api.js', 'ui.js', 'sedes.js']) {
    vm.runInContext(fs.readFileSync(path.join(PUBLICO, archivo), 'utf8'), contexto, { filename: archivo });
  }

  return {
    UI: vm.runInContext('UI', contexto),
    API: vm.runInContext('API', contexto),
    Sedes: vm.runInContext('Sedes', contexto),
    Element, peticiones, temporizadores, elementos, document, contexto
  };
}

module.exports = { crearEntorno, respuesta, Element, PUBLICO };
