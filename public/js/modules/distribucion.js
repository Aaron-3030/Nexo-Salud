// =====================================================================
// BD-CLINICA · Módulo del Monitor de Fragmentación Técnica
// Archivo: public/js/modules/distribucion.js
//
// Todo lo que este módulo afirma se comprueba con datos reales del servidor:
//   · La verificación en vivo consulta /api/distribucion/verificacion.
//   · La prueba de rollback usa registros ficticios en el servidor.
// =====================================================================

const DistribucionModule = (() => {
  const METADATOS_FRAGMENTOS = {
    paciente_publico: ['Datos básicos', 'Nombre, fecha de nacimiento, sexo y sede de registro'],
    paciente_sensible: ['Contacto y antecedentes', 'DNI, contacto, grupo sanguíneo y alergias'],
    cita_ica: ['Citas de Ica', 'Agenda de la sede Ica'],
    cita_lima: ['Citas de Lima', 'Agenda de la sede Lima'],
    cita_arequipa: ['Citas de Arequipa', 'Agenda de la sede Arequipa']
  };

  // ── Monitor de filas por fragmento ──

  async function cargarMonitor() {
    const tbody = document.getElementById('monitor-fragmentos-body');
    if (!tbody) return;

    UI.render(tbody, UI.html`<tr><td colspan="3" class="empty-state">Cargando registros…</td></tr>`);

    try {
      const resumen = await API.get('/distribucion?formato=analytics');
      const filasPorTabla = resumen.raw || [];

      UI.render(tbody, UI.html`${filasPorTabla.map((item) => {
        const [nombre, descripcion] = METADATOS_FRAGMENTOS[item.tabla] || ['Otros registros', 'Sin descripción'];
        return UI.html`
          <tr>
            <td><strong>${nombre}</strong></td>
            <td>${descripcion}</td>
            <td class="col-filas">${item.filas}</td>
          </tr>`;
      })}`);
    } catch (err) {
      UI.render(tbody, UI.html`<tr><td colspan="3" class="empty-state con-error">No se pudieron cargar los registros. Vuelve a actualizar.</td></tr>`);
    }
  }

  // ── Verificación de integridad en vivo ──

  const chequeo = (correcto, texto) => UI.html`
    <div class="chequeo ${correcto ? 'ok' : 'mal'}">
      <span class="icono" aria-hidden="true">${correcto ? '✓' : '✗'}</span>
      <span>${texto}</span>
    </div>`;

  function dibujarVerificacion(v) {
    const h = v.horizontal;
    const vt = v.vertical;
    const hora = new Date(v.generado_en).toLocaleTimeString('es-PE', {
      timeZone: 'America/Lima', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
    });

    return UI.html`
      <div class="resultado ${v.consistente ? 'ok' : 'error'}">
        <span class="resultado-titulo">${v.consistente ? 'Registros completos' : 'Hay registros por revisar'}</span>
        Última revisión a las ${hora}, hora de Lima.
      </div>
      <div class="verificacion-grid">
        <div class="verificacion-bloque">
          <h3>Citas por sede</h3>
          ${h.fragmentos.map((f) => chequeo(f.fuera_de_criterio === 0,
            f.fuera_de_criterio === 0
              ? `${Sedes.nombre(f.id_sede)}: ${f.filas} citas en la sede correcta`
              : `${Sedes.nombre(f.id_sede)}: ${f.fuera_de_criterio} de ${f.filas} citas en una sede incorrecta`))}
          ${chequeo(h.completo, `${h.suma_fragmentos} citas en las sedes y ${h.total_vista} en la agenda general`)}
          ${chequeo(h.ids_duplicados === 0, h.ids_duplicados === 0
            ? 'Sin citas duplicadas entre sedes'
            : `${h.ids_duplicados} citas aparecen en más de una sede`)}
        </div>
        <div class="verificacion-bloque">
          <h3>Fichas de pacientes</h3>
          ${chequeo(vt.reconstruidos === vt.publico, `${vt.reconstruidos} de ${vt.publico} fichas completas`)}
          ${chequeo(vt.publicos_sin_sensible === 0, `Fichas sin datos de contacto o antecedentes: ${vt.publicos_sin_sensible}`)}
          ${chequeo(vt.sensibles_sin_publico === 0, `Registros sin identificación del paciente: ${vt.sensibles_sin_publico}`)}
          ${chequeo(vt.publico === vt.sensible, `${vt.publico} registros básicos y ${vt.sensible} registros de contacto y antecedentes`)}
        </div>
      </div>`;
  }

  async function verificarFragmentacion() {
    const contenedor = document.getElementById('verificacion-resultado');
    if (!contenedor) return;
    try {
      UI.render(contenedor, dibujarVerificacion(await API.get('/distribucion/verificacion')));
    } catch (err) {
      UI.render(contenedor, UI.html`
        <div class="resultado error">
          <span class="resultado-titulo">No se pudieron revisar los registros</span>
          Vuelve a intentarlo en unos segundos.
        </div>`);
    }
  }

  // ── Simulador de transacción con rollback ──

  function mostrarResultado(caja, tipo, titulo, cuerpo) {
    UI.render(caja, UI.html`<div class="resultado ${tipo}"><span class="resultado-titulo">${titulo}</span>${cuerpo}</div>`);
  }

  async function ejecutarSimuladorRollback() {
    const caja = document.getElementById('rollback-result-box');
    const btn = document.getElementById('btn-simular-rollback');
    if (!caja || !btn || btn.disabled) return;

    btn.disabled = true;
    mostrarResultado(caja, 'aviso', 'Ejecutando la prueba', 'Esta prueba usa fichas ficticias.');

    try {
      const resultado = await API.post('/distribucion/simulacion-rollback', {});
      mostrarResultado(caja, 'ok', 'DNI duplicado rechazado',
        UI.html`Fichas de prueba que quedaron guardadas: ${resultado.registros_restantes}.`);
      UI.showToast('Prueba completada', 'No quedaron fichas de prueba.', 'success');
    } catch (err) {
      mostrarResultado(caja, 'error', 'La prueba no pudo completarse', err.message);
      UI.showToast('Prueba no concluyente', err.message, 'error', 6000);
    } finally {
      btn.disabled = false;
    }
  }

  // ── Inicio ──

  function recargar() {
    return Promise.all([cargarMonitor(), verificarFragmentacion()]);
  }

  function init() {
    const btnRefresh = document.getElementById('btn-refresh-monitor');
    if (btnRefresh) btnRefresh.addEventListener('click', recargar);

    const btnVerificar = document.getElementById('btn-verificar-fragmentacion');
    if (btnVerificar) btnVerificar.addEventListener('click', verificarFragmentacion);

    const btnRollback = document.getElementById('btn-simular-rollback');
    if (btnRollback) btnRollback.addEventListener('click', ejecutarSimuladorRollback);

    recargar();
  }

  return {
    init,
    recargar
  };
})();
