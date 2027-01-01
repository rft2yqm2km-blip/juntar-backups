// Botão "Instalar a app". No Android e no Chrome do computador o navegador tem uma janela
// própria; nos outros (como o iPhone) só se instala pelo menu, e o botão mostra os passos.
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
  // "Instalar a app" só quando o botão instala mesmo; senão, "Como instalar".
  const label = (direct) => { $('label-install').hidden = !direct; $('label-how').hidden = direct; };

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    prompt = e;
    label(true);
    $(how).hidden = true;
  });

  async function install() {
    if (!prompt) { $(how).hidden = false; return; }
    const event = prompt;
    prompt = null;
    label(false);
    event.prompt();
    await event.userChoice;
  }

  $('install-button').addEventListener('click', install);
  $('hero-install').addEventListener('click', install);
  window.addEventListener('appinstalled', hide);
})();
