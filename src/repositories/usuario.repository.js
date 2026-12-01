const { query, tx } = require('../config/database');

const PUBLICO = 'id_usuario, usuario, nombre, rol, activo, id_sede, id_medico, creado_en, actualizado_en';

async function autenticar(usuario) {
  const { rows } = await query(`SELECT u.*, (u.activo AND (u.id_medico IS NULL OR m.activo)) AS acceso_activo
    FROM nexo_usuario u LEFT JOIN medico m USING(id_medico) WHERE u.usuario=$1`, [usuario]);
  return rows[0];
}

async function guardarSesion(tokenHash, cuenta, vence) {
  await tx(async (client) => {
    await client.query('DELETE FROM nexo_sesion WHERE vence_en <= now()');
    await client.query(
      'INSERT INTO nexo_sesion (token_hash, id_usuario, version_sesion, vence_en) VALUES ($1,$2,$3,$4)',
      [tokenHash, cuenta.id_usuario, cuenta.version_sesion, vence]
    );
  });
}

async function recuperarSesion(tokenHash) {
  const { rows } = await query(`
    SELECT u.id_usuario, u.usuario, u.nombre, u.rol, u.id_sede, u.id_medico
    FROM nexo_sesion s JOIN nexo_usuario u USING (id_usuario) LEFT JOIN medico m ON m.id_medico=u.id_medico
    WHERE s.token_hash=$1 AND s.vence_en>now() AND u.activo AND s.version_sesion=u.version_sesion
      AND (u.id_medico IS NULL OR m.activo)
  `, [tokenHash]);
  return rows[0];
}

async function retirarSesion(tokenHash) {
  await query('DELETE FROM nexo_sesion WHERE token_hash=$1', [tokenHash]);
}

async function listar(filtros) {
  const { rows } = await query(`
    SELECT u.id_usuario,u.usuario,u.nombre,u.rol,u.activo,u.id_sede,u.id_medico,u.creado_en,u.actualizado_en,
      s.nombre AS sede_nombre, m.nombres || ' ' || m.apellidos AS profesional_nombre, m.activo AS profesional_activo
    FROM nexo_usuario u LEFT JOIN sede s ON s.id_sede=u.id_sede LEFT JOIN medico m ON m.id_medico=u.id_medico
    WHERE ($1::text IS NULL OR strpos(lower(u.usuario || ' ' || u.nombre), lower($1))>0)
      AND ($2::text IS NULL OR u.rol=$2) AND ($3::boolean IS NULL OR u.activo=$3)
      AND u.id_usuario>$4 ORDER BY u.id_usuario LIMIT 51
  `, [filtros.q, filtros.rol, filtros.activo, filtros.desde]);
  return rows;
}

async function crear(datos, cliente = { query }) {
  const { rows } = await cliente.query(`
    INSERT INTO nexo_usuario (usuario,nombre,clave_hash,rol,id_sede,id_medico)
    VALUES ($1,$2,$3,$4,$5,$6) RETURNING ${PUBLICO}
  `, [datos.usuario, datos.nombre, datos.claveHash, datos.rol, datos.id_sede, datos.id_medico]);
  return rows[0];
}

async function editar(id, datos) {
  return tx(async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(1200801)');
    const { rows: [actual] } = await client.query('SELECT rol, activo FROM nexo_usuario WHERE id_usuario=$1', [id]);
    if (!actual) return {};
    if (actual.rol === 'administrador' && actual.activo && (datos.rol !== 'administrador' || !datos.activo)) {
      const { rowCount } = await client.query("SELECT 1 FROM nexo_usuario WHERE activo AND rol='administrador' AND id_usuario<>$1 LIMIT 1", [id]);
      if (!rowCount) return { ultimoAdministrador: true };
    }
    const { rows } = await client.query(`
      UPDATE nexo_usuario SET nombre=$2, rol=$3, activo=$4, id_sede=$5, id_medico=$6,
        version_sesion=version_sesion+1, actualizado_en=now()
      WHERE id_usuario=$1 RETURNING ${PUBLICO}
    `, [id, datos.nombre, datos.rol, datos.activo, datos.id_sede, datos.id_medico]);
    return { cuenta: rows[0] };
  });
}

async function cambiarClave(id, claveHash, version) {
  const { rowCount } = await query(`
    UPDATE nexo_usuario SET clave_hash=$2, version_sesion=version_sesion+1, actualizado_en=now()
    WHERE id_usuario=$1 AND activo AND ($3::integer IS NULL OR version_sesion=$3)
  `, [id, claveHash, version]);
  return rowCount > 0;
}

module.exports = { autenticar, guardarSesion, recuperarSesion, retirarSesion, listar, crear, editar, cambiarClave };
