# Phase 0: Inspection Report and Demo Plan

Date: 17 Dec 2026. Status: **Needs review**. No application code written.

## 1. Workspace inspection

| Item | Finding |
|---|---|
| Repository | github.com/JeetKumbhar/Billing-SAAS-application |
| Git | Branch `main`, one commit (`first commit`), tree clean at inspection |
| Contents | `README.md` only (project title) |
| Framework, routes, pages, components, styling | None |
| Backend / database code | None |
| Reusable assets or logo | None in the repo. The mockup images are the only visual reference |
| Tools in the build environment | Node 22.23.5, npm 10.9.9, git 2.43.0 |
| Package installs | **Blocked** in this session (registry unreachable) |

There is nothing to preserve or migrate. This is a from-scratch build.

## 2. Proposed stack (JavaScript only)

| Purpose | Choice |
|---|---|
| UI | React 19 (19.2.7 or later) |
| Build | Vite 8 |
| Styling | Tailwind CSS 4 (4.2.2 or later) with `@tailwindcss/vite` |
| Routing | React Router 8 (`react-router` package) |
| State | Zustand with its persist middleware (browser localStorage) |
| Charts | Recharts |
| Icons | lucide-react |
| Tests | Vitest + React Testing Library |

React Router 8 needs Node 22.22.0 or later. Please check `node -v` on your machine. If it is older and you cannot upgrade, we use React Router 7.

## 3. Frontend structure

```
src/
  app/          App.jsx, routes.jsx, AppShell (sidebar, topbar, Demo Mode badge)
  components/   Button, Card, Table, Field, Badge, Modal, Drawer, Toast,
                EmptyState, ErrorState, ConfirmDialog, Pagination
  features/     dashboard, products, categories, customers, billing,
                invoice, bills, payments, reminders, reports, settings
  data/         seed/, store.js, selectors.js, repository.js
  lib/          money.js, dates.js, billing.js, frequentlySold.js, validation.js
```

Pages read and write only through `repository.js` and `selectors.js`, so Phase 21 can swap in API calls without rewriting screens.

### Routes

| Route | Screen |
|---|---|
| `/` | Dashboard |
| `/products` | Products and Manage Categories |
| `/customers`, `/customers/:customerId` | List and detail |
| `/bills`, `/bills/:billId` | List, detail / invoice preview / print |
| `/billing/new` | Create New Bill |
| `/payments` | Payments, Record Payment, Reminder preview |
| `/reports` | Reports |
| `/settings` | Business profile and invoice preferences |

## 4. Demo data plan

| Entity | Key fields |
|---|---|
| business | name, address, phone, logo, invoicePrefix, notes |
| users | name, role (mock only) |
| categories | id, name, active |
| products | id, name, categoryId, unit, ratePaise, description, active |
| customers | id, name, mobile, address |
| bills | id, number, date, customerId, items[{productId, name, unit, ratePaise, qty}], status |
| payments | id, billId, amountPaise, date, method, reference |
| reminders | id, customerId, billId, amountPaise, state, createdAt |

Rules:

- Money is stored as integer paise, to avoid rounding errors.
- Paid, due and status are **derived** from payments, never stored, so screens cannot disagree.
- Status: paid = 0 is Due; 0 < paid < total is Partially Paid; paid = total is Paid.
- Seed dates are relative to the day of seeding or reset, so "last 30 days" and "this month" do not go stale.
- ST-0018 is fixed: Rahul Patil, total Rs 27,500, paid Rs 15,000, due Rs 12,500.
- Demo mobiles use an obviously fake pattern (+91 00000 00001).
- About 24 products, 6 categories, 6 customers, 30 bills.

## 5. Mockup and roadmap conflicts

The roadmap is treated as the authority unless you say otherwise.

| # | Mockups show | Roadmap says | Proposal |
|---|---|---|---|
| 1 | GST 18% on bill and invoice | Taxes only if in approved requirements | **Needs your decision** (D1) |
| 2 | Login, SaaS Admin panel, business onboarding, subscriptions | Not in Phases 1-12 | Leave out of the demo (D2) |
| 3 | "Pro Plan / Upgrade Plan" card | Not mentioned | Leave out (D2) |
| 4 | WhatsApp item in sidebar | Seven nav items, no WhatsApp | Leave out |
| 5 | Record Payment / Reminder on every Bills row, paid ones too | Payments page is the main place | Bills rows get View and Print; unpaid bills link to Payments |
| 6 | "Send Reminder" button, WhatsApp chat with delivery ticks | No claim of sending or delivery | "Simulate reminder", state "Demo previewed" |
| 7 | Product photos, including branded cement bags | No image field | Generic category icons (D3) |
| 8 | Frequently Sold on the Products page | Top of All Products, described for billing | Billing page only (D4) |

### Figures in the mockups not to copy

- Collage invoice: items are 750 + 1,200 = 1,950, but Subtotal reads 1,590.
- Collage Bills: 27,500 - 15,000 is shown as due 12,260; it is 12,500.
- Rahul Patil's outstanding is shown as Rs 8,500, while ST-0018 alone leaves Rs 12,500 due.
- Large Bills screen: bills with part payment are labelled "Due" (for example #1021 and #1019).
- "Rahul Patil" is greeted as the user on one dashboard but is a customer. Proposed demo owner: Rohit Sharma.

## 6. Implementation sequence

| Phase | Output | Depends on |
|---|---|---|
| 1 | Project setup, design tokens, shared components, shell, routes | Package installs |
| 2 | Seed, store, selectors, reset, money/status tests | 1 |
| 3 | Dashboard | 2 |
| 4 | Products and categories | 2 |
| 5 | Customers, reusable customer lookup | 2 |
| 6 | Create New Bill, Frequently Sold | 4, 5 |
| 7 | Invoice and print/PDF | 6 |
| 8 | Bills list and detail | 7 |
| 9 | Payments and Record Payment | 8 |
| 10 | Reminder simulation | 9 |
| 11 | Reports and settings | 9 |
| 12 | QA and client presentation | all |

Each phase ends with tests, a production build, the handoff report and a zip of changed files.

## 7. Assumptions

- English only, INR, Indian digit grouping (1,00,000).
- One demo business and one mock Owner; no login screen.
- Invoice numbers continue as ST-0001, ST-0002, ...
- Quantities may be decimal for weight units (1.5 Ton) and whole for Bag and Pc.
- Demo payments are recorded against one bill at a time; the oldest due bill is preselected.
- "Total Payments" means the total amount collected, not the number of payments.
- Dashboard trend percentages compare with the previous equal period, and are hidden when there is none.

## 8. Risks

| Risk | Mitigation |
|---|---|
| Cannot install packages, so no build or tests | Enable package installs before Phase 1 |
| Scope grows from the mockups (admin, subscriptions, login) | Settle D2 before Phase 1 |
| GST added late changes data model, invoice and reports | Settle D1 before Phase 2 |
| Client treats demo data as saved | Demo Mode label and Reset Demo Data |
| Print layout differs by browser | Test A4 print in Chrome first; long multi-page bills tested in Phase 7 |

## 9. Decisions needed

| ID | Question | Recommendation |
|---|---|---|
| D1 | Include GST? If yes: one rate or per product, and must GSTIN/HSN appear? | Ask the client. Without an answer, no GST (ST-0018 has none) |
| D2 | Include login, SaaS Admin and plan screens in the demo? | No. They are not in the roadmap's demo phases |
| D3 | Product images? | Category icons only |
| D4 | Frequently Sold on the Products page too? | No |

## 10. Handoff

- Phase: 0, Inspection and demo plan. Status: Needs review.
- Implemented: none (planning only).
- Files created: `docs/PHASE-0-REPORT.md`, `docs/PROGRESS.md`.
- Files changed: none. Nothing committed or pushed.
- Routes affected: none.
- Tests / build: not applicable, there is no application yet.
- Next: Phase 1. Safe to start once D2 is answered and package installs are enabled.
