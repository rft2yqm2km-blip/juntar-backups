// Junta vários ficheiros .jwlibrary num só. Usa Zip e Merge.
// openDb(bytes) -> { all, run, export(), close() }
(function (g) {
  'use strict';

  const t = (text, values) => (g.T ? g.T(text, values) : text.replace(/\{(\w+)\}/g, (m, k) => values?.[k] ?? m));

  const DB = 'userData.db';
  const THUMB = 'default_thumbnail.png';
  const reserved = (name) => ['userdata.db', 'manifest.json'].includes(String(name).toLowerCase());

  async function open(file) {
    try {
      const entries = await g.Zip.read(file);
      const m = entries.get('manifest.json');
      if (!m) throw new Error(t('falta o manifest.json; não parece ser um backup do JW Library'));
      const manifest = JSON.parse(new TextDecoder().decode(await g.Zip.extract(m)));
      const info = manifest.userDataBackup;
      if (!info || (info.databaseName || DB) !== DB || !entries.get(DB)) throw new Error(t('falta a base de dados'));
      return { file, entries, manifest };
    } catch (err) {
      throw new Error(`${file.name}: ${err.message}`);
    }
  }

  // Abre a base de dados e recusa conteúdo que o JW Library nunca cria.
  async function database(b, openDb) {
    const db = openDb(await g.Zip.extract(b.entries.get(DB)));
    try {
      g.Merge.validate(db);
      const paths = db.all('SELECT FilePath FROM IndependentMedia').map((m) => m.FilePath);
      if (paths.some(reserved)) throw new Error(t('a base de dados tem nomes de ficheiros não permitidos'));
      return { db, paths };
    } catch (err) {
      db.close();
      throw new Error(`${b.file.name}: ${err.message}`);
    }
  }

  const time = (b) => Date.parse(b.manifest.userDataBackup.lastModifiedDate) || 0;

  const hex = (buf) => [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, '0')).join('');

  const stamp = (d) => d.toISOString().replace(/\.\d+Z$/, '+0000');

  async function merge(files, openDb, { progress = () => {}, keepOld = true } = {}) {
    if (files.length < 2) throw new Error(t('escolhe pelo menos dois ficheiros'));
    progress(t('A ler os ficheiros…'));
    const backups = [];
    for (const f of files) backups.push(await open(f));
    backups.sort((a, b) => time(b) - time(a)); // mais recente primeiro

    const versions = new Set(backups.map((b) => b.manifest.userDataBackup.schemaVersion));
    if (versions.size > 1) {
      throw new Error(t('os backups são de versões diferentes. Atualiza o JW Library em todos os aparelhos e cria os backups de novo.'));
    }

    const [base, ...rest] = backups;
    const first = await database(base, openDb);
    const dst = first.db;
    try {
      // nome final no ZIP -> entrada de origem. Só se copia o que a base de dados usa.
      const media = new Map();
      for (const name of [THUMB, ...first.paths]) {
        const entry = base.entries.get(name);
        if (entry) media.set(name, entry);
      }
      const totals = {};

      for (const b of rest) {
        progress(t('A juntar {name}…', { name: b.file.name }));
        const { db: src } = await database(b, openDb);
        try {
          const { stats, copies } = g.Merge.mergeInto(dst, src, { keepOld });
          for (const k in stats) totals[k] = (totals[k] || 0) + stats[k];
          for (const { from, to } of copies) {
            const entry = b.entries.get(from);
            if (!entry) throw new Error(t('{name}: falta o ficheiro multimédia {file}', { name: b.file.name, file: from }));
            media.set(to, entry);
          }
          if (!media.has(THUMB) && b.entries.has(THUMB)) media.set(THUMB, b.entries.get(THUMB));
        } finally {
          src.close();
        }
      }

      progress(t('A verificar o resultado…'));
      g.Merge.check(dst);
      const counts = g.Merge.count(dst);
      const bytes = dst.export();

      progress(t('A criar o ficheiro final…'));
      const now = new Date();
      const name = `UserdataBackup_${now.toISOString().slice(0, 10)}_${t('Unido')}.jwlibrary`;
      const manifest = {
        name,
        creationDate: stamp(now),
        version: base.manifest.version,
        type: base.manifest.type,
        userDataBackup: {
          ...base.manifest.userDataBackup,
          databaseName: DB,
          deviceName: t('Unido'),
          lastModifiedDate: stamp(now),
          hash: hex(await g.crypto.subtle.digest('SHA-256', bytes)),
        },
      };

      const items = [
        await g.Zip.pack(DB, bytes),
        await g.Zip.pack('manifest.json', new TextEncoder().encode(JSON.stringify(manifest))),
      ];
      for (const [entryName, e] of media) items.push({ ...e, name: entryName, data: await g.Zip.rawData(e) });

      return { name, blob: g.Zip.write(items), counts, totals };
    } finally {
      dst.close();
    }
  }

  // Resumo de um só ficheiro, para mostrar na lista.
  async function describe(file, openDb) {
    const b = await open(file);
    const { db } = await database(b, openDb);
    try {
      return { device: b.manifest.userDataBackup.deviceName, date: time(b), counts: g.Merge.count(db) };
    } finally {
      db.close();
    }
  }

  g.Backup = { merge, describe };
})(globalThis);
