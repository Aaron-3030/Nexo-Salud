// =====================================================================
// BD-CLINICA · Catálogo de Sedes del Frontend
// Archivo: public/js/sedes.js
//
// Las sedes se leen UNA vez desde GET /api/sedes (tabla `sede`) y se usan
// para rellenar los selectores y la cabecera. El HTML trae valores por
// defecto (Ica, Lima, Arequipa): si la API no responde, la pantalla sigue
// funcionando con ellos.
// =====================================================================

const Sedes = (() => {
  let lista = [];     // [{ id_sede, nombre, region }]
  let consulta = null;
  const suscriptores = [];

  const sinTildes = (texto) => String(texto).normalize('NFD').replace(/[\u0300-\u036f]/g, '');

  /**
   * Carga el catálogo. Las llamadas repetidas comparten la misma consulta;
   * `forzar = true` vuelve a pedirlo al servidor (botón Sincronizar).
   * Si falla, la próxima llamada lo intentará de nuevo.
   */
  function cargar(forzar = false) {
    if (consulta && !forzar) return consulta;
    consulta = API.get('/sedes')
      .then((datos) => {
        if (Array.isArray(datos) && datos.length > 0) {
          lista = datos.map((s) => ({ id_sede: Number(s.id_sede), nombre: s.nombre, region: s.region }));
        }
        return lista;
      })
      .catch((error) => {
        consulta = null;
        throw error;
      });
    return consulta;
  }

  function todas() {
    return lista.slice();
  }

  function buscar(idSede) {
    return lista.find((s) => s.id_sede === Number(idSede));
  }

  /** Nombre completo ("Sede Ica") o cadena vacía si todavía no se conoce. */
  function nombre(idSede) {
    const sede = buscar(idSede);
    return sede ? sede.nombre : '';
  }

  /** Nombre corto para insignias ("Ica") o cadena vacía si no se conoce. */
  function corto(idSede) {
    const sede = buscar(idSede);
    if (!sede) return '';
    return sede.region || String(sede.nombre).replace(/^Sede\s+/i, '');
  }

  /**
   * Nombre del fragmento horizontal de una sede según la convención de
   * sql/03_fragmentos.sql: cita_ica, cita_lima, cita_arequipa.
   */
  function fragmento(sede) {
    const base = sinTildes(sede.region || sede.nombre).toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
    return `cita_${base}`;
  }

  function reemplazarOpciones(select, textoDe) {
    if (!select) return;
    const seleccionado = select.value;
    const idSede = typeof App !== 'undefined' ? App.cuenta()?.id_sede : null;
    const permitidas = idSede ? lista.filter((sede) => sede.id_sede === idSede) : lista;
    select.replaceChildren(...permitidas.map((sede) => {
      const opcion = document.createElement('option');
      opcion.value = String(sede.id_sede);
      opcion.textContent = textoDe(sede);
      return opcion;
    }));
    if ([...select.options].some((o) => o.value === seleccionado)) select.value = seleccionado;
  }

  /**
   * Registra una función que se ejecuta cada vez que el catálogo se aplica
   * (por ejemplo, para que las pestañas de sede de Citas se vuelvan a dibujar).
   */
  function alAplicar(funcion) {
    suscriptores.push(funcion);
  }

  /**
   * Refleja el catálogo en la pantalla: selector de sede del paciente,
   * selector de sede de la cita y texto de "Sedes Activas" de la cabecera,
   * y avisa a los módulos suscritos.
   * Es seguro llamarlo en cualquier momento (no recrea elementos con eventos).
   */
  function aplicar() {
    if (lista.length === 0) return;

    reemplazarOpciones(document.getElementById('paciente-sede'), (s) => s.nombre);
    reemplazarOpciones(document.getElementById('cita-sede'), (s) => s.nombre);

    const resumen = document.getElementById('topbar-sedes');
    if (resumen) {
      resumen.textContent = new Intl.ListFormat('es-PE').format(lista.map((s) => corto(s.id_sede)));
    }

    suscriptores.forEach((funcion) => {
      try { funcion(todas()); } catch (error) { console.error('[Sedes] Un suscriptor falló:', error); }
    });
  }

  return { cargar, todas, nombre, corto, fragmento, aplicar, alAplicar };
})();
