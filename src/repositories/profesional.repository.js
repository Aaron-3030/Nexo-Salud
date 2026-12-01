const { query, tx } = require('../config/database');
const { httpError } = require('../middlewares/validators');

const CAMPOS = `m.id_medico,m.nombres,m.apellidos,m.dni,m.colegiatura,m.telefono,m.correo,m.activo,
  m.id_sede,m.id_especialidad,m.creado_en,m.actualizado_en,e.nombre AS especialidad,
  s.nombre AS sede_nombre`;

async function medicos({ q, sede, especialidad, activo, desde }) {
  const { rows } = await query(`
    SELECT ${CAMPOS} FROM medico m JOIN especialidad e USING(id_especialidad) JOIN sede s USING(id_sede)
    WHERE ($1::text IS NULL OR strpos(lower(concat_ws(' ',m.nombres,m.apellidos,m.dni,m.colegiatura)),lower($1))>0)
      AND ($2::smallint IS NULL OR m.id_sede=$2) AND ($3::integer IS NULL OR m.id_especialidad=$3)
      AND ($4::boolean IS NULL OR m.activo=$4) AND m.id_medico>$5
    ORDER BY m.id_medico LIMIT 51
  `, [q, sede, especialidad, activo, desde]);
  return rows;
}

async function citasFuturas(client, ids) {
  const { rows: [resultado] } = await client.query(`SELECT count(*)::int AS total FROM v_cita
    WHERE id_medico=ANY($1::int[]) AND estado='PROGRAMADA' AND fecha_hora>=now() AT TIME ZONE 'America/Lima'`, [ids]);
  return resultado.total;
}

function impedirCambiosConCitas(total) {
  if (total) throw httpError(409, `${total} cita(s) futura(s) quedarían afectadas. Reprograma o cancela esas citas antes de guardar.`);
}

async function conservaColumnaAnterior(client) {
  // Mantiene operativa una instalación que aún espera la migración 13.
  await client.query('LOCK TABLE public.medico IN ROW EXCLUSIVE MODE');
  const {rows:[{existe}]}=await client.query(`SELECT EXISTS (SELECT 1 FROM pg_attribute
    WHERE attrelid='public.medico'::regclass AND attname='especialidad' AND NOT attisdropped) AS existe`);
  return existe;
}

async function guardarMedico(id, d) {
  const params = [d.nombres,d.apellidos,d.dni,d.colegiatura,d.telefono,d.correo,d.activo,d.id_especialidad,d.id_sede];
  return tx(async (client) => {
    const compatibilidad=await conservaColumnaAnterior(client);
    if (!id) {
      const { rows } = await client.query(`
        INSERT INTO medico(nombres,apellidos,dni,colegiatura,telefono,correo,activo,id_especialidad,id_sede${compatibilidad ? ',especialidad' : ''})
        SELECT $1,$2,$3,$4,$5,$6,$7,$8,$9${compatibilidad ? ',nombre' : ''} FROM especialidad
        WHERE id_especialidad=$8 AND activa RETURNING id_medico
      `, params);
      return rows[0];
    }
    const { rows: [actual] } = await client.query('SELECT id_sede,activo,id_especialidad FROM medico WHERE id_medico=$1 FOR NO KEY UPDATE',[id]);
    if (!actual) return undefined;
    const { rows: [especialidad] } = await client.query('SELECT activa FROM especialidad WHERE id_especialidad=$1 FOR SHARE',[d.id_especialidad]);
    if ((!d.activo && actual.activo) || d.id_sede!==actual.id_sede || (d.activo && !especialidad?.activa)) {
      impedirCambiosConCitas(await citasFuturas(client,[id]));
    }
    const { rows } = await client.query(`
    UPDATE medico SET nombres=$1,apellidos=$2,dni=COALESCE($3,medico.dni),colegiatura=$4,telefono=$5,correo=$6,
      activo=$7,id_especialidad=$8,id_sede=$9${compatibilidad ? ',especialidad=e.nombre' : ''},actualizado_en=now()
    FROM especialidad e WHERE id_medico=$10 AND e.id_especialidad=$8 AND (e.activa OR (medico.id_especialidad=$8 AND (medico.activo OR NOT $7)))
    RETURNING medico.id_medico
    `, [...params,id]);
    if (rows[0] && actual.activo && !d.activo) {
      await client.query('UPDATE nexo_usuario SET version_sesion=version_sesion+1 WHERE id_medico=$1',[id]);
    }
    return rows[0];
  });
}

async function especialidades({ incluirInactivas = false, idSede = null, idMedico = null } = {}) {
  const { rows } = await query(`
    SELECT e.id_especialidad,e.nombre,e.activa,count(m.id_medico)::int AS medicos
    FROM especialidad e LEFT JOIN medico m ON m.id_especialidad=e.id_especialidad
      AND ($2::smallint IS NULL OR m.id_sede=$2) AND ($3::int IS NULL OR m.id_medico=$3)
    WHERE ($1 OR (e.activa AND (m.activo OR (m.id_medico IS NULL AND $2::smallint IS NULL AND $3::int IS NULL))))
    GROUP BY e.id_especialidad ORDER BY e.nombre
  `, [incluirInactivas,idSede,idMedico]);
  return rows;
}

async function guardarEspecialidad(id, nombre, activa) {
  if (!id) return (await query('INSERT INTO especialidad(nombre,activa) VALUES ($1,$2) RETURNING id_especialidad',[nombre,activa])).rows[0];
  return tx(async (client) => {
    const compatibilidad=await conservaColumnaAnterior(client);
    await client.query('SELECT id_medico FROM medico WHERE id_especialidad=$1 ORDER BY id_medico FOR NO KEY UPDATE',[id]);
    const {rows:[actual]}=await client.query('SELECT nombre,activa FROM especialidad WHERE id_especialidad=$1 FOR UPDATE',[id]);
    if (!actual) return undefined;
    if (actual.activa && !activa) {
      const {rows}=await client.query('SELECT id_medico FROM medico WHERE id_especialidad=$1',[id]);
      impedirCambiosConCitas(await citasFuturas(client,rows.map((m)=>m.id_medico)));
    }
    const {rows}=await client.query('UPDATE especialidad SET nombre=$2,activa=$3 WHERE id_especialidad=$1 RETURNING id_especialidad',[id,nombre,activa]);
    if (compatibilidad && actual.nombre!==nombre) await client.query('UPDATE medico SET especialidad=$2 WHERE id_especialidad=$1 AND especialidad IS DISTINCT FROM $2',[id,nombre]);
    return rows[0];
  });
}

async function horarios(id) {
  const { rows } = await query('SELECT * FROM medico_horario WHERE id_medico=$1 ORDER BY dia,inicio_min,id_horario', [id]);
  return rows;
}

async function guardarHorario(idMedico, idHorario, d) {
  return tx(async (client) => {
    const { rows: [medico] } = await client.query('SELECT id_sede FROM medico WHERE id_medico=$1 FOR NO KEY UPDATE', [idMedico]);
    if (!medico) return undefined;
    const anterior = idHorario ? (await client.query('SELECT * FROM medico_horario WHERE id_medico=$1 AND id_horario=$2',[idMedico,idHorario])).rows[0] : null;
    const valores = [idMedico,medico.id_sede,d.dia,d.inicio_min,d.fin_min,d.intervalo_min,d.activo];
    const { rows } = idHorario ? await client.query(`
      UPDATE medico_horario SET id_sede=$2,dia=$3,inicio_min=$4,fin_min=$5,intervalo_min=$6,activo=$7
      WHERE id_medico=$1 AND id_horario=$8 RETURNING *
    `, [...valores,idHorario]) : await client.query(`
      INSERT INTO medico_horario(id_medico,id_sede,dia,inicio_min,fin_min,intervalo_min,activo)
      VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *
    `, valores);
    if (rows[0] && anterior?.activo) {
      const {rows:[impacto]}=await client.query(`WITH futuros AS (
        SELECT extract(isodow FROM fecha_hora)::int AS dia,
          (extract(hour FROM fecha_hora)*60+extract(minute FROM fecha_hora))::int AS minuto
        FROM v_cita WHERE id_medico=$1 AND id_sede=$2 AND estado='PROGRAMADA' AND fecha_hora>=now() AT TIME ZONE 'America/Lima'
      ) SELECT count(*)::int AS total FROM futuros f
        WHERE f.dia=$3 AND f.minuto>=$4 AND f.minuto+$6<=$5 AND (f.minuto-$4)%$6=0
        AND NOT EXISTS (SELECT 1 FROM medico_horario h WHERE h.id_medico=$1 AND h.id_sede=$2 AND h.activo
          AND h.dia=f.dia AND h.intervalo_min=$6 AND f.minuto>=h.inicio_min
          AND f.minuto+h.intervalo_min<=h.fin_min AND (f.minuto-h.inicio_min)%h.intervalo_min=0)`,
      [idMedico,medico.id_sede,anterior.dia,anterior.inicio_min,anterior.fin_min,anterior.intervalo_min]);
      impedirCambiosConCitas(impacto.total);
    }
    return rows[0];
  });
}

async function disponibles(id, fecha, fragmento) {
  const { rows } = await query(`
    WITH opciones AS (
      SELECT $2::date+make_interval(mins=>minuto) AS inicio, h.intervalo_min
      FROM medico_horario h JOIN medico m USING(id_medico,id_sede)
      JOIN especialidad e USING(id_especialidad)
      CROSS JOIN LATERAL generate_series(h.inicio_min::integer,h.fin_min-h.intervalo_min,h.intervalo_min::integer) AS minuto
      WHERE m.id_medico=$1 AND m.activo AND e.activa AND h.activo
        AND h.dia=extract(isodow FROM $2::date)
    )
    SELECT inicio AS fecha_hora, intervalo_min FROM opciones o
    WHERE inicio >= (now() AT TIME ZONE 'America/Lima')
      AND NOT EXISTS (
        SELECT 1 FROM ${fragmento} c WHERE c.id_medico=$1 AND c.estado<>'CANCELADA'
          AND c.fecha_hora<o.inicio+make_interval(mins=>o.intervalo_min)
          AND c.fecha_hora+make_interval(mins=>coalesce(c.duracion_min,30))>o.inicio
      )
    ORDER BY inicio
  `, [id,fecha]);
  return rows;
}

module.exports = { medicos, guardarMedico, especialidades, guardarEspecialidad, horarios, guardarHorario, disponibles };
