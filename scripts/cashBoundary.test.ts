import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CASH_ERRCODES } from '../src/features/cash-closing/supabaseCashService';

// SPEC-cash-closing: only supabaseCashService.ts reads the cash tables or calls the cash RPCs;
// components use CashService through useCashService(), never getSupabase(). Same rights for all:
// the migration never asks for an admin.

const SRC = 'src';
const MIGRATIONS = 'supabase/migrations';
const SERVICE = 'src/features/cash-closing/supabaseCashService.ts';

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(path);
    if (!/\.(ts|tsx)$/.test(entry.name) || /\.test\.(ts|tsx)$/.test(entry.name)) return [];
    return [relative('.', path).split('\\').join('/')];
  });
}

const files = sourceFiles(SRC).map((path) => ({ path, text: readFileSync(path, 'utf8') }));

function migrationText(): string {
  const names = readdirSync(MIGRATIONS).filter((name) => name.endsWith('_cash_closing.sql'));
  if (names.length === 0) throw new Error('cash-closing migration not found');
  return names.map((name) => readFileSync(join(MIGRATIONS, name), 'utf8')).join('\n');
}

describe('cash-closing data boundary', () => {
  it('lets only the Supabase cash service touch the cash tables and RPCs', () => {
    const access = /\.from\(\s*['"`]cash_|['"`][a-z_]*cash_(day|month|expense|entity)[a-z_]*['"`]/;
    const offenders = files.filter((file) => access.test(file.text)).map((file) => file.path);
    expect(offenders).toEqual([SERVICE]);
  });

  it('imports the Supabase cash service only where it is injected (main.tsx)', () => {
    const importer = /from\s+['"][^'"]*supabaseCashService['"]/;
    const offenders = files
      .filter((file) => importer.test(file.text))
      .map((file) => file.path)
      .filter((path) => path !== 'src/main.tsx');
    expect(offenders).toEqual([]);
  });

  it('keeps getSupabase() out of the feature, except in its service', () => {
    const offenders = files
      .filter((file) => file.path.startsWith('src/features/cash-closing/'))
      .filter((file) => file.path !== SERVICE)
      .filter((file) => /\bgetSupabase\b/.test(file.text))
      .map((file) => file.path);
    expect(offenders).toEqual([]);
  });

  it('translates every errcode the migration raises', () => {
    const raised = [...migrationText().matchAll(/errcode\s*=\s*'([0-9A-Z]{5})'/g)].map(
      (match) => match[1] ?? '',
    );
    expect(raised.length).toBeGreaterThan(0);
    expect(raised.filter((code) => !Object.hasOwn(CASH_ERRCODES, code))).toEqual([]);
  });

  it('never restricts the cash closing to administrators (owner decision, 2026-12-09)', () => {
    const code = migrationText().replaceAll(/--.*$/gm, '');
    expect(code).not.toMatch(/is_admin\(\)/);
  });
});
