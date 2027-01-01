// Motor de junção: acrescenta o conteúdo de uma base de dados (src) a outra (dst).
// dst é sempre o backup mais recente, por isso ganha em caso de conflito.
// "db" é um objeto com all(sql, params) -> linhas e run(sql, params).
(function (g) {
  'use strict';

  const t = (text, values) => (g.T ? g.T(text, values) : text.replace(/\{(\w+)\}/g, (m, k) => values?.[k] ?? m));
  // Erro escrito por este site: só estas mensagens chegam ao ecrã.
  const fail = (message) => Object.assign(new Error(message), { shown: true });

  const key = (...v) => JSON.stringify(v.map((x) => (x === undefined ? null : x)));

  // O iPhone grava o SHA-256 sem os zeros à esquerda de cada byte; outros aparelhos
  // podem gravar os 64 caracteres. Normaliza para os poder comparar.
  const normHash = (h) => {
    const s = String(h).toLowerCase();
    return s.length === 64 ? s.match(/../g).map((p) => p.replace(/^0/, '')).join('') : s;
  };

  const quote = (name) => `"${String(name).replace(/"/g, '""')}"`;
  const columnCache = new WeakMap();

  function columns(db, table) {
    if (!columnCache.has(db)) columnCache.set(db, new Map());
    const cache = columnCache.get(db);
    if (!cache.has(table)) cache.set(table, new Set(db.all(`PRAGMA table_info(${quote(table)})`).map((c) => c.name)));
    return cache.get(table);
  }

  function insert(db, table, row) {
    const cols = Object.keys(row);
    // Os nomes vêm do outro ficheiro: só se aceitam colunas que o destino já tem.
    if (!cols.every((c) => columns(db, table).has(c))) {
      throw fail(t('um dos backups tem colunas desconhecidas. Atualiza o JW Library e cria os backups de novo.'));
    }
    db.run(
      `INSERT INTO ${quote(table)} (${cols.map(quote).join(',')}) VALUES (${cols.map(() => '?').join(',')})`,
      cols.map((c) => row[c])
    );
    return db.all('SELECT last_insert_rowid() AS id')[0].id;
  }

  const without = (row, ...cols) => {
    const copy = { ...row };
    for (const c of cols) delete copy[c];
    return copy;
  };

  function groupBy(rows, col) {
    const m = new Map();
    for (const r of rows) {
      if (!m.has(r[col])) m.set(r[col], []);
      m.get(r[col]).push(r);
    }
    return m;
  }

  // Índice com repetições: cada elemento já existente só pode "casar" uma vez.
  function multiset(pairs) {
    const m = new Map();
    for (const [k, v] of pairs) {
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(v);
    }
    return { take: (k) => m.get(k)?.shift() };
  }

  const locationKey = (l) => key(l.BookNumber, l.ChapterNumber, l.DocumentId, l.Track, l.IssueTagNumber,
    l.KeySymbol, l.MepsLanguage, l.Type, l.Specialty || '', l.Edition || '');

  // A localização que a base de dados considera igual (as suas duas regras de unicidade).
  // Nunca se aproxima: uma nota não pode passar para outra faixa ou outro documento.
  function sameLocation(db, l) {
    const media = db.all(
      'SELECT * FROM Location WHERE KeySymbol = ? AND IssueTagNumber = ? AND MepsLanguage = ? AND DocumentId = ? AND Track = ? AND Type = ? ' +
      "AND COALESCE(Specialty, '') = ? AND COALESCE(Edition, '') = ?",
      [l.KeySymbol, l.IssueTagNumber, l.MepsLanguage, l.DocumentId, l.Track, l.Type, l.Specialty || '', l.Edition || ''])[0];
    return media || db.all(
      'SELECT * FROM Location WHERE BookNumber = ? AND ChapterNumber = ? AND KeySymbol = ? AND MepsLanguage = ? AND Type = ?',
      [l.BookNumber, l.ChapterNumber, l.KeySymbol, l.MepsLanguage, l.Type])[0];
  }

  // "a" já tem o texto de "b"? Um texto curto só conta se aparecer como palavras inteiras
  // ("no" não está contido em "not sure").
  const flat = (s) => (s || '').replace(/\s+/g, ' ').trim();
  const covers = (a, b) => {
    const x = flat(a);
    const y = flat(b);
    return !y || ` ${x} `.includes(` ${y} `) || (y.length >= 10 && x.includes(y));
  };

  function mergeLocations(dst, src) {
    const map = new Map();
    const have = new Map(dst.all('SELECT * FROM Location').map((l) => [locationKey(l), l]));
    for (const l of src.all('SELECT * FROM Location')) {
      const k = locationKey(l);
      let found = have.get(k);
      if (!found) {
        try {
          const id = insert(dst, 'Location', without(l, 'LocationId'));
          found = { ...l, LocationId: id };
        } catch (err) {
          found = sameLocation(dst, l);
          if (!found) throw err;
        }
        have.set(k, found);
      } else if (!found.Title && l.Title) {
        dst.run('UPDATE Location SET Title = ? WHERE LocationId = ?', [l.Title, found.LocationId]);
      }
      map.set(l.LocationId, found.LocationId);
    }
    return map;
  }

  const overlaps = (a, b) => {
    if (a.BlockType !== b.BlockType || a.Identifier !== b.Identifier) return false;
    if (a.StartToken === null || a.EndToken === null || b.StartToken === null || b.EndToken === null) {
      return a.StartToken === b.StartToken && a.EndToken === b.EndToken;
    }
    return a.StartToken <= b.EndToken && b.StartToken <= a.EndToken;
  };

  // Sublinhados: o mesmo GUID é o mesmo sublinhado; sublinhados diferentes sobre as
  // mesmas palavras são unidos num só (fica a cor do backup mais recente).
  function mergeMarks(dst, src, locMap, stats) {
    const map = new Map();       // UserMarkId origem -> destino
    const alias = new Map();     // sublinhado removido -> sublinhado que o absorveu
    const resolve = (id) => { while (alias.has(id)) id = alias.get(id); return id; };

    const guids = new Map(dst.all('SELECT UserMarkId, UserMarkGuid FROM UserMark').map((m) => [m.UserMarkGuid, m.UserMarkId]));
    const ranges = groupBy(dst.all('SELECT * FROM BlockRange'), 'UserMarkId');
    const byLocation = new Map();
    for (const m of dst.all('SELECT UserMarkId, LocationId FROM UserMark')) {
      if (!byLocation.has(m.LocationId)) byLocation.set(m.LocationId, new Set());
      byLocation.get(m.LocationId).add(m.UserMarkId);
    }
    const srcRanges = groupBy(src.all('SELECT * FROM BlockRange'), 'UserMarkId');

    for (const m of src.all('SELECT * FROM UserMark')) {
      if (guids.has(m.UserMarkGuid)) {
        map.set(m.UserMarkId, guids.get(m.UserMarkGuid));
        continue;
      }
      const locationId = locMap.get(m.LocationId);
      const mine = srcRanges.get(m.UserMarkId) || [];
      const hits = [...(byLocation.get(locationId) || [])].filter((id) =>
        (ranges.get(id) || []).some((a) => mine.some((b) => overlaps(a, b))));

      if (!hits.length) {
        const id = insert(dst, 'UserMark', { ...without(m, 'UserMarkId'), LocationId: locationId });
        for (const r of mine) insert(dst, 'BlockRange', { ...without(r, 'BlockRangeId'), UserMarkId: id });
        map.set(m.UserMarkId, id);
        stats.marksAdded++;
        continue;
      }

      const [winner, ...others] = hits;
      const union = new Map();
      for (const r of [...hits.flatMap((id) => ranges.get(id) || []), ...mine]) {
        const k = key(r.BlockType, r.Identifier);
        const u = union.get(k);
        if (!u) union.set(k, { BlockType: r.BlockType, Identifier: r.Identifier, StartToken: r.StartToken, EndToken: r.EndToken });
        else if (r.StartToken !== null && r.EndToken !== null) {
          u.StartToken = u.StartToken === null ? r.StartToken : Math.min(u.StartToken, r.StartToken);
          u.EndToken = u.EndToken === null ? r.EndToken : Math.max(u.EndToken, r.EndToken);
        }
      }
      for (const id of hits) dst.run('DELETE FROM BlockRange WHERE UserMarkId = ?', [id]);
      for (const id of others) {
        dst.run('UPDATE Note SET UserMarkId = ? WHERE UserMarkId = ?', [winner, id]);
        dst.run('DELETE FROM UserMark WHERE UserMarkId = ?', [id]);
        byLocation.get(locationId).delete(id);
        ranges.delete(id);
        alias.set(id, winner);
      }
      const merged = [...union.values()].map((r) => ({ ...r, UserMarkId: winner }));
      for (const r of merged) insert(dst, 'BlockRange', r);
      ranges.set(winner, merged);
      map.set(m.UserMarkId, winner);
      stats.marksJoined++;
    }
    return { get: (id) => (map.has(id) ? resolve(map.get(id)) : null) };
  }

  function mergeNotes(dst, src, locMap, markMap, stats, { keepOld, uuid }) {
    const map = new Map();
    const existing = dst.all('SELECT * FROM Note');
    const byGuid = new Map(existing.map((n) => [n.Guid, n]));
    const srcGuids = new Set(src.all('SELECT Guid FROM Note').map((n) => n.Guid));
    const content = (n, loc) => key(loc, n.BlockType, n.BlockIdentifier, n.Title, n.Content);
    const twins = multiset(existing.filter((n) => !srcGuids.has(n.Guid)).map((n) => [content(n, n.LocationId), n]));

    for (const n of src.all('SELECT * FROM Note')) {
      const LocationId = n.LocationId === null ? null : locMap.get(n.LocationId);
      const UserMarkId = n.UserMarkId === null ? null : markMap.get(n.UserMarkId);
      const same = byGuid.get(n.Guid);
      if (same) {
        map.set(n.NoteId, same.NoteId);
        if (same.Title !== n.Title || same.Content !== n.Content) {
          stats.noteConflicts++;
          const srcIsNewer = Date.parse(n.LastModified) > Date.parse(same.LastModified);
          const [old, recent] = srcIsNewer ? [same, n] : [n, same];
          if (srcIsNewer) {
            dst.run('UPDATE Note SET Title = ?, Content = ?, LastModified = ? WHERE NoteId = ?',
              [n.Title, n.Content, n.LastModified, same.NoteId]);
          }
          // Só vale a pena guardar a versão antiga se tiver texto que a nova já não tem.
          if (keepOld && (!covers(recent.Content, old.Content) || !covers(`${recent.Title || ''} ${recent.Content || ''}`, old.Title))) {
            const Title = `${old.Title || ''} ${t('(versão anterior)')}`.trim();
            const there = dst.all('SELECT 1 FROM Note WHERE LocationId IS ? AND Title IS ? AND Content IS ?',
              [same.LocationId, Title, old.Content]);
            if (!there.length) {
              const Guid = uuid();
              insert(dst, 'Note', {
                ...without(old, 'NoteId'), Title,
                Guid: n.Guid === n.Guid.toUpperCase() ? Guid.toUpperCase() : Guid,
                LocationId: same.LocationId, UserMarkId: same.UserMarkId,
                BlockType: same.BlockType, BlockIdentifier: same.BlockIdentifier,
              });
              stats.noteCopies++;
            }
          }
        }
        continue;
      }
      const twin = twins.take(content(n, LocationId));
      if (twin) {
        map.set(n.NoteId, twin.NoteId);
        continue;
      }
      map.set(n.NoteId, insert(dst, 'Note', { ...without(n, 'NoteId'), LocationId, UserMarkId }));
      stats.notesAdded++;
    }
    return map;
  }

  function mergeTags(dst, src) {
    const map = new Map();
    const have = new Map(dst.all('SELECT * FROM Tag').map((t) => [key(t.Type, t.Name), t.TagId]));
    for (const tag of src.all('SELECT * FROM Tag')) {
      const k = key(tag.Type, tag.Name);
      if (!have.has(k)) have.set(k, insert(dst, 'Tag', without(tag, 'TagId')));
      map.set(tag.TagId, have.get(k));
    }
    return map;
  }

  // Ficheiros multimédia. Devolve o mapa FilePath origem -> destino e a lista a copiar.
  function mergeMedia(dst, src, uuid) {
    const paths = new Map();
    const ids = new Map();
    const copies = [];
    const existing = dst.all('SELECT * FROM IndependentMedia');
    const byPath = new Map(existing.map((m) => [m.FilePath, m]));
    const byHash = new Map(existing.map((m) => [key(normHash(m.Hash), m.MimeType), m]));
    for (const m of src.all('SELECT * FROM IndependentMedia')) {
      const same = byPath.get(m.FilePath);
      const found = same && normHash(same.Hash) === normHash(m.Hash) ? same : byHash.get(key(normHash(m.Hash), m.MimeType));
      if (found) {
        paths.set(m.FilePath, found.FilePath);
        ids.set(m.IndependentMediaId, found.IndependentMediaId);
        continue;
      }
      let FilePath = m.FilePath;
      if (same) FilePath = uuid() + (/\.[^.]+$/.exec(m.FilePath)?.[0] || '');
      ids.set(m.IndependentMediaId, insert(dst, 'IndependentMedia', { ...without(m, 'IndependentMediaId'), FilePath }));
      paths.set(m.FilePath, FilePath);
      copies.push({ from: m.FilePath, to: FilePath });
    }
    return { paths, ids, copies };
  }

  // Tudo o que define um item de lista de reprodução, para reconhecer repetidos.
  function describeItems(db, mediaHash, locId, tagId) {
    const media = groupBy(db.all('SELECT * FROM PlaylistItemIndependentMediaMap'), 'PlaylistItemId');
    const locations = groupBy(db.all('SELECT * FROM PlaylistItemLocationMap'), 'PlaylistItemId');
    const markers = groupBy(db.all('SELECT * FROM PlaylistItemMarker'), 'PlaylistItemId');
    const verses = groupBy(db.all('SELECT * FROM PlaylistItemMarkerBibleVerseMap'), 'PlaylistItemMarkerId');
    const paragraphs = groupBy(db.all('SELECT * FROM PlaylistItemMarkerParagraphMap'), 'PlaylistItemMarkerId');
    const tags = groupBy(db.all('SELECT * FROM TagMap WHERE PlaylistItemId IS NOT NULL'), 'PlaylistItemId');
    const hashByPath = new Map(db.all('SELECT FilePath, Hash FROM IndependentMedia').map((m) => [m.FilePath, normHash(m.Hash)]));
    const accuracy = new Map(db.all('SELECT * FROM PlaylistItemAccuracy').map((a) => [a.PlaylistItemAccuracyId, a.Description]));

    return db.all('SELECT * FROM PlaylistItem').map((item) => {
      const id = item.PlaylistItemId;
      const own = {
        media: media.get(id) || [],
        locations: locations.get(id) || [],
        markers: (markers.get(id) || []).map((m) => ({
          marker: m,
          verses: verses.get(m.PlaylistItemMarkerId) || [],
          paragraphs: paragraphs.get(m.PlaylistItemMarkerId) || [],
        })),
      };
      const signature = key(
        (tags.get(id) || []).map((t) => tagId(t.TagId)).sort(),
        item.Label, item.StartTrimOffsetTicks, item.EndTrimOffsetTicks, accuracy.get(item.Accuracy), item.EndAction,
        hashByPath.get(item.ThumbnailFilePath),
        own.media.map((m) => key(mediaHash.get(m.IndependentMediaId), m.DurationTicks)).sort(),
        own.locations.map((l) => key(locId(l.LocationId), l.MajorMultimediaType, l.BaseDurationTicks)).sort(),
        own.markers.map((m) => key(m.marker.Label, m.marker.StartTimeTicks, m.marker.DurationTicks)).sort()
      );
      return { item, signature, accuracy: accuracy.get(item.Accuracy), ...own };
    });
  }

  const hashes = (db) => new Map(db.all('SELECT IndependentMediaId, Hash FROM IndependentMedia').map((m) => [m.IndependentMediaId, normHash(m.Hash)]));

  function mergePlaylistItems(dst, src, { locMap, tagMap, media, dstItems, stats }) {
    const map = new Map();
    const have = multiset(dstItems.map((d) => [d.signature, d.item.PlaylistItemId]));
    const accuracy = new Map(dst.all('SELECT * FROM PlaylistItemAccuracy').map((a) => [a.Description, a.PlaylistItemAccuracyId]));

    for (const s of describeItems(src, hashes(src), (id) => locMap.get(id), (id) => tagMap.get(id))) {
      const found = have.take(s.signature);
      if (found !== undefined) {
        map.set(s.item.PlaylistItemId, found);
        continue;
      }
      if (!accuracy.has(s.accuracy)) accuracy.set(s.accuracy, insert(dst, 'PlaylistItemAccuracy', { Description: s.accuracy }));
      const thumb = s.item.ThumbnailFilePath;
      const PlaylistItemId = insert(dst, 'PlaylistItem', {
        ...without(s.item, 'PlaylistItemId'),
        Accuracy: accuracy.get(s.accuracy),
        ThumbnailFilePath: thumb === null ? null : media.paths.get(thumb) ?? thumb,
      });
      for (const m of s.media) {
        dst.run('INSERT OR IGNORE INTO PlaylistItemIndependentMediaMap (PlaylistItemId, IndependentMediaId, DurationTicks) VALUES (?,?,?)',
          [PlaylistItemId, media.ids.get(m.IndependentMediaId), m.DurationTicks]);
      }
      for (const l of s.locations) {
        insert(dst, 'PlaylistItemLocationMap', { ...l, PlaylistItemId, LocationId: locMap.get(l.LocationId) });
      }
      for (const { marker, verses, paragraphs } of s.markers) {
        const PlaylistItemMarkerId = insert(dst, 'PlaylistItemMarker', { ...without(marker, 'PlaylistItemMarkerId'), PlaylistItemId });
        for (const v of verses) insert(dst, 'PlaylistItemMarkerBibleVerseMap', { ...v, PlaylistItemMarkerId });
        for (const p of paragraphs) insert(dst, 'PlaylistItemMarkerParagraphMap', { ...p, PlaylistItemMarkerId });
      }
      map.set(s.item.PlaylistItemId, PlaylistItemId);
      stats.playlistAdded++;
    }
    return map;
  }

  function mergeBookmarks(dst, src, locMap, stats) {
    for (const b of src.all('SELECT * FROM Bookmark ORDER BY PublicationLocationId, Slot')) {
      const row = {
        ...without(b, 'BookmarkId'),
        LocationId: locMap.get(b.LocationId),
        PublicationLocationId: locMap.get(b.PublicationLocationId),
      };
      const there = dst.all('SELECT * FROM Bookmark WHERE PublicationLocationId = ?', [row.PublicationLocationId]);
      if (there.some((x) => x.LocationId === row.LocationId && x.BlockType === row.BlockType && x.BlockIdentifier === row.BlockIdentifier)) continue;
      const used = new Set(there.map((x) => x.Slot));
      if (used.has(row.Slot)) row.Slot = [...Array(10).keys()].find((s) => !used.has(s));
      if (row.Slot === undefined) { stats.bookmarksDropped++; continue; }
      insert(dst, 'Bookmark', row);
      stats.bookmarksAdded++;
    }
  }

  function mergeTagMap(dst, src, { tagMap, locMap, noteMap, itemMap }) {
    for (const t of src.all('SELECT * FROM TagMap ORDER BY TagId, Position')) {
      const TagId = tagMap.get(t.TagId);
      const col = t.NoteId !== null ? 'NoteId' : t.LocationId !== null ? 'LocationId' : 'PlaylistItemId';
      const ref = { NoteId: noteMap, LocationId: locMap, PlaylistItemId: itemMap }[col].get(t[col]);
      if (dst.all(`SELECT 1 FROM TagMap WHERE TagId = ? AND "${col}" = ?`, [TagId, ref]).length) continue;
      const Position = dst.all('SELECT COALESCE(MAX(Position) + 1, 0) AS p FROM TagMap WHERE TagId = ?', [TagId])[0].p;
      insert(dst, 'TagMap', { [col]: ref, TagId, Position });
    }
  }

  // Caixas de verificação e afins: não há texto a guardar.
  const NOT_TEXT = /^(|0|1|true|false)$/i;

  // Só cabe uma resposta em cada caixa. Se uma contém a outra, fica a mais completa; senão
  // fica a do backup mais recente e a outra é guardada numa nota no mesmo documento.
  function mergeInputFields(dst, src, locMap, stats, { keepOld, uuid }) {
    for (const f of src.all('SELECT * FROM InputField')) {
      const LocationId = locMap.get(f.LocationId);
      const there = dst.all('SELECT Value FROM InputField WHERE LocationId = ? AND TextTag = ?', [LocationId, f.TextTag])[0];
      if (!there) {
        insert(dst, 'InputField', { ...f, LocationId });
        stats.fieldsAdded++;
        continue;
      }
      if (there.Value === f.Value) continue;
      stats.fieldConflicts++;
      const text = !NOT_TEXT.test(flat(f.Value));
      if (!flat(there.Value) || (text && covers(f.Value, there.Value) && !covers(there.Value, f.Value))) {
        dst.run('UPDATE InputField SET Value = ? WHERE LocationId = ? AND TextTag = ?', [f.Value, LocationId, f.TextTag]);
      } else if (keepOld && text && !covers(there.Value, f.Value)) {
        // Se já houver uma nota com este texto (junção repetida), não se cria outra.
        if (dst.all('SELECT 1 FROM Note WHERE LocationId IS ? AND Content IS ?', [LocationId, f.Value]).length) continue;
        const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
        insert(dst, 'Note', {
          Guid: uuid().toUpperCase(), LocationId, Title: t('Resposta escrita (versão anterior)'), Content: f.Value,
          LastModified: now, Created: now, BlockType: 0,
        });
        stats.fieldCopies++;
      }
    }
  }

  // Os únicos gatilhos do JW Library atualizam a data ou impedem apagá-la.
  const SAFE_TRIGGER = /^CREATE TRIGGER \w+ (?:(?:BEFORE|AFTER) )?(?:INSERT|UPDATE|DELETE) ON \w+ BEGIN (?:UPDATE LastModified SET LastModified = strftime\('%Y-%m-%dT%H:%M:%SZ', 'now'\)|SELECT RAISE ?\(FAIL, '[^';]*'\)); END$/i;

  // O JW Library só recusa apagar e inserir em LastModified, e só tem um índice único, o de
  // Location. Qualquer outra regra que bloqueie é retirada: um backup verdadeiro não muda.
  function disarm(db) {
    for (const { sql } of db.all('SELECT sql FROM sqlite_master WHERE sql IS NOT NULL')) {
      const flat = sql.replace(/\s+/g, ' ').trim();
      const trigger = /^CREATE TRIGGER (\w+) (?:(BEFORE|AFTER) )?(INSERT|UPDATE|DELETE) ON (\w+) BEGIN SELECT RAISE/i.exec(flat);
      if (trigger && !(trigger[4] === 'LastModified' && trigger[3].toUpperCase() !== 'UPDATE')) {
        db.run(`DROP TRIGGER ${quote(trigger[1])}`);
        continue;
      }
      const index = /^CREATE UNIQUE INDEX (\S+) ON (\w+) ?\((.*)\)$/i.exec(flat);
      const known = index && index[1] === 'IX_Location_Media' && index[2] === 'Location' &&
        ['KeySymbol', 'DocumentId', 'Track'].every((c) => index[3].includes(c));
      if (index && !known) db.run(`DROP INDEX ${quote(index[1].replace(/^["'`\[]|["'`\]]$/g, ''))}`);
    }
  }

  function validate(db) {
    db.run('PRAGMA trusted_schema = OFF');
    // Exige que o tipo e o texto SQL coincidam: a coluna "type" pode ser falsificada.
    // Só passa o que está na lista: tabelas, índices e os gatilhos conhecidos.
    for (const { type, name, sql } of db.all('SELECT type, name, sql FROM sqlite_master')) {
      const flat = (sql || '').replace(/\s+/g, ' ').trim();
      const ok = sql === null
        ? type === 'index' && name.startsWith('sqlite_autoindex_')
        : (type === 'table' && /^CREATE TABLE [\w"'`\[]/i.test(flat)) ||
          (type === 'index' && /^CREATE (?:UNIQUE )?INDEX [\w"'`\[]/i.test(flat)) ||
          (type === 'trigger' && SAFE_TRIGGER.test(flat));
      if (!ok) throw fail(t('a base de dados tem conteúdo que o JW Library não cria, por isso foi recusada'));
    }
    disarm(db);
  }

  function mergeInto(dst, src, { keepOld = true, uuid = () => g.crypto.randomUUID() } = {}) {
    const stats = {
      notesAdded: 0, noteConflicts: 0, noteCopies: 0, marksAdded: 0, marksJoined: 0, bookmarksAdded: 0, bookmarksDropped: 0,
      fieldsAdded: 0, fieldConflicts: 0, fieldCopies: 0, playlistAdded: 0, mediaAdded: 0,
    };
    dst.run('BEGIN');
    try {
      const locMap = mergeLocations(dst, src);
      const tagMap = mergeTags(dst, src);
      // Os itens já existentes são descritos antes de juntar multimédia.
      const dstItems = describeItems(dst, hashes(dst), (id) => id, (id) => id);
      const media = mergeMedia(dst, src, uuid);
      stats.mediaAdded = media.copies.length;
      const markMap = mergeMarks(dst, src, locMap, stats);
      const noteMap = mergeNotes(dst, src, locMap, markMap, stats, { keepOld, uuid });
      const itemMap = mergePlaylistItems(dst, src, { locMap, tagMap, media, dstItems, stats });
      mergeBookmarks(dst, src, locMap, stats);
      mergeTagMap(dst, src, { tagMap, locMap, noteMap, itemMap });
      mergeInputFields(dst, src, locMap, stats, { keepOld, uuid });
      dst.run('UPDATE LastModified SET LastModified = ?', [new Date().toISOString().replace(/\.\d+Z$/, 'Z')]);
      dst.run('COMMIT');
      return { stats, copies: media.copies };
    } catch (err) {
      dst.run('ROLLBACK');
      throw err;
    }
  }

  // Opção "Bíblias diferentes": o JW Library guarda as notas e os sublinhados da Tradução do
  // Novo Mundo (nwt) e da Bíblia de Estudo (nwtsty) em separado, mas o texto é o mesmo.
  const EDITIONS = { nwt: 'nwtsty', nwtsty: 'nwt' };

  // Identificador da cópia na outra Bíblia. Aplicado duas vezes volta ao original, por isso
  // juntar outra vez reconhece o par e não cria repetidos. Só mexe em bits livres do UUID.
  const MASK = 'a5a5a5a5a5a505a525a5a5a5a5a5a5a5';
  function mirrorGuid(guid) {
    const hex = String(guid).replace(/-/g, '');
    if (!/^[0-9a-f]{32}$/i.test(hex)) return null;
    const out = [...hex].map((c, i) => (parseInt(c, 16) ^ parseInt(MASK[i], 16)).toString(16)).join('')
      .replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
    return guid === String(guid).toUpperCase() ? out.toUpperCase() : out;
  }

  function mirrorBibles(db, { keepOld = true, uuid = () => g.crypto.randomUUID() } = {}) {
    const stats = { notesMirrored: 0, marksMirrored: 0 };
    // Só capítulos da Bíblia. Blocos do tipo 1 (títulos e material próprio de cada edição) ficam.
    const chapters = new Map(db.all(
      "SELECT * FROM Location WHERE KeySymbol IN ('nwt', 'nwtsty') AND Type = 0 AND BookNumber > 0 AND ChapterNumber IS NOT NULL AND DocumentId IS NULL"
    ).map((l) => [l.LocationId, l]));
    // Fotografia tirada antes de copiar, para as cópias não serem copiadas de volta.
    const ranges = groupBy(db.all('SELECT * FROM BlockRange'), 'UserMarkId');
    const marks = db.all('SELECT * FROM UserMark').filter((m) => chapters.has(m.LocationId));
    const notes = db.all('SELECT * FROM Note').filter((n) => chapters.has(n.LocationId) && n.BlockType !== 1);

    const twins = new Map();
    const twinOf = (id) => {
      if (!twins.has(id)) {
        const l = chapters.get(id);
        const other = { ...without(l, 'LocationId'), KeySymbol: EDITIONS[l.KeySymbol] };
        const found = sameLocation(db, other);
        twins.set(id, found ? found.LocationId : insert(db, 'Location', other));
      }
      return twins.get(id);
    };

    db.run('BEGIN');
    try {
      const markTwin = new Map(); // sublinhado -> o que lhe corresponde na outra Bíblia
      const byGuid = new Map(db.all('SELECT UserMarkId, UserMarkGuid FROM UserMark').map((m) => [m.UserMarkGuid, m.UserMarkId]));
      for (const m of marks) {
        const Guid = mirrorGuid(m.UserMarkGuid);
        const mine = (ranges.get(m.UserMarkId) || []).filter((r) => r.BlockType === 2);
        if (!Guid || !mine.length) continue;
        if (byGuid.has(Guid)) { markTwin.set(m.UserMarkId, byGuid.get(Guid)); continue; }
        const LocationId = twinOf(m.LocationId);
        // Se a outra Bíblia já tem um sublinhado nestas palavras, fica o dela.
        const there = db.all('SELECT b.* FROM BlockRange b JOIN UserMark u ON u.UserMarkId = b.UserMarkId WHERE u.LocationId = ?', [LocationId])
          .find((a) => mine.some((b) => overlaps(a, b)));
        if (there) { markTwin.set(m.UserMarkId, there.UserMarkId); continue; }
        const id = insert(db, 'UserMark', { ...without(m, 'UserMarkId'), LocationId, UserMarkGuid: Guid });
        for (const r of mine) insert(db, 'BlockRange', { ...without(r, 'BlockRangeId'), UserMarkId: id });
        markTwin.set(m.UserMarkId, id);
        stats.marksMirrored++;
      }

      const current = new Map(db.all('SELECT * FROM Note').map((n) => [n.Guid, n]));
      const done = new Set();
      for (const n of notes) {
        const Guid = mirrorGuid(n.Guid);
        if (!Guid || done.has(n.Guid)) continue;
        const pair = current.get(Guid);
        if (pair) {
          // Já existe o par: se uma foi alterada, a mais recente passa para a outra.
          done.add(Guid);
          if (pair.Title === n.Title && pair.Content === n.Content) continue;
          const [old, recent] = Date.parse(n.LastModified) > Date.parse(pair.LastModified) ? [pair, n] : [n, pair];
          db.run('UPDATE Note SET Title = ?, Content = ?, LastModified = ? WHERE NoteId = ?',
            [recent.Title, recent.Content, recent.LastModified, old.NoteId]);
          if (keepOld && (!covers(recent.Content, old.Content) || !covers(`${recent.Title || ''} ${recent.Content || ''}`, old.Title))) {
            // A versão anterior fica logo nas duas Bíblias.
            const kept = { ...without(old, 'NoteId'), Guid: uuid().toUpperCase(), Title: `${old.Title || ''} ${t('(versão anterior)')}`.trim() };
            insert(db, 'Note', kept);
            insert(db, 'Note', { ...kept, Guid: mirrorGuid(kept.Guid), LocationId: recent.LocationId, UserMarkId: recent.UserMarkId });
          }
          continue;
        }
        const LocationId = twinOf(n.LocationId);
        // Escrita igual nas duas Bíblias pela própria pessoa: não se repete.
        if (db.all('SELECT 1 FROM Note WHERE LocationId = ? AND BlockType = ? AND BlockIdentifier IS ? AND Title IS ? AND Content IS ?',
          [LocationId, n.BlockType, n.BlockIdentifier, n.Title, n.Content]).length) continue;
        insert(db, 'Note', {
          ...without(n, 'NoteId'), Guid, LocationId,
          UserMarkId: n.UserMarkId === null ? null : markTwin.get(n.UserMarkId) ?? null,
        });
        stats.notesMirrored++;
      }
      db.run('COMMIT');
      return stats;
    } catch (err) {
      db.run('ROLLBACK');
      throw err;
    }
  }

  const COUNTS = {
    notes: 'Note', marks: 'UserMark', bookmarks: 'Bookmark', tags: 'Tag', fields: 'InputField', playlist: 'PlaylistItem',
  };
  const count = (db) => Object.fromEntries(Object.entries(COUNTS).map(
    ([k, t]) => [k, db.all(`SELECT COUNT(*) AS n FROM "${t}"`)[0].n]));

  function check(db) {
    if (db.all('PRAGMA foreign_key_check').length || db.all('PRAGMA integrity_check')[0].integrity_check !== 'ok') {
      throw fail(t('a verificação final da base de dados falhou, por isso não foi criado nenhum ficheiro'));
    }
  }

  g.Merge = { mergeInto, mirrorBibles, count, check, validate };
})(globalThis);
