const { query } = require('../config/database');

async function listar({ usuario, sede, operacion, inicio, fin, desde, limite = 51 }) {
  const { rows } = await query(`
    SELECT a.id_evento,a.fecha,a.operacion,a.entidad,a.id_registro,a.campos,a.accion,
      u.usuario,u.nombre AS responsable,s.nombre AS sede
    FROM nexo_auditoria a LEFT JOIN nexo_usuario u USING(id_usuario) LEFT JOIN sede s ON s.id_sede=a.id_sede
    WHERE ($1::int IS NULL OR a.id_usuario=$1)
      AND ($2::smallint IS NULL OR a.id_sede=$2)
      AND ($3::text IS NULL OR a.operacion=$3)
      AND ($4::date IS NULL OR a.fecha>=($4::date::timestamp AT TIME ZONE 'America/Lima'))
      AND ($5::date IS NULL OR a.fecha<(($5::date+1)::timestamp AT TIME ZONE 'America/Lima'))
      AND ($6::bigint IS NULL OR a.id_evento<$6)
    ORDER BY a.id_evento DESC LIMIT $7
  `, [usuario,sede,operacion,inicio,fin,desde,limite]);
  return rows;
}

async function obtener(id) {
  const { rows } = await query(`
    SELECT a.id_evento,a.fecha,a.operacion,a.entidad,a.id_registro,a.campos,a.accion,
      u.usuario,u.nombre AS responsable,s.nombre AS sede
    FROM nexo_auditoria a LEFT JOIN nexo_usuario u USING(id_usuario)
    LEFT JOIN sede s ON s.id_sede=a.id_sede WHERE a.id_evento=$1
  `, [id]);
  return rows[0];
}

async function responsables() {
  const { rows } = await query('SELECT id_usuario,usuario,nombre FROM nexo_usuario ORDER BY nombre,usuario');
  return rows;
}

module.exports = { listar, obtener, responsables };
