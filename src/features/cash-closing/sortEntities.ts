import type { CashEntity } from './types';

/** Suppliers first, then people; inside each, by name (the screen's order). */
export function sortEntities(entities: readonly CashEntity[]): CashEntity[] {
  return entities.toSorted(
    (a, b) =>
      (a.kind === b.kind ? 0 : a.kind === 'supplier' ? -1 : 1) ||
      a.name.localeCompare(b.name, 'it-IT', { sensitivity: 'base' }),
  );
}
