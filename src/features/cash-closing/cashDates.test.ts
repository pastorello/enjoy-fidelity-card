import { describe, expect, it } from 'vitest';
import {
  addDays,
  addMonths,
  formatDayLong,
  formatDayShort,
  formatMonth,
  isDay,
  isMonth,
  monthOf,
  romeToday,
} from './cashDates';

describe('romeToday', () => {
  it("is the bar's calendar day, whatever the device's time zone", () => {
    expect(romeToday(new Date('2026-12-09T22:30:00Z'))).toBe('2026-12-09');
    // 23:30 UTC is already the next day in Rome (UTC+1 in winter).
    expect(romeToday(new Date('2026-12-09T23:30:00Z'))).toBe('2026-12-10');
    // Summer time: UTC+2.
    expect(romeToday(new Date('2026-07-01T22:30:00Z'))).toBe('2026-07-02');
  });
});

describe('isDay and isMonth', () => {
  it('accept only real calendar dates', () => {
    expect(isDay('2026-12-09')).toBe(true);
    expect(isDay('2026-02-30')).toBe(false);
    expect(isDay('2026-12-9')).toBe(false);
    expect(isDay('oggi')).toBe(false);
    expect(isMonth('2026-12')).toBe(true);
    expect(isMonth('2026-13')).toBe(false);
  });
});

describe('addDays, addMonths and monthOf', () => {
  it('move across month and year ends', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2026-01', -1)).toBe('2025-12');
    expect(monthOf('2026-12-09')).toBe('2026-12');
  });
});

describe('formatting', () => {
  it('writes days and months in Italian', () => {
    expect(formatDayLong('2026-12-09')).toBe('mercoledì 9 dicembre 2026');
    expect(formatDayShort('2026-12-09')).toBe('mer 9');
    expect(formatMonth('2026-12')).toBe('dicembre 2026');
  });
});
