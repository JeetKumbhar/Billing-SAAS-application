# Billora demo: client notes and approval gate

Status: frontend demo complete (Phases 0 to 15). Everything runs in the browser with fictional data. No backend, database, real WhatsApp, payments, GSTN or cloud image storage exists yet.

## 1. What the demo includes

**Business Owner app (Sarthak Traders, demo)**
- Dashboard, Products (categories, search, filters, images, stock), Customers, Bills, Payments, Reports, Settings.
- Create New Bill: category tabs, search, Frequently Sold, new or existing customer, quantities, **editable rate per bill line** (saved product rate never changes), amount paid and balance due.
- **Invoice type chosen on every bill: GST Invoice or Non-GST Invoice.** Switching keeps the whole bill and recalculates. GST shows CGST + SGST (same state) or IGST (other state), from the selected Place of Supply.
- **Printed invoice in the Sarthak offline style** (A4, black and white): header, customer and invoice boxes, 8-column table (Challan, Vehicle, HSN/SAC, Material, Size, Qty, Rate, Total), tax totals, amount in words, bank details, payment note, proprietor block. Multi-page invoices repeat the column headings.
- Optional per bill: transport name, payment due date. Optional per line: challan, vehicle, size.
- **Inventory:** on-hand stock and low-stock level per product, stock-in and adjustments (reason required), stock history, stock shown on bill cards, overselling blocked, stock deducted once when a bill is saved.
- Payments: partial payments, payment history, reminder preview (simulation only).
- **Simulated automatic invoice delivery:** a "Demo queued" entry with the document name. Nothing is created or sent.
- Demo Mode label and Reset Demo Data on every owner page.

**SaaS Admin console (`/admin`)**
- Dashboard, Businesses (create, edit, suspend, reactivate), Owners (view, edit, transfer ownership, enable/disable), Subscriptions (change plan, extend, status), Activity log, Settings with consistency checks and Reset Admin Demo Data.
- The Admin console does not show any business's customers, invoices or payments.

## 2. QA result (Phase 15)
- 173 automated unit tests pass.
- 54 browser checks pass on desktop and mobile: every owner and admin route, the full owner flow (bill, partial payment, reminder preview, reports, reset), the Owner D flow (custom rate, stock-in, one-time stock deduction, GST invoice, simulated queue), the admin flow (create, suspend, reactivate, owners, activity, consistency checks, reset), validation and empty states. No layout overflow and no console errors.
- No new defects were found in Phase 15, so no code changed.
- Honest limits of this QA: the checks ran with a stand-in test setup, not the project's own `npm test` and `npm run build`. Those two commands must be run once on the project machine before the demo is shown.

## 3. Not included (by design)
Real login or user accounts, a server, MongoDB, real data saving across devices or browsers, real WhatsApp or SMS, real payments, GSTN or e-invoice or e-way bill, tax filing, production image storage (demo images live in the browser), email, staff roles and permissions, multi-user editing.

## 4. Limitations and assumptions to confirm
- Data lives in one browser. Clearing browser data or using Reset removes it.
- GST is a **demo calculation**: prices are treated as tax-exclusive (GST added on top), tax is rounded per line to the paisa, and the odd paisa goes to SGST. The GST rate list and sample HSN codes are placeholders. **A chartered accountant must confirm these rules before real use.**
- GSTIN, PAN and IFSC are format-checked only. All GSTIN, PAN and bank values in the demo are fictional or masked.
- Logo: one logo slot (left of the invoice heading). No logo files were supplied, so a dashed empty box shows until a logo is uploaded.
- The printed invoice does not show payment status, so it does not change when later payments are recorded. Paid and due appear on the on-screen bill page.
- PDF files are made with the browser's Print / Save as PDF.
- Reminders and invoice delivery are simulations. Approving this demo does **not** approve real WhatsApp messages.

## 5. Proposed backend scope (for approval)
1. Architecture and API design, data model, security and permission matrix (Phase 16).
2. Backend foundation: Express, MongoDB, validation, errors, logging (Phase 17).
3. Authentication and sessions, business membership, staff roles (Phase 18).
4. Platform Admin APIs and tenant isolation, with cross-tenant security tests.
5. Business APIs: products and categories, customers, billing and invoice numbering, payments.
6. Inventory APIs: stock, movements, atomic deduction on billing.
7. GST and invoice data, including rate overrides.
8. Product images on Cloudinary, uploaded and deleted through the server only.
9. Reports, exports, reminders and background jobs.
10. Then separately, real WhatsApp (provider approval, templates, consent, webhooks) and production deployment, backups and the pilot.

## 6. Decisions needed from the client
1. Approve the demo as shown, or list changes.
2. Approve the backend scope above (or adjust).
3. Agree commercial terms.
4. Confirm GST pricing and rounding rules with the accountant.
5. Supply logo files, the real invoice wording and bank details (to be entered by the owner in Settings, never in source code).
6. Decide separately whether and when to start real WhatsApp.

**Hard gate:** no production backend work starts until the client explicitly approves the demo, the backend scope and the commercial terms.
