import { m } from '../meta.ts';

const wv = {
  pack_unit: 'int|Packs', pack_unit_uom_id: 'm2o:uom.uom|Packs UoM',
  gross_weight_unit: 'float|Gross Weight', gross_weight_unit_uom_id: 'm2o:uom.uom|Gross Weight UoM',
  net_weight_unit: 'float|Net Weight', net_weight_unit_uom_id: 'm2o:uom.uom|Net Weight UoM',
  volume_unit: 'float|Volume', volume_unit_uom_id: 'm2o:uom.uom|Volume UoM',
  weight_volume_unit: 'float|Volumetric Weight', weight_volume_unit_uom_id: 'm2o:uom.uom|Volumetric Weight UoM',
  chargeable_kg: 'float|Chargeable (KG)', chargeable_uom_id: 'm2o:uom.uom|Chargeable UoM',
};
const wvFields = Object.keys(wv);
const haz = { haz_class_id: 'm2o:haz.sub.class.code|HAZ Class', haz_sub_class_id: 'm2o:haz.sub.class|HAZ Sub Class', haz_un_number: 'char|UN #' };

// ---------------- Parties ----------------
m('nvocc.job.partner', 'Job Party', {
  partner_type_id: 'm2o:res.partner.type!|Party Type', partner_id: 'm2o:res.partner!|Party', party_address_id: 'm2o:res.partner|Address',
  nvocc_service_job_id: 'm2o:nvocc.service.job|Shipment', pre_booking_id: 'm2o:nvocc.pre.booking',
}, { rec: 'partner_id', order: 'id', list: ['partner_type_id', 'partner_id', 'party_address_id'] });

// ---------------- Booking ----------------
m('nvocc.pre.booking', 'Booking', {
  name: '~char|Pre Booking Number', cro_no: '~char|CRO #', state: 'sel:draft,cro_generated=CRO Generated,to_approve=To Approve,accept=Accepted,edit_approved_job=Edit Approved Job,expire=Expired,cancel=Cancelled,reject=Rejected@draft|Status',
  client_id: 'm2o:res.partner!|Customer', client_address_id: 'm2o:res.partner|Address', date: 'date|Booking Date@today', booking_expiry_date: 'date',
  approving_user_id: 'm2o:res.users|Booking Approver', approver_reject_reason: 'char|Reject Reason', change_reason_id: 'm2o:change.reason|Status Change Reason',
  shipment_job_type_id: 'm2o:shipment.job.type|Job Type', empty_depot_id: 'm2o:freight.warehouse.depot', team_id: 'm2o:sale.team|Sales Team', user_id: 'm2o:res.users!|Sales Agent',
  transport_mode_id: 'm2o:transport.mode!', cargo_type_id: 'm2o:cargo.type!', shipment_type_id: 'm2o:shipment.type!', consolidation_type_id: 'm2o:consolidation.type',
  packaging_mode: 'sel:container,package@container',
  service_mode_id: 'm2o:freight.service.mode', transit_time: 'char', estimated_pickup: 'dt', expected_delivery: 'dt',
  origin_country_id: 'm2o:res.country|Origin Country', origin_un_location_id: 'm2o:freight.un.location|Origin', port_of_loading_id: 'm2o:freight.port|Port of Loading',
  destination_country_id: 'm2o:res.country|Destination Country', destination_un_location_id: 'm2o:freight.un.location|Destination', port_of_discharge_id: 'm2o:freight.port|Port of Discharge',
  tag_ids: 'm2m:freight.shipment.tag|Tags', reference_number: 'char', incoterm_id: 'm2o:account.incoterms|Incoterms', carrier_id: 'm2o:freight.carrier|Shipping Line',
  schedule_ids: 'm2m:freight.schedule|Sailing Schedules', vessel_id: 'm2o:freight.vessel', voyage_id: 'm2o:freight.voyage',
  product_ids: 'm2m:product.product|Additional Services', egm_number: 'char|EGM Number', egm_date: 'date|EGM Date', gate_pass_no: 'char',
  is_dangerous_good: 'bool|HAZ?', ...haz, dangerous_good_note: 'text|HAZ Remark',
  goods_value: 'money', goods_value_currency_id: 'm2o:res.currency', insurance_value: 'money', insurance_value_currency_id: 'm2o:res.currency',
  currency_id: 'm2o:res.currency', ...wv,
  pre_booking_container_line_ids: 'o2m:nvocc.pre.booking.container.lines/pre_booking_id|Container Requirement',
  pre_booking_cargo_line_ids: 'o2m:nvocc.pre.booking.cargo.lines/pre_booking_id|Container Details',
  pre_booking_line_ids: 'o2m:nvocc.pre.booking.line/pre_booking_id|Booking Charges',
  shipment_partner_ids: 'o2m:nvocc.job.partner/pre_booking_id|Parties',
  estimated_total_revenue: '~money', estimated_total_cost: '~money', estimated_profit: '~money', estimated_margin_percent: '~float|Estimated Margin (%)',
  export_shipment_job_id: '~m2o:nvocc.service.job|Export Job', note: 'html|Terms and Conditions', remarks: 'text', add_remark: 'char|Additional Remark',
  source: 'sel:system,customer@system', company_id: 'm2o:res.company!',
}, {
  search: ['name', 'cro_no', 'reference_number', 'client_id'],
  list: ['name', 'cro_no', 'client_id', 'shipment_type_id', 'cargo_type_id', 'port_of_loading_id', 'port_of_discharge_id', 'carrier_id', 'date', 'user_id', 'estimated_total_revenue', 'estimated_total_cost', 'estimated_profit'],
  buttons: [
    { name: 'action_generate_cro', label: 'Generate CRO', states: ['draft'], primary: true },
    { name: 'action_send_approval', label: 'Send for Approval', states: ['draft', 'cro_generated', 'edit_approved_job'], primary: true },
    { name: 'action_approve', label: 'Approve', states: ['to_approve'], primary: true },
    { name: 'action_reject', label: 'Reject', states: ['to_approve'], confirm: 'reason' },
    { name: 'action_convert_job', label: 'Convert To Export Job', states: ['accept'], primary: true },
    { name: 'action_edit_approved', label: 'Edit Approved Job', states: ['accept'] },
    { name: 'action_change_status', label: 'Change Status', confirm: 'state' },
  ],
  statusbar: ['draft', 'cro_generated', 'to_approve', 'accept'],
  smart: [{ label: 'Export Jobs', model: 'nvocc.service.job', field: 'pre_booking_id' }, { label: 'CNTR Activity', model: 'container.activity', field: 'pre_booking_id' }],
  prints: [{ name: 'cro', label: 'CRO' }, { name: 'booking_confirmation', label: 'Booking Confirmation' }],
  form: {
    sections: [
      { title: 'Customer', fields: ['client_id', 'client_address_id', 'approving_user_id', 'approver_reject_reason', 'shipment_job_type_id', 'empty_depot_id', 'date', 'booking_expiry_date', 'team_id', 'user_id', 'company_id', 'cro_no'] },
      { title: 'Mode of Shipment', fields: ['transport_mode_id', 'cargo_type_id', 'shipment_type_id', 'consolidation_type_id', 'packaging_mode'] },
      { title: 'General Information', fields: ['service_mode_id', 'transit_time', 'estimated_pickup', 'origin_country_id', 'origin_un_location_id', 'port_of_loading_id', 'tag_ids', 'reference_number', 'incoterm_id', 'expected_delivery', 'destination_country_id', 'destination_un_location_id', 'port_of_discharge_id', 'carrier_id', 'vessel_id', 'voyage_id', 'schedule_ids'] },
      { title: 'Additional Info', fields: ['product_ids', 'egm_number', 'egm_date', 'gate_pass_no', 'is_dangerous_good', 'haz_class_id', 'haz_sub_class_id', 'haz_un_number', 'dangerous_good_note'] },
      { title: 'Monetary Details', fields: ['goods_value', 'goods_value_currency_id', 'insurance_value', 'insurance_value_currency_id', 'currency_id'] },
      { title: 'Declared Weight & Volume', fields: wvFields },
      { title: 'Charges Summary', fields: ['estimated_total_revenue', 'estimated_total_cost', 'estimated_profit', 'estimated_margin_percent', 'export_shipment_job_id'] },
    ],
    tabs: [
      { title: 'Container Requirement', fields: ['pre_booking_container_line_ids'] },
      { title: 'Container Details', fields: ['pre_booking_cargo_line_ids'] },
      { title: 'Charges', fields: ['pre_booking_line_ids'] },
      { title: 'Parties', fields: ['shipment_partner_ids'] },
      { title: 'Terms & Conditions', fields: ['note'] },
      { title: 'Remarks', fields: ['remarks', 'add_remark'] },
    ],
  },
});
m('nvocc.pre.booking.container.lines', 'Booking Container Requirement', {
  pre_booking_id: 'm2o:nvocc.pre.booking!', container_type_id: 'm2o:freight.container.type!|Size/Type', count: 'int!|Count@1', teu: '~int|TEU',
  commodity: 'm2o:freight.commodity',
}, { rec: 'container_type_id', order: 'id', list: ['container_type_id', 'count', 'teu', 'commodity'] });
m('nvocc.pre.booking.cargo.lines', 'Booking Container Detail', {
  pre_booking_id: 'm2o:nvocc.pre.booking!', container_registry_id: 'm2o:container.registry|Container #', container_number: 'char',
  container_type_id: 'm2o:freight.container.type|Size/Type', seal_number: 'char', commodity_id: 'm2o:freight.commodity', commodity_hs_code: 'char|HS Code',
  quantity: 'int|Pack Count', pack_type_id: 'm2o:uom.uom|Pack Type', weight: 'float', weight_uom_id: 'm2o:uom.uom', net_weight_unit: 'float|Net Weight',
  volume: 'float', volume_uom_id: 'm2o:uom.uom', container_temperature: 'float|Temperature', vent: 'char|Ventilation',
  is_hazardous: 'bool|Is HAZ', ...haz, notes: 'text|Goods Description',
}, { rec: 'container_number', order: 'id', list: ['container_registry_id', 'container_number', 'container_type_id', 'seal_number', 'commodity_id', 'quantity', 'weight', 'volume', 'is_hazardous'] });
m('nvocc.pre.booking.line', 'Booking Charge', {
  pre_booking_id: 'm2o:nvocc.pre.booking', sequence: 'int@10', product_id: 'm2o:product.product!|Charge Type', service_name: 'char!|Charge Name',
  measurement_basis_id: 'm2o:freight.measurement.basis!', container_type_id: 'm2o:freight.container.type', uom_id: 'm2o:uom.uom',
  quantity: 'float!|No of Units@1', is_empty_container: 'bool|Empty Container', is_hazardous: 'bool|Is HAZ', tariff_type: 'sel:buy_tariff,sell_tariff,charge_master',
  debtor_partner_id: 'm2o:res.partner|Debtor', sell_currency_id: 'm2o:res.currency!|Sell Currency', sell_amount_rate: 'money|Sell Rate per Unit', sell_conversion_rate: 'float|Sell Exchange@1',
  tax_ids: 'm2m:account.tax|Taxes', total_sell_amount: '~money|Sell Amount (Excl. Tax)', sell_remarks: 'text',
  creditor_partner_id: 'm2o:res.partner|Creditor', cost_currency_id: 'm2o:res.currency!|Cost Currency', cost_amount_rate: 'money|Cost Rate per Unit', cost_conversion_rate: 'float|Cost Exchange@1',
  supplier_tax_ids: 'm2m:account.tax|Vendor Taxes', total_cost_amount: '~money|Cost Amount (Excl. Tax)', cost_remarks: 'text',
  estimated_margin: '~money', estimated_margin_percentage: '~float|Estimated Margin (%)', include_charges: 'bool',
  revenue_charge_id: '~m2o:nvocc.revenue.charge', cost_charge_id: '~m2o:nvocc.cost.charge', company_id: 'm2o:res.company',
}, { rec: 'service_name', list: ['product_id', 'service_name', 'measurement_basis_id', 'container_type_id', 'quantity', 'debtor_partner_id', 'sell_currency_id', 'sell_amount_rate', 'sell_conversion_rate', 'total_sell_amount', 'creditor_partner_id', 'cost_currency_id', 'cost_amount_rate', 'cost_conversion_rate', 'total_cost_amount', 'estimated_margin'] });
m('booking.reject.reason', 'Booking Reject Reason', { pre_booking_id: 'm2o:nvocc.pre.booking!', reason: 'text!' }, { rec: 'reason' });

// ---------------- Service Job (Sea Export / Sea Import) ----------------
const EXPORT_STEPS = ['created', 'hbl_generated', 'booked', 'confirmed', 'cancelled', 'completed'];
const IMPORT_STEPS = ['created', 'bl_generated', 'arrival_notice', 'invoice_generated', 'payment_received', 'd_o_generated'];
m('nvocc.service.job', 'Service Job', {
  name: '~char|Job ID', state: 'sel:created,hbl_generated=HBL Generated,bl_generated=BL Generated,booked,confirmed,arrival_notice=Arrival Notice,invoice_generated=Invoice Generated,payment_received=Payment Received,request_for_do=Request for D/O,d_o_generated=D/O Generated,generate_weboc=WeBOC Generated,custom_files_generated=Custom Files Generated,cancelled,completed@created',
  direction: '~sel:export,import|Direction',
  shipment_date: 'date!|Job Date@today', shipment_type_id: 'm2o:shipment.type!', cargo_type_id: 'm2o:cargo.type!', transport_mode_id: 'm2o:transport.mode!',
  service_mode_id: 'm2o:freight.service.mode', job_type_id: 'm2o:shipment.job.type|Job Type', packaging_mode: 'sel:container,package@container',
  part_shipment_type: 'sel:primary_part_shipment=Primary,secondary_part_shipment=Secondary|Part Shipment', is_sea_part_bl: 'bool|Is Part BL?',
  primary_shipment_id: 'm2o:nvocc.service.job|Primary Shipment', secondary_shipment_id: 'm2o:nvocc.service.job|Secondary Shipment',
  console_id: 'char|Console ID', empty_depot_id: 'm2o:freight.warehouse.depot', pre_booking_id: 'm2o:nvocc.pre.booking|Pre Booking', cro_no: 'char|CRO No',
  customer_id: 'm2o:res.partner|Customer', principal_id: 'm2o:res.partner|Principal', company_id: 'm2o:res.company', customer_reference_number: 'char|Customer Reference #',
  payment_terms: 'sel:ppx=Prepaid (PPX),ccx=Collect (CCX)', job_manifest_id: 'm2o:nvocc.manifest|Manifest', inco_term_id: 'm2o:account.incoterms|Incoterms',
  tag_ids: 'm2m:freight.shipment.tag|Tags', user_id: 'm2o:res.users!|Responsible', team_id: 'm2o:sale.team|Sales Team', sale_agent_id: 'm2o:res.users|Sales Agent',
  parent_id: 'm2o:nvocc.master.service.job|Master Job', index_number: 'char|Index No', index_type: 'sel:General,Hazardous,TransShipment,Afghan Transit,Courier-ICG,Diplomatic,Epz,Foreign TP,Government,Inter Port/Via Port,Iron & Steel,Other,Personal / UAB,Postal-IMO,Uzbek Transit,Vehicle Baggage',
  mbl_number: 'char|Master BL No', hbl_number: 'char|House BL No', container_ownership: 'sel:soc=SOC,coc=COC',
  ...wv, auto_update_weight_volume: 'bool|Auto Update Weight & Volume@true', teu_total: '~int|TEUs',
  vessel_id: 'm2o:freight.vessel', voyage_id: 'm2o:freight.voyage|Voyage Number', shipping_line_id: 'm2o:freight.carrier|Shipping Line',
  etd_time: 'dt|ETD', eta_time: 'dt|ETA', atd_time: 'dt|ATD', ata_time: 'dt|ATA', sailing_date: 'date', vir_no: 'char|VIR No', vir_date: 'date|VIR Date',
  origin_un_location_id: 'm2o:freight.un.location|Origin', origin_port_un_location_id: 'm2o:freight.port|Origin Port', via_port_id: 'm2o:freight.port|Via Port',
  destination_un_location_id: 'm2o:freight.un.location|Destination', destination_port_un_location_id: 'm2o:freight.port|Destination Port',
  container_ids: 'o2m:nvocc.shipment.container/nvocc_service_job_id|Containers',
  on_board_place: 'm2o:freight.un.location', on_board_date: 'date', place_of_issue: 'm2o:freight.un.location', place_of_issue_date: 'date', place_of_receipt: 'char',
  form_e_number: 'char|Form E Number', form_e_date: 'date|Form E Date', marksn_number: 'text|Marks & Numbers', description: 'text|Description of Goods',
  type_of_bl: 'sel:other,multimodal', free_days: 'int', no_of_origin_copy: 'int|No of Original Copy@3', stamp_ids: 'o2m:nvocc.shipment.stamps/nvocc_service_job_id|Stamps',
  is_insured: 'bool', policy_number: 'char', policy_holder: 'char', issued_by: 'char', issued_date: 'date',
  goods_value_amount: 'money|Goods Value', goods_value_currency_id: 'm2o:res.currency', insurance_value_amount: 'money|Insurance Value', insurance_value_currency_id: 'm2o:res.currency',
  carrier_vessel_cut_off_datetime: 'dt|Vessel Cut-Off', container_gate_in_cut_off_date: 'dt|Gate-in Cut-off', vessel_berthing_date: 'dt', sob_date: 'dt|SOB Date',
  si_cut_off_date: 'dt|SI Cut-off', cy_cut_off_date: 'dt|CY Cut-off',
  routes_ids: 'o2m:nvocc.service.job.route/nvocc_service_job_id|Routing', event_ids: 'o2m:nvocc.service.job.event/nvocc_service_job_id|Milestones',
  terms_ids: 'o2m:nvocc.service.job.terms/nvocc_service_job_id|Terms & Conditions', document_ids: 'o2m:nvocc.service.job.document/nvocc_service_job_id|Documents',
  shipment_partner_ids: 'o2m:nvocc.job.partner/nvocc_service_job_id|Parties',
  boe_number: 'char|BOE Number', boe_date: 'date|BOE Date', ownership: 'sel:self,third_party', ownership_id: 'm2o:res.partner|Ownership Name',
  igm_number: 'char|IGM Number', igm_date: 'date|IGM Date', egm_number: 'char|EGM Number', egm_date: 'date|EGM Date',
  do_number: '~char|DO Number', do_date: 'date|DO Issue Date', do_validity: 'date|DO Validity', do_issue_by: 'char|DO Issued By',
  licence_no: 'char|Licence No.', is_empty_job: 'bool|Empty Job', is_hazardous: 'bool|Is HAZ', ...haz, haz_remark: 'text',
  is_weboc_generated: '~bool|WeBOC Generated', gate_pass_no: 'char',
  revenue_line_ids: 'o2m:nvocc.revenue.charge/nvocc_service_job_id|Revenue', cost_line_ids: 'o2m:nvocc.cost.charge/nvocc_service_job_id|Cost',
  principal_line_ids: 'o2m:nvocc.principal.charge/nvocc_service_job_id|Principal Charges', detention_line_ids: 'o2m:nvocc.detention.charge/nvocc_service_job_id|Detention Charges',
  estimated_revenue: '~money', estimated_cost: '~money', estimated_profit: '~money', received_revenue: '~money|Revenue Invoiced', paid_cost: '~money|Cost Billed',
  deposit_received: '~money', remarks: 'text',
}, {
  search: ['name', 'hbl_number', 'mbl_number', 'cro_no', 'customer_id'],
  list: ['name', 'cro_no', 'hbl_number', 'job_manifest_id', 'shipment_date', 'customer_id', 'vessel_id', 'voyage_id', 'origin_port_un_location_id', 'destination_port_un_location_id', 'teu_total'],
  statusbar: { field: 'direction', values: { export: EXPORT_STEPS, import: IMPORT_STEPS } },
  buttons: [
    { name: 'action_generate_hbl', label: 'Generate HBL', states: ['created'], primary: true },
    { name: 'action_booked', label: 'Mark Booked', states: ['hbl_generated'] },
    { name: 'action_confirm', label: 'Confirm', states: ['booked'] },
    { name: 'action_arrival_notice', label: 'Arrival Notice', states: ['bl_generated'], primary: true },
    { name: 'action_request_do', label: 'Request D/O Generate', states: ['invoice_generated', 'payment_received'] },
    { name: 'action_generate_do', label: 'D/O Generate', states: ['payment_received', 'request_for_do'], primary: true },
    { name: 'action_create_invoices', label: 'Create Invoices' },
    { name: 'action_create_bills', label: 'Create Vendor Bills' },
    { name: 'action_compute_detention', label: 'Compute Detention' },
    { name: 'action_change_status', label: 'Change Status', confirm: 'state' },
  ],
  smart: [
    { label: 'Invoices', model: 'account.move', field: 'nvocc_service_job_id', domain: [['move_type', 'in', ['out_invoice']]] },
    { label: 'Vendor Bills', model: 'account.move', field: 'nvocc_service_job_id', domain: [['move_type', 'in', ['in_invoice']]] },
    { label: 'Credit Notes', model: 'account.move', field: 'nvocc_service_job_id', domain: [['move_type', 'in', ['out_refund']]] },
    { label: 'Debit Notes', model: 'account.move', field: 'nvocc_service_job_id', domain: [['move_type', 'in', ['in_refund']]] },
    { label: 'CNTR Activity', model: 'container.activity', field: 'nvocc_service_job_id' },
    { label: 'MNR', model: 'maintenance.request', field: 'job_id' },
    { label: 'Deposit', model: 'security.deposit', field: 'service_job_id' },
  ],
  prints: [{ name: 'hbl', label: 'House BL' }, { name: 'arrival_notice', label: 'Arrival Notice' }, { name: 'delivery_order', label: 'Delivery Order' }, { name: 'job_profit', label: 'Job Profit Sheet' }],
  form: {
    sections: [
      { title: 'General Details', fields: ['shipment_date', 'shipment_type_id', 'cargo_type_id', 'part_shipment_type', 'primary_shipment_id', 'secondary_shipment_id', 'console_id', 'empty_depot_id', 'pre_booking_id', 'cro_no', 'job_type_id', 'transport_mode_id', 'service_mode_id', 'company_id', 'customer_id', 'principal_id', 'customer_reference_number', 'payment_terms', 'job_manifest_id', 'inco_term_id', 'tag_ids', 'user_id', 'team_id', 'sale_agent_id', 'parent_id', 'index_number', 'mbl_number', 'hbl_number', 'container_ownership'] },
      { title: 'Declared Weight & Volume', fields: ['auto_update_weight_volume', ...wvFields, 'teu_total'] },
      { title: 'Vessel Detail', fields: ['vessel_id', 'voyage_id', 'shipping_line_id', 'etd_time', 'atd_time', 'eta_time', 'ata_time', 'sailing_date', 'vir_no', 'vir_date'] },
      { title: 'Port Detail', fields: ['origin_un_location_id', 'origin_port_un_location_id', 'via_port_id', 'destination_un_location_id', 'destination_port_un_location_id'] },
      { title: 'Charges Summary', fields: ['estimated_revenue', 'estimated_cost', 'estimated_profit', 'received_revenue', 'paid_cost', 'deposit_received'] },
    ],
    tabs: [
      { title: 'Container Detail', fields: ['container_ids'] },
      { title: 'Revenue', fields: ['revenue_line_ids'] },
      { title: 'Cost', fields: ['cost_line_ids'] },
      { title: 'Principal Charges', fields: ['principal_line_ids'] },
      { title: 'Detention', fields: ['free_days', 'detention_line_ids'] },
      { title: 'Parties', fields: ['shipment_partner_ids'] },
      { title: 'BL Info', fields: ['on_board_place', 'on_board_date', 'place_of_issue', 'place_of_issue_date', 'place_of_receipt', 'form_e_number', 'form_e_date', 'type_of_bl', 'index_type', 'no_of_origin_copy', 'marksn_number', 'description', 'stamp_ids'] },
      { title: 'Insurance', fields: ['is_insured', 'policy_number', 'policy_holder', 'issued_by', 'issued_date', 'goods_value_amount', 'goods_value_currency_id', 'insurance_value_amount', 'insurance_value_currency_id'] },
      { title: 'Cut-Off Dates', fields: ['carrier_vessel_cut_off_datetime', 'container_gate_in_cut_off_date', 'vessel_berthing_date', 'sob_date', 'si_cut_off_date', 'cy_cut_off_date'] },
      { title: 'Routing', fields: ['routes_ids'] },
      { title: 'Milestones Tracking', fields: ['event_ids'] },
      { title: 'Documents', fields: ['document_ids'] },
      { title: 'T & C', fields: ['terms_ids'] },
      { title: 'Additional Information', fields: ['boe_number', 'boe_date', 'ownership', 'ownership_id', 'igm_number', 'igm_date', 'egm_number', 'egm_date', 'do_number', 'do_date', 'do_validity', 'do_issue_by', 'licence_no', 'is_empty_job', 'gate_pass_no', 'is_hazardous', 'haz_class_id', 'haz_sub_class_id', 'haz_un_number', 'haz_remark', 'is_weboc_generated', 'remarks'] },
    ],
  },
});

m('nvocc.shipment.container', 'Shipment Container', {
  nvocc_service_job_id: 'm2o:nvocc.service.job!', container_registry_id: 'm2o:container.registry|Container #', container_number: 'char|Container',
  container_type_id: 'm2o:freight.container.type|Size/Type', seal_number: 'char', customs_seal_number: 'char', soc: 'sel:Y,N!@N|SOC',
  no_of_teu: 'int|TEU', quantity: 'int|Packages', package_info: 'm2o:package.info|Package Type', is_empty_container: 'bool|Empty Container',
  weight_unit: 'float|Gross Weight', weight_unit_uom_id: 'm2o:uom.uom|Weight UoM', net_weight_unit: 'float|Net Weight', tare_weight: 'char',
  volume_unit: 'float|Volume', volume_unit_uom_id: 'm2o:uom.uom|Volume UoM', volumetric_weight: 'float',
  container_temperature: 'float|Temperature', vent: 'char|Ventilation', length: 'float', width: 'float', height: 'float', dimension_uom_id: 'm2o:uom.uom|Dimension UoM',
  over_length: 'float', over_width: 'float', over_height: 'float', is_under_deck_requested: 'bool',
  is_hazardous: 'bool|Is HAZ', ...haz, un_code: 'char|UN#', ems_number: 'char|EMS Number', flash_point: 'float', marine_pollutant: 'sel:yes,no',
  package_group: 'sel:pack_group_1=Packing Group I,pack_group_2=Packing Group II,pack_group_3=Packing Group III|Packing Group', emergency_remark: 'char',
  ntn_no: 'char|NTN No.', package_group_ids: 'o2m:nvocc.shipment.package/nvocc_shipment_container_id|Package Groups',
}, { rec: 'container_number', order: 'id', list: ['container_registry_id', 'container_number', 'container_type_id', 'seal_number', 'soc', 'quantity', 'package_info', 'weight_unit', 'volume_unit', 'is_hazardous'] });
m('nvocc.shipment.package', 'Shipment Package', {
  nvocc_shipment_container_id: 'm2o:nvocc.shipment.container!', commodity_id: 'm2o:freight.commodity', package_type_id: 'm2o:uom.uom|Package Type',
  quantity: 'int', weight_unit: 'float|Weight', weight_unit_uom_id: 'm2o:uom.uom', net_weight_unit: 'float|Net Weight', volume_unit: 'float|Volume', volume_unit_uom_id: 'm2o:uom.uom',
  length: 'float', width: 'float', height: 'float', description: 'text',
}, { rec: 'commodity_id', order: 'id', list: ['commodity_id', 'package_type_id', 'quantity', 'weight_unit', 'volume_unit', 'description'] });
m('nvocc.shipment.stamps', 'Shipment Stamp', {
  nvocc_service_job_id: 'm2o:nvocc.service.job', code: 'char', stamp_group: 'char', stamp_date: 'date', remarks: 'text',
}, { rec: 'code', order: 'id' });
m('nvocc.service.job.route', 'Route', {
  nvocc_service_job_id: 'm2o:nvocc.service.job', leg_number: 'int', route_type: 'sel:pickup,pre_carriage,main_carriage,on_carriage,delivery,transshipment,x-stuff=X-Stuff',
  name: 'char|Route Desc', from_location_id: 'm2o:freight.un.location!|From', to_location_id: 'm2o:freight.un.location!|To', transport_mode_id: 'm2o:transport.mode',
  carrier_id: 'm2o:freight.carrier', vessel_id: 'm2o:freight.vessel', voyage_number: 'char', etd_time: 'dt|ETD', eta_time: 'dt|ETA', atd_time: 'dt|ATD', ata_time: 'dt|ATA',
  container_registry_id: 'm2o:container.registry|Container No', transporter_name: 'char|Transporter', carrier_vehicle_number: 'char|Vehicle Number',
  carrier_driver_name: 'char|Driver Name', customs_seal_number: 'char|Seal No', obl_number: 'char|OBL Number', is_main_carriage: 'bool', remarks: 'text',
}, { order: 'leg_number, id', list: ['leg_number', 'route_type', 'from_location_id', 'to_location_id', 'transport_mode_id', 'carrier_id', 'vessel_id', 'voyage_number', 'etd_time', 'eta_time'] });
m('nvocc.service.job.event', 'Milestone', {
  nvocc_service_job_id: 'm2o:nvocc.service.job', event_type_id: 'm2o:freight.event.type!', location: 'char|Place',
  estimated_datetime: 'dt|EDT', actual_datetime: 'dt|ADT', public_visible: 'bool|Public Tracking Event', description: 'text',
}, { rec: 'event_type_id', order: 'estimated_datetime, id', list: ['event_type_id', 'location', 'estimated_datetime', 'actual_datetime', 'public_visible'] });
m('nvocc.service.job.terms', 'Job Terms', {
  nvocc_service_job_id: 'm2o:nvocc.service.job', document_type_id: 'm2o:freight.document.type!', terms_and_conditions: 'html',
}, { rec: 'document_type_id', order: 'id', list: ['document_type_id', 'terms_and_conditions'] });
m('nvocc.service.job.document', 'Job Document', {
  nvocc_service_job_id: 'm2o:nvocc.service.job', name: 'char!|Description', document_type_id: 'm2o:freight.document.type!', datetime: 'dt!|Date@now',
  document_file: 'bin|Document', document_file_name: 'char|File Name',
}, { order: 'id', list: ['name', 'document_type_id', 'datetime', 'document_file_name'] });

// ---------------- Charges (shared shape) ----------------
const charge = {
  nvocc_service_job_id: 'm2o:nvocc.service.job|Job', sequence: 'int@10', product_id: 'm2o:product.product!|Charge', charge_description: 'char!|Description',
  measurement_basis_id: 'm2o:freight.measurement.basis', container_type_id: 'm2o:freight.container.type|Size/Type', container_ids: 'm2m:container.registry|Containers',
  is_empty_container: 'bool|Empty', is_hazardous: 'bool|HAZ', charge_type: 'sel:ppx=Prepaid (PPX),ccx=Collect (CCX)|PP/CC',
  quantity: 'float!|No of Units@1', amount_currency_id: 'm2o:res.currency!|Currency', amount_rate: 'money|Rate per Unit', amount_conversion_rate: 'float!|Exchange Rate@1',
  total_currency_amount: '~money|Total (Currency)', total_amount: '~money|Total (Local)', discount_percentage: 'float|Discount (%)', discount_amount: '~money',
  total_amount_after_discount: '~money|Amount After Discount', commission_percentage: 'float|Commission (%)', commission_amount: '~money',
  tax_ids: 'm2m:account.tax|Taxes', property_account_id: 'm2o:account.account|Account', tariff_line_id: 'm2o:charges.tariff.line|Tariff',
  pre_booking_line_id: 'm2o:nvocc.pre.booking.line|Booking Line',
  status: '~sel:no=Not Invoiced,partial=Partially Invoiced,fully_invoiced=Fully Invoiced@no', invoiced_amount: '~money|Invoiced', amount_residual: '~money|Due To Invoice',
  remarks: 'text', company_id: 'm2o:res.company',
};
const chargeList = ['product_id', 'charge_description', 'partner_id', 'measurement_basis_id', 'container_type_id', 'quantity', 'amount_currency_id', 'amount_rate', 'amount_conversion_rate', 'total_amount', 'status'];
m('nvocc.revenue.charge', 'Revenue Charge', { ...charge, partner_id: 'm2o:res.partner!|Customer' }, { rec: 'charge_description', list: chargeList });
m('nvocc.cost.charge', 'Cost Charge', { ...charge, partner_id: 'm2o:res.partner!|Vendor' }, { rec: 'charge_description', list: chargeList });
m('nvocc.principal.charge', 'Principal Charge', {
  ...charge, partner_id: 'm2o:res.partner!|Principal', direction: 'sel:receivable,payable@payable|Payable/Receivable',
}, { rec: 'charge_description', list: [...chargeList.slice(0, 3), 'direction', ...chargeList.slice(3)] });
m('nvocc.detention.charge', 'Detention Charge', {
  ...charge, partner_id: 'm2o:res.partner!|Customer', charges_tariff_id: 'm2o:charges.tariff|Detention Tariff', container_registry_id: 'm2o:container.registry|Container',
  date_from: 'date|From Date', date_to: 'date|To Date', free_days: 'int', total_days: '~int', log_days: '~int|Chargeable Days', advance_detention: 'bool',
  slab_line_ids: 'o2m:nvocc.applied.slab.line/charge_id|Applied Slabs',
}, { rec: 'charge_description', list: ['product_id', 'partner_id', 'container_registry_id', 'container_type_id', 'date_from', 'date_to', 'free_days', 'log_days', 'amount_currency_id', 'total_amount', 'status'] });
m('nvocc.applied.slab.line', 'Applied Slab', {
  charge_id: 'm2o:nvocc.detention.charge', container_type_id: 'm2o:freight.container.type', from_days: 'int', to_days: 'int', days: 'int', rate: 'float', amount: 'float',
}, { rec: 'container_type_id', order: 'from_days, id', list: ['from_days', 'to_days', 'days', 'rate', 'amount'] });

// ---------------- Consolidation ----------------
m('nvocc.master.service.job', 'Consolidation', {
  name: '~char|Job ID', mbl_number: 'char|Master BL No', state: 'sel:draft,attached_bl=Attached BL,cancelled@draft', shipment_date: 'date!|Job Date@today',
  shipment_type_id: 'm2o:shipment.type!', cargo_type_id: 'm2o:cargo.type!', transport_mode_id: 'm2o:transport.mode!', service_mode_id: 'm2o:freight.service.mode',
  job_manifest_id: 'm2o:nvocc.manifest|Manifest', company_id: 'm2o:res.company', user_id: 'm2o:res.users!|Responsible',
  origin_un_location_id: 'm2o:freight.un.location|Origin', origin_port_un_location_id: 'm2o:freight.port|Origin Port',
  destination_un_location_id: 'm2o:freight.un.location|Destination', destination_port_un_location_id: 'm2o:freight.port|Destination Port',
  service_job_ids: 'o2m:nvocc.service.job/parent_id|Jobs',
}, {
  search: ['name', 'mbl_number'], list: ['name', 'mbl_number', 'shipment_date', 'service_mode_id', 'transport_mode_id', 'cargo_type_id', 'origin_port_un_location_id', 'destination_port_un_location_id'],
  buttons: [
    { name: 'action_attach_jobs', label: 'Attach Jobs', states: ['draft', 'attached_bl'], confirm: 'pick:nvocc.service.job:job_ids' },
    { name: 'action_detach_jobs', label: 'Detach Jobs', states: ['attached_bl'], confirm: 'pick:nvocc.service.job:job_ids' },
    { name: 'action_cancel', label: 'Cancel', states: ['draft', 'attached_bl'] },
  ],
  smart: [{ label: 'Jobs', model: 'nvocc.service.job', field: 'parent_id' }],
  form: {
    sections: [
      { title: 'General Details', fields: ['mbl_number', 'shipment_date', 'shipment_type_id', 'cargo_type_id', 'transport_mode_id', 'service_mode_id', 'job_manifest_id', 'company_id', 'user_id'] },
      { title: 'Port Detail', fields: ['origin_un_location_id', 'origin_port_un_location_id', 'destination_un_location_id', 'destination_port_un_location_id'] },
    ],
    tabs: [{ title: 'Jobs', fields: ['service_job_ids'] }],
  },
});

// ---------------- Manifest ----------------
m('nvocc.manifest', 'Manifest', {
  name: '~char|Tran #', status: 'sel:draft,confirmed,closed@draft|Status', shipment_type_id: 'm2o:shipment.type!', terminal_id: 'm2o:freight.port.terminal',
  book_no: 'char', starting_index: 'int|Starting Index #@1', amendment_date: 'date', oversea_agent_id: 'm2o:res.partner|Overseas Agent', manifest_ref: 'char|Manifest Ref #',
  guarantee_no: 'char', doc_received_at: 'date|Doc Rcvd From S/Line', principal_id: 'm2o:res.partner', pre_alert_date: 'date', operator_code: 'char',
  country_id: 'm2o:res.country!', company_id: 'm2o:res.company!', allowed_party_type_ids: 'm2m:res.partner.type|Party Types',
  vessel_id: 'm2o:freight.vessel!', voyage_id: 'm2o:freight.voyage!|Voyage #', shipping_line_id: 'm2o:freight.carrier|Shipping Line/Agent', captain_id: 'm2o:res.partner|Captain Name',
  igm_no: 'char|IGM No', igm_date: 'date|IGM Date', shad_no: 'char|SHAD No', vir_no: 'char|VIR No', arrival_date: 'date', ground_datetime: 'dt|Ground Date & Time', year: 'char',
  local_port_id: 'm2o:freight.port|Local Port', depot_id: 'm2o:freight.warehouse.depot|CFS / Depot Facility', last_port_call_id: 'm2o:freight.port!|Last Port of Call',
  local_custom: 'm2o:freight.custom.location|Local Custom', berth: 'char|Berth/Wharf/Term', remark: 'text|Remarks',
  total_hbl_count: '~int|Total HBL', total_mbl_count: '~int|Total MBL', total_container_count: '~int|Total Containers', total_20ft_count: '~int|Total 20ft', total_40ft_count: '~int|Total 40ft',
  service_job_ids: 'o2m:nvocc.service.job/job_manifest_id|Jobs',
}, {
  state: 'status', search: ['name', 'manifest_ref', 'igm_no'],
  list: ['name', 'shipment_type_id', 'vessel_id', 'voyage_id', 'shipping_line_id', 'principal_id', 'arrival_date', 'total_hbl_count', 'total_container_count', 'status'],
  buttons: [
    { name: 'action_attach_jobs', label: 'Attach Jobs', confirm: 'pick:nvocc.service.job:job_ids' },
    { name: 'action_detach_jobs', label: 'Detach Jobs', confirm: 'pick:nvocc.service.job:job_ids' },
    { name: 'action_update_index', label: 'Update Job Index' },
    { name: 'action_generate_weboc', label: 'Generate Weboc' },
    { name: 'action_confirm', label: 'Confirm', states: ['draft'], primary: true },
  ],
  smart: [{ label: 'Jobs', model: 'nvocc.service.job', field: 'job_manifest_id' }],
  prints: [{ name: 'freight_manifest', label: 'Freight Manifest' }, { name: 'freight_summary', label: 'Freight Summary' }, { name: 'freight_recap', label: 'Freight Recapitulation' }, { name: 'weboc_csv', label: 'Weboc CSV' }],
  form: {
    sections: [
      { title: 'General Details', fields: ['shipment_type_id', 'terminal_id', 'book_no', 'starting_index', 'amendment_date', 'oversea_agent_id', 'manifest_ref', 'guarantee_no', 'doc_received_at', 'principal_id', 'pre_alert_date', 'operator_code', 'country_id', 'company_id', 'allowed_party_type_ids'] },
      { title: 'Vessel Details', fields: ['vessel_id', 'voyage_id', 'shipping_line_id', 'captain_id', 'igm_no', 'igm_date', 'shad_no', 'vir_no', 'arrival_date', 'ground_datetime', 'year'] },
      { title: 'Port Details', fields: ['local_port_id', 'depot_id', 'last_port_call_id', 'local_custom', 'berth'] },
      { title: 'Totals', fields: ['total_hbl_count', 'total_mbl_count', 'total_container_count', 'total_20ft_count', 'total_40ft_count', 'remark'] },
    ],
    tabs: [{ title: 'Jobs', fields: ['service_job_ids'] }],
  },
});

// ---------------- Container activity ----------------
m('container.activity', 'Container Activity', {
  container_id: 'm2o:container.registry!|Container Number', container_type_id: '~m2o:freight.container.type|Size/Type', activity_id: 'm2o:container.activity.type!|Activity',
  nvocc_container_last_activity_id: '~m2o:container.activity.type|Previous Activity', date: 'date!|Activity Date@today',
  location_type_id: 'm2o:freight.location.type!|Current Location', location_id: 'm2o:freight.un.location|UN/LOCODE', depot_id: 'm2o:freight.warehouse.depot|Depot/Yard',
  container_status: 'sel:empty,laden!@empty', container_status_id: 'm2o:container.status', shipment_type_id: 'm2o:shipment.type|Current Stage',
  nvocc_service_job_id: 'm2o:nvocc.service.job|Service Job', pre_booking_id: 'm2o:nvocc.pre.booking', manifest_id: 'm2o:nvocc.manifest',
  vessel_id: 'm2o:freight.vessel', voyage_id: 'm2o:freight.voyage', transporter_id: 'm2o:res.partner|Transporter', principal_id: 'm2o:res.partner',
  is_newest_activity: '~bool|Latest', remark: 'text|Remarks',
}, {
  rec: 'container_id', order: 'date desc, id desc',
  list: ['container_id', 'container_type_id', 'activity_id', 'date', 'location_type_id', 'location_id', 'container_status', 'nvocc_service_job_id', 'vessel_id', 'voyage_id', 'is_newest_activity'],
  form: {
    sections: [
      { title: 'Container', fields: ['container_id', 'container_type_id', 'principal_id', 'container_status', 'container_status_id', 'shipment_type_id'] },
      { title: 'Location & Activity', fields: ['location_type_id', 'location_id', 'depot_id', 'activity_id', 'nvocc_container_last_activity_id', 'date'] },
      { title: 'Reference', fields: ['nvocc_service_job_id', 'pre_booking_id', 'manifest_id', 'vessel_id', 'voyage_id', 'transporter_id', 'remark'] },
    ],
  },
});

// ---------------- Tariff ----------------
m('charges.tariff', 'Charges Tariff', {
  name: 'char!|Tariff Name', state: 'sel:draft,approved,unapproved@draft|Status', tariff_type: 'sel:buy_tariff=Buy Tariff,sell_tariff=Sell Tariff!@sell_tariff',
  tariff_base: 'sel:normal,mrg=MRG,srr=SRR,other!@normal', operation_id: 'm2o:shipment.type|Operation', transport_mode_id: 'm2o:transport.mode!',
  shipping_line_id: 'm2o:freight.carrier', valid_from: 'date', valid_to: 'date', cargo_type_ids: 'm2m:cargo.type|Cargo Types', company_id: 'm2o:res.company',
  mty_move: 'bool|MTY Move', transhipment: 'bool', principal_id: 'm2o:res.partner', client_label: 'char', client_id: 'm2o:res.partner|Agent/Vendor', currency_id: 'm2o:res.currency!',
  origin_country_id: 'm2o:res.country', origin_id: 'm2o:freight.un.location|Origin', origin_port_id: 'm2o:freight.port',
  destination_country_id: 'm2o:res.country', destination_id: 'm2o:freight.un.location|Destination', destination_port_id: 'm2o:freight.port',
  charge_tariff_line_ids: 'o2m:charges.tariff.line/charge_tariff_id|Charges',
}, {
  list: ['name', 'tariff_type', 'transport_mode_id', 'cargo_type_ids', 'shipping_line_id', 'operation_id', 'valid_from', 'valid_to', 'state'],
  buttons: [{ name: 'action_approve', label: 'Approve', states: ['draft', 'unapproved'], primary: true }, { name: 'action_unapprove', label: 'UnApprove', states: ['approved'] }],
  form: {
    sections: [
      { fields: ['name', 'tariff_type', 'operation_id', 'transport_mode_id', 'shipping_line_id', 'valid_from', 'valid_to', 'tariff_base', 'cargo_type_ids', 'company_id', 'mty_move', 'transhipment', 'principal_id'] },
      { title: 'General', fields: ['client_label', 'client_id', 'currency_id'] },
      { title: 'Location', fields: ['origin_country_id', 'origin_id', 'origin_port_id', 'destination_country_id', 'destination_id', 'destination_port_id'] },
    ],
    tabs: [{ title: 'Charges', fields: ['charge_tariff_line_ids'] }],
  },
});
m('charges.tariff.line', 'Tariff Line', {
  charge_tariff_id: 'm2o:charges.tariff', charge_id: 'm2o:product.product!|Charge', measurement_basis_id: 'm2o:freight.measurement.basis|Measurement Type',
  container_type_ids: 'm2m:freight.container.type|Size Types', tariff_base: 'sel:normal,slab!@normal', shipment_rate: 'float|Rate',
  is_commission_on_tariff: 'bool|Apply Commission', commission_in_percentage: 'float|Commission (%)', slab_type: 'sel:manual,auto@manual',
  slab_line_ids: 'o2m:slab.line/slab_tariff_line_id|Slabs',
}, { rec: 'charge_id', order: 'id', list: ['charge_id', 'measurement_basis_id', 'container_type_ids', 'tariff_base', 'shipment_rate', 'commission_in_percentage'] });
m('slab.line', 'Tariff Slab', {
  slab_tariff_line_id: 'm2o:charges.tariff.line', container_type_id: 'm2o:freight.container.type|Size Type', from_days: 'int', to_days: 'int', rate: 'float',
  from_weight: 'float', to_weight: 'float', from_volume: 'float', to_volume: 'float', is_empty_container: 'bool|Empty', is_hazardous: 'bool|HAZ',
  commodity_id: 'm2o:freight.commodity', is_commission: 'bool|Commission', commission_based_on: 'sel:amount,percentage', commission_value: 'float',
}, { rec: 'container_type_id', order: 'from_days, id', list: ['container_type_id', 'from_days', 'to_days', 'rate', 'is_empty_container', 'is_hazardous'] });
m('auto.assign.charges', 'Charge Assignment', {
  name: '~char|Reference', state: 'sel:draft,done@draft', tariff_type: 'sel:buy_tariff=Buy Tariff,sell_tariff=Sell Tariff!@sell_tariff', shipment_type_id: 'm2o:shipment.type',
  vessel_id: 'm2o:freight.vessel', voyage_id: 'm2o:freight.voyage|Voyage Number', principal: 'bool|Applicable for Principal?',
  tariff_for: 'sel:all,specific@all|Tariff applied For', tariff_ids: 'm2m:charges.tariff|Tariffs', job_ids: 'm2m:nvocc.service.job|Jobs', result: '~text',
}, {
  list: ['name', 'tariff_type', 'shipment_type_id', 'vessel_id', 'voyage_id', 'state'],
  buttons: [{ name: 'action_load_jobs', label: 'Load Jobs', states: ['draft'] }, { name: 'action_assign', label: 'Assign Charges', states: ['draft'], primary: true }],
});

// ---------------- Sailing schedule ----------------
m('freight.schedule', 'Sailing Schedule', {
  name: '~char|Reference', shipment_type_ids: 'm2m:shipment.type', carrier_id: 'm2o:freight.carrier!', vessel_id: 'm2o:freight.vessel', voyage_number: 'char',
  voyage_id: 'm2o:freight.voyage', scac_number: 'char|SCAC', imo_number: 'char|IMO', service_name: 'char', transport_mode_id: 'm2o:transport.mode!',
  origin_port_id: 'm2o:freight.port!', destination_port_id: 'm2o:freight.port!', last_port_call_id: 'm2o:freight.port|Last Port of Call', next_port_call_id: 'm2o:freight.port|Next Port of Call',
  last_port_date: 'dt|Last Port Of Call Date', next_port_date: 'dt|Next Port Of Call Date', exchange_rate: 'float', transit_time: 'int|TT (In days)',
  si_cutoff: 'dt|SI Cut Off', sailing_date: 'date', vessel_cut_off: 'dt', vgm_cut_off: 'dt|VGM Cut Off',
  estimated_departure_date: 'dt|ETD', actual_departure_date: 'dt|ATD', estimated_arrival_date: 'dt|ETA', actual_arrival_date: 'dt|ATA',
  parent_id: 'm2o:freight.schedule|Parent Schedule', leg_ids: 'o2m:freight.schedule/parent_id|Legs', source: 'sel:manual@manual',
}, {
  order: 'sailing_date desc, id desc', search: ['name', 'voyage_number', 'service_name', 'vessel_id'],
  list: ['name', 'shipment_type_ids', 'vessel_id', 'voyage_number', 'carrier_id', 'service_name', 'sailing_date', 'origin_port_id', 'destination_port_id', 'estimated_departure_date', 'estimated_arrival_date'],
  form: {
    sections: [
      { title: 'Carrier & Route', fields: ['shipment_type_ids', 'carrier_id', 'transport_mode_id', 'voyage_number', 'voyage_id', 'vessel_id', 'scac_number', 'imo_number', 'service_name', 'origin_port_id', 'destination_port_id', 'last_port_call_id', 'next_port_call_id', 'exchange_rate', 'transit_time', 'si_cutoff', 'sailing_date', 'last_port_date', 'next_port_date'] },
      { title: 'Dates', fields: ['estimated_departure_date', 'actual_departure_date', 'estimated_arrival_date', 'actual_arrival_date', 'vessel_cut_off', 'vgm_cut_off'] },
    ],
    tabs: [{ title: 'Legs Details', fields: ['leg_ids'] }],
  },
});
