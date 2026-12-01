(() => {
  const clave = 'nexo-salud-tema';
  const preferencia = window.matchMedia('(prefers-color-scheme: dark)');
  const raiz = document.documentElement;
  let eleccion;

  try {
    const guardado = localStorage.getItem(clave);
    if (guardado === 'claro' || guardado === 'oscuro') eleccion = guardado;
  } catch {
    // La preferencia sigue disponible durante la visita.
  }

  function aplicar() {
    const tema = eleccion || (preferencia.matches ? 'oscuro' : 'claro');
    raiz.dataset.tema = tema;
    document.querySelectorAll('[data-tema-control]').forEach((control) => {
      control.setAttribute('aria-checked', String(tema === 'oscuro'));
    });
  }

  aplicar();
  preferencia.addEventListener('change', aplicar);
  window.addEventListener('storage', (evento) => {
    if (evento.key !== clave) return;
    eleccion = evento.newValue === 'oscuro' || evento.newValue === 'claro' ? evento.newValue : undefined;
    aplicar();
  });

  document.addEventListener('DOMContentLoaded', () => {
    aplicar();
    document.querySelectorAll('[data-tema-control]').forEach((control) => {
      control.addEventListener('click', () => {
        eleccion = raiz.dataset.tema === 'oscuro' ? 'claro' : 'oscuro';
        try { localStorage.setItem(clave, eleccion); } catch {}
        aplicar();
      });
    });
  });
})();
