/** Screen layouts matched to the source app's screenshots (title rows, inline tables, section buttons, footers). */
import { m, extend, models, type Button } from '../meta.ts';

const set = (name: string, v: Partial<(typeof models)[string]>) => Object.assign(models[name], v);
const B = (name: string, label: string, extra: Partial<Button> = {}): Button => ({ name, label, ...extra });
const label = (model: string, labels: Record<string, string>) => { for (const [k, v] of Object.entries(labels)) if (models[model].fields[k]) models[model].fields[k].label = v; };

// "[CODE] Name" display for coded masters, like the original dropdowns
for (const n of ['transport.mode', 'cargo.type', 'shipment.type', 'freight.service.mode', 'consolidation.type', 'container.service.mode']) models[n].display = '[{code}] {name}';
models['res.company'].fields.show_contact_prefix.default = true;

// ---------------- new models: calendar, discuss, followers, notifications ----------------
m('calendar.event', 'Meeting', {
  name: 'char!|Meeting Subject', start: 'dt!|Start@now', stop: 'dt!|End', allday: 'bool|All Day', duration: 'float|Duration (hours)@1',
  partner_ids: 'm2m:res.partner|Attendees', user_id: 'm2o:res.users|Organizer', location: 'char', description: 'text',
  privacy: 'sel:public,private,confidential=Only internal users@public', show_as: 'sel:free=Available,busy@busy', res_model: 'char', res_id: 'int',
}, { order: 'start desc', list: ['name', 'start', 'stop', 'partner_ids', 'location', 'duration'] });
m('discuss.channel', 'Channel', {
  name: 'char!', description: 'text', channel_type: 'sel:channel,chat@channel', member_ids: 'm2m:res.users|Members',
}, { order: 'name', list: ['name', 'channel_type', 'description'] });
extend('mail.message', { tracking: '~bool|Tracking', is_note: 'bool|Internal Note' });
m('mail.followers', 'Follower', { res_model: 'char!', res_id: 'int!', user_id: 'm2o:res.users!' }, { rec: 'user_id' });
m('mail.notification', 'Notification', {
  message_id: 'm2o:mail.message!', user_id: 'm2o:res.users!', is_read: 'bool', starred: 'bool',
}, { rec: 'message_id' });

// ---------------- Pre Booking ----------------
models['nvocc.pre.booking'].label = 'Pre Booking';
extend('nvocc.pre.booking.cargo.lines', { activity_id: '~m2o:container.activity.type|Activity', activity_date: '~date|Activity Date' });
extend('nvocc.job.partner', { party_address: '~char|Party Address' });
label('nvocc.job.partner', { partner_type_id: 'Party Type', partner_id: 'Party' });
models['nvocc.job.partner'].list = ['partner_type_id', 'partner_id', 'party_address'];
label('nvocc.pre.booking.container.lines', { container_type_id: 'Container Type', count: 'Count', commodity: 'Commodity', teu: 'TEU' });
label('nvocc.pre.booking.cargo.lines', { container_number: 'Container Number', container_type_id: 'Container Type', commodity_id: 'Commodity', pack_type_id: 'Pack Type', notes: 'Goods Description' });
models['nvocc.pre.booking.cargo.lines'].list = ['container_number', 'container_type_id', 'activity_id', 'activity_date', 'commodity_id', 'pack_type_id', 'container_temperature', 'vent', 'notes', 'seal_number'];
models['nvocc.pre.booking.line'].list = ['product_id', 'service_name', 'measurement_basis_id', 'quantity', 'cost_amount_rate', 'sell_amount_rate', 'cost_currency_id', 'sell_currency_id', 'total_cost_amount', 'total_sell_amount'];
label('nvocc.pre.booking.line', { service_name: 'Charge Description' });
const sched = models['nvocc.pre.booking'].fields.schedule_ids;
sched.widget = 'm2m_table'; sched.cols = ['carrier_id', 'vessel_id', 'voyage_number', 'service_name', 'origin_port_id', 'destination_port_id', 'si_cutoff', 'transit_time'];
models['nvocc.pre.booking'].fields.estimated_total_cost.color = 'red';
models['nvocc.pre.booking'].fields.estimated_total_revenue.color = 'green';
label('nvocc.pre.booking', { client_id: 'Customer', client_address_id: 'Address', shipment_job_type_id: 'Shipment Job Type', origin_country_id: 'Origin Country', origin_un_location_id: 'Origin',
  port_of_loading_id: 'Origin Port', destination_country_id: 'Destination Country', destination_un_location_id: 'Destination', port_of_discharge_id: 'Destination Port', carrier_id: 'Shipping Line',
  gate_pass_no: 'Gate Pass No', cro_no: 'CRO No', estimated_margin_percent: 'Estimated Margin Percent', weight_volume_unit: 'Volumetric Weight', chargeable: 'Chargeable', note: 'Terms and conditions' });
models['nvocc.pre.booking'].fields.cro_no.readonly = true;
models['nvocc.pre.booking'].fields.gate_pass_no.readonly = true;
models['nvocc.pre.booking'].fields.gate_pass_no.required = false;
const containerBtns: Button[] = [B('download_container_template', '⬇', { print: '__container_template' }), B('action_upload_containers', 'Upload Containers', { confirm: 'csv:containers' }), B('action_update_commodity', 'Update Commodity', { confirm: 'pick1:freight.commodity:commodity_id' })];
set('nvocc.pre.booking', {
  title: ['name', 'gate_pass_no', 'cro_no'],
  statusbar: ['draft', 'cro_generated', 'to_approve', 'accept', 'edit_approved_job', 'expire', 'cancel', 'reject'],
  form: {
    sections: [
      { title: 'Customer', fields: ['client_id', 'date', 'client_address_id', 'booking_expiry_date', 'approving_user_id', 'team_id', 'shipment_job_type_id', 'company_id', 'empty_depot_id'] },
      { title: 'Mode of Shipment', fields: ['transport_mode_id', 'shipment_type_id', 'cargo_type_id', 'consolidation_type_id'] },
      { title: 'General Information', fields: ['service_mode_id', 'reference_number', 'transit_time', 'incoterm_id', 'estimated_pickup', 'expected_delivery', 'origin_country_id', 'destination_country_id',
        'origin_un_location_id', 'destination_un_location_id', 'port_of_loading_id', 'port_of_discharge_id', 'tag_ids', 'carrier_id'] },
      { title: 'Parties', fields: ['shipment_partner_ids'] },
      { title: 'Vessel Details', fields: ['schedule_ids'] },
      { title: 'Container Summary', fields: ['pre_booking_container_line_ids'] },
      { title: 'Container Details', fields: ['pre_booking_cargo_line_ids'], buttons: containerBtns },
      { title: 'Additional Info', fields: ['product_ids', 'is_dangerous_good', 'egm_number', 'egm_date', 'haz_class_id', 'haz_sub_class_id', 'haz_un_number', 'dangerous_good_note'] },
      { title: 'Monetary Details', fields: ['goods_value', 'insurance_value', 'goods_value_currency_id', 'insurance_value_currency_id'] },
      { title: 'Declared Weight & Volume', fields: ['auto_update_weight_volume', 'volume_unit', 'pack_unit', 'weight_volume_unit', 'gross_weight_unit', 'chargeable', 'net_weight_unit'] },
      { title: 'Charges', fields: ['pre_booking_line_ids'], buttons: [B('action_fetch_buy_tariff', 'Fetch Buy Tariff', { primary: true }), B('action_fetch_sell_tariff', 'Fetch Sell Tariff', { primary: true }),
        B('action_detach_charges', 'Detach All Charges', { confirm: 'yes:Remove all charge lines from this booking?' })] },
      { title: 'Charges Summary', fields: ['estimated_total_cost', 'estimated_total_revenue', 'estimated_profit', 'estimated_margin_percent'] },
    ],
    tabs: [{ title: 'Terms & Conditions', fields: ['note'] }, { title: 'Remarks', fields: ['remarks', 'add_remark', 'vessel_id', 'voyage_id', 'currency_id', 'export_shipment_job_id', 'approver_reject_reason', 'change_reason_id'] }],
  },
});

// ---------------- Service Job ----------------
const wvUnit: Record<string, string> = { pack_unit: 'pack_unit_uom_id', gross_weight_unit: 'gross_weight_unit_uom_id', net_weight_unit: 'net_weight_unit_uom_id', volume_unit: 'volume_unit_uom_id',
  weight_volume_unit: 'weight_volume_unit_uom_id', chargeable_kg: 'chargeable_uom_id' };
for (const mdl of ['nvocc.service.job', 'nvocc.pre.booking']) for (const [f, u] of Object.entries(wvUnit)) if (models[mdl].fields[f]) (models[mdl].fields[f] as any).unit = u;
label('nvocc.service.job', { shipment_date: 'Job Date', job_type_id: 'Job Type', job_manifest_id: 'Manifest', inco_term_id: 'Incoterms', user_id: 'Responsible', origin_port_un_location_id: 'Port Of Loading',
  destination_port_un_location_id: 'Port Of Discharge', voyage_id: 'Voyage No', mbl_number: 'MBL No', hbl_number: 'House BL No', cro_no: 'CRO No', chargeable_kg: 'Chargeable (KG)' });
label('nvocc.shipment.container', { container_number: 'Container', container_type_id: 'Size/Type', seal_number: 'Seal Number' });
models['nvocc.shipment.container'].list = ['container_number', 'container_type_id', 'seal_number'];
set('nvocc.service.job', {
  title: ['name', 'mbl_number', 'hbl_number', 'cro_no'],
  footer: 'job_summary',
  form: {
    sections: [
      { title: 'General Details', cols: 3, fields: ['shipment_date', 'job_type_id', 'job_manifest_id', 'shipment_type_id', 'transport_mode_id', 'inco_term_id', 'cargo_type_id', 'service_mode_id', 'tag_ids',
        'console_id', 'company_id', 'user_id', 'empty_depot_id', 'customer_reference_number', 'team_id', 'pre_booking_id', 'payment_terms', 'sale_agent_id'] },
      { title: 'Declared Weight & Volume', cols: 3, fields: ['auto_update_weight_volume', 'teu_total', 'parent_id', 'pack_unit', 'gross_weight_unit', 'net_weight_unit', 'volume_unit', 'weight_volume_unit', 'chargeable_kg'] },
      { title: 'Parties', fields: ['shipment_partner_ids'] },
      { title: 'Vessel Detail', cols: 3, fields: ['vessel_id', 'voyage_id', 'shipping_line_id', 'etd_time', 'eta_time', 'sailing_date', 'atd_time', 'ata_time', 'vir_no'] },
      { title: 'Port Detail', fields: ['origin_un_location_id', 'destination_un_location_id', 'origin_port_un_location_id', 'destination_port_un_location_id', 'via_port_id'] },
    ],
    tabs: [
      { title: 'Container Detail', fields: ['container_ids'], buttons: [...containerBtns, B('action_delete_packages', 'Delete All Packages', { confirm: 'yes:Delete all package groups of these containers?' }),
        B('action_send_repair', 'Send Request For Repair', { primary: true })] },
      { title: 'BL Info', fields: ['on_board_place', 'place_of_issue', 'form_e_number', 'marksn_number', 'on_board_date', 'place_of_issue_date', 'form_e_date', 'description', 'type_of_bl', 'index_type', 'free_days', 'no_of_origin_copy', 'place_of_receipt', 'stamp_ids'] },
      { title: 'Insurance', fields: ['is_insured', 'policy_number', 'policy_holder', 'issued_by', 'issued_date', 'goods_value_amount', 'goods_value_currency_id', 'insurance_value_amount', 'insurance_value_currency_id'] },
      { title: 'Cut-Off Dates', fields: ['carrier_vessel_cut_off_datetime', 'container_gate_in_cut_off_date', 'vessel_berthing_date', 'sob_date', 'si_cut_off_date', 'cy_cut_off_date'] },
      { title: 'Routing', fields: ['routes_ids'] },
      { title: 'Milestones Tracking', fields: ['event_ids'] },
      { title: 'T & C', fields: ['terms_ids'] },
      { title: 'Additional Information', fields: ['boe_number', 'ownership_id', 'do_number', 'boe_date', 'igm_number', 'do_date', 'ownership', 'igm_date', 'do_issue_by', 'egm_number', 'egm_date', 'do_validity',
        'no_of_origin_copy', 'licence_no', 'is_empty_job', 'customer_id', 'principal_id', 'index_number', 'mbl_number', 'container_ownership', 'gate_pass_no', 'is_hazardous', 'haz_class_id', 'haz_sub_class_id',
        'haz_un_number', 'haz_remark', 'remarks'] },
    ],
  },
  actionMenu: [B('action_create_invoices', 'Create Invoices'), B('action_create_bills', 'Create Vendor Bills'), B('action_compute_detention', 'Compute Detention'), B('action_generate_hbl', 'Generate HBL Number')],
});
models['nvocc.service.job'].buttons = (models['nvocc.service.job'].buttons ?? []).filter((b) => !['action_create_invoices', 'action_create_bills', 'action_compute_detention'].includes(b.name));
const jobSmart = models['nvocc.service.job'].smart ?? [];
const firstSeven = ['Revenue Charges', 'Cost Charges', 'Principal Charges', 'Invoices', 'Vendor Bills', 'CNTR Activity', 'MNR'];
models['nvocc.service.job'].smart = [...firstSeven.map((l) => jobSmart.find((s) => s.label === l)!).filter(Boolean), ...jobSmart.filter((s) => !firstSeven.includes(s.label))];

// ---------------- Maintenance / Repair ----------------
extend('maintenance.request', {
  interior_check_list_ids: 'o2m:maintenance.request.checklist.result/request_id|Interior Inspection',
  exterior_check_list_ids: 'o2m:maintenance.request.checklist.result/request_id|Exterior Inspection',
});
models['maintenance.request'].fields.interior_check_list_ids.filter = { category: 'interior' };
models['maintenance.request'].fields.exterior_check_list_ids.filter = { category: 'exterior' };
models['maintenance.request'].fields.priority.widget = 'priority';
label('maintenance.request.checklist.result', { checklist_id: 'Checklist Detail', is_ok: 'OK', is_not_ok: 'Damaged' });
models['maintenance.request.checklist.result'].list = ['checklist_id', 'is_ok', 'is_not_ok', 'remarks', 'inspection_file'];
set('maintenance.request', {
  title: ['name', 'request_number'],
  smart: [{ label: 'Repair Request', model: 'maintenance.repair.request', field: 'request_id' }],
  form: {
    sections: [
      { fields: ['container_id', 'request_date', 'request_user_id', 'team_id', 'request_type_id', 'user_id', 'description', 'company_id', 'job_id', 'priority'] },
      { title: 'Interior Inspection', fields: ['interior_check_list_ids'] },
      { title: 'Exterior Inspection', fields: ['exterior_check_list_ids'] },
    ],
    tabs: [],
  },
});
models['maintenance.request'].buttons = [B('action_start', 'Start', { states: ['draft'], primary: true }), B('action_create_repair', 'Create Repair Request', { states: ['in_progress'] }), B('action_submit', 'Submit', { states: ['in_progress'], primary: true })];
models['maintenance.request'].fields.request_number.label = '#';
models['maintenance.repair.request'].fields.repair_request_number.label = '#';
models['maintenance.repair.request'].fields.request_user_id.readonly = true;
set('maintenance.repair.request', {
  title: ['name', 'repair_request_number'],
  smart: [],
  form: {
    sections: [{ fields: ['user_id', 'scheduled_date', 'request_user_id', 'approved_date', 'request_id', 'company_id', 'principal_id', 'currency_id'] }],
    tabs: [{ title: 'Repair Job', fields: ['repair_job_ids', 'total_cost'] }, { title: 'Remarks', fields: ['remarks', 'reject_reason'] }],
  },
  actionMenu: [B('print_principal_preview', 'Principal Preview', { print: 'repair_estimate' })],
});
models['maintenance.repair.request.job'].list = ['repair_activity_id', 'description', 'partner_id', 'quantity', 'price_unit', 'currency_id', 'price_subtotal', 'state'];
models['maintenance.repair.request.job'].noCreate = true;
models['maintenance.repair.activity'].form = { sections: [{ fields: ['product_id', 'description'] }] };

// ---------------- Apps ----------------
m('ir.module', 'App', { name: 'char!|Module', summary: 'char', category: 'char', state: 'sel:installed,uninstalled=Not Installed@installed', feature: 'char' }, { order: 'name' });
