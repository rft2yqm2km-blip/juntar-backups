(function () {
  'use strict';

  const SQLJS = 'https://cdnjs.cloudflare.com/ajax/libs/sql.js/1.13.0/';
  const SRI = { 'sql-wasm.js': 'sha384-DJiKBv+LC78e5InEB+MvFIAH079ynMK/ERTtFUCpDzXhH1Bht7aVfpg3yOVsuYl9', 'sql-wasm.wasm': 'sha384-6ZuuATBQILaZsPJlJK3qnWdqkbq+uewAZt7SZG+qToG8hZJu8u88xg2ipZi99uOA' };

  const $ = (id) => document.getElementById(id);
  const items = []; // { file, info, error }
  let busy = false;
  let sqlPromise = null;
  let resultUrl = null;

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
        throw new Error('não foi possível carregar o SQLite. Verifica a ligação à internet e tenta de novo.');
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

  const num = (n) => n.toLocaleString('pt-PT');

  function status(text, isError) {
    $('status').textContent = text;
    $('status').className = isError ? 'error' : '';
  }

  function describeText(it) {
    if (it.error) return it.error;
    if (!it.info) return 'A ler…';
    const { device, date, counts } = it.info;
    const when = date ? new Date(date).toLocaleDateString('pt-PT') : 'data desconhecida';
    return `${device || 'Aparelho'} · ${when} · ${num(counts.notes)} notas · ${num(counts.marks)} sublinhados`;
  }

  function render() {
    $('list').replaceChildren(...items.map((it) => {
      const li = el('li', undefined, it.error ? 'error' : '');
      const info = el('div', undefined, 'info');
      info.append(el('b', it.file.name), el('small', describeText(it)));
      const remove = el('button', '✕');
      remove.type = 'button';
      remove.disabled = busy;
      remove.setAttribute('aria-label', 'Remover ' + it.file.name);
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
    if (resultUrl) URL.revokeObjectURL(resultUrl);
    resultUrl = null;
  }

  // Um ficheiro de cada vez, para não gastar demasiada memória no telemóvel.
  let queue = Promise.resolve();

  function add(files) {
    if (busy) return;
    for (const file of files) {
      if (items.some((it) => it.file.name === file.name && it.file.size === file.size && it.file.lastModified === file.lastModified)) continue;
      const it = { file, info: null, error: '' };
      items.push(it);
      clearResult();
      queue = queue.then(async () => {
        try {
          it.info = await window.Backup.describe(file, await opener());
        } catch (err) {
          it.error = err.message;
        }
        render();
      });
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
      tile.append(el('dt', label), el('dd', num(counts[k])));
      return tile;
    }));

    const notes = [];
    if (totals.noteConflicts) notes.push(`${num(totals.noteConflicts)} notas tinham alterações diferentes: ficou a mais recente.`);
    if (totals.noteCopies) notes.push(`${num(totals.noteCopies)} versões anteriores foram guardadas à parte, com “(versão anterior)” no título.`);
    if (totals.fieldConflicts) notes.push(`${num(totals.fieldConflicts)} respostas escritas eram diferentes: ficou a do backup mais recente.`);
    if (totals.bookmarksDropped) notes.push(`${num(totals.bookmarksDropped)} marcadores não couberam (máximo de 10 por publicação).`);
    $('notes').replaceChildren(...notes.map((t) => el('li', t)));

    resultUrl = URL.createObjectURL(blob);
    $('download').href = resultUrl;
    $('download').download = name;
    $('download').textContent = `Descarregar o ficheiro (${num(Math.max(1, Math.round(blob.size / 1e6)))} MB)`;

    const file = new File([blob], name, { type: blob.type });
    const canShare = !!navigator.canShare && navigator.canShare({ files: [file] });
    $('share').hidden = !canShare;
    $('share').onclick = () => navigator.share({ files: [file] }).catch(() => {});

    $('result').hidden = false;
    $('result').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  $('merge').onclick = async () => {
    busy = true;
    clearResult();
    render();
    try {
      const result = await window.Backup.merge(items.map((it) => it.file), await opener(), {
        progress: (t) => status(t),
        keepOld: $('keepOld').checked,
      });
      status('');
      showResult(result);
    } catch (err) {
      status('Não foi possível juntar: ' + err.message, true);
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

  if (!window.DecompressionStream || !window.CompressionStream || !window.crypto?.subtle) {
    status('Este navegador é demasiado antigo ou a página não está em https. Atualiza o navegador (no iPhone, iOS 16.4 ou mais recente).', true);
    $('input').disabled = true;
  } else {
    loadSql().catch((err) => status(err.message, true));
  }
})();
