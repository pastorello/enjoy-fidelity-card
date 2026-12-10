import { describe, expect, it } from 'vitest';
import { fakeReportRows } from '../../test/buildXlsx';
import {
  parseCount,
  parseEuroCents,
  parseQuantity,
  parseReportDay,
  parseSalesReport,
  productLabel,
  SalesReportError,
} from './parseSalesReport';

function rows(title?: string) {
  return fakeReportRows(title).map((row) =>
    row.map((cell) => (cell === null ? null : String(cell))),
  );
}

describe('number formats of the till', () => {
  it('reads euro amounts in cents', () => {
    expect(parseEuroCents('€309,72')).toBe(30972);
    expect(parseEuroCents('€1.234,5')).toBe(123450);
    expect(parseEuroCents('-€ 2,00')).toBe(-200);
    expect(parseEuroCents('309.72')).toBe(30972);
    expect(parseEuroCents('12')).toBe(1200);
    expect(() => parseEuroCents('dodici')).toThrow(SalesReportError);
  });

  it('reads counts and quantities', () => {
    expect(parseCount('87')).toBe(87);
    expect(parseCount('1.234')).toBe(1234);
    expect(() => parseCount('1,5')).toThrow(SalesReportError);
    expect(parseQuantity('75')).toBe(75);
    expect(parseQuantity('1,5')).toBe(1.5);
    expect(parseQuantity('0.25')).toBe(0.25);
  });
});

describe('parseReportDay', () => {
  it('reads the day of the title', () => {
    expect(parseReportDay('Statistiche Vendite - 25 novembre 2026 (Escluso Cestino)')).toBe(
      '2026-11-25',
    );
    expect(parseReportDay('Statistiche Vendite - 1 Marzo 2027')).toBe('2027-03-01');
  });

  it('refuses a title without a day, an impossible day or a range of days', () => {
    expect(() => parseReportDay('Statistiche Vendite')).toThrow(SalesReportError);
    expect(() => parseReportDay('Statistiche Vendite - 31 novembre 2026')).toThrow(
      SalesReportError,
    );
    expect(() =>
      parseReportDay('Statistiche Vendite - dal 1 dicembre 2026 al 7 dicembre 2026'),
    ).toThrow(expect.objectContaining({ reason: 'not-one-day' }));
  });
});

describe('parseSalesReport', () => {
  it('reads every section of the report', () => {
    const report = parseSalesReport(rows());
    expect(report.day).toBe('2026-11-25');
    expect(report.totalCents).toBe(30972);
    expect(report.orders).toBe(87);
    expect(report.departments.filter((d) => d.level === 'department')).toEqual([
      { level: 'department', name: 'CAFFETTERIA', revenueCents: 13770, items: 103, orders: 65 },
      { level: 'department', name: 'BEVERAGE', revenueCents: 7342, items: 23, orders: 16 },
      { level: 'department', name: 'DOLCI', revenueCents: 9860, items: 41, orders: 32 },
    ]);
    expect(report.departments.filter((d) => d.level === 'group')).toEqual([
      { level: 'group', name: 'BAR', revenueCents: 30972, items: 167, orders: 87 },
    ]);
    expect(report.payments).toEqual([
      { method: 'ELETTRONICO', transactions: 10, totalCents: 3310 },
      { method: 'TOTALE CONTANTI', transactions: 77, totalCents: 27662 },
      { method: 'CONTANTI SCONTRINATI', transactions: 77, totalCents: 27662 },
    ]);
    expect(report.channels).toEqual([
      { name: 'Banco', orders: 80, revenueCents: 28000 },
      { name: 'Tavolo', orders: 7, revenueCents: 2972 },
    ]);
    expect(report.products).toEqual([
      { position: 1, name: 'ESPRESSO\nPROVA', quantity: 75, revenueCents: 9310 },
      { position: 2, name: 'BRIOCHE PROVA', quantity: 30, revenueCents: 4500 },
      { position: 3, name: 'SUCCO PROVA', quantity: 6, revenueCents: 1800 },
    ]);
  });

  it('refuses rows that are not a sales report', () => {
    expect(() => parseSalesReport([['Corrispettivi'], ['Fondo', '100']])).toThrow(
      expect.objectContaining({ reason: 'no-title' }),
    );
    const withoutTotal = rows().filter((row) => row[0] !== 'Vendite Totali');
    expect(() => parseSalesReport(withoutTotal)).toThrow(
      expect.objectContaining({ reason: 'no-total' }),
    );
  });

  it('shows a name broken over two lines on one line', () => {
    expect(productLabel('ESPRESSO\nPROVA')).toBe('ESPRESSO / PROVA');
    expect(productLabel('BRIOCHE')).toBe('BRIOCHE');
  });
});
