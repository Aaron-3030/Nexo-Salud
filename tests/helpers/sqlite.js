// =====================================================================
// BD-CLINICA · Pruebas · Base SQLite EN MEMORIA con el esquema de la clínica
// Archivo: tests/helpers/sqlite.js
//
// Ejecuta el SQL REAL de los repositorios sobre SQLite (incluido en Node 22.5+ como
// node:sqlite). Replica las restricciones de sql/01 y sql/03: clave foránea compuesta
// médico-sede, CHECK por fragmento, índice único parcial (médico + hora), ON DELETE CASCADE
// y las vistas v_cita / v_paciente.
//
// Limitación honesta: SQLite no es PostgreSQL. Solo se traducen $n → ?n, ::int y FOR UPDATE;
// lo específico de PostgreSQL se comprueba en tests/e2e contra Neon.
// =====================================================================

const path = require('node:path');

let DatabaseSync = null;
try { ({ DatabaseSync } = require('node:sqlite')); } catch (error) { DatabaseSync = null; }

const disponible = DatabaseSync !== null;
const motivoDeOmision = 'node:sqlite no está disponible en esta versión de Node (se necesita Node 22.5 o superior).';

const RAIZ = path.join(__dirname, '..', '..');
process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgres://prueba:prueba@127.0.0.1:5432/prueba';

function traducir(sql) {
  return sql.replace(/::int/g, '').replace(/\s+FOR UPDATE/g, '').replace(/\$(\d+)/g, '?$1');
}

/** Convierte un error de restricción de SQLite en el equivalente de PostgreSQL (código y nombre de restricción). */
function comoErrorPg(e) {
  const m = String(e.message || '');
  const crear = (code, extra = {}) => Object.assign(new Error(m), { code }, extra);
  let r;
  if (/UNIQUE constraint failed: paciente_sensible\.dni/.test(m)) return crear('23505', { constraint: 'uq_paciente_sensible_dni', table: 'paciente_sensible' });
  if ((r = /UNIQUE constraint failed: (cita_\w+)\.id_medico, \1\.fecha_hora/.exec(m))) return crear('23505', { constraint: `uq_${r[1]}_medico_hora` });
  if ((r = /UNIQUE constraint failed: (\w+)\.id_(?:cita|paciente)/.exec(m))) return crear('23505', { constraint: `${r[1]}_pkey` });
  if (/UNIQUE constraint failed/.test(m)) return crear('23505', { constraint: 'unica_desconocida' });
  if (/FOREIGN KEY constraint failed/.test(m)) return crear('23503');
  if ((r = /CHECK constraint failed: (\w+)/.exec(m))) return crear('23514', { constraint: r[1] });
  if (/NOT NULL constraint failed/.test(m)) return crear('23502');
  return e;
}

const ESQUEMA = `
CREATE TABLE sede (id_sede INTEGER PRIMARY KEY, nombre TEXT NOT NULL UNIQUE, region TEXT NOT NULL);
CREATE TABLE especialidad (id_especialidad INTEGER PRIMARY KEY, nombre TEXT NOT NULL UNIQUE, activa INTEGER NOT NULL DEFAULT 1);
CREATE TABLE medico (id_medico INTEGER PRIMARY KEY, nombres TEXT NOT NULL, apellidos TEXT NOT NULL,
  id_especialidad INTEGER NOT NULL REFERENCES especialidad(id_especialidad), activo INTEGER NOT NULL DEFAULT 1,
  id_sede INTEGER NOT NULL REFERENCES sede(id_sede), UNIQUE (id_medico, id_sede));
CREATE TABLE paciente_publico (id_paciente INTEGER PRIMARY KEY AUTOINCREMENT, nombres TEXT NOT NULL, apellidos TEXT NOT NULL,
  fecha_nacimiento TEXT NOT NULL, sexo TEXT NOT NULL CHECK (sexo IN ('M','F')), id_sede_registro INTEGER NOT NULL REFERENCES sede(id_sede));
CREATE TABLE paciente_sensible (id_paciente INTEGER PRIMARY KEY REFERENCES paciente_publico(id_paciente) ON DELETE CASCADE,
  dni TEXT NOT NULL UNIQUE, telefono TEXT, correo TEXT, direccion TEXT,
  grupo_sanguineo TEXT CHECK (grupo_sanguineo IN ('O+','O-','A+','A-','B+','B-','AB+','AB-')), alergias TEXT);
${[['cita_ica', 1], ['cita_lima', 2], ['cita_arequipa', 3]].map(([t, s]) => `
CREATE TABLE ${t} (id_cita INTEGER PRIMARY KEY AUTOINCREMENT, id_paciente INTEGER NOT NULL REFERENCES paciente_publico(id_paciente),
  id_medico INTEGER NOT NULL, id_sede INTEGER NOT NULL, fecha_hora TEXT NOT NULL, motivo TEXT NOT NULL, estado TEXT NOT NULL DEFAULT 'PROGRAMADA',
  CONSTRAINT ck_${t}_sede CHECK (id_sede = ${s}), CONSTRAINT ck_${t}_estado CHECK (estado IN ('PROGRAMADA','ATENDIDA','CANCELADA')),
  FOREIGN KEY (id_medico, id_sede) REFERENCES medico(id_medico, id_sede));
CREATE UNIQUE INDEX uq_${t}_medico_hora ON ${t}(id_medico, fecha_hora) WHERE estado <> 'CANCELADA';`).join('\n')}
CREATE VIEW v_cita AS
 SELECT id_cita,id_paciente,id_medico,id_sede,fecha_hora,motivo,estado FROM cita_ica UNION ALL
 SELECT id_cita,id_paciente,id_medico,id_sede,fecha_hora,motivo,estado FROM cita_lima UNION ALL
 SELECT id_cita,id_paciente,id_medico,id_sede,fecha_hora,motivo,estado FROM cita_arequipa;
CREATE VIEW v_paciente AS
 SELECT p.id_paciente,p.nombres,p.apellidos,p.fecha_nacimiento,p.sexo,s.dni,s.telefono,s.correo,s.direccion,s.grupo_sanguineo,s.alergias,p.id_sede_registro
 FROM paciente_publico p JOIN paciente_sensible s ON s.id_paciente = p.id_paciente;
INSERT INTO sqlite_sequence(name, seq) VALUES ('cita_lima', 1000), ('cita_arequipa', 2000);
`;

function datosIniciales(fechaFutura) {
  return `
INSERT INTO sede VALUES (1,'Sede Ica','Ica'),(2,'Sede Lima','Lima'),(3,'Sede Arequipa','Arequipa');
INSERT INTO especialidad(id_especialidad,nombre) VALUES (1,'Pediatría'),(2,'Cardiología'),(3,'Medicina General'),(4,'Ginecología'),(5,'Traumatología'),(6,'Dermatología');
INSERT INTO medico(id_medico,nombres,apellidos,id_especialidad,id_sede) VALUES (1,'Raúl','Vega',1,1),(2,'Marta','Solís',2,1),(3,'Pedro','Quispe',3,1),
 (4,'Iván','Cruz',3,2),(5,'Rosa','León',4,2),(6,'Hugo','Mena',5,2),
 (7,'Lucía','Paz',6,3),(8,'Omar','Ríos',1,3),(9,'Nora','Gil',2,3);
INSERT INTO paciente_publico (nombres,apellidos,fecha_nacimiento,sexo,id_sede_registro) VALUES
 ('Ana','Pérez','1990-01-01','F',1),('Luis','Rojas','1985-05-05','M',2),('Eva','Díaz','2000-10-10','F',3),('Juan','Soto','1978-03-03','M',1),
 ('Mia','Lara','1999-09-09','F',2),('Beto','Cano','1969-12-12','M',3),('Rita','Mejía','1995-07-07','F',1),('Saúl','Pardo','1988-08-08','M',2);
INSERT INTO paciente_sensible VALUES (1,'10000001','999111222','ana@x.pe','Av. A 1','O+','Polen'),(2,'10000002','988777666','luis@x.pe','Av. B 2','A-',NULL),
 (3,'10000003',NULL,NULL,NULL,NULL,NULL),(4,'10000004','955444333',NULL,'Jr. C 3','B+',NULL),(5,'10000005',NULL,'mia@x.pe',NULL,'AB+','Nueces'),
 (6,'10000006','944333222',NULL,NULL,'O-',NULL),(7,'10000007',NULL,NULL,NULL,NULL,NULL),(8,'10000008','933222111',NULL,NULL,'A+',NULL);
INSERT INTO cita_ica VALUES (1,1,1,1,'${fechaFutura(20, '09:00:00')}','Control','PROGRAMADA'),(2,4,2,1,'${fechaFutura(10, '10:00:00')}','Dolor','CANCELADA'),
 (3,7,3,1,'${fechaFutura(-40, '08:00:00')}','Revisión','ATENDIDA'),(4,1,2,1,'${fechaFutura(21, '11:00:00')}','Chequeo','PROGRAMADA');
INSERT INTO cita_lima VALUES (1001,2,4,2,'${fechaFutura(-30, '11:00:00')}','Chequeo','ATENDIDA'),(1002,5,5,2,'${fechaFutura(12, '09:30:00')}','Control','PROGRAMADA'),
 (1003,8,6,2,'${fechaFutura(13, '16:00:00')}','Lesión','PROGRAMADA');
INSERT INTO cita_arequipa VALUES (2001,3,7,3,'${fechaFutura(9, '08:00:00')}','Piel','PROGRAMADA'),(2002,6,9,3,'${fechaFutura(14, '12:00:00')}','Corazón','PROGRAMADA'),
 (2003,3,8,3,'${fechaFutura(-50, '10:00:00')}','Niño sano','ATENDIDA');`;
}

function fechaFutura(dias, hora = '10:00:00') {
  const d = new Date(Date.now() + dias * 864e5);
  const dos = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())} ${hora}`;
}

/**
 * Crea la base, instala la conexión simulada en lugar de config/database y
 * devuelve utilidades. Llamar ANTES de cargar repositorios o servicios.
 */
function crear() {
  let db;
  const capturadas = [];

  async function query(sql, params = []) {
    capturadas.push({ sql: sql.trim(), params });
    try {
      const sentencia = db.prepare(traducir(sql));
      if (/^\s*(SELECT|WITH)/i.test(sql) || /RETURNING/i.test(sql)) {
        const rows = sentencia.all(...params).map((r) => ({ ...r }));
        return { rows, rowCount: rows.length };
      }
      const r = sentencia.run(...params);
      return { rows: [], rowCount: Number(r.changes) };
    } catch (e) { throw comoErrorPg(e); }
  }

  async function tx(funcion) {
    db.exec('BEGIN');
    try { const salida = await funcion({ query }); db.exec('COMMIT'); return salida; }
    catch (e) { try { db.exec('ROLLBACK'); } catch (_) { /* ya revertida */ } throw e; }
  }

  function reiniciar() {
    db = new DatabaseSync(':memory:');
    db.exec('PRAGMA foreign_keys = ON');
    db.exec(ESQUEMA);
    db.exec(datosIniciales(fechaFutura));
    capturadas.length = 0;
  }

  const archivo = require.resolve(path.join(RAIZ, 'src/config/database.js'));
  require.cache[archivo] = { id: archivo, filename: archivo, loaded: true, exports: { pool: {}, query, tx, closePool: async () => {}, testConnection: async () => true } };

  reiniciar();
  return { reiniciar, capturadas, query, tx, fechaFutura, get db() { return db; } };
}

module.exports = { disponible, motivoDeOmision, crear, fechaFutura };
