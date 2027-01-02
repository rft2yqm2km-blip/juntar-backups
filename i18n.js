// Português (texto original) e inglês. T('texto em português', { valores }) devolve a língua ativa.
(function (g) {
  'use strict';

  // Textos fixos da página, pelo atributo data-i18n.
  const PAGE = {
    brand: 'Merge backups',
    pill: 'Unofficial · Free',
    h1: 'Your JW&nbsp;Library backups, <em>in a single file</em>',
    lead: 'Merge the JW Library backups from all your devices and restore everything on each of them. That way you never lose anything and can study anywhere.',
    cta: 'Get started',
    onefile: '1 file',
    disclaimer: '<strong>This is not an official platform of Jehovah’s Witnesses.</strong> It is only meant to help people who use the app.',
    n1t: 'Your files are not stored',
    n1d: 'Everything happens on your device.',
    n2t: 'No one has access',
    n2d: 'Your files are not sent anywhere and no one will have access to them. It is safe.',
    n3t: 'No cost',
    n3d: 'You pay nothing to use it.',
    attach: 'Attach your files',
    openchrome: 'Open in Chrome',
    copylink: 'Copy link',
    choose: 'Choose .jwlibrary files',
    hint: 'Tap here or drag them in. You need at least two.',
    keepold: 'If the same note or answer was changed in different ways, also keep the previous version',
    mirror: 'My devices use different Bibles: copy highlights to both <small>New World Translation and Study Bible. JW Library already shows notes in both.</small>',
    exshow: 'See example',
    exkeep: `<p>You have the same note on both devices. On your phone you changed it to “Pray in the morning” and later, on your tablet, to “Pray at night”.</p>
<div class="case"><b>Unticked</b>
<p>Prayer: Pray at night</p></div>
<div class="case"><b>Ticked</b>
<p>Prayer: Pray at night<br>Prayer (previous version): Pray in the morning</p></div>
<p>Different notes are always all kept, ticked or not.</p>`,
    exmirror: `<p>On your phone (New World Translation) you highlight “In the beginning”. On your tablet (Study Bible) you highlight “created the heavens”.</p>
<div class="case"><b>Unticked</b>
<small>New World Translation</small>
<p><mark class="hl-y">In the beginning</mark> God created the heavens and the earth.</p>
<small>Study Bible</small>
<p>In the beginning God <mark class="hl-g">created the heavens</mark> and the earth.</p></div>
<div class="case"><b>Ticked</b>
<small>New World Translation</small>
<p><mark class="hl-y">In the beginning</mark> God <mark class="hl-g">created the heavens</mark> and the earth.</p>
<small>Study Bible</small>
<p><mark class="hl-y">In the beginning</mark> God <mark class="hl-g">created the heavens</mark> and the earth.</p></div>
<p>Notes show in both Bibles, ticked or not.</p>`,
    merge: 'Merge',
    done: 'Done!',
    share: 'Share / open in another app',
    how: 'How to use',
    heroinstall: 'Install the app',
    it: 'Install the app',
    ip: 'Open it with one tap, like any other app. It even works without internet.',
    ib: 'Install the app',
    ibhow: 'See how to install',
    ios: 'On iPhone or iPad, open this site in <b>Safari</b>: tap <b>Share</b> (it may be in the ··· menu), <b>View more</b> if needed, then <b>Add to Home Screen</b>.',
    andr: 'On Android: open the browser menu <b>⋮</b> and tap <b>Install app</b> or <b>Add to Home screen</b>.',
    mac: 'On a Mac, in Safari: in the menu bar at the top of the screen, open <b>File</b> → <b>Add to Dock</b>.',
    desk: 'On a computer, use Chrome or Edge and click the install icon at the end of the address bar.',
    s1t: 'Create the backups',
    s1d: 'On each device, create a backup in JW Library (in the settings).',
    s2t: 'Gather the files',
    s2d: 'Move them to the same device (AirDrop, Drive, email…) and attach them here.',
    s3t: 'Merge',
    s3d: 'Tap Merge and download the new file.',
    s4t: 'Restore',
    s4d: 'On each device, restore that backup in JW Library.',
    warn: '<b>Warning:</b> restoring replaces what is on the device. Keep the original backups until you have checked that everything is there.',
    small: 'Anything you deleted on one device but still have on another will come back. When there is a conflict, the most recent backup wins. Different highlights over the same words are joined into one.',
    thankst: 'Did it help?',
    thanksp: 'Spread the word or buy me a coffee. It is optional: the tool is free.',
    tellb: 'Share the site with someone who needs it',
    tellonly: 'Only the link to the site is sent, never your file.',
    coffeet: 'Was this useful?',
    coffeep: 'If you like, you can buy me a coffee. It is completely optional: the tool is free.',
    coffeeb: 'Buy me a coffee',
    footer: 'Unofficial tool, not affiliated with Jehovah’s Witnesses or Watch Tower.<br>No cost.<br>Only visits and merges are counted, without cookies (GoatCounter).',
  };

  // Textos criados pelo código.
  const EN = {
    'Estás a ver o site dentro de outra aplicação. Se o botão dos ficheiros não abrir, abre o site no Chrome.': 'You are viewing the site inside another app. If the file button does not open, open the site in Chrome.',
    'Ligação copiada. Agora cola-a na barra de endereço do Chrome.': 'Link copied. Now paste it into the Chrome address bar.',
    'Os teus backups do JW Library, num só ficheiro': 'Your JW Library backups, in a single file',
    'As cópias do tablet e do telemóvel juntam-se num só ficheiro': 'The tablet and phone backups merge into a single file',
    'não foi possível carregar o SQLite. Verifica a ligação à internet e tenta de novo.': 'SQLite could not be loaded. Check your internet connection and try again.',
    'A ler…': 'Reading…',
    'data desconhecida': 'unknown date',
    'Aparelho': 'Device',
    '{device} · {date} · Notas: {notes} · Sublinhados: {marks}': '{device} · {date} · Notes: {notes} · Highlights: {marks}',
    'Remover {name}': 'Remove {name}',
    'Notas': 'Notes',
    'Sublinhados': 'Highlights',
    'Marcadores': 'Bookmarks',
    'Etiquetas e listas': 'Tags and playlists',
    'Respostas escritas': 'Written answers',
    'Itens de listas de reprodução': 'Playlist items',
    'Notas com alterações diferentes: {n} (ficou a mais recente).': 'Notes changed in different ways: {n} (the most recent one was kept).',
    'Versões anteriores guardadas à parte: {n}, com “(versão anterior)” no título.': 'Previous versions kept separately: {n}, with “(previous version)” in the title.',
    'Respostas escritas diferentes: {n} (ficou a mais completa ou a mais recente).': 'Written answers that differed: {n} (the more complete or most recent one was kept).',
    'Outras respostas guardadas como notas: {n}.': 'Other answers saved as notes: {n}.',
    'Junta os backups do JW Library do telemóvel e do tablet num só ficheiro. Grátis e não oficial.': 'Merge the JW Library backups from your phone and tablet into a single file. Free and unofficial.',
    'Ligação copiada. Agora é só colar numa mensagem.': 'Link copied. Now just paste it into a message.',
    'Copia esta ligação: {url}': 'Copy this link: {url}',
    'Sublinhados copiados para a outra Bíblia: {n}.': 'Highlights copied to the other Bible: {n}.',
    'Resposta escrita (versão anterior)': 'Written answer (previous version)',
    'Marcadores que não couberam (máximo de 10 por publicação): {n}.': 'Bookmarks that did not fit (10 per publication at most): {n}.',
    'Descarregar o ficheiro ({size})': 'Download the file ({size})',
    'Guardar ou partilhar o ficheiro ({size})': 'Save or share the file ({size})',
    'Partilhar / abrir noutra aplicação': 'Share / open in another app',
    'Não foi possível juntar: {error}': 'Could not merge: {error}',
    'Este navegador é demasiado antigo ou a página não está em https. Atualiza o navegador (no iPhone, iOS 16.4 ou mais recente).': 'This browser is too old or the page is not on https. Update your browser (on iPhone, iOS 16.4 or later).',
    'falta o manifest.json; não parece ser um backup do JW Library': 'manifest.json is missing; this does not look like a JW Library backup',
    'falta a base de dados': 'the database is missing',
    'a base de dados tem nomes de ficheiros não permitidos': 'the database has file names that are not allowed',
    'escolhe pelo menos dois ficheiros': 'choose at least two files',
    'A ler os ficheiros…': 'Reading the files…',
    'os backups são de versões diferentes. Atualiza o JW Library em todos os aparelhos e cria os backups de novo.': 'the backups are from different versions. Update JW Library on every device and create the backups again.',
    'A juntar {name}…': 'Merging {name}…',
    '{name}: falta um ficheiro multimédia': '{name}: a media file is missing',
    'o ficheiro está danificado ou tem conteúdo inesperado': 'the file is damaged or has unexpected content',
    'o aparelho ficou sem memória. Fecha outras aplicações ou usa um computador': 'the device ran out of memory. Close other apps or use a computer',
    'não foi possível ler o ficheiro. Guarda-o no aparelho e anexa-o de novo': 'the file could not be read. Save it on the device and attach it again',
    'A verificar o resultado…': 'Checking the result…',
    'A criar o ficheiro final…': 'Creating the final file…',
    'Unido': 'Merged',
    '(versão anterior)': '(previous version)',
    'um dos backups tem colunas desconhecidas. Atualiza o JW Library e cria os backups de novo.': 'one of the backups has unknown columns. Update JW Library and create the backups again.',
    'a base de dados tem conteúdo que o JW Library não cria, por isso foi recusada': 'the database has content that JW Library does not create, so it was rejected',
    'a verificação final da base de dados falhou, por isso não foi criado nenhum ficheiro': 'the final database check failed, so no file was created',
    'não é um ficheiro de backup válido (ou está incompleto)': 'this is not a valid backup file (or it is incomplete)',
    'índice do ZIP danificado': 'the ZIP index is damaged',
    'o ficheiro tem nomes não permitidos': 'the file has names that are not allowed',
    'o ficheiro tem entradas repetidas': 'the file has repeated entries',
    'entrada danificada: {name}': 'damaged entry: {name}',
    'ficheiro incompleto: {name}': 'incomplete file: {name}',
    'compressão não suportada em {name}': 'unsupported compression in {name}',
    'ficheiro corrompido: {name}': 'corrupted file: {name}',
    'demasiados ficheiros para um só backup': 'too many files for a single backup',
    'nome repetido no resultado: {name}': 'repeated name in the result: {name}',
    'o resultado passaria dos 4 GB, que este site não suporta': 'the result would be larger than 4 GB, which this site does not support',
  };

  let lang = 'pt';

  const T = (text, values = {}) =>
    ((lang === 'en' && EN[text]) || text).replace(/\{(\w+)\}/g, (m, k) => (k in values ? values[k] : m));

  const originals = new Map();

  function apply() {
    document.documentElement.lang = lang === 'en' ? 'en' : 'pt-PT';
    document.title = T('Os teus backups do JW Library, num só ficheiro');
    for (const el of document.querySelectorAll('[data-i18n]')) {
      if (!originals.has(el)) originals.set(el, el.innerHTML);
      el.innerHTML = lang === 'en' ? PAGE[el.getAttribute('data-i18n')] : originals.get(el);
    }
    document.querySelector('.art')?.setAttribute('aria-label', T('As cópias do tablet e do telemóvel juntam-se num só ficheiro'));
    for (const b of document.querySelectorAll('[data-lang]')) b.setAttribute('aria-pressed', String(b.dataset.lang === lang));
  }

  function set(value) {
    lang = value === 'en' ? 'en' : 'pt';
    try { g.localStorage.setItem('lang', lang); } catch { /* sem armazenamento */ }
    apply();
    g.dispatchEvent(new Event('langchange'));
  }

  g.T = T;
  g.I18n = { get locale() { return lang === 'en' ? 'en-GB' : 'pt-PT'; } };

  // Língua inicial: ?lang= no endereço, depois a última escolha, depois a do navegador.
  let saved = null;
  try { saved = g.localStorage.getItem('lang'); } catch { /* sem armazenamento */ }
  const wanted = new URLSearchParams(g.location.search).get('lang') || saved || g.navigator.language || 'pt';
  lang = wanted.toLowerCase().startsWith('pt') ? 'pt' : 'en';
  apply();
  for (const b of document.querySelectorAll('[data-lang]')) b.addEventListener('click', () => set(b.dataset.lang));
})(globalThis);
