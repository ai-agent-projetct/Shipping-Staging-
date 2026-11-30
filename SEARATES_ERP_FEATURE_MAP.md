# SearatesERP – Agency (Unifeeder staging): Feature Map

Captured 2026-11-19 from `unifeeder-shipping-staging.searates.tech` (read-only, via the logged-in Chrome session).

## Platform

- **Odoo 15.0 Community** (`server_version 15.0-20240910`), left-pane web theme.
- 118 installed modules: 43 Odoo core, 75 third-party (SeaRates / ICS proprietary + OCA open source).
- The account in use has admin rights (Apps, Settings, Users, Groups are all visible).

### Third-party modules by family

| Family | Modules | Source |
|---|---|---|
| Freight core | `freight_base`, `freight_base_json_data`, `freight_base_security`, `freight_report_layout`, `fm_*` (container_activity, operation_reports, sailing_schedule, schedule, account_conversion_rate) | SeaRates, proprietary |
| NVOCC agency | `nvocc_management`, `nvocc_pre_booking`, `nvocc_pre_booking_approval`, `nvocc_pre_booking_sailing_schedule`, `nvocc_manifest`, `nvocc_part_shipment`, `nvocc_charges_management`, `nvocc_tariff_management`, `nvocc_exchange_rates`, `nvocc_job_reports`, `nvocc_security_deposit`, `nvocc_party_type_validation`, `nvocc_maintenance_repair`, `nvocc_mnr_agency`, `nvocc_weboc_pkr_format` | SeaRates, proprietary |
| Client customisation | `unifeeder_00071_*` (ics_account, ics_account_reports_custom, nvocc_charges_management, nvocc_management, nvocc_pre_booking) | SeaRates, proprietary |
| Accounting extensions | `ics_account*` (credit_limit, deferred_revenue_expense, pdc, withholding_tax, reconciliation_widget_extended, security_deposit, fixed_assets_management, coa_auto_sequence, reports) | ICS, proprietary |
| EDI / docs / reports | `edi_base`, `base_document_reports`, `base_document_reports_stimulsoft`, `ics_report_base*`, `report_xlsx`, `report_csv` | mixed |
| Platform / branding | `odoo_base*`, `odoo_branding*`, `odoo_web*`, `web_theme*`, `web_customization`, `ics_app_store`, `ics_instance_*`, `ics_datahub`, `ics_base_import`, `ics_mail*`, `searates_dbfile_download` | SeaRates / ICS |
| OCA (open source) | `account_fiscal_year`, `account_reconciliation_widget`, `account_statement_import_base`, `account_statement_import_txt_xlsx`, `base_currency_rate_update`, `web_domain_field`, `web_widget_dropdown_dynamic`, `multi_step_wizard`, `base_iso3166` | OCA, LGPL/AGPL |

## Menu tree (action id in brackets)

```
Discuss [116]
Booking
  Pre Booking [385]
  Reporting
    CRO Reports [516]
Operations
  Jobs
    Sea Export [371]
    Sea Import [370]
    Consolidation [372]
  Manifest [378]
  EDI
    Import EDI [373]
  Charge Assignment [405]  (server action)
  Tracking
    Container Activity [357]
  Reporting
    Freight Manifest Report [413]
    Operation Report [443]
    Principal SOA Report [446]
    Container Maintainance Report [508]
  Configuration
    Container lines [451]
    Job Stages [325]
    Shipment Status [326]
Maintenance
  Maintenance Requests [380]
  Configuration
    Maintenance Team [379]
    Work Centers [381]
    Request Type [382]
    Check List [383]
Repair
  Repair Request [406]
  Repair Jobs [407]
  Configuration
    Repair Activity [408]
Schedules
  Sailing Schedules [336]
Contacts
  Contacts [142]
  Principal [304]
  Configuration
    Contact Tags [61] · Contact Titles [57] · Industries [62]
    Localization: Countries [65] · Fed. States [67] · Country Group [66]
    Bank Accounts: Banks [63] · Bank Accounts [64]
Accounting
  Dashboard [256]
  Customers: Invoices [219] · Credit Notes [220] · Receipts [223] · Payments [196] · Products [245] · Customers [254]
  Vendors:   Bills [221] · Refunds [222] · Receipts [224] · Payments [197] · Products [246] · Vendors [255]
  Accounting
    Miscellaneous: Journal Entries [218]
    Journals: Sales [210] · Purchases [211] · Bank and Cash [212] · Miscellaneous [213]
    Ledgers: General Ledger [214] · Partner Ledger [215]
    Management: Deferred Expenses [341] · Deferred Revenue [340] · Assets [417] · Automatic Transfer [558]
    Security Deposit [356]
    Post Dated Cheque (PDC): PDC Payments [416]
    Principal SOA: Principal SOA Summary [521]
    Actions: Reconciliation [425] · Lock Dates [504] · Import Statement [419]
  Reporting
    Management: Invoice Analysis [248] · Product Margins [420] · Principal SOA Report [513]
    Finance Reports: Balance Sheet [348] · Profit & Loss [347] · Customer Due Report [496]
                     Invoices List: Vessel/Voyage wise [512] · Bank Ledger Report: Detailed [524] · Tax Report [517]
    Audit Reports: Tax Report [353] · General Ledger [571] · Customer Statement Of Account [412] · Trial Balance [493]
    Partner Reports: Partner Ledger [491] · Balance Confirmation Report [355] · Aged Payable [494] · Aged Receivable [495]
  Configuration
    Settings [252]
    Invoicing: Payment Terms [240] · Incoterms [260] · Invoice Terms & Condition [279]
    Banks: Add a Bank Account [243] · Banks [63] · Bank Accounts [64] · Reconciliation Models [237] · Cheque Book Master [520]
    Accounting: Chart of Accounts [229] · Taxes [238] · Journals [231] · Currencies [69] · Fiscal Positions [253]
                Journal Groups [232] · Account Group [277] · Fiscal Years [339] · Statement Sheet Mappings [421]
                Chart Of Account Sequence [414] · Opening Balance of Chart of Account [276]
    Payments: Payment Acquirers [269]
    Management: Product Categories [152] · Cash Roundings [249] · Deferred Revenue Models [342]
                Deferred Expense Models [343] · Asset Models [418] · Analytic Items [135]
    Analytic Accounting: Analytic Accounts [134] · Analytic Account Groups [131] · Analytic Tags [130] · Analytic Defaults Rules [263]
    Account Finance Reports [344]
Administration
  Manage
    Incoterm [260] · Carriers [296] · Carrier Agent [297] · HS Codes [285] · UN/LOCODE Locations [298]
    Commodity [299] · Custom Locations [305] · Charge Master [307] · Container Activity [323] · Languages [56]
    Container Category [286] · Container Type [289] · Party Type [313] · Status Change Reasons [386]
    Serial Number [318] · Ports [300] · Location Type [329] · Warehouse/Depot [315] · Terminals [324]
    Shipment Change Reason [369] · Container Registry [328] · Container Status [569]
    Email: Outgoing Mail Servers [16] · Incoming Mail Servers [144] · Email Templates [127]
    Localization: Countries [308] · Fed. States [309] · Country Group [310] · Cities [311]
    Vessels: Vessel [301] · Vessel Category [302]
  Companies & Users
    Companies [55] · Departments [333] · Users [72] · Groups [314] · Sales Team [570]
    Allow For Access: Menu Items [564] · Models [565] · Groups [562]
  Tariff
    Charges Tariff [358]
  Freight Masters
    Freight Product [283] · Unit of Measures [91] · Product JSON Specifications [330] · JSON Spec Importer [331]
    EDI: EDI Template [362] · EDI Mapping Type [364]
    Container ISO Group [287] · Container ISO Code [288] · Transport Modes [290] · Shipment Types [291]
    Cargo Types [292] · Consolidation Types [293] · Service Modes [294] · Container Service Modes [295]
    Event Types [306] · Document Types [312] · Adjustment Ratio Type [316] · Measurement Basis [317]
    Charge Type Tags [458] · Shipment Job Type [327] · Freight Shipment Tag [319]
    HAZ: HAZ Class [320] · HAZ Sub Class [321] · Package Info [322]
  Document Reports
    Document Product [361]
    MRT Documents: MRT Templates [359] · MRT JSON Spec [360]
    Docx Reports [140]
  Configurations
    EDI Discrepancy Data [365]
Apps: Main Apps [37] · Theme Store [39] · Third-Party Apps [38]
Settings: General Settings [92] · Users & Companies: Users [72] · Companies [55]
```

## Custom data models (73, excluding Odoo core `account.*`, `res.*`, `mail.*`, `ir.*`, `product.*`, `maintenance.*`)

**Transactional:** `nvocc.pre.booking`, `nvocc.service.job` (Sea Export / Import), `nvocc.master.service.job` (Consolidation), `nvocc.manifest`, `nvocc.shipment.container`, `nvocc.revenue.charge`, `container.activity`, `container.registry`, `charges.tariff`, `freight.schedule`, `security.deposit`, `pdc.payment`, `accounting.lock.dates`

**Freight masters:** `freight.port`, `freight.port.terminal`, `freight.un.location`, `freight.custom.location`, `freight.location.type`, `freight.warehouse.depot`, `freight.vessel`, `freight.vessel.category`, `freight.carrier`, `freight.commodity`, `harmonized.system.code`, `freight.product`, `freight.container.type`, `freight.container.category`, `freight.container.group`, `freight.container.iso.code`, `container.status`, `container.service.mode`, `container.activity.type`, `transport.mode`, `shipment.type`, `shipment.job.type`, `shipment.status`, `shipment.change.reason`, `change.reason`, `cargo.type`, `consolidation.type`, `freight.service.mode`, `freight.event.type`, `freight.document.type`, `freight.adjustment.ratio.type`, `freight.measurement.basis`, `freight.shipment.tag`, `charge.type.tag`, `haz.sub.class`, `haz.sub.class.code`, `package.info`, `job.stage`, `freight.sequence`, `sale.team`, `invoice.terms.template`

**EDI / documents:** `edi.template`, `edi.data.mapping`, `edi.data.map.type`, `nvocc.import.edi.wizard`, `docx.template`, `stimulsoft.mrt.report`, `json.spec.importer.wizard`

**Report wizards:** `wizard.cro.customer.summary.report`, `wizard.freight.manifest.job.report`, `wizard.operation.report`, `wizard.principal.soa.report`, `wizard.account.principal.soa.report`, `wizard.customer.due.report`, `wizard.bank.ledger.detail.report`, `wizard.tax.payment.report`, `wiz.balance.confirmation.report`, `invoice.list.outstanding.report`

**Platform:** `marketplace.store.app`, `fetchmail.server`

## Not yet captured

Field lists, form layouts, workflow states and buttons, and print formats for each transactional model. Capture these per module during the build, read-only.
