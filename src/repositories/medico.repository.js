const { query } = require('../config/database');

async function consultar({ idSede, idMedico, detalle = false } = {}) {
  const valores = [];
  const filtros = [];
  if (idSede !== undefined) {
    valores.push(idSede);
    filtros.push('m.id_sede = $' + valores.length);
  }
  if (idMedico !== undefined) {
    valores.push(idMedico);
    filtros.push('m.id_medico = $' + valores.length);
  }
  if (!detalle) filtros.push('m.activo AND e.activa');
  const { rows } = await query(`
    SELECT m.id_medico, ${detalle ? 'm.nombres, m.apellidos,' : ''}
           m.nombres || ' ' || m.apellidos AS nombre,
           e.nombre AS especialidad, m.id_especialidad,
           ${detalle ? 'm.activo,' : ''} m.id_sede, s.nombre AS sede_nombre
    FROM medico m JOIN sede s ON s.id_sede=m.id_sede
    JOIN especialidad e ON e.id_especialidad=m.id_especialidad
    ${filtros.length ? 'WHERE ' + filtros.join(' AND ') : ''}
    ORDER BY m.nombres, m.apellidos, m.id_medico
  `, valores);
  return rows;
}

async function obtenerPorId(idMedico) {
  return (await consultar({ idMedico, detalle:true }))[0] || null;
}

module.exports = {
  obtenerTodos: () => consultar(),
  obtenerPorSede: (idSede,idMedico) => consultar({idSede,idMedico}),
  obtenerPorId
};
