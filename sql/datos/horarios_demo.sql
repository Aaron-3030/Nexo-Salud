-- Ejecutar únicamente en una base aislada con los médicos ficticios del script 02.
INSERT INTO medico_horario(id_medico,id_sede,dia,inicio_min,fin_min,intervalo_min)
SELECT m.id_medico,m.id_sede,dia,480,1080,30
FROM medico m CROSS JOIN generate_series(1,5) AS dia
WHERE NOT EXISTS (SELECT 1 FROM medico_horario h WHERE h.id_medico=m.id_medico);
