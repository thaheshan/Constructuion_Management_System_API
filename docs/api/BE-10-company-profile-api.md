# BE-10: Company Profile API Specification

**Feature:** Owner Onboarding  
**Ticket:** BE-10 (Story Points: 8)  
**Assignee:** BE2  

---

## 1. Endpoints Overview

Both unprefixed (`/onboarding/company`) and global-prefixed (`/api/v1/onboarding/company`) routes are supported.

| Method | Endpoint | Auth & Role | Success Status | Description |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/onboarding/company` / `/api/v1/onboarding/company` | `JwtAuthGuard` + `RolesGuard` (`Role.OWNER`) | `201 Created` | Creates (or idempotently saves) company & statutory profile and updates Step 2 onboarding draft |
| `PUT` | `/onboarding/company` / `/api/v1/onboarding/company` | `JwtAuthGuard` + `RolesGuard` (`Role.OWNER`) | `200 OK` | Updates saved company & statutory profile and syncs Step 2 onboarding draft |
| `GET` | `/onboarding/draft` / `/api/v1/onboarding/draft` | `JwtAuthGuard` | `200 OK` | Resumes saved draft including `company` and `draft.data.company` |

---

## 2. Database Schema (`companies` table)

Defined in `prisma/schema.prisma` (`model Company`, `@@map("companies")`) and migrated via `prisma/migrations/20261207120000_add_companies_table/migration.sql`.

| Column | Type | Constraints | Default / Notes |
| :--- | :--- | :--- | :--- |
| `id` | `String (UUID)` | Primary Key | `@default(uuid())` |
| `ownerId` | `String (UUID)` | `@unique`, Foreign Key -> `users.id` (`CASCADE`) | One primary company profile per onboarding Owner |
| `companyName` | `String` | Not Null | Trimmed business legal name (2–150 chars) |
| `businessType` | `String?` | Nullable | Optional legal entity type (up to 80 chars) |
| `businessEmail` | `String?` | Nullable | Optional corporate email (normalized lowercase) |
| `businessPhone` | `String?` | Nullable | Optional Sri Lankan contact phone (canonicalized `+94XXXXXXXXX`) |
| `website` | `String?` | Nullable | Optional `http://` or `https://` URL |
| `address` | `String` | Not Null | Registered office address (5–255 chars) |
| `city` | `String?` | Nullable | Optional city |
| `district` | `String?` | Nullable | Optional district |
| `postalCode` | `String?` | Nullable | Optional 5-digit Sri Lankan postal code |
| `registrationNumber` | `String` | `@unique`, Not Null | ROC / Business Registration number (`PV 00123456`, `PB 859`, `W/12345`, `BR-2026-001`) |
| `tinNumber` | `String?` | `@unique`, Nullable | IRD TIN (`9 digits` or `9 digits-4 digits`) |
| `vatNumber` | `String?` | `@unique`, Nullable | IRD VAT registration (`9 digits`, `9 digits-4 digits`, or `VAT-...`) |
| `epfNumber` | `String?` | `@unique`, Nullable | Labour Dept EPF employer number (`Zone + 4-8 digits`, e.g. `A/001234`) |
| `etfNumber` | `String?` | `@unique`, Nullable | ETF employer number (`Zone or ETF + 4-8 digits`, e.g. `A/001234`, `ETF-123456`) |
| `currency` | `String` | Not Null | `@default("LKR")` (`LKR`, `USD`, `EUR`, `GBP`, `SGD`, `AUD`, `AED`, `INR`, `JPY`, `CNY`) |
| `financialYear` | `String` | Not Null | `@default("APRIL_TO_MARCH")` (`APRIL_TO_MARCH`, `JANUARY_TO_DECEMBER`, `JULY_TO_JUNE`, `OCTOBER_TO_SEPTEMBER`, or `YYYY` / `YYYY/YYYY`) |
| `financialYearStartMonth` | `Int` | Not Null | `@default(4)` (1–12 derived from fiscal cycle) |
| `financialYearEndMonth` | `Int` | Not Null | `@default(3)` (1–12 derived from fiscal cycle) |
| `createdAt` | `DateTime` | Not Null | `@default(now())` |
| `updatedAt` | `DateTime` | Not Null | `@updatedAt` |

---

## 3. Request Schema (`SaveCompanyProfileDto`)

| Field | Type | Required | Validation Format |
| :--- | :--- | :--- | :--- |
| `companyName` | `string` | Yes | 2–150 chars; letters, digits, spaces, and `.,&'()-/` |
| `address` | `string` | Yes | 5–255 chars |
| `registrationNumber` (or alias `regNo`) | `string` | Yes | `/^[A-Z]{1,4}[\/\- ]?\d{2,10}(?:[\/\- ][A-Z0-9]{1,6})?$/i` |
| `tinNumber` | `string` | No | `/^(?:\d{9}|\d{9}-\d{4})$/` (empty `""` treated as `null`) |
| `vatNumber` | `string` | No | `/^(?:\d{9}(?:-\d{4})?|VAT-\d{8,9}(?:-\d{4})?)$/i` |
| `epfNumber` | `string` | No | `/^[A-Z]{1,2}[\/\- ]?\d{4,8}$/i` |
| `etfNumber` | `string` | No | `/^(?:[A-Z]{1,2}|ETF)[\/\- ]?\d{4,8}$/i` |
| `currency` | `string` | No | ISO 4217 code (`LKR`, `USD`, `EUR`, `GBP`, `SGD`, `AUD`, `AED`, `INR`, `JPY`, `CNY`); defaults to `LKR` |
| `financialYear` | `string` | No | `APRIL_TO_MARCH`, `JANUARY_TO_DECEMBER`, `JULY_TO_JUNE`, `OCTOBER_TO_SEPTEMBER`, or consecutive year/span (e.g. `2026/2027`); defaults to `APRIL_TO_MARCH` |
| `financialYearStartMonth` | `number` | No | Integer 1–12 |
| `businessType`, `businessEmail`, `businessPhone`, `website`, `city`, `district`, `postalCode` | `string` | No | Standard business/contact formats; empty `""` normalized to `null` |

---

## 4. Field-Level Error Response Examples

### `400 Bad Request` — Invalid TIN, ETF & EPF Formats

```json
{
  "statusCode": 400,
  "error": "Bad Request",
  "message": "Validation failed",
  "errors": [
    {
      "field": "tinNumber",
      "message": "Invalid Sri Lankan TIN format. Must be 9 digits (e.g. 197512345) or 9 digits with 4-digit branch/tax code (e.g. 197512345-0000)",
      "constraints": ["matches"]
    },
    {
      "field": "epfNumber",
      "message": "Invalid Sri Lankan EPF employer number format. Must start with zone letter(s) followed by 4-8 digits (e.g. A/001234, B/123456, C-12345)",
      "constraints": ["matches"]
    },
    {
      "field": "etfNumber",
      "message": "Invalid Sri Lankan ETF employer number format. Must include zone letter(s) or ETF prefix followed by 4-8 digits (e.g. A/001234, B/123456, ETF-123456)",
      "constraints": ["matches"]
    }
  ],
  "fieldErrors": {
    "tinNumber": [
      "Invalid Sri Lankan TIN format. Must be 9 digits (e.g. 197512345) or 9 digits with 4-digit branch/tax code (e.g. 197512345-0000)"
    ],
    "epfNumber": [
      "Invalid Sri Lankan EPF employer number format. Must start with zone letter(s) followed by 4-8 digits (e.g. A/001234, B/123456, C-12345)"
    ],
    "etfNumber": [
      "Invalid Sri Lankan ETF employer number format. Must include zone letter(s) or ETF prefix followed by 4-8 digits (e.g. A/001234, B/123456, ETF-123456)"
    ]
  }
}
```

### `409 Conflict` — Duplicate Statutory Number Across Companies

```json
{
  "statusCode": 409,
  "error": "Conflict",
  "message": "One or more statutory fields are already registered",
  "errors": [
    {
      "field": "registrationNumber",
      "message": "A company with this Business Registration Number is already registered."
    },
    {
      "field": "tinNumber",
      "message": "A company with this TIN number is already registered."
    }
  ],
  "fieldErrors": {
    "registrationNumber": [
      "A company with this Business Registration Number is already registered."
    ],
    "tinNumber": [
      "A company with this TIN number is already registered."
    ]
  }
}
```
