import { m } from '../meta.ts';

const active = { active: 'bool|Active@true' };

// EDI: map file columns/xpaths to job fields, then import
m('edi.template', 'EDI Template', {
  name: 'char!|Template Name', code: 'char!|Short Code', mode: 'sel:csv=CSV,json=JSON,xml=XML!@csv|Mode', model: 'char!|Target Model@nvocc.service.job',
  description: 'text', lines: 'o2m:edi.template.line/edi_template_id|Field Map', ...active,
}, { list: ['name', 'code', 'mode', 'model'] });
m('edi.template.line', 'EDI Template Line', {
  edi_template_id: 'm2o:edi.template', sequence: 'int@10', name: 'char!|Source Column / Path', field: 'char!|Target Field',
  search_field: 'char|Match Related By', value: 'char|Default Value', auto_create: 'bool|Create If Missing',
}, { order: 'sequence, id', list: ['sequence', 'name', 'field', 'search_field', 'value', 'auto_create'] });
m('edi.data.map.type', 'EDI Mapping Type', { name: 'char!|Map Type Name', model: 'char!|Model', field: 'char!|Field', ...active });
m('edi.data.mapping', 'EDI Data Mapping', { map_type_id: 'm2o:edi.data.map.type!', name: 'char!|External Value', res_id: 'int|Record ID', res_value: 'char|Record Value' }, { list: ['map_type_id', 'name', 'res_id', 'res_value'] });
m('nvocc.import.edi', 'Import EDI', {
  name: '~char|Reference', template_id: 'm2o:edi.template!|EDI Template', file: 'bin!|EDI File', filename: 'char',
  state: 'sel:draft,done,error@draft', job_ids: 'm2m:nvocc.service.job|Created Jobs', log: '~text',
}, { buttons: [{ name: 'action_import', label: 'Import', states: ['draft', 'error'], primary: true }] });
m('edi.discrepancy', 'EDI Discrepancy Data', {
  name: 'char!|Reference', import_id: 'm2o:nvocc.import.edi', job_id: 'm2o:nvocc.service.job', field: 'char', expected: 'char', found: 'char', note: 'text',
});

// Document generation templates
m('docx.template', 'Docx Report', {
  name: 'char!|Report Name', model: 'char!|Model', output_type: 'sel:pdf,docx,html!@html', docx_file: 'bin|Template File', filename: 'char',
  body_html: 'html|HTML Template', terms_and_conditions: 'html|Default Terms & Conditions', ...active,
}, { list: ['name', 'model', 'output_type'] });
m('stimulsoft.mrt.report', 'MRT Template', { name: 'char!', model: 'char', mrt_file: 'bin|MRT File', filename: 'char', json_spec_id: 'm2o:product.json.specification|JSON Spec', ...active });
m('product.json.specification', 'Product JSON Specification', {
  name: 'char!|Specification Name', json_type: 'sel:general,document!@general', model: 'char!|Model', description: 'text|Summary',
  property_ids: 'o2m:product.json.specification.property/specification_id|Properties',
});
m('product.json.specification.property', 'JSON Spec Property', {
  specification_id: 'm2o:product.json.specification!', name: 'char!|Property Name', property_type: 'sel:field,prop!@field', field: 'char|Field Path',
  is_required: 'bool', description: 'text|Help',
}, { order: 'id', list: ['name', 'property_type', 'field', 'is_required'] });
m('document.product', 'Document Product', { name: 'char!', freight_product_id: 'm2o:freight.product', document_type_id: 'm2o:freight.document.type', template_id: 'm2o:docx.template', ...active });
