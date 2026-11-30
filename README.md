# Cargo ERP – Agency

NVOCC / shipping-agency ERP with feature parity to the SearatesERP Agency app (see `SEARATES_ERP_FEATURE_MAP.md`).
Original code — no Odoo, no SeaRates code or branding.

**Stack:** PostgreSQL 16 (portable, in `.pgdata`) · Node 24 + TypeScript + Fastify (`server/`) · React 19 + Vite + Tailwind 4 (`web/`).

## Run

```bash
npm install
npm run db:start          # Postgres on 127.0.0.1:5433
npm run seed              # first time only: masters, chart of accounts, admin user
npm run dev:server        # API  http://127.0.0.1:3001
npm run dev:web           # UI   http://localhost:5173
```

Login `admin`; the generated password is in `server/.env` (`ADMIN_PASSWORD`).

### Demo data

```bash
npm run fake                       # ~0.05 of the source app's volumes
npm run fake -- --scale 0.2        # more; --seed 7 for another repeatable set
```

`server/src/fake/generate.ts` creates fake data shaped like the source app. Names, numbers and amounts are all invented; no record is copied from the source.
- Record counts and status mixes come from `server/src/fake/profile.json`, which holds only numbers read from the source app.
- It creates customers, consignees, principals, vendors and clearing agents (with codes like `UFI-1`), carriers, vessels, voyages, a container fleet with valid ISO 6346 numbers, schedules and tariffs.
- It creates pre-bookings and import/export jobs with containers, parties and charges. Invoices, bills and payments are posted through the normal actions, dated like their job.
- It adds container movements, security deposits with refund requisitions and refunds, import manifests and a few calendar meetings.
- The run is additive: running it twice adds a second batch.

Document numbers take their year from the document date, e.g. `INV/2024/00082` and `SEA-I-FCL-2024-00037`. The counter does not reset each year.
Seed settings: `COMPANY_NAME`, `COMPANY_CURRENCY` (default `PKR`), `ADMIN_PASSWORD`.

## Test

```bash
npm test
```

The end-to-end suite runs against a throwaway `cargo_test` database. It covers:
- booking → CRO → approval → export job
- multi-currency invoices and bills, then posting
- partial and full payments, unposting a payment, credit notes
- trial balance and balance sheet both balance
- import detention calculated from slab tariffs
- manifest, WeBOC CSV, container tracking
- security deposits and PDC
- maintenance → repair
- role-based access

## How it is built

One model registry (`server/src/models/*.ts`, compact field DSL) drives four things:
- the DB schema (additive auto-migration on start)
- API validation
- smart buttons, the status bar and print menus
- the generic list and form screens in the UI

Business rules live in `server/src/logic/`, reports in `reports.ts`, and printable documents in `prints.ts`. The menu (`menu.ts`) mirrors the original app.

## Parity with the original

`server/src/models/parity.ts` and `server/src/logic/parity.ts` hold the details taken read-only from the source app's metadata:
- **Workflow buttons:** button visibility follows the original's exact rules.
- **Search:** each screen's Filters and Group By menus.
- **Print menu:** 38 documents.
- **Numbering:** the original sequence formats, e.g. CRO `2026-00001` and manifest `EXP-MH-00001/26`.
- **Fields:** about 90 visible fields that were missing.
- **Behaviour:** credit-limit blocking, the security deposit flow (confirm → transfer to bank → adjust → refund, which needs an approved requisition), activities, attachments, favorites, archive and duplicate.

`server/src/models/original-forms.txt` holds the source app's form layouts: field order per section and tab. `models/forms.ts` aligns the clone with them. It adds:
- Salesperson on Pre Booking, Doc Number and VIR Date on jobs, and editable units next to weights and volumes.
- Deposit and detention totals in the Job Summary.
- Company type, language and invoice warning on contacts. "Blocking Message" stops posting invoices for that contact.
- Detention and security-deposit adjustment tabs on invoices.
- Payment method and partner bank on payments, and Payment Details on SD refund requisitions.
- Journal and chart-of-account forms with the original's tabs.
- Calendar tags and reminders.

`server/src/models/original-views.txt` holds the source app's list columns (88 screens), field labels (494) and dropdown labels (34 fields). `apply-views.ts` applies them to the matching fields at startup.

**Roles:** the original's user roles are seeded.
- Sales: User: Own Documents Only / User: All Documents / Administrator.
- Invoicing: Auditor / Billing / Billing Administrator.
- Operations: Associate / Operation Manager / Administrator.
- Service Job Export and Service Job Import: User / Manager / Admin.
- Repair and Maintenance & Repair: User / Super Admin.
- Administration: Access Rights / Settings.
- Permissions: Allow D/O Generate, Consolidate User, Freight Approver Team, and the others.
- *Allow D/O Generate* and *Freight Approver Team* are enforced on D/O generation and on booking approval/rejection.

**Settings page:** the same apps and sections as the original (General Settings, Freight, Freight Schedule, Invoicing), with a search box and Save/Discard.

These settings change how the app behaves:
- Module switches (PDC, Security Deposit, Deferred, Assets, Analytic, Analytic Tags, Receipts, Margin Analysis) show or hide their menus.
- Invoice date can follow the sailing or arrival date.
- Each shipment type can have its own default invoice journal.
- Default Terms & Conditions are copied onto new invoices.
- Credit limit warns or blocks.
- Upload size limit for documents and attachments.
- Lock date.
- Units of measure and default accounts.

Settings marked *"not used by any workflow in this build yet"* are saved but have no effect yet.

**User form:** the same tabs as the original (Access Rights / Preferences / Account Security).
- Access Rights has one dropdown per application, Extra Rights checkboxes, Allowed Companies, Department and Manager/Document Approver.
- Preferences holds Language, Timezone, Notification and Email Signature.
- Account Security has a write-only New Password field.
- Login records Latest authentication and sets the status to Confirmed.

**Screens matched to the source app's screenshots** (`server/src/models/screens.ts`, `server/src/logic/screens.ts`):
- Pre Booking: number `PB-SEA-EXP-FCL/2026/04141`, with CRO No and Gate Pass No `2026-04141` set at creation. New bookings default to Liner Agency/NVOCC, SEA, EXP, FCL and a 30-day expiry. Sections follow the original order. Vessel Details is a schedule table. Container Details has the template download, Upload Containers and Update Commodity buttons. Charges has Fetch Buy/Sell Tariff and Detach All Charges. Cost shows red and revenue green.
- Service Job: title row with Job ID, MBL, House BL and CRO. General Details is in three columns, followed by the original's tabs. Container Detail has Upload Containers, Update Commodity, Delete All Packages and Send Request For Repair. A Job Summary card (receivable/payable × expected/invoiced/due) sits under the form. Invoice/bill/detention actions moved to the Action menu. Smart buttons show the first seven, the rest under More.
- Maintenance Request: Subjects and # title, Interior and Exterior Inspection tables, priority stars, default team and requester. Repair Request has a Total Cost tab and Principal Preview.
- Masters display as `[CODE] Name`. Partners get a code from their initials (e.g. `AE-1`) and display as `AE-1: Acme Exports`.
- Money shows the currency symbol (`0.00 Rs.`).
- Chatter: Send message (notifies followers), Log note, Schedule activity, attachments, Follow/Unfollow, followers list. Messages are grouped by day. Changes to tracked fields are logged as "old → new (Field)". New records log "<Model> created".
- Discuss: Inbox, Starred, History, channels (`general` is seeded) and direct messages.
- Calendar app: day, week, month and year views, mini-month and quick create.
- Systray: Discuss unread badge, activities dropdown (late/today/future per document type), user menu with Preferences and Log out.
- Lists: optional-columns picker (remembered per browser), "No records available!" empty state. Repair Jobs has no Create button, as in the original.
- Inputs are bordered and required fields are tinted.
- Sailing Schedule: "New Schedule" name with a Manual/API badge. Carrier & Route is laid out as in the original, with Departure, Arrival and Cut-Off side by side. IMO follows the vessel. Ports show their code (`PKKHI`) and vessels show `[CODE] NAME`.
- Contacts:
  - Opens in kanban: avatar, `CODE: NAME`, coloured party-type dots and country.
  - Form: Individual/Company radio above the name, the code under it and the photo at the right. Address is one block (street, street 2, state/city/ZIP, country). Mark As Default is a toggle. Job Position and Title show for individuals only.
  - Smart buttons: Meetings, Invoiced, Despoist (sic, as in the original) and Billed, showing totals. The Addresses tab shows cards.
  - Action menu: Archive, Duplicate, Delete, Send SMS Text Message and Grant portal access. No SMS provider is set up, so a message is recorded on the contact but not sent. Portal access creates a portal user whose login is the contact's email.
  - Principal opens in list view with a Next Activity clock column. New principals default to Individual, with the Principal party type.
- Countries, Fed. States and Country Group match the source lists (`server/src/data/*.json`, loaded once at startup):
  - 251 countries with their ISO-2, ISO-3 and numeric codes. Currency (ISO 4217) and calling code (ITU) are filled from public tables.
  - 1,519 states, shown as `Name (CC)`.
  - Europe, South America, SEPA Countries and GCC, with their member countries.
  - Country form: Cities smart button, flag at the top right, and a States table. Flags are emoji: Windows shows the two letters instead of a picture.
- Banks and Bank Accounts: the source's layouts. Bank accounts show as `NUMBER - Bank`. The two banks in the dev DB are invented; the source's real bank details were not copied.
- Create, Edit, Duplicate and Delete are hidden from users without that right on the model (as when the source shows Countries read-only). Admins see everything.
- A chatter appears only on records that have one in the source (e.g. not on countries, manifests or tariffs).
- Text columns sort ignoring case and accents, so "Åland Islands" sits next to "Albania".
- Contact configuration: Contact Tags has a colour picker and an Active toggle. Contact Titles and Industries (seeded with Odoo's standard lists) and a few other small masters are edited inline in the list.
- Configuration screens: `server/src/models/original-config.ts` adds the remaining fields and line models from the original configuration forms. Models without their own layout get one built automatically from the original form field order (`original-forms*.txt`). Some of these fields are stored only; their workflows are not built yet.
- Accounting (`server/src/models/accounting-views.ts`, captured read-only from the source's Accounting views):
  - Filters and Group By menus match the source for invoices, payments, journal items, journals, products, customers/vendors, chart of accounts, taxes, currencies and analytic screens. As in Odoo, filters in the same section are OR'ed, sections are AND'ed, and each section gets its own facet.
  - Menu entries open with the source's default filters and grouping. Examples: Customers shows only partners with posted invoices, Journals › Sales is grouped by journal entry, Partner Ledger shows posted, unreconciled receivable/payable lines grouped by partner, and Chart of Accounts is grouped by account group.
  - The Dashboard has one card per journal, in the source's order (sequence, type, code) and colours. It has a search bar (Favorites = journals shown on the dashboard), a pager and a ⋮ menu per card (View / New / Reconciliation / Reporting / Configuration).
    - Sales and purchase cards show counts and amounts to validate, unpaid and late, plus the weekly due chart (weeks start on Sunday).
    - Bank cards show the balance in GL, the latest statement and a 30-day balance graph, plus "Reconcile N Items" for unmatched statement lines. Connect opens "Create a Bank Account" (account number, bank, BIC, journal to link; a new bank journal when none is chosen).
    - Cash shows New Transaction. Miscellaneous and voucher journals show New Entry.
  - New Invoice / New Entry open with the card's journal preset, under the "Accounting Dashboard / New" breadcrumb. Journal entries show Source No., Transaction Type (Bank/Cash), Cheque number and Cheque Date only for expense-voucher journals, as in the source; the cheque fields show only for Bank.
  - Reconcile N Items opens the bank reconciliation screen. It has Customer/Vendor Matching, Miscellaneous Matching and Manual Operations; whatever is not matched goes to the partner's receivable or payable. Validate posts the entry and reconciles it.
  - Standard voucher journals are created at startup: BPV, BRV, CPV, CRV, Bank to Bank, Journal Entry, Monthly Closing Voucher, Old Outs Settlement, Exchange Difference and Customer Invoices - Import. The demo data (`server/src/fake/banking.ts`, run by `npm run fake`) adds bank journals with invented names, opening balances and statements to reconcile.
  - Invoice and bill lists use the source's columns: Customer/Vendor, Service Job, Invoice/Bill Date, Due Date ("46 days ago"), Next Activity, company and invoice currency amounts, and Tag / Payment Status / Status badges. Draft rows are blue, and there is an Upload button (new draft with the file attached).
  - Invoice forms show the move type above the title ("Customer Invoice"), "Draft" until numbered, Customer/Vendor labels by type, and the lock-date banner. Posting a draft dated on or before the lock date moves it to today, as the source announces. A draft invoice can be saved without a partner; the partner is required when posting.
  - Dates display as MM/DD/YYYY, as in the source.
  - Report wizards (Customer Due, Invoices List, Bank Ledger, Accounting: Tax Report, Principal SOA, Product Margins, Balance Confirmation) ask for the same fields as the source; required fields must be filled before the report runs.
  - Header buttons follow the source: asset Confirm / Compute / Set to Draft, cheque book Confirm / Reset to Draft, Principal SOA Download Excel, automatic transfer Compute Transfer.
- JSON Spec Importer (Administration › Freight Masters): a specification's **Action › Export JSON** downloads it as a `.json` file, and the importer reads that file back. An import with an existing specification name updates that specification; otherwise it creates a new one.

The UI follows the Odoo 15 pattern:
- Forms open read-only, with Edit, Save and Discard.
- Each form has Print and Action menus and a record pager.
- Smart buttons and the status bar sit at the top of the form.
- The chatter at the bottom has Send message, Log note, Activities and attachments.
- Lists have a search bar with facets, Filters, Group By (grouped rows with totals) and Favorites.

## Known gaps (deliberate shortcuts)

- Five documents follow the original's design: **Bill of Lading, Arrival Notice, Delivery Order, CRO (CY Letter) and Job Invoice**.
  - `server/src/print-layouts.ts` holds their band structure, positions in cm, fonts, borders and labels, taken from the original's Stimulsoft templates.
  - `server/src/layout.ts` renders them.
  - Long terms blocks print the Terms & Conditions configured per document type (Job › T & C, or Document Types › Document Report). Nothing is hard-coded.
- 28 more documents follow the original's design via automatic conversion. `server/src/templates/mrt-layouts.json` holds their layout data: bands, positions, labels and field references, with no images or legal text.
  - Covered: NOC, IGM (job and manifest), Endorsement letter, Gate Pass (job and booking), Gate In Pass, Office Copy, SD Refund Requisition, Cargo Book, manifest BL and Arrival Notice, Credit Note, Detention Invoice, Advance Detention, SD Adjustment (Local/Detention), Voucher, Receipt and Payment Vouchers, Customer Payment, Payment Receipt, Security Deposit Refund/Transfer, Principal SOA PDF.
  - `server/src/print-templates.ts` maps their data references onto our records.
  - Their more complex computed subtotal blocks are approximated from the record's totals.
- Invoice (in USD), Invoices without Payment, Original Bills and the job profit sheet use our own layouts. In the original, those three invoice prints are plain Odoo reports, not Stimulsoft designs.
- Group By is one level deep in lists.
- Calendar has no recurring meetings, no timezones per event and no reminder notifications. Reminders are stored only.
- The database session runs in the server's fixed UTC offset with no DST: the portable Postgres has no timezone database. Set `APP_TZ` (e.g. `<+0500>-05:00`) to override.
- Discuss "Start a meeting" (video calls) is shown but disabled. Messages are polled every 30–60 s; there is no live push.
- Container types and other masters without a `display` template show their plain name.

- EDI import reads CSV/JSON. XML is not supported yet.
- Accounting differences that remain:
  - Connect creates or links a bank account; there is no online bank synchronization. Upload attaches the file to a new draft; there is no document OCR.
  - The invoice form's Detention Invoice button and Jobs smart button are not built yet.
  - Not built yet:
    - the payment Refund wizard;
    - the payment and PDC smart buttons;
    - the filters Account with Entries, Bank Matched, Reconciled and Late/Today/Future Activities;
    - group by Ex. Rate.
  - Reports show a table with CSV export instead of the source's XLSX/PDF downloads. Invoices List covers only the outstanding invoice list, not the other report types.
- No realized FX gain/loss line. A payment uses the invoice rate unless you override it.
- PDC clearing posts straight to bank. No interim PDC-receivable entry.
- Sessions have no expiry and login has no rate limit. Add both before exposing the app beyond localhost.
- Single-company record visibility. `company_id` is stored, but there are no cross-company record rules.
- Docx/MRT template records are stored, but the documents use the built-in HTML templates.
- Mail servers are configuration only. No outgoing email is sent.
- Views are list, form, kanban and pivot. There is no graph view.
- The pivot is one level deep: one row field × one column field, with no nested expand.
- A kanban board shows up to 400 cards. Narrow the search to see the rest.
- Columns grouped by a related record show at most 30 empty values.
