import { models } from '../meta.ts';
import './base.ts';
import './freight.ts';
import './operations.ts';
import './accounting.ts';
import './maintenance.ts';
import './admin.ts';
import './parity.ts';
import { applyOriginalViews } from './apply-views.ts';

applyOriginalViews();
await import('./screens.ts'); // after original labels so screenshot-specific labels win
await import('./forms.ts'); // form layouts from the original's form views
await import('./original-config.ts'); // configuration screens + auto layouts for the rest
await import('./accounting-views.ts'); // Accounting search panels and buttons

// Kanban cards / pivot defaults for the main working screens (others fall back to generic defaults in the UI).
const views: Record<string, Pick<import('../meta.ts').Model, 'kanban' | 'pivot'>> = {
  'nvocc.pre.booking': { kanban: { group: 'state', fields: ['client_id', 'cro_no', 'port_of_loading_id', 'port_of_discharge_id', 'estimated_total_revenue'] },
    pivot: { rows: 'client_id', cols: 'state', measures: ['estimated_total_revenue', 'estimated_profit'] } },
  'nvocc.service.job': { kanban: { group: 'state', fields: ['customer_id', 'hbl_number', 'vessel_id', 'eta_time', 'teu_total'] },
    pivot: { rows: 'customer_id', cols: 'shipment_date:month', measures: ['teu_total', 'estimated_revenue', 'estimated_profit'] } },
  'nvocc.manifest': { kanban: { group: 'status', fields: ['vessel_id', 'voyage_id', 'arrival_date', 'total_container_count'] } },
  'container.activity': { kanban: { group: 'activity_id', fields: ['container_id', 'location_id', 'date', 'nvocc_service_job_id'] },
    pivot: { rows: 'activity_id', cols: 'date:month', measures: [] } },
  'container.registry': { kanban: { group: 'last_activity_id', fields: ['container_type_id', 'principal_id', 'last_activity_date'] },
    pivot: { rows: 'container_type_id', cols: 'container_status', measures: [] } },
  'maintenance.request': { kanban: { group: 'state', fields: ['container_id', 'team_id', 'request_date', 'priority', 'damage_count'] } },
  'maintenance.repair.request': { kanban: { group: 'state', fields: ['request_id', 'principal_id', 'scheduled_date', 'total_cost'] } },
  'account.move': { kanban: { group: 'payment_state', fields: ['partner_id', 'invoice_date', 'amount_total', 'amount_residual'] },
    pivot: { rows: 'partner_id', cols: 'invoice_date:month', measures: ['amount_untaxed', 'amount_total', 'amount_residual'] } },
  'account.move.line': { pivot: { rows: 'account_id', cols: 'date:month', measures: ['debit', 'credit', 'balance'] } },
  'account.payment': { pivot: { rows: 'partner_id', cols: 'date:month', measures: ['amount'] } },
  'freight.schedule': { kanban: { group: 'carrier_id', fields: ['vessel_id', 'voyage_number', 'origin_port_id', 'destination_port_id', 'sailing_date'] } },
  'security.deposit': { pivot: { rows: 'partner_id', cols: 'state', measures: ['deposit_amount', 'refundable_amount'] } },
};
for (const [name, v] of Object.entries(views)) Object.assign(models[name], v);

// Access rules can target any registered model.
models['model.access.config'].fields.model.options = Object.values(models).map((m) => [m.name, `${m.label} (${m.name})`]);
