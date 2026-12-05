# HomeLedger 2.0 — Development Datasheet
Version 1.0 | Proposed specification | INR | English/Tamil UI

## 1. Baseline and scope
Source: homeledger.md, readable app.js, auth.js, receipt.js, receipt-files.js, reports.js. Existing Home, Office and Property ledgers, custom categories, monthly reports, image OCR (amount/date), receipt PDF attachments, browser-local authentication and storage. PDF receipt selection does not perform OCR. Preserve existing functionality and migrate rather than overwrite records. This is a proposed specification, not an implemented application.

## 2. Architecture
Recommended: API-backed relational database, private object storage, server-side authentication and scoped authorization. Preserve PWA and bilingual UI. Database engine, hosting and technology stack are not frozen. Every business table has UUID primary key, workspace_id, created_at, updated_at, created_by and where applicable archived_at. Money stored as integer paise; timestamps UTC, display Asia/Kolkata. Foreign keys must belong to the same workspace.

## 3. Data dictionary
PK = primary key; FK = foreign key. Fields below supplement common fields. Required fields enforced server-side; nullable relationships only where scope permits.

| Table | Fields | Rules |
|---|---|---|
| workspaces | name, currency, timezone, type | personal or association |
| users | email, display_name, language, auth_subject | unique identity; no client password storage |
| memberships | user_id FK, role, scope_type, scope_id, status | owner, manager, accountant, tenant, vendor, auditor |
| ledger_accounts | name, ledger_type, property_id FK nullable, legacy_key | HOME/OFFICE/PROPERTY; preserve old subaccounts |
| categories | ledger_type, parent_id FK, name_en, name_ta, direction, active | hierarchical; archive not delete |
| financial_accounts | name, type, opening_balance_paise | cash/bank/wallet |
| transactions | ledger_id FK, account_id FK, category_id FK, direction, amount_paise, date, note, property_id FK, unit_id FK, source_type, source_id, status, recurring_flag, cost_class | posted source unique; positive amount; reversal for corrections |
| properties | name, type, address, acquisition_date, acquisition_cost_paise, status | standalone/apartment/commercial |
| blocks | property_id FK, code, name | unique code per property |
| floors | block_id FK, level, name | unique level per block |
| units | floor_id FK, code, area_sqft, bedrooms, status | vacant/occupied/maintenance; unique per property |
| parties | name, contact, party_type | owner/tenant/vendor; restricted PII |
| unit_ownerships | unit_id FK, owner_id FK, share_pct, start_date, end_date | active shares total 100% |
| leases | unit_id FK, tenant_id FK, start_date, end_date, rent_paise, deposit_paise, due_day, maintenance_responsibility, status, agreement_file_id | no overlapping active leases per unit unless explicit shared tenancy design |
| lease_occupants | lease_id FK, party_id FK, role | co-tenants/occupants |
| bills | lease_id FK nullable, unit_id FK, payer_id FK, bill_type, period, due_date, total_paise, status | rent/maintenance/utility/damage; unique recurring charge key |
| bill_lines | bill_id FK, category_id FK, description, amount_paise, source_id | total equals sum lines |
| payments | payer_id FK, account_id FK, amount_paise, date, method, reference, status | receipt once; idempotency key |
| payment_allocations | payment_id FK, bill_id FK, amount_paise | no over-allocation; unapplied balance retained |
| deposits | lease_id FK, amount_paise, transaction_id FK, event_type | receipt/refund/approved application; liability not rent income |
| assets | property_id FK, unit_id FK nullable, location, category, asset_code, make, model, installed_on, warranty_end, status | common or unit asset |
| tickets | property_id FK, unit_id FK nullable, asset_id FK nullable, reporter_id FK, category_id FK, issue_code, description, priority, status, assigned_to, root_cause, cause_verified, responsibility, opened_at, closed_at, previous_ticket_id FK | scope and complaint history |
| ticket_events | ticket_id FK, actor_id FK, event, notes, timestamp | append-only |
| vendors | party_id FK, service_categories, active, warranty_terms | scoped contact access |
| quotations | ticket_id FK, vendor_id FK, revision, validity_date, status, total_paise | immutable approved revision |
| quote_lines | quotation_id FK, description, qty, unit, rate_paise, tax_paise, discount_paise | total = qty x rate + tax - discount with rounding |
| approvals | entity_type, entity_id, revision, approver_id FK, decision, timestamp, remarks | approved amount and revision snapshot |
| work_orders | ticket_id FK, quotation_id FK, vendor_id FK, scheduled_date, completed_at, status | approved quote required except logged emergency override |
| vendor_invoices | work_order_id FK, vendor_id FK, invoice_no, invoice_date, total_paise, status | unique vendor invoice number; partial payments allowed |
| vendor_payments | invoice_id FK, transaction_id FK, amount_paise | reconcile invoice and cash outflow |
| inspection_templates | name, version, property_type, active | versioned |
| template_items | template_id FK, room, item, required, photo_required | ordered checklist |
| inspections | lease_id FK, template_id FK, type, inspector_id FK, inspected_at, baseline_id FK nullable, status, acknowledged_at | MOVE_IN/MOVE_OUT/PERIODIC |
| inspection_items | inspection_id FK, template_item_id FK, asset_id FK nullable, condition, quantity, reading, notes, baseline_item_id FK nullable | GOOD/FAIR/DAMAGED/MISSING/NA; preserve signed baseline |
| damage_claims | move_out_item_id FK, responsibility, wear_and_tear, estimate_paise, approved_paise, actual_paise, status, evidence_notes | no automatic tenant charge |
| deposit_settlements | lease_id FK, deposit_balance_paise, approved_deductions_paise, refund_paise, excess_due_paise, status | signed reconciliation; refund not expense |
| settlement_lines | settlement_id FK, bill_id FK, amount_paise | apply deposit against approved outstanding bills only |
| common_expense_pools | property_id FK, block_id FK nullable, period, method, status | equal/area/weight/usage/fixed; fixed charges distinguished from actual expense allocation |
| pool_expenses | pool_id FK, transaction_id FK, allocated_paise | no duplicate allocation beyond expense amount |
| allocation_lines | pool_id FK, unit_id FK, payer_id FK, weight, amount_paise, bill_id FK | snapshot eligible units and weights; sum equals allocated pool |
| recurring_rules | scope_type, scope_id, charge_type, frequency, amount_paise, next_run, active | idempotent generation |
| maintenance_plans | asset_id FK, interval_days, next_due, vendor_id FK, checklist, active | create planned ticket once per due cycle |
| budgets | ledger_id FK, property_id FK nullable, category_id FK, period, limit_paise | compare posted expense basis |
| files | object_key, mime_type, size_bytes, checksum, uploader_id FK, captured_at, scan_status | private; retain original |
| file_links | file_id FK, entity_type, entity_id, evidence_type | BEFORE/AFTER/MOVE_IN/MOVE_OUT/QUOTE/INVOICE/RECEIPT/AGREEMENT |
| notifications | recipient_id FK, type, entity_id, scheduled_at, sent_at, status | opt-in channels; retry dedupe |
| audit_events | actor_id FK, entity_type, entity_id, action, before_json, after_json, timestamp | append-only, redact secrets |
| migration_map | legacy_key, legacy_id, new_id, checksum, status | repeatable import without duplicates |

## 4. Category seed master
Home expense: Groceries, Housing, Rent, Utilities, Electricity bill, EMI, Transport, Health, Education, Dining, Shopping, Other; add Family, Entertainment, Insurance, Bank charges. Home income: Salary, Business, Rent received, Interest, Gifts, Other. Office income: Client Payment, Project Advance, Consultation Fee, Design & Estimation Fee, Site Visit Fee, Other Income. Office expense: Staff Salary, Office Rent, Electricity & Internet, Software Subscription, Travel & Site Visits, Printing & Stationery, Equipment, Marketing, Other Expenses. Property income: Monthly Rent, Pending Rent Received (reporting label only; allocate to original bill), Parking Rent, Maintenance Charges Collected, Other Income. Property expense: Repairs & Maintenance (civil, plumbing, electrical, carpentry, waterproofing, lift, pump), Property Tax, Water & Electricity, Painting & Cleaning, Association Charges, Brokerage, Insurance, Security, Landscaping, Capital Improvements, Other Expenses. Deposit, transfers, loan principal and reserve collections require separate financial classification; avoid treating them automatically as operating income/expense.

## 5. Workflows and state machines
- Property setup: property > block > floor > unit > ownership > assets > lease. Standalone property can use a default block/floor/unit.
- Lease: DRAFT > ACTIVE > NOTICE > MOVE_OUT_PENDING > SETTLEMENT_PENDING > CLOSED; CANCELLED before activation. Occupancy derived from lease state and dates.
- Ticket: NEW > TRIAGED > INSPECTION > QUOTE_PENDING > APPROVAL_PENDING > APPROVED > ASSIGNED > IN_PROGRESS > VERIFICATION > CLOSED; REOPENED/CANCELLED supported with reason. Record every transition.
- Quote: DRAFT > SUBMITTED > APPROVED/REJECTED/EXPIRED; revised quote requires fresh approval. Compare multiple vendors; actual overrun requires approval.
- Bill: DRAFT > ISSUED > PART_PAID > PAID; overdue derived from date and outstanding; VOID via reversal. Generate monthly bills once per lease/period/type.
- Inspection: DRAFT > SUBMITTED > ACKNOWLEDGED > LOCKED. Corrections via revision; compare move-out with locked move-in item. Capture before/after images per item, timestamp, condition and meter readings. Checklist includes doors, locks, keys, walls, ceiling, floor, windows, fans, lights, switches, plumbing, kitchen, sanitary fittings, meters and appliances. Record existing damage and normal wear separately. Tenant can dispute charges.
- Settlement: calculate deposit liability less approved outstanding deductions; refund excess or record amount still due. Never charge damage twice. Require approval and acknowledgment; retain evidence.
- Common expenses: select property/block, period, eligible units, source expenses, allocation method; preview > approve > issue bills > collect > reconcile. Vacant unit responsibility follows configured agreement/bylaws, not automatic redistribution. Fixed maintenance may differ from actual expenses; report surplus/deficit separately. Allocate paise rounding remainder deterministically.

## 6. Screen inventory
Dashboard (consolidated and ledger-specific); transactions; category master; accounts; property list/detail; block/floor/unit directory; owners; tenants; lease and rent schedule; bills and collections; deposit ledger; assets; complaint inbox and tenant submission; inspection/triage; vendor directory; quotation comparison and approval; work orders; invoices; move-in/move-out checklist and image comparison; settlement; common expense allocation preview; maintenance billing; preventive maintenance calendar; budgets; document library; reports; notifications; users/roles; audit and migration settings. Tenant view restricted to own lease, bills, tickets and inspection records. Vendor view restricted to assigned jobs and own quotes/invoices. Owner view restricted to owned units and authorized common reports. Personal/office records private by default.

## 7. Calculations and reporting
- Cash balance = opening balance + posted inflows - posted outflows. Internal transfers cancel in consolidated view.
- Rent outstanding = issued rent bills - allocated payments - approved credits. Cash collected is separate from billed income.
- Operating income = recognized operating revenue - operating expenses on explicitly selected cash/accrual basis; exclude deposits, loan principal, capital expenditure. Do not combine both bases.
- Equal share = actual eligible pool / eligible units. Area share = pool x unit area / total eligible area. Weighted and usage allocation use same ratio with respective weights. Reject zero denominator. Sum exact in paise.
- Example: eight flats x INR 2,000 = INR 16,000. INR 12,000 / eight = INR 1,500. Six of eight fully paid at INR 2,000 = INR 12,000 collected, INR 4,000 outstanding.
- Deposit refund = max(0, deposit balance - approved deductions); excess due = max(0, deductions - deposit balance).
- Cost variance = actual approved invoice cost - approved quotation. Payment timing tracked separately.
- Reports: daily/monthly/yearly cash flow, category spending, property/block/unit cost, rent roll, aging, vacancy, deposit liability, common expense collection, budget variance, vendor performance, repeat repairs, asset lifetime cost, inspection comparison, settlement, audit export. Filters by date, property, block, floor, unit, owner, tenant, category, vendor and status. PDF/XLSX/CSV; role-filtered exports.

## 8. AI and OCR
Retain existing English/Tamil image OCR for receipt amount/date with human review. Add PDF text extraction and scanned-PDF OCR as separate proposed capabilities. Store extracted fields, confidence, source page and review status; never auto-post unverified values. Detect potential duplicate invoice via vendor, invoice number, amount and checksum. Repeat complaint grouping by asset/unit + normalized issue code; proposed alert threshold 2 occurrences in 90 days, configurable. Show evidence and dates; root cause remains unverified until inspection. AI may summarize spend trends, suggest investigation and compare repair/replacement costs, not approve expenses or assign liability. Minimize personal data sent to any external AI service; provider and consent policy pending.

## 9. Security, migration and reliability
Server authentication, password hashing via established auth library, scoped API authorization, private file access with expiring links, upload type/size validation and malware scanning, encrypted transport and backups, audit trails, rate limiting, retention policy. No shared tenant visibility into personal ledgers. Export legacy browser records and IndexedDB receipts per account, preview category/subaccount mappings, reconcile transaction counts and amounts, import idempotently, validate attachments, retain rollback backup. Existing one-income-per-month restriction in Home ledger should be removed after migration to support multiple sources; proposed change requires approval. Do not migrate browser password hashes as production credentials; use secure account activation. Offline edits optional; if implemented, use version checks and explicit conflict resolution.

## 10. Delivery phases and acceptance tests
P1: backend, authentication, migration, personal/office ledgers, property hierarchy. P2: owners, leases, rent billing, payments and deposits. P3: tickets, vendors, quotations, approvals, work orders, invoices, asset history. P4: inspections, evidence, deposit settlement, common allocation and monthly billing. P5: analytics, preventive maintenance, OCR enhancement, notifications and AI.
Acceptance: legacy totals and receipts reconcile; cross-workspace access denied; eight-unit allocation sums exactly; vacant-unit payer rule honored; duplicate bill generation prevented; partial payments reconcile; approved quote cannot be edited; overrun requires approval; locked move-in evidence remains unchanged; normal wear not automatically charged; deposit not counted as rental income; invoice and payment not double-counted; recurring complaint linked to original asset; unauthorized files inaccessible; bilingual screens and exports verified; backup restoration tested.

## 11. Decisions pending owner approval
Deployment stack and hosting; owner-only versus tenant/vendor self-service rollout; rent proration and late fees; allocation bylaws and vacant-unit responsibility; accounting basis and tax treatment; approval limits and emergency policy; deposit dispute process; AI provider and privacy policy; retention periods; payment gateway and messaging integrations. All sample figures are illustrative. No production code changes or runtime testing performed in this specification task.

## 12. SaaS application surfaces and administration
Three separate authenticated surfaces: customer front-end, operations Admin Panel, and Super Admin Panel. Public website and registration are part of the front-end. All surfaces use a central backend API with server-side authorization. Suggested separate route namespaces /app, /admin, /super-admin; deployment domains pending. Customer workspace accounting and platform company accounting must remain separate.

### 12.1 Roles and admin directory
Super Admin manages platform configuration and delegated administrators. Operations Admin manages customers and onboarding; Finance Admin manages platform receipts, expenses and reconciliation; HR Admin manages staff and attendance; Marketing Admin manages leads and aggregate analytics; Support Admin manages support; Sales Executive manages assigned leads and renewals; Office Staff manages assigned tasks and own attendance. Existing workspace owner, property manager, tenant and vendor roles remain workspace-scoped. Admin directory fields: name, work email, employee reference, role, permission scope, invited/active/suspended status, created by, last login, MFA status, assigned queues. Invite, activate, suspend, revoke sessions, assign permissions and audit changes. No shared admin credentials. Permissions: view/create/update/approve/export/manage, with deny-by-default and separation of finance approval duties. Super Admin role does not automatically grant access to private customer financial records or photos. Exceptional support access requires a defined purpose, authorization, time limit and audit.

### 12.2 Admin Panel screen inventory
Operations dashboard; admin directory (authorized scope); customer directory; workspace status; leads and enquiries; onboarding checklist and follow-up; plans and subscriptions; renewal queue; payments and invoices; support tickets and SLA; staff directory; attendance and leave; assigned tasks; communications; role-filtered reports. Customer directory includes customer ID, registration date, plan, activation status, onboarding owner, renewal due, last activity, support status and consented contact details.

### 12.3 Super Admin screen inventory
Executive dashboard; admin users; roles and permissions; customer/workspace directory; lead CRM; onboarding; plans/pricing/add-ons; subscriptions and renewals; invoices/payments/refunds; company income; company expenses; profit and loss; staff; attendance; leave; payroll (proposed); tasks/performance; visitor analytics; acquisition sources; conversion funnel; feature usage; retention/churn; support; campaigns; notifications; website content (proposed); configuration; audit/security; backup/system health; AI usage/API cost; business reports/export. Filters by date, plan, source, status and assigned staff. Show real data only; empty states when data unavailable.

## 13. Additional relational data model
All tables have primary IDs, timestamps and appropriate foreign keys. Platform tables are separate from customer ledger tables. Money in integer paise; currency and timezone explicit. Sensitive employee/customer fields restricted.

| Table | Key fields / constraints |
|---|---|
| platform_admins | user_id, employee_id nullable, status, invited_by, last_login_at, mfa_required |
| platform_roles | name, description, active |
| platform_permissions | module, action, scope |
| platform_role_permissions | role_id, permission_id; unique pair |
| platform_admin_roles | admin_id, role_id, scope; unique assignment |
| platform_leads | contact_ref, source, stated_intent, stage, assigned_admin_id, consent_status |
| lead_events | lead_id, actor_id, stage, notes, next_followup_at |
| customer_onboarding | workspace_id, lead_id nullable, assigned_admin_id, status, started_at, completed_at |
| onboarding_steps | onboarding_id, step_code, status, completed_at; unique step |
| subscription_plans | code, name, status |
| plan_prices | plan_id, currency, amount_paise, billing_interval, effective_from; versioned |
| plan_entitlements | plan_id, feature_code, limit_value |
| subscriptions | workspace_id, price_id, status, period_start, period_end, auto_renew, cancelled_at |
| renewal_cases | subscription_id, due_at, assigned_admin_id, status, next_followup_at |
| platform_invoices | workspace_id, subscription_id, invoice_no, subtotal_paise, tax_paise, total_paise, status |
| platform_invoice_lines | invoice_id, description, quantity, amount_paise |
| platform_payments | invoice_id, gateway_ref, amount_paise, status, paid_at; unique gateway event reference |
| platform_refunds | payment_id, amount_paise, reason, status |
| platform_finance_accounts | name, type, currency, status |
| platform_finance_categories | name, income_expense_type, parent_id |
| platform_finance_entries | account_id, category_id, source_type, source_id, amount_paise, direction, date, approval_status; unique posting source |
| platform_employees | employee_code, user_id, department, designation, manager_id, joining_date, status |
| staff_attendance | employee_id, work_date, check_in, check_out, status, correction_reason, approved_by |
| staff_leave | employee_id, start_date, end_date, type, status, approved_by |
| payroll_runs | period, status, approved_by; proposed |
| payroll_lines | run_id, employee_id, gross_paise, deductions_paise, net_paise; restricted |
| staff_tasks | assigned_to, assigned_by, title, due_at, status, related_entity_id |
| platform_support_tickets | workspace_id, category, priority, assigned_admin_id, status, sla_due_at |
| support_events | ticket_id, actor_id, event_type, notes, created_at |
| visitor_sessions | pseudonymous_session_id, started_at, ended_at, landing_path, source, campaign, consent_state |
| analytics_events | event_id unique, session_id, workspace_id nullable, event_name, feature_code, sanitized_path, occurred_at |
| visitor_intents | session_id, intent_code, basis (DECLARED/INFERRED), recorded_at |
| marketing_campaigns | name, channel, campaign_code, start_date, end_date, spend_paise |
| platform_notifications | recipient_ref, template_code, channel, status, scheduled_at, sent_at |
| platform_audit_events | actor_id, action, entity_type, entity_id, redacted_changes, occurred_at; append-only |
| support_access_grants | workspace_id, admin_id, purpose, approved_by, expires_at, revoked_at |
| platform_usage_costs | service, period, usage_units, cost_paise, source_ref |
| platform_health_events | service, severity, status, occurred_at |

## 14. Platform workflows and reporting
Lead: NEW > CONTACTED > QUALIFIED > REGISTERED > CONVERTED; LOST/INVALID supported. Onboarding: PENDING > IN_PROGRESS > COMPLETED; abandoned separately tracked. Subscription: TRIAL > ACTIVE > PAST_DUE > EXPIRED; CANCELLED supported; renewal starts new billing period only after verified payment or authorized manual activation. Renewal queue configurable reminders (proposed 30/15/7/1 days). Payment webhook processing idempotent; reconcile refunds and partial payments. Company finance entries generated once from verified receipts, with manual approved expense entries; do not count invoices and receipts twice. Staff attendance uses transparent check-in/out and authorized corrections; no covert screen monitoring or continuous location tracking. Payroll optional pending policy. Support: OPEN > ASSIGNED > IN_PROGRESS > RESOLVED > CLOSED; reopen with history.

Dashboard metrics: registered users and distinct workspaces separately; active subscriptions; new onboarding starts/completions; onboarding completion rate = completed cohort / started cohort; unique consented visitors and sessions separately; registration conversion = registered visitors / eligible visitors in same cohort; paid conversion = paid workspaces / registered workspaces in same cohort; renewal rate = renewed subscriptions / subscriptions due in cohort; churn = lost eligible subscriptions / opening eligible subscriptions; MRR = normalized monthly recurring subscription revenue excluding one-time charges and taxes; company cash receipts less cash expenses = net cash flow, not automatically accounting profit; P&L follows selected accounting basis. Show staff present/absent/on leave, support backlog and SLA breaches, acquisition channel, declared/inferred visitor intent, feature usage, renewal aging, revenue and expenses by category. Report time windows, denominators and consent-related coverage limitations. Do not collect raw passwords, financial descriptions, private document contents or sensitive form values in analytics. Anonymous visitors cannot reliably be identified by name; link accounts only when permitted. Aggregate reports by default; no cross-workspace customer ledger disclosure.

## 15. Revised delivery sequence and acceptance
P0: platform authentication, role matrix, admin directory, workspace isolation, public registration and consent-aware event schema. P1-P5: retain customer phases in section 10; add onboarding, plans, subscriptions and renewal alongside P1. P6: company finance, staff attendance, tasks and support. P7: executive dashboard, funnel, feature analytics, exports, system health and audit. Test role escalation denial; suspended admin session revocation; customer ledger isolation from company finance; subscription webhook replay; renewal cohort calculations; invoice/payment reconciliation; staff attendance correction audit; anonymous analytics consent; no sensitive event payloads; onboarding deduplication; report authorization; backup restoration. No production implementation or runtime testing performed.

## 16. Additional decisions pending
Subscription prices, billing intervals, trial duration, grace period, tax/invoicing rules, payment gateway, renewal channels, staff attendance/leave/payroll policy, analytics consent and retention, support access authorization, deployment domains and reporting timezone. Payroll, website CMS and AI cost tracking are proposed additions, not approved implementation requirements. This revision preserves the previous customer data model and adds platform administration; no original source code changed.
