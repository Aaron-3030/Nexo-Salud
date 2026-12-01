const ReportesModule = (() => {
  const G=Gestion, panel=() => G.root('reportes');
  const TIPOS=[['por_periodo','Citas por periodo'],['por_sede','Atenciones por sede'],
    ['por_medico','Citas por médico'],['por_especialidad','Demanda por especialidad'],
    ['pacientes','Pacientes registrados'],['actividad','Actividad del sistema']];
  let filtro, tipo='por_periodo', datos;

  function mostrar() {
    if (!datos) return;
    const i=datos.indicadores;
    const filas=datos[tipo];
    const columnas=tipo==='actividad' ? ['Entidad','Actividad','Eventos']
      : tipo==='pacientes' ? ['Sede','Altas del periodo','Sin fecha histórica'] : ['Grupo','Citas','Atendidas','Canceladas'];
    const valores = tipo==='actividad' ? filas.map((r) => [r.entidad,r.actividad,r.eventos])
      : tipo==='pacientes' ? filas.map((r) => [r.nombre,r.registrados,r.sin_fecha])
      : filas.map((r) => [r.nombre,r.citas,r.atendidas,r.canceladas]);
    const salida=panel().querySelector('[data-resultados]');
    const serie=filas.slice(0,10).map((r) => [
      r.nombre || `${r.entidad} · ${r.actividad}`, r.citas ?? r.registrados ?? r.eventos
    ]);
    UI.render(salida,UI.html`
      <dl class="gestion-indicadores">${[
        ['Pacientes registrados',i.pacientes_totales],['Médicos activos',i.medicos_activos],
        ['Citas del periodo',i.citas],['Programadas',i.programadas],['Atendidas',i.atendidas],
        ['Canceladas',i.canceladas],['Tasa de cancelación',i.base_cancelacion ? i.tasa_cancelacion+'%' : 'Sin citas']
      ].map(([nombre,n]) => UI.html`<div><dt>${nombre}</dt><dd>${n}</dd></div>`)}</dl>
      <h3>${TIPOS.find(([k]) => k===tipo)[1]}</h3>
      <p>Periodo del ${UI.formatDate(filtro.inicio)} al ${UI.formatDate(filtro.fin)}.</p>
      <p class="page-caption">La tasa compara las canceladas con todas las citas del periodo y de los filtros de sede, especialidad y médico. El filtro por estado solo afecta al listado y los recuentos.</p>
      ${tipo==='por_especialidad' ? UI.html`<p class="page-caption">${datos.criterio_especialidad==='registrada'
        ? 'Las citas usan la especialidad de la programación y las atenciones la especialidad registrada al realizarlas. Los registros anteriores pueden aparecer sin dato histórico.'
        : 'Esta base agrupa por la especialidad actual del profesional. La clasificación histórica requiere la actualización de la base.'}</p>` : ''}
      ${tipo==='pacientes' ? UI.html`<p>Las altas se cuentan por fecha de registro. Los registros históricos sin fecha se muestran aparte.</p>`
        : tipo==='actividad' ? UI.html`<p>Los eventos se agrupan por tipo de registro y operación.</p>` : ''}
      ${G.tabla(columnas,valores)}
      ${serie.length ? UI.html`<details class="gestion-detalle reporte-grafico" open><summary>${serie.length<filas.length ? 'Gráfico de los primeros diez grupos' : 'Comparación gráfica'}</summary>
        ${G.barras(serie,TIPOS.find(([k])=>k===tipo)[1])}</details>` : ''}
      <div class="gestion-acciones reporte-acciones">
        <a class="btn btn-secondary" href="${'/api'+API.url('/reportes/csv',{...filtro,tipo})}" download>Descargar CSV</a>
        ${G.boton('Imprimir','imprimir')}
      </div>`);
  }

  async function cargar() {
    const salida=panel().querySelector('[data-resultados]');
    if (!salida || !filtro) return;
    UI.render(salida,UI.html`<p class="empty-state">Calculando indicadores…</p>`);
    try { datos=await API.get(API.url('/reportes',filtro)); mostrar(); }
    catch(e) { datos=null; G.error(salida,e.message); }
  }

  async function init() {
    const hoy=G.diaLima();
    filtro={ inicio:hoy.slice(0,8)+'01',fin:hoy };
    let m,e;
    try { [,m,e]=await Promise.all([Sedes.cargar(),API.get('/medicos'),API.get('/especialidades')]); }
    catch(error) { return G.error(panel(),error.message); }
    UI.render(panel(),UI.html`<div class="panel-card">
      <form class="gestion-filtros" data-filtros>
        ${G.campo('Desde','inicio',filtro.inicio,{ tipo:'date',obligatorio:true })}
        ${G.campo('Hasta','fin',filtro.fin,{ tipo:'date',obligatorio:true })}
        ${G.campo('Sede','sede','',{ lista:G.sedes() })}
        ${G.campo('Especialidad','especialidad','',{ lista:[['','Todas'],...e.map((x) => [x.id_especialidad,x.nombre])] })}
        ${G.campo('Médico','medico','',{ lista:[['','Todos'],...m.map((x) => [x.id_medico,x.nombre])] })}
        ${G.campo('Estado','estado','',{ lista:[['','Todos'],['PROGRAMADA','Programada'],['ATENDIDA','Atendida'],['CANCELADA','Cancelada']] })}
        <button class="btn btn-primary" type="submit">Generar reporte</button>
      </form>
      <div class="gestion-filtros selector-reporte">${G.campo('Tipo de reporte','tipo',tipo,{lista:TIPOS})}</div>
      <div data-resultados aria-live="polite"></div>
      </div>`);
    panel().querySelector('form').addEventListener('submit',(ev) => {
      ev.preventDefault(); filtro=G.entrada(ev.currentTarget); cargar();
    });
    panel().querySelector('[name=tipo]').addEventListener('change',(ev) => { tipo=ev.target.value; mostrar(); });
    UI.delegar(panel(),'click','[data-gestion=imprimir]',() => window.print());
    return cargar();
  }
  return { init,recargar:cargar };
})();
