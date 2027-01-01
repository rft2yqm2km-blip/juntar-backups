// Botão "Instalar". No Android e no computador o navegador tem uma janela própria;
// no iPhone e no iPad a instalação faz-se pelo menu de partilha do Safari.
(function () {
  'use strict';

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

  const card = document.getElementById('install');
  const button = document.getElementById('install-button');
  const installed = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  if (installed) return;

  const apple = /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  let prompt = null;

  if (apple) {
    card.hidden = false;
    document.getElementById('install-ios').hidden = false;
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    prompt = e;
    card.hidden = false;
    button.hidden = false;
  });

  button.addEventListener('click', async () => {
    if (!prompt) return;
    prompt.prompt();
    await prompt.userChoice;
    prompt = null;
    button.hidden = true;
  });

  window.addEventListener('appinstalled', () => { card.hidden = true; });
})();
