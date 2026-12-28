import type { AdminAiCredits } from '@tatva/contracts';
import { DataTable } from '@/components/ui/DataTable';
import { shortDate } from '@/lib/admin-list';
import { CAPABILITY_LABEL } from '@/lib/ai-model';
import styles from './ai.module.css';

type Account = AdminAiCredits['accounts'][number];
type Model = AdminAiCredits['by_model'][number];
type Person = AdminAiCredits['by_person'][number];
type Project = AdminAiCredits['by_project'][number];

const ACCOUNT: Readonly<Record<string, string>> = {
  anthropic: 'Claude, the running app',
  'anthropic-testers': 'Claude, testers and demos',
  gemini: 'Gemini, pictures',
  'openai-image': 'OpenAI, pictures',
};
const accountName = (a: string) => ACCOUNT[a] ?? a;

/** In words, never by colour alone. */
function stateText(a: Account): string {
  if (a.state === 'spent') return 'Used up. The built-in tools answer';
  if (a.state === 'ended') return `Ended on ${shortDate(a.until)}. The built-in tools answer`;
  if (a.state === 'not_started') return `Starts on ${shortDate(a.from)}`;
  const past = [90, 75, 50].find((s) => a.used_pct >= s);
  return past ? `Past ${past}%` : 'Open';
}

const paiseText = (paise: number) =>
  `Rs ${(paise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const NOTHING = { kind: 'cleared' as const, title: 'Nothing spent yet' };
const calls = { key: 'calls', label: 'Calls', align: 'end' as const, render: (r: { calls: number }) => String(r.calls) }; // prettier-ignore
const pictures = { key: 'pictures', label: 'Pictures', align: 'end' as const, render: (r: { pictures: number }) => String(r.pictures) }; // prettier-ignore
const cost = { key: 'cost', label: 'Cost', align: 'end' as const, render: (r: { cost_paise: number }) => paiseText(r.cost_paise) }; // prettier-ignore

/** One card for each account, then the same money by model, by person and by project. */
export function Budgets({ c }: { c: AdminAiCredits }) {
  if (!c.accounts.length)
    return (
      <p className="t-body">
        No budget is open. Live Tatva AI for testers stays off until one is, and the built-in tools
        answer.
      </p>
    );
  return (
    <>
      <div className={styles.budgets}>
        {c.accounts.map((a) => (
          <section key={a.account} className={styles.budget} aria-label={accountName(a.account)}>
            <h2 className="t-title-3">{accountName(a.account)}</h2>
            <p className={styles.budgetLeft}>{paiseText(a.left_paise)} left</p>
            <progress
              className={styles.budgetBar}
              max={100}
              value={Math.min(100, a.used_pct)}
              aria-label={`${a.used_pct}% used`}
            />
            <p className="t-small">
              {`${a.used_pct}% used of ${paiseText(a.credit_paise)}. ${stateText(a)}.`}
            </p>
            <p className="t-small">
              {`${shortDate(a.from)} to ${shortDate(a.until)}. ${
                a.who === 'testers'
                  ? `For ${c.testers} named ${c.testers === 1 ? 'tester' : 'testers'} only.`
                  : 'For everyone.'
              }`}
            </p>
            {a.held_paise > 0 ? (
              <p className="t-small">
                {`${paiseText(a.held_paise)} of it is held for calls that have not reported their cost.`}
              </p>
            ) : null}
          </section>
        ))}
      </div>
      <DataTable
        caption="By model"
        empty={NOTHING}
        columns={[
          { key: 'cap', label: 'Task', render: (r: Model) => CAPABILITY_LABEL[r.capability] },
          { key: 'model', label: 'Model', render: (r: Model) => r.model_id },
          { key: 'account', label: 'Budget', render: (r: Model) => accountName(r.account) },
          calls,
          pictures,
          cost,
          {
            key: 'each',
            label: 'Each',
            align: 'end',
            render: (r: Model) =>
              r.pictures
                ? `${paiseText(Math.round(r.cost_paise / r.pictures))} a picture`
                : `${paiseText(Math.round(r.cost_paise / Math.max(1, r.calls)))} a call`,
          },
        ]}
        rows={c.by_model}
        rowKey={(r) => `${r.account}:${r.capability}:${r.model_id}`}
      />
      <DataTable
        caption="By person"
        empty={NOTHING}
        columns={[
          {
            key: 'person',
            label: 'Person',
            render: (r: Person) =>
              r.name ?? (r.user_id ? 'No name given' : 'Work without a person'),
          },
          calls,
          pictures,
          cost,
        ]}
        rows={c.by_person}
        rowKey={(r) => r.user_id ?? 'none'}
      />
      <DataTable
        caption="By project"
        empty={NOTHING}
        columns={[
          {
            key: 'project',
            label: 'Project',
            render: (r: Project) =>
              r.name ?? (r.project ? `Not saved yet (${r.project.slice(0, 8)})` : 'No project'),
          },
          calls,
          pictures,
          cost,
        ]}
        rows={c.by_project}
        rowKey={(r) => r.project ?? 'none'}
      />
      <p className="t-small">
        Costs come from what each provider reported for a call, at its listed price. The provider
        keeps the final record.
      </p>
    </>
  );
}
