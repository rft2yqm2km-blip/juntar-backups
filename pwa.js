// Botão "Instalar a app". No Android e no Chrome do computador o navegador tem uma janela
// própria e aparece o botão; nos outros (como o iPhone) só se instala pelo menu, e em vez
// do botão há uma linha "Ver como instalar" que abre os passos.
(function () {
  'use strict';

  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

  const $ = (id) => document.getElementById(id);
  const hide = () => { $('install').hidden = true; $('hero-install').hidden = true; };
  const installed = window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  if (installed) return hide();

  const ua = navigator.userAgent;
  const apple = /iPhone|iPad|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const how = apple ? 'how-ios'
    : /Android/.test(ua) ? 'how-android'
    : /Macintosh/.test(ua) && /Safari/.test(ua) && !/Chrome|Chromium|Edg|Firefox/.test(ua) ? 'how-mac'
    : 'how-desktop';
  let prompt = null;
  // O botão só aparece quando instala mesmo, para não parecer que faz algo que não faz.
  const direct = (yes) => { $('install-button').hidden = !yes; $('how-box').hidden = yes; };
  $(how).hidden = false;

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    prompt = e;
    direct(true);
  });

  async function install() {
    if (!prompt) { $('how-box').open = true; return; } // a ligação do topo abre os passos
    const event = prompt;
    prompt = null;
    direct(false);
    event.prompt();
    await event.userChoice;
  }

  $('install-button').addEventListener('click', install);
  $('hero-install').addEventListener('click', install);
  window.addEventListener('appinstalled', hide);
})();
