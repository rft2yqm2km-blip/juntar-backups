// Leitor/escritor ZIP mínimo. Os ficheiros multimédia são copiados já comprimidos,
// como "fatias" do ficheiro original, por isso backups grandes não enchem a memória.
(function (g) {
  'use strict';

  const t = (text, values) => (g.T ? g.T(text, values) : text.replace(/\{(\w+)\}/g, (m, k) => values?.[k] ?? m));
  // Erro escrito por este site: só estas mensagens chegam ao ecrã.
  const fail = (message) => Object.assign(new Error(message), { shown: true });

  const plain = (name) => (/^[\w.-]{1,60}$/.test(name) ? name : '?');

  const CRC_TABLE = new Uint32Array(256).map((_, n) => {
    for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
    return n;
  });

  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  const readBytes = async (blob, start, end) => new Uint8Array(await blob.slice(start, end).arrayBuffer());
  const view = (b) => new DataView(b.buffer, b.byteOffset, b.byteLength);
  const u64 = (v, o) => Number(v.getBigUint64(o, true));

  async function read(file) {
    const tailStart = Math.max(0, file.size - 65557 - 20);
    const tail = await readBytes(file, tailStart, file.size);
    const tv = view(tail);
    let eocd = -1;
    for (let i = tail.length - 22; i >= 0; i--) {
      if (tv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw fail(t('não é um ficheiro de backup válido (ou está incompleto)'));

    let count = tv.getUint16(eocd + 10, true);
    let cdSize = tv.getUint32(eocd + 12, true);
    let cdOffset = tv.getUint32(eocd + 16, true);
    if ((count === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) &&
        eocd >= 20 && tv.getUint32(eocd - 20, true) === 0x07064b50) {
      const at = u64(tv, eocd - 20 + 8);
      const z = view(await readBytes(file, at, at + 56));
      count = u64(z, 32);
      cdSize = u64(z, 40);
      cdOffset = u64(z, 48);
    }

    const cd = await readBytes(file, cdOffset, cdOffset + cdSize);
    const cv = view(cd);
    const entries = new Map();
    const seen = new Set();
    let p = 0;
    for (let i = 0; i < count; i++) {
      if (cv.getUint32(p, true) !== 0x02014b50) throw fail(t('índice do ZIP danificado'));
      const nameLen = cv.getUint16(p + 28, true);
      const extraLen = cv.getUint16(p + 30, true);
      const commentLen = cv.getUint16(p + 32, true);
      const e = {
        name: new TextDecoder().decode(cd.subarray(p + 46, p + 46 + nameLen)),
        method: cv.getUint16(p + 10, true),
        crc: cv.getUint32(p + 16, true),
        csize: cv.getUint32(p + 20, true),
        usize: cv.getUint32(p + 24, true),
        offset: cv.getUint32(p + 42, true),
        file,
      };
      // Campo extra ZIP64
      let x = p + 46 + nameLen;
      const xEnd = x + extraLen;
      while (x + 4 <= xEnd) {
        const id = cv.getUint16(x, true);
        const len = cv.getUint16(x + 2, true);
        if (id === 1) {
          let q = x + 4;
          for (const k of ['usize', 'csize', 'offset']) {
            if (e[k] === 0xffffffff) { e[k] = u64(cv, q); q += 8; }
          }
        }
        x += 4 + len;
      }
      // Um backup verdadeiro só tem nomes simples e sem repetições.
      if (/[\/\\:\x00-\x1f]/.test(e.name) || e.name === '' || e.name === '.' || e.name === '..') {
        throw fail(t('o ficheiro tem nomes não permitidos'));
      }
      if (seen.has(e.name.toLowerCase())) throw fail(t('o ficheiro tem entradas repetidas'));
      seen.add(e.name.toLowerCase());
      entries.set(e.name, e);
      p += 46 + nameLen + extraLen + commentLen;
    }
    return entries;
  }

  // Dados comprimidos de uma entrada, sem os carregar para memória.
  async function rawData(e) {
    const h = view(await readBytes(e.file, e.offset, e.offset + 30));
    if (h.getUint32(0, true) !== 0x04034b50) throw fail(t('entrada danificada: {name}', { name: plain(e.name) }));
    const start = e.offset + 30 + h.getUint16(26, true) + h.getUint16(28, true);
    if (start + e.csize > e.file.size) throw fail(t('ficheiro incompleto: {name}', { name: plain(e.name) }));
    return e.file.slice(start, start + e.csize);
  }

  async function extract(e) {
    let blob = await rawData(e);
    if (e.method === 8) blob = await new Response(blob.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();
    else if (e.method !== 0) throw fail(t('compressão não suportada em {name}', { name: plain(e.name) }));
    const bytes = new Uint8Array(await blob.arrayBuffer());
    if (crc32(bytes) !== e.crc) throw fail(t('ficheiro corrompido: {name}', { name: plain(e.name) }));
    return bytes;
  }

  async function pack(name, bytes) {
    const data = await new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'))).blob();
    return { name, method: 8, crc: crc32(bytes), csize: data.size, usize: bytes.length, data };
  }

  // items: [{name, method, crc, csize, usize, data: Blob}]
  function write(items) {
    if (items.length >= 0xffff) throw fail(t('demasiados ficheiros para um só backup'));
    const now = new Date();
    const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    const parts = [];
    const central = [];
    let offset = 0;
    const written = new Set();

    for (const it of items) {
      if (written.has(it.name.toLowerCase())) throw fail(t('nome repetido no resultado: {name}', { name: plain(it.name) }));
      written.add(it.name.toLowerCase());
      const name = new TextEncoder().encode(it.name);
      const local = new Uint8Array(30 + name.length);
      const l = view(local);
      l.setUint32(0, 0x04034b50, true);
      l.setUint16(4, 20, true);
      l.setUint16(6, 0x0800, true);
      l.setUint16(8, it.method, true);
      l.setUint16(10, time, true);
      l.setUint16(12, date, true);
      l.setUint32(14, it.crc, true);
      l.setUint32(18, it.csize, true);
      l.setUint32(22, it.usize, true);
      l.setUint16(26, name.length, true);
      local.set(name, 30);

      const cen = new Uint8Array(46 + name.length);
      const c = view(cen);
      c.setUint32(0, 0x02014b50, true);
      c.setUint16(4, 20, true);
      cen.set(local.subarray(4, 30), 6);
      c.setUint32(42, offset, true);
      cen.set(name, 46);

      parts.push(local, it.data);
      central.push(cen);
      offset += local.length + it.csize;
      if (offset >= 0xffffffff) throw fail(t('o resultado passaria dos 4 GB, que este site não suporta'));
    }

    const cdSize = central.reduce((s, c) => s + c.length, 0);
    const end = new Uint8Array(22);
    const v = view(end);
    v.setUint32(0, 0x06054b50, true);
    v.setUint16(8, items.length, true);
    v.setUint16(10, items.length, true);
    v.setUint32(12, cdSize, true);
    v.setUint32(16, offset, true);
    // "octet-stream" evita que o iPhone acrescente ".zip" ao nome.
    return new Blob([...parts, ...central, end], { type: 'application/octet-stream' });
  }

  g.Zip = { read, rawData, extract, pack, write, crc32 };
})(globalThis);
