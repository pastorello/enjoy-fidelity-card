import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SALES_ERRCODES } from '../src/features/sales/supabaseSalesService';

// SPEC-sales: only supabaseSalesService.ts calls the sales RPCs; components use SalesService
// through useSalesService(), never getSupabase(). Administrators only (owner decision 2026-12-10).

const SRC = 'src';
const MIGRATIONS = 'supabase/migrations';
const SERVICE = 'src/features/sales/supabaseSalesService.ts';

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
  const names = readdirSync(MIGRATIONS).filter((name) => name.endsWith('_sales.sql'));
  if (names.length === 0) throw new Error('sales migration not found');
  return names.map((name) => readFileSync(join(MIGRATIONS, name), 'utf8')).join('\n');
}

describe('sales data boundary', () => {
  it('lets only the Supabase sales service touch the sales tables and RPCs', () => {
    const access = /\.from\(\s*['"`]sales_|['"`](get_sales|import_sales)[a-z_]*['"`]/;
    const offenders = files.filter((file) => access.test(file.text)).map((file) => file.path);
    expect(offenders).toEqual([SERVICE]);
  });

  it('imports the Supabase sales service only where it is injected (main.tsx)', () => {
    const importer = /from\s+['"][^'"]*supabaseSalesService['"]/;
    const offenders = files
      .filter((file) => importer.test(file.text))
      .map((file) => file.path)
      .filter((path) => path !== 'src/main.tsx');
    expect(offenders).toEqual([]);
  });

  it('keeps getSupabase() out of the feature, except in its service', () => {
    const offenders = files
      .filter((file) => file.path.startsWith('src/features/sales/'))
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
    expect(raised.filter((code) => !Object.hasOwn(SALES_ERRCODES, code))).toEqual([]);
  });

  it('restricts the sales reports to administrators (owner decision, 2026-12-10)', () => {
    const code = migrationText().replaceAll(/--.*$/gm, '');
    expect(code).toMatch(/if v_author is null or not private\.is_admin\(\) then/);
  });
});
