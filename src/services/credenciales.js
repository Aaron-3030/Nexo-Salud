const { randomBytes, scrypt, timingSafeEqual } = require('node:crypto');
const { promisify } = require('node:util');

const derivar = promisify(scrypt);
const parametros = { N: 65536, r: 8, p: 2, maxmem: 96 * 1024 * 1024 };
const formato = 'scrypt-v1';
const salFicticia = Buffer.alloc(16);

async function crearHash(clave) {
  const sal = randomBytes(16);
  const hash = await derivar(clave, sal, 32, parametros);
  return [formato, sal.toString('hex'), hash.toString('hex')].join('$');
}

async function comprobarClave(clave, almacenada) {
  const partes = /^scrypt-v1\$([0-9a-f]{32})\$([0-9a-f]{64})$/.exec(almacenada || '');
  const sal = partes ? Buffer.from(partes[1], 'hex') : salFicticia;
  const hash = await derivar(clave, sal, 32, parametros);
  return Boolean(partes && timingSafeEqual(hash, Buffer.from(partes[2], 'hex')));
}

module.exports = { crearHash, comprobarClave };
