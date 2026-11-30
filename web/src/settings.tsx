/** Settings page laid out like the source app's res.config.settings (apps on the left, setting boxes per section). */
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, qs } from './api.ts';
import { useMeta } from './App.tsx';
import { FieldInput } from './fields.tsx';

type Box = { fields: string[]; label: string; help?: string; link?: [string, string]; inert?: boolean; ro?: string[] };
type App = { name: string; sections: { title: string; boxes: Box[] }[] };

const acc = (f: string, label: string): Box => ({ fields: [f], label });
const APPS = (companyId: number, counts: Record<string, number>): App[] => [
  { name: 'General Settings', sections: [
    { title: 'Users', boxes: [{ fields: [], label: `${counts.users ?? 0} Active Users`, link: ['Manage Users', '/m/res.users'] }] },
    { title: 'Languages', boxes: [{ fields: [], label: `${counts.langs ?? 0} Languages`, link: ['Manage Languages', '/m/res.lang'] }] },
    { title: 'Companies', boxes: [{ fields: ['name'], label: 'Company', help: 'Company details used on documents', link: ['Update Info', `/m/res.company/${companyId}`] },
      { fields: [], label: `${counts.companies ?? 0} Companies`, link: ['Manage Companies', '/m/res.company'] }] },
    { title: 'Units of Measure', boxes: [acc('pack_uom_id', 'Packs UOM'), acc('weight_uom_id', 'Weight UOM'), acc('volume_uom_id', 'Volume UOM'), acc('dimension_uom_id', 'Dimension UOM'), acc('volumetric_divider_value', 'Volumetric Divided Value')] },
    { title: 'Discuss', boxes: [{ fields: [], label: 'Activity Types', help: 'Configure your activity types', link: ['Activity Types', '/m/mail.activity.type'] },
      { fields: [], label: 'Custom Email Servers', help: 'Configure your own email servers', link: ['Outgoing Email Servers', '/m/mail.server'] }] },
    { title: 'Permissions', boxes: [{ fields: [], label: 'Access Groups', help: 'Roles and access rights per application', link: ['Groups', '/m/res.groups'] }] },
    { title: 'Audit Log & Tracking', boxes: [{ fields: ['feature_audit_log'], label: 'Audit Log & Tracking', help: 'Status changes and actions are logged in each document\'s chatter', inert: true }] },
  ] },
  { name: 'Freight', sections: [
    { title: 'Service Type Mapping', boxes: [acc('pickup_product_id', 'Pickup Type'), acc('on_carriage_product_id', 'On Carriage Type'), acc('pre_carriage_product_id', 'Pre Carriage Type'), acc('delivery_product_id', 'Delivery Type')] },
    { title: 'Document Validation', boxes: [{ fields: ['doc_file_size'], label: 'File Size Upto', help: 'Maximum upload size (MB) for documents and attachments' },
      { fields: ['max_document_history'], label: 'Max Document History', help: 'Maximum number of version to keep in history', inert: true }] },
    { title: 'Freight Cost as Expense', boxes: [{ fields: ['feature_expense_entry'], label: 'Indirect Cost for Jobs and Shipments', help: 'Create indirect expense entry for your Freight Costs', inert: true }] },
    { title: 'Show Contact with Prefix', boxes: [{ fields: ['show_contact_prefix'], label: 'Show Contact Prefix', help: 'it helps to show contact with their code as prefix.', inert: true }] },
  ] },
  { name: 'Freight Schedule', sections: [{ title: 'Sailing Schedule API', boxes: [{ fields: ['feature_sailing_api'], label: 'Sailing Schedule API', help: 'Fetch sailing schedules from a carrier API', inert: true }] }] },
  { name: 'Invoicing', sections: [
    { title: 'Sequence', boxes: [{ fields: ['allow_reference_number'], label: 'Custom Reference Number', help: 'Custom Reference number on the Invoice / Credit note / Bill / Refund', inert: true }] },
    { title: 'Invoice Date Based on Sailing/Arrival Date', boxes: [{ fields: ['invoice_date_based_on_sailing_eta'], label: 'Invoice Date Based on Sailing/Arrival Date', help: 'Set Sailing/Arrival date in invoice date in invoices excluding detention and advance rents' }] },
    { title: 'Default Accounts for Principal SOA Journal Entries', boxes: [acc('wip_account_id', 'WIP Account'), acc('margin_income_account_id', 'Margin Income Account'), acc('import_commission_account_id', 'Import Commission Account'),
      acc('export_commission_account_id', 'Export Commission Account'), acc('detention_commission_account_id', 'Detention Commission Account'), acc('principal_remittance_account_id', 'Principal Remittance Account')] },
    { title: 'Default Journal For Shipment Type', boxes: [acc('import_journal_id', 'Import Journal'), acc('export_journal_id', 'Export Journal')] },
    { title: 'Fetch Currency Rate', boxes: [{ fields: ['enable_auto_fetch_currency_rate'], label: 'Auto Fetch Currency Rate', help: 'Enable auto-fetching of currency rates', inert: true }] },
    { title: 'Fiscal Periods', boxes: [{ fields: ['fiscalyear_last_month', 'fiscalyear_last_day'], label: 'Fiscal Year Last Day' }, { fields: ['fiscalyear_lock_date'], label: 'Lock Date', help: 'No entries on or before this date can be posted or modified' }] },
    { title: 'Deferred Revenue/Expenses', boxes: [{ fields: ['feature_deferred'], label: 'Deferred Revenue/Expenses', help: 'Manage Deferred Revenue/Expenses.' }, { fields: ['feature_assets'], label: 'Fixed Assets Management', help: 'Manage Fixed Assets Management' }] },
    { title: 'Lumpsum Discount', boxes: [{ fields: ['feature_lumpsum_discount'], label: 'Discount', help: 'Lumpsum discount for the Invoices and Vendor Bills', inert: true }] },
    { title: 'Taxes', boxes: [{ fields: ['sale_tax_id', 'purchase_tax_id'], label: 'Default Taxes', help: 'Default taxes applied to local transactions', inert: true }] },
    { title: 'Currencies', boxes: [{ fields: ['currency_id'], ro: ['currency_id'], label: 'Currency', help: 'Main currency of your company' },
      { fields: ['enable_adjust_payment_multi_currency'], label: 'Adjust Payment With Multi Currency', help: 'Allow Payment Adjustment in Multiple Currencies', inert: true }] },
    { title: 'Customer Invoices', boxes: [acc('incoterm_id', 'Default Incoterm'), { fields: ['feature_sale_receipts'], label: 'Sale Receipt', help: 'Activate to create sale receipt' },
      { fields: ['use_invoice_terms', 'invoice_terms'], label: 'Default Terms & Conditions', help: 'Add your terms & conditions at the bottom of invoices' },
      { fields: ['account_credit_limit', 'account_default_credit_limit', 'credit_limit_type'], label: 'Sales Credit Limit', help: 'Warn or block when an invoice takes a partner above its credit limit' },
      { fields: ['multi_customer_allow_invoice'], label: 'Allow Multi Customer To Invoice', help: 'allow multiple customer to create invoice from revenue charges', inert: true }] },
    { title: 'Vendor Bills', boxes: [{ fields: ['feature_purchase_receipts'], label: 'Purchase Receipt', help: 'Activate to create purchase receipt' }] },
    { title: 'PDC Payments', boxes: [{ fields: ['feature_pdc', 'pdc_receivable_account_id', 'pdc_payable_account_id'], label: 'PDC Payments', help: 'Manage your Post Dated Cheque (PDC)' }] },
    { title: 'Security Deposit', boxes: [{ fields: ['feature_security_deposit', 'security_deposit_account_id', 'security_deposit_in_hand_account_id'], label: 'Security Deposit', help: 'Manage your Security Deposit' }] },
    { title: 'Default Accounts', boxes: [{ fields: ['income_currency_exchange_account_id', 'expense_currency_exchange_account_id'], label: 'Exchange Gain / Loss Accounts' },
      { fields: ['default_receivable_account_id', 'default_payable_account_id'], label: 'Default Receivable / Payable' },
      { fields: ['account_bank_reconciliation_start'], label: 'Bank Reconciliation Threshold', help: 'Date from which you started using bank statements', inert: true }] },
    { title: 'Analytics', boxes: [{ fields: ['feature_analytic'], label: 'Analytic Accounting', help: 'Track costs & revenues by project, department, etc' },
      { fields: ['feature_analytic_tags'], label: 'Analytic Tags', help: 'Allows to tag analytic entries and to manage analytic distributions' },
      { fields: ['feature_margin_analysis'], label: 'Margin Analysis', help: 'Monitor your product margins from invoices' }] },
  ] },
];

export function SettingsPage() {
  const meta = useMeta();
  const qc = useQueryClient();
  const co = meta.models['res.company'];
  const [rec, setRec] = useState<any>(null);
  const [dirty, setDirty] = useState<Record<string, any>>({});
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [term, setTerm] = useState('');
  const load = useQuery({ queryKey: ['settings-company', meta.company.id], queryFn: async () => { const r = await api('GET', `/m/res.company/${meta.company.id}`); setRec(r); setDirty({}); return r; } });
  const counts = useQuery({ queryKey: ['settings-counts'], queryFn: async () => {
    const n = async (m: string) => (await api('GET', `/m/${m}?${qs({ limit: 1, fields: '' })}`)).total;
    return { users: await n('res.users'), langs: await n('res.lang'), companies: await n('res.company') };
  } });
  const apps = useMemo(() => APPS(meta.company.id, counts.data ?? {}), [meta.company.id, counts.data]);
  const [app, setApp] = useState(apps[0].name);
  if (!rec) return <div className="p-8 text-muted">{load.error ? (load.error as Error).message : 'Loading…'}</div>;
  const set = (k: string, v: any) => { setRec((r: any) => ({ ...r, [k]: v })); setDirty((d) => ({ ...d, [k]: v })); };
  const save = async () => {
    setMsg(null);
    try { setRec(await api('PUT', `/m/res.company/${meta.company.id}`, dirty)); setDirty({}); qc.invalidateQueries({ queryKey: ['meta'] }); setMsg({ ok: true, text: 'Settings saved.' }); }
    catch (e) { setMsg({ ok: false, text: (e as Error).message }); }
  };
  const q = term.trim().toLowerCase();
  const match = (b: Box) => !q || `${b.label} ${b.help ?? ''} ${b.fields.map((f) => co.fields[f]?.label ?? '').join(' ')}`.toLowerCase().includes(q);
  const shown = q ? apps : apps.filter((a) => a.name === app);
  return (
    <div className="flex h-full flex-col">
      <div className="no-print flex flex-wrap items-center gap-2 border-b border-line bg-white px-4 py-2">
        <div className="mr-auto"><div className="text-[18px] text-[#495057]">Settings</div>
          <div className="mt-1 flex gap-2"><button className="btn btn-primary" disabled={!Object.keys(dirty).length} onClick={save}>Save</button>
            <button className="btn" disabled={!Object.keys(dirty).length} onClick={() => { setRec(load.data); setDirty({}); }}>Discard</button></div></div>
        <input className="w-72 rounded border border-line px-2 py-1" placeholder="Search…" value={term} onChange={(e) => setTerm(e.target.value)} aria-label="Search settings" />
      </div>
      {msg && <div className={`mx-4 mt-2 rounded p-2 ${msg.ok ? 'bg-green-50 text-green-800' : 'bg-red-50 text-red-800'}`} role="status">{msg.text}</div>}
      <div className="flex min-h-0 flex-1">
        <nav className="w-48 shrink-0 overflow-y-auto border-r border-line bg-pane py-2">
          {apps.map((a) => <button key={a.name} className={`block w-full px-4 py-2 text-left ${a.name === app && !q ? 'bg-[#e2e6ea] font-semibold' : 'hover:bg-[#e9ecef]'}`} onClick={() => { setApp(a.name); setTerm(''); }}>{a.name}</button>)}
        </nav>
        <div className="min-w-0 flex-1 overflow-y-auto bg-[#f9fafb] p-4">
          {shown.map((a) => (
            <div key={a.name} className="mb-6">
              {q && <h1 className="mb-2 text-[18px] font-semibold">{a.name}</h1>}
              {a.sections.map((s) => {
                const boxes = s.boxes.filter(match);
                if (!boxes.length) return null;
                return (
                  <section key={s.title} className="mb-4">
                    <h2 className="mb-2 bg-[#eef2f7] px-3 py-1.5 text-[15px] font-semibold">{s.title}</h2>
                    <div className="grid grid-cols-1 gap-x-6 gap-y-3 px-3 lg:grid-cols-2">
                      {boxes.map((b) => {
                        const [first, ...rest] = b.fields;
                        const toggle = first && co.fields[first]?.type === 'bool';
                        const inputs = toggle ? rest : b.fields;
                        return (
                          <div key={b.label} className="flex gap-3 rounded border border-transparent p-2 hover:border-line hover:bg-white">
                            <div className="w-5 pt-0.5">{toggle && <input type="checkbox" aria-label={b.label} checked={!!rec[first]} onChange={(e) => set(first, e.target.checked)} />}</div>
                            <div className="min-w-0 flex-1">
                              <div className="font-semibold">{b.label}</div>
                              {b.help && <div className="text-[12px] text-muted">{b.help}</div>}
                              {b.inert && <div className="text-[11px] italic text-muted">Saved setting — not used by any workflow in this build yet.</div>}
                              {(!toggle || rec[first]) && inputs.map((f) => co.fields[f] && (
                                <div key={f} className="mt-1.5 max-w-md">
                                  <div className="text-[12px] text-muted">{co.fields[f].label}</div>
                                  <FieldInput field={co.fields[f]} value={rec[f]} onChange={(v) => set(f, v)} readonly={b.ro?.includes(f)} />
                                </div>
                              ))}
                              {b.link && <Link className="mt-1 inline-block text-primary hover:underline" to={b.link[1]}>→ {b.link[0]}</Link>}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                );
              })}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
