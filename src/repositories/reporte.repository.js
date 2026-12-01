const { query } = require('../config/database');

const CONSULTA_PROXIMA = `
    SELECT c.id_cita,c.fecha_hora,p.nombres||' '||p.apellidos AS paciente
    FROM (
      SELECT id_cita,id_paciente,fecha_hora FROM v_cita
      WHERE id_sede=$1 AND ($2::int IS NULL OR id_medico=$2)
        AND estado='PROGRAMADA' AND fecha_hora>=CURRENT_TIMESTAMP AT TIME ZONE 'America/Lima'
      ORDER BY fecha_hora,id_cita LIMIT 1
    ) c JOIN paciente_publico p USING(id_paciente)
  `;

async function proximaCita(idSede, idMedico) {
  const { rows: [cita] } = await query(CONSULTA_PROXIMA,[idSede,idMedico]);
  return cita || null;
}

async function resumen(cuenta) {
  const { rows: [resultado] } = await query(`
    WITH agenda AS (
      SELECT id_paciente,estado,fecha_hora FROM v_cita
      WHERE ($1::smallint IS NULL OR id_sede=$1) AND ($2::int IS NULL OR id_medico=$2)
    ), hoy AS (SELECT (now() AT TIME ZONE 'America/Lima')::date AS fecha),
    jornada AS (SELECT count(*)::int AS hoy_total,
      count(*) FILTER(WHERE estado='PROGRAMADA')::int AS hoy_programadas,
      count(*) FILTER(WHERE estado='ATENDIDA')::int AS hoy_atendidas,
      count(*) FILTER(WHERE estado='CANCELADA')::int AS hoy_canceladas,
      count(DISTINCT id_paciente) FILTER(WHERE estado='PROGRAMADA')::int AS pacientes_pendientes
      FROM agenda CROSS JOIN hoy WHERE fecha_hora>=hoy.fecha AND fecha_hora<hoy.fecha+1)
    SELECT (CASE WHEN $2::int IS NULL THEN
      (SELECT count(*) FROM paciente_publico WHERE ($1::smallint IS NULL OR id_sede_registro=$1))
      ELSE (SELECT count(DISTINCT id_paciente) FROM agenda WHERE estado<>'CANCELADA') END)::int AS pacientes,
      (SELECT count(*)::int FROM agenda) AS citas,
      (SELECT count(*)::int FROM medico m JOIN especialidad e USING(id_especialidad)
        WHERE m.activo AND e.activa AND ($1::smallint IS NULL OR m.id_sede=$1)
          AND ($2::int IS NULL OR m.id_medico=$2)) AS medicos,
      hoy.fecha AS fecha,(SELECT nombre FROM sede WHERE id_sede=$1) AS sede,
      (SELECT e.nombre FROM medico m JOIN especialidad e USING(id_especialidad) WHERE m.id_medico=$2) AS especialidad,
      (SELECT m.nombres||' '||m.apellidos FROM medico m WHERE m.id_medico=$2) AS profesional,
      (SELECT count(*)::int FROM sede) AS sedes,
      jornada.*,
      (SELECT count(*)::int FROM medico m JOIN especialidad e USING(id_especialidad) WHERE m.activo AND e.activa
        AND ($1::smallint IS NULL OR m.id_sede=$1) AND ($2::int IS NULL OR m.id_medico=$2)
        AND NOT EXISTS (SELECT 1 FROM medico_horario h WHERE h.id_medico=m.id_medico AND h.activo)) AS sin_horario,
      (SELECT count(*)::int FROM atencion_medica WHERE id_medico=$2 AND id_sede=$1
        AND creado_en>=(hoy.fecha::timestamp AT TIME ZONE 'America/Lima')
        AND creado_en<((hoy.fecha+1)::timestamp AT TIME ZONE 'America/Lima')) AS atenciones_registradas
    FROM hoy CROSS JOIN jornada
  `, [cuenta.id_sede,cuenta.id_medico]);
  const { rol, id_sede, id_medico } = cuenta;
  if (rol === 'recepcion' || rol === 'medico') {
    delete resultado.sedes;
    const [jornada,proxima] = await Promise.all([query(`SELECT c.id_cita,c.id_paciente,c.fecha_hora,c.estado,
      p.nombres||' '||p.apellidos AS paciente,m.nombres||' '||m.apellidos AS medico,
      c.fecha_hora<=now() AT TIME ZONE 'America/Lima' AND c.estado<>'CANCELADA' AND a.id_atencion IS NULL AS puede_atender
      FROM v_cita c JOIN paciente_publico p USING(id_paciente) JOIN medico m USING(id_medico)
      LEFT JOIN atencion_medica a ON $2::int IS NOT NULL AND a.id_sede=c.id_sede AND a.id_cita=c.id_cita
      WHERE c.id_sede=$1 AND ($2::int IS NULL OR c.id_medico=$2)
        AND c.fecha_hora >= $3::date AND c.fecha_hora < $3::date+1
      ORDER BY c.fecha_hora,c.id_cita LIMIT 12`,[id_sede,id_medico,resultado.fecha]),proximaCita(id_sede,id_medico)]);
    resultado.agenda=jornada.rows.map(({puede_atender,...c})=>id_medico ? {...c,puede_atender} : c);
    resultado.proxima_cita=proxima;
  } else {
    const [sedes,tendencia] = await Promise.all([
      query(`SELECT s.nombre,count(c.id_cita)::int AS total,
        count(*) FILTER(WHERE c.estado='ATENDIDA')::int AS atendidas,
        count(*) FILTER(WHERE c.estado='CANCELADA')::int AS canceladas
        FROM sede s LEFT JOIN v_cita c ON c.id_sede=s.id_sede AND c.fecha_hora >= $1::date-29 AND c.fecha_hora<$1::date+1
        GROUP BY s.id_sede ORDER BY s.nombre`,[resultado.fecha]),
      query(`SELECT d.dia::date AS fecha,count(c.id_cita)::int AS total,
        count(*) FILTER(WHERE c.estado='ATENDIDA')::int AS atendidas,
        count(*) FILTER(WHERE c.estado='CANCELADA')::int AS canceladas
        FROM generate_series(($1::date-6)::timestamp,$1::date::timestamp,'1 day'::interval) d(dia)
        LEFT JOIN v_cita c ON c.fecha_hora>=d.dia AND c.fecha_hora<d.dia+'1 day'::interval
        GROUP BY d.dia ORDER BY d.dia`,[resultado.fecha])
    ]);
    resultado.por_sede=sedes.rows;
    resultado.tendencia=tendencia.rows;
  }
  return resultado;
}

function consultaReporte(historica) {
  const referencia = historica
    ? `CASE WHEN c.estado='ATENDIDA' THEN a.id_especialidad_atencion ELSE c.id_especialidad_programada END`
    : 'm.id_especialidad';
  return `
    WITH agenda_base AS (
      SELECT c.id_medico,c.id_sede,c.fecha_hora,c.estado,coalesce(e.nombre,'Sin dato histórico') AS especialidad,
        m.nombres||' '||m.apellidos AS medico,s.nombre AS sede
      FROM v_cita c JOIN medico m USING(id_medico)
      ${historica ? `LEFT JOIN atencion_medica a ON c.estado='ATENDIDA' AND a.id_cita=c.id_cita AND a.id_sede=c.id_sede` : ''}
      LEFT JOIN especialidad e ON e.id_especialidad=${referencia} JOIN sede s ON s.id_sede=c.id_sede
      WHERE c.fecha_hora >= $1::date AND c.fecha_hora < $2::date+1
        AND ($3::smallint IS NULL OR c.id_sede=$3)
        AND ($4::int IS NULL OR e.id_especialidad=$4) AND ($5::int IS NULL OR c.id_medico=$5)
    ),
    agenda AS (SELECT * FROM agenda_base WHERE ($6::text IS NULL OR estado=$6)),
    por_sede AS (
      SELECT sede AS nombre,count(*)::int AS citas,count(*) FILTER(WHERE estado='ATENDIDA')::int AS atendidas,
        count(*) FILTER(WHERE estado='CANCELADA')::int AS canceladas FROM agenda GROUP BY id_sede,sede
    ),
    por_medico AS (
      SELECT medico AS nombre,count(*)::int AS citas,count(*) FILTER(WHERE estado='ATENDIDA')::int AS atendidas,
        count(*) FILTER(WHERE estado='CANCELADA')::int AS canceladas FROM agenda GROUP BY id_medico,medico
    ),
    por_especialidad AS (
      SELECT especialidad AS nombre,count(*)::int AS citas,count(*) FILTER(WHERE estado='ATENDIDA')::int AS atendidas,
        count(*) FILTER(WHERE estado='CANCELADA')::int AS canceladas FROM agenda GROUP BY especialidad
    ),
    por_periodo AS (
      SELECT to_char(date_trunc('month',fecha_hora),'YYYY-MM') AS nombre,count(*)::int AS citas,
        count(*) FILTER(WHERE estado='ATENDIDA')::int AS atendidas,count(*) FILTER(WHERE estado='CANCELADA')::int AS canceladas
      FROM agenda GROUP BY 1
    ),
    altas AS (
      SELECT s.nombre,count(*) FILTER (WHERE p.creado_en >= ($1::date::timestamp AT TIME ZONE 'America/Lima')
        AND p.creado_en < (($2::date+1)::timestamp AT TIME ZONE 'America/Lima'))::int AS registrados,
        count(*) FILTER (WHERE p.creado_en IS NULL)::int AS sin_fecha
      FROM paciente_publico p JOIN sede s ON s.id_sede=p.id_sede_registro
      WHERE ($3::smallint IS NULL OR p.id_sede_registro=$3) GROUP BY s.id_sede
    ),
    actividad AS (
      SELECT entidad,operacion,count(*)::int AS eventos FROM nexo_auditoria
      WHERE fecha>=($1::date::timestamp AT TIME ZONE 'America/Lima') AND fecha<(($2::date+1)::timestamp AT TIME ZONE 'America/Lima')
        AND ($3::smallint IS NULL OR id_sede=$3)
      GROUP BY entidad,operacion
    )
    SELECT row_to_json(t) AS indicadores,
      coalesce((SELECT json_agg(r ORDER BY r.nombre) FROM por_sede r),'[]') AS por_sede,
      coalesce((SELECT json_agg(r ORDER BY r.citas DESC,r.nombre) FROM por_medico r),'[]') AS por_medico,
      coalesce((SELECT json_agg(r ORDER BY r.citas DESC,r.nombre) FROM por_especialidad r),'[]') AS por_especialidad,
      coalesce((SELECT json_agg(r ORDER BY r.nombre) FROM por_periodo r),'[]') AS por_periodo,
      coalesce((SELECT json_agg(r ORDER BY r.nombre) FROM altas r),'[]') AS pacientes,
      coalesce((SELECT json_agg(r ORDER BY r.entidad,r.operacion) FROM actividad r),'[]') AS actividad
    FROM (SELECT count(*)::int AS citas,count(*) FILTER(WHERE estado='PROGRAMADA')::int AS programadas,
      count(*) FILTER(WHERE estado='ATENDIDA')::int AS atendidas,count(*) FILTER(WHERE estado='CANCELADA')::int AS canceladas,
      (SELECT coalesce(round(100.0*count(*) FILTER(WHERE estado='CANCELADA')/nullif(count(*),0),1),0) FROM agenda_base) AS tasa_cancelacion,
      (SELECT count(*)::int FROM agenda_base) AS base_cancelacion,
      (SELECT count(*)::int FROM medico m JOIN especialidad e USING(id_especialidad) WHERE m.activo AND e.activa
       AND ($3::smallint IS NULL OR m.id_sede=$3) AND ($4::int IS NULL OR m.id_especialidad=$4)
       AND ($5::int IS NULL OR m.id_medico=$5)) AS medicos_activos,
      (SELECT count(*)::int FROM paciente_publico WHERE ($3::smallint IS NULL OR id_sede_registro=$3)) AS pacientes_totales
      FROM agenda) t
  `;
}

async function generar({ inicio,fin,sede,especialidad,medico,estado }) {
  const { rows: [{ historica }] } = await query(`SELECT EXISTS (SELECT 1 FROM pg_attribute
    WHERE attrelid='public.v_cita'::regclass AND attname='id_especialidad_programada' AND NOT attisdropped) AS historica`);
  const { rows: [fila] } = await query(consultaReporte(historica),[inicio,fin,sede,especialidad,medico,estado]);
  return { ...fila, criterio_especialidad: historica ? 'registrada' : 'actual' };
}

module.exports = { resumen,generar,CONSULTA_PROXIMA,consultaReporte };
