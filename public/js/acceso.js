const formulario = document.getElementById('form-acceso');
const usuario = document.getElementById('acceso-usuario');
const clave = document.getElementById('acceso-clave');
const verClave = document.getElementById('btn-ver-clave');
const entrar = document.getElementById('btn-iniciar-sesion');
const aviso = document.getElementById('error-acceso');

if (new URLSearchParams(window.location.search).get('motivo') === 'sesion') {
  aviso.textContent = 'Tu sesión terminó. Vuelve a entrar para continuar.';
}

verClave.addEventListener('click', () => {
  const mostrar = clave.type === 'password';
  clave.type = mostrar ? 'text' : 'password';
  verClave.textContent = mostrar ? 'Ocultar' : 'Mostrar';
});

formulario.addEventListener('submit', async (evento) => {
  evento.preventDefault();
  aviso.textContent = '';
  entrar.disabled = true;
  entrar.textContent = 'Entrando...';
  try {
    await API.post('/acceso/iniciar', { usuario: usuario.value, clave: clave.value });
    formulario.reset();
    window.location.replace('/');
  } catch (error) {
    aviso.textContent = error.message;
    entrar.disabled = false;
    entrar.textContent = 'Entrar a Nexo Salud';
  }
});

window.addEventListener('pageshow', (evento) => {
  if (evento.persisted) window.location.reload();
});
