import { ListRow } from '../../shared/ui/ListRow';
import { useCurrentOperator } from '../identity/AuthProvider';
import { OperatorsSettingsRow } from '../operators/OperatorsSettingsRow';
import styles from './RewardsSettingsSection.module.css';

/**
 * GESTIONE section of /impostazioni (wireframe "Impostazioni", docs/specs/cross-review.md §1), after
 * ACCOUNT. Operators and the catalogue are for administrators only; "Fornitori e persone" of
 * `cash-closing` (SPEC-cash-closing point 5) is for everyone, so operators see GESTIONE with that row. As in the wireframe, the "Operatori" row of `operators`
 * (SPEC-operators point 1) comes first, then the catalogue row of `rewards`.
 */
export function RewardsSettingsSection() {
  const operator = useCurrentOperator();
  const admin = operator.role === 'admin';
  return (
    <section aria-labelledby="settings-management" className={styles.section}>
      <h2 id="settings-management" className={styles.sectionTitle}>
        GESTIONE
      </h2>
      <ul className={styles.list}>
        {admin && <OperatorsSettingsRow />}
        {admin && (
          <ListRow
            to="/impostazioni/premi"
            title="Catalogo premi"
            subtitle="Premi fissi e punti richiesti"
          />
        )}
        {/* cash-closing (SPEC point 5): every operator manages the entities of "+ Spesa". */}
        <ListRow
          to="/impostazioni/voci-cassa"
          title="Fornitori e persone"
          subtitle="Voci delle uscite della chiusura cassa"
        />
      </ul>
    </section>
  );
}
