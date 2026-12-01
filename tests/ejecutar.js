// =====================================================================
// BD-CLINICA · Ejecutor de pruebas
// Archivo: tests/ejecutar.js
//
// Uso:  node tests/ejecutar.js unit api frontend
//
// Busca todos los archivos *.test.js de las carpetas indicadas y los ejecuta
// con el ejecutor de pruebas incluido en Node (node --test). Termina con código
// distinto de 0 si ALGUNA prueba falla, así que `npm test` falla de verdad.
// Se hace así (en lugar de pasar carpetas o comodines a `node --test`) porque
// el comportamiento de esas formas cambia entre versiones de Node y entre
// Windows y Linux.
// =====================================================================

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const carpetas = process.argv.slice(2);
if (carpetas.length === 0) {
  console.error('Indica al menos una carpeta de pruebas. Ejemplo: node tests/ejecutar.js unit api');
  process.exit(2);
}

if ((carpetas.includes('postgres') || carpetas.includes('e2e')) && !process.env.TEST_DATABASE_URL) {
  console.error('Configura TEST_DATABASE_URL con un PostgreSQL local descartable para ejecutar esta verificación.');
  process.exit(2);
}

const [mayor] = process.versions.node.split('.').map(Number);
if (mayor < 24) {
  console.error(`Estas pruebas necesitan Node 24 o superior (tienes ${process.versions.node}).`);
  process.exit(2);
}

function buscarPruebas(carpeta) {
  const ruta = path.join(__dirname, carpeta);
  if (!fs.existsSync(ruta)) return [];
  return fs.readdirSync(ruta)
    .filter((nombre) => nombre.endsWith('.test.js'))
    .sort()
    .map((nombre) => path.join(ruta, nombre));
}

const archivos = [];
for (const carpeta of carpetas) {
  const pruebas = buscarPruebas(carpeta);
  if (pruebas.length === 0) {
    console.error(`No se encontraron pruebas en tests/${carpeta}.`);
    process.exit(2);
  }
  archivos.push(...pruebas);
}

const resultado = spawnSync(process.execPath, ['--test', ...archivos], {
  stdio: 'inherit',
  env: { ...process.env, NODE_NO_WARNINGS: '1' } // el aviso "ExperimentalWarning" de node:sqlite no aporta nada aquí
});
process.exit(resultado.status === null ? 1 : resultado.status);
