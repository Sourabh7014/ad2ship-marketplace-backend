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
Same-day: `warehouses/:id/same-day-decision` + `warehouses/:id/service-areas`.
Reviewer (`seller.kyc.review`) aur final approver (`seller.kyc.approve`) alag roles hain (maker–checker).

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
