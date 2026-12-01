-- =====================================================================
-- TRABAJO FINAL - BASE DE DATOS II (UTP Ica, 2026)
-- Sistema: gestión de pacientes y citas de una red de clínicas (3 sedes)
-- Motor  : PostgreSQL (Neon)
-- Script 01: esquema ORIGINAL (global, sin fragmentar)
--
-- Orden de ejecución: 01 -> 02 -> 03 -> 04 -> 05
-- ATENCIÓN: este script BORRA y vuelve a crear todos los objetos del sistema.
-- Las tablas *_origen conservan la información sin fragmentar y sirven como
-- evidencia para demostrar completitud y reconstrucción (script 04).
-- =====================================================================

-- Limpieza en orden inverso a las dependencias
DROP VIEW  IF EXISTS v_cita;
DROP VIEW  IF EXISTS v_paciente;
DROP TABLE IF EXISTS cita_ica;
DROP TABLE IF EXISTS cita_lima;
DROP TABLE IF EXISTS cita_arequipa;
DROP TABLE IF EXISTS paciente_sensible;
DROP TABLE IF EXISTS paciente_publico;
DROP TABLE IF EXISTS cita_origen;
DROP TABLE IF EXISTS paciente_origen;
DROP TABLE IF EXISTS medico;
DROP TABLE IF EXISTS sede;
DROP SEQUENCE IF EXISTS seq_cita;
DROP SEQUENCE IF EXISTS seq_paciente;

CREATE TABLE sede (
    id_sede   SMALLINT     PRIMARY KEY,
    nombre    VARCHAR(60)  NOT NULL UNIQUE,
    region    VARCHAR(40)  NOT NULL
);

CREATE TABLE medico (
    id_medico     INTEGER      PRIMARY KEY,
    nombres       VARCHAR(80)  NOT NULL,
    apellidos     VARCHAR(80)  NOT NULL,
    especialidad  VARCHAR(60)  NOT NULL,
    id_sede       SMALLINT     NOT NULL REFERENCES sede (id_sede),
    -- Permite que cita use una clave foránea compuesta (médico + sede)
    CONSTRAINT uq_medico_sede UNIQUE (id_medico, id_sede)
);

-- Tabla ORIGINAL de pacientes (luego se fragmenta verticalmente)
CREATE TABLE paciente_origen (
    id_paciente       INTEGER       PRIMARY KEY,
    nombres           VARCHAR(80)   NOT NULL,
    apellidos         VARCHAR(80)   NOT NULL,
    fecha_nacimiento  DATE          NOT NULL,
    sexo              CHAR(1)       NOT NULL,
    dni               CHAR(8)       NOT NULL,
    telefono          VARCHAR(15),
    correo            VARCHAR(100),
    direccion         VARCHAR(150),
    grupo_sanguineo   VARCHAR(3),
    alergias          TEXT,
    id_sede_registro  SMALLINT      NOT NULL REFERENCES sede (id_sede),
    CONSTRAINT uq_paciente_origen_dni  UNIQUE (dni),
    CONSTRAINT ck_paciente_origen_sexo CHECK (sexo IN ('M', 'F')),
    CONSTRAINT ck_paciente_origen_dni  CHECK (dni ~ '^[0-9]{8}$'),
    CONSTRAINT ck_paciente_origen_gs   CHECK (grupo_sanguineo IN ('O+','O-','A+','A-','B+','B-','AB+','AB-'))
);

-- Tabla ORIGINAL de citas (luego se fragmenta horizontalmente por sede)
-- Regla de negocio: la cita se atiende en la sede del médico (FK compuesta).
CREATE TABLE cita_origen (
    id_cita      INTEGER       PRIMARY KEY,
    id_paciente  INTEGER       NOT NULL REFERENCES paciente_origen (id_paciente),
    id_medico    INTEGER       NOT NULL,
    id_sede      SMALLINT      NOT NULL,
    fecha_hora   TIMESTAMP     NOT NULL,
    motivo       VARCHAR(150)  NOT NULL,
    estado       VARCHAR(12)   NOT NULL DEFAULT 'PROGRAMADA',
    CONSTRAINT fk_cita_origen_medico_sede FOREIGN KEY (id_medico, id_sede) REFERENCES medico (id_medico, id_sede),
    CONSTRAINT ck_cita_origen_estado CHECK (estado IN ('PROGRAMADA', 'ATENDIDA', 'CANCELADA'))
);

-- Regla de negocio: un médico no puede tener dos citas activas a la misma hora
CREATE UNIQUE INDEX uq_cita_origen_medico_hora ON cita_origen (id_medico, fecha_hora) WHERE estado <> 'CANCELADA';
