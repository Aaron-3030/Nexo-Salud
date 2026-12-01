const { query, tx } = require('../config/database');
const { obtenerNombreTablaPorSede } = require('./cita.repository');

async function pacientes(cuenta, q) {
  const tabla = obtenerNombreTablaPorSede(cuenta.id_sede);
  if (!tabla) return [];
  const { rows } = await query(`
    SELECT p.id_paciente,p.nombres,p.apellidos FROM paciente_publico p
    WHERE EXISTS (SELECT 1 FROM ${tabla} c WHERE c.id_medico=$1 AND c.id_paciente=p.id_paciente AND c.estado<>'CANCELADA')
      AND ($2::text IS NULL OR strpos(lower(p.nombres || ' ' || p.apellidos),lower($2))>0)
    ORDER BY p.apellidos,p.nombres,p.id_paciente LIMIT 50
  `, [cuenta.id_medico,q]);
  return rows;
}

const RESUMEN = `a.id_atencion,a.id_cita,a.id_paciente,a.fecha_hora,a.version,a.motivo,
  m.nombres || ' ' || m.apellidos AS medico,s.nombre AS sede`;
const RELACIONES = 'FROM atencion_medica a JOIN medico m USING(id_medico) JOIN sede s ON s.id_sede=a.id_sede';

async function listar(cuenta, filtros) {
  const { rows } = await query(`
    SELECT ${RESUMEN} ${RELACIONES}
    WHERE a.id_medico=$1 AND a.id_sede=$2 AND a.id_paciente=$3
      AND ($4::date IS NULL OR a.fecha_hora >= $4::date)
      AND ($5::date IS NULL OR a.fecha_hora < $5::date+1)
      AND ($6::int IS NULL OR (a.fecha_hora,a.id_atencion) < (
        SELECT fecha_hora,id_atencion FROM atencion_medica
        WHERE id_atencion=$6 AND id_medico=$1 AND id_sede=$2 AND id_paciente=$3
      ))
    ORDER BY a.fecha_hora DESC,a.id_atencion DESC LIMIT 51
  `, [cuenta.id_medico,cuenta.id_sede,filtros.idPaciente,filtros.inicio,filtros.fin,filtros.desde]);
  return rows;
}

async function obtener(cuenta, id) {
  const { rows } = await query(`
    SELECT ${RESUMEN},a.sintomas,a.diagnostico,a.tratamiento,a.observaciones,a.seguimiento,
      (SELECT jsonb_agg(jsonb_build_object('version',r.version_anterior,'justificacion',r.justificacion,'fecha',r.fecha)
        ORDER BY r.version_anterior DESC) FROM atencion_revision r WHERE r.id_atencion=a.id_atencion) AS correcciones
    ${RELACIONES} WHERE a.id_medico=$1 AND a.id_sede=$2 AND a.id_atencion=$3
  `, [cuenta.id_medico,cuenta.id_sede,id]);
  return rows[0];
}

async function registrar(cuenta, datos) {
  const tabla = obtenerNombreTablaPorSede(cuenta.id_sede);
  if (!tabla) return { error: 'cita' };
  return tx(async (client) => {
    const { rows: [cita] } = await client.query(`
      SELECT id_cita,id_paciente,id_medico,id_sede,estado,motivo,fecha_hora
      FROM ${tabla} WHERE id_cita=$1 AND id_medico=$2 AND id_sede=$3 FOR UPDATE
    `, [datos.idCita,cuenta.id_medico,cuenta.id_sede]);
    if (!cita || cita.estado === 'CANCELADA') return { error: 'cita' };
    if (cita.id_paciente !== datos.idPaciente) return { error: 'paciente' };
    const { rowCount } = await client.query(`SELECT 1 FROM ${tabla} WHERE id_cita=$1 AND fecha_hora<=(now() AT TIME ZONE 'America/Lima')`, [cita.id_cita]);
    if (!rowCount) return { error: 'futura' };
    const { rows: [atencion] } = await client.query(`
      INSERT INTO atencion_medica(id_cita,id_paciente,id_medico,id_sede,registrado_por,fecha_hora,motivo,
        sintomas,diagnostico,tratamiento,observaciones,seguimiento)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
      ON CONFLICT (id_sede,id_cita) DO NOTHING RETURNING id_atencion
    `, [cita.id_cita,cita.id_paciente,cita.id_medico,cita.id_sede,cuenta.id_usuario,cita.fecha_hora,cita.motivo,
      datos.sintomas,datos.diagnostico,datos.tratamiento,datos.observaciones,datos.seguimiento]);
    if (!atencion) return { error: 'duplicada' };
    if (cita.estado === 'PROGRAMADA') {
      await client.query(`UPDATE ${tabla} SET estado='ATENDIDA' WHERE id_cita=$1`, [cita.id_cita]);
    }
    return atencion;
  });
}

async function corregir(cuenta, id, datos) {
  return tx(async (client) => {
    const { rows: [anterior] } = await client.query(`
      SELECT version,sintomas,diagnostico,tratamiento,observaciones,seguimiento FROM atencion_medica
      WHERE id_atencion=$1 AND id_medico=$2 AND id_sede=$3 FOR UPDATE
    `, [id,cuenta.id_medico,cuenta.id_sede]);
    if (!anterior) return { error: 'atencion' };
    if (anterior.version !== datos.version) return { error: 'version' };
    const { version,...contenido } = anterior;
    await client.query(`
      INSERT INTO atencion_revision(id_atencion,version_anterior,id_usuario,justificacion,contenido_anterior)
      VALUES ($1,$2,$3,$4,$5)
    `, [id,version,cuenta.id_usuario,datos.justificacion,contenido]);
    const { rows: [atencion] } = await client.query(`
      UPDATE atencion_medica SET sintomas=$2,diagnostico=$3,tratamiento=$4,observaciones=$5,seguimiento=$6,
        version=version+1,actualizado_en=now() WHERE id_atencion=$1 RETURNING id_atencion,version
    `, [id,datos.sintomas,datos.diagnostico,datos.tratamiento,datos.observaciones,datos.seguimiento]);
    return atencion;
  });
}

module.exports = { pacientes, listar, obtener, registrar, corregir };
