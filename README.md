# ad2ship-marketplace-backend

Ad2Ship marketplace ka backend (NestJS). Folder structure `ad2ship-theme-backend`
ke seller hisse jaisi hi rakhi hai, taaki wahan se code laane par imports same rahein.

```
src/
  modules/seller/  ← seller API modules (auth, kyc, orders, products, billing, wallet, ...)
                     har module me controller, service, module, dto/
  common/          ← guards, decorators, filters, helpers, libraries, services, pdf, ...
  core/            ← cache, guards, interceptors, strategies, utils, core.module
  config/          ← app, database, jwt, redis config
  database/        ← prisma module/service
  resource/        ← base API resource (response shape)
  templete/        ← handlebars templates (label, invoice, manifest, picklist)
  main.ts, app.module.ts
prisma/            ← schema + seeders/
test/              ← e2e tests + fixtures/
public/, assets/   ← static files
```

Khaali folders me `.gitkeep` hai — file aate hi use hata dena.

## Chalane ke liye

```bash
pnpm install
cp .env.example .env        # JWT_SECRET aur DATA_ENCRYPTION_KEY bharna zaroori hai — inke bina app start nahi hoga
pnpm prisma migrate deploy  # tables banao (migrations git me hain)
pnpm prisma db seed         # roles, permissions, categories, KYC document matrix
pnpm start:dev
```

`DATA_ENCRYPTION_KEY` banane ke liye:
`node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"` —
har environment ki alag key, aur ise kabhi khona mat (bank account numbers isi se encrypted hain).

Pehla admin: `SEED_ADMIN_EMAIL=... SEED_ADMIN_PASSWORD='12+ chars' pnpm prisma db seed`

## Swagger API reference

`pnpm start:dev` ke baad [Swagger UI](http://localhost:3001/docs) kholo.
Agar `PORT` alag hai to URL mein wahi port use karo. UI, [JSON](http://localhost:3001/docs-json)
aur [YAML](http://localhost:3001/docs-yaml) sirf `NODE_ENV=development` mein serve hote hain.

| Command | Mode | `/docs` | OTP | Kaun pahunch sakta hai |
| --- | --- | --- | --- | --- |
| `pnpm start:dev` | `.env` ka `NODE_ENV` (`development`) | khula | `123456` | sirf yahi computer (`HOST=0.0.0.0` se poora network) |
| `pnpm build && pnpm start:prod` | hamesha `production` | band (404) | asli code, SMS/email provider zaroori | network |

Server par `start:prod` hi chalao. Seedha `node dist/src/main` chalane par `.env` ka `NODE_ENV` lagta hai.
Offline import ke liye [docs/openapi.json](docs/openapi.json) use karo aur apna API base URL set karo.

| Client | Login | Authorize mein scheme |
| --- | --- | --- |
| Customer app | `POST /user/auth/send-otp` aur `POST /user/auth/verify-otp` mein `method: LOGIN` aur `phone` bhejo. Verify mein mila hua `otp` bhi bhejo. | `user` |
| Seller | `POST /seller/auth/login` mein `email` aur `password` bhejo. | `seller` |
| Admin | `POST /admin/auth/send-otp` mein `identifier` bhejo. Phir `POST /admin/auth/verify-otp` mein wahi identifier aur `otp` bhejo. | `admin` |

Login response ka `auth_token` **Authorize** mein paste karo, bina `Bearer` prefix ke.
Shared catalog ke liye sirf required role ka token active rakho. Permissions ki detail
operation ke **403** response mein milegi. **Try it out** real API calls karta hai.
Test environment aur test accounts use karo. Examples ke IDs aur OTP placeholders hain.

### API change ke baad

- Controller mein `@ApiTags` aur har endpoint par `@ApiOperation` lagao.
  `@ApiResult(Resource)` ko `@Get`, `@Post` aur `@HttpCode` ke upar rakho.
  Paginated lists mein `{ page: 'products' }` jaisi actual response key use karo.
- JSON ke saath text multipart ke liye `@ApiForm()`, uploads ke liye `@ApiFileUpload()`
  aur binary downloads ke liye `@ApiFileResponse()` use karo.
- `pnpm docs:export` Nest build se document banata hai, registered routes aur schemas
  verify karta hai aur `docs/openapi.json` update karta hai. Isme Prisma mock hai.
  Export ke liye running API, DB connection ya login credentials ki zaroorat nahi hai.
- `pnpm docs:check` se check karo ki saved JSON current code se match karta hai.

## Database rules

- Schema badalna ho to `schema.prisma` edit karo, phir `pnpm prisma migrate dev --name <kya-badla>`.
  **`prisma db push` mat use karo** — wo migration file nahi banata, aur team / production ka DB alag ho jata hai.
- Baseline migration ke end me "Manual constraints" block hai (partial unique indexes, CHECKs) —
  Prisma inhe express nahi kar sakta. Naye aise rules naye migration me SQL se add karo.
- Saare status Postgres enums hain. Event / ledger tables append-only hain (update/delete nahi).
- `prisma/legacy/` me purana (Oct 2026) init schema sirf reference ke liye hai — use apply mat karna.

## Seller onboarding flow (API)

Seller (`/seller`, seller JWT):
`auth/register` → `kyc/profile` → `kyc/gst-registrations` (har state ka GSTIN, ya non-GST enrolment ID)
→ `kyc/documents/upload` + `kyc/documents` → `kyc/account` → `kyc/warehouse` (map pin ke saath)
→ `kyc/categories` → `kyc/agreement` → `kyc/status` (checklist) → `kyc/submit`.
Approval ke baad: `warehouses/:id/same-day-request`.

Admin login OTP se hota hai (password se nahi): `auth/send-otp` `{ identifier: email ya mobile }`
→ `auth/verify-otp` `{ identifier, otp }` → `auth_token`. Development mein OTP hamesha `123456` hai;
production ke liye SMS / email provider `src/modules/user/auth/otp-sender.service.ts` mein lagana hoga.

Admin (`/admin`, admin JWT, permissions se):
`sellers?onboardingStatus=SUBMITTED` → `sellers/:id/start-review` → documents / gst-registrations /
bank-accounts / categories verify → `approve` | `reject` | `request-correction`.
Approval ke baad joda / badla hua warehouse (`PENDING_VERIFICATION`): `warehouses/:id/approve` (`seller.kyc.approve`).
Same-day: `warehouses/:id/same-day-decision` + `warehouses/:id/service-areas`.
History: `sellers/:id/events?page=1&limit=10` (`seller.kyc.read`, default 10). `sellers/:id` mein sirf latest 10 `events` aur total `eventCount` aata hai.
Reviewer (`seller.kyc.review`) aur final approver (`seller.kyc.approve`) alag roles hain (maker–checker).

Admin token ke peeche `refresh_tokens` me session row hoti hai: `auth/refresh` naya token deta hai,
`auth/logout` session band karta hai, admin ko deactivate karte hi uske saare sessions band.

Baaki admin APIs (`/admin`, har route ki permission bracket me):

| Area | Routes |
| --- | --- |
| Seller account (`seller.manage`, dekhna `seller.kyc.read`) | `sellers/:id/suspend` · `reactivate` · `listings` · `listings/by-product` (product-wise, sizes ke saath) · `listings/:listingId/block` · `unblock` · `inventory` · `inventory/:balanceId/movements` |
| Taxonomy (`catalog.taxonomy.manage`) | `taxonomy/categories` (tree, CRUD) · `categories/:id/attributes` · `taxonomy/attributes/:id` · `taxonomy/size-groups` (+ `/sizes`) · `taxonomy/sizes/:id` · `categories/:id/size-groups` · `taxonomy/category-size-groups/:id` |
| Brands (`catalog.taxonomy.manage`) | `brands` CRUD (delete sirf unused brand; warna `status: INACTIVE`) |
| Catalog requests (`catalog.qc`) | `catalog/category-requests/:id/decision` approve par category bhi bana deta hai · `catalog/brand-access/:id/revoke` |
| Orders / returns (`order.manage`) | `orders` · `orders/:id/cancel` · `orders/:id/fulfillments/:fid/cancel` · `orders/:id/refunds` · `orders/:id/notes` · `returns` · `returns/:id/decision` · `quality-check` · `cancel` |
| Refunds (`refund.approve`) | `refunds` · `:id/approve` → `mark-processed` / `mark-failed` (gateway integration abhi nahi hai) |
| Payouts (`payout.release`) | `payouts` · `:id/initiate` · `mark-paid` · `mark-failed` · `hold` · `release` · `sellers/:id/ledger` (+ `/adjustments`) |
| Settings (`settings.manage`) | `settings/commission-rules` (+ `/preview`, `/:id/end`) · `settings/tax-rules` (+ `/preview`) · `settings/statutory-rates` |
| Customers (`customer.read` / `customer.manage`) | `customers` · `:id/block` · `:id/unblock` |
| Team (`admin.manage`) | `admins` · `:id/deactivate` · `:id/activate` · `roles` · `permissions` · `audit-logs` |
| Homepages (`homepage.read` / `manage` / `content.manage` / `publish`) | `homepages` · `homepages/:platform/draft` · `sections` · `items` · `preview` · `publish` · `schedule` · `versions` · `rollback` · `homepages/tabs` · `delivery-settings` · `banners` · `collections` · `campaigns` ([guide](docs/homepage.md)) |

Har admin change `admin_audit_logs` me jata hai (kisne, kya, kab, reason).
Naye routes ke liye: `pnpm prisma migrate dev` (migration `20261212120000_admin_panel`) aur `pnpm prisma db seed`
(nayi permissions + `FINANCE_MANAGER` role).

## API responses (frontend ke liye)

Success:

```json
{ "status": true, "message": "Business details saved.", "data": { } }
```

Error:

```json
{
  "status": false,
  "statusCode": 400,
  "code": "VALIDATION_FAILED",
  "message": "Enter a valid 6-digit pincode.",
  "errors": [{ "field": "registeredAddress.pincode", "message": "Enter a valid 6-digit pincode." }],
  "data": null,
  "timestamp": "2026-12-01T10:08:01.553Z"
}
```

- Logic `code` pe likho — wo kabhi nahi badlega. `message` sirf user ko dikhane ke liye hai, uski wording badal sakti hai.
- `errors[]` = field-wise errors (form me us field ke neeche dikhao). `details` = extra data, jaise
  `blockers`, `missingPermissions`, `missingDocuments`. 5xx pe `requestId` aata hai — support ko wahi do, server log me bhi wahi id hai.
- Har enum ke saath uska label aata hai: `documentType: "CANCELLED_CHEQUE"` + `documentTypeLabel: "Cancelled cheque"`. Screen pe label dikhao.

Backend me messages ke rules:

- Saare error aur success messages ek hi file me hain: `src/common/messages/catalog.ts` (likhne ke rules file ke upar).
- Services `throw new AppError('CODE', { params, field })` karti hain — raw `BadRequestException('...')` mat likho.
- Route ka success message `@SuccessMessage('KEY')` se; dynamic message ho to service `{ message, data }` return kare.
- DTO validation ke liye `src/common/validation/fields.ts` ke decorators (`TextField`, `PincodeField`, `MobileField`, …)
  use karo — raw class-validator decorators default English ("must match /regex/") dikhate hain.
