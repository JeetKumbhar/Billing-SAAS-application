# Billora — Phase 16: Backend architecture, data model and API specification

Status: **DRAFT for review. No backend code exists or will be written until this document is approved.**
Scope: Stage B (Phases 17–29) design. WhatsApp (Stage C) appears only where its models must exist in the schema.
All amounts are INR. All examples use fictional data.

---

## 0. Decisions I need from you (answer these to approve)

| # | Decision | My recommendation |
|---|---|---|
| D1 | Hosting for API | Any Node host with a persistent process (Render/Railway/Fly). Not serverless, because the job worker needs a long-running process. |
| D2 | MongoDB | MongoDB Atlas, replica set (needed for transactions). Free M0 supports transactions for development; use a paid tier with backups for the pilot. |
| D3 | Domains | Put the web app and API on the **same site** (e.g. `app.example.com` and `api.example.com`) so cookie sessions work with `SameSite=Lax`. A separate unrelated API domain forces `SameSite=None` and weakens CSRF protection. |
| D4 | Quantity precision | Keep integer quantities only, or allow up to 3 decimals (1.5 Ton)? I recommend 3 decimals, stored as integer thousandths. |
| D5 | Void / cancel / return of an issued GST invoice | Voiding is allowed only before any payment is recorded; otherwise payments must be reversed first. Credit notes are **not** built in this roadmap. Your CA must confirm whether issued tax invoices need credit notes instead of voids. |
| D6 | Tax rounding | Keep the demo rule (tax rounded per line, odd paisa goes to SGST) until your CA signs off. |
| D7 | Prices tax-exclusive | Keep: GST is added on top of the entered rate. A business-level "inclusive pricing" setting is **not** in scope. |
| D8 | Staff invitations | Owner creates a staff user with a one-time invite link (no email provider required initially). Email delivery is a later add-on. |
| D9 | Password reset | Admin/Owner-assisted reset in the pilot (no email service). Self-service email reset needs an email provider decision. |
| D10 | Negative stock | Blocked by default. A per-business "allow negative stock" switch is available but off for Sarthak Traders. |
| D11 | Retention | No hard delete of financial records. Minimum 8 years retained (confirm with CA). |
| D12 | Support access | Admin sees only counts and metadata. Exceptional access to tenant records needs an Owner-granted, time-limited grant (section 7.4). |
| D13 | Subscription payments | Manual/offline notes only (no payment gateway) in this stage. |
| D14 | Cloudinary plan | Confirm the account and its storage/bandwidth limits before launch. |
| D15 | Expired subscription | Read-only mode after a 7-day grace period (section 1.8). |

---

## 1. Architecture

### 1.1 Stack
- Node.js (LTS) with **Express 5**, **Mongoose**, **Zod** for request validation, JavaScript/ESM only (no TypeScript, same as the frontend).
- `helmet`, `express-rate-limit`, `cors` (single allowed origin), `pino` structured logging with redaction, `argon2` for password hashing.
- Sessions stored server-side in MongoDB (`connect-mongo`). The browser holds only an opaque session ID.
- Cloudinary SDK on the server only.
- Tests: Vitest + Supertest + `mongodb-memory-server` replica set (so transaction paths are really tested).

### 1.2 Folder layout (`server/`)
```
server/
  src/
    config/        env validation (Zod), fails fast at boot
    app.js         builds the Express app (no listen, so tests can import it)
    server.js      connects DB, starts HTTP + graceful shutdown
    middleware/    requestId, auth, requireRole, requirePermission, tenantContext,
                   validate, rateLimit, errorHandler, idempotency
    modules/
      auth/  admin/  businesses/  users/  memberships/  plans/  subscriptions/
      categories/  products/  inventory/  customers/  bills/  payments/
      reports/  settings/  audit/  usage/  images/  (messaging/ in Stage C)
        <module>.routes.js  .schemas.js  .service.js  .repository.js  .model.js
    lib/           money, tax, dates, ids, errors, logger, cloudinary
    jobs/          worker + job handlers
    scripts/       seed (fictional only), create-admin, ensure-indexes, migrate
  test/            unit, integration, tenant-isolation suites
```
Rules: routes → service → repository. Only repositories touch Mongoose. Services contain business rules. Routes never contain logic.

### 1.3 Two route groups, hard-separated
- `/api/v1/admin/*` — platform Admin only. Mounted behind `requirePlatformAdmin`. These modules may **not import** tenant financial repositories (bills, payments, customers, stock). Enforced by an ESLint `no-restricted-imports` rule and a test.
- `/api/v1/*` (business) — behind `requireAuth` + `tenantContext`. All data access goes through a tenant-scoped repository (section 3).
- `/api/v1/auth/*` and `/health` are the only unauthenticated routes.

### 1.4 API conventions
- Versioned prefix `/api/v1`. Breaking changes → `/api/v2`.
- JSON in/out. Success: `{ "data": ..., "meta": { "page", "pageSize", "total" } }`. Error: `{ "error": { "code", "message", "fields": { "name": "msg" }, "requestId" } }`.
- Stable error codes (`VALIDATION_FAILED`, `UNAUTHENTICATED`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `INSUFFICIENT_STOCK`, `GST_CONFIG_MISSING`, `OVERPAYMENT`, `IDEMPOTENCY_MISMATCH`, `PLAN_LIMIT_REACHED`, `RATE_LIMITED`).
- A cross-tenant ID returns **404**, never 403, so IDs cannot be probed.
- Pagination: `page`/`pageSize` (max 100) with a deterministic secondary sort on `_id`. Lists are always tenant-filtered before paging.
- Every create/finalize write that must not be repeated accepts an `Idempotency-Key` header (section 5.5).
- Money in JSON is **integer paise** (`totalPaise`). Dates are ISO strings; business-day fields are `YYYY-MM-DD` in the business timezone.

### 1.5 Configuration and secrets
Validated at startup; the process exits with a clear message if anything required is missing or malformed.
`NODE_ENV, PORT, MONGODB_URI, SESSION_SECRET, COOKIE_DOMAIN, WEB_ORIGIN, CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET, LOG_LEVEL`.
Secrets exist only in host environment variables. `.env.example` has placeholders only. `.env` is git-ignored. No secret ever appears in a response, a log line or the frontend bundle (the frontend gets only `VITE_API_BASE_URL`).

### 1.6 Authentication and sessions
- Login with mobile number or email + password. Passwords hashed with **argon2id**; minimum length 10; compared in constant time; generic "invalid credentials" message.
- Session cookie: `HttpOnly; Secure; SameSite=Lax; Path=/`, idle timeout 12 h, absolute timeout 7 days (Admin: idle 30 min, absolute 8 h). Session ID rotated on login and on privilege change.
- Separate cookie names for Admin and business sessions so one browser can hold both without confusion.
- **CSRF:** `SameSite=Lax` plus a required custom header (`X-Requested-With: billora`) on every state-changing request, checked server-side, plus a strict CORS allow-list with credentials. If D3 is not followed, a double-submit CSRF token is added.
- Login rate limiting per IP and per account; progressive lockout (5 failures → 15-minute lock); every failure and lock is audited.
- On each request the server re-reads the user's `status` (and membership/business/subscription status for tenant routes). A disabled user, suspended business or revoked membership stops working on the next request, not at session expiry.
- Logout destroys the server session. "Log out everywhere" and forced logout on password change / ownership transfer delete all sessions for that user.

### 1.7 Active-business resolution
1. Session holds `userId` and, after login, `membershipId` (never a raw `businessId` from the client).
2. A user with exactly one active membership is bound to it automatically. A user with several chooses one via `POST /auth/select-business`; the server checks the membership belongs to that user and stores only the membership ID.
3. `tenantContext` loads the membership on every request and sets `req.ctx = { userId, businessId, role, permissions, businessStatus, subscription }`. `businessId` in a body, query string, URL or header is **ignored for authorization** (and rejected by Zod if present on tenant routes).

### 1.8 Business status vs subscription status vs user status
Three independent states, checked in this order on tenant requests:
`user.status` (ACTIVE / DISABLED) → `business.status` (PENDING / ACTIVE / SUSPENDED / ARCHIVED) → `subscription.status` (TRIAL / ACTIVE / EXPIRED / SUSPENDED).
- Business SUSPENDED or user DISABLED → all tenant routes return `ACCOUNT_SUSPENDED`.
- Subscription EXPIRED → **read-only mode**: reads and payment viewing allowed; creating bills, products, customers or payments is blocked (`SUBSCRIPTION_EXPIRED`). Data is never deleted. (Confirm in D-list if you prefer a grace period; default grace is 7 days.)

### 1.9 Background jobs
No Redis in the first release. A `ScheduledJob` collection with **lease-based claiming**:
`findOneAndUpdate({ status:'PENDING', runAt:{$lte:now} }, { status:'RUNNING', leaseUntil:now+60s, attempts:+1 })`. A single worker process polls every 15 s; a crashed worker's lease expires and the job is retried (max 5 attempts, exponential backoff, then `FAILED` + audit). Handlers are idempotent. Used for: subscription-expiry alerts, upload-intent cleanup, orphan-image cleanup, usage snapshots, and (Stage C) reminders and provider callbacks. If volume later needs it, this can be swapped for BullMQ without changing handlers.

### 1.10 Observability
Request ID on every request and response header. Logs are JSON with redaction of `password`, `authorization`, `cookie`, `set-cookie`, `apiSecret`, `signature`, OTP/tokens. `/health` (process up) and `/health/ready` (DB reachable). Slow-query and error-rate alerts are configured in Phase 36.

---

## 2. Data model

Conventions for **every** collection: `_id` ObjectId, `createdAt`, `updatedAt`, `schemaVersion`. Tenant-owned collections additionally have required `businessId` and `createdBy`/`updatedBy` (user IDs). Money = integer paise. Tax rates = integer **basis points of a percent** (`gstRateBp`: 18% → 1800, 7.5% → 750, 0.25% → 25). Quantities = integer thousandths (`qtyMilli`) if D4 is approved. "Immutable" means the API has no update/delete route and the repository exposes none.

### 2.1 Platform and identity

**User** — a person. No business data here.
`name, email? (unique sparse, lowercase), mobile? (unique sparse, normalized E.164-style 10-digit), passwordHash, platformRole ('NONE'|'ADMIN'), status (ACTIVE|DISABLED), failedLogins, lockedUntil, lastLoginAt, mustChangePassword, disabledAt, disabledReason`.
At least one of email/mobile required. `platformRole='ADMIN'` users cannot hold business memberships (separate people, no mixed identity).

**Business**
`name, legalName?, slug (unique), status (PENDING|ACTIVE|SUSPENDED|ARCHIVED), statusReason, contact {mobile, email}, address {line1, line2, city, district, state, stateCode, pincode}, timezone (default Asia/Kolkata), currency ('INR'), displayConfig {proprietor, invocation, tagline, greeting}, invoiceSettings {prefix, series, numberPadding, paymentTerms, lateInterestClause, notes}, bank {bankName, accountNumberEnc?, accountMasked, ifsc}, pan?, gst {enabled, gstin, legalName, address, stateCode, verifiedFormatOnly:true}, inventory {enabled, allowNegativeStock:false, lowStockDefault}, logo {publicId, secureUrl,...}?, primaryOwnerMembershipId, planSnapshotId?`.
Bank account number is stored but **only the masked value is returned by APIs**; the full value is returned only to Owner on the settings screen, never in lists, logs, audits or invoice JSON for other roles. (Field-level encryption with an app key is recommended for the account number; confirm in D-list.) GSTIN is validated for format only — no GSTN verification is claimed.

**Membership** — links a User to a Business.
`userId, businessId, role ('OWNER'|'STAFF'), isPrimaryOwner, permissions {…}, status (INVITED|ACTIVE|SUSPENDED|REMOVED), invitedBy, joinedAt, removedAt, history[] {action, at, by, reason}`.
Invariants: unique `(userId, businessId)`; **exactly one** ACTIVE membership per business with `isPrimaryOwner=true` (partial unique index); OWNER role only via admin provisioning or ownership transfer.

**Invitation** (approved D8) — `businessId, membershipId, tokenHash (SHA-256 of a 32-byte random token), expiresAt (72 h), usedAt, createdBy`. The token is shown once to the Owner; only its hash is stored; single use.

**SubscriptionPlan** (platform-level)
`code, name, status (ACTIVE|RETIRED), version, priceMinor, interval (MONTH|YEAR), limits {maxProducts, maxStaff, maxBillsPerMonth?, maxImageStorageMb}, features {inventory, gst, whatsapp, ...}, effectiveFrom`. A plan edit creates a **new version document**; old versions are retained.

**Subscription**
`businessId, planId, planVersion, planSnapshot {limits, features, priceMinor, interval}, status (TRIAL|ACTIVE|EXPIRED|SUSPENDED|CANCELLED), startsAt, expiresAt (UTC), graceUntil?, history[] {event, at, by, reason, fromPlan, toPlan}, manualPaymentNotes[] {at, by, note}`.
One *current* subscription per business (partial unique index on `status in [TRIAL,ACTIVE,SUSPENDED]`). Limits are enforced from `planSnapshot`, so later plan edits never silently change an existing agreement.

**SupportGrant** (for D12) — `businessId, requestedBy (admin), grantedBy (owner membership), reason, scope (['bills:read']…), expiresAt (≤ 24 h), revokedAt, usedAt[]`. Without an active grant no admin route can return tenant records.

**AuditLog** (append-only)
`at, actorUserId, actorRole, action ('business.suspend', 'owner.transfer', 'product.update', …), targetType, targetId, businessId?, outcome (SUCCESS|DENIED|FAILED), reason?, metadata (allow-listed safe fields only), requestId, ip (hashed or truncated)`.
No update/delete code path; the application DB user for the audit collection has insert+find only (Phase 20). Metadata stores **field names changed**, not secrets or full personal data.

**BusinessUsageSnapshot**
`businessId, date, counts {products, customers, bills, payments, staff}, imageStorageBytes`. Counts are live-cached for Admin lists and snapshotted nightly by a job for trends. Only counts — never amounts or names.

### 2.2 Catalogue and inventory (tenant-owned)

**Category** — `businessId, name, nameKey (lowercased, trimmed, collapsed spaces), active`. Unique `(businessId, nameKey)`.

**Product**
```
businessId, categoryId, name, nameKey, unit (Bag|Kg|Ton|Metre|Pc|Litre|... business-configurable),
sellingRatePaise  (default rate; bill lines may override without changing this),
hsn?       (string, 4/6/8 digits),
gstRateBp? (null = "Not configured"; 0..10000, integer; NEVER defaulted),
active,
stock { qtyMilli, lowStockMilli },          // balance lives on Product (see 2.2 note)
image? { publicId, secureUrl, resourceType, format, bytes, width, height, version, uploadedAt, alt },
images[]  (reserved: empty in v1; gallery later without migration)
```
Indexes: `(businessId, nameKey)` unique among non-deleted; `(businessId, categoryId, active)`; `(businessId, name text)` or prefix index for search.
*Stock-balance model decision:* the balance sits on Product (`stock.qtyMilli`) because every bill finalization must update it atomically with a conditional `$inc` in the same transaction as the bill. A separate collection would add a join to the hottest write path. `StockMovement` remains the audit truth and a reconciliation job can verify `balance == opening + Σ deltas`.
A product with `gstRateBp = null` can still be sold on a NON_GST bill; GST bills reject it (`GST_CONFIG_MISSING`, with the product IDs).

**StockMovement** (append-only)
`businessId, productId, type (OPENING|STOCK_IN|ADJUST|SALE|VOID_RETURN), deltaMilli (signed), beforeMilli, afterMilli, unit, refType ('BILL'|'MANUAL'), refId, opKey (unique), reason (required for ADJUST), actor, at`.
Unique `(businessId, opKey)` prevents a duplicate deduction. Corrections are new compensating rows; nothing is edited or deleted.

**ImageUploadIntent** — `businessId, productId, publicId, expectedFolder, createdBy, expiresAt, status (PENDING|USED|EXPIRED)`. Unique `(businessId, publicId)`; used by the Cloudinary confirm step and the cleanup job.

### 2.3 Customers, bills, payments (tenant-owned)

**Customer** — `businessId, name, nameKey, mobile (normalized), mobileKey, billingAddress, gstin? (format-validated), stateCode?, notes?, active`.
Duplicate policy (to approve): same normalized **mobile** within a business is a conflict (`409` with the existing customer so the UI can offer "use existing"); same name with a different mobile is allowed. Indexes `(businessId, mobileKey)` unique where mobile exists, `(businessId, nameKey)`.

**Bill**
```
businessId, number (e.g. ST-0038), numberSeq (int), series, date (YYYY-MM-DD, business tz),
status (FINAL|VOID),  invoiceType ('GST'|'NON_GST'),
customerId, customerSnapshot {name, mobile, billingAddress, gstin, stateCode},
sellerSnapshot {name, proprietor, mobile, address, invocation, tagline, pan, bank (masked account), terms, notes, gstin?, legalName?, stateCode?},
placeOfSupply {stateCode, stateName} (GST only), supplyType ('INTRA'|'INTER') (GST only),
transportName?, challanNo?, vehicleNo?, paymentDueDate?,
items[] (immutable): {
  lineNo, productId, nameSnapshot, unitSnapshot, hsnSnapshot, gstRateBpSnapshot (GST only),
  qtyMilli, defaultRatePaise, appliedRatePaise, taxablePaise, cgstPaise, sgstPaise, igstPaise,
  taxPaise, lineTotalPaise, size?, challanNo?, vehicleNo? },
taxSummary[] (GST only): { rateBp, taxablePaise, cgstPaise, sgstPaise, igstPaise, taxPaise },
subtotalPaise (sum of taxable), taxTotalPaise, totalPaise,
paidPaise, duePaise, paymentStatus ('UNPAID'|'PARTIAL'|'PAID')   // maintained transactionally, reconciled by job
roundingRule: 'LINE_HALF_UP_ODD_PAISA_TO_SGST_v1',
idempotencyKey?, voidedAt?, voidedBy?, voidReason?, version (optimistic-lock counter)
```
Unique `(businessId, number)` and `(businessId, series, numberSeq)`. Unique sparse `(businessId, idempotencyKey)`. Indexes `(businessId, date desc)`, `(businessId, customerId, date desc)`, `(businessId, paymentStatus)`, and `(businessId, items.productId, date)` for Frequently Sold.
`items`, `seller/customer snapshots`, tax fields and totals are never updated after FINAL. Only `paidPaise/duePaise/paymentStatus/status` change, and only through the payment/void services.

**Payment** (immutable event)
`businessId, billId, customerId, amountPaise (>0), method (CASH|UPI|BANK|CHEQUE|OTHER), reference?, date, note?, kind ('PAYMENT'|'REVERSAL'), reversalOf?, idempotencyKey, recordedBy`.
A mistaken payment is corrected by a REVERSAL row (negative effect) that links to the original; both stay visible. Unique `(businessId, idempotencyKey)`. Index `(businessId, billId)`, `(businessId, customerId, date)`.

**Counter** (invoice numbering) — `businessId, series, seq`. Unique `(businessId, series)`.

**IdempotencyRecord** — `businessId, key, route, requestHash, responseStatus, responseBody, createdAt` with a 24 h TTL index. Unique `(businessId, key, route)`.

### 2.4 Stage C models (defined now so the schema is stable; behaviour is Phase 30–35)
- **WhatsAppBusinessConfig** — `businessId, status, phoneNumberId, wabaId, tokenRef (reference to a secret store — never the token in Mongo unencrypted), qualityStatus, lastVerifiedAt`.
- **CustomerMessagingConsent** — `businessId, customerId, channel, purpose, status (OPTED_IN|OPTED_OUT|UNKNOWN), source, capturedAt, capturedBy, evidence`. Append-style history; latest row wins.
- **MessageTemplate** — `businessId, name, language, category, body, variables[], providerStatus, version`.
- **MessageLog** — `businessId, customerId, billId?, templateId, status (QUEUED|SENT|DELIVERED|READ|FAILED), providerMessageId, error, queuedAt, …`. Phase 14's "Demo queued" never claimed delivery; the real log only advances status from provider callbacks.
- **WebhookEvent** — `provider, eventId (unique), signatureValid, payloadHash, receivedAt, processedAt, outcome`. Raw payload retained 30 days.
- **ScheduledJob** — `type, businessId?, runAt, status, attempts, leaseUntil, payload, lastError`.

### 2.5 Relationship summary
```
User 1──* Membership *──1 Business 1──1 Subscription *──1 SubscriptionPlan(version)
Business 1──* Category 1──* Product 1──* StockMovement
Business 1──* Customer 1──* Bill 1──* Payment      (Bill.items[].productId → Product, snapshot copied)
Business 1──* AuditLog / UsageSnapshot / Counter / ScheduledJob / MessageLog …
Business 1──1 PrimaryOwner (Membership with isPrimaryOwner)      Admin(User.platformRole) ── manages ──> Business
```
Ownership transfer: in one transaction the old primary membership gets `isPrimaryOwner=false, role='STAFF' or 'REMOVED'` (per Admin's choice) with a history entry; the new owner membership becomes `isPrimaryOwner=true, role='OWNER'`; both users' sessions are destroyed; one audit row is written. Historical bills keep `createdBy` of the old owner; users are never deleted, only disabled.

---

## 3. Tenant isolation design (non-negotiable)

1. **Source of truth:** `businessId` comes only from `req.ctx` (section 1.7).
2. **Tenant repository factory:** every tenant repository is created per request as `repo = makeRepo(Model, req.ctx.businessId)`. It injects `{ businessId }` into every `find, findOne, count, aggregate ($match first stage), update, delete, bulk` and sets it on every insert. There is no method that accepts a raw filter without it.
3. **Mongoose guard plugin** on all tenant models: any query/aggregate executed without `businessId` in its filter throws in non-production and is logged as a security event in production. Admin repositories use their own allow-listed, count-only queries.
4. **Reference validation:** before saving a document that references another (product→category, bill→customer/products, payment→bill), the service loads the referenced documents **through the same tenant repository**; a miss returns 404/422 — never a cross-tenant link.
5. **Unique indexes are tenant-prefixed** (`businessId` first) so the same category name or invoice number can exist in different businesses.
6. **Aggregations/reports/exports/jobs/cache keys** include `businessId` as the first `$match` and as a prefix of every cache key. Frequently Sold reads only the caller's bills.
7. **Files:** Cloudinary folder `businesses/{businessId}/products/{productId}/` is organization only; authorization is the DB check (product belongs to business) on every attach/replace/delete.
8. **Admin:** no route returns bills, payments, customers, stock or invoice data. Admin APIs return business profile, owner, subscription, counts, audit entries. Exceptional access only through a `SupportGrant`.
9. **Automated gate (Phase 21):** a test suite creates Tenants A and B with data in every collection and, for **every** route in the API inventory, replays requests as A against B's IDs and expects 404 (or 400 for foreign IDs in bodies). The suite is generated from the route table, so a new route without an isolation test fails CI.

---

## 4. Roles and permission matrix

Roles: **ADMIN** (platform), **OWNER** (business, full), **STAFF** (business, granular flags set by Owner).

| Capability | Admin | Owner | Staff (flag) |
|---|---|---|---|
| Create/suspend business, create owner, transfer ownership | ✔ | — | — |
| Manage plans/subscriptions | ✔ | — | — |
| View business counts/usage/audit (platform) | ✔ | — | — |
| View tenant bills/customers/payments | ✘ (grant only) | ✔ | by flag |
| Business settings, GST profile, bank, invoice settings | — | ✔ | ✘ |
| Manage staff & permissions | — | ✔ | ✘ |
| Categories & products (create/edit/deactivate) | — | ✔ | `products.manage` |
| Product GST rate / HSN edit | — | ✔ | `products.manage` + `tax.manage` |
| Product image upload/replace/remove | — | ✔ | `products.manage` |
| Stock-in / adjust | — | ✔ | `inventory.adjust` |
| Customers create/edit/view | — | ✔ | `customers.manage` |
| Create bill | — | ✔ | `bills.create` |
| Edit applied line rate while billing | — | ✔ | `bills.create` (+ optional `bills.editRate`) |
| Void bill | — | ✔ | `bills.void` (default off) |
| Record payment | — | ✔ | `payments.record` |
| Reverse payment | — | ✔ | ✘ (Owner only) |
| Dashboard & reports | — | ✔ | `reports.view` |
| Change own password | ✔ | ✔ | ✔ |

Staff flags are an explicit object on the membership, default all false except `bills.create`, `customers.manage`, `payments.record`. `requirePermission('x')` is on every route; the route table (section 6) lists the permission each one needs, and a test fails if any route lacks one.

---

## 5. Financial and operational correctness

### 5.1 Server-side calculation (single shared module `lib/tax.js`)
For each line: `taxable = round(qtyMilli × appliedRatePaise / 1000)`.
GST bill: `tax = round_half_up(taxable × gstRateBp / 10000)`; intra-state `cgst = floor(tax/2)`, `sgst = tax − cgst`; inter-state `igst = tax`. Never both. `lineTotal = taxable + tax`. Non-GST: `tax = 0` regardless of the product's configured rate (the product value is untouched).
`taxSummary` groups by `rateBp`. Invoice totals are sums of line values (no blended rate, no recomputation from totals). The client may send `qty`, `appliedRatePaise`, `invoiceType`, `placeOfSupply`; any client-sent tax or total fields are ignored. Supply type derives from `business.gst.stateCode` vs `placeOfSupply.stateCode` on the server.
The frontend demo's `lib/billing.js` rules are the reference spec; the server module is tested against the same vectors so demo and production agree.

### 5.2 Bill finalization (one transaction)
1. Validate permission, subscription, idempotency key.
2. Load customer and all products via tenant repo; reject inactive/missing/foreign.
3. If GST: require business GST enabled and valid profile; require each product's `gstRateBp` (and HSN if the business policy `requireHsn` is on); else `GST_CONFIG_MISSING`.
4. Compute lines/totals (5.1). Build snapshots.
5. Allocate number: `Counter.findOneAndUpdate({businessId, series}, {$inc:{seq:1}}, {upsert, returnDocument:'after'})` **inside the transaction** — a rollback also rolls back the counter, so FINAL invoices have no gaps from failed attempts. Unique index is the final safety net.
6. If inventory enabled: for each line `Product.updateOne({_id, businessId, 'stock.qtyMilli': {$gte: qty}}, {$inc:{'stock.qtyMilli': -qty}})`; `matchedCount 0` → abort `INSUFFICIENT_STOCK` (unless the business allows negative stock). Insert `StockMovement(SALE)` with `opKey = bill:{billId}:{productId}:{lineNo}`.
7. Insert Bill (FINAL), insert initial Payment if `paid > 0` (validated ≤ total), set `paidPaise/duePaise/status`.
8. Commit. Then, **outside** the transaction, enqueue side effects (invoice-delivery job). A failed side effect never fails or rolls back a committed bill.
A draft/preview is a client-side state only; no server call mutates stock for it.

### 5.3 Payments
`POST payments` runs in a transaction: load bill via tenant repo; require `status=FINAL`; conditional update `Bill.updateOne({_id, businessId, status:'FINAL', paidPaise:{$lte: total - amount}}, {$inc:{paidPaise: amount}, $set:{duePaise, paymentStatus}})`; `matchedCount 0` → `OVERPAYMENT`/conflict. Insert Payment. Duplicate request with the same `Idempotency-Key` returns the original result. Customer-level "pay against oldest bills first" allocation is a service that creates one Payment per bill in one transaction.

### 5.4 Void, return, refund (pending D5)
- **Void** (Owner or `bills.void`): allowed when the bill is FINAL and `paidPaise = 0`. Otherwise reverse payments first. Sets `status=VOID`, keeps number, snapshots and history; inserts `StockMovement(VOID_RETURN)` compensating rows; excluded from sales/outstanding reports but visible with a "VOID" marker. Requires a reason; audited.
- **Partial return / credit note / refund of money:** out of scope; recorded as a documented limitation until a CA decision (D5).
- Payment mistakes use REVERSAL events, never edits.

### 5.5 Idempotency
Header `Idempotency-Key` (UUID) is required on `POST bills`, `POST payments`, stock-in/adjust. The server stores `(key, route, requestHash)`; same key + same body replays the stored response; same key + different body → `IDEMPOTENCY_MISMATCH`. The key also becomes the unique `opKey`/`idempotencyKey` on the document, so a race between two identical requests ends in a unique-index conflict that is converted to the stored result.

### 5.6 Concurrency summary
Invoice numbers: transactional counter + unique index. Stock: conditional `$inc` + unique `opKey`. Payments: conditional `$inc` on paid amount + unique key. Ownership transfer: single transaction + partial unique index on primary owner. Optimistic `version` on settings and product edits to prevent lost updates (`409 STALE_VERSION`).

### 5.7 Reconciliation jobs
Nightly: for each business verify `Bill.paidPaise == Σ payments`, `Product.stock == opening + Σ movements`, dashboard totals vs source. Mismatches write an AuditLog + alert; they are **not** auto-corrected.

---

## 6. API inventory (v1)

Legend: **A** = Admin, **O** = Owner, **S:flag** = Staff with permission flag. All tenant routes require auth + active business + subscription state allowing the action.

### Auth (Phase 17)
| Method | Path | Who | Notes |
|---|---|---|---|
| POST | /auth/login | public (rate-limited) | sets session cookie |
| POST | /auth/logout | any | destroys session |
| GET | /auth/me | any | user, role, active business, permissions, subscription summary |
| POST | /auth/select-business | any | user with several memberships |
| POST | /auth/change-password | any | forces re-login elsewhere |
| POST | /auth/accept-invite | public (token) | sets first password |

### Admin (Phases 18–20) — prefix `/admin`
| Method | Path | Notes |
|---|---|---|
| POST/GET | /businesses ; /businesses/:id | create business + primary owner atomically; search/filter/sort/paginate |
| PATCH | /businesses/:id | profile/admin metadata |
| POST | /businesses/:id/status | activate / suspend / reactivate / pending, with reason |
| POST | /businesses/:id/archive | closure (not delete) |
| GET/PATCH | /owners ; /owners/:id | list/search; profile; |
| POST | /owners/:id/status | enable/disable |
| POST | /businesses/:id/transfer-ownership | confirmation phrase + reason |
| GET/POST/PATCH | /plans ; /plans/:id | create new version; retire |
| GET/POST | /businesses/:id/subscription ; /subscription/(assign|change|trial|activate|suspend|expire|extend|note) | history kept |
| GET | /dashboard | aggregates only |
| GET | /businesses/:id/usage | counts only |
| GET | /audit ; /businesses/:id/audit | filter/paginate |
| POST | /support-grants (request) | needs Owner approval to become active |

### Business (Phases 22–28)
| Area | Endpoints | Permission |
|---|---|---|
| Categories | GET/POST /categories; PATCH/DELETE /categories/:id (reassign-first rule) | read: any; write: O / S:products.manage |
| Products | GET /products (search, category, active, page); GET /products/:id; POST; PATCH; POST /products/:id/(deactivate\|reactivate); GET /products/frequently-sold | read: any; write: S:products.manage; tax fields: + S:tax.manage |
| Product images | POST /products/:id/image/upload-intent; POST /products/:id/image/confirm; DELETE /products/:id/image | S:products.manage |
| Inventory | GET /stock/summary; GET /products/:id/stock-history; GET /stock-movements; POST /stock/in; POST /stock/adjust | summary: any; writes: S:inventory.adjust |
| Customers | GET /customers (search by name/mobile); GET /customers/:id; POST; PATCH; GET /customers/:id/statement | S:customers.manage |
| Bills | POST /bills; GET /bills; GET /bills/:id; POST /bills/:id/void; GET /bills/:id/invoice-data | create: S:bills.create; void: S:bills.void |
| Payments | POST /bills/:id/payments; POST /customers/:id/payments (allocate); GET /payments; POST /payments/:id/reverse | record: S:payments.record; reverse: O |
| Reports | GET /dashboard; /reports/(sales\|collections\|outstanding\|stock) | S:reports.view |
| Settings | GET/PATCH /settings/business; /settings/gst; /settings/invoice; /settings/inventory | O |
| Staff | GET/POST /staff; PATCH /staff/:id/permissions; POST /staff/:id/(suspend\|reactivate\|remove\|reset-invite) | O |
| Entitlements | GET /entitlements | any |

PDF: the browser renders the A4 invoice from `GET /bills/:id/invoice-data` (saved snapshots only), as in the demo. Server-side PDF generation is deferred unless needed for WhatsApp attachments (Phase 32); if built, it uses the same snapshot and `GET /bills/:id/pdf` is tenant-authorized, `Cache-Control: private, no-store`.

---

## 7. Cross-cutting policies

### 7.1 Product images (Cloudinary)
- **Upload flow:** `upload-intent` (server checks permission, product ownership, plan storage limit, creates an `ImageUploadIntent` record with expiry 10 min) → returns Cloudinary **signed** params: `timestamp, folder=businesses/{businessId}/products/{productId}/, public_id=<server random>, allowed_formats, transformation limits, signature`. Browser uploads directly to Cloudinary. → `confirm` (server calls Cloudinary Admin API for that exact `public_id`, verifies folder, resource_type=image, format ∈ allow-list, bytes ≤ limit, dimensions ≤ limit, then attaches metadata to the Product in one conditional update and marks the intent used).
- **Limits:** JPEG/PNG/WebP only; ≤ 2 MB; ≤ 4000×4000 px; the original is stored and delivery uses Cloudinary transformations (`f_auto,q_auto,w_…`). Server re-verifies; frontend checks are convenience only. File signature verification relies on Cloudinary rejecting non-image content plus the server's format check from the Admin API response.
- **Replace:** attach new verified asset first, then enqueue deletion of the old `public_id` (job, idempotent). Failure leaves the old image attached. **Remove:** clear the Product reference, then delete the asset via job.
- **Orphans:** an hourly job deletes (a) expired unconfirmed intents' assets, (b) assets in the business folder not referenced by any Product older than 24 h (after listing via Admin API, per business, rate-limited).
- **Delivery:** normal `secure_url` for catalogue images (public-by-URL with an unguessable random public ID). This is not tenant-secret data, but it is **not** an authorization boundary; all mutations are authorized by DB checks. Invoices/PDFs never use Cloudinary.
- Secrets only server-side. Plan limits and expected usage to be documented under D14 before launch.

### 7.2 Backups, exports, retention, migration
- Atlas continuous backup (point-in-time) with a documented restore drill in Phase 36. Retention of financial records: no hard delete; minimum 8 years pending D11.
- Owner export (CSV/JSON of their own bills, payments, customers) is tenant-scoped, runs as a job, and downloads through an authenticated, expiring link (private storage). Not part of v1 unless approved.
- **Migration:** the demo store lives in browsers and holds no real data, so there is **no data migration**. Schema evolution uses `migrate-mongo` scripts, each idempotent and logged; every document has `schemaVersion`. `ensure-indexes` runs at deploy. A seed script creates a clearly marked **fictional** dev tenant (never real Sarthak data).
- Real Sarthak Traders data (GSTIN, bank, logo) is entered by the Owner through Settings in Phase 37, never committed.

### 7.3 Security baseline
Helmet headers, strict CORS, body size limit (1 MB JSON), request timeouts, NoSQL-injection protection (Zod rejects `$`/`.` keys; `mongo-sanitize`), no `eval`/dynamic queries from input, dependency audit in CI, generic errors in production (no stack traces), log redaction, secrets scan in CI.

### 7.4 Exceptional support access
Admin requests a `SupportGrant` with reason and scope; the **business Owner approves** (or an out-of-band written approval is recorded by two Admins — to be chosen in D12); the grant expires within 24 h, is read-only, lists exactly which collections, and every read is audited with the grant ID. Without it, Admin tenant-data endpoints do not exist.

---

## 8. Tenant threat model (summary)

| Threat | Control | Test |
|---|---|---|
| IDOR (ID from another tenant) | tenant repo + 404 | route-table-driven suite (Phase 21) |
| Client sends `businessId` | ignored/rejected | body/query/header injection tests |
| Staff privilege escalation (edits own permissions, role) | only Owner route can change flags; membership re-read each request | negative tests |
| Admin reading tenant finance | no such routes; import lint; grants only | route inventory test |
| Session theft / fixation | httpOnly, Secure, rotation on login, idle timeout, server-side store | session tests |
| CSRF | SameSite + custom header + CORS allow-list | cross-origin request test |
| Credential stuffing / brute force | rate limit + lockout + audit | load tests |
| Double submit (bill/payment) | idempotency keys + unique indexes | concurrency tests |
| Oversell / negative stock | conditional `$inc` in transaction | parallel finalize test |
| Invoice-number collision | counter in transaction + unique index | 50 parallel creates |
| Client-forged totals/GST | server recompute, ignore client totals | tampering tests |
| Mass assignment | Zod strict schemas | unknown-field tests |
| Cloudinary abuse (foreign folder/URL/delete) | signed params from server, DB-verified attach, no external URLs | image abuse tests |
| NoSQL injection | schema validation + sanitize | operator-injection tests |
| Aggregation/cache cross-tenant leak | `businessId` first `$match`, cache key prefix | report isolation tests |
| Audit tampering | insert-only DB role, no API | privilege test in Phase 20 |
| Secret leakage | env validation, redaction, CI scan | log-snapshot test |
| Stale access after suspension/removal | per-request status check | disable-then-request test |

---

## 9. Index plan (all tenant indexes start with `businessId`)

| Collection | Indexes |
|---|---|
| users | `email` unique sparse; `mobile` unique sparse; `status` |
| businesses | `slug` unique; `status, createdAt`; text/prefix on `name` (admin search) |
| memberships | `(userId, businessId)` unique; `(businessId, status, role)`; **unique partial** `(businessId)` where `isPrimaryOwner && status=ACTIVE` |
| subscriptions | **unique partial** `(businessId)` where status in TRIAL/ACTIVE/SUSPENDED; `(status, expiresAt)` for expiry alerts |
| plans | `(code, version)` unique |
| categories | `(businessId, nameKey)` unique |
| products | `(businessId, nameKey)` unique; `(businessId, categoryId, active)`; `(businessId, active, name)`; low-stock `(businessId, 'stock.qtyMilli')` |
| stockMovements | `(businessId, opKey)` unique; `(businessId, productId, at desc)`; `(businessId, at desc)` |
| customers | `(businessId, mobileKey)` unique partial; `(businessId, nameKey)` |
| bills | `(businessId, number)` unique; `(businessId, series, numberSeq)` unique; `(businessId, idempotencyKey)` unique partial; `(businessId, date desc)`; `(businessId, customerId, date desc)`; `(businessId, paymentStatus, date)`; `(businessId, items.productId, date)` |
| payments | `(businessId, idempotencyKey)` unique; `(businessId, billId)`; `(businessId, customerId, date desc)`; `(businessId, date)` |
| counters | `(businessId, series)` unique |
| idempotency | `(businessId, key, route)` unique; TTL on `createdAt` (24 h) |
| auditLogs | `(at desc)`; `(businessId, at desc)`; `(actorUserId, at desc)`; `(action, at desc)` |
| usageSnapshots | `(businessId, date)` unique |
| scheduledJobs | `(status, runAt)`; `(type, businessId)` |
| messageLogs / webhookEvents | `(businessId, billId)`; `(provider, eventId)` unique |

Index creation is scripted (`ensure-indexes`) and verified by a test that compares declared vs actual indexes. Query plans for the five hottest queries (bill list, product search, customer search, stock history, frequently sold) are reviewed with `explain()` in Phase 36.

---

## 10. Test plan

1. **Unit:** money/tax library against golden vectors shared with the demo (mixed rate, intra/inter, odd paisa, Non-GST zero tax, rounding), phone/GSTIN/HSN validators, permission evaluator.
2. **Integration (in-memory replica set):** every module's routes incl. validation errors, role denial, subscription states.
3. **Tenant isolation gate (Phase 21):** route-table-generated Tenant A vs B suite across all routes and collections, plus aggregation/report/job/image cases.
4. **Concurrency:** 50 parallel bill creations (unique numbers, no oversell), duplicate request replays, concurrent payments (no overpay), concurrent ownership transfer (one primary owner).
5. **Financial reconciliation:** property-style tests that totals equal sums, paid + due = total, stock = opening + movements.
6. **Security:** auth/session lifecycle, CSRF, lockout, NoSQL injection, mass assignment, log redaction, image-abuse cases.
7. **Contract:** OpenAPI document generated from Zod schemas; frontend integration (Phase 29) runs against it.
8. **Release gates:** no phase proceeds past 21 until the isolation suite is green; coverage thresholds on `lib/` and services.

---

## 11. Phase plan alignment

| Phase | Delivers | Depends on approval of |
|---|---|---|
| 17 | config, DB, auth, sessions, role primitives | §1, D1–D3, D9 |
| 18 | business/owner admin APIs, ownership transfer | §2.1, §6 |
| 19 | plans, subscriptions, entitlements | §1.8, D13 |
| 20 | admin dashboard, usage, audit | §2.1 |
| 21 | **isolation + security proof gate** | §3, §8 |
| 22–28 | catalogue, inventory, customers, bills, payments, reports, staff/settings | §2.2–2.3, §5, D4–D7, D10 |
| 29 | frontend integration (incl. Cloudinary uploads) | §6, §7.1 |

## 12. Known limitations to state up front
- Credit notes, partial returns and refunds are not implemented (D5).
- No e-invoicing, e-way bill or GSTN verification; GSTIN is format-checked only.
- No email/SMS service: password reset and staff invites are Owner/Admin-assisted (D8, D9).
- No online subscription payments (D13).
- Tax rules (rounding, inclusive pricing, void vs credit note) need CA sign-off before real invoices are issued.
