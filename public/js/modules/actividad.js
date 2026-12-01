const ActividadModule = (() => {
  const G=Gestion, panel=() => G.root('actividad');
  let filtros={}, paginas=[undefined], siguiente;
  async function cargar() {
    const salida=panel().querySelector('[data-lista]');
    if (!salida) return;
    UI.render(salida,UI.html`<p class="empty-state">Cargando actividad…</p>`);
    try {
      const datos=await API.get(API.url('/actividad',{...filtros,desde:paginas.at(-1)}));
      siguiente=datos.siguiente;
      UI.render(salida,UI.html`${G.tabla(['Actividad','Responsable','Fecha y hora','Sede','Acciones'],
        datos.filas.map((a) => [UI.html`<strong>${a.entidad}</strong> · ${a.actividad}`,a.responsable || 'Sistema',
          UI.formatInstantLima(a.fecha),a.sede || '—',G.boton('Ver detalle','detalle',a.id_evento)]))}
        <div class="gestion-acciones">${paginas.length>1 ? G.boton('Página anterior','anterior') : ''}
          ${siguiente ? G.boton('Página siguiente','siguiente') : ''}</div>`);
    } catch(e) { G.error(salida,e.message); }
  }

  async function ver(id) {
    const zona=panel().querySelector('[data-detalle]');
    try {
      const a=await API.get('/actividad/'+id);
      UI.render(zona,UI.html`<div class="panel-card">
        <h3>${a.entidad} · ${a.actividad}</h3>
        <dl class="gestion-ficha">
          <div><dt>Responsable</dt><dd>${a.responsable || 'Sistema'}</dd></div>
          <div><dt>Fecha y hora</dt><dd>${UI.formatInstantLima(a.fecha)} (Lima)</dd></div>
          <div><dt>Sede</dt><dd>${a.sede || 'No aplica'}</dd></div>
          <div><dt>Código del registro</dt><dd>${a.id_registro}</dd></div>
          <div><dt>Información actualizada</dt><dd>${a.campos.join(', ') || 'No aplica'}</dd></div>
        </dl>${G.boton('Cerrar detalle','cerrar')}</div>`);
      zona.scrollIntoView({block:'nearest'});
    } catch(e) { G.error(zona,e.message); }
  }

  async function init() {
    let usuarios;
    try { [,usuarios]=await Promise.all([Sedes.cargar(),API.get('/actividad/responsables')]); }
    catch(e) { return G.error(panel(),e.message); }
    UI.render(panel(),UI.html`<div class="panel-card"><form class="gestion-filtros">
      ${G.campo('Responsable','usuario','',{ lista:[['','Todos'],...usuarios.map((u) => [u.id_usuario,u.nombre])] })}
      ${G.campo('Sede','sede','',{ lista:G.sedes() })}
      ${G.campo('Actividad','operacion','',{ lista:[['','Todas'],['INSERT','Alta'],['UPDATE','Actualización'],['DELETE','Eliminación']] })}
      ${G.campo('Desde','inicio','',{ tipo:'date' })}
      ${G.campo('Hasta','fin','',{ tipo:'date' })}
      <button class="btn btn-secondary" type="submit">Filtrar</button>
      </form><div data-lista aria-live="polite"></div></div><div data-detalle></div>`);
    panel().querySelector('form').addEventListener('submit',(e) => {
      e.preventDefault(); filtros=G.entrada(e.currentTarget); paginas=[undefined]; cargar();
    });
    UI.delegar(panel(),'click','[data-gestion]',(_,b) => {
      switch(b.dataset.gestion) {
        case 'detalle': ver(b.dataset.id); break;
        case 'anterior': paginas.pop(); cargar(); break;
        case 'siguiente': paginas.push(siguiente); cargar(); break;
        case 'cerrar': UI.render(panel().querySelector('[data-detalle]'),''); break;
      }
    });
    return cargar();
  }
  return { init,recargar:cargar };
})();
