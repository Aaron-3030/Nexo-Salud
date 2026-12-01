// =====================================================================
// BD-CLINICA · Pruebas · Base de datos EN MEMORIA
// Archivo: tests/helpers/memoria.js
//
// Sustituye a la conexión con Neon y a los repositorios por una versión que
// guarda los datos en arreglos de JavaScript. Así las pruebas de la API
// ejecutan el código REAL de rutas, controladores, validadores, servicios y
// manejador de errores sin necesitar internet ni una base de datos.
//
// Para que los errores se parezcan a los de PostgreSQL, las "tablas" respetan
// las mismas restricciones que sql/03_fragmentos.sql y lanzan errores con los
// mismos códigos SQLSTATE y nombres de restricción (23505, 23503, 23514...).
// Las consultas SQL en sí se prueban aparte (tests/sql y tests/e2e).
// =====================================================================

const path = require('path');

const RAIZ = path.join(__dirname, '..', '..');
const ruta = (relativa) => require.resolve(path.join(RAIZ, relativa));

// Constantes reales de los fragmentos (se leen antes de sustituir el módulo)
process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgres://prueba:prueba@127.0.0.1:5432/prueba';
const { FRAGMENTOS, obtenerNombreTablaPorSede } = require(path.join(RAIZ, 'src/repositories/cita.repository.js'));

const TABLAS = Object.values(FRAGMENTOS);

function errorPg(codigo, { mensaje, restriccion, tabla, detalle } = {}) {
  const error = new Error(mensaje || `error simulado de PostgreSQL ${codigo}`);
  error.code = codigo;
  if (restriccion) error.constraint = restriccion;
  if (tabla) error.table = tabla;
  if (detalle) error.detail = detalle;
  return error;
}

/** Fecha futura (hoy + días) con el formato de la base de datos. */
function fechaFutura(dias, hora = '10:00:00') {
  const d = new Date(Date.now() + dias * 864e5);
  const dos = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())} ${hora}`;
}

// ── Datos iniciales (equivalentes a una base pequeña de demostración) ──
function datosIniciales() {
  return {
    sedes: [
      { id_sede: 1, nombre: 'Sede Ica', region: 'Ica' },
      { id_sede: 2, nombre: 'Sede Lima', region: 'Lima' },
      { id_sede: 3, nombre: 'Sede Arequipa', region: 'Arequipa' }
    ],
    medicos: [
      { id_medico: 1, nombres: 'Raúl', apellidos: 'Vega', especialidad: 'Pediatría', id_sede: 1 },
      { id_medico: 2, nombres: 'Marta', apellidos: 'Solís', especialidad: 'Cardiología', id_sede: 1 },
      { id_medico: 3, nombres: 'Pedro', apellidos: 'Quispe', especialidad: 'Medicina General', id_sede: 1 },
      { id_medico: 4, nombres: 'Iván', apellidos: 'Cruz', especialidad: 'Medicina General', id_sede: 2 },
      { id_medico: 5, nombres: 'Rosa', apellidos: 'León', especialidad: 'Ginecología', id_sede: 2 },
      { id_medico: 6, nombres: 'Hugo', apellidos: 'Mena', especialidad: 'Traumatología', id_sede: 2 },
      { id_medico: 7, nombres: 'Lucía', apellidos: 'Paz', especialidad: 'Dermatología', id_sede: 3 },
      { id_medico: 8, nombres: 'Omar', apellidos: 'Ríos', especialidad: 'Pediatría', id_sede: 3 },
      { id_medico: 9, nombres: 'Nora', apellidos: 'Gil', especialidad: 'Cardiología', id_sede: 3 }
    ],
    publicos: [
      { id_paciente: 1, nombres: 'Ana', apellidos: 'Pérez', fecha_nacimiento: '1990-01-01', sexo: 'F', id_sede_registro: 1 },
      { id_paciente: 2, nombres: 'Luis', apellidos: 'Rojas', fecha_nacimiento: '1985-05-05', sexo: 'M', id_sede_registro: 2 },
      { id_paciente: 3, nombres: 'Eva', apellidos: 'Díaz', fecha_nacimiento: '2000-10-10', sexo: 'F', id_sede_registro: 3 },
      { id_paciente: 4, nombres: 'Juan', apellidos: 'Soto', fecha_nacimiento: '1978-03-03', sexo: 'M', id_sede_registro: 1 },
      { id_paciente: 5, nombres: 'Mia', apellidos: 'Lara', fecha_nacimiento: '1999-09-09', sexo: 'F', id_sede_registro: 2 },
      { id_paciente: 6, nombres: 'Beto', apellidos: 'Cano', fecha_nacimiento: '1969-12-12', sexo: 'M', id_sede_registro: 3 },
      { id_paciente: 7, nombres: 'Rita', apellidos: 'Mejía', fecha_nacimiento: '1995-07-07', sexo: 'F', id_sede_registro: 1 },
      { id_paciente: 8, nombres: 'Saúl', apellidos: 'Pardo', fecha_nacimiento: '1988-08-08', sexo: 'M', id_sede_registro: 2 }
    ],
    sensibles: [
      { id_paciente: 1, dni: '10000001', telefono: '999111222', correo: 'ana@x.pe', direccion: 'Av. A 1', grupo_sanguineo: 'O+', alergias: 'Polen' },
      { id_paciente: 2, dni: '10000002', telefono: '988777666', correo: 'luis@x.pe', direccion: 'Av. B 2', grupo_sanguineo: 'A-', alergias: null },
      { id_paciente: 3, dni: '10000003', telefono: null, correo: null, direccion: null, grupo_sanguineo: null, alergias: null },
      { id_paciente: 4, dni: '10000004', telefono: '955444333', correo: null, direccion: 'Jr. C 3', grupo_sanguineo: 'B+', alergias: null },
      { id_paciente: 5, dni: '10000005', telefono: null, correo: 'mia@x.pe', direccion: null, grupo_sanguineo: 'AB+', alergias: 'Nueces' },
      { id_paciente: 6, dni: '10000006', telefono: '944333222', correo: null, direccion: null, grupo_sanguineo: 'O-', alergias: null },
      { id_paciente: 7, dni: '10000007', telefono: null, correo: null, direccion: null, grupo_sanguineo: null, alergias: null },
      { id_paciente: 8, dni: '10000008', telefono: '933222111', correo: null, direccion: null, grupo_sanguineo: 'A+', alergias: null }
    ],
    citas: {
      cita_ica: [
        { id_cita: 1, id_paciente: 1, id_medico: 1, id_sede: 1, fecha_hora: fechaFutura(20, '09:00:00'), motivo: 'Control', estado: 'PROGRAMADA' },
        { id_cita: 2, id_paciente: 4, id_medico: 2, id_sede: 1, fecha_hora: fechaFutura(10, '10:00:00'), motivo: 'Dolor', estado: 'CANCELADA' },
        { id_cita: 3, id_paciente: 7, id_medico: 3, id_sede: 1, fecha_hora: fechaFutura(-40, '08:00:00'), motivo: 'Revisión', estado: 'ATENDIDA' },
        { id_cita: 4, id_paciente: 1, id_medico: 2, id_sede: 1, fecha_hora: fechaFutura(21, '11:00:00'), motivo: 'Chequeo', estado: 'PROGRAMADA' }
      ],
      cita_lima: [
        { id_cita: 1001, id_paciente: 2, id_medico: 4, id_sede: 2, fecha_hora: fechaFutura(-30, '11:00:00'), motivo: 'Chequeo', estado: 'ATENDIDA' },
        { id_cita: 1002, id_paciente: 5, id_medico: 5, id_sede: 2, fecha_hora: fechaFutura(12, '09:30:00'), motivo: 'Control', estado: 'PROGRAMADA' },
        { id_cita: 1003, id_paciente: 8, id_medico: 6, id_sede: 2, fecha_hora: fechaFutura(13, '16:00:00'), motivo: 'Lesión', estado: 'PROGRAMADA' }
      ],
      cita_arequipa: [
        { id_cita: 2001, id_paciente: 3, id_medico: 7, id_sede: 3, fecha_hora: fechaFutura(9, '08:00:00'), motivo: 'Piel', estado: 'PROGRAMADA' },
        { id_cita: 2002, id_paciente: 6, id_medico: 9, id_sede: 3, fecha_hora: fechaFutura(14, '12:00:00'), motivo: 'Corazón', estado: 'PROGRAMADA' },
        { id_cita: 2003, id_paciente: 3, id_medico: 8, id_sede: 3, fecha_hora: fechaFutura(-50, '10:00:00'), motivo: 'Niño sano', estado: 'ATENDIDA' }
      ]
    },
    siguientePaciente: 9,
    siguienteCita: 5000
  };
}

// ── El estado compartido de la "base" ──
const datos = {};
function reiniciar() {
  Object.keys(datos).forEach((k) => delete datos[k]);
  Object.assign(datos, datosIniciales());
}
reiniciar();

const copiar = (valor) => JSON.parse(JSON.stringify(valor));
const todasLasCitas = () => TABLAS.flatMap((tabla) => datos.citas[tabla].map((c) => ({ ...c, fragmento: tabla })));
const buscarSede = (id) => datos.sedes.find((s) => s.id_sede === Number(id));
const buscarMedico = (id) => datos.medicos.find((m) => m.id_medico === Number(id));
const buscarPublico = (id) => datos.publicos.find((p) => p.id_paciente === Number(id));
const buscarSensible = (id) => datos.sensibles.find((p) => p.id_paciente === Number(id));
const ordenarMasRecientes = (a, b) => (a.fecha_hora < b.fecha_hora ? 1 : a.fecha_hora > b.fecha_hora ? -1 : b.id_cita - a.id_cita);

// ── Repositorios simulados ──

const sede = {
  obtenerTodas: async () => copiar(datos.sedes).sort((a, b) => a.id_sede - b.id_sede),
  obtenerPorId: async (id) => copiar(buscarSede(id) || null)
};

const medico = {
  obtenerTodos: async () => datos.medicos.map((m) => vistaMedicoLista(m)),
  obtenerPorSede: async (idSede) => datos.medicos.filter((m) => m.id_sede === Number(idSede)).map(vistaMedicoLista),
  obtenerPorId: async (id) => {
    const m = buscarMedico(id);
    return m ? { ...vistaMedicoLista(m), nombres: m.nombres, apellidos: m.apellidos } : null;
  }
};
function vistaMedicoLista(m) {
  return { id_medico: m.id_medico, nombre: `${m.nombres} ${m.apellidos}`, especialidad: m.especialidad, id_sede: m.id_sede, sede_nombre: buscarSede(m.id_sede).nombre };
}

function vistaPublica(p) {
  return { id_paciente: p.id_paciente, nombres: p.nombres, apellidos: p.apellidos, fecha_nacimiento: p.fecha_nacimiento, sexo: p.sexo, id_sede_registro: p.id_sede_registro, sede_nombre: buscarSede(p.id_sede_registro).nombre };
}
function vistaCompleta(p) {
  const s = buscarSensible(p.id_paciente);
  return s ? { ...vistaPublica(p), dni: s.dni, telefono: s.telefono, correo: s.correo, direccion: s.direccion, grupo_sanguineo: s.grupo_sanguineo, alergias: s.alergias } : null;
}

const NO_NULOS_PUBLICOS = ['nombres', 'apellidos', 'fecha_nacimiento', 'sexo', 'id_sede_registro'];
const COLUMNAS_PUBLICAS = NO_NULOS_PUBLICOS;
const COLUMNAS_SENSIBLES = ['dni', 'telefono', 'correo', 'direccion', 'grupo_sanguineo', 'alergias'];

function aplicar(destino, columnas, valores, tabla, noNulas = []) {
  for (const columna of columnas) {
    if (valores[columna] === undefined) continue;
    if (valores[columna] === null && noNulas.includes(columna)) throw errorPg('23502', { tabla, mensaje: `null en ${columna}` });
    destino[columna] = valores[columna];
  }
}

function filtrarPacientes(filas, { q, limit, despuesDe } = {}) {
  const texto = q?.toLowerCase();
  const coincidencias = filas.filter((p) =>
    (!despuesDe || p.id_paciente > despuesDe) &&
    (!texto || `${p.nombres} ${p.apellidos}`.toLowerCase().includes(texto) || p.dni?.includes(texto))
  );
  return limit ? coincidencias.slice(0, limit) : coincidencias;
}

const paciente = {
  obtenerSoloPublicos: async (filtros) => filtrarPacientes(datos.publicos.map(vistaPublica), filtros),
  obtenerPublicoPorId: async (id) => { const p = buscarPublico(id); return p ? vistaPublica(p) : null; },
  obtenerReconstruidos: async (filtros) => filtrarPacientes(datos.publicos.map(vistaCompleta).filter(Boolean), filtros),
  obtenerPorId: async (id) => { const p = buscarPublico(id); return p ? vistaCompleta(p) : null; },
  existe: async (client, id) => Boolean(buscarPublico(id)),
  insertarPublico: async (client, v) => {
    if (!buscarSede(v.id_sede_registro)) throw errorPg('23503', { tabla: 'paciente_publico', restriccion: 'paciente_publico_id_sede_registro_fkey', detalle: 'is not present in table "sede"' });
    const id = datos.siguientePaciente++;                 // las secuencias NO se revierten con un ROLLBACK
    datos.publicos.push({ id_paciente: id, nombres: v.nombres, apellidos: v.apellidos, fecha_nacimiento: v.fecha_nacimiento, sexo: v.sexo, id_sede_registro: v.id_sede_registro });
    return id;
  },
  insertarSensible: async (client, id, v) => {
    if (datos.sensibles.some((s) => s.dni === v.dni)) throw errorPg('23505', { tabla: 'paciente_sensible', restriccion: 'uq_paciente_sensible_dni' });
    datos.sensibles.push({ id_paciente: id, dni: v.dni, telefono: v.telefono, correo: v.correo, direccion: v.direccion, grupo_sanguineo: v.grupo_sanguineo, alergias: v.alergias });
  },
  actualizarPublico: async (client, id, v = {}) => {
    const fila = buscarPublico(id);
    if (!fila) return 0;
    if (v.id_sede_registro !== undefined && !buscarSede(v.id_sede_registro)) throw errorPg('23503', { tabla: 'paciente_publico', restriccion: 'paciente_publico_id_sede_registro_fkey' });
    aplicar(fila, COLUMNAS_PUBLICAS, v, 'paciente_publico', NO_NULOS_PUBLICOS);
    return 1;
  },
  actualizarSensible: async (client, id, v = {}) => {
    const fila = buscarSensible(id);
    if (!fila) return 0;
    if (v.dni !== undefined && datos.sensibles.some((s) => s.dni === v.dni && s.id_paciente !== Number(id))) throw errorPg('23505', { tabla: 'paciente_sensible', restriccion: 'uq_paciente_sensible_dni' });
    aplicar(fila, COLUMNAS_SENSIBLES, v, 'paciente_sensible', ['dni']);
    return 1;
  },
  eliminar: async (id) => {
    const existente = buscarPublico(id);
    if (!existente) return false;
    const tabla = TABLAS.find((t) => datos.citas[t].some((c) => c.id_paciente === Number(id)));
    if (tabla) throw errorPg('23503', { tabla: 'paciente_publico', restriccion: `${tabla}_id_paciente_fkey`, detalle: `Key (id_paciente)=(${id}) is still referenced from table "${tabla}".` });
    datos.publicos = datos.publicos.filter((p) => p.id_paciente !== Number(id));
    datos.sensibles = datos.sensibles.filter((p) => p.id_paciente !== Number(id)); // ON DELETE CASCADE
    return true;
  }
};

function vistaCita(c) {
  const p = buscarPublico(c.id_paciente), m = buscarMedico(c.id_medico);
  return { fragmento: c.fragmento, id_cita: c.id_cita, id_sede: c.id_sede, sede_nombre: buscarSede(c.id_sede).nombre, id_paciente: c.id_paciente, id_medico: c.id_medico, paciente: `${p.nombres} ${p.apellidos}`, medico: `${m.nombres} ${m.apellidos}`, fecha_hora: c.fecha_hora, motivo: c.motivo, estado: c.estado };
}

function verificarCita(tabla, fila, idIgnorado) {
  const idSede = Number(Object.keys(FRAGMENTOS).find((k) => FRAGMENTOS[k] === tabla));
  if (fila.id_sede !== idSede) throw errorPg('23514', { tabla, restriccion: `ck_${tabla}_sede` });
  if (!['PROGRAMADA', 'ATENDIDA', 'CANCELADA'].includes(fila.estado)) throw errorPg('23514', { tabla, restriccion: `ck_${tabla}_estado` });
  if (!buscarPublico(fila.id_paciente)) throw errorPg('23503', { tabla, restriccion: `${tabla}_id_paciente_fkey`, detalle: 'is not present in table "paciente_publico"' });
  const m = buscarMedico(fila.id_medico);
  if (!m || m.id_sede !== fila.id_sede) throw errorPg('23503', { tabla, restriccion: `fk_${tabla}_medico_sede`, detalle: 'is not present in table "medico"' });
  const choque = datos.citas[tabla].some((c) => c.id_cita !== idIgnorado && c.id_medico === fila.id_medico && c.fecha_hora === fila.fecha_hora && c.estado !== 'CANCELADA' && fila.estado !== 'CANCELADA');
  if (choque) throw errorPg('23505', { tabla, restriccion: `uq_${tabla}_medico_hora` });
}

const COLUMNAS_CITA = ['fecha_hora', 'motivo', 'estado', 'id_medico', 'id_paciente'];

const cita = {
  FRAGMENTOS,
  obtenerNombreTablaPorSede,
  obtenerTodas: async ({ idSede, estado, limit, antesDe } = {}) => {
    let citas = todasLasCitas();
    if (idSede !== undefined && idSede !== null && idSede !== '') {
      const tabla = obtenerNombreTablaPorSede(idSede);
      if (!tabla) return [];
      citas = citas.filter((c) => c.fragmento === tabla);
    }
    if (estado) citas = citas.filter((c) => c.estado === estado);
    if (antesDe) {
      citas = citas.filter((c) => c.fecha_hora < antesDe.fechaHora
        || (c.fecha_hora === antesDe.fechaHora && c.id_cita < antesDe.idCita));
    }
    citas.sort(ordenarMasRecientes);
    const tope = Number(limit);
    if (Number.isInteger(tope) && tope > 0) citas = citas.slice(0, Math.min(tope, 1000));
    return citas.map(vistaCita);
  },
  obtenerPorId: async (id) => { const c = todasLasCitas().find((x) => x.id_cita === Number(id)); return c ? vistaCita(c) : null; },
  localizarFragmento: async (id) => { const c = todasLasCitas().find((x) => x.id_cita === Number(id)); return c ? { fragmento: c.fragmento, id_sede: c.id_sede } : null; },
  contarPorPaciente: async (id) => Object.entries(FRAGMENTOS).map(([idSede, tabla]) => ({ fragmento: tabla, id_sede: Number(idSede), total: datos.citas[tabla].filter((c) => c.id_paciente === Number(id)).length })),
  insertarEnFragmento: async (tabla, v) => {
    if (!TABLAS.includes(tabla)) throw new Error(`Fragmento no permitido: ${tabla}`);
    const fila = { id_cita: datos.siguienteCita, id_paciente: v.id_paciente, id_medico: v.id_medico, id_sede: v.id_sede, fecha_hora: v.fecha_hora, motivo: v.motivo, estado: v.estado || 'PROGRAMADA' };
    verificarCita(tabla, fila, null);
    datos.siguienteCita++;
    datos.citas[tabla].push(fila);
    return fila.id_cita;
  },
  actualizarEnFragmento: async (tabla, id, campos = {}, citaLeida) => {
    if (!TABLAS.includes(tabla)) throw new Error(`Fragmento no permitido: ${tabla}`);
    const fila = datos.citas[tabla].find((c) => c.id_cita === Number(id));
    if (!fila) return false;
    if (citaLeida && COLUMNAS_CITA.some((col) => fila[col] !== citaLeida[col])) return false;
    const nueva = { ...fila };
    COLUMNAS_CITA.forEach((col) => { if (campos[col] !== undefined) nueva[col] = campos[col]; });
    verificarCita(tabla, nueva, fila.id_cita);
    Object.assign(fila, nueva);
    return true;
  },
  eliminarEnFragmento: async (tabla, id) => {
    if (!TABLAS.includes(tabla)) throw new Error(`Fragmento no permitido: ${tabla}`);
    const antes = datos.citas[tabla].length;
    datos.citas[tabla] = datos.citas[tabla].filter((c) => c.id_cita !== Number(id));
    return datos.citas[tabla].length < antes;
  },
  ejecutarEnFragmentoActivo: async (fn) => { for (const t of TABLAS) { if (await fn(t)) return t; } return null; }
};

const distribucion = {
  obtenerEstadisticasFragmentos: async () => [
    ...TABLAS.map((t) => ({ tabla: t, filas: datos.citas[t].length })),
    { tabla: 'paciente_publico', filas: datos.publicos.length },
    { tabla: 'paciente_sensible', filas: datos.sensibles.length }
  ],
  obtenerParidadVertical: async () => {
    const ids = (lista) => new Set(lista.map((x) => x.id_paciente));
    const pub = ids(datos.publicos), sen = ids(datos.sensibles);
    const publicosSinSensible = [...pub].filter((i) => !sen.has(i)).length;
    const sensiblesSinPublico = [...sen].filter((i) => !pub.has(i)).length;
    const reconstruidos = [...pub].filter((i) => sen.has(i)).length;
    return { publico: pub.size, sensible: sen.size, reconstruidos, publicos_sin_sensible: publicosSinSensible, sensibles_sin_publico: sensiblesSinPublico, paridad_exacta: publicosSinSensible === 0 && sensiblesSinPublico === 0 && reconstruidos === pub.size };
  },
  obtenerVerificacionHorizontal: async () => {
    const fragmentos = Object.entries(FRAGMENTOS).map(([idSede, tabla]) => ({ tabla, id_sede: Number(idSede), filas: datos.citas[tabla].length, fuera_de_criterio: datos.citas[tabla].filter((c) => c.id_sede !== Number(idSede)).length }));
    const todas = todasLasCitas();
    const conteo = {};
    todas.forEach((c) => { conteo[c.id_cita] = (conteo[c.id_cita] || 0) + 1; });
    const duplicados = Object.values(conteo).filter((n) => n > 1).length;
    const suma = fragmentos.reduce((a, f) => a + f.filas, 0);
    const fuera = fragmentos.reduce((a, f) => a + f.fuera_de_criterio, 0);
    return { fragmentos, suma_fragmentos: suma, total_vista: todas.length, ids_duplicados: duplicados, filas_fuera_de_criterio: fuera, completo: suma === todas.length, disjunto: duplicados === 0 && fuera === 0 };
  },
  verificarFragmentacionEnVivo: async () => {
    const horizontal = await distribucion.obtenerVerificacionHorizontal();
    const vertical = await distribucion.obtenerParidadVertical();
    return { generado_en: new Date().toISOString(), horizontal, vertical, consistente: horizontal.completo && horizontal.disjunto && vertical.paridad_exacta };
  }
};

// ── Conexión simulada: tx() hace ROLLBACK de verdad (restaura una copia de los datos) ──
const baseDeDatos = {
  pool: {},
  async query() { if (baseDeDatos.caida) { const e = new Error('connect ECONNREFUSED'); e.code = 'ECONNREFUSED'; throw e; } return { rows: [{ '?column?': 1 }], rowCount: 1 }; },
  async tx(funcion) {
    const copia = copiar(datos);
    try {
      return await funcion({ query: async () => ({ rows: [], rowCount: 0 }) });
    } catch (error) {
      // Las secuencias de PostgreSQL NO se revierten con un ROLLBACK: se conserva el contador actual
      const secuencias = { p: datos.siguientePaciente, c: datos.siguienteCita };
      Object.keys(datos).forEach((k) => delete datos[k]);
      Object.assign(datos, copia);
      datos.siguientePaciente = secuencias.p;
      datos.siguienteCita = secuencias.c;
      throw error;
    }
  },
  async closePool() {},
  async testConnection() { return !baseDeDatos.caida; },
  caida: false
};

let instalado = false;
/** Sustituye la conexión y los repositorios reales por los simulados. Llamar ANTES de cargar src/app. */
function instalar() {
  if (instalado) return;
  const poner = (relativa, exportaciones) => {
    const archivo = ruta(relativa);
    require.cache[archivo] = { id: archivo, filename: archivo, loaded: true, exports: exportaciones };
  };
  poner('src/config/database.js', baseDeDatos);
  poner('src/repositories/sede.repository.js', sede);
  poner('src/repositories/medico.repository.js', medico);
  poner('src/repositories/paciente.repository.js', paciente);
  poner('src/repositories/cita.repository.js', cita);
  poner('src/repositories/distribucion.repository.js', distribucion);
  instalado = true;
}

module.exports = { instalar, reiniciar, datos, baseDeDatos, fechaFutura, errorPg, FRAGMENTOS };
