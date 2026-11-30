import { m } from '../meta.ts';

const active = { active: 'bool|Active@true' };
const codeName = { name: 'char!', code: 'char!', description: 'text', sequence: 'int@10', ...active };

m('transport.mode', 'Transport Mode', {
  ...codeName, mode_type: 'sel:sea,land,air', allowed_route_mode_ids: 'm2m:transport.mode|Allowed For Route',
}, { search: ['name', 'code'], list: ['code', 'name', 'mode_type'] });
m('shipment.type', 'Shipment Type', { ...codeName, is_courier_shipment: 'bool' }, { search: ['name', 'code'], list: ['code', 'name'] });
m('cargo.type', 'Cargo Type', {
  ...codeName, transport_mode_id: 'm2o:transport.mode!', is_courier_shipment: 'bool', is_package_group: 'bool',
}, { search: ['name', 'code'], list: ['code', 'name', 'transport_mode_id', 'is_package_group'] });
m('consolidation.type', 'Consolidation Type', codeName, { search: ['name', 'code'], list: ['code', 'name'] });
m('freight.service.mode', 'Service Mode', { ...codeName, have_main_carriage: 'bool' }, { search: ['name', 'code'], list: ['code', 'name', 'have_main_carriage'] });
m('container.service.mode', 'Container Service Mode', { ...codeName, have_main_carriage: 'bool' }, { search: ['name', 'code'], list: ['code', 'name'] });
m('shipment.job.type', 'Shipment Job Type', { name: 'char!', code: 'char!' }, { order: 'name', list: ['code', 'name'] });
m('freight.event.type', 'Event Type', {
  name: 'char!|Event Name', code: 'char!|Event Code', description: 'text', public_visible: 'bool', sequence: 'int@10',
}, { list: ['code', 'name', 'public_visible'] });
m('freight.shipment.tag', 'Shipment Tag', { name: 'char!', color: 'int', ...active }, { order: 'name' });
m('freight.adjustment.ratio.type', 'Adjustment Ratio Type', { name: 'char!', is_package_group: 'bool' }, { order: 'name' });
m('freight.measurement.basis', 'Measurement Basis', {
  name: 'char!', package_group: 'sel:all,package,container@all', transport_mode_ids: 'm2m:transport.mode', sequence: 'int@10', ...active,
}, { list: ['name', 'package_group'] });
m('charge.type.tag', 'Charge Type Tag', { name: 'char!', description: 'char', ...active }, { order: 'name' });
m('change.reason', 'Status Change Reason', { name: 'char!|Reason', ...active }, { order: 'name' });
m('shipment.change.reason', 'Shipment Change Reason', { name: 'char!|Reason', ...active }, { order: 'name' });
m('shipment.status', 'Shipment Status', { name: 'char!', sequence: 'int@10', ...active });
m('job.stage', 'Job Stage', { name: 'char!', sequence: 'int@10', fold: 'bool|Folded in Kanban', ...active });

m('freight.un.location', 'UN/LOCODE Location', {
  name: 'char!|Location Name', loc_code: 'char!|UN/LOCODE', country_id: 'm2o:res.country', country_state_id: 'm2o:res.country.state|State',
  sub_division: 'char', iata_code: 'char', coordinates: 'char', tz: 'char|Time Zone',
  has_seaport: 'bool', has_airport: 'bool', has_rail: 'bool', has_road: 'bool', has_post: 'bool', has_customs: 'bool',
  has_terminal: 'bool', has_store: 'bool', has_unload: 'bool', has_discharge: 'bool', has_outport: 'bool',
  sea_port_name: 'char', air_port_name: 'char', port_name: 'char', ...active,
}, { order: 'loc_code', search: ['loc_code', 'name'], rec: 'loc_code', list: ['loc_code', 'name', 'country_id', 'has_seaport', 'has_airport', 'iata_code'] });

m('freight.port', 'Port', {
  name: 'char!|Port Name', code: 'char!', country_id: 'm2o:res.country!', transport_mode_id: 'm2o:transport.mode!',
  un_location_id: 'm2o:freight.un.location|UN/LOCODE', coordinates: 'char', phone: 'char', website: 'char|Web', ...active,
}, { order: 'code', search: ['code', 'name'], list: ['code', 'name', 'country_id', 'transport_mode_id'] });
m('freight.port.terminal', 'Terminal', {
  name: 'char!|Facility Name', terminal_code: 'char!', port_id: 'm2o:freight.port', un_locode: 'char|UN/LOCODE', alt_un_locode: 'char|Alternative UN/LOCODE',
  company_name: 'char', address: 'char', latitude: 'float', longitude: 'float', website: 'char|Contact/Website',
}, { order: 'name', search: ['name', 'terminal_code'], list: ['terminal_code', 'name', 'port_id', 'company_name'] });
m('freight.custom.location', 'Custom Location', {
  name: 'char!|Custom Location', country_id: 'm2o:res.country', state_id: 'm2o:res.country.state', city_id: 'm2o:res.city',
}, { order: 'name' });
m('freight.location.type', 'Location Type', { name: 'char!', code: 'char', ...active }, { order: 'name' });
m('freight.warehouse.depot', 'Warehouse/Depot', {
  depot_name: 'char!|Name', depot_code: 'char!|Code', depot_name_local: 'char|Name (Local)', wd_type: 'sel:depot,warehouse,yard!|Type',
  freight_port_id: 'm2o:freight.port|Port Name', operator: 'char', pic: 'char|PIC', nation: 'char', door: 'int', is_external_yard: 'bool',
  partner_id: 'm2o:res.partner|Related Partner', additional_details: 'text',
}, { rec: 'depot_name', order: 'depot_name', search: ['depot_name', 'depot_code'], list: ['depot_code', 'depot_name', 'wd_type', 'freight_port_id', 'operator'] });

m('freight.carrier', 'Carrier', {
  name: 'char!', transport_mode_id: 'm2o:transport.mode!', identifier: 'char|Carrier Identifier', scac_code: 'char|SCAC Code',
  iata_code: 'char', airline_prefix: 'char', is_sea_carrier: 'bool|Sea Carrier', is_air_carrier: 'bool|Air Carrier', is_road_carrier: 'bool|Road Carrier',
  partner_id: 'm2o:res.partner|Related Organization', contact_name: 'char|Carrier Contact Person', email: 'char', logo: 'bin', description: 'text',
  carrier_agent_ids: 'o2m:freight.carrier.agent/carrier_id|Carrier Agents', ...active,
}, { order: 'name', search: ['name', 'scac_code'], list: ['name', 'scac_code', 'transport_mode_id', 'is_sea_carrier', 'is_air_carrier'] });
m('freight.carrier.agent', 'Carrier Agent', {
  carrier_id: 'm2o:freight.carrier!', partner_id: 'm2o:res.partner!|Agent', port_id: 'm2o:freight.port', country_id: 'm2o:res.country', email: 'char', phone: 'char',
}, { rec: 'partner_id', list: ['carrier_id', 'partner_id', 'port_id', 'country_id'] });

m('freight.vessel.category', 'Vessel Category', { name: 'char!|Category Name', description: 'text', ...active }, { order: 'name' });
m('freight.vessel', 'Vessel', {
  name: 'char!|Vessel Name', code: 'char!', carrier_id: 'm2o:freight.carrier!', imo_number: 'char|IMO Number', mmsi_number: 'char|MMSI Number',
  category_id: 'm2o:freight.vessel.category|Vessel Type', country_id: 'm2o:res.country', flag: 'char!',
  voyage_number_ids: 'o2m:freight.voyage/vessel_id|Voyage Numbers',
}, { order: 'name', search: ['name', 'code', 'imo_number'], list: ['code', 'name', 'imo_number', 'mmsi_number', 'flag'],
  form: { sections: [{ fields: ['name', 'code', 'carrier_id', 'imo_number', 'mmsi_number', 'category_id', 'country_id', 'flag'] }], tabs: [{ title: 'Voyages', fields: ['voyage_number_ids'] }] } });
m('freight.voyage', 'Voyage', {
  name: 'char!|Voyage No', vessel_id: 'm2o:freight.vessel!', shipment_type_ids: 'm2m:shipment.type',
  eta: 'dt|ETA', etd: 'dt|ETD', ata: 'dt|ATA', atd: 'dt|ATD',
}, { list: ['name', 'vessel_id', 'shipment_type_ids', 'etd', 'eta'] });

m('freight.commodity', 'Commodity', {
  name: 'char!', code: 'char!', hs_code_id: 'm2o:harmonized.system.code|HS Code', hazardous: 'bool|Is HAZ', description: 'text',
}, { order: 'name', search: ['name', 'code'], list: ['code', 'name', 'hs_code_id', 'hazardous'] });
m('harmonized.system.code', 'HS Code', {
  name: 'char!', code: 'char', code_range: 'char', parent_id: 'm2o:harmonized.system.code', country_id: 'm2o:res.country|For Country',
  description: 'text', child_ids: 'o2m:harmonized.system.code/parent_id|Sub Codes',
}, { order: 'code', search: ['code', 'name'], list: ['code', 'name', 'parent_id', 'country_id'] });

m('freight.container.category', 'Container Category', {
  name: 'char!|Category Name', is_refrigerated: 'bool', is_oog_container: 'bool|Is OOG Container', description: 'text', ...active,
}, { order: 'name' });
m('freight.container.group', 'Container ISO Group', { name: 'char!|Code', description: 'text' }, { order: 'name' });
m('freight.container.iso.code', 'Container ISO Code', {
  name: 'char!|Code', container_group_id: 'm2o:freight.container.group|Container ISO Group', length: 'float', height: 'float', description: 'text',
}, { order: 'name', list: ['name', 'container_group_id', 'length', 'height', 'description'] });
m('freight.container.type', 'Container Type', {
  name: 'char!|Description', code: 'char!', category_id: 'm2o:freight.container.category|Container Category',
  container_code_id: 'm2o:freight.container.iso.code|Container ISO Code', total_teu: 'int|TEU@1', iata_class: 'char',
  tare_weight: 'float', net_weight: 'float', max_gross_weight: 'float', max_cargo_weight: 'float', cubic_capacity: 'float',
  weight_uom_id: 'm2o:uom.uom|Weight Unit', inner_length: 'float', inner_breadth: 'float', inner_height: 'float',
  outer_length: 'float', outer_breadth: 'float', outer_height: 'float', dimension_uom_id: 'm2o:uom.uom|Measurement Unit', ...active,
}, { order: 'code', search: ['code', 'name'], rec: 'code', list: ['code', 'name', 'category_id', 'container_code_id', 'total_teu'] });
m('freight.container.type.size', 'Container Size', { name: 'char!|Container Size', container_type_ids: 'm2m:freight.container.type', ...active }, { order: 'name' });
m('container.status', 'Container Status', { name: 'char!|Status' }, { order: 'name' });
m('container.activity.type', 'Container Activity Type', {
  name: 'char!|Activity Description', code: 'char!', sys_activity_code: 'char!|System Code', status: 'sel:full,empty',
  un_location_id: 'm2o:freight.un.location|Location', is_default_activity: 'bool|Default Activity', is_last_activity: 'bool|Last Activity',
  remarks: 'text', sequence: 'int@10',
}, { search: ['code', 'name'], list: ['code', 'name', 'sys_activity_code', 'status', 'is_default_activity', 'is_last_activity'] });
m('container.registry', 'Container', {
  name: 'char!|Container Number', container_type_id: 'm2o:freight.container.type!|Size/Type', principal_id: 'm2o:res.partner!|Principal Associated',
  yom: 'int|Year of Manufacturing', weight_limit: 'int', weight_uom_id: 'm2o:uom.uom', remark: 'text|Remarks',
  last_activity_id: '~m2o:container.activity.type|Last Activity', last_activity_date: '~date', current_location_id: '~m2o:freight.un.location|Current Location',
  container_status: '~sel:empty,laden|Status',
}, { order: 'name', list: ['name', 'container_type_id', 'principal_id', 'yom', 'weight_limit', 'last_activity_id', 'last_activity_date'] });

m('haz.sub.class.code', 'HAZ Class', { name: 'char!|Class', description: 'text' }, { order: 'name' });
m('haz.sub.class', 'HAZ Sub Class', { name: 'char!', haz_class_id: 'm2o:haz.sub.class.code!|HAZ Class' }, { order: 'name' });
m('package.info', 'Package Info', {
  name: 'char!|Code', type: 'char!', material: 'char!', material_code: 'char', category: 'char', kind: 'int',
}, { order: 'name', list: ['name', 'type', 'material', 'material_code', 'category'] });

m('freight.document.type', 'Document Type', {
  name: 'char!|Document Type', model: 'char|Related Model', document_mode: 'sel:in,out!@out', report_template_id: 'm2o:docx.template|Document Report',
  sequence: 'int@10', ...active,
}, { list: ['name', 'model', 'document_mode', 'report_template_id'] });
m('freight.product', 'Freight Product', {
  name: 'char!|Freight Product', product_type: 'sel:general,document!@general', model: 'char|Model', match_domain: 'text|Shipment Matching Rule', description: 'text',
}, { order: 'name' });
