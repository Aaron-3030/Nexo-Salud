// API completa con base de datos EN MEMORIA: rutas, validación, reglas de negocio y errores reales.
const { describe, it, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { iniciar, memoria } = require('../helpers/app');

let api;
before(async () => { api = await iniciar(); });
after(async () => { await api.cerrar(); });
beforeEach(() => { memoria.reiniciar(); memoria.baseDeDatos.caida = false; });

const claves = (o) => Object.keys(o).sort().join(',');
const paciente = (extra = {}) => ({ nombres: 'Pedro', apellidos: 'Navarro', fecha_nacimiento: '1995-04-04', sexo: 'M', id_sede_registro: 1, dni: '45454545', ...extra });
const cita = (extra = {}) => ({ id_paciente: 1, id_medico: 3, id_sede: 1, fecha_hora: memoria.fechaFutura(40, '09:00:00'), motivo: 'Control', ...extra });

describe('salud y cabeceras de seguridad', () => {
  it('/health responde OK con la BD conectada', async () => {
    const r = await api.llamar('GET', '/health');
    assert.equal(r.status, 200); assert.equal(r.cuerpo.status, 'OK'); assert.equal(r.cuerpo.base_de_datos, 'conectada');
    assert.equal(r.cabeceras.get('cache-control'), 'no-store');
  });
  it('/health responde 503 DEGRADADO sin filtrar el error si la BD cae', async () => {
    memoria.baseDeDatos.caida = true;
    const r = await api.llamar('GET', '/health');
    assert.equal(r.status, 503); assert.equal(r.cuerpo.status, 'DEGRADADO'); assert.doesNotMatch(JSON.stringify(r.cuerpo), /ECONNREFUSED/);
  });
  it('todas las respuestas llevan la Content-Security-Policy sin scripts en línea', async () => {
    for (const ruta of ['/', '/api/sedes', '/health']) {
      const csp = (await api.llamar('GET', ruta)).cabeceras.get('content-security-policy');
      assert.match(csp, /script-src 'self'/, ruta); assert.match(csp, /frame-ancestors 'none'/, ruta); assert.doesNotMatch(csp, /script-src[^;]*unsafe-inline/, ruta);
    }
  });
  it('mantiene X-Frame-Options y nosniff, no usa X-XSS-Protection y no cachea /api', async () => {
    const r = await api.llamar('GET', '/api/sedes');
    assert.equal(r.cabeceras.get('x-frame-options'), 'DENY'); assert.equal(r.cabeceras.get('x-content-type-options'), 'nosniff');
    assert.equal(r.cabeceras.get('x-xss-protection'), null); assert.equal(r.cabeceras.get('cache-control'), 'no-store');
  });
  it('el frontend se sirve sin manejadores de eventos en línea', async () => {
    const { status, texto: html } = await api.llamar('GET', '/');
    assert.equal(status, 200);
    assert.doesNotMatch(html, /\son(click|change|input|submit)=/i);
  });
});

describe('acceso a la clínica', () => {
  it('abre la página de inicio de sesión y deja disponible /health', async () => {
    const inicio = await api.llamar('GET', '/', undefined, { rol: null });
    assert.equal(inicio.status, 302);
    assert.equal(inicio.cabeceras.get('location'), '/login');
    const formulario = await api.llamar('GET', '/login', undefined, { rol: null });
    assert.equal(formulario.status, 200);
    assert.match(formulario.texto, /Iniciar sesión/);
    const privada = await api.llamar('GET', '/api/pacientes', undefined, { rol: null });
    assert.equal(privada.status, 401);
    assert.equal(privada.cabeceras.get('www-authenticate'), null);
    assert.equal((await api.llamar('GET', '/health', undefined, { rol: null })).status, 200);
    assert.equal((await api.llamar('GET', '/api/sedes', undefined, { rol: null, cabeceras: { Authorization: 'Basic ZmFsc286ZmFsc28=' } })).status, 401);
  });

  it('cierra la sesión en el servidor y permite iniciar con otra cuenta', async () => {
    const opciones = (cookie) => ({ rol: null, cabeceras: { Cookie: cookie } });
    const operacion = await api.autenticar('operador');
    const cabecera = operacion.cabeceras.get('set-cookie');
    assert.match(cabecera, /HttpOnly/i);
    assert.match(cabecera, /SameSite=Strict/i);
    const cookieAnterior = cabecera.split(';')[0];
    assert.equal((await api.llamar('GET', '/api/acceso', undefined, opciones(cookieAnterior))).cuerpo.rol, 'operador');
    const cierre = await api.llamar('POST', '/api/acceso/cerrar', {}, opciones(cookieAnterior));
    assert.equal(cierre.status, 200);
    assert.match(cierre.cabeceras.get('set-cookie'), /^clinica_sesion=;/);
    assert.equal((await api.llamar('GET', '/api/acceso', undefined, opciones(cookieAnterior))).status, 401);
    const consulta = await api.autenticar('consulta');
    const cookieNueva = consulta.cabeceras.get('set-cookie').split(';')[0];
    assert.notEqual(cookieNueva, cookieAnterior);
    assert.equal((await api.llamar('GET', '/api/acceso', undefined, opciones(cookieNueva))).cuerpo.rol, 'consulta');
    assert.equal((await api.llamar('POST', '/api/acceso/cerrar', {}, opciones(cookieNueva))).status, 200);
  });

  it('muestra un error de credenciales sin crear sesión y rechaza inicios desde otro origen', async () => {
    const r = await api.llamar('POST', '/api/acceso/iniciar', { usuario: 'consulta', clave: 'incorrecta' }, { rol: null });
    assert.equal(r.status, 401);
    assert.equal(r.cabeceras.get('set-cookie'), null);
    assert.match(r.cuerpo.error, /incorrectos/);
    const ajeno = await api.llamar('POST', '/api/acceso/iniciar', {}, { rol: null, cabeceras: { 'Sec-Fetch-Site': 'cross-site' } });
    assert.equal(ajeno.status, 403);
  });

  it('la cuenta de consulta lee la filiación básica y la agenda sin motivos', async () => {
    const opciones = { rol: 'consulta' };
    const leer = (ruta) => api.llamar('GET', ruta, undefined, opciones);
    assert.deepEqual((await leer('/api/acceso')).cuerpo, { rol: 'consulta', demo_rollback: false });
    assert.ok(!(await leer('/api/pacientes')).cuerpo.some((p) => 'dni' in p));
    assert.equal((await leer('/api/pacientes/1')).cuerpo.dni, undefined);
    assert.equal((await leer('/api/pacientes?vista=completa')).status, 403);
    assert.equal((await leer('/api/pacientes/1?vista=COMPLETA')).status, 403);
    const citas = await leer('/api/citas');
    assert.ok(citas.cuerpo.length > 0);
    assert.ok(citas.cuerpo.every((c) => c.motivo === null));
    assert.equal((await leer('/api/citas/1')).cuerpo.motivo, null);
    assert.equal((await api.llamar('POST', '/api/pacientes', paciente(), opciones)).status, 403);
    assert.equal((await api.llamar('DELETE', '/api/citas/1', undefined, opciones)).status, 403);
  });

  it('la cuenta de operación navega y escribe con JSON desde el mismo origen', async () => {
    const acceso = await api.llamar('GET', '/api/acceso');
    assert.deepEqual(acceso.cuerpo, { rol: 'operador', demo_rollback: false });
    assert.equal((await api.llamar('GET', '/api/pacientes/1?vista=completa')).cuerpo.dni, '10000001');
    assert.equal((await api.llamar('POST', '/api/pacientes', paciente(), { cabeceras: { 'Sec-Fetch-Site': 'cross-site' } })).status, 403);
    assert.equal((await api.llamar('POST', '/api/pacientes', paciente(), { cabeceras: { 'Content-Type': 'text/plain' } })).status, 415);
    assert.equal((await api.llamar('POST', '/api/pacientes', paciente(), { cabeceras: { 'Sec-Fetch-Site': 'same-origin' } })).status, 201);
  });

  it('la demostración requiere habilitación y revierte sus propios registros', async () => {
    const ruta = '/api/distribucion/simulacion-rollback';
    assert.equal((await api.llamar('POST', ruta, {})).status, 403);
    process.env.CLINICA_DEMO_ROLLBACK = 'true';
    try {
      assert.equal((await api.llamar('POST', ruta, {}, { rol: 'consulta' })).status, 403);
      const antes = { publicos: api.datos.publicos.length, sensibles: api.datos.sensibles.length };
      const r = await api.llamar('POST', ruta, {});
      assert.equal(r.status, 200);
      assert.deepEqual(r.cuerpo, { revertida: true, codigo_pg: '23505', registros_restantes: 0 });
      assert.deepEqual({ publicos: api.datos.publicos.length, sensibles: api.datos.sensibles.length }, antes);
    } finally {
      process.env.CLINICA_DEMO_ROLLBACK = 'false';
    }
  });
});

describe('paginación de los listados', () => {
  it('pagina pacientes por ID y reserva la búsqueda por DNI para la ficha completa', async () => {
    const segunda = await api.llamar('GET', '/api/pacientes?limit=2&despues_de=2');
    assert.equal(segunda.status, 200);
    assert.deepEqual(segunda.cuerpo.map((p) => p.id_paciente), [3, 4]);
    assert.deepEqual((await api.llamar('GET', '/api/pacientes?q=10000002')).cuerpo, []);
    assert.equal((await api.llamar('GET', '/api/pacientes?vista=completa&q=10000002')).cuerpo[0].id_paciente, 2);
    assert.equal((await api.llamar('GET', '/api/pacientes?despues_de=2')).status, 400);
  });

  it('pagina citas con los filtros activos y rechaza cursores inválidos', async () => {
    const ruta = '/api/citas?id_sede=1&estado=PROGRAMADA';
    const todas = (await api.llamar('GET', ruta)).cuerpo;
    const [primera] = (await api.llamar('GET', ruta + '&limit=1')).cuerpo;
    const cursor = encodeURIComponent(`${primera.fecha_hora}|${primera.id_cita}`);
    const siguiente = await api.llamar('GET', ruta + '&limit=1&antes_de=' + cursor);
    assert.deepEqual([primera, ...siguiente.cuerpo], todas);
    assert.equal((await api.llamar('GET', ruta + '&antes_de=' + cursor)).status, 400);
    assert.equal((await api.llamar('GET', ruta + '&limit=1&antes_de=fecha-inv%C3%A1lida')).status, 400);
  });
});

describe('sedes y médicos', () => {
  it('lista las sedes y devuelve una por id', async () => {
    const lista = await api.llamar('GET', '/api/sedes');
    assert.equal(lista.cuerpo.length, 3); assert.equal(claves(lista.cuerpo[0]), 'id_sede,nombre,region');
    assert.equal((await api.llamar('GET', '/api/sedes/2')).cuerpo.nombre, 'Sede Lima');
    assert.equal((await api.llamar('GET', '/api/sedes/99')).status, 404);
  });
  it('GET /api/medicos y ?sede=', async () => {
    const todos = await api.llamar('GET', '/api/medicos');
    assert.equal(todos.cuerpo.length, 9); assert.equal(claves(todos.cuerpo[0]), 'especialidad,id_medico,id_sede,nombre,sede_nombre');
    const ica = await api.llamar('GET', '/api/medicos?sede=1');
    assert.equal(ica.cuerpo.length, 3); assert.ok(ica.cuerpo.every((m) => m.id_sede === 1 && m.sede_nombre === 'Sede Ica'));
    assert.equal((await api.llamar('GET', '/api/medicos?sede=99')).status, 400);
    assert.equal((await api.llamar('GET', '/api/medicos?sede=abc')).status, 400);
  });
  it('médicos por sede y detalle', async () => {
    assert.equal((await api.llamar('GET', '/api/medicos/sede/2')).cuerpo.length, 3);
    assert.equal((await api.llamar('GET', '/api/medicos/sede/99')).status, 404);
    const d = await api.llamar('GET', '/api/medicos/detalle/4');
    assert.equal(claves(d.cuerpo), 'apellidos,especialidad,id_medico,id_sede,nombre,nombres,sede_nombre'); assert.equal(d.cuerpo.nombre, 'Iván Cruz');
    assert.equal((await api.llamar('GET', '/api/medicos/detalle/999')).status, 404);
  });
  it('la ruta ambigua /api/medicos/:sedeId fue retirada', async () => {
    assert.equal((await api.llamar('GET', '/api/medicos/1')).status, 404);
  });
});

describe('pacientes · lectura (vista pública por defecto)', () => {
  it('sin parámetros devuelve SOLO datos públicos', async () => {
    const r = await api.llamar('GET', '/api/pacientes');
    assert.equal(r.cuerpo.length, 8);
    assert.equal(claves(r.cuerpo[0]), 'apellidos,fecha_nacimiento,id_paciente,id_sede_registro,nombres,sede_nombre,sexo');
    assert.ok(r.cuerpo.every((p) => p.dni === undefined && p.telefono === undefined && p.alergias === undefined));
  });
  it('vista=completa reconstruye al paciente con sus datos confidenciales', async () => {
    const r = await api.llamar('GET', '/api/pacientes?vista=completa');
    assert.equal(claves(r.cuerpo[0]), 'alergias,apellidos,correo,direccion,dni,fecha_nacimiento,grupo_sanguineo,id_paciente,id_sede_registro,nombres,sede_nombre,sexo,telefono');
    assert.equal(r.cuerpo[0].dni, '10000001');
  });
  it('los alias antiguos ?solo=publico y ?tipo=publico equivalen a la vista pública', async () => {
    for (const q of ['solo=publico', 'tipo=publico']) assert.equal((await api.llamar('GET', `/api/pacientes?${q}`)).cuerpo[0].dni, undefined, q);
  });
  it('un parámetro vista inválido o repetido es un 400', async () => {
    assert.match((await api.llamar('GET', '/api/pacientes?vista=otra')).cuerpo.error, /publica, completa/);
    assert.equal((await api.llamar('GET', '/api/pacientes?vista=publica&vista=completa')).status, 400);
  });
  it('GET /api/pacientes/:id respeta la vista; 404 si no existe; 400 si el id es inválido', async () => {
    assert.equal((await api.llamar('GET', '/api/pacientes/1')).cuerpo.dni, undefined);
    assert.equal((await api.llamar('GET', '/api/pacientes/1?vista=completa')).cuerpo.dni, '10000001');
    assert.equal((await api.llamar('GET', '/api/pacientes/999')).status, 404);
    assert.equal((await api.llamar('GET', '/api/pacientes/999?vista=publica')).status, 404);
    assert.equal((await api.llamar('GET', '/api/pacientes/abc')).status, 400);
  });
});

describe('pacientes · escritura y transacciones', () => {
  it('POST crea el paciente en ambos fragmentos (201 con id)', async () => {
    const r = await api.llamar('POST', '/api/pacientes', paciente());
    assert.equal(r.status, 201); assert.equal(claves(r.cuerpo), 'id_paciente');
    const completo = await api.llamar('GET', `/api/pacientes/${r.cuerpo.id_paciente}?vista=completa`);
    assert.equal(completo.cuerpo.dni, '45454545'); assert.equal(completo.cuerpo.sede_nombre, 'Sede Ica');
  });
  it('un DNI duplicado devuelve 409 y revierte TODA la transacción (sin fila huérfana en el fragmento público)', async () => {
    const antes = (await api.llamar('GET', '/api/pacientes')).cuerpo.length;
    const r = await api.llamar('POST', '/api/pacientes', paciente({ nombres: 'Intruso', dni: '10000001' }));
    assert.equal(r.status, 409); assert.match(r.cuerpo.error, /Conflicto de unicidad: ya existe un paciente.*DNI/);
    assert.equal(r.cuerpo.codigo_pg, '23505'); assert.equal(r.cuerpo.restriccion, 'uq_paciente_sensible_dni');
    const despues = await api.llamar('GET', '/api/pacientes');
    assert.equal(despues.cuerpo.length, antes);
    assert.ok(!despues.cuerpo.some((p) => p.nombres === 'Intruso'));
    assert.equal((await api.llamar('GET', '/api/distribucion/verificacion')).cuerpo.vertical.paridad_exacta, true);
  });
  it('el ROLLBACK no devuelve los números de secuencia (el siguiente id salta, como en PostgreSQL)', async () => {
    await api.llamar('POST', '/api/pacientes', paciente({ dni: '10000001' }));       // falla y revierte
    const r = await api.llamar('POST', '/api/pacientes', paciente());
    assert.equal(r.cuerpo.id_paciente, 10, 'el id 9 se consumió en el intento fallido');
  });
  it('rechaza datos inválidos con 400 y la lista de errores', async () => {
    const r = await api.llamar('POST', '/api/pacientes', { nombres: '<img src=x onerror=1>', apellidos: '', fecha_nacimiento: 'x', sexo: 'Z', id_sede_registro: 99, dni: '1' });
    assert.equal(r.status, 400); assert.ok(r.cuerpo.detalles.length >= 5);
    assert.equal((await api.llamar('GET', '/api/pacientes')).cuerpo.length, 8, 'no se guardó nada');
  });
  it('rechaza un JSON mal formado y un cuerpo que no es un objeto', async () => {
    assert.equal((await api.llamar('POST', '/api/pacientes', undefined, { crudo: '{"nombres": ' })).cuerpo.tipo, 'InvalidJson');
    assert.equal((await api.llamar('POST', '/api/pacientes', [])).status, 400);
  });
  it('PUT parcial: solo cambia lo enviado', async () => {
    const r = await api.llamar('PUT', '/api/pacientes/1', { nombres: 'Ana María' });
    assert.equal(r.status, 200); assert.equal(claves(r.cuerpo), 'mensaje,ok');
    const p = (await api.llamar('GET', '/api/pacientes/1?vista=completa')).cuerpo;
    assert.equal(p.nombres, 'Ana María'); assert.equal(p.apellidos, 'Pérez'); assert.equal(p.telefono, '999111222'); assert.equal(p.alergias, 'Polen');
  });
  it('PUT con campos opcionales vacíos los BORRA', async () => {
    await api.llamar('PUT', '/api/pacientes/1', { telefono: '', alergias: null, grupo_sanguineo: '' });
    const p = (await api.llamar('GET', '/api/pacientes/1?vista=completa')).cuerpo;
    assert.equal(p.telefono, null); assert.equal(p.alergias, null); assert.equal(p.grupo_sanguineo, null); assert.equal(p.correo, 'ana@x.pe');
  });
  it('PUT solo con campos públicos no toca los confidenciales', async () => {
    await api.llamar('PUT', '/api/pacientes/1', { nombres: 'Ana Lucía', apellidos: 'Pérez', fecha_nacimiento: '1990-01-01', sexo: 'F', id_sede_registro: 1 });
    const p = (await api.llamar('GET', '/api/pacientes/1?vista=completa')).cuerpo;
    assert.equal(p.nombres, 'Ana Lucía'); assert.equal(p.dni, '10000001'); assert.equal(p.telefono, '999111222');
  });
  it('PUT atómico: si el fragmento sensible falla (DNI duplicado), el cambio del público se revierte', async () => {
    const r = await api.llamar('PUT', '/api/pacientes/1', { nombres: 'NO DEBE QUEDAR', dni: '10000002' });
    assert.equal(r.status, 409);
    assert.equal((await api.llamar('GET', '/api/pacientes/1')).cuerpo.nombres, 'Ana');
  });
  it('PUT: 404 si no existe, 400 si la sede no existe o un obligatorio queda vacío', async () => {
    assert.equal((await api.llamar('PUT', '/api/pacientes/999', { nombres: 'X' })).status, 404);
    assert.equal((await api.llamar('PUT', '/api/pacientes/1', { id_sede_registro: 99 })).status, 400);
    assert.equal((await api.llamar('PUT', '/api/pacientes/1', { nombres: '   ' })).status, 400);
  });
  it('DELETE de un paciente sin citas lo elimina de ambos fragmentos', async () => {
    const nuevo = (await api.llamar('POST', '/api/pacientes', paciente())).cuerpo.id_paciente;
    const r = await api.llamar('DELETE', `/api/pacientes/${nuevo}`);
    assert.equal(r.status, 200); assert.equal(claves(r.cuerpo), 'mensaje,ok');
    assert.equal(api.datos.sensibles.some((s) => s.id_paciente === nuevo), false, 'cascada al fragmento sensible');
    assert.equal((await api.llamar('DELETE', `/api/pacientes/${nuevo}`)).status, 404);
  });
  it('DELETE de un paciente con citas → 409 explicando cuántas y dónde, y no borra nada', async () => {
    const r = await api.llamar('DELETE', '/api/pacientes/1');
    assert.equal(r.status, 409); assert.match(r.cuerpo.error, /Ana Pérez.*tiene 2 cita\(s\).*2 en Sede Ica/);
    assert.equal((await api.llamar('GET', '/api/pacientes/1')).status, 200);
  });
  it('con citas en varias sedes el detalle las separa', async () => {
    await api.llamar('POST', '/api/citas', cita({ id_sede: 2, id_medico: 4, id_paciente: 1 }));
    assert.match((await api.llamar('DELETE', '/api/pacientes/1')).cuerpo.error, /3 cita\(s\).*2 en Sede Ica.*1 en Sede Lima/);
  });
});

describe('citas · lectura y filtros', () => {
  it('lista las 10 citas con nombres, sede y fragmento', async () => {
    const r = await api.llamar('GET', '/api/citas');
    assert.equal(r.cuerpo.length, 10);
    assert.equal(claves(r.cuerpo[0]), 'estado,fecha_hora,fragmento,id_cita,id_medico,id_paciente,id_sede,medico,motivo,paciente,sede_nombre');
    assert.ok(r.cuerpo.every((c) => !/^Paciente #|^Dr\. #/.test(c.paciente + c.medico)));
    for (let i = 1; i < r.cuerpo.length; i++) assert.ok(r.cuerpo[i - 1].fecha_hora >= r.cuerpo[i].fecha_hora, 'más recientes primero');
  });
  it('filtra por sede, estado y límite', async () => {
    const lima = await api.llamar('GET', '/api/citas?id_sede=2');
    assert.equal(lima.cuerpo.length, 3); assert.ok(lima.cuerpo.every((c) => c.fragmento === 'cita_lima'));
    assert.equal((await api.llamar('GET', '/api/citas?estado=cancelada')).cuerpo.length, 1);
    assert.equal((await api.llamar('GET', '/api/citas?id_sede=2&estado=PROGRAMADA')).cuerpo.length, 2);
    assert.equal((await api.llamar('GET', '/api/citas?limit=3')).cuerpo.length, 3);
    assert.equal((await api.llamar('GET', '/api/citas?id_sede=&estado=&limit=')).cuerpo.length, 10);
    assert.equal((await api.llamar('GET', '/api/citas?foo=bar&id_sede=3')).cuerpo.length, 3);
  });
  for (const q of ['id_sede=99', 'id_sede=abc', 'id_sede=1e2', 'estado=XX', 'limit=0', 'limit=1001', 'limit=abc', 'estado=A&estado=B']) {
    it(`GET /api/citas?${q} → 400`, async () => assert.equal((await api.llamar('GET', `/api/citas?${q}`)).status, 400));
  }
  it('el 400 lista todas las sedes disponibles y los errores por separado', async () => {
    const r = await api.llamar('GET', '/api/citas?id_sede=99&estado=XX&limit=0');
    assert.equal(r.cuerpo.detalles.length, 3); assert.match(r.cuerpo.error, /1 \(Sede Ica\)/);
  });
  it('GET /api/citas/:id', async () => {
    const r = await api.llamar('GET', '/api/citas/1001');
    assert.equal(r.cuerpo.fragmento, 'cita_lima'); assert.equal(r.cuerpo.paciente, 'Luis Rojas'); assert.equal(r.cuerpo.medico, 'Iván Cruz');
    assert.equal((await api.llamar('GET', '/api/citas/999999')).status, 404);
    assert.equal((await api.llamar('GET', '/api/citas/abc')).status, 400);
  });
});

describe('citas · crear', () => {
  it('se enruta al fragmento de la sede y queda PROGRAMADA por defecto', async () => {
    const r = await api.llamar('POST', '/api/citas', cita());
    assert.equal(r.status, 201); assert.equal(claves(r.cuerpo), 'estado,fragmento,id_cita,mensaje'); assert.equal(r.cuerpo.fragmento, 'cita_ica'); assert.equal(r.cuerpo.estado, 'PROGRAMADA');
    const lima = await api.llamar('POST', '/api/citas', cita({ id_sede: 2, id_medico: 4 }));
    assert.equal(lima.cuerpo.fragmento, 'cita_lima');
  });
  it('respeta el estado enviado: una ATENDIDA retroactiva puede estar en el pasado', async () => {
    const r = await api.llamar('POST', '/api/citas', cita({ estado: 'ATENDIDA', fecha_hora: memoria.fechaFutura(-30, '10:00:00') }));
    assert.equal(r.status, 201); assert.equal(api.datos.citas.cita_ica.find((c) => c.id_cita === r.cuerpo.id_cita).estado, 'ATENDIDA');
  });
  it('una cita PROGRAMADA en el pasado se rechaza', async () => {
    const r = await api.llamar('POST', '/api/citas', cita({ fecha_hora: memoria.fechaFutura(-2, '09:00:00') }));
    assert.equal(r.status, 400); assert.match(r.cuerpo.error, /ya pasó/);
  });
  it('un médico de otra sede → 400 "Inconsistencia de fragmentación"', async () => {
    const r = await api.llamar('POST', '/api/citas', cita({ id_sede: 2 }));
    assert.equal(r.status, 400); assert.match(r.cuerpo.error, /^Inconsistencia de fragmentación.*Sede Ica/);
  });
  it('paciente o médico inexistentes → 404; sede inexistente o fecha imposible → 400', async () => {
    assert.equal((await api.llamar('POST', '/api/citas', cita({ id_paciente: 999 }))).status, 404);
    assert.equal((await api.llamar('POST', '/api/citas', cita({ id_medico: 999 }))).status, 404);
    assert.equal((await api.llamar('POST', '/api/citas', cita({ id_sede: 99 }))).status, 400);
    assert.equal((await api.llamar('POST', '/api/citas', cita({ fecha_hora: '2026-02-30 10:00:00' }))).status, 400);
  });
  it('el mismo médico no puede tener dos citas activas a la misma hora', async () => {
    assert.equal((await api.llamar('POST', '/api/citas', cita())).status, 201);
    const r = await api.llamar('POST', '/api/citas', cita({ id_paciente: 2 }));
    assert.equal(r.status, 409); assert.match(r.cuerpo.error, /médico ya tiene una cita activa/); assert.equal(r.cuerpo.restriccion, 'uq_cita_ica_medico_hora');
  });
});

describe('citas · modificar y eliminar (reglas de negocio)', () => {
  it('PROGRAMADA → ATENDIDA con motivo', async () => {
    const r = await api.llamar('PUT', '/api/citas/1', { estado: 'ATENDIDA', motivo: 'Evaluación completada' });
    assert.equal(r.status, 200); assert.equal(claves(r.cuerpo), 'cambios,estado,fragmento,mensaje,ok');
    assert.deepEqual(r.cuerpo.cambios.sort(), ['estado', 'motivo']); assert.equal(r.cuerpo.estado, 'ATENDIDA');
  });
  it('una cita ATENDIDA es un registro cerrado: no cambia de estado ni se edita', async () => {
    await api.llamar('PUT', '/api/citas/1', { estado: 'ATENDIDA' });
    const a = await api.llamar('PUT', '/api/citas/1', { estado: 'CANCELADA' });
    assert.equal(a.status, 409); assert.match(a.cuerpo.error, /registro cerrado/);
    assert.equal((await api.llamar('PUT', '/api/citas/1', { motivo: 'Cambio tardío' })).status, 409);
  });
  it('una CANCELADA no se edita, pero se puede reprogramar con una fecha futura', async () => {
    assert.equal((await api.llamar('PUT', '/api/citas/2', { motivo: 'x' })).status, 409);
    assert.equal((await api.llamar('PUT', '/api/citas/2', { estado: 'ATENDIDA' })).status, 409);
    const mala = await api.llamar('PUT', '/api/citas/2', { estado: 'PROGRAMADA', fecha_hora: memoria.fechaFutura(-3) });
    assert.equal(mala.status, 400); assert.match(mala.cuerpo.error, /ya pasó/);
    const ok = await api.llamar('PUT', '/api/citas/2', { estado: 'PROGRAMADA', fecha_hora: memoria.fechaFutura(30, '11:30:00'), motivo: 'Reprogramada' });
    assert.equal(ok.status, 200); assert.equal(ok.cuerpo.estado, 'PROGRAMADA');
  });
  it('reprogramar sobre un horario ya ocupado lo frena la restricción única', async () => {
    const horario = memoria.fechaFutura(60, '10:00:00');
    await api.llamar('PUT', '/api/citas/2', { fecha_hora: horario }).catch(() => {});
    api.datos.citas.cita_ica.find((c) => c.id_cita === 2).fecha_hora = horario;     // cita cancelada con ese horario
    await api.llamar('POST', '/api/citas', cita({ id_medico: 2, fecha_hora: horario })); // otra cita activa del mismo médico la ocupa
    const r = await api.llamar('PUT', '/api/citas/2', { estado: 'PROGRAMADA' });
    assert.equal(r.status, 409); assert.match(r.cuerpo.error, /médico ya tiene una cita activa/);
  });
  it('no se puede cambiar la sede de una cita', async () => {
    const r = await api.llamar('PUT', '/api/citas/1', { id_sede: 2 });
    assert.equal(r.status, 400); assert.match(r.cuerpo.error, /fragmento horizontal/);
  });
  it('cambia de médico dentro de la misma sede, no de otra sede ni a uno inexistente', async () => {
    assert.deepEqual((await api.llamar('PUT', '/api/citas/1', { id_medico: 3 })).cuerpo.cambios, ['id_medico']);
    assert.match((await api.llamar('PUT', '/api/citas/1', { id_medico: 5 })).cuerpo.error, /Inconsistencia/);
    assert.equal((await api.llamar('PUT', '/api/citas/1', { id_medico: 999 })).status, 404);
  });
  it('enviar los mismos datos informa que no hay cambios', async () => {
    const original = api.datos.citas.cita_ica.find((c) => c.id_cita === 1);
    const r = await api.llamar('PUT', '/api/citas/1', { motivo: original.motivo, fecha_hora: original.fecha_hora, id_sede: 1 });
    assert.equal(r.status, 200); assert.deepEqual(r.cuerpo.cambios, []); assert.match(r.cuerpo.mensaje, /no había cambios/);
  });
  it('marcar ATENDIDA y cambiar la fecha a la vez → 400; mover una PROGRAMADA al pasado → 400', async () => {
    assert.equal((await api.llamar('PUT', '/api/citas/1', { estado: 'ATENDIDA', fecha_hora: memoria.fechaFutura(50) })).status, 400);
    assert.equal((await api.llamar('PUT', '/api/citas/1', { fecha_hora: memoria.fechaFutura(-5) })).status, 400);
  });
  it('PUT: 404 si no existe; 400 con datos inválidos', async () => {
    assert.equal((await api.llamar('PUT', '/api/citas/999999', { motivo: 'x' })).status, 404);
    assert.equal((await api.llamar('PUT', '/api/citas/1', { estado: 'EXTRAÑO' })).status, 400);
  });
  it('DELETE localiza el fragmento y elimina; 404 la segunda vez', async () => {
    const r = await api.llamar('DELETE', '/api/citas/1001');
    assert.equal(r.status, 200); assert.equal(r.cuerpo.fragmento, 'cita_lima'); assert.equal(claves(r.cuerpo), 'fragmento,mensaje,ok');
    assert.equal((await api.llamar('DELETE', '/api/citas/1001')).status, 404);
  });
});

describe('distribución y verificación en vivo', () => {
  it('GET /api/distribucion devuelve las filas de cada fragmento', async () => {
    const r = await api.llamar('GET', '/api/distribucion');
    assert.equal(r.cuerpo.length, 5); assert.equal(claves(r.cuerpo[0]), 'filas,tabla');
  });
  it('formato=analytics: totales, porcentajes y paridad por identificadores', async () => {
    const r = (await api.llamar('GET', '/api/distribucion?formato=analytics')).cuerpo;
    assert.equal(r.totales.pacientes, 8); assert.equal(r.totales.citas, 10); assert.equal(r.totales.paridad_vertical_exacta, true);
    assert.equal(r.citas_por_sede.ica.filas, 4); assert.equal(r.citas_por_sede.ica.porcentaje, 40);
  });
  it('la verificación está consistente con datos sanos', async () => {
    const v = (await api.llamar('GET', '/api/distribucion/verificacion')).cuerpo;
    assert.equal(claves(v), 'consistente,generado_en,horizontal,vertical');
    assert.equal(claves(v.horizontal), 'completo,disjunto,filas_fuera_de_criterio,fragmentos,ids_duplicados,suma_fragmentos,total_vista');
    assert.equal(claves(v.vertical), 'paridad_exacta,publico,publicos_sin_sensible,reconstruidos,sensible,sensibles_sin_publico');
    assert.equal(v.consistente, true);
  });
  it('detecta un id_cita repetido entre fragmentos', async () => {
    api.datos.citas.cita_lima.push({ id_cita: 1, id_paciente: 2, id_medico: 4, id_sede: 2, fecha_hora: '2030-01-01 09:00:00', motivo: 'repetido', estado: 'PROGRAMADA' });
    const v = (await api.llamar('GET', '/api/distribucion/verificacion')).cuerpo;
    assert.equal(v.consistente, false); assert.equal(v.horizontal.ids_duplicados, 1);
  });
  it('detecta pacientes huérfanos aunque los conteos coincidan', async () => {
    api.datos.publicos.push({ id_paciente: 50, nombres: 'Sin', apellidos: 'Sensible', fecha_nacimiento: '2000-01-01', sexo: 'M', id_sede_registro: 1 });
    api.datos.sensibles.push({ id_paciente: 99, dni: '99999999', telefono: null, correo: null, direccion: null, grupo_sanguineo: null, alergias: null });
    assert.equal(api.datos.publicos.length, api.datos.sensibles.length, 'los conteos son iguales');
    const v = (await api.llamar('GET', '/api/distribucion/verificacion')).cuerpo;
    assert.equal(v.vertical.paridad_exacta, false); assert.equal(v.vertical.publicos_sin_sensible, 1); assert.equal(v.vertical.sensibles_sin_publico, 1);
    assert.equal((await api.llamar('GET', '/api/distribucion?formato=analytics')).cuerpo.totales.paridad_vertical_exacta, false);
  });
});

describe('base de datos caída y rutas inexistentes', () => {
  it('rutas inexistentes → 404 con formato estándar', async () => {
    const r = await api.llamar('GET', '/api/no-existe');
    assert.equal(r.status, 404); assert.equal(r.cuerpo.success, false);
  });
  it('un cuerpo mayor a 1 MB → 413', async () => {
    const r = await api.llamar('POST', '/api/pacientes', { x: 'a'.repeat(1.2 * 1024 * 1024) });
    assert.equal(r.status, 413);
  });
});
