const repo = require('../repositories/profesional.repository');
const medico = require('../repositories/medico.repository');
const citas = require('../repositories/cita.repository');
const { httpError, validarId } = require('../middlewares/validators');
const { exigirSede } = require('../middlewares/permisos');
const { texto, idOpcional, booleano, estadoFiltro, fecha } = require('./parametros');

async function listar(query) {
  const filas = await repo.medicos({
    q: texto(query.q, 'La búsqueda', 160), sede: idOpcional(query.sede, 'Sede'),
    especialidad: idOpcional(query.especialidad, 'Especialidad'), activo: estadoFiltro(query.activo),
    desde: idOpcional(query.desde, 'Página') || 0
  });
  return { filas: filas.slice(0, 50), siguiente: filas.length > 50 ? filas[49].id_medico : null };
}

async function guardar(id, datos = {}) {
  const dni = texto(datos.dni, 'El DNI', 8);
  const correo = texto(datos.correo, 'El correo', 100);
  const telefono = texto(datos.telefono, 'El teléfono', 15);
  if (dni && !/^\d{8}$/.test(dni)) throw httpError(400, 'El DNI debe tener ocho dígitos.');
  if (correo && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo)) throw httpError(400, 'Revisa el correo electrónico.');
  if (telefono && !/^[\d +()-]{6,15}$/.test(telefono)) throw httpError(400, 'Revisa el número de teléfono.');
  const resultado = await repo.guardarMedico(id, {
    nombres: texto(datos.nombres, 'Nombres', 80, true), apellidos: texto(datos.apellidos, 'Apellidos', 80, true),
    dni, correo, telefono, colegiatura: texto(datos.colegiatura, 'La colegiatura', 24)?.toUpperCase() || null,
    id_especialidad: validarId(datos.id_especialidad, 'Especialidad'), id_sede: validarId(datos.id_sede, 'Sede'),
    activo: booleano(datos.activo ?? true, 'la cuenta del profesional')
  });
  if (!resultado) throw httpError(400, 'Comprueba el profesional y selecciona una especialidad activa.');
  return resultado;
}

async function guardarEspecialidad(id, datos = {}) {
  const fila = await repo.guardarEspecialidad(id, texto(datos.nombre, 'El nombre', 60, true), booleano(datos.activa ?? true, 'la especialidad'));
  if (!fila) throw httpError(404, 'No se encontró la especialidad.');
  return fila;
}

async function guardarHorario(id, idHorario, datos = {}) {
  const { dia, inicio_min, fin_min, intervalo_min } = datos;
  if (!Number.isInteger(dia) || dia < 1 || dia > 7 || !Number.isInteger(inicio_min) || inicio_min < 0
    || !Number.isInteger(fin_min) || fin_min > 1440 || inicio_min >= fin_min
    || ![15,20,30,45,60].includes(intervalo_min) || (fin_min - inicio_min) % intervalo_min) {
    throw httpError(400, 'Revisa el día, el inicio, el fin y la duración de cada cita.');
  }
  const fila = await repo.guardarHorario(id, idHorario, {
    dia, inicio_min, fin_min, intervalo_min, activo: booleano(datos.activo ?? true, 'el horario')
  });
  if (!fila) throw httpError(404, 'No se encontró el profesional o el horario.');
  return fila;
}

async function disponibilidad(id, dia, cuenta) {
  const profesional = await medico.obtenerPorId(id);
  if (!profesional) throw httpError(404, 'No se encontró al profesional.');
  exigirSede(cuenta, profesional.id_sede);
  if (cuenta.id_medico && cuenta.id_medico !== id) throw httpError(403, 'Este profesional tiene otra agenda.');
  const fragmento = citas.obtenerNombreTablaPorSede(profesional.id_sede);
  if (!fragmento) return [];
  return repo.disponibles(id, fecha(dia, 'la agenda'), fragmento);
}

async function citasAsociadas(id) {
  const profesional = await medico.obtenerPorId(id);
  if (!profesional) throw httpError(404, 'No se encontró al profesional.');
  const filas = await citas.obtenerTodas({ idSede: profesional.id_sede, idMedico: id, limit: 25 });
  // La gestión de profesionales solo necesita contar e identificar horarios y estados.
  return filas.map(({ id_cita, fecha_hora, estado }) => ({ id_cita, fecha_hora, estado }));
}

module.exports = { listar, guardar, especialidades: repo.especialidades, guardarEspecialidad, horarios: repo.horarios, guardarHorario, disponibilidad, citasAsociadas };
