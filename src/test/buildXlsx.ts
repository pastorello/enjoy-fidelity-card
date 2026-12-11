// Builds a minimal .xlsx in memory for the tests of the sales upload: a zip (entries deflated with
// the platform's CompressionStream, central directory) holding one worksheet whose text cells are shared strings, like the till's
// export. Fake data only.

function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc ^= byte;
    for (let k = 0; k < 8; k += 1) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}

async function deflateRaw(raw: Uint8Array): Promise<Uint8Array> {
  const stream = new CompressionStream('deflate-raw');
  const writer = stream.writable.getWriter();
  void writer.write(new Uint8Array(raw));
  void writer.close();
  return new Uint8Array(await new Response(stream.readable).arrayBuffer());
}

export async function buildZip(files: Record<string, string>): Promise<Uint8Array> {
  const encoder = new TextEncoder();
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  const entries = await Promise.all(
    Object.entries(files).map(async ([name, text]) => {
      const raw = encoder.encode(text);
      return { name, raw, data: await deflateRaw(raw) };
    }),
  );
  for (const { name, raw, data } of entries) {
    const nameBytes = encoder.encode(name);
    const crc = crc32(raw);
    const local = new Uint8Array(30 + nameBytes.length + data.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(8, 8, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, raw.length, true);
    lv.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);
    local.set(data, 30 + nameBytes.length);
    const central = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(10, 8, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, raw.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    central.set(nameBytes, 46);
    locals.push(local);
    centrals.push(central);
    offset += local.length;
  }
  const centralSize = centrals.reduce((sum, c) => sum + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, centrals.length, true);
  ev.setUint16(10, centrals.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  const out = new Uint8Array(offset + centralSize + 22);
  let at = 0;
  for (const part of [...locals, ...centrals, end]) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

function escapeXml(text: string): string {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

function columnName(index: number): string {
  let name = '';
  let n = index + 1;
  while (n > 0) {
    const rest = (n - 1) % 26;
    name = String.fromCharCode(65 + rest) + name;
    n = Math.floor((n - 1) / 26);
  }
  return name;
}

/** An .xlsx whose first sheet holds `rows`: strings as shared strings, numbers as numbers. */
export function buildXlsx(rows: (string | number | null)[][]): Promise<Uint8Array> {
  const shared: string[] = [];
  const sheetRows = rows
    .map((row, r) => {
      const cells = row
        .map((value, c) => {
          if (value === null) return '';
          const ref = `${columnName(c)}${r + 1}`;
          if (typeof value === 'number') return `<c r="${ref}"><v>${value}</v></c>`;
          shared.push(value);
          return `<c r="${ref}" t="s"><v>${shared.length - 1}</v></c>`;
        })
        .join('');
      return `<row r="${r + 1}">${cells}</row>`;
    })
    .join('');
  const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
  return buildZip({
    '[Content_Types].xml': '<?xml version="1.0"?><Types/>',
    'xl/workbook.xml': `<?xml version="1.0"?><workbook xmlns="${ns}"/>`,
    'xl/worksheets/sheet1.xml': `<?xml version="1.0"?><worksheet xmlns="${ns}"><sheetData>${sheetRows}</sheetData></worksheet>`,
    'xl/sharedStrings.xml': `<?xml version="1.0"?><sst xmlns="${ns}">${shared
      .map((text) => `<si><t xml:space="preserve">${escapeXml(text)}</t></si>`)
      .join('')}</sst>`,
  });
}

/** The rows of a fake "Statistiche Vendite" export for `title` (shaped like the till's). */
export function fakeReportRows(title = 'Statistiche Vendite - 25 novembre 2026 (Escluso Cestino)') {
  return [
    [title],
    ['Riepilogo'],
    ['Vendite Totali', '€309,72'],
    ['Numero Ordini', '87'],
    ['Media Ordine', '€3,56'],
    ['Statistiche per Reparto'],
    [
      'Reparto',
      'Vendite',
      '% del Totale',
      'N° prodotti',
      'Media Prodotto',
      'N° Ordini',
      'Media per Ordine',
    ],
    ['CAFFETTERIA', '€137,70', '44,5%', '103', '€1,34', '65', '€2,12'],
    ['BEVERAGE', '€73,42', '23,7%', '23', '€3,19', '16', '€4,59'],
    ['DOLCI', '€98,60', '31,8%', '41', '€2,40', '32', '€3,08'],
    ['Statistiche per Gruppo di reparti'],
    [
      'Gruppo',
      'Vendite',
      '% del Totale',
      'N° prodotti',
      'Media Prodotto',
      'N° Ordini',
      'Media Ordine',
    ],
    ['BAR', '€309,72', '100%', '167', '€1,85', '87', '€3,56'],
    ['Statistiche Pagamenti'],
    ['Metodo', 'Transazioni', 'Totale', 'Media', '% Numero', '% Importo'],
    ['ELETTRONICO', '10', '€33,10', '€3,31', '11,5%', '10,7%'],
    ['TOTALE CONTANTI', '77', '€276,62', '€3,59', '88,5%', '89,3%'],
    ['CONTANTI SCONTRINATI', '77', '€276,62', '€3,59', '88,5%', '89,3%'],
    ['Totale', '87', '€309,72', '€3,56', '100%', '100%'],
    ['Statistiche per tipo vendita'],
    ['Tipo Vendita', 'N° Ordini', '% del Totale'],
    ['Banco', '80', '92,0%'],
    ['Tavolo', '7', '8,0%'],
    ['Totale', '87', '100%'],
    ['Statistiche incassi per tipo vendita'],
    ['Tipo Vendita', 'Incasso', '% del Totale'],
    ['Banco', '€280,00', '90,4%'],
    ['Tavolo', '€29,72', '9,6%'],
    ['Totale', '€309,72', '100%'],
    ['#', 'Prodotto', 'Quantità', 'Ricavo Totale', 'Prezzo Medio'],
    [1, 'ESPRESSO\nPROVA', '75', '€93,10', '€1,24'],
    [2, 'BRIOCHE PROVA', '30', '€45,00', '€1,50'],
    [3, 'SUCCO PROVA ', '6', '€18,00', '€3,00'],
  ];
}
