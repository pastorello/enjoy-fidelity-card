// Reads the first worksheet of an .xlsx file (Office Open XML: a zip of XML parts) as rows of
// text, with no dependency: the zip is read from its central directory and inflated with the
// browser's DecompressionStream, the XML is read with DOMParser. The till's export is named .xls
// but is an .xlsx inside; a real old-format .xls (BIFF) is refused as 'not-xlsx'.

export class XlsxError extends Error {
  readonly reason: 'not-xlsx' | 'unreadable';

  constructor(reason: 'not-xlsx' | 'unreadable', detail: string) {
    super(`Cannot read the spreadsheet (${detail})`);
    this.name = 'XlsxError';
    this.reason = reason;
  }
}

type ZipEntry = { name: string; method: number; offset: number; compressedSize: number };

const EOCD_SIGNATURE = 0x06054b50;
const CENTRAL_SIGNATURE = 0x02014b50;
const LOCAL_SIGNATURE = 0x04034b50;

function zipEntries(bytes: Uint8Array): ZipEntry[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 22 || view.getUint32(0, true) !== LOCAL_SIGNATURE) {
    throw new XlsxError('not-xlsx', 'not a zip');
  }
  // The end of central directory record is in the last 22 + 65535 bytes.
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i -= 1) {
    if (view.getUint32(i, true) === EOCD_SIGNATURE) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new XlsxError('unreadable', 'no central directory');
  const count = view.getUint16(eocd + 10, true);
  let position = view.getUint32(eocd + 16, true);
  const decoder = new TextDecoder();
  const entries: ZipEntry[] = [];
  for (let i = 0; i < count; i += 1) {
    if (position + 46 > bytes.length || view.getUint32(position, true) !== CENTRAL_SIGNATURE) {
      throw new XlsxError('unreadable', 'bad central directory');
    }
    const method = view.getUint16(position + 10, true);
    const compressedSize = view.getUint32(position + 20, true);
    const nameLength = view.getUint16(position + 28, true);
    const extraLength = view.getUint16(position + 30, true);
    const commentLength = view.getUint16(position + 32, true);
    const offset = view.getUint32(position + 42, true);
    const name = decoder.decode(bytes.subarray(position + 46, position + 46 + nameLength));
    entries.push({ name, method, offset, compressedSize });
    position += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const stream = new DecompressionStream('deflate-raw');
  const writer = stream.writable.getWriter();
  // A copy on its own ArrayBuffer, as the stream wants; a write error shows up on the read side.
  void writer.write(new Uint8Array(data)).catch(() => undefined);
  void writer.close().catch(() => undefined);
  return new Uint8Array(await new Response(stream.readable).arrayBuffer());
}

async function entryText(bytes: Uint8Array, entry: ZipEntry): Promise<string> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint32(entry.offset, true) !== LOCAL_SIGNATURE) {
    throw new XlsxError('unreadable', `bad local header for ${entry.name}`);
  }
  const nameLength = view.getUint16(entry.offset + 26, true);
  const extraLength = view.getUint16(entry.offset + 28, true);
  const start = entry.offset + 30 + nameLength + extraLength;
  const data = bytes.subarray(start, start + entry.compressedSize);
  let raw: Uint8Array;
  if (entry.method === 0) raw = data;
  else if (entry.method === 8) {
    try {
      raw = await inflateRaw(data);
    } catch {
      throw new XlsxError('unreadable', `cannot inflate ${entry.name}`);
    }
  } else throw new XlsxError('unreadable', `compression ${entry.method}`);
  return new TextDecoder().decode(raw);
}

function parseXml(text: string): Document {
  const document = new DOMParser().parseFromString(text, 'application/xml');
  if (document.getElementsByTagName('parsererror').length > 0) {
    throw new XlsxError('unreadable', 'bad xml');
  }
  return document;
}

/** The text of a <si> or <is>: its <t>, or the <t> of its runs, never the phonetic <rPh>. */
function richText(element: Element): string {
  let text = '';
  for (const t of Array.from(element.getElementsByTagName('t'))) {
    if (t.parentElement?.localName === 'rPh') continue;
    text += t.textContent ?? '';
  }
  return text;
}

/** "C12" → 2 (0-based column). */
function columnOf(reference: string): number {
  const letters = /^[A-Z]+/.exec(reference)?.[0] ?? '';
  let column = 0;
  for (const letter of letters) column = column * 26 + (letter.charCodeAt(0) - 64);
  return column - 1;
}

/**
 * The first worksheet as rows of cell texts (null for an empty cell). Numbers come as the text
 * the file stores ("1" or "1.5"), shared and inline strings as their text.
 */
export async function readXlsxRows(data: ArrayBuffer | Uint8Array): Promise<(string | null)[][]> {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  const entries = zipEntries(bytes);
  const byName = new Map(entries.map((entry) => [entry.name, entry]));

  const sheets = entries
    .map((entry) => entry.name)
    .filter((name) => /^xl\/worksheets\/[^/]+\.xml$/.test(name))
    .toSorted((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  const sheetName = byName.has('xl/worksheets/sheet1.xml') ? 'xl/worksheets/sheet1.xml' : sheets[0];
  const sheetEntry = sheetName === undefined ? undefined : byName.get(sheetName);
  if (!sheetEntry) throw new XlsxError('not-xlsx', 'no worksheet');

  const sharedEntry = byName.get('xl/sharedStrings.xml');
  const shared = sharedEntry
    ? Array.from(parseXml(await entryText(bytes, sharedEntry)).getElementsByTagName('si')).map(
        richText,
      )
    : [];

  const sheet = parseXml(await entryText(bytes, sheetEntry));
  const rows: (string | null)[][] = [];
  for (const row of Array.from(sheet.getElementsByTagName('row'))) {
    const cells: (string | null)[] = [];
    let next = 0;
    for (const cell of Array.from(row.getElementsByTagName('c'))) {
      const reference = cell.getAttribute('r');
      const column = reference ? columnOf(reference) : next;
      next = column + 1;
      const type = cell.getAttribute('t');
      const value = cell.getElementsByTagName('v')[0]?.textContent ?? null;
      let text: string | null;
      if (type === 's') text = value === null ? null : (shared[Number(value)] ?? null);
      else if (type === 'inlineStr') {
        const inline = cell.getElementsByTagName('is')[0];
        text = inline ? richText(inline) : null;
      } else text = value;
      while (cells.length < column) cells.push(null);
      cells[column] = text === '' ? null : text;
    }
    const index = Number(row.getAttribute('r'));
    const at = Number.isSafeInteger(index) && index > 0 ? index - 1 : rows.length;
    while (rows.length < at) rows.push([]);
    rows[at] = cells;
  }
  return rows;
}
