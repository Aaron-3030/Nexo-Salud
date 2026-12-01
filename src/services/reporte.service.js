const repo = require('../repositories/reporte.repository');
const { httpError } = require('../middlewares/validators');
const { fecha,idOpcional } = require('./parametros');
const actividad = require('./actividad.service');
const { permisosDe } = require('../middlewares/permisos');

const ENTIDADES = { paciente:'Paciente',usuario:'Usuario',medico:'Profesional',especialidad:'Especialidad',
  horario:'Horario',cita:'Cita',atencion:'Atención',sede:'Sede' };
const OPERACIONES = { INSERT:'Alta',UPDATE:'Actualización',DELETE:'Eliminación' };

async function generar(q) {
  const inicio = fecha(q.inicio,'el inicio');
  const fin = fecha(q.fin,'el fin');
  if (fin < inicio || Date.parse(fin)-Date.parse(inicio)>366*86400000) throw httpError(400, 'Selecciona un periodo de hasta un año.');
  if (q.estado && !['PROGRAMADA','ATENDIDA','CANCELADA'].includes(q.estado)) throw httpError(400, 'Selecciona un estado válido.');
  const filas = await repo.generar({ inicio,fin,sede:idOpcional(q.sede,'Sede'),especialidad:idOpcional(q.especialidad,'Especialidad'),
    medico:idOpcional(q.medico,'Médico'),estado:q.estado||null });
  filas.actividad = filas.actividad.map((r) => ({ entidad:ENTIDADES[r.entidad] || 'Registro', actividad:OPERACIONES[r.operacion], eventos:r.eventos }));
  return filas;
}

const TIPOS = ['por_periodo','por_sede','por_medico','por_especialidad','pacientes','actividad'];

function csvCampo(valor) {
  const t = String(valor ?? '');
  const neutro = /^[\s\uFEFF\u200B]*[=+@\-]/.test(t) ? "'" + t : t;
  return '"' + neutro.replaceAll('"','""') + '"';
}

async function csv(q) {
  if (!TIPOS.includes(q.tipo)) throw httpError(400, 'Selecciona el reporte que quieres descargar.');
  const reporte = await generar(q);
  const columnas = q.tipo === 'actividad' ? ['entidad','actividad','eventos']
    : q.tipo === 'pacientes' ? ['nombre','registrados','sin_fecha'] : ['nombre','citas','atendidas','canceladas'];
  const filas = [columnas,...reporte[q.tipo].map((f) => columnas.map((c) => f[c]))];
  return '\uFEFF' + filas.map((fila) => fila.map(csvCampo).join(',')).join('\r\n') + '\r\n';
}

async function resumen(cuenta) {
  const puedeVerActividad=permisosDe(cuenta.rol).includes('actividad');
  const [indicadores,recientes]=await Promise.all([repo.resumen(cuenta),puedeVerActividad ? actividad.recientes() : null]);
  return recientes ? {...indicadores,actividad_reciente:recientes} : indicadores;
}

module.exports = { generar,csv,resumen };
