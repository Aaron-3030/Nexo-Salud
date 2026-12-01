const HistorialModule = (() => {
  const G=Gestion, panel=() => G.root('historial');
  const listado=() => panel().querySelector('[data-lista]');
  const detalle=() => panel().querySelector('[data-editor]');
  const CAMPOS=[['sintomas','Síntomas'],['diagnostico','Diagnóstico'],['tratamiento','Tratamiento'],
    ['observaciones','Observaciones'],['seguimiento','Indicaciones de seguimiento']];
  let filtros = {}, paginas=[undefined], siguiente;

  async function buscarPacientes(q, elegir) {
    const select=panel().querySelector('[name=paciente]');
    try {
      const pacientes=await API.get(API.url('/historial/pacientes',{q}));
      select.replaceChildren(new Option('Selecciona un paciente',''),...pacientes.map((p) =>
        new Option(p.nombres+' '+p.apellidos,p.id_paciente)));
      if (elegir) select.value=elegir;
    } catch(e) { G.error(listado(),e.message); }
  }

  async function cargar() {
    if (!filtros.paciente) return UI.render(listado(),UI.html`<p class="empty-state">Selecciona un paciente para consultar sus atenciones.</p>`);
    UI.render(listado(),UI.html`<p class="empty-state">Cargando atenciones…</p>`);
    try {
      const datos=await API.get(API.url('/historial',{...filtros,desde:paginas.at(-1)}));
      siguiente=datos.siguiente;
      UI.render(listado(),UI.html`
        ${!datos.filas.length ? UI.html`<p class="empty-state">No hay atenciones para el periodo elegido.</p>` : UI.html`
          <ol class="gestion-linea">${datos.filas.map((a) => UI.html`<li>
            <strong>${UI.formatDateTime(a.fecha_hora)}</strong><span>${a.medico} · ${a.sede}</span>
            <p>${a.motivo}</p>${G.boton('Ver atención','ver',a.id_atencion)}</li>`)}</ol>`}
        <div class="gestion-acciones">${paginas.length>1 ? G.boton('Página anterior','anterior') : ''}
          ${siguiente ? G.boton('Página siguiente','siguiente') : ''}</div>`);
    } catch(e) { G.error(listado(),e.message); }
  }

  async function ver(id) {
    try {
      const a=await API.get('/historial/'+id);
      UI.render(detalle(),UI.html`<div class="panel-card">
        <h3>Atención del ${UI.formatDateTime(a.fecha_hora)}</h3><p>${a.medico} · ${a.sede} · Cita #${a.id_cita}</p>
        <dl class="gestion-ficha"><div><dt>Motivo</dt><dd>${a.motivo}</dd></div>
          ${CAMPOS.map(([clave,etiqueta]) => UI.html`<div><dt>${etiqueta}</dt><dd>${a[clave] || 'Sin información'}</dd></div>`)}</dl>
        ${a.correcciones?.length ? UI.html`<details class="gestion-detalle"><summary>Correcciones previas</summary>
          <ul>${a.correcciones.map((r) => UI.html`<li>${r.justificacion}</li>`)}</ul></details>` : ''}
        <div class="gestion-acciones">${G.boton('Corregir atención','corregir',a.id_atencion)}${G.boton('Cerrar','cancelar')}</div>
      </div>`);
      detalle().scrollIntoView({block:'nearest'});
      return a;
    } catch(e) { G.error(detalle(),e.message); }
  }

  function editor(a) {
    const correccion=Boolean(a.id_atencion);
    UI.render(detalle(),UI.html`<div class="panel-card">
      <h3>${correccion ? 'Corregir atención' : 'Registrar atención'} · cita #${a.id_cita}</h3>
      <p>${a.paciente || a.medico || ''} · ${UI.formatDateTime(a.fecha_hora)}</p>
      <form data-tipo="atencion" data-id="${a.id_atencion || ''}" data-cita="${a.id_cita}" data-paciente="${a.id_paciente}" data-version="${a.version || ''}">
        <div class="gestion-filtros gestion-clinica">
        ${CAMPOS.map(([clave,titulo]) => G.campo(titulo,clave,a[clave],{ tipo:'textarea',obligatorio:clave==='diagnostico' }))}
        ${correccion ? G.campo('Motivo de la corrección','justificacion','',{ tipo:'textarea',obligatorio:true,max:300 }) : ''}
        </div>${G.aviso()}${G.acciones('Guardar atención')}
      </form></div>`);
    detalle().querySelector('textarea').focus();
  }

  function nueva(cita) {
    App.navegar('historial');
    editor(cita);
  }

  function abrir(id) {
    App.navegar('historial');
    return ver(id);
  }

  function init() {
    const cuenta=App.cuenta();
    UI.render(panel(),UI.html`<div class="panel-card">
      <p class="page-caption">Atenciones de ${cuenta.nombre} · ${Sedes.nombre(cuenta.id_sede)}</p>
      <form class="gestion-filtros" data-tipo="filtro">
        <input type="hidden" name="sede" value="${cuenta.id_sede}">
        <input type="hidden" name="medico" value="${cuenta.id_medico}">
        ${G.campo('Buscar paciente','q','',{ max:160 })}
        ${G.boton('Buscar','buscar')}
        ${G.campo('Paciente','paciente','',{ lista:[['','Selecciona un paciente']],obligatorio:true })}
        ${G.campo('Desde','inicio','',{ tipo:'date' })}
        ${G.campo('Hasta','fin','',{ tipo:'date' })}
        <button class="btn btn-secondary" type="submit">Ver historial</button>
      </form><div data-lista aria-live="polite"></div>
      </div><div data-editor></div>`);
    panel().addEventListener('submit',(ev) => {
      ev.preventDefault();
      const form=ev.target,d=G.entrada(form);
      if (form.dataset.tipo==='filtro') { filtros=d; paginas=[undefined]; return cargar(); }
      const { id,cita,paciente,version }=form.dataset;
      return G.enviar(form,() => id ? API.put('/historial/'+id,{...d,version:Number(version)})
        : API.post('/historial',{...d,id_cita:Number(cita),id_paciente:Number(paciente)}),async (r) => {
        filtros={paciente}; paginas=[undefined];
        await Promise.all([cargar(),ver(r.id_atencion),App.recargarSiIniciada('agenda'),App.recargarSiIniciada('citas')]);
      });
    });
    UI.delegar(panel(),'click','[data-gestion]',async (_,b) => {
      switch(b.dataset.gestion) {
        case 'buscar': await buscarPacientes(panel().querySelector('[name=q]').value); break;
        case 'ver': await ver(b.dataset.id); break;
        case 'corregir': { const a=await ver(b.dataset.id); if (a) editor(a); break; }
        case 'cancelar': UI.render(detalle(),''); break;
        case 'anterior': paginas.pop(); await cargar(); break;
        case 'siguiente': paginas.push(siguiente); await cargar(); break;
      }
    });
    buscarPacientes();
    return cargar();
  }
  return { init,recargar:cargar,nueva,abrir };
})();
