(function () {
  'use strict';

  const SQLJS = 'https://cdnjs.cloudflare.com/ajax/libs/sql.js/1.13.0/';
  const SRI = { 'sql-wasm.js': 'sha384-DJiKBv+LC78e5InEB+MvFIAH079ynMK/ERTtFUCpDzXhH1Bht7aVfpg3yOVsuYl9', 'sql-wasm.wasm': 'sha384-6ZuuATBQILaZsPJlJK3qnWdqkbq+uewAZt7SZG+qToG8hZJu8u88xg2ipZi99uOA' };

  const $ = (id) => document.getElementById(id);
  const items = []; // { file, info, error }
  let busy = false;
  let sqlPromise = null;
  let resultUrl = null;
  let lastResult = null;

  // Conta visitas e junções no GoatCounter, sem cookies, com uma imagem de 1×1 píxel.
  // Só segue a palavra "/" ou "juntou": nada sobre os ficheiros.
  function count(what, event) {
    if (location.hostname !== 'mergebackups.eu') return;
    const pixel = new Image();
    pixel.referrerPolicy = 'no-referrer';
    pixel.src = `https://mergebackups.goatcounter.com/count?p=${what}${event ? '&e=true' : ''}&rnd=${Date.now()}`;
  }
  count('/');

  function loadSql() {
    if (!sqlPromise) {
      sqlPromise = (async () => {
        await new Promise((resolve, reject) => {
          const s = document.createElement('script');
          s.src = SQLJS + 'sql-wasm.js';
          s.integrity = SRI['sql-wasm.js'];
          s.crossOrigin = 'anonymous';
          s.onload = resolve;
          s.onerror = reject;
          document.head.append(s);
        });
        const res = await fetch(SQLJS + 'sql-wasm.wasm', { integrity: SRI['sql-wasm.wasm'] });
        return window.initSqlJs({ wasmBinary: await res.arrayBuffer() });
      })().catch(() => {
        sqlPromise = null;
        throw Object.assign(new Error(T('não foi possível carregar o SQLite. Verifica a ligação à internet e tenta de novo.')), { shown: true });
      });
    }
    return sqlPromise;
  }

  async function opener() {
    const SQL = await loadSql();
    return (bytes) => {
      const db = new SQL.Database(bytes);
      return {
        all(sql, params = []) {
          const st = db.prepare(sql);
          try {
            st.bind(params);
            const rows = [];
            while (st.step()) rows.push(st.getAsObject());
            return rows;
          } finally {
            st.free();
          }
        },
        run(sql, params = []) { db.run(sql, params); },
        export: () => db.export(),
        close: () => db.close(),
      };
    };
  }

  const el = (tag, text, cls) => {
    const e = document.createElement(tag);
    if (text !== undefined) e.textContent = text;
    if (cls) e.className = cls;
    return e;
  };

  const num = (n) => n.toLocaleString(I18n.locale);

  function status(text, isError) {
    $('status').textContent = text;
    $('status').className = isError ? 'error' : '';
  }

  function describeText(it) {
    if (it.error) return it.error;
    if (!it.info) return T('A ler…');
    const { device, date, counts } = it.info;
    return T('{device} · {date} · Notas: {notes} · Sublinhados: {marks}', {
      device: device || T('Aparelho'),
      date: date ? new Date(date).toLocaleDateString(I18n.locale) : T('data desconhecida'),
      notes: num(counts.notes),
      marks: num(counts.marks),
    });
  }

  function render() {
    $('list').replaceChildren(...items.map((it) => {
      const li = el('li', undefined, it.error ? 'error' : '');
      const info = el('div', undefined, 'info');
      info.append(el('b', it.file.name), el('small', describeText(it)));
      const remove = el('button', '✕');
      remove.type = 'button';
      remove.disabled = busy;
      remove.setAttribute('aria-label', T('Remover {name}', { name: it.file.name }));
      remove.onclick = () => {
        items.splice(items.indexOf(it), 1);
        clearResult();
        status('');
        render();
      };
      li.append(info, remove);
      return li;
    }));
    $('merge').disabled = busy || items.length < 2 || items.some((it) => !it.info);
  }

  function clearResult() {
    $('result').hidden = true;
    $('coffee').hidden = false;
    $('tell-done').hidden = true;
    lastResult = null;
    if (resultUrl) URL.revokeObjectURL(resultUrl);
    resultUrl = null;
  }

  // Um ficheiro de cada vez, para não gastar demasiada memória no telemóvel.
  let queue = Promise.resolve();

  function read(it) {
    queue = queue.then(async () => {
      try {
        it.info = await window.Backup.describe(it.file, await opener());
      } catch (err) {
        it.error = window.Backup.reason(err);
      }
      render();
    });
  }

  function add(files) {
    if (busy) return;
    for (const file of files) {
      if (items.some((it) => it.file.name === file.name && it.file.size === file.size && it.file.lastModified === file.lastModified)) continue;
      const it = { file, info: null, error: '' };
      items.push(it);
      clearResult();
      read(it);
    }
    status('');
    render();
  }

  const LABELS = {
    notes: 'Notas', marks: 'Sublinhados', bookmarks: 'Marcadores', tags: 'Etiquetas e listas',
    fields: 'Respostas escritas', playlist: 'Itens de listas de reprodução',
  };

  function showResult({ name, blob, counts, totals }) {
    $('counts').replaceChildren(...Object.entries(LABELS).map(([k, label]) => {
      const tile = el('div');
      tile.append(el('dt', T(label)), el('dd', num(counts[k])));
      return tile;
    }));

    const notes = [
      [totals.noteConflicts, 'Notas com alterações diferentes: {n} (ficou a mais recente).'],
      [totals.noteCopies, 'Versões anteriores guardadas à parte: {n}, com “(versão anterior)” no título.'],
      [totals.fieldConflicts, 'Respostas escritas diferentes: {n} (ficou a mais completa ou a mais recente).'],
      [totals.fieldCopies, 'Outras respostas guardadas como notas: {n}.'],
      [totals.marksMirrored, 'Sublinhados copiados para a outra Bíblia: {n}.'],
      [totals.bookmarksDropped, 'Marcadores que não couberam (máximo de 10 por publicação): {n}.'],
    ].filter(([n]) => n).map(([n, text]) => T(text, { n: num(n) }));
    $('notes').replaceChildren(...notes.map((t) => el('li', t)));

    resultUrl = URL.createObjectURL(blob);
    $('download').href = resultUrl;
    $('download').download = name;
    const size = blob.size < 1e6 ? `${num(Math.max(1, Math.round(blob.size / 1e3)))} KB` : `${num(Math.round(blob.size / 1e6))} MB`;
    $('download').textContent = T('Descarregar o ficheiro ({size})', { size });

    const file = new File([blob], name, { type: blob.type });
    const canShare = !!navigator.canShare && navigator.canShare({ files: [file] });
    $('share').hidden = !canShare;
    $('share').onclick = () => navigator.share({ files: [file] }).catch(() => {});
    // Na app instalada no iPhone, descarregar só abre uma pré-visualização: guarda-se pela partilha.
    const viaShare = canShare && navigator.standalone === true;
    $('download').hidden = viaShare;
    $('share').classList.toggle('primary', viaShare);
    $('share').textContent = viaShare ? T('Guardar ou partilhar o ficheiro ({size})', { size }) : T('Partilhar / abrir noutra aplicação');

    $('result').hidden = false;
    $('coffee').hidden = true; // o resultado já tem o café e a partilha
    $('tell-done').hidden = true;
    lastResult = { name, blob, counts, totals };
  }

  // Confetis desenhados aqui mesmo (sem bibliotecas). Não apanham toques e não aparecem a quem
  // pediu menos movimento no aparelho.
  function celebrate() {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const canvas = el('canvas');
    canvas.className = 'confetti';
    canvas.setAttribute('aria-hidden', 'true');
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const ratio = window.devicePixelRatio || 1;
    const width = window.innerWidth;
    const height = window.innerHeight;
    canvas.width = width * ratio;
    canvas.height = height * ratio;
    ctx.scale(ratio, ratio);
    document.body.append(canvas);

    const colours = ['#ffcc00', '#ff6b6b', '#4cd964', '#3fa9f5', '#b28dff', '#ff9f43'];
    const pieces = Array.from({ length: 140 }, (_, i) => ({
      x: Math.random() * width,
      y: -20 - Math.random() * height * 0.6,
      vx: (Math.random() - 0.5) * 90,
      vy: height * (0.35 + Math.random() * 0.35),
      size: 6 + Math.random() * 6,
      turn: Math.random() * Math.PI,
      spin: (Math.random() - 0.5) * 12,
      colour: colours[i % colours.length],
    }));

    const LENGTH = 2600;
    let start = 0;
    let last = 0;
    const frame = (now) => {
      if (!start) start = last = now;
      const dt = Math.min(now - last, 50) / 1000;
      last = now;
      ctx.clearRect(0, 0, width, height);
      ctx.globalAlpha = Math.min(1, Math.max(0, (LENGTH - (now - start)) / 500));
      for (const p of pieces) {
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.turn += p.spin * dt;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.turn);
        ctx.fillStyle = p.colour;
        ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2);
        ctx.restore();
      }
      if (now - start < LENGTH) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
    // Sai sempre, mesmo que o separador fique em segundo plano e a animação pare.
    setTimeout(() => canvas.remove(), LENGTH + 200);
  }

  // Aviso junto à caixa dos ficheiros, onde se vê: navegador demasiado antigo, ou site aberto
  // dentro de outra aplicação no Android (Instagram, Facebook, WhatsApp…), onde o botão pode não abrir.
  const android = /Android/i.test(navigator.userAgent);
  const embedded = android && /; wv\)|FBAN|FBAV|FB_IAB|Instagram|\bLine\/|BytedanceWebview|musical_ly/.test(navigator.userAgent);
  const tooOld = !window.DecompressionStream || !window.CompressionStream || !window.crypto?.subtle;
  const siteUrl = () => (document.documentElement.lang === 'en' ? 'https://mergebackups.eu/?lang=en' : 'https://mergebackups.eu/');

  function showNotice() {
    if (!tooOld && !embedded) return;
    $('notice-text').textContent = tooOld
      ? T('Este navegador é demasiado antigo ou a página não está em https. Atualiza o navegador (no iPhone, iOS 16.4 ou mais recente).')
      : T('Estás a ver o site dentro de outra aplicação. Se o botão dos ficheiros não abrir, abre o site no Chrome.');
    $('open-chrome').href = `intent://${siteUrl().slice('https://'.length)}#Intent;scheme=https;package=com.android.chrome;end`;
    $('open-chrome').hidden = $('copy-link').hidden = !android;
    $('notice-done').hidden = true;
    $('notice').hidden = false;
  }

  $('copy-link').onclick = async () => {
    let message;
    try {
      await navigator.clipboard.writeText(siteUrl());
      message = T('Ligação copiada. Agora cola-a na barra de endereço do Chrome.');
    } catch {
      message = T('Copia esta ligação: {url}', { url: siteUrl() });
    }
    $('notice-done').textContent = message;
    $('notice-done').hidden = false;
  };

  window.addEventListener('langchange', () => {
    showNotice();
    status('');
    if (lastResult) {
      URL.revokeObjectURL(resultUrl);
      showResult(lastResult);
    }
    // Os erros já estavam escritos na outra língua: ler esses ficheiros de novo.
    for (const it of items.filter((x) => x.error)) {
      it.error = '';
      read(it);
    }
    render();
  });

  // Partilha só o endereço do site; o ficheiro junto tem o seu próprio botão, no resultado.
  $('tell-button').onclick = async () => {
    const url = siteUrl();
    const text = T('Junta os backups do JW Library do telemóvel e do tablet num só ficheiro. Grátis e não oficial.');
    if (navigator.share) {
      navigator.share({ text, url }).catch(() => {});
      return;
    }
    let message;
    try {
      await navigator.clipboard.writeText(url);
      message = T('Ligação copiada. Agora é só colar numa mensagem.');
    } catch {
      message = T('Copia esta ligação: {url}', { url });
    }
    $('tell-done').textContent = message;
    $('tell-done').hidden = false;
  };

  $('merge').onclick = async () => {
    busy = true;
    clearResult();
    render();
    try {
      const result = await window.Backup.merge(items.map((it) => it.file), await opener(), {
        progress: (t) => status(t),
        keepOld: $('keepOld').checked,
        mirror: $('mirror').checked,
      });
      status('');
      showResult(result);
      count('juntou', true);
      celebrate();
      $('result').scrollIntoView({ behavior: 'smooth', block: 'start' });
    } catch (err) {
      status(T('Não foi possível juntar: {error}', { error: window.Backup.reason(err) }), true);
    }
    busy = false;
    render();
  };

  $('input').onchange = (e) => {
    add([...e.target.files]);
    e.target.value = '';
  };

  const drop = $('drop');
  for (const type of ['dragover', 'drop']) window.addEventListener(type, (e) => e.preventDefault());
  drop.addEventListener('dragover', () => drop.classList.add('over'));
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  window.addEventListener('drop', (e) => {
    drop.classList.remove('over');
    add([...e.dataTransfer.files]);
  });

  showNotice();
  if (tooOld) {
    $('input').disabled = true;
    drop.classList.add('off');
  } else {
    loadSql().catch((err) => status(err.message, true));
  }
})();
