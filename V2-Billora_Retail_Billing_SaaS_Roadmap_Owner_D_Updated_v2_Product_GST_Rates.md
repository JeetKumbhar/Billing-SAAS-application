# Billora — Complete Multi-Tenant Retail Billing SaaS Roadmap

**Working product name:** Billora  
**First pilot business:** Sarthak Traders  
**Technology:** JavaScript only — React, Vite, existing frontend styling system, Node.js, Express.js, MongoDB, Mongoose  
**Product model:** One shared SaaS application for multiple independent businesses, with a separate SaaS Admin Console and isolated Business Owner workspaces.

## 1. Goal and delivery strategy

Build a reusable multi-tenant retail billing SaaS that can be provided to many independent business owners. The SaaS Admin (platform operator) must be able to onboard and manage businesses and owners, control subscriptions, monitor high-level usage, and review platform activity. Each Business Owner must manage only their own business data.

Development is split into three approval-controlled stages:

1. **Frontend demo:** Complete the Business Owner application, separate SaaS Admin Panel, and product-image experience using fictional demo data. Product uploads remain local/demo-only. WhatsApp reminders are simulated only.
2. **Backend and SaaS platform:** After demo review and explicit approval, build the shared Express/MongoDB backend, production authentication, tenant isolation, complete Admin APIs, subscriptions, billing, payments, reporting, secure Cloudinary product-image upload/delivery APIs, and frontend integration.
3. **Real WhatsApp automation:** After separate approval and Meta account readiness, integrate the official WhatsApp Business Platform Cloud API. The system should send approved payment reminders on behalf of the relevant business, using that business's configured WhatsApp identity and customer consent.

Demo approval is not automatic approval for backend scope, paid services, or real WhatsApp messages. Real WhatsApp sending requires a separate approval gate.

## 2. Mandatory development rules

- Use JavaScript and JSX only. Never create `.ts` or `.tsx` files.
- Preserve the actual styling system already present in the repository. Do not introduce Tailwind or another styling framework if the current project uses plain CSS, unless separately approved.
- Use React + Vite on the frontend and Node.js + Express + MongoDB + Mongoose for the backend, adapting to the existing repository.
- Work one phase at a time. Do not begin the next phase without review and explicit approval.
- Inspect the current workspace and Git status before changing code. Preserve working functionality and avoid unrelated rewrites.
- Use fictional demo data during frontend-only phases. Clearly label Demo Mode and provide a reset action.
- Demo actions must never imply that real payments or real messages occurred.
- Do not connect production MongoDB, implement production APIs, or send real WhatsApp messages during frontend demo phases.
- Never expose database credentials, session secrets, Meta tokens, webhook secrets, or other credentials in frontend code or source control.
- Add appropriate tests and run the production build for each meaningful phase.
- At each phase end, report features, exact files changed, tests/build commands and actual results, limitations, unresolved decisions, and the next proposed phase.
- Do not silently change the roadmap. Explain deviations and wait for approval.
- Do not claim a feature is secure merely because its frontend route or button is hidden. Production authorization must be enforced on the backend.

## 3. Product decisions and global requirements

### 3.1 Roles and access

**SaaS Admin (platform-level role):**
- Signs in to a separate Admin Console.
- Creates and manages businesses and their initial owners.
- Activates, suspends, and reactivates businesses.
- Manages owner accounts and ownership transfers.
- Creates subscription plans and assigns/manages subscriptions.
- Views high-level business usage and platform status.
- Reviews platform audit history and operational alerts.
- Does not automatically receive unrestricted access to tenant customer, invoice, or financial records.

**Business Owner (tenant-level role):**
- Accesses only their own business workspace.
- Manages business profile, products, categories, customers, bills, payments, reports, staff, and business integrations.
- Manages the business's WhatsApp configuration and reminder preferences, subject to platform/provider controls.

**Staff (tenant-level role):**
- Optional accounts linked to one business through a Membership.
- Permissions are explicit and limited to assigned tasks.
- Staff cannot access another business or platform-level Admin features.

Initial onboarding is controlled by the SaaS Admin. No public self-registration in the initial release unless later approved. Each business has exactly one primary owner at a time. Ownership transfer is an explicit audited operation; never silently replace an owner.

### 3.2 Multi-tenant product principles

- One shared application and backend serve all businesses; do not create a separate codebase/deployment per shop.
- Each business has an isolated workspace and tenant-owned records.
- Sarthak Traders is the first pilot, not a hard-coded special case.
- Business-specific identity, invoice settings, units, categories, WhatsApp configuration, and subscription settings are configurable.
- Shared MongoDB collections are acceptable initially, provided every tenant-owned record and every access path is strictly tenant-scoped.
- SaaS Admin APIs and Business APIs have separate authorization boundaries.
- Admin support access to tenant data, if ever required, must be purpose-limited, time-limited where practical, explicitly authorized, and audited.

### 3.3 Products and owner-managed categories

Product fields:
- Name — required.
- Category — required for the approved product workflow.
- Unit — required; support standard units and Other/custom unit.
- Selling rate — required and treated as the saved default selling rate.
- HSN/SAC code and product-specific configured GST rate where the business enables GST invoicing. GST rate is stored per product, is not globally fixed at 18%, and must be validated/configured by the business with qualified tax guidance. Retain the applied rate and tax details as immutable bill-line snapshots.
- Description — optional.
- Active status — optional/default active.
- Product image — optional primary image; supported upload formats/limits are enforced by both frontend and backend. Image metadata is stored with the Product; binary files are stored in Cloudinary in production.
- Do not add a separate Brand field; include brand in product name where relevant.
- Initial Products page pagination: 8 products per page.

Categories are managed by the Business Owner, not hardcoded:
- Create, rename, activate/deactivate, and safely delete categories.
- Trim names and prevent case-insensitive duplicates within the same business.
- Do not delete a category while products reference it; require safe reassignment or another approved resolution.
- Deactivation does not delete products or historical invoice data.
- Products in inactive categories cannot be added to new bills until reassigned or the category is reactivated.
- A product may reference only a category belonging to the same business.

### 3.4 Create New Bill product browsing

- Show **All Products** first.
- Generate additional tabs dynamically from the business's active categories.
- Each category tab shows active products assigned to that category.
- Keep search available as a secondary lookup.
- Product cards show name, selling rate, unit, and direct Add action.
- Add immediately places the product in the current bill/cart.
- Switching tabs or changing search must not clear the cart.
- Desktop: catalogue and cart side by side where practical.
- Mobile: cart accessible through a clear expandable drawer.
- Cart supports quantity edits and item removal.

### 3.5 Frequently Sold

- Frequently Sold is automatically generated, not an Owner-created category.
- Display it at the top of All Products only.
- In demo, calculate it from seeded demo bill history and label it demo-derived.
- In production, calculate it from successfully saved bills belonging only to the authenticated business.
- Initial suggested history window: last 30 days; confirm final window and ranking rules during backend architecture.
- Prefer ranking by distinct eligible bills containing a product; do not compare raw quantities across incompatible units.
- Exclude cancelled/void bills. Define returns and exceptional states before implementation.
- Hide the section or show a useful empty state when no qualifying history exists.
- Avoid duplicate display between Frequently Sold and regular All Products.

### 3.6 Customers

- Dedicated Customers page with search and useful customer details: name, mobile, address, and relevant bill/payment summaries.
- Bill creation lookup supports customer name or mobile.
- When a match is found, show it and require explicit selection; do not silently attach a customer.
- If no match exists, show **No Customer Found** and **Create New Customer**.
- A new customer entered during bill creation remains a draft until the bill saves successfully; cancellation/failure must not leave an orphan customer.
- Do not put Record Payment or Payment Reminder buttons on the Customers list.

### 3.7 Bills and invoice format

- Dedicated bill creation workflow at `/billing/new`.
- Support item quantity edits/removal, full payment, partial payment, and unpaid bills.
- Show Subtotal, Grand Total, Amount Paid, Balance Due, and status: Paid, Partially Paid, or Due.
- Support a per-bill GST/Non-GST choice before finalization. In GST mode, calculate tax independently for every bill line using that product's configured GST rate; aggregate totals by rate and tax component. In Non-GST mode, charge no GST while preserving product tax configuration. Other discounts/charges remain out of scope unless separately approved.
- In production, calculate financial totals on the server; never trust client-submitted totals.
- Store product name, unit, default rate, final applied rate, HSN/SAC and applicable tax snapshots on bill items so later product edits do not change historical invoices.
- Allow a bill operator to override the selling rate independently on every bill line. The override applies only to that bill line and must never silently update the Product's saved default selling rate.
- Support GSTIN invoice mode for businesses configured as GST-registered, while retaining the existing non-GST invoice mode for other businesses.
- Provide Print / Save as PDF through browser print in the demo.
- Invoice must be clean, professional, A4-friendly, with sensible margins and no clipped columns.
- Invoice fields: business name/contact/address/logo; invoice number/date; customer details; item description, quantity, unit, rate and line amount; subtotal and approved adjustments; Grand Total, Amount Paid, Balance Due, Payment Status; optional configured notes/terms.
- Hide app navigation and action buttons when printing.
- Fictional reference invoice: ST-0018, Rahul Patil, Grand Total ₹27,500, Amount Paid ₹15,000, Balance Due ₹12,500, Partially Paid.

### 3.8 Bills page

- Searchable/filterable bill list showing bill number, customer, date, total, paid, due, and status.
- Bill detail/preview and print/PDF actions.
- Provide access to relevant payment actions without clutter; Payments page is the main place for payment actions.

### 3.9 Payments page

- Dedicated Payments page for tracking collections and outstanding dues.
- Summary cards: Total Payments, Received This Month, Outstanding, Customers with Due.
- Search by customer name/mobile; filters such as status and customer.
- Table columns: Customer, Mobile Number, Total Bills, Total Amount, Paid, Due, Status, Actions.
- Eligible customer rows have exactly two primary actions: **Record Payment** and **Payment Reminder**.
- Record Payment opens a modal/form with customer/bill context, amount, date, and optional payment method/reference. Validate against outstanding amount.
- Demo recording updates demo payment history and due balances only. Preserve earlier payment records.
- Disable/de-emphasize actions that do not apply, such as reminders for customers with no outstanding balance.
- Do not put these actions on the Customers list.

### 3.10 WhatsApp reminder demo

- Payment Reminder opens a preview for the selected customer with mobile number, relevant bill, and correct outstanding amount.
- Example fictional copy: “Hello Rahul, this is a payment reminder from Sarthak Traders. Our records show an outstanding balance of ₹12,500 against your bill. Please contact us if you have already made the payment. Thank you.”
- User may simulate the action. Log **Demo previewed** or **Demo queued**.
- Clearly state that no real WhatsApp message was sent.
- Never show Sent, Delivered, or Read for simulated messages.
- No Meta credentials, webhooks, provider calls, or real messaging in demo phases.

### 3.11 Business dashboard, reports and settings

- Dashboard: sales/billing summary, received amount, outstanding dues, recent bills, and shortcuts.
- Reports: useful business summaries with date filters.
- Settings: business name, contact details, address, logo preview/upload UI if needed, invoice preferences, optional GST profile, inventory settings where enabled, and later WhatsApp settings.
- Figures should be derived consistently from demo data and clearly marked as demo figures.


### 3.12 Owner D — bill-line rate overrides
- Every bill item must have an editable applied rate, prefilled from the Product's saved default selling rate.
- Editing the rate affects only the current bill line. It must not update the Product's saved default rate automatically.
- Persist the final applied rate as part of the immutable bill-item snapshot, together with product name, unit, and applicable tax details.
- Recalculate line amount, taxable value, tax and bill totals from the final applied rate using server-authoritative calculations in production.
- Where audit history is available, record the actor, timestamp, original default rate and applied override rate.

### 3.13 Owner D — mandatory stock tracking for all products
- Inventory is an optional Billora module for other businesses. For Owner D's business, inventory is enabled and every active product is stock-tracked; do not show a per-product inventory-off switch for this tenant.
- Track on-hand quantity and a configurable low-stock threshold in the product's selected unit.
- Finalized bills deduct stock exactly once. Draft bills, previews, cart edits and failed bill saves must not change stock.
- Provide stock-in and manual stock-adjustment workflows with a required reason. A full supplier/purchase-order module is not implied by this requirement.
- Show available stock and low/out-of-stock status in Products and the bill product selector.
- Keep an append-only stock movement history with movement type, quantity delta, before/after quantity, product/unit, linked bill or reference, reason, actor and timestamp.
- Prevent overselling by default: block finalization when requested quantity exceeds available stock. Any negative-stock override requires a separately approved policy.
- Bill finalization and stock deduction must be atomic/concurrency-safe and idempotent.

### 3.14 Owner D — GSTIN invoice support
- Add a configurable GST profile to the business: GSTIN, registered/legal business name, business address, state and state code, and invoice series/prefix.
- Support optional customer GSTIN, billing address, state and place-of-supply details.
- Every GST-enabled product stores its own configured GST rate and HSN/SAC where required. Never apply a fixed 18% bill-wide rate or silently default an unconfigured product to 18%.
- Support mixed product GST rates on one invoice. Calculate each line independently using its product GST-rate snapshot and final applied selling rate; aggregate taxable values and taxes by rate. Apply intra-state CGST + SGST or inter-state IGST per applicable place-of-supply rules. Tax-inclusive/exclusive pricing, rounding and precision must be explicitly specified and CA-reviewed before production.
- GST invoices should show business GSTIN, customer GSTIN when supplied, HSN/SAC, place of supply/state, taxable value, tax rates and breakup, invoice number/date, totals, amount paid and balance due.
- Keep non-GST invoices available for businesses that do not use GST invoicing.
- Use fictional/test GSTIN values in demo data. Do not use a real GSTIN without authorization.
- GST invoice generation does not imply GSTN authorization, e-invoicing, e-way bill integration or government approval. Those require separate scope and any applicable approvals.

### 3.15 Owner D — automatic WhatsApp invoice PDF delivery
- Owner D wants the invoice PDF automatically sent to the customer's WhatsApp number after every successfully saved bill.
- Keep automatic invoice delivery as a separate business-level setting from payment-reminder automation.
- In the frontend demo, show only a clearly labelled simulated queued event; never claim that a real message was sent or delivered.
- In production, enqueue delivery only after the bill, payment state and any inventory movements have committed successfully.
- Generate/send the invoice PDF as a WhatsApp document attachment, subject to current Meta platform capabilities and policies.
- WhatsApp, PDF-generation or provider failures must not roll back the saved bill, payment or stock deduction.
- Use a durable outbox/queue, idempotency keys, retry/backoff and tenant-scoped message history to prevent duplicate sends.
- Send only when the business has enabled automatic invoice delivery, the customer number is valid, and required consent/provider eligibility is satisfied.
- Preserve the original invoice PDF as an immutable record. Later payments must not rewrite the original invoice; payment reminders/statements must use the latest outstanding balance.

---

# 4. Development roadmap

The phase numbering below is authoritative for this revised roadmap. Phases 0–11 preserve the original frontend scope and sequence. Phase 12 adds the SaaS Admin frontend. Phase 13 adds product-image support; new Phase 14 adds Owner D's line-rate editing, inventory, GSTIN invoice and simulated automatic WhatsApp invoice-PDF features. Phase 14.1 adds the offline Sarthak Traders invoice format, per-bill GST/Non-GST selection and product-wise GST rates; Phase 15 is the complete QA and approval gate.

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

Acceptance: all routes render; desktop/mobile layouts work; no TypeScript, production backend, or MongoDB added.

## Phase 2 — Demo data and demo-mode store

Tasks:
1. Define demo data for business profile, mock users, categories, products, customers, bills/items, payments, and reminder activity.
2. Seed believable fictional Sarthak Traders data, including ST-0018.
3. Create one predictable demo data service/store used by all pages.
4. Support safe demo mutations for products, categories, customers, bills, and payments as phases implement them.
5. Use browser-local persistence only if useful for the demo; treat it as disposable, not production storage.
6. Add Reset Demo Data and clear Demo Mode labels.

Acceptance: pages share consistent demo data; refresh does not create duplicate records; reset restores seed state.

## Phase 3 — Business Dashboard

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

## Phase 12 — SaaS Admin Panel (Frontend Demo)

**Purpose:** Build a separate platform-level Admin Console to manage multiple businesses and their owners. This is not part of the Business Owner workspace.

### 12.1 Admin entry, layout and navigation
- Add a separate Admin entry point and demo-only Admin access screen.
- Suggested routes: `/admin/login`, `/admin/dashboard`, `/admin/businesses`, `/admin/businesses/:id`, `/admin/owners`, `/admin/subscriptions`, `/admin/activity`, `/admin/settings`.
- Create a separate Admin layout, sidebar, topbar, notification bell, and responsive navigation.
- Keep existing Business Owner routes and layout intact.
- Use the existing project's styling system; do not introduce an unnecessary second design system.
- Clearly label all actions as demo-only. No real authentication in this phase.

### 12.2 Admin dashboard
- Summary cards: Total Businesses, Active Businesses, Suspended Businesses, Pending Activation, Total Owners, Active Subscriptions, Trial Subscriptions, Expired Subscriptions.
- Business registration/growth chart for the last six months.
- Subscription status distribution.
- Recent business registrations with owner, plan, date, status, and detail link.
- Recent Admin Activity.
- Notifications for subscriptions expiring soon (demo rule: within 14 days), expired subscriptions, and pending activation.
- All metrics and charts must derive from the same shared demo data.

### 12.3 Business management
- Seed at least 12 fictional businesses, including Sarthak Traders, with varied business types, plans, statuses, registration dates, and usage metrics.
- Business table columns: Business ID, Business Name, Business Type, Primary Owner, Email, Phone, Plan, Registration Date, Expiry Date, Business Status, Actions.
- Search by business name, owner name, email, or phone.
- Filter by status and plan; sort; paginate; clear filters.
- Create Business form: business name/type/contact, optional email/address, initial owner name/email/mobile, subscription plan, start date, duration/expiry, initial status.
- Creating a business creates its initial primary owner in demo state. Generate a unique demo ID.
- Validate required fields, email, and mobile. Do not send real email or create real credentials.
- Edit business details; activate, suspend, and reactivate businesses with confirmation dialogs.
- Require a reason for suspension and add all successful actions to Admin Activity.
- Suspending a business must not delete its data.

### 12.4 Business details and usage overview
- Business profile, registration date, status, primary owner, and contact information.
- Subscription plan, start/end dates, status, remaining days.
- High-level usage only: product count, customer count, bill count, payment count, staff count, and storage estimate.
- Show usage against plan limits with progress indicators.
- Do not expose customer names, invoice contents, payment details, or tenant financial records in the Admin Console.
- Show business-specific administrative activity.
- Provide Edit Business and Manage Subscription actions.

### 12.5 Owner management
- Owner table: Owner ID, Name, Email, Mobile, Associated Business, Created Date, Account Status, Actions.
- Search/filter/pagination and owner details.
- Create an owner only for a business that has no primary owner, or as part of new business creation.
- Enforce exactly one primary owner per business at a time.
- Provide a distinct Transfer Ownership workflow for a business that already has an owner. Never silently replace an owner.
- Transfer workflow: show current/new owner, require confirmation and reason, preserve the previous owner record and historical membership, update the primary owner, and add an audit/activity entry.
- Edit owner contact/profile information; activate/disable account with confirmation.
- Do not delete historical owner records or associated business data.
- Do not allow a normal owner to be assigned as primary owner of multiple businesses in this initial product model.

### 12.6 Subscription management
- Seed Starter, Growth, and Professional plans with configurable demo prices and limits.
- Plan fields: name, monthly/annual price, product limit, staff limit, storage limit, feature set, active/inactive status.
- Display plan cards or comparison table.
- Subscription table: business, owner, plan, start date, expiry date, status, actions.
- Assign/change plan, extend expiry, activate, suspend, and mark expired in demo state.
- Business status and subscription status are independent.
- Confirm changes and record them in Admin Activity.
- No payment gateway, real subscription billing, automatic collection, or renewal charging in this phase.

### 12.7 Admin activity and notifications
- Activity table: ID, date/time, admin actor, action, related business, related owner, description.
- Include business creation/edit/activation/suspension, owner creation/edit/disable/transfer, plan assignment/change, expiry extension, and status changes.
- Search and filter by action, date, business, and owner.
- New successful demo actions append entries. Do not provide edit/delete controls.
- Notification bell opens relevant alerts and navigates to the related business/subscription.

### 12.8 Demo data and functional requirements
- Centralized demo store for businesses, owners, plans, subscriptions, usage snapshots, notifications, and audit events.
- Seed at least 12 businesses, corresponding owners, several plans, mixed subscription statuses, and at least 15 activity entries.
- Every create/edit/status/ownership/subscription action updates shared state and all dependent dashboard/list/detail views.
- Add Reset Admin Demo Data, with a confirmation prompt. Do not reset the Business Owner demo store unless explicitly designed and approved.
- Implement working navigation, search, filters, sorting, pagination, forms, validation, confirmation dialogs, notifications, responsive states, and useful empty states.
- No backend, MongoDB, real authentication, invitations, password resets, email, payments, or real WhatsApp in this phase.

### 12.9 Phase 12 acceptance
- Admin Console is separate from Business Owner workspace.
- All Admin routes and navigation work.
- Dashboard metrics reconcile with seeded and modified demo data.
- Create/edit business and owner actions work.
- Exactly one primary owner per business is enforced in demo logic.
- Ownership transfer is explicit and audited.
- Business and subscription statuses remain independent.
- Usage metrics and plan limits display correctly.
- Activity history is append-only from the UI.
- Existing Phases 1–11 still work.
- No TypeScript, backend, MongoDB, or real integrations introduced.

## Phase 13 — Product images in the Business Owner frontend (demo only)

**Client requirement:** The current Products page and Create New Bill catalogue are text-only. Add product images so the Owner/staff can identify products visually and add the correct item to a bill quickly. The supplied screenshots show the current Add Product modal and `/billing/new` product cards; preserve the existing layout and extend it rather than redesigning the application.

### 13.1 Add/Edit Product image field
- Add an optional **Product Image** field to both Add Product and Edit Product forms.
- Allow the user to select an image from their device; on supported mobile browsers, allow taking a photo through the native file picker/camera flow.
- Show a preview before saving.
- Support replacing an existing image and removing it.
- Show clear validation for unsupported file types and files over the agreed demo limit.
- Use a sensible demo limit (suggested: 5 MB) and accept common formats: JPEG, PNG, and WebP. Do not accept SVG or executable formats as product uploads.
- Keep image optional: products without an image must remain valid and show a consistent placeholder/fallback.
- Preserve all existing product fields, validation, category logic, active status, and edit behavior.

### 13.2 Product list and bill catalogue presentation
- Show a small thumbnail in each Products table/list row, with consistent dimensions and object-fit behavior.
- Show a clear image on each product card in `/billing/new`, above or beside the product name, rate, unit, and Add action.
- Apply the same visual treatment to Frequently Sold cards.
- Keep cards compact and scannable; image must not push the Add action below the fold unnecessarily.
- Preserve responsive layouts, search, category tabs, filters, pagination, and the cart.
- Adding a product by clicking its card/Add button must continue to add the correct product; clicking/previewing an image must not accidentally add it.
- Use a fallback placeholder for missing/broken images and accessible alt text based on product name.

### 13.3 Demo image handling
- Use local demo assets or browser-local object URLs for the frontend-only demo. Do not upload to a real cloud provider in this phase.
- Revoke temporary object URLs when replaced/removed or when the relevant preview is disposed, to avoid memory leaks.
- Ensure Reset Demo Data restores the seeded product-image state.
- Seed realistic, appropriately licensed or generated demo images for the existing fictional products. Do not scrape copyrighted product photography without permission.
- Keep image state in the same centralized demo store as product data; refresh behavior must match the existing demo persistence strategy.
- If browser-local persistence is used, avoid storing large base64 image strings in localStorage. Prefer small seeded asset paths or IndexedDB for user-selected demo files.

### 13.4 Image UX and accessibility
- Keep thumbnail sizes, card aspect ratios, borders, and fallback styling consistent.
- Provide keyboard-accessible controls, visible focus states, and labels for upload/replace/remove.
- Do not rely on image color alone to distinguish products; retain product name, unit, and rate.
- Handle slow-loading, missing, and invalid images gracefully.

**Acceptance criteria:**
- Owner can add a product with or without an image, preview it, edit/replace it, and remove it.
- Product images appear in the Products list, All Products, category results, and Frequently Sold.
- Images remain associated with the correct product after search, filtering, pagination, tab changes, and bill-cart interactions.
- Products without images display a clean fallback and remain fully usable.
- Existing product/category workflows and bill calculations continue to work.
- Demo reset restores the original seeded image state.
- No real storage provider, backend API, MongoDB, or production upload is introduced in this phase.

**Gate:** Complete this phase and review the image UX before beginning Phase 15 QA.

## Phase 14 — Owner D frontend demo enhancements

**Purpose:** Extend the existing Business Owner demo with the confirmed Owner D requirements before the complete QA/presentation gate. This phase remains frontend/demo-only and must not introduce production APIs, MongoDB, Cloudinary uploads, GSTN services or real WhatsApp messaging.

### 14.1 Bill-line rate editing
- In Create New Bill, prefill each item's editable rate from the product's saved default selling rate.
- Allow the operator to edit the rate independently for every bill line.
- Recalculate that line amount, subtotal, GST where enabled, grand total, amount paid and balance due immediately.
- Editing a line rate must not mutate the Product record or its saved default selling rate.
- When the bill is saved in demo state, retain the final applied rate in the bill-item snapshot.
- Show a subtle indication when a line uses an overridden rate; provide a reset-to-default action for that line.

### 14.2 Inventory UI and demo behavior
- Enable inventory for all products in Owner D's demo business.
- Add on-hand quantity, unit, low-stock threshold and stock status to Add/Edit Product while preserving the saved selling rate.
- Add stock-in and manual adjustment actions with required quantity and reason.
- Show stock quantity/status in the Products list and Create New Bill product cards.
- Block demo bill finalization when requested quantity exceeds available stock.
- Deduct stock only after a bill is successfully finalized; draft/cart changes and cancelled/failed saves must not affect stock.
- Add a stock movement/history view with opening balance, stock-in, adjustment and sale deduction entries.
- Make demo reset restore product stock and stock movement seed data.

### 14.3 GSTIN profile and GST invoice demo
- Add a GST section in Business Settings with fictional demo GSTIN, legal name, address, state/state code and invoice prefix.
- Add optional HSN/SAC and GST rate fields to product forms.
- Add optional customer GSTIN, billing address and state fields to customer create/edit and bill customer details.
- Add a GST/non-GST invoice mode for the Owner D demo business.
- Show GST invoice preview with taxable value, HSN/SAC, applicable tax rate and CGST/SGST or IGST breakdown using clearly labelled demo calculations.
- Keep the existing non-GST invoice preview available.
- Clearly label all GST values and calculations as demo data; do not imply GSTN validation, e-invoicing or e-way bill capability.

### 14.4 Automatic WhatsApp invoice PDF demo
- Add a separate Business Settings toggle for automatic invoice PDF delivery; do not merge it with payment reminder settings.
- After a successful demo bill save, append a simulated invoice-document queue event for the customer when the setting is enabled and the customer has an eligible mobile number.
- Show the generated invoice PDF/document name and a **Demo queued** state in the demo activity/message history.
- Never show Sent, Delivered or Read for this simulated event.
- Do not call Meta APIs, create credentials, register webhooks or send a real WhatsApp message.
- A simulated WhatsApp failure must not undo the demo bill or inventory deduction.

### 14.5 Phase 14 acceptance
- Every bill line rate is editable and line-specific.
- Editing an applied rate never changes the product's saved default selling rate.
- Stock is tracked for every product in Owner D's business; stock changes only after successful bill finalization.
- Overselling is blocked and stock movements are traceable in demo state.
- GST profile, product HSN/SAC, customer GSTIN fields and GST/non-GST invoice previews work with fictional demo data.
- Automatic invoice PDF delivery is independently configurable and only simulated.
- Existing phases 1–13 continue to work; desktop/mobile layouts, validation and demo reset are verified.
- No backend, MongoDB, Cloudinary production upload, GSTN service or real WhatsApp integration is introduced.

**Gate:** Review and approve the Owner D demo enhancements before proceeding to the complete QA phase.


## Phase 14.1 — Owner D invoice-format, GST/Non-GST selection and product-wise GST rates (frontend demo)

**Purpose:** Extend the completed Phase 14 demo before Phase 15 QA. This phase adds Owner D's offline Sarthak Traders invoice layout, a per-bill GST/Non-GST choice, and product-specific GST-rate configuration. It remains frontend/demo-only.

### A. Inspect and preserve the existing implementation
1. Inspect the current Phase 14 code, invoice/PDF generation, product form, bill creation page, tax utility, demo store and tests before editing.
2. Use the supplied offline Sarthak Traders bill as the primary PDF layout reference and the supplied Create New Bill screenshot as the current UI reference.
3. Preserve all completed Phase 0–14 behavior, including product images, inventory, editable bill-line rates, GSTIN profile, customer flow, payment tracking, demo WhatsApp queue and SaaS Admin.
4. Do not start backend work, connect MongoDB, call Meta APIs or add production credentials in this phase.

### B. Product-wise GST rate field in Add/Edit Product
1. Add a clearly labelled **GST Rate (%)** numeric input to Add Product and Edit Product forms.
2. Make it available for every product, alongside existing HSN/SAC configuration. Keep it visible and editable in the product details/edit workflow.
3. Support valid decimal percentages where the business's tax configuration permits them; validate finite values and a sensible range (0–100). Do not hardcode every product to 18%.
4. Provide configurable/common rate choices only as convenient suggestions, not as a substitute for validating the product's correct GST classification. Do not assume that a product's rate can be inferred from its category or name.
5. For a GST-enabled business, require a valid GST rate and HSN/SAC where required before that product can be included in a GST invoice. Show a clear validation message when configuration is missing.
6. Do not silently assign 18% to existing products. For demo seed products, use clearly identified illustrative rates only where the sample data explicitly defines them; otherwise mark the rate as “Not configured” and require the operator to set it before a GST invoice.
7. Non-GST billing must remain possible even when a product's GST rate is not configured.
8. Save the product GST rate in the demo data store and preserve it through edit, refresh and Reset Demo Data behavior.
9. Show the configured GST rate on product cards/details where useful, without cluttering the catalogue.

### C. GST calculation at bill creation — per line item, not one bill-wide rate
1. Remove the current assumption that every product is taxed at a fixed 18%.
2. In GST Invoice mode, read each selected product's configured GST rate and calculate tax independently for each bill line.
3. The bill's editable applied selling rate remains separate from the product's saved default selling rate. The line's taxable value and tax must use the final applied bill-line rate, not a stale default.
4. Preserve quantity, product, unit, applied rate and product GST rate when the operator switches between GST and Non-GST modes.
5. Show each bill line's GST rate and tax amount in the Current Bill view or an expandable line detail, and show a clear aggregate tax summary.
6. Group taxable values and tax totals by GST rate for the invoice summary when multiple rates are present. Do not incorrectly apply one blended rate to the entire bill.
7. For intra-state supplies, split each line's applicable GST into CGST and SGST according to the approved calculation rules. For inter-state supplies, calculate IGST. Do not show both IGST and CGST/SGST for the same taxable line.
8. Use the existing Phase 14 Place of Supply and GST calculation utility where possible. Refactor it into one shared calculation path rather than introducing competing tax calculators.
9. Keep tax-inclusive versus tax-exclusive pricing explicit. Preserve the currently approved demo assumption (GST added on top of entered rates) unless the existing implementation already supports a business-level inclusive-price setting; do not silently change the meaning of product rates.
10. Use consistent currency precision and rounding. Calculate line-level tax and invoice-level grouped totals deterministically; document the rounding rule and test it.
11. A Non-GST invoice must apply zero GST regardless of the product's configured GST rate. Do not delete or modify the product's configured GST rate when a Non-GST invoice is selected.
12. The GST/Non-GST choice is per bill, visible before Generate Bill, and may be changed before finalization. Switching modes must preserve products, quantities, edited rates, customer, transport, challan, vehicle and due-date fields while recalculating totals.

### D. Sarthak Traders offline invoice PDF format
Recreate the supplied printed invoice's structure in A4 portrait, black-and-white, print-friendly styling:
- Top header: proprietor name, “॥ श्री गणेशाय नमः ॥”, invoice heading, business mobile number.
- Main branding: Sarthak Traders name, building-material-suppliers tagline, business logo/mark where an authorized asset exists.
- Black address strip with white business-address text.
- Customer/invoice details in two columns: customer name, address, customer GSTIN; invoice number/date, transport name and payment due date.
- Product table in this order: Challan No., Vehicle No., HSN/SAC Code, Material Type, Size, Qty, Rate, GST %, Total. Include the GST % column so each line's tax classification is visible on GST invoices. On Non-GST invoices, either hide this column or label it clearly as reference-only; do not imply tax was charged.
- Bottom left: business GSTIN, PAN, reverse-charge status and total amount in Indian currency words.
- Bottom right: Basic Total, rate-wise tax summary and Grand Total. Use CGST + SGST for intra-state supplies, or IGST for inter-state supplies. For mixed rates, show grouped taxable/tax amounts by rate or a compact rate-wise summary.
- Footer: bank name, account number, IFSC, configurable payment terms/late-payment clause, “For SARTHAK TRADERS” and proprietor signature area.
- Correct the reference's duplicated CGST label: the second intra-state tax component must be SGST.
- Use business settings for all business-specific content. Do not hardcode Sarthak Traders credentials or bank details into reusable template logic.
- Use fictional/masked demo GSTIN and bank details unless the owner has explicitly authorized actual values.
- Support long item names and multi-page invoices; repeat table headings on later pages; prevent clipping/overlap.
- GST invoices use “TAX INVOICE” only when the business is configured and legally eligible for GST invoicing. Non-GST invoices use “INVOICE” and must not show GST as charged.

### E. Create New Bill form and workflow
1. Add a required per-bill selector **GST Invoice / Non-GST Invoice** inside the existing Current Bill panel, before Generate Bill.
2. Keep the existing product selection, categories, search, Frequently Sold and cart layout. Do not redesign the whole screen.
3. In GST mode, show taxable value and grouped CGST/SGST or IGST totals. In Non-GST mode, hide tax rows and show basic/grand total only.
4. Add optional bill-level fields: Transport Name, Challan Number, Vehicle Number and Payment Due Date. Keep the workflow compact and responsive.
5. Preserve existing customer selection/new-customer flow, partial payment and balance-due behavior.
6. Store invoiceType as GST or NON_GST in the demo bill. Store immutable bill-item snapshots including product name, unit, HSN/SAC, configured GST rate at sale, applied rate, quantity, taxable value, tax components and line total.
7. Generate the PDF from the saved bill snapshot. Later product name, rate, HSN/SAC or GST-rate edits must not rewrite historical invoices.
8. Keep inventory deduction behavior identical for GST and Non-GST invoices: successful bill finalization deducts stock once; drafts/previews do not.
9. Keep WhatsApp behavior simulated only. If auto invoice delivery is enabled in the demo, queue the final PDF/invoice type only after successful bill creation; never claim a real message was sent.

### F. GST/legal and data-quality safeguards
1. Product GST rate is a business-configured tax attribute; the owner must verify the correct HSN/SAC and rate with a qualified tax professional. Do not infer legal tax rates from product names or categories.
2. Do not imply GSTN authorization, e-invoicing, e-way bill support or government approval.
3. Do not let the client choose arbitrary tax totals. In this demo, centralize calculation logic; in production, Phase 25 must calculate and validate totals on the server.
4. Keep a clear distinction between a product's configured GST rate and the per-bill invoice type. Selecting Non-GST must never erase product tax configuration.

### G. Required demo tests and acceptance criteria
- Add/Edit Product saves and reloads different GST rates for different products.
- No product is silently assigned 18% when its GST rate is unknown.
- A mixed-rate GST bill calculates each line using its own rate and displays grouped rate-wise totals.
- Intra-state bill displays CGST + SGST; inter-state bill displays IGST only.
- Non-GST bill charges no GST even when products have configured GST rates.
- Missing product GST configuration blocks that product in GST mode with a clear message but does not block Non-GST billing.
- Changing a product GST rate after a bill is saved does not change the saved bill or its PDF.
- Changing an applied bill-line selling rate changes only that line and does not mutate the product's default rate.
- Switching GST/Non-GST preserves cart items, quantities, edited rates and bill metadata.
- Inventory is deducted once for both invoice types and not for drafts/failed saves.
- PDF matches the offline reference structure, includes per-line GST % for GST invoices, paginates correctly and prints cleanly on A4.
- Verify desktop and mobile behavior, including Current Bill panel and product form.
- Run all existing regression tests for Phases 0–14 and fix regressions.

**Deliverables:** updated Add/Edit Product UI, updated bill tax calculations and selector, Sarthak Traders-style PDF template, demo seed/data updates, tests and a phase handoff report.

**Gate:** Stop after Phase 14.1. Do not begin Phase 15 until the user reviews and approves the demo changes.


## Phase 15 — QA, complete demo presentation and approval gate

Tasks:
1. Run unit/component tests and production build.
2. Test every Business Owner and Admin route.
3. Test the full business flow: dashboard → categories/products → customer selection → bill creation → print/PDF → partial payment → Payments → reminder preview/simulation → reports → reset.
4. Test Owner D flow: edit individual bill-line rates → verify saved product defaults remain unchanged → stock-in/adjustment → finalize bill and deduct stock once → GST invoice preview → simulated invoice PDF queue event.
5. Test Admin flow: dashboard → create business/owner → edit business → suspend/reactivate → transfer ownership → change subscription → view usage → review activity → reset Admin demo.
6. Verify responsive layouts, validation, empty/error states, and cross-page state consistency.
7. Fix regressions and prepare client demo notes.
8. Present included features, exclusions, limitations, and backend scope for approval.

**Hard gate:** Do not begin production backend implementation until the client explicitly approves the demo, backend scope, and commercial terms. Demo approval does not authorize real WhatsApp messages.

# Stage B — Complete SaaS backend and production integration

## Phase 16 — Backend architecture, data model and API specification

### Product image architecture requirements
- Use **Cloudinary** as the product-image storage and delivery provider. This is the selected provider for this roadmap; do not substitute Cloudflare R2, local server disk, or MongoDB binary storage.
- Add product-image metadata to the Product model, not raw image bytes. Store fields such as Cloudinary `public_id`, `secure_url`, resource type, format, byte size, width/height if available, version, upload timestamp, and optional alt text.
- A product has zero or one primary image in the initial release. Design the model so multiple gallery images can be added later without forcing that scope now.
- Store image files in Cloudinary; do not store binary image data in MongoDB or rely on local server disk in production.
- Use a predictable Cloudinary folder convention such as `businesses/{businessId}/products/{productId}/`, with a server-generated unique public ID. Treat the folder/public ID as an organizational convention, not as the tenant authorization boundary.
- Define upload authorization, file validation, replacement, removal, orphan cleanup, and delivery/access policy around Cloudinary's upload and Admin APIs.
- Product catalogue images may use Cloudinary's normal secure delivery URLs. The backend must still authorize every operation that attaches, replaces, or deletes an image. Do not expose Cloudinary API secrets or Admin API credentials to the browser.
- Define limits for file size, allowed MIME types, image dimensions, and any Cloudinary transformation/compression. Enforce limits server-side, regardless of frontend validation.
- Product image upload and deletion must be tenant-scoped and covered by cross-tenant security tests.
- Keep Cloudinary credentials in backend environment variables/secrets (for example, cloud name, API key, and API secret); never commit them to source control or include the API secret in frontend environment variables.
- Document the selected Cloudinary account/plan limits and expected usage before production launch. Do not assume unlimited storage or bandwidth.


Design and obtain approval before implementation.

### Architecture
- Shared JavaScript Express backend and shared MongoDB database initially.
- Separate platform Admin route group and tenant Business route group.
- Centralized configuration, validation, error handling, logging, service/repository boundaries, and API versioning conventions.
- Secure authentication/session strategy; cookie-based sessions where appropriate to the existing deployment.
- Server-side active-business resolution from authenticated identity and membership.
- Define staff permission matrix and business membership lifecycle.
- Define background job strategy for reminders, subscription expiry alerts, and provider callbacks.
- Define file storage, invoice/PDF access, export, backup, retention, and migration strategy.

### Core models
Design fields, relationships, indexes, lifecycle, and validation for:
- `Business`
- `User`
- `Membership`
- `Invitation` (if approved)
- `SubscriptionPlan`
- `Subscription`
- `Category`
- `Product` (including product-specific GST rate, HSN/SAC and image metadata)
- `InventorySettings` / stock balance model (if separated from Product)
- `StockMovement` (append-only inventory ledger)
- `Customer` (including optional GSTIN and billing/place-of-supply details)
- `Bill` (including GST/Non-GST invoice type, mixed-rate tax totals, immutable applied-rate/product-GST/tax/item snapshots and invoice metadata)
- `Payment`
- `AuditLog`
- `BusinessUsageSnapshot` or equivalent usage aggregation
- `GSTBusinessProfile` or equivalent GST fields on Business
- `WhatsAppBusinessConfig`
- `CustomerMessagingConsent`
- `MessageTemplate`
- `MessageLog`
- `WebhookEvent` / provider event records
- `ScheduledJob` or reminder schedule records where needed

### Required relationships
- A Business has one current primary Owner and may have Staff memberships.
- User identity and business membership are separate concepts.
- Ownership transfer changes the primary owner/membership state while preserving historical records.
- Each tenant-owned record is associated with one `businessId`.
- Subscription belongs to a business and references a plan/version.
- WhatsApp configuration, consent, message history, and usage attribution belong to the relevant business.
- Audit records identify actor, action, target, business scope where applicable, timestamp, and safe metadata.

### Tenant isolation — non-negotiable
- Every tenant-owned record has a required `businessId`.
- Derive business context from authenticated server-side session and validated membership.
- Never trust client-supplied `businessId` in body/query/URL/local storage as authorization.
- Scope every read/write/update/delete/ID lookup/count/report/aggregation/export/file/message/job to authenticated business.
- Validate that referenced customer/product/category/bill/payment belongs to the same business.
- Tenant A must never read, update, delete, or reference Tenant B data.
- SaaS Admin routes require explicit platform-level role authorization.
- SaaS Admin does not automatically receive access to tenant financial/customer data.
- Any exceptional support access must require explicit authorization, reason, scope, expiry, and audit trail.
- Tenant-scoped unique indexes for category names and invoice numbers where appropriate.
- Frequently Sold uses only the current tenant's eligible bill history.
- Automated cross-tenant tests are required before feature APIs proceed.

### Financial and operational correctness
- Server recalculates line totals, discounts/taxes if approved, grand total, paid amount, and balance due.
- Bill items preserve product name/unit/rate snapshots.
- Invoice numbering is unique within a business and safe under concurrent bill creation.
- Payment operations use transactions/atomic conditional updates or another proven concurrency-safe strategy.
- Prevent overpayment, duplicate payment, and duplicate request processing.
- Define bill cancellation/void/return/refund rules before implementation.
- Validate currency precision and store money using integer minor units (paise for INR) where suitable.

Deliverables: approved architecture, ERD/relationship specification, API inventory, role/permission matrix, tenant threat model, index plan, migration plan, and test plan.

**Gate:** no backend implementation until architecture is reviewed and approved.

## Phase 17 — Backend foundation, configuration and authentication

Tasks:
1. Create/extend JavaScript Express server using existing repository conventions.
2. Validate environment variables at startup; fail safely when required configuration is missing.
3. Configure MongoDB/Mongoose connection, indexes, health checks, graceful shutdown, and safe seed scripts.
4. Add centralized request validation, error responses, logging, and security middleware.
5. Implement password hashing and secure authentication/session lifecycle.
6. Implement login, logout, session validation, password reset/invitation strategy if approved, and account disable handling.
7. Implement SaaS Admin, Business Owner, and Staff role primitives.
8. Ensure no credentials or tokens appear in responses/logs.
9. Add authentication and role tests.

Acceptance: unauthenticated protected requests fail; disabled users cannot continue using sessions; secrets are not committed or exposed; production auth is not simulated in the frontend.

## Phase 18 — SaaS Admin business and owner management APIs

Implement platform-level Admin APIs, separate from tenant APIs.

### Business management
- Create business and initial primary owner as one safe operation.
- List/search/filter/sort/paginate businesses.
- Retrieve business profile and high-level details.
- Edit business profile and administrative metadata.
- Activate, suspend, reactivate, and mark pending activation with reason and actor.
- Do not delete a business as a normal lifecycle action; define archive/closure separately.
- Enforce unique business identifiers and any approved unique contact constraints.
- Ensure business creation is transactional or safely compensating if owner creation fails.

### Owner management
- Create owner only when business has no primary owner, except the dedicated transfer workflow.
- List/search/filter/paginate owners and view owner details.
- Update owner profile and activate/disable account.
- Transfer ownership with confirmation/reason, atomic primary-owner reassignment, membership history preservation, session/security handling, and audit entry.
- Prevent accidental multiple primary ownership assignments.
- Preserve previous owner identity and historical actions.

### Admin access control
- Protect every endpoint with platform Admin authorization.
- Do not expose tenant customer/invoice/payment records through these APIs.
- Add tests for role denial, unauthorized business access, owner conflicts, and concurrent ownership transfers.

Acceptance: Admin can provision and manage multiple businesses and owners; ownership invariants hold under failure/concurrency; all sensitive actions are audited.

## Phase 19 — Subscription plans, subscriptions and entitlement enforcement

### Plan management
- Admin-only create/list/read/update/deactivate plan APIs.
- Version or snapshot plan terms so later plan edits do not silently rewrite existing subscription agreements.
- Define plan price, billing interval, product/staff/storage limits, feature entitlements, and status.
- Prevent deletion of plans referenced by subscriptions; use inactive/retired status.

### Business subscriptions
- Assign plan to a business.
- Change/upgrade/downgrade plan with effective-date rules.
- Start trial, activate, suspend, expire, renew/extend expiry.
- Keep subscription status independent from business status and user account status.
- Store lifecycle history and actor/reason.
- Calculate expiry and remaining time consistently using UTC timestamps and business display timezone.
- Implement subscription expiry alerts and admin views.

### Entitlement enforcement
- Enforce plan limits on backend writes, not just UI display.
- Define safe behavior when a business exceeds a limit after downgrade.
- Do not delete existing data on downgrade; block or warn on new additions according to approved policy.
- Expose safe entitlement/usage summaries to the business workspace.

### Payments for SaaS subscriptions
- This roadmap phase does not assume a payment gateway. First implement admin-managed subscription status and manual/offline payment notes only if approved.
- Integrate automated subscription collection/payment gateway only in a separately scoped and approved phase.

Acceptance: subscription lifecycle is auditable; limits are enforced server-side; business suspension and subscription expiry remain distinct.

## Phase 20 — Admin dashboard, usage analytics and audit APIs

### Admin dashboard APIs
- Aggregate total businesses, active/suspended/pending businesses, owners, active/trial/expired subscriptions.
- Business registrations over time.
- Subscription status distribution.
- Recently created businesses and recent administrative activity.
- Alerts for pending activation and upcoming/expired subscriptions.

### Usage metrics
- Tenant-scoped counts for products, customers, bills, payments, staff, and storage estimate.
- Define whether counts are live or periodically snapshotted.
- Avoid exposing tenant-level financial/customer details.
- Ensure usage queries cannot leak cross-tenant data.
- Add caching/aggregation only with correct invalidation and tenant scope.

### Audit and activity
- Record actor, action, target type/id, business scope, timestamp, outcome, reason, and safe metadata.
- Include business creation/status changes, owner creation/disable/transfer, subscription changes, support access, and security-sensitive events.
- Audit logs are append-only at application level; restrict database-level mutation permissions.
- Admin list/filter/paginate activity; business-specific administrative activity.
- Do not log passwords, access tokens, full payment credentials, or unnecessary personal data.

Acceptance: dashboard totals reconcile with source records; usage is high-level only; audit history is complete, immutable through normal APIs, and access-controlled.

## Phase 21 — Tenant isolation and security proof gate

Before implementing the remaining tenant feature APIs:
- Implement reusable server-derived tenant context and tenant-scoped query/service patterns.
- Require `businessId` on all tenant-owned models.
- Add tenant-scoped indexes and uniqueness constraints.
- Test direct cross-tenant document ID access.
- Test cross-tenant customer/product/category/bill/payment references.
- Test list, search, pagination, counts, reports, aggregates, exports, files, and jobs.
- Test Business Owner versus Staff permissions.
- Test SaaS Admin cannot access private tenant records through ordinary Admin APIs.
- Test ownership transfer and suspended/disabled account behavior.
- Test tenant-specific invoice numbering and Frequently Sold.
- Add negative tests for manipulated body/query/URL business IDs.

**Hard gate:** Do not proceed until automated tests prove Tenant A cannot read, update, delete, or reference Tenant B data through any tested path.

## Phase 22 — Categories and products APIs

### Product image upload and lifecycle APIs (Cloudinary)
- Extend Product schema and Zod/request validation for optional Cloudinary image metadata.
- Implement an authenticated, tenant-scoped upload-initiation endpoint. The server verifies the caller's permission and confirms the product belongs to the active business, then returns short-lived **Cloudinary signed-upload parameters** for that specific business/product folder and a server-generated public ID. A server-mediated upload is also acceptable if needed for reliable validation.
- Implement upload-completion/confirmation so the backend verifies the Cloudinary asset using trusted server-side credentials and confirms its public ID, folder, resource type, format, size, and dimensions before attaching it to the Product.
- Implement replace/remove image operations using Cloudinary. Replacing an image must not leave the previous asset orphaned; attach the new verified asset first, then safely delete the old asset. Removing an image clears the Product reference and deletes the old Cloudinary asset safely.
- The client must never be allowed to choose another tenant's Cloudinary folder/public ID, attach an arbitrary external URL, or delete an arbitrary Cloudinary asset.
- Validate actual file content/signature where supported, not only the browser-provided MIME type or filename extension.
- Generate safe unique Cloudinary public IDs on the server; do not use user-supplied filenames as storage paths or public IDs.
- Make upload confirmation and deletion idempotent. Handle interrupted uploads and abandoned upload intents with expiry/cleanup.
- Return only the Cloudinary `secure_url` and image metadata needed by authorized product-list and bill-catalogue views.
- Enforce subscription storage limits if product-image storage is included in plan entitlements; define behavior when a business reaches its limit.
- Add audit events for relevant image changes without logging signed upload parameters, API secrets, or other credentials.
- Use the Cloudinary SDK/API from the backend for asset verification and deletion. Never place the Cloudinary API secret in client-side code.

**Image API tests:**
- Owner can upload/replace/remove images only for products in their own business.
- Staff can do so only with the relevant product-management permission.
- Tenant A cannot upload to, attach, view private delivery for, replace, or delete Tenant B's image.
- Reject oversized files, unsupported formats, invalid content, expired upload authorizations, mismatched product/business IDs, and arbitrary external URLs.
- Verify old images are cleaned up safely and failed replacements preserve the currently attached image.


Tasks:
- Category model/API with businessId, normalized name, display name, active state, timestamps, actor fields.
- Extend Product with product-specific GST rate and HSN/SAC fields; do not use a fixed 18% default. Validate numeric precision/range and the business's configured tax policy. Missing GST configuration must be explicit and must block GST billing for that product until resolved, while allowing Non-GST billing.
- Add tenant-scoped Add/Edit Product APIs and frontend fields for GST rate. Never infer a legally applicable rate from product name/category; the business must verify HSN/SAC and rate with qualified tax guidance.
- Preserve product tax configuration when editing unrelated product fields. Historical bills must use immutable snapshots, never the current Product rate.
- Tenant-scoped case-insensitive uniqueness.
- Owner-authorized create/read/update/deactivate/reactivate/delete with safe reassignment rules.
- Product CRUD, search, filters, pagination, active state, custom units, validation.
- Validate product category belongs to same business.
- Prevent inactive-category products from new bills unless policy permits.
- Preserve historical item snapshots.
- Frequently Sold service based on current business's eligible bill history and approved window/ranking.

Acceptance: same category name may exist in different businesses; duplicate within one business is blocked; cross-tenant category references fail; history remains stable.

## Phase 23 — Inventory and stock movement APIs

**Scope:** Inventory remains an optional module at the business level. Owner D's business must have inventory enabled for every product.

Tasks:
- Add business-level inventory entitlement/configuration and enforce it server-side.
- Add product stock fields or a dedicated stock-balance model for on-hand quantity, unit and low-stock threshold. Choose and document the model during implementation.
- Add an append-only `StockMovement` model with businessId, productId, movement type, quantity delta, before/after quantity, unit snapshot, linked bill/reference, reason, actor and timestamp.
- Support opening balances, stock-in and reason-required manual adjustments.
- Deduct stock on successful bill finalization only; draft, preview, cancelled and failed bills must not move stock.
- Make bill finalization plus stock deduction atomic using MongoDB transactions where supported or a documented concurrency-safe alternative.
- Prevent duplicate deductions with an idempotency key/unique operation reference.
- Block finalization when requested quantity exceeds available stock by default; any negative-stock override requires explicit product approval and policy.
- Validate that every product and referenced bill belongs to the authenticated business.
- Add low-stock/out-of-stock summaries and tenant-scoped stock history APIs.
- Provide safe handling for bill cancellation/void/returns using compensating movements; never erase historical stock movements.
- Ensure businesses without the Inventory module can continue billing without stock fields being required.

Acceptance:
- Owner D's tenant tracks every product.
- Stock changes only after successful bill finalization and exactly once.
- Concurrent bill attempts cannot oversell or corrupt balances.
- Stock movement history is append-only and tenant-scoped.
- Other businesses without the Inventory module retain the approved non-inventory workflow.

## Phase 24 — Customers APIs

Tasks:
- Tenant-scoped customer create/read/update/list/search/detail.
- Support optional customer GSTIN, billing address, state and place-of-supply inputs with validation and tenant-scoped storage.
- Name/mobile lookup with explicit ambiguity handling.
- Pagination and filters.
- Customer bill/payment summaries restricted to the same business.
- Draft-customer bill flow must not persist an orphan record if bill creation fails.
- Define duplicate customer policy (same name/mobile) and normalization rules.

Acceptance: cross-tenant customer IDs are rejected; matching is predictable; customer history is tenant-scoped.

## Phase 25 — Bills, invoice numbering and invoice data APIs

Tasks:
- Tenant-scoped bill model and item snapshots.
- Business-scoped invoice numbering safe under concurrent requests.
- Create/list/detail/search/filter bill APIs.
- Validate customer and products belong to the current business.
- Server-authoritative totals and payment status.
- Accept a bill-line applied-rate override for every item, defaulting to the saved Product selling rate. Persist the final applied rate as an immutable line snapshot; never update the Product default as a side effect.
- Implement per-bill invoiceType = GST or NON_GST. Enforce GST mode only for a GST-configured/eligible business; retain Non-GST mode without tax.
- Implement product-wise GST calculation: validate each selected product's configured GST rate and HSN/SAC as required; calculate every bill line from quantity × final applied line rate; apply that product's GST rate to that line only. Never apply one fixed 18% rate to the entire invoice.
- Support mixed GST rates within a single bill. Return/store line-level taxable value and tax components plus invoice-level grouped taxable/tax totals by GST rate. For intra-state supplies split each line's tax into CGST and SGST; for inter-state supplies use IGST. Do not mix tax regimes on the same line.
- Persist immutable bill-line snapshots: product identity/name/unit, HSN/SAC, product GST rate at sale, quantity, saved default rate, final applied rate, taxable value, tax rate/components, line total and relevant rounding values. Later Product edits must not alter historical invoices.
- Reject GST invoice creation if a selected product lacks required tax configuration; provide actionable validation. Non-GST invoices remain possible for products without a configured GST rate.
- Validate invoice type, business GST profile, place of supply, tax rate, tax arithmetic and client-submitted snapshots. Ignore client-submitted tax totals and calculate authoritative totals on the server.
- Provide invoice data for the Sarthak Traders offline-style A4 PDF, including optional transport/challan/vehicle/due-date fields and per-line GST percentage. PDF generation must use saved bill snapshots.
- Define tax-inclusive/exclusive behavior, place-of-supply rules, rounding and precision with a qualified tax professional before production; calculate all totals on the server.
- Validate quantities, rates, adjustments, and currency precision.
- Define cancel/void/return/refund rules and immutable history.
- Provide invoice data to the existing print/PDF frontend.
- Ensure invoice/PDF retrieval is tenant-authorized.

Acceptance: server totals are authoritative; invoice numbers do not collide across concurrent requests; historical snapshots remain stable; partial/unpaid/paid flows pass.

## Phase 26 — Payments, balances and statements APIs

Tasks:
- Tenant-scoped payment model and payment recording APIs.
- Validate payment against current bill/customer outstanding balance.
- Preserve each payment as a separate immutable financial event with correction/reversal strategy.
- Prevent over-collection, duplicate requests, and concurrent balance corruption.
- Add payment history, customer statements, outstanding balances, and payment summaries.
- Define supported payment methods and reference fields.
- Add reconciliation tests for partial/full payments and multiple bills per customer.

Acceptance: payment records remain auditable; balances reconcile; duplicate/concurrent requests cannot corrupt balances; all endpoints pass tenant tests.

## Phase 27 — Business dashboard and reports APIs

Tasks:
- Tenant-scoped dashboard summaries.
- Sales/billing reports, collection reports, outstanding reports, date filters, and pagination.
- Server-side aggregation with timezone-consistent business dates.
- Ensure reports reconcile with bills and payments.
- Prevent cross-tenant aggregation or cache-key leakage.

Acceptance: reports match source transactions and cannot include another business's data.

## Phase 28 — Staff management and business settings APIs

Tasks:
- Owner-managed staff invitations/creation according to approved invitation flow.
- Membership lifecycle and explicit permission matrix.
- Enforce permissions on every backend operation.
- Business profile, contact/address, logo/file metadata, invoice preferences, numbering settings, timezone, currency, and supported units.
- GST profile settings: GSTIN, legal name, registered address, state/state code, invoice series/prefix and GST invoice enablement; protect changes with validation and audit history.
- Inventory module enablement and business-level inventory policy/settings, including low-stock defaults and negative-stock policy where approved.
- Validate uploads and tenant-scope file access.
- Record security-sensitive membership/settings changes in audit history.

Acceptance: staff permissions are enforced server-side; business settings are isolated; files cannot be accessed across tenants.

## Phase 29 — Frontend integration with production SaaS APIs

### Product image frontend integration
- Replace demo object/local asset handling with the approved backend upload flow and Cloudinary secure delivery URLs.
- Integrate image upload, preview, replace, remove, progress, retry, and error states in Add/Edit Product. The browser may upload directly to Cloudinary only using short-lived signed parameters issued by the backend.
- Load product thumbnails/images in Products, All Products, category tabs, and Frequently Sold from the authenticated business's product data.
- Keep a placeholder for products without images and handle unavailable/expired delivery URLs gracefully.
- Ensure image upload failure does not silently save a broken image reference or corrupt other product fields.
- Ensure image changes are reflected consistently across Products and Create New Bill without requiring a full application reset.
- Verify mobile camera/file-picker behavior and responsive image rendering.


Tasks:
1. Create a consistent API client and environment configuration.
2. Integrate real authentication/session handling.
3. Connect Admin Console to Admin APIs.
4. Connect Business Owner pages to tenant APIs.
5. Replace demo data page by page; do not silently fall back to mock data in production.
6. Add loading, empty, error, retry, validation, unauthorized, and expired-session states.
7. Preserve approved UI and invoice format.
8. Add end-to-end tests for Admin onboarding, Owner access, business workflows, subscription changes, and tenant boundaries.
9. Keep demo mode separate from production mode.

Acceptance: both Admin and Business Owner experiences use production APIs; no fake success states; tenant isolation remains enforced.

# Stage C — Automated WhatsApp messages and payment reminders

## Phase 30 — WhatsApp product decisions, Meta readiness and separate approval

Before coding:
- Confirm the client/business explicitly approves real WhatsApp messages and any associated Meta/provider charges.
- Choose the official Meta WhatsApp Business Platform Cloud API unless another provider is separately approved.
- Decide the operating model: each business connects/authorizes its own WhatsApp Business Account and phone number, or another supported Meta-approved onboarding arrangement. Do not send all businesses' messages through one unapproved shared identity.
- Confirm business ownership/control of WhatsApp Business Account and phone number.
- Confirm Meta app/business setup, phone number registration, display name and verification requirements as applicable.
- Confirm automatic invoice PDF document delivery after every successfully saved bill as a separate feature from payment reminders; confirm provider policy, template/category requirements, customer eligibility/consent and cost implications.
- Define reminder triggers, schedule, frequency, quiet hours, timezone, grace period, overdue eligibility, retry policy, and maximum reminders per bill/customer.
- Define message template wording, languages, variables, approval process, and template categories under current Meta rules.
- Define customer opt-in capture, evidence, opt-out handling, and suppression rules.
- Define who pays provider charges and how per-business usage is measured.
- Obtain written approval from platform operator and each participating business as required.

**Hard gate:** no live Meta connection, credential collection, template submission, or real send until approval and account readiness are confirmed.

## Phase 31 — WhatsApp configuration, consent and template management

Tasks:
- Create per-business WhatsApp configuration and secure credential/reference storage.
- Prefer supported Meta Embedded Signup or approved onboarding flow where appropriate; never ask owners to paste long-lived secrets into frontend fields.
- Store tokens and app secrets only in backend secret storage/encrypted credential storage appropriate to deployment.
- Configure phone number ID, WhatsApp Business Account identity, connection status, webhook subscription, and token health without exposing secrets.
- Add separate business-level controls for automatic invoice PDF delivery and automatic payment reminders; each feature can be independently enabled/disabled and permission-checked.
- Add customer messaging consent records: customer, business, channel, consent state, source, timestamp, wording/version, and opt-out timestamp.
- Support opt-out and suppression; do not send to opted-out or non-consenting recipients where consent is required.
- Store and evaluate consent/eligibility for invoice document delivery separately from marketing or payment-reminder preferences where required by applicable rules and Meta policy.
- Manage approved templates and language versions; validate variables before use.
- Recheck current Meta policies and technical requirements during implementation; do not rely on stale assumptions.

Acceptance: each business's configuration is isolated; credentials never reach frontend/logs; only eligible opted-in recipients and approved templates can be used.

## Phase 32 — Invoice delivery and payment reminder scheduling engine

Tasks:
- Implement a configurable per-business reminder policy.
- Implement a separate automatic invoice PDF delivery policy that triggers after a bill is durably committed. Do not make bill creation wait for WhatsApp delivery.
- Use a transactional outbox or equivalent reliable post-commit mechanism so invoice delivery is not lost between database commit and queue publication.
- Support automatic reminder scheduling for eligible overdue/outstanding bills only after the business owner enables it and chooses approved settings.
- Suggested configurable controls: reminder after due date or configured interval, maximum reminders per bill, minimum gap between reminders, permitted days/hours, business timezone, and pause/disable.
- Do not assume a fixed reminder frequency; obtain business approval for the policy.
- Recalculate outstanding balance immediately before sending; cancel queued reminders if bill becomes fully paid, void, disputed, or otherwise ineligible.
- Prevent reminders for zero/negative balance, opted-out recipients, invalid phone numbers, suspended businesses, disconnected WhatsApp accounts, or unapproved templates.
- Support manual one-click Payment Reminder from Payments page.
- Add idempotency keys and unique constraints so duplicate jobs/events cannot send duplicate reminders.
- Use a durable background job/queue with retry, backoff, dead-letter/failure visibility, and per-business rate limits.
- Provide a dry-run/test mode and clear preview before enabling automation.
- Add business-level pause all reminders and per-customer suppression.

Acceptance: no duplicate reminders; no reminder after full payment; policy and timezone are respected; failures are visible and safely retryable.

## Phase 33 — WhatsApp send service, webhooks and message history

Tasks:
1. Implement a backend-only Meta Cloud API client/service.
2. Implement document/media upload and WhatsApp document-message delivery for the generated invoice PDF, using current supported Meta Cloud API behavior and approved policy.
3. Send approved template messages with validated customer/bill variables.
4. Associate every invoice-document send or reminder with business, customer, bill, initiating user or scheduler, template/document, and idempotency key.
5. Store provider message ID and safe request/result metadata.
6. Verify webhook signatures/tokens using current Meta requirements.
7. Process provider status callbacks idempotently.
8. Track states accurately: queued, submitted/accepted, sent, delivered, read, failed (only as supported by provider evidence).
9. Handle rate limits, token expiry, provider outages, invalid recipients, template rejection, and permanent/transient errors.
10. Never claim Sent/Delivered/Read without provider evidence.
11. A WhatsApp outage or PDF delivery failure must not roll back a saved bill, payment or stock deduction.
12. Invoice PDF delivery is queued only after successful bill/stock/financial commit; duplicate bill events must not create duplicate document sends.
13. Preserve the original invoice document; payment reminders/statements must reflect the latest balance without rewriting the original invoice.
14. Store message history tenant-scoped and attribute usage/cost estimates to the correct business.
15. Never log access tokens, full secrets, or unnecessary customer content.

Acceptance: verified webhooks update accurate statuses; retries do not duplicate sends; tenant data/configuration cannot cross; business transactions remain independent of messaging failures.
## Phase 34 — Business Owner WhatsApp settings and reminder UI

Tasks:
- WhatsApp connection status and setup guidance.
- Separate controls for automatic invoice PDF delivery and automatic payment reminders.
- Show invoice-document queue and provider status against the related bill, without implying delivery before provider evidence exists.
- Enable/disable automatic reminders.
- Configure approved reminder policy and quiet hours.
- View template status and permitted languages.
- View message history and statuses.
- Display opt-in/opt-out state and suppression reason where appropriate.
- Payments page retains Record Payment and Payment Reminder actions.
- Manual reminder preview shows customer, bill, balance, and template before sending.
- Show queued/accepted/sent/delivered/read/failed only according to verified backend/provider state.
- Provide pause/resume controls and safe error messages.
- Provide per-business usage counters and limits if applicable.

Acceptance: Business Owner controls only their own WhatsApp setup; Staff requires explicit permission; no cross-tenant message visibility; UI statuses match provider evidence.

## Phase 35 — WhatsApp compliance, reliability and end-to-end tests

Tasks:
- Test consent, opt-out, invalid number, template rejection, quiet hours, disabled automation, fully paid bill, partially paid bill, voided bill, suspended business, disconnected account, and expired credentials.
- Test automatic invoice PDF delivery after successful bill finalization, including PDF generation failure, queue outage, duplicate bill events, retries, invalid customer number and provider outage.
- Verify WhatsApp/PDF failures never roll back the bill, payment or stock transaction and never create duplicate document sends.
- Test duplicate scheduler execution, retries, webhook replay, out-of-order callbacks, rate limits, and provider downtime.
- Verify tenant separation for credentials, templates, customers, message logs, webhooks, and usage.
- Test manual and automatic reminders with approved test recipients.
- Confirm reminder content uses the latest outstanding balance at send time.
- Confirm no unapproved recurring schedule or template is active.
- Review current Meta policy, template rules, customer service windows, opt-in, pricing, and regional requirements.
- Document incident handling, opt-out support, credential rotation, and disable-all procedure.

Acceptance: end-to-end tests pass; no duplicate or ineligible reminders; provider evidence is respected; audit and consent history are retained.

# Stage D — Production readiness and multi-business rollout

## Phase 36 — Production security, reliability and operations

Tasks:
- Production environment separation and secure secret management.
- HTTPS, CORS, CSRF/session protections as applicable, secure cookies, security headers, rate limits, request validation, and abuse controls.
- Database indexes, backup schedule, restore drills, and retention policy.
- Error monitoring, structured logs, metrics, health checks, alerts, and incident procedures.
- Concurrency tests for invoice numbering and payment operations.
- Background job monitoring, retry/dead-letter handling, and scheduler recovery.
- File/PDF access control and storage lifecycle.
- Audit log review and access-control review.
- Credential rotation and WhatsApp emergency disable procedure.
- Data export, account closure, and deletion/retention workflows.
- Document deployment, rollback, and disaster recovery.

Acceptance: security review and restore drill completed; critical tests pass; operational ownership documented.

## Phase 37 — First pilot launch: Sarthak Traders

Tasks:
- Create Sarthak Traders through SaaS Admin onboarding.
- Create/verify its primary Owner account.
- Configure business profile, invoice settings, products, categories, customers, and subscription.
- Import or enter only client-approved data using a reviewed migration process.
- Verify bills, payments, balances, invoices, reports, and tenant isolation.
- Configure WhatsApp only after separate approval, Meta readiness, and customer consent setup.
- Test manual reminder before enabling any automatic reminder policy.
- Train Owner/staff, collect feedback, fix pilot issues, and obtain written acceptance.

Acceptance: Sarthak Traders operates in its own isolated tenant; data reconciles; client accepts the pilot.

## Phase 38 — Onboard and manage additional businesses

Tasks:
- Create each new business through the same SaaS Admin workflow.
- Create its primary Owner and configure its subscription.
- Configure business profile, units, categories, invoice preferences, staff, and WhatsApp connection independently.
- Verify tenant isolation before production access.
- Train each Owner/staff and confirm support process.
- Track high-level usage and subscription status in Admin Console.
- Enable WhatsApp automation only for businesses that separately configure and approve it.
- Collect feedback and prioritize reusable improvements; do not create client-specific code forks for ordinary configuration differences.

Acceptance: multiple independent businesses use the same application safely; SaaS Admin can manage lifecycle and subscriptions; no tenant can access another tenant's data or messaging identity.

---

## 5. Suggested navigation

### SaaS Admin Console
1. Overview
2. Businesses
3. Owners
4. Subscriptions
5. Activity
6. Platform Settings

### Business Owner workspace
1. Dashboard
2. Products
3. Customers
4. Bills
5. Payments
6. Reports
7. Settings
8. WhatsApp (inside Settings or a dedicated integration section, subject to final UI decision)

Make Create New Bill easy to access from Dashboard and Bills.

## 6. Demo seed data

- Suggested editable demo categories: Cement, Steel, Sand, Aggregate, Bricks, Other. These are examples only, not a hardcoded permanent list.
- Use fictional product prices/units and fictional customer records.
- Suggested demo customer names: Rahul Patil, Priya Sharma, Rakesh Yadav, Sneha Gupta, Amit Kumar, Vikash Singh.
- Use clearly fictional mobile numbers; never use real customer personal data without authorization.
- Admin demo should include at least 12 fictional businesses, including Sarthak Traders, with varied business types, owners, plans, statuses, and usage.

## 7. Testing and quality requirements for every phase

Every implementation phase must:
- Inspect current repository and Git status before editing.
- Follow existing project conventions unless a documented reason requires change.
- Use JavaScript only.
- Keep unrelated functionality unchanged.
- Add/update tests for changed behavior.
- Include authorization and tenant-isolation tests for every new tenant-owned API.
- Run relevant test suite, lint (if configured), and production build.
- Report commands and actual results; never claim a command passed if it was not run.
- Report added, modified, and removed files.
- List known issues and unresolved decisions.
- Provide a concise handoff note with exact next phase.
- Stop at the stated approval gate.

## 8. Global checklist

### Frontend demo
- [ ] JavaScript only.
- [ ] Responsive Business Owner application.
- [ ] Demo Mode indicator and Reset Demo Data.
- [ ] Fictional data only.
- [ ] Dynamic Owner-managed categories.
- [ ] Frequently Sold derived from demo bill history.
- [ ] Category browsing does not clear cart.
- [ ] A4-friendly invoice with paid/due/status.
- [ ] Payments page has Record Payment and Payment Reminder.
- [ ] Customers list has neither payment action.
- [ ] Reminder is simulated; no real message sent.
- [ ] Separate SaaS Admin Console.
- [ ] Admin can demo-manage multiple businesses and owners.
- [ ] Ownership transfer is explicit and logged.
- [ ] Subscription and business statuses are independent.
- [ ] Admin activity and usage overview work.
- [ ] Product image upload/preview/replace/remove works in the frontend demo.
- [ ] Product thumbnails appear in Products, All Products, category results, and Frequently Sold.
- [ ] Missing product images have a consistent fallback.
- [ ] Existing Business Owner features remain intact.
- [ ] Tests and production build pass.

### Backend and SaaS
- [ ] SaaS Admin, Business Owner, and Staff roles enforced server-side.
- [ ] Admin APIs separated from tenant APIs.
- [ ] Business onboarding creates exactly one primary owner.
- [ ] Ownership transfer is atomic and auditable.
- [ ] Subscription plans, lifecycle, and entitlements enforced server-side.
- [ ] Required businessId on every tenant-owned record.
- [ ] Server-derived tenant context.
- [ ] All queries, files, jobs, and aggregations tenant-scoped.
- [ ] Cross-tenant ID/reference tests pass.
- [ ] Owner/Staff permissions enforced server-side.
- [ ] Server-authoritative financial calculations.
- [ ] Payment concurrency/idempotency handled.
- [ ] Business-scoped invoice numbering.
- [ ] Historical item snapshots preserved.
- [ ] Product image metadata stored separately from binary files.
- [ ] Cloudinary credentials are stored only in backend secrets/environment configuration.
- [ ] Cloudinary signed uploads, server-side asset verification, replacement, and deletion are implemented.
- [ ] Product image storage, upload authorization, validation, replacement, deletion, and cleanup are tenant-scoped.
- [ ] Cross-tenant product-image access and mutation tests pass.
- [ ] Admin usage metrics do not expose tenant financial/customer details.
- [ ] Secrets protected; sensitive actions audited.

### WhatsApp automation
- [ ] Separate written approval for real messages and costs.
- [ ] Each business's WhatsApp identity/configuration isolated.
- [ ] Meta account/phone readiness confirmed.
- [ ] Customer consent and opt-out handled.
- [ ] Approved templates and languages used.
- [ ] Tokens stored server-side only.
- [ ] Automatic reminder policy explicitly enabled by each business.
- [ ] No reminders for paid/void/ineligible bills.
- [ ] Idempotency, durable queue, retries, and webhook verification implemented.
- [ ] Status reflects provider evidence.
- [ ] No unapproved recurring reminders.
- [ ] Message logs and usage tenant-scoped and audited.

## Owner D production acceptance checklist

- [ ] Per-bill-line rate override is saved only on the bill item and never mutates the product default rate.
- [ ] Inventory is enabled for all Owner D products; stock movements are append-only and bill deductions are atomic/idempotent.
- [ ] GSTIN profile, customer GSTIN, HSN/SAC, tax calculation and GST invoice rendering pass CA-reviewed acceptance tests.
- [ ] Non-GST invoice mode remains available for businesses that do not use GST invoicing.
- [ ] Automatic invoice PDF delivery is separate from payment reminders and is queued only after successful bill/stock/financial commit.
- [ ] WhatsApp/PDF failures never roll back billing or stock transactions; retries cannot duplicate document sends.
- [ ] Original invoice PDF remains immutable after subsequent payments; statements use the latest outstanding balance.

## 9. Required phase handoff report

At the end of each phase, report:
- Phase number/name and status: Complete / Blocked / Needs review.
- Implemented features.
- Exact files created/changed/removed.
- Routes/screens/APIs/models affected.
- Exact tests/build commands and actual results.
- Known issues and unfinished work.
- Decisions requiring approval.
- Proposed next phase and why it is safe to proceed.
- Whether the work is demo-only, backend-connected, or using a live provider.

Do not automatically start the next phase.

## 10. First instruction to Antigravity

Start with **Phase 0 only**. Inspect the current workspace, Git status, Node/npm versions, scripts, frontend/backend/database setup, routes, pages, reusable components, styling, and assets. Report existing state, risks, and a proposed implementation sequence for the already-approved frontend demo and Admin Console.

**Do not write or modify application code in Phase 0. Do not connect MongoDB. Do not implement Meta WhatsApp API. Wait for approval before Phase 1.**

## 11. Non-negotiable sequence

1. Inspect and plan.
2. Complete the Business Owner frontend demo (Phases 0–11).
3. Build the separate SaaS Admin frontend (Phase 12).
4. Add product-image UX to the frontend demo (Phase 13).
5. Implement Owner D demo enhancements: line-rate overrides, inventory, GSTIN invoice preview and simulated automatic invoice PDF delivery (Phase 14).
6. Implement Phase 14.1: offline Sarthak Traders invoice layout, per-bill GST/Non-GST selection and product-specific GST rates with mixed-rate invoice calculations.
7. Complete QA and present the full demo (Phase 15).
8. Obtain explicit approval for backend scope.
9. Approve architecture and data model, including Cloudinary configuration, GST profile/tax snapshots, inventory ledger, rate overrides, image metadata, signed-upload flow, and asset lifecycle.
10. Build secure backend authentication and Admin business/owner management.
11. Implement subscription lifecycle, entitlements, Admin dashboard, usage, and audit APIs.
12. Prove tenant isolation before completing tenant feature APIs.
13. Implement categories/products APIs, inventory/stock movement APIs, and secure product-image upload, replacement, delivery, deletion, and cleanup.
14. Implement customers, GSTIN data, bills with per-line applied-rate snapshots and GST calculations, payments, reports, staff, and settings APIs.
15. Integrate both frontends with the production backend, including product-image uploads and rendering.
16. Obtain separate approval for real WhatsApp integration and costs.
17. Configure each business's WhatsApp identity, invoice-document delivery settings and customer consent.
18. Implement reliable automatic invoice PDF document delivery and approved payment reminder scheduling, sending, webhooks, statuses, and message history.
19. Complete production readiness.
20. Launch Sarthak Traders pilot and then onboard additional businesses through the same SaaS Admin Console.

**Never treat frontend demo approval as automatic approval for real WhatsApp messaging. Never send reminders without the business's explicit enablement, eligible outstanding balance, required customer consent, and an approved template/provider path.**