import { m } from '../meta.ts';

m('maintenance.team', 'Maintenance Team', {
  name: 'char!|Team Name', user_id: 'm2o:res.users!|Responsible', member_ids: 'm2m:res.users|Team Members', company_id: 'm2o:res.company!',
}, { order: 'name' });
m('maintenance.work.center', 'Work Center', { name: 'char!', code: 'char!', company_id: 'm2o:res.company' }, { order: 'name' });
m('maintenance.request.type', 'Request Type', {
  name: 'char!', sequence: 'int@10', checklist_ids: 'o2m:maintenance.request.checklist/request_type_id|Check List',
});
m('maintenance.request.checklist', 'Check List', {
  request_type_id: 'm2o:maintenance.request.type!', name: 'char!', category: 'sel:interior,exterior!@exterior', description: 'text', sequence: 'int@10',
}, { list: ['request_type_id', 'name', 'category', 'sequence'] });
m('maintenance.request', 'Maintenance Request', {
  request_number: '~char|Request #', name: 'char!|Subject', state: 'sel:draft=New,in_progress=In Progress,done=Submitted@draft|Status',
  container_id: 'm2o:container.registry!|Container', principal_id: '~m2o:res.partner|Principal', job_id: 'm2o:nvocc.service.job|Job',
  request_user_id: 'm2o:res.users!|Requested By', request_type_id: 'm2o:maintenance.request.type!', request_date: 'date!@today',
  team_id: 'm2o:maintenance.team!', user_id: 'm2o:res.users!|Responsible', company_id: 'm2o:res.company!', priority: 'sel:0=Normal,1=Low,2=High,3=Very High!@0',
  description: 'html', damage_count: '~int',
  check_line_ids: 'o2m:maintenance.request.checklist.result/request_id|Inspection Checklist',
  repair_request_ids: 'o2m:maintenance.repair.request/request_id|Repair Requests',
}, {
  rec: 'request_number', search: ['request_number', 'name'],
  list: ['request_number', 'name', 'container_id', 'request_user_id', 'team_id', 'user_id', 'request_date', 'state'],
  buttons: [
    { name: 'action_start', label: 'Start', states: ['draft'], primary: true },
    { name: 'action_load_checklist', label: 'Load Checklist', states: ['draft', 'in_progress'] },
    { name: 'action_create_repair', label: 'Create Repair Request', states: ['in_progress'] },
    { name: 'action_submit', label: 'Submit', states: ['in_progress'], primary: true },
  ],
  smart: [{ label: 'Repair Request', model: 'maintenance.repair.request', field: 'request_id' }],
  form: {
    sections: [{ fields: ['name', 'container_id', 'principal_id', 'job_id', 'request_user_id', 'request_type_id', 'request_date', 'team_id', 'user_id', 'company_id', 'priority', 'damage_count'] }],
    tabs: [{ title: 'Inspection Checklist', fields: ['check_line_ids'] }, { title: 'Description', fields: ['description'] }, { title: 'Repair Requests', fields: ['repair_request_ids'] }],
  },
});
m('maintenance.request.checklist.result', 'Checklist Result', {
  request_id: 'm2o:maintenance.request!', checklist_id: 'm2o:maintenance.request.checklist!|Check', category: 'sel:interior,exterior', is_ok: 'bool|OK',
  is_not_ok: 'bool|Damaged', remarks: 'text', inspection_file: 'bin|Document/Photo', filename: 'char',
}, { rec: 'checklist_id', order: 'id', list: ['checklist_id', 'category', 'is_ok', 'is_not_ok', 'remarks', 'inspection_file'] });

m('maintenance.repair.activity', 'Repair Activity', { name: 'char!|Activity Name', product_id: 'm2o:product.product|Charge', description: 'text' }, { order: 'name' });
m('maintenance.repair.request', 'Repair Request', {
  repair_request_number: '~char|Repair Request #', name: 'char!|Subject',
  state: 'sel:draft,to_approve=To Approve,approved,in_progress=In Progress,rejected,repaired,done,cancelled@draft|Status',
  request_id: 'm2o:maintenance.request!|Maintenance Request', principal_id: 'm2o:res.partner|Principal', user_id: 'm2o:res.users!|Responsible',
  request_user_id: 'm2o:res.users!|Requested By', scheduled_date: 'date!@today', approved_date: '~date', company_id: 'm2o:res.company!', currency_id: 'm2o:res.currency!',
  reject_reason: 'text', remarks: 'text', total_cost: '~money', repair_job_ids: 'o2m:maintenance.repair.request.job/repair_request_id|Repair Jobs',
}, {
  rec: 'repair_request_number', search: ['repair_request_number', 'name'],
  list: ['repair_request_number', 'name', 'user_id', 'scheduled_date', 'request_user_id', 'request_id', 'principal_id', 'total_cost', 'state'],
  statusbar: ['draft', 'to_approve', 'approved', 'in_progress', 'repaired', 'done'],
  buttons: [
    { name: 'action_send_approval', label: 'Send For Approval', states: ['draft'], primary: true },
    { name: 'action_approve', label: 'Approve', states: ['to_approve'], primary: true }, { name: 'action_reject', label: 'Reject', states: ['to_approve'] },
    { name: 'action_start', label: 'Start Repair', states: ['approved'] }, { name: 'action_repaired', label: 'Mark Repaired', states: ['in_progress'] },
    { name: 'action_done', label: 'Mark As Done', states: ['repaired'], primary: true }, { name: 'action_cancel', label: 'Cancel', states: ['draft', 'in_progress', 'rejected'] },
  ],
  prints: [{ name: 'repair_estimate', label: 'Repair Estimate' }],
  form: {
    sections: [{ fields: ['name', 'user_id', 'request_user_id', 'request_id', 'principal_id', 'scheduled_date', 'approved_date', 'company_id', 'currency_id', 'total_cost'] }],
    tabs: [{ title: 'Repair Job', fields: ['repair_job_ids'] }, { title: 'Remarks', fields: ['remarks', 'reject_reason'] }],
  },
});
m('maintenance.repair.request.job', 'Repair Job', {
  repair_request_id: 'm2o:maintenance.repair.request', repair_job_number: '~char|Job #', repair_activity_id: 'm2o:maintenance.repair.activity!|Activity',
  description: 'char', partner_id: 'm2o:res.partner|Vendor', quantity: 'float!@1', price_unit: 'money|Unit Price', price_subtotal: '~money|Subtotal',
  currency_id: 'm2o:res.currency', state: 'sel:draft,in_progress,done,stuck@draft|Status',
}, { rec: 'repair_job_number', order: 'id', list: ['repair_job_number', 'repair_activity_id', 'description', 'partner_id', 'quantity', 'price_unit', 'price_subtotal', 'state'] });
