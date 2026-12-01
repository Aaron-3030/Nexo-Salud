// Cliente HTTP (public/js/api.js) y catálogo de sedes del frontend (public/js/sedes.js).
const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { crearEntorno, respuesta, Element } = require('../helpers/frontend');

describe('API.url', () => {
  const { API } = crearEntorno();
  it('omite los parámetros vacíos y codifica los valores', () => {
    assert.equal(API.url('/citas', { id_sede: 2, estado: '', limit: undefined, q: 'a b&c' }), '/citas?id_sede=2&q=a%20b%26c');
    assert.equal(API.url('/citas', {}), '/citas'); assert.equal(API.url('/citas'), '/citas');
    assert.equal(API.url('/pacientes/1', { vista: 'completa' }), '/pacientes/1?vista=completa');
  });
});

describe('API.get', () => {
  it('devuelve los datos y usa la ruta /api', async () => {
    const e = crearEntorno(async () => respuesta(200, [{ id: 1 }]));
    assert.deepEqual(await e.API.get('/citas'), [{ id: 1 }]);
    assert.equal(e.peticiones[0].url, '/api/citas'); assert.equal(e.peticiones[0].opciones.method, 'GET');
  });
  it('une los GET idénticos simultáneos en UNA petición y da a cada llamador su propia copia', async () => {
    const e = crearEntorno(async () => respuesta(200, [{ motivo: 'Control' }, { motivo: 'Dolor' }]));
    const [a, b, c] = await Promise.all([e.API.get('/citas'), e.API.get('/citas'), e.API.get('/citas')]);
    assert.equal(e.peticiones.length, 1);
    a[0].motivo = 'MODIFICADO'; a.pop();
    assert.equal(b.length, 2); assert.equal(b[0].motivo, 'Control'); assert.notEqual(b, c);
  });
  it('dos GET consecutivos (no simultáneos) consultan dos veces: no hay datos viejos', async () => {
    const e = crearEntorno(async () => respuesta(200, []));
    await e.API.get('/citas'); await e.API.get('/citas');
    assert.equal(e.peticiones.length, 2);
  });
  it('rutas distintas no se mezclan', async () => {
    const e = crearEntorno(async (url) => respuesta(200, { url }));
    const [a, b] = await Promise.all([e.API.get('/citas'), e.API.get('/pacientes')]);
    assert.equal(a.url, '/api/citas'); assert.equal(b.url, '/api/pacientes'); assert.equal(e.peticiones.length, 2);
  });
});

describe('API · errores', () => {
  it('error del servidor: conserva status, data, mensaje y la lista `detalles`', async () => {
    const e = crearEntorno(async () => respuesta(400, { success: false, error: 'Datos inválidos', detalles: ['a', 'b'] }));
    await assert.rejects(() => e.API.get('/citas'), (error) => error.status === 400 && error.message === 'Datos inválidos' && error.detalles.length === 2 && error.data.success === false);
  });
  it('respuesta HTML de un proxy (502): mensaje claro sin volcar el HTML', async () => {
    const e = crearEntorno(async () => respuesta(502, '<html>Bad Gateway</html>', { json: false }));
    await assert.rejects(() => e.API.get('/citas'), (error) => error.status === 502 && /no está disponible/.test(error.message) && !/html/i.test(error.message));
  });
  it('un 200 cuyo cuerpo no es JSON se trata como error (no como éxito)', async () => {
    const e = crearEntorno(async () => respuesta(200, '<html>hola</html>', { json: false }));
    await assert.rejects(() => e.API.get('/citas'), /no se pudo interpretar/);
  });
  it('sin conexión con el servidor: status 0 y mensaje comprensible', async () => {
    const e = crearEntorno(async () => { throw new TypeError('Failed to fetch'); });
    await assert.rejects(() => e.API.get('/citas'), (error) => error.status === 0 && /No se pudo conectar con el servidor/.test(error.message));
  });
  it('una petición que no responde se corta con el tiempo máximo (20 s)', async () => {
    const e = crearEntorno((url, opciones) => new Promise((_, rechazar) => {
      opciones.signal.addEventListener('abort', () => rechazar(Object.assign(new Error('abortada'), { name: 'AbortError' })));
    }));
    const espera = e.API.get('/colgada');
    await new Promise((r) => setImmediate(r));
    assert.equal(e.temporizadores[0].ms, 20000);
    e.temporizadores[0].funcion();                       // se cumple el tiempo máximo
    await assert.rejects(() => espera, (error) => error.status === 0 && /tardó demasiado/.test(error.message));
  });
  it('API.fallos() cuenta las peticiones fallidas', async () => {
    const e = crearEntorno(async (url) => (url.includes('mala') ? respuesta(404, { error: 'no' }) : respuesta(200, [])));
    await e.API.get('/buena'); assert.equal(e.API.fallos(), 0);
    await e.API.get('/mala').catch(() => {}); await e.API.get('/mala').catch(() => {});
    assert.equal(e.API.fallos(), 2);
  });
});

describe('API · escritura', () => {
  it('POST/PUT envían JSON y combinan los encabezados; DELETE no lleva cuerpo', async () => {
    const e = crearEntorno(async () => respuesta(200, { ok: true }));
    await e.API.post('/pacientes', { nombres: 'Ana' }); await e.API.put('/pacientes/1', { nombres: 'Luz' }); await e.API.delete('/pacientes/1');
    const [post, put, del] = e.peticiones.map((p) => p.opciones);
    assert.equal(post.method, 'POST'); assert.equal(post.body, '{"nombres":"Ana"}'); assert.equal(post.headers['Content-Type'], 'application/json');
    assert.equal(put.method, 'PUT'); assert.equal(del.method, 'DELETE'); assert.equal(del.body, undefined);
  });
});

describe('Sedes (catálogo del frontend)', () => {
  const SEDES = [{ id_sede: 1, nombre: 'Sede Ica', region: 'Ica' }, { id_sede: 2, nombre: 'Sede Lima', region: 'Lima' }, { id_sede: 5, nombre: 'Sede Ñuñoa', region: 'Ñuñoa Sur' }];

  it('carga una vez, comparte la consulta y ofrece nombres', async () => {
    const e = crearEntorno(async () => respuesta(200, SEDES));
    await Promise.all([e.Sedes.cargar(), e.Sedes.cargar()]);
    assert.equal(e.peticiones.length, 1);
    assert.equal(e.Sedes.nombre(2), 'Sede Lima'); assert.equal(e.Sedes.corto(2), 'Lima'); assert.equal(e.Sedes.nombre(99), ''); assert.equal(e.Sedes.todas().length, 3);
    await e.Sedes.cargar(true); assert.equal(e.peticiones.length, 2, 'forzar vuelve a consultar');
  });
  it('si la carga falla se puede reintentar', async () => {
    let falla = true;
    const e = crearEntorno(async () => (falla ? respuesta(503, { error: 'caída' }) : respuesta(200, SEDES)));
    await assert.rejects(() => e.Sedes.cargar());
    falla = false; await e.Sedes.cargar();
    assert.equal(e.Sedes.todas().length, 3);
  });
  it('el nombre del fragmento sigue la convención de sql/03 y quita tildes', async () => {
    const e = crearEntorno(async () => respuesta(200, SEDES));
    await e.Sedes.cargar();
    assert.equal(e.Sedes.fragmento(SEDES[0]), 'cita_ica'); assert.equal(e.Sedes.fragmento(SEDES[2]), 'cita_nunoa_sur');
  });
  it('aplicar() rellena selectores y cabecera, y avisa a los módulos suscritos', async () => {
    const e = crearEntorno(async () => respuesta(200, SEDES));
    const select = (valor) => new Element({ value: valor, options: [], replaceChildren(...ops) { this.options = ops; } });
    e.elementos['paciente-sede'] = select('2'); e.elementos['cita-sede'] = select('1'); e.elementos['topbar-sedes'] = new Element({ textContent: '' });
    let avisos = 0; e.Sedes.alAplicar((lista) => { avisos = lista.length; });
    await e.Sedes.cargar(); e.Sedes.aplicar();
    assert.deepEqual(e.elementos['paciente-sede'].options.map((o) => o.textContent), ['Sede Ica', 'Sede Lima', 'Sede Ñuñoa']);
    assert.deepEqual(e.elementos['cita-sede'].options.map((o) => o.textContent), ['Sede Ica', 'Sede Lima', 'Sede Ñuñoa']);
    assert.equal(e.elementos['paciente-sede'].value, '2', 'conserva la selección');
    assert.equal(e.elementos['topbar-sedes'].textContent, 'Ica, Lima y Ñuñoa Sur'); assert.equal(avisos, 3);
  });
  it('sin catálogo, aplicar() no toca la pantalla (se conservan los valores del HTML)', () => {
    const e = crearEntorno();
    e.elementos['paciente-sede'] = new Element({ value: '1', options: ['original'], replaceChildren() { this.options = []; } });
    e.Sedes.aplicar();
    assert.deepEqual(e.elementos['paciente-sede'].options, ['original']);
  });
});
