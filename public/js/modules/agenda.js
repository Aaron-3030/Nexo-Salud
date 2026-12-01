const AgendaModule = (() => {
  const G=Gestion, panel=() => G.root('agenda');
  const lista=() => panel().querySelector('[data-calendario]');
  let fecha, vista='semana', citas=[], medicos=[], especialidades=[], libres=[], solicitud=0;
  const opcionesEstado=[['','Todos'],['PROGRAMADA','Programada'],['ATENDIDA','Atendida'],['CANCELADA','Cancelada']];
  const civil=(v) => new Date(v+'T12:00:00Z');
  const iso=(d) => d.toISOString().slice(0,10);
  const sumar=(d,n) => { const nuevo=new Date(d); nuevo.setUTCDate(nuevo.getUTCDate()+n); return nuevo; };
  const lunes=(d) => sumar(d,-((d.getUTCDay()+6)%7));
  const etiqueta=(d,o) => new Intl.DateTimeFormat('es-PE',{timeZone:'UTC',...o}).format(d);
  const sedes=() => App.cuenta().id_sede
    ? G.sedes().filter(([id]) => id===App.cuenta().id_sede) : G.sedes();

  function periodo() {
    const d=civil(fecha);
    const inicio=vista==='mes' ? lunes(new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),1,12)))
      : vista==='semana' ? lunes(d) : d;
    return { inicio, dias:vista==='mes' ? 42 : vista==='semana' ? 7 : 1 };
  }

  function mover(direccion) {
    const d=civil(fecha);
    if (vista==='mes') d.setUTCMonth(d.getUTCMonth()+direccion,1);
    else d.setUTCDate(d.getUTCDate()+direccion*(vista==='semana'?7:1));
    fecha=iso(d);
    panel().querySelector('[name=fecha]').value=fecha;
    cargar();
  }

  async function cargar() {
    const form=panel().querySelector('[data-filtros]');
    if (!form) return;
    const actual=++solicitud;
    const { sede,medico,especialidad,estado }=G.entrada(form);
    const { inicio,dias }=periodo();
    const fin=sumar(inicio,dias-1);
    const base=iso(inicio);
    panel().querySelector('[data-periodo]').textContent = vista==='mes' ? etiqueta(civil(fecha),{ month:'long',year:'numeric' })
      : vista==='semana' ? etiqueta(inicio,{ day:'numeric',month:'short' })+' a '+etiqueta(fin,{ day:'numeric',month:'short',year:'numeric' })
      : etiqueta(inicio,{weekday:'long',day:'numeric',month:'long'});
    UI.render(lista(),UI.html`<p class="empty-state">Cargando calendario…</p>`);
    try {
      const r=await API.get(API.url('/agenda',{inicio:base,fin:iso(fin),sede,medico,especialidad,estado}));
      if (actual!==solicitud) return;
      citas=r.citas;
      const hoy=G.diaLima();
      const diasAgenda=Array.from({length:dias},(_,i) => sumar(inicio,i));
      UI.render(lista(),UI.html`${r.limite_alcanzado ? UI.html`<p class="resultado aviso">Hay más citas. Reduce el periodo o filtra por médico.</p>` : ''}
        ${vista==='mes' && !citas.length ? UI.html`<p class="empty-state calendario-vacio-movil">No hay citas en este periodo.</p>` : ''}
        <div class="agenda-cuadricula agenda-${vista}">${diasAgenda.map((d) => {
          const dia=iso(d), citasDia=citas.filter((c) => c.fecha_hora.slice(0,10)===dia).sort((a,b) => a.fecha_hora.localeCompare(b.fecha_hora));
          return UI.html`<section class="agenda-dia ${dia===hoy ? 'agenda-dia-actual' : ''} ${dia.slice(0,7)!==fecha.slice(0,7) ? 'agenda-dia-exterior' : ''} ${citasDia.length ? '' : 'agenda-dia-vacio'}" aria-label="${etiqueta(d,{dateStyle:'full'})}" aria-current="${dia===hoy ? 'date' : 'false'}">
            <h4>${etiqueta(d,{weekday:'short',day:'numeric',month:'short'})}</h4>
            ${citasDia.length ? citasDia.map((c) => UI.html`<button type="button" class="agenda-cita" data-gestion="detalle" data-id="${c.id_cita}">
              <strong>${c.fecha_hora.slice(11,16)} · ${c.paciente}</strong>${UI.getEstadoBadge(c.estado)}</button>`)
              : UI.html`<p class="agenda-sin-citas">Sin citas</p>`}
          </section>`;
        })}</div>`);
    } catch(e) { if (actual===solicitud) G.error(lista(),e.message); }
  }

  function ver(c) {
    if (!c) return;
    const zona=panel().querySelector('[data-detalle]');
    UI.render(zona,UI.html`<div class="panel-card"><h3>Cita #${c.id_cita} · ${c.paciente}</h3>
      <p>${c.medico} · ${c.sede_nombre} · ${UI.formatDateTime(c.fecha_hora)}</p>${UI.getEstadoBadge(c.estado)}
      <p>${c.motivo || ''}</p><div class="gestion-acciones">
        ${App.permite('historial') && c.id_atencion ? G.boton('Ver atención','atencion',c.id_atencion) : ''}
        ${App.permite('historial') && !c.id_atencion && c.estado!=='CANCELADA' && c.fecha_hora.slice(0,10)<=G.diaLima()
          ? G.boton('Registrar atención','atender',c.id_cita) : ''}
        ${App.permite('citas:gestionar') && c.estado!=='ATENDIDA' ? G.boton(c.estado==='CANCELADA'?'Reprogramar':'Editar cita','editar',c.id_cita) : ''}
        ${G.boton('Cerrar detalle','cerrar')}</div></div>`);
    zona.scrollIntoView({block:'nearest'});
  }

  async function disponibilidad(form) {
    const {medico,fecha}=G.entrada(form);
    const zona=panel().querySelector('[data-libres]');
    if (!medico) return G.error(zona,'Selecciona un médico para ver sus horas libres.');
    try {
      libres=await API.get(API.url('/profesionales/'+medico+'/disponibilidad',{fecha}));
      const profesional=medicos.find((m) => m.id_medico===Number(medico));
      zona.dataset.medico=medico;
      zona.dataset.sede=profesional?.id_sede || App.cuenta().id_sede;
      UI.render(zona,UI.html`<h3>Horas libres para el ${UI.formatDate(fecha)}</h3>
        <div class="gestion-acciones">${libres.length ? libres.map((h,i) => App.permite('citas:gestionar')
          ? G.boton(h.fecha_hora.slice(11,16),'agendar',i) : UI.html`<span>${h.fecha_hora.slice(11,16)}</span>`)
          : UI.html`<p>No hay horas libres para este día.</p>`}</div>`);
    } catch(e) { G.error(zona,e.message); }
  }

  async function init() {
    fecha=G.diaLima();
    UI.render(panel(),UI.html`<p class="empty-state">Preparando calendario…</p>`);
    try {
      const [,m,e]=await Promise.all([Sedes.cargar(),API.get('/medicos'),API.get('/especialidades')]);
      medicos=App.cuenta().id_medico ? m.filter((p) => p.id_medico===App.cuenta().id_medico) : m;
      especialidades=e;
    } catch(e) { G.error(panel(),e.message); return; }
    UI.render(panel(),UI.html`<div class="panel-card">
      <form class="gestion-filtros" data-filtros>
        ${G.campo('Vista','vista',vista,{ lista:[['dia','Día'],['semana','Semana'],['mes','Mes']] })}
        ${G.campo('Fecha','fecha',fecha,{ tipo:'date',obligatorio:true })}
        ${G.campo('Sede','sede',App.cuenta().id_sede,{ lista:sedes() })}
        ${G.campo('Especialidad','especialidad','',{ lista:[['','Todas'],...especialidades.map((e) => [e.id_especialidad,e.nombre])] })}
        ${G.campo('Médico','medico',App.cuenta().id_medico,{ lista:[['','Todos'],...medicos.map((m) => [m.id_medico,m.nombre])] })}
        ${G.campo('Estado','estado','',{ lista:opcionesEstado })}
        <button class="btn btn-secondary" type="submit">Aplicar filtros</button>
        ${G.boton('Ver horas libres','disponibilidad')}
      </form>
      <div class="gestion-acciones agenda-paginacion">
        ${G.boton('Anterior','anterior')}<h3 data-periodo></h3>${G.boton('Siguiente','siguiente')}${G.boton('Hoy','hoy')}
      </div><div data-calendario aria-live="polite"></div>
      </div><div data-libres class="gestion-horas" aria-live="polite"></div><div data-detalle></div>`);
    const form=panel().querySelector('[data-filtros]');
    form.addEventListener('submit',(ev) => {
      ev.preventDefault(); vista=form.elements.vista.value; fecha=form.elements.fecha.value; cargar();
    });
    UI.delegar(panel(),'click','[data-gestion]',(_,b) => {
      const cita=citas.find((c) => c.id_cita===Number(b.dataset.id));
      switch(b.dataset.gestion) {
        case 'anterior': mover(-1); break;
        case 'siguiente': mover(1); break;
        case 'hoy': fecha=G.diaLima(); form.elements.fecha.value=fecha; cargar(); break;
        case 'detalle': ver(cita); break;
        case 'cerrar': UI.render(panel().querySelector('[data-detalle]'),''); break;
        case 'atender': if(cita) HistorialModule.nueva(cita); break;
        case 'atencion': HistorialModule.abrir(b.dataset.id); break;
        case 'editar': if(cita) { App.navegar('citas'); CitasModule.abrirEdicion(cita.id_cita); } break;
        case 'disponibilidad': disponibilidad(form); break;
        case 'agendar': {
          const zona=panel().querySelector('[data-libres]');
          const hora=libres[Number(b.dataset.id)];
          if (hora) {
            App.navegar('citas');
            CitasModule.abrirCrear({ fecha:hora.fecha_hora,medico:zona.dataset.medico,sede:zona.dataset.sede });
          }
          break;
        }
      }
    });
    return cargar();
  }
  return { init,recargar:cargar };
})();
