// Junta vários ficheiros .jwlibrary num só. Usa Zip e Merge.
// openDb(bytes) -> { all, run, export(), close() }
(function (g) {
  'use strict';

  const DB = 'userData.db';

  async function open(file) {
    try {
      const entries = await g.Zip.read(file);
      const m = entries.get('manifest.json');
      if (!m) throw new Error('falta o manifest.json; não parece ser um backup do JW Library');
      const manifest = JSON.parse(new TextDecoder().decode(await g.Zip.extract(m)));
      const info = manifest.userDataBackup;
      if (!info || !entries.get(info.databaseName || DB)) throw new Error('falta a base de dados');
      return { file, entries, manifest, dbName: info.databaseName || DB };
    } catch (err) {
      throw new Error(`${file.name}: ${err.message}`);
    }
  }

  const time = (b) => Date.parse(b.manifest.userDataBackup.lastModifiedDate) || 0;

  const hex = (buf) => [...new Uint8Array(buf)].map((x) => x.toString(16).padStart(2, '0')).join('');

  const stamp = (d) => d.toISOString().replace(/\.\d+Z$/, '+0000');

  async function merge(files, openDb, { progress = () => {}, keepOld = true } = {}) {
    if (files.length < 2) throw new Error('escolhe pelo menos dois ficheiros');
    progress('A ler os ficheiros…');
    const backups = [];
    for (const f of files) backups.push(await open(f));
    backups.sort((a, b) => time(b) - time(a)); // mais recente primeiro

    const versions = new Set(backups.map((b) => b.manifest.userDataBackup.schemaVersion));
    if (versions.size > 1) {
      throw new Error('os backups são de versões diferentes. Atualiza o JW Library em todos os aparelhos e cria os backups de novo.');
    }

    const [base, ...rest] = backups;
    const dst = openDb(await g.Zip.extract(base.entries.get(base.dbName)));
    try {
      // nome final no ZIP -> entrada de origem
      const media = new Map([...base.entries].filter(([n]) => n !== base.dbName && n !== 'manifest.json'));
      const totals = {};

      for (const b of rest) {
        progress(`A juntar ${b.file.name}…`);
        const src = openDb(await g.Zip.extract(b.entries.get(b.dbName)));
        try {
          const { stats, copies } = g.Merge.mergeInto(dst, src, { keepOld });
          for (const k in stats) totals[k] = (totals[k] || 0) + stats[k];
          for (const { from, to } of copies) {
            const entry = b.entries.get(from);
            if (!entry) throw new Error(`${b.file.name}: falta o ficheiro multimédia ${from}`);
            media.set(to, entry);
          }
          for (const [name, entry] of b.entries) {
            const isMedia = src.all('SELECT 1 FROM IndependentMedia WHERE FilePath = ?', [name]).length;
            if (!isMedia && name !== b.dbName && name !== 'manifest.json' && !media.has(name)) media.set(name, entry);
          }
        } finally {
          src.close();
        }
      }

      progress('A verificar o resultado…');
      g.Merge.check(dst);
      const counts = g.Merge.count(dst);
      const bytes = dst.export();

      progress('A criar o ficheiro final…');
      const now = new Date();
      const name = `UserdataBackup_${now.toISOString().slice(0, 10)}_Unido.jwlibrary`;
      const manifest = {
        name,
        creationDate: stamp(now),
        version: base.manifest.version,
        type: base.manifest.type,
        userDataBackup: {
          ...base.manifest.userDataBackup,
          databaseName: DB,
          deviceName: 'Unido',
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
    const db = openDb(await g.Zip.extract(b.entries.get(b.dbName)));
    try {
      return { device: b.manifest.userDataBackup.deviceName, date: time(b), counts: g.Merge.count(db) };
    } finally {
      db.close();
    }
  }

  g.Backup = { merge, describe };
})(globalThis);
