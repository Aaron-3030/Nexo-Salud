const fs = require('node:fs');
const { closePool, tx } = require('../src/config/database');
const { crear } = require('../src/repositories/usuario.repository');
const { crearHash } = require('../src/services/credenciales');
const { validarClave, validarIdentidad } = require('../src/services/usuario.service');

async function iniciar() {
  const [usuario, nombre] = process.argv.slice(2);
  const identidad = validarIdentidad({ usuario, nombre });
  const clave = validarClave(fs.readFileSync(0, 'utf8').replace(/\r?\n$/, ''));
  const claveHash = await crearHash(clave);
  const cuenta = await tx(async (client) => {
    await client.query('SELECT pg_advisory_xact_lock(1200801)');
    const existe = await client.query("SELECT 1 FROM nexo_usuario WHERE rol='administrador' AND activo LIMIT 1");
    if (existe.rowCount) throw new Error('Ya existe un administrador activo. Usa el módulo Usuarios y permisos.');
    return crear({ ...identidad, claveHash, rol: 'administrador', id_sede: null, id_medico: null }, client);
  });
  console.log('Cuenta inicial creada para el usuario ' + cuenta.usuario + '.');
}

iniciar().catch((error) => {
  console.error(error.code ? 'No se pudo crear la cuenta inicial. Comprueba la migración y el nombre de usuario.' : error.message);
  process.exitCode = 1;
}).finally(closePool);
