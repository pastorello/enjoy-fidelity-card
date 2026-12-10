import { describe, expect, it } from 'vitest';
import { buildXlsx, buildZip } from '../../test/buildXlsx';
import { readXlsxRows, XlsxError } from './readXlsx';

describe('readXlsxRows', () => {
  it('reads shared strings, numbers and empty cells of the first sheet', async () => {
    const rows = await readXlsxRows(
      await buildXlsx([
        ['Titolo', null, 'C1'],
        [1, 'due\nrighe'],
      ]),
    );
    expect(rows).toEqual([
      ['Titolo', null, 'C1'],
      ['1', 'due\nrighe'],
    ]);
  });

  it('reads inline strings and keeps empty rows in place', async () => {
    const ns = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
    const zip = await buildZip({
      'xl/worksheets/sheet1.xml': `<worksheet xmlns="${ns}"><sheetData><row r="2"><c r="B2" t="inlineStr"><is><t>ciao</t></is></c></row></sheetData></worksheet>`,
    });
    expect(await readXlsxRows(zip)).toEqual([[], [null, 'ciao']]);
  });

  it('refuses a file that is not a zip (an old binary .xls, a PDF)', async () => {
    const bytes = new TextEncoder().encode('%PDF-1.4 not a spreadsheet at all, really');
    await expect(readXlsxRows(bytes)).rejects.toMatchObject({ reason: 'not-xlsx' });
    await expect(readXlsxRows(bytes)).rejects.toBeInstanceOf(XlsxError);
  });

  it('refuses a zip without a worksheet', async () => {
    await expect(
      readXlsxRows(await buildZip({ 'word/document.xml': '<w/>' })),
    ).rejects.toMatchObject({
      reason: 'not-xlsx',
    });
  });
});
