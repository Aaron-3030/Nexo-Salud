-- =====================================================================
-- Script 03: FRAGMENTACIÓN (vertical y horizontal) + vistas globales
-- Requiere haber ejecutado los scripts 01 y 02.
-- Se puede volver a ejecutar solo este script para RESTAURAR los fragmentos
-- al estado inicial (reconstruye todo a partir de las tablas *_origen).
-- =====================================================================

DROP VIEW  IF EXISTS v_cita;
DROP VIEW  IF EXISTS v_paciente;
DROP TABLE IF EXISTS cita_ica;
DROP TABLE IF EXISTS cita_lima;
DROP TABLE IF EXISTS cita_arequipa;
DROP TABLE IF EXISTS paciente_sensible;
DROP TABLE IF EXISTS paciente_publico;
DROP SEQUENCE IF EXISTS seq_cita;
DROP SEQUENCE IF EXISTS seq_paciente;

-- Secuencias COMPARTIDAS: evitan ids repetidos entre fragmentos
CREATE SEQUENCE seq_paciente START 1;
CREATE SEQUENCE seq_cita     START 1;

-- ---------------------------------------------------------------------
-- A) FRAGMENTACIÓN VERTICAL de paciente_origen
--    Criterio: datos generales (uso frecuente) vs. datos de identificación,
--    contacto y salud (sensibles, acceso restringido). Ambos conservan la PK.
-- ---------------------------------------------------------------------
CREATE TABLE paciente_publico (
    id_paciente       INTEGER      PRIMARY KEY DEFAULT nextval('seq_paciente'),
    nombres           VARCHAR(80)  NOT NULL,
    apellidos         VARCHAR(80)  NOT NULL,
    fecha_nacimiento  DATE         NOT NULL,
    sexo              CHAR(1)      NOT NULL,
    id_sede_registro  SMALLINT     NOT NULL REFERENCES sede (id_sede),
    CONSTRAINT ck_paciente_publico_sexo CHECK (sexo IN ('M', 'F'))
);

CREATE TABLE paciente_sensible (
    id_paciente      INTEGER       PRIMARY KEY REFERENCES paciente_publico (id_paciente) ON DELETE CASCADE,
    dni              CHAR(8)       NOT NULL,
    telefono         VARCHAR(15),
    correo           VARCHAR(100),
    direccion        VARCHAR(150),
    grupo_sanguineo  VARCHAR(3),
    alergias         TEXT,
    CONSTRAINT uq_paciente_sensible_dni UNIQUE (dni),
    CONSTRAINT ck_paciente_sensible_dni CHECK (dni ~ '^[0-9]{8}$'),
    CONSTRAINT ck_paciente_sensible_gs  CHECK (grupo_sanguineo IN ('O+','O-','A+','A-','B+','B-','AB+','AB-'))
);

INSERT INTO paciente_publico (id_paciente, nombres, apellidos, fecha_nacimiento, sexo, id_sede_registro)
SELECT id_paciente, nombres, apellidos, fecha_nacimiento, sexo, id_sede_registro
FROM   paciente_origen;

INSERT INTO paciente_sensible (id_paciente, dni, telefono, correo, direccion, grupo_sanguineo, alergias)
SELECT id_paciente, dni, telefono, correo, direccion, grupo_sanguineo, alergias
FROM   paciente_origen;

-- ---------------------------------------------------------------------
-- B) FRAGMENTACIÓN HORIZONTAL de cita_origen
--    Criterio: sede de atención (id_sede = 1 Ica, 2 Lima, 3 Arequipa).
--    Los CHECK garantizan que los fragmentos no se solapen (disyunción).
-- ---------------------------------------------------------------------
CREATE TABLE cita_ica (
    id_cita      INTEGER       PRIMARY KEY DEFAULT nextval('seq_cita'),
    id_paciente  INTEGER       NOT NULL REFERENCES paciente_publico (id_paciente),
    id_medico    INTEGER       NOT NULL,
    id_sede      SMALLINT      NOT NULL,
    fecha_hora   TIMESTAMP     NOT NULL,
    motivo       VARCHAR(150)  NOT NULL,
    estado       VARCHAR(12)   NOT NULL DEFAULT 'PROGRAMADA',
    -- CRITERIO DE FRAGMENTACIÓN: solo se aceptan citas de la sede 1
    CONSTRAINT ck_cita_ica_sede   CHECK (id_sede = 1),
    CONSTRAINT ck_cita_ica_estado CHECK (estado IN ('PROGRAMADA', 'ATENDIDA', 'CANCELADA')),
    CONSTRAINT fk_cita_ica_medico_sede FOREIGN KEY (id_medico, id_sede) REFERENCES medico (id_medico, id_sede)
);
CREATE UNIQUE INDEX uq_cita_ica_medico_hora ON cita_ica (id_medico, fecha_hora) WHERE estado <> 'CANCELADA';
CREATE INDEX idx_cita_ica_paciente ON cita_ica (id_paciente);

INSERT INTO cita_ica (id_cita, id_paciente, id_medico, id_sede, fecha_hora, motivo, estado)
SELECT id_cita, id_paciente, id_medico, id_sede, fecha_hora, motivo, estado
FROM   cita_origen
WHERE  id_sede = 1;

CREATE TABLE cita_lima (
    id_cita      INTEGER       PRIMARY KEY DEFAULT nextval('seq_cita'),
    id_paciente  INTEGER       NOT NULL REFERENCES paciente_publico (id_paciente),
    id_medico    INTEGER       NOT NULL,
    id_sede      SMALLINT      NOT NULL,
    fecha_hora   TIMESTAMP     NOT NULL,
    motivo       VARCHAR(150)  NOT NULL,
    estado       VARCHAR(12)   NOT NULL DEFAULT 'PROGRAMADA',
    -- CRITERIO DE FRAGMENTACIÓN: solo se aceptan citas de la sede 2
    CONSTRAINT ck_cita_lima_sede   CHECK (id_sede = 2),
    CONSTRAINT ck_cita_lima_estado CHECK (estado IN ('PROGRAMADA', 'ATENDIDA', 'CANCELADA')),
    CONSTRAINT fk_cita_lima_medico_sede FOREIGN KEY (id_medico, id_sede) REFERENCES medico (id_medico, id_sede)
);
CREATE UNIQUE INDEX uq_cita_lima_medico_hora ON cita_lima (id_medico, fecha_hora) WHERE estado <> 'CANCELADA';
CREATE INDEX idx_cita_lima_paciente ON cita_lima (id_paciente);

INSERT INTO cita_lima (id_cita, id_paciente, id_medico, id_sede, fecha_hora, motivo, estado)
SELECT id_cita, id_paciente, id_medico, id_sede, fecha_hora, motivo, estado
FROM   cita_origen
WHERE  id_sede = 2;

CREATE TABLE cita_arequipa (
    id_cita      INTEGER       PRIMARY KEY DEFAULT nextval('seq_cita'),
    id_paciente  INTEGER       NOT NULL REFERENCES paciente_publico (id_paciente),
    id_medico    INTEGER       NOT NULL,
    id_sede      SMALLINT      NOT NULL,
    fecha_hora   TIMESTAMP     NOT NULL,
    motivo       VARCHAR(150)  NOT NULL,
    estado       VARCHAR(12)   NOT NULL DEFAULT 'PROGRAMADA',
    -- CRITERIO DE FRAGMENTACIÓN: solo se aceptan citas de la sede 3
    CONSTRAINT ck_cita_arequipa_sede   CHECK (id_sede = 3),
    CONSTRAINT ck_cita_arequipa_estado CHECK (estado IN ('PROGRAMADA', 'ATENDIDA', 'CANCELADA')),
    CONSTRAINT fk_cita_arequipa_medico_sede FOREIGN KEY (id_medico, id_sede) REFERENCES medico (id_medico, id_sede)
);
CREATE UNIQUE INDEX uq_cita_arequipa_medico_hora ON cita_arequipa (id_medico, fecha_hora) WHERE estado <> 'CANCELADA';
CREATE INDEX idx_cita_arequipa_paciente ON cita_arequipa (id_paciente);

INSERT INTO cita_arequipa (id_cita, id_paciente, id_medico, id_sede, fecha_hora, motivo, estado)
SELECT id_cita, id_paciente, id_medico, id_sede, fecha_hora, motivo, estado
FROM   cita_origen
WHERE  id_sede = 3;

-- Sincroniza las secuencias con los datos ya cargados (el próximo id será MAX + 1)
SELECT setval('seq_paciente', (SELECT MAX(id_paciente) FROM paciente_origen));
SELECT setval('seq_cita',     (SELECT MAX(id_cita)     FROM cita_origen));

-- ---------------------------------------------------------------------
-- C) VISTAS GLOBALES: reconstruyen las tablas originales
-- ---------------------------------------------------------------------
CREATE VIEW v_cita AS
SELECT id_cita, id_paciente, id_medico, id_sede, fecha_hora, motivo, estado FROM cita_ica
UNION ALL
SELECT id_cita, id_paciente, id_medico, id_sede, fecha_hora, motivo, estado FROM cita_lima
UNION ALL
SELECT id_cita, id_paciente, id_medico, id_sede, fecha_hora, motivo, estado FROM cita_arequipa;

CREATE VIEW v_paciente AS
SELECT p.id_paciente, p.nombres, p.apellidos, p.fecha_nacimiento, p.sexo,
       s.dni, s.telefono, s.correo, s.direccion, s.grupo_sanguineo, s.alergias,
       p.id_sede_registro
FROM   paciente_publico p
JOIN   paciente_sensible s ON s.id_paciente = p.id_paciente;
