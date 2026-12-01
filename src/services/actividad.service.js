const repo = require('../repositories/actividad.repository');
const { httpError } = require('../middlewares/validators');
const { fecha, idOpcional } = require('./parametros');

const ENTIDADES = { paciente: 'Paciente', usuario: 'Usuario', medico: 'Profesional', especialidad: 'Especialidad',
  horario: 'Horario', cita: 'Cita', atencion: 'Atención', sede: 'Sede' };
const ACCIONES = { insert: 'Alta', update: 'Actualización', delete: 'Eliminación', cambio_estado: 'Cambio de estado',
  reprogramacion: 'Reprogramación', activacion: 'Activación', desactivacion: 'Desactivación', clave_actualizada: 'Cambio de contraseña' };
const CAMPOS = {
  id_sede_registro: 'Sede de registro', id_sede: 'Sede', id_medico: 'Profesional',
  id_paciente: 'Paciente', id_especialidad: 'Especialidad', fecha_hora: 'Fecha y hora',
  inicio_min: 'Hora de inicio', fin_min: 'Hora de fin', intervalo_min: 'Duración', version: 'Corrección',
  fecha_nacimiento: 'Fecha de nacimiento', grupo_sanguineo: 'Grupo sanguíneo', dni: 'Documento'
};

function presentar(fila) {
  const { accion,campos,entidad,...resto } = fila;
  return { ...resto, entidad: ENTIDADES[entidad] || entidad, actividad: ACCIONES[accion] || 'Actualización',
    campos: campos.map((c) => CAMPOS[c] || c[0].toUpperCase()+c.slice(1)) };
}

function idEvento(valor) {
  if (typeof valor !== 'string' || !/^[1-9]\d{0,18}$/.test(valor) || BigInt(valor)>9223372036854775807n) {
    throw httpError(400, 'El identificador del evento no es válido.');
  }
  return valor;
}

async function listar(query) {
  if (query.operacion && !['INSERT','UPDATE','DELETE'].includes(query.operacion)) throw httpError(400, 'Selecciona una actividad válida.');
  const inicio = query.inicio ? fecha(query.inicio,'el inicio') : null;
  const fin = query.fin ? fecha(query.fin,'el fin') : null;
  if (inicio && fin && fin<inicio) throw httpError(400, 'La fecha final debe ser posterior o igual a la inicial.');
  const filas = await repo.listar({ usuario: idOpcional(query.usuario,'Usuario'), sede: idOpcional(query.sede,'Sede'),
    operacion: query.operacion || null,inicio,fin,desde: query.desde ? idEvento(query.desde) : null });
  return { filas: filas.slice(0,50).map(presentar), siguiente: filas.length>50 ? filas[49].id_evento : null };
}

async function obtener(valor) {
  const fila = await repo.obtener(idEvento(valor));
  if (!fila) throw httpError(404, 'No se encontró la actividad.');
  return presentar(fila);
}

async function recientes() {
  return (await repo.listar({limite:5})).map(({fecha,responsable,sede,...fila})=>{
    const {actividad,entidad}=presentar(fila);
    return {fecha,responsable,sede,actividad,entidad};
  });
}

module.exports = { listar, obtener, recientes, responsables: repo.responsables };
