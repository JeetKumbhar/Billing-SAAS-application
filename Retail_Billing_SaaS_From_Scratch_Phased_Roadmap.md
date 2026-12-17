# Retail Billing SaaS — From-Scratch Phased Roadmap

## 1. Goal and delivery strategy

Build a reusable multi-tenant retail billing SaaS, using **Sarthak Traders as the first pilot**. Development must happen in three separately approved stages:

1. **Frontend demo first:** A complete, polished application using realistic fictional demo data. Demonstrate products, owner-managed categories, customers, billing, invoice print/PDF, payments, reports, and simulated WhatsApp payment reminders. No production backend, MongoDB connection, or real WhatsApp messages.
2. **Backend after client confirmation:** Once the client has reviewed and explicitly approved the demo and scope, design and implement the backend and MongoDB integration.
3. **Real WhatsApp later:** Only after separate client approval and Meta account readiness, integrate the official Meta WhatsApp Business Platform Cloud API.

Demo approval does not automatically authorize backend development beyond the agreed scope, nor does it authorize real WhatsApp messaging.

## 2. Mandatory development rules

- Use **JavaScript only**. Do not create `.ts` or `.tsx` files.
- Preferred stack: React + Vite + Tailwind CSS; later Node.js + Express.js + MongoDB + Mongoose.
- Work one phase at a time. Do not begin the next phase without review and explicit approval.
- Inspect the existing workspace before changing it. Preserve working functionality and avoid unrelated rewrites.
- Use fictional demo data only. Clearly label Demo Mode and provide Reset Demo Data.
- Demo actions must never imply real payments or real messages occurred.
- Do not connect MongoDB, build production APIs, or integrate Meta during the frontend demo stage.
- Never expose database credentials, Meta tokens, or other secrets in frontend code or source control.
- Add appropriate tests and run the production build for each meaningful phase.
- At each phase end, report implementation, exact changed files, tests/build commands and results, limitations, and decisions requiring approval.
- Do not silently change this roadmap. Explain proposed deviations and wait for approval.

## 3. Product decisions and requirements

### 3.1 Product and access model

- One shared SaaS application serves multiple independent retail businesses, each with an isolated workspace.
- Sarthak Traders is the first pilot; the product must remain suitable for other retail businesses.
- Initial onboarding is controlled: SaaS Admin creates/activates businesses and initial owners. No public self-registration initially.
- Roles: SaaS Admin, Business Owner, and optional Staff with explicit permissions.
- During the demo, use mock/demo identity and permissions only. Production authentication and authorization belong to the backend stage.

### 3.2 Products and owner-managed categories

Product fields:
- Name — required.
- Category — required for the approved product workflow.
- Unit — required; support standard units and Other/custom unit.
- Selling rate — required.
- Description — optional.
- Active status — optional/default active.
- Do not add a separate Brand field; include brand in product name when relevant.
- Initial Products page pagination: 8 products per page.

Categories must be created and managed by the Business Owner, not hardcoded:
- Create, rename, activate/deactivate, and safely delete categories.
- Trim names and prevent case-insensitive duplicates within the same business.
- Do not delete a category while products still reference it; require safe reassignment or another approved resolution.
- Deactivation must not delete products or historical invoice data.
- In production, products in inactive categories cannot be added to new bills until reassigned or the category is reactivated.
- A product may reference only a category belonging to the same business.

### 3.3 Create New Bill product browsing

The `/billing/new` page must make product selection fast:
- Show **All Products** first.
- Generate additional tabs dynamically from the business's active categories.
- Each category tab shows active products assigned to that category.
- Keep search available as a secondary lookup.
- Product cards show name, selling rate, unit, and a direct **Add** action.
- Add immediately places the product in the current bill/cart.
- Switching tabs or changing search must not clear the cart.
- Desktop: catalogue and cart side by side where practical.
- Mobile: cart accessible through a clear expandable drawer.
- Cart supports quantity edits and item removal.

### 3.4 Frequently Sold

- Frequently Sold is an automatically generated section, not an Owner-created category or regular category tab.
- Display it at the top of **All Products** only.
- In the demo, calculate it from seeded demo bill history and label it demo-derived.
- In production, calculate it from successfully saved bills belonging only to the authenticated business; never hardcode a permanent popularity list.
- Recommended initial history window: last 30 days; confirm final window and ranking rules during backend architecture.
- Prefer ranking by distinct eligible bills containing a product. Do not compare raw quantities across incompatible units.
- Exclude cancelled/void bills. Define returns and other exceptional states before implementation.
- Hide the section or show a useful empty state when there is no qualifying history.
- Avoid duplicate display of products in Frequently Sold and the regular All Products list.

### 3.5 Customers

- Dedicated Customers page with search and useful customer details: name, mobile, address, and relevant bill/payment summaries.
- Bill creation lookup supports customer name or mobile number.
- When a match is found, show it and require explicit selection; do not silently attach a customer.
- If no match exists, show **No Customer Found** and **Create New Customer**.
- A new customer entered during bill creation remains a draft until the bill saves successfully; cancellation/failure must not leave an orphan customer.
- Do not put Record Payment or Payment Reminder buttons on the Customers list.

### 3.6 Bills and invoice format

- Dedicated bill creation workflow at `/billing/new`.
- Support item quantity edits/removal, full payment, partial payment, and unpaid bills.
- Show Subtotal, Grand Total, Amount Paid, Balance Due, and status: Paid, Partially Paid, or Due.
- Add taxes, discounts, or other charges only if included in the approved business requirements.
- In production, calculate financial totals on the server; never trust client-submitted totals.
- Store product name, unit, and rate snapshots on bill items so later product edits do not change historical invoices.
- Provide **Print / Save as PDF** through the browser print dialog in the demo.
- Invoice must be a clean, professional, A4-friendly document with sensible margins and no clipped columns.
- Invoice fields:
  - Business name, contact/address details, and logo if configured.
  - Invoice number and date.
  - Customer name, mobile, and address where available.
  - Item name/description, quantity, unit, rate, and line amount.
  - Subtotal and approved adjustments.
  - Grand Total, Amount Paid, Balance Due, and Payment Status.
  - Optional notes/terms only if configured.
- Hide app navigation, action buttons, and unrelated UI when printing.
- Demo reference invoice: **ST-0018**, Rahul Patil, Grand Total **₹27,500**, Amount Paid **₹15,000**, Balance Due **₹12,500**, status **Partially Paid**. This is fictional demo content.

### 3.7 Bills page

- Searchable/filterable bill list showing bill number, customer, date, total, paid, due, and status.
- Bill detail/preview and print/PDF actions.
- Provide access to relevant payment actions without clutter or unnecessary duplication. Payments page is the main place for payment actions.

### 3.8 Payments page

- Dedicated Payments page for tracking collections and outstanding dues.
- Summary cards: Total Payments, Received This Month, Outstanding, Customers with Due.
- Search by customer name/mobile; filters such as status and customer.
- Table columns: Customer, Mobile Number, Total Bills, Total Amount, Paid, Due, Status, Actions.
- Eligible customer rows have exactly two primary actions:
  1. **Record Payment**
  2. **Payment Reminder**
- Record Payment opens a modal/form with customer/bill context, amount, date, and optional payment method/reference. Validate against outstanding amount.
- Demo recording updates demo payment history and due balances only. Preserve each earlier payment record.
- Disable or de-emphasize actions that do not apply, such as reminders for customers with no outstanding balance.
- Do not put these actions on the Customers list.

### 3.9 WhatsApp reminder demo

- Payment Reminder opens a preview for the selected customer with their mobile number, relevant bill, and correct outstanding amount.
- Example fictional copy:

  > Hello Rahul, this is a payment reminder from Sarthak Traders. Our records show an outstanding balance of ₹12,500 against your bill. Please contact us if you have already made the payment. Thank you.

- User may simulate the action. Log a demo state such as **Demo previewed** or **Demo queued**.
- Clearly state that no real WhatsApp message was sent.
- Do not show Sent, Delivered, or Read for a simulated message.
- No Meta credentials, webhooks, provider calls, or real messaging in the demo.

### 3.10 Dashboard, reports and settings

- Dashboard: sales/billing summary, received amount, outstanding dues, recent bills, and shortcuts to key workflows.
- Reports: useful business summaries with date filters.
- Settings demo: business name, contact details, address, logo preview/upload UI if needed, invoice preferences.
- Figures should be derived consistently from demo data where practical and clearly marked as demo figures.

## 4. Phased roadmap

# Stage A — Frontend demo only

## Phase 0 — Workspace inspection and demo plan

Tasks:
1. Inspect project structure and Git status.
2. Check Node.js/npm versions and scripts.
3. Inspect framework, dependencies, routing, styling, existing pages/components, assets, and any existing backend/database code.
4. Identify reusable Sarthak Traders assets and existing functionality.
5. Propose frontend structure, demo data model/store, routes, and implementation sequence.
6. List assumptions, risks, and questions.

Deliverables: inspection report, proposed frontend architecture, demo data plan, phase plan.

**Restriction:** Inspection/planning only; do not modify application code.

**Gate:** Wait for approval before Phase 1.

## Phase 1 — Frontend foundation and app shell

Tasks:
1. Set up/refine React + Vite + Tailwind in JavaScript.
2. Establish reusable typography, colors, spacing, cards, buttons, tables, forms, badges, modals, and toasts.
3. Build responsive sidebar/topbar/application shell with Sarthak Traders identity and Demo Mode indicator.
4. Add routes: Dashboard, Products, Customers, Bills, Payments, Reports, Settings.
5. Add reusable loading, empty, error, confirmation, and toast states.

Acceptance: all routes render; desktop/mobile layouts work; no TypeScript, backend, or MongoDB added.

## Phase 2 — Demo data and demo-mode store

Tasks:
1. Define demo data for business profile, mock users, categories, products, customers, bills/items, payments, and reminder activity.
2. Seed believable fictional Sarthak Traders data, including ST-0018.
3. Create one predictable demo data service/store used by all pages.
4. Support safe demo mutations for products, categories, customers, bills, and payments as phases implement them.
5. Use browser-local persistence only if useful for the demo; treat it as disposable, not production storage.
6. Add Reset Demo Data and clear Demo Mode labels.

Acceptance: pages share consistent demo data; refresh does not create duplicate records; reset restores the seed state.

## Phase 3 — Dashboard

Tasks: summary cards, received/outstanding totals, recent bills, date filters, and shortcuts to Create New Bill, Products, Customers, and Payments.

Acceptance: dashboard figures reconcile with demo data; empty/populated states and responsive layout work.

## Phase 4 — Products and category management

Tasks:
1. Products list with search, filters, and 8/page.
2. Add/Edit Product forms with name, category, unit, rate, description, active status.
3. Standard and custom units.
4. Owner-managed category create/rename/activate/deactivate/safe delete.
5. Dynamic category data; case-insensitive duplicate prevention.
6. Prevent unsafe deletion while products are assigned.
7. Preserve historical demo bill item snapshots when product details change.

Acceptance: categories are not hardcoded; product/category validation works; historical invoice snapshots remain stable.

## Phase 5 — Customers

Tasks: customer list, search, add/edit forms, bill lookup by name/mobile, explicit selection of matches, No Customer Found/Create New Customer state, and draft customer behavior until successful bill save.

Acceptance: ambiguous matches are not silently selected; cancelling bill creation does not leave an unwanted customer; no payment/reminder buttons on Customers list.

## Phase 6 — Create New Bill and fast product selection

Tasks:
1. Build `/billing/new`.
2. Implement customer lookup/selection and draft customer creation.
3. Build All Products first, followed by dynamic active-category tabs.
4. Add Frequently Sold above the regular catalogue on All Products, calculated from seeded demo bill history.
5. Add product cards with name/rate/unit/Add.
6. Keep cart intact across tabs/search.
7. Desktop side-by-side catalogue/cart; mobile expandable cart drawer.
8. Quantity edits, remove item, clear cart.
9. Calculate line totals, subtotal, grand total, amount paid, balance due, and status.
10. Validate quantities, rates, customer, and required fields.

Acceptance: users can browse categories and add products without searching one by one; cart survives tab changes; Frequently Sold appears only on All Products; calculations are correct.

## Phase 7 — Invoice format and print/PDF

Tasks: build a standalone invoice document; include business/customer details, invoice number/date, item table, totals, paid/due/status; implement browser Print/Save as PDF; ensure A4 layout and print-only styling; verify ST-0018 example.

Acceptance: professional readable output, no clipped columns, partial payment is clear, and historical item snapshots are unchanged.

## Phase 8 — Bills page

Tasks: searchable/filterable bill list; bill details/preview; print/PDF; links to customer and payment history; appropriate payment action access without clutter.

Acceptance: list/details use consistent demo data; filters work; old invoice snapshots remain stable.

## Phase 9 — Payments page and demo payment recording

Tasks:
1. Add Total Payments, Received This Month, Outstanding, Customers with Due cards.
2. Add customer/mobile search and status/customer filters.
3. Add customer payment table with Total Bills, Total Amount, Paid, Due, Status.
4. Add exactly two primary actions on eligible rows: Record Payment and Payment Reminder.
5. Build Record Payment modal with bill context, amount, date, optional method/reference.
6. Update demo payment history and outstanding balance.
7. Preserve payment records; handle fully paid and partially paid states.
8. Keep payment actions off the Customers list.

Acceptance: partial payment reduces the correct due; fully paid becomes zero due; payment history remains; cards and table reconcile.

## Phase 10 — WhatsApp reminder simulation

Tasks:
1. Add Payment Reminder action for eligible outstanding balances.
2. Show customer, mobile, bill/due context, and message preview.
3. Allow a simulated action and log Demo previewed/Demo queued.
4. Clearly explain that no real WhatsApp message was sent.
5. Do not add Meta API, credentials, webhooks, or provider calls.

Acceptance: correct customer and balance are shown; simulated activity is logged; UI never claims delivery.

## Phase 11 — Reports and settings

Tasks: demo reports with date filters; business profile/settings screens; invoice preferences; logo preview/upload UI if required; derive reports from demo data.

Acceptance: reports reconcile with bills/payments; settings are demo-only.

## Phase 12 — QA, client presentation and explicit approval

Tasks:
1. Run unit/component tests and production build.
2. Test all routes, forms, validation, empty/error states, and desktop/mobile layouts.
3. Test full flow: dashboard → categories/products → customer selection → bill creation → print/PDF → partial payment → Payments → reminder preview/simulation → reports → reset demo data.
4. Fix regressions and prepare client demo notes.
5. Present what is included and what is not included.

**Hard gate:** Do not begin backend or MongoDB work until the client explicitly approves the demo, scope, and backend stage. Record approval, approved features, change requests, pricing/scope changes, and authorization to proceed. Demo approval is not approval for real WhatsApp.

# Stage B — Backend and MongoDB, only after client approval

## Phase 13 — Backend architecture and data model

Design and obtain approval for:
- Express app structure, configuration, validation, errors, API conventions.
- MongoDB/Mongoose models: Businesses, Users, Memberships, Categories, Products, Customers, Bills, Payments, MessageLogs, Subscriptions, AuditLogs.
- Authentication/session strategy and SaaS Admin/Owner/Staff permissions.
- Tenant resolution, business-scoped invoice numbering, payment concurrency/idempotency.
- Indexes, pagination, reporting, migration/seeding, audit, backups, and test plan.

**Tenant isolation is mandatory:**
- Every tenant-owned record has required `businessId`.
- Derive business context from authenticated server-side session and validated membership.
- Never trust client-supplied businessId from body/query/URL/local storage for authorization.
- Scope every read/write/update/delete/ID lookup/count/report/export/aggregation/job to the authenticated business.
- Validate referenced customer/product/category/bill/payment belongs to the same business.
- Tenant A must never access or reference Tenant B data.
- Category uniqueness and invoice numbering are business-scoped.
- Frequently Sold uses only that business's eligible bill history.
- Server recalculates bill totals and balances.
- Historical bill items preserve product name/unit/rate snapshots.
- Protect concurrent/duplicate payment operations.
- Restrict and audit SaaS Admin access to tenant financial/customer records.

Deliverables: approved architecture, model relationships, API plan, permission matrix, threat checklist, test plan.

**Gate:** no backend implementation until architecture approval.

## Phase 14 — Backend foundation, authentication and onboarding

Tasks: create JavaScript Express server; validate environment config; centralized errors/request validation; connect MongoDB; implement Business/User/Membership; secure authentication/session; SaaS Admin business onboarding; initial Owner membership; role middleware; audit logs; health checks and safe seed scripts.

Acceptance: unauthenticated requests rejected; no secrets committed; client cannot switch tenant by changing request input; controlled onboarding works.

## Phase 15 — Tenant isolation and security proof

Tasks: tenant-scoped service/repository patterns; server-derived business context; required businessId; indexes; direct cross-tenant ID tests; cross-tenant references; search/count/report/export/Frequently Sold isolation; Owner/Staff boundaries; SaaS Admin access/audit tests.

**Do not proceed to feature APIs until automated tests prove Tenant A cannot read, update, delete, or reference Tenant B data.**

## Phase 16 — Categories and products APIs

Tasks: Category model with businessId, display name, normalized name, active status and audit fields; tenant-scoped uniqueness; Owner-authorized CRUD/lifecycle; safe deletion/reassignment; Product model and CRUD; same-tenant category validation; search/filter/pagination; active-state rules; historical snapshots; Frequently Sold service/API from eligible saved bills.

Acceptance: cross-tenant references rejected; same category name may exist in different businesses; duplicate within one business blocked; popularity is calculated from that tenant's history.

## Phase 17 — Customers APIs

Tasks: tenant-scoped Customer model; create/update/list/search/detail; safe name/mobile matching; ambiguity handling; pagination/filters; tenant-scoped customer history; ensure bill-flow draft customer is not persisted before successful bill creation when applicable.

Acceptance: cross-tenant customer IDs rejected; matching does not silently choose ambiguous records.

## Phase 18 — Bills and invoice APIs

Tasks: Bill model and item snapshots; business-scoped invoice numbering; create/detail/list/search/filter; validate customer/products belong to tenant; validate quantities/rates/adjustments; server-authoritative totals; status/cancel/void rules; invoice data for existing print frontend.

Acceptance: totals recalculated on server; unique per-business invoice numbers; stable historical snapshots; full/partial/unpaid bill tests pass.

## Phase 19 — Payments and balances APIs

Tasks: Payment model with businessId and references; record payment API; validate amount against current due; preserve separate payment records; customer/payment history; outstanding balance APIs; duplicate/concurrent operation protection and idempotency; Payments filters and summaries.

Acceptance: no over-collection/corrupted balances from duplicate or concurrent requests; payment history retained; tenant tests pass.

## Phase 20 — Dashboard and reports APIs

Tasks: dashboard summaries, sales/billing reports, received/outstanding summaries, date filters, pagination, tenant-scoped aggregation.

Acceptance: reports reconcile with bills/payments; cross-tenant aggregation tests pass.

## Phase 21 — Frontend integration with production APIs

Tasks: API client and environment configuration; auth/session handling; replace demo data page by page; loading/error/retry/empty/unauthorized states; preserve approved UI; disable demo mutations in production; end-to-end tests.

Acceptance: production pages use MongoDB-backed APIs; no silent fake-data fallback; tenant isolation and invoice format preserved.

# Stage C — Real WhatsApp through Meta API, separately approved

## Phase 22 — WhatsApp discovery and approval

Confirm the client explicitly wants real messages. Verify Meta Business Portfolio, WhatsApp Business Account, phone number readiness/ownership, business verification/display name as applicable. Define bill notification and user-triggered reminder types, consent/opt-out, approved templates and applicable Meta rules, languages, costs, billing ownership, rate limits, and support. Obtain written approval for messaging and costs.

**Gate:** no Meta connection or real message until scope approval and account readiness.

## Phase 23 — Meta WhatsApp Business Platform Cloud API

Tasks:
1. Implement backend-only provider module.
2. Store tokens/secrets only in secure server-side configuration.
3. Send approved templates for bill notifications/reminders.
4. Enforce consent and opt-out.
5. Validate recipient and template variables.
6. Add idempotency to prevent duplicate messages.
7. Verify webhooks and process provider status updates.
8. Store tenant-scoped message logs linked to business/customer/bill/initiating user.
9. Distinguish Queued, Accepted, Sent, Delivered, Read, Failed.
10. Retry only under documented safe rules.
11. Do not schedule repeated reminders unless explicitly approved.
12. Add audit logs, monitoring, and UI status/error handling.

Acceptance: secrets stay server-side; consent/template rules enforced; duplicates prevented; webhook evidence validated; UI never claims delivery/read without provider evidence; tenant credentials/data cannot cross.

## Phase 24 — Production readiness and pilot launch

Tasks: production database/backups/indexes/monitoring; separate deployment environments; structured logs/error monitoring; rate limiting/security headers; invoice/payment concurrency tests; Meta failure/webhook tests if approved; migrate only client-approved Sarthak Traders data; owner/staff training; support and restore procedures; controlled pilot.

Acceptance: production/demo separation, documented recovery, security/regression tests pass, client signs off on pilot.

## 5. Suggested navigation

1. Dashboard
2. Products
3. Customers
4. Bills
5. Payments
6. Reports
7. Settings

Make Create New Bill easy to access from Dashboard and Bills.

## 6. Demo seed data

Suggested editable demo categories: Cement, Steel, Sand, Aggregate, Bricks, Other. These are seed examples only, not a hardcoded permanent list.

Use fictional product prices/units and fictional customer records. Suggested demo customer names: Rahul Patil, Priya Sharma, Rakesh Yadav, Sneha Gupta, Amit Kumar, Vikash Singh. Use clearly fictional mobile numbers and never use real customer personal data without authorization.

## 7. Global checklist

### Demo
- [ ] JavaScript only.
- [ ] Responsive layout and consistent navigation.
- [ ] Demo Mode indicator and Reset Demo Data.
- [ ] Fictional data only.
- [ ] Dynamic Owner-managed categories.
- [ ] Frequently Sold derived from demo bill history.
- [ ] Category browsing does not clear cart.
- [ ] Invoice is A4-friendly and shows paid/due/status.
- [ ] Payments page has Record Payment and Payment Reminder.
- [ ] Customers list has neither payment action.
- [ ] Reminder is simulated; no real message sent.
- [ ] Payments/reports reconcile.
- [ ] Tests and production build pass.

### Backend
- [ ] Required businessId on every tenant-owned record.
- [ ] Server-derived tenant context.
- [ ] All queries and aggregations tenant-scoped.
- [ ] Cross-tenant ID/reference tests pass.
- [ ] Owner/Staff permissions enforced server-side.
- [ ] Server-authoritative financial calculations.
- [ ] Payment concurrency/idempotency handled.
- [ ] Business-scoped invoice numbering.
- [ ] Historical item snapshots preserved.
- [ ] Secrets protected; sensitive actions audited.

### WhatsApp
- [ ] Separate written client approval.
- [ ] Meta account/phone readiness confirmed.
- [ ] Consent/opt-out and approved templates handled.
- [ ] Tokens stored server-side only.
- [ ] Idempotency and webhook verification.
- [ ] Status reflects provider evidence.
- [ ] No unapproved recurring reminders.
- [ ] Message logs tenant-scoped and audited.

## 8. Required phase handoff report

At the end of each phase, report:
- Phase number/name and status: Complete / Blocked / Needs review.
- Implemented features.
- Exact files created/changed.
- Routes/screens affected.
- Exact tests/build commands and results.
- Known issues and unfinished work.
- Decisions requiring approval.
- Proposed next phase and why it is safe to proceed.

Do not automatically start the next phase.

## 9. First instruction to Antigravity

Start with **Phase 0 only**. Inspect the current workspace, Git status, Node/npm versions, scripts, frontend/backend/database setup, routes, pages, reusable components, styling, and assets. Report the existing state, risks, and a proposed frontend-only architecture and sequence for Phases 1–12.

**Do not write or modify application code in Phase 0. Do not connect MongoDB. Do not implement Meta WhatsApp API. Wait for approval before Phase 1.**

## 10. Non-negotiable sequence

1. Inspect and plan.
2. Build frontend demo with demo data.
3. Complete categories, product browsing, and Frequently Sold.
4. Complete billing and invoice print/PDF.
5. Complete Payments with Record Payment and simulated Payment Reminder.
6. Complete reports/settings and demo QA.
7. Present demo and obtain explicit client confirmation.
8. Approve backend architecture.
9. Build Express backend and MongoDB.
10. Prove tenant isolation and financial correctness.
11. Integrate frontend with production APIs.
12. Obtain separate approval for actual WhatsApp.
13. Integrate Meta WhatsApp Cloud API.
14. Complete production readiness and pilot launch.

**Never treat demo approval as automatic approval for real WhatsApp messaging.**
