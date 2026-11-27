import { RulesEditor } from '../components/security';

/** Organisation defaults: what each role may do everywhere, unless a folder says otherwise. */
export function AdminRules() {
  return (
    <div className="mx-auto max-w-4xl px-3 py-5 sm:px-6">
      <h1 className="mb-2 text-[18px] font-semibold tracking-tight">Access rules</h1>
      <p className="mb-5 max-w-2xl text-[13px] text-muted">
        What each role may do everywhere. Sharing decides who sees an item and as which role; these rules decide what that role may do with it. A rule on a folder (••• › Access rules…) wins over these, and a rule for one person wins over the rule for their role.
        Built-in: owners may do everything except external links; editors may edit; viewers may only view.
      </p>
      <div className="rounded-lg border border-line bg-panel p-4">
        <RulesEditor nodeId={null} />
      </div>
    </div>
  );
}
