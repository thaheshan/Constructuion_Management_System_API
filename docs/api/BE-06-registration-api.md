# BE-06: Registration API Specification

**Feature:** Registration  
**Ticket:** BE-06 (Story Points: 5)  
**Assignee:** BE1  

---

## 1. Endpoints Overview

Both unprefixed (`/auth/*`) and global-prefixed (`/api/v1/auth/*`) routes are supported via the Express prefix middleware in `src/main.ts`.

| Method | Endpoint | Auth | Rate Limit | Description |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/auth/register` or `/api/v1/auth/register` | Public | 20 req / 60s per IP | Registers a new user account safely (`Role.STAFF`, `PENDING` approval) and issues initial tokens |
| `GET` | `/auth/availability` or `/api/v1/auth/availability` | Public | 30 req / 60s per IP | Checks email, mobile/phone, and NIC uniqueness before registration |

---

## 2. Database Schema (`users` table)

Defined in `prisma/schema.prisma` (`model User`, `@@map("users")`) and synchronized with `prisma/migrations/20261130120000_registration_nic_nullable_and_roles_sync/migration.sql`.

| Column | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `id` | `String (UUID)` | Primary Key, `@default(uuid())` | Unique user identifier |
| `email` | `String` | `@unique`, Not Null | Normalized (trimmed, lowercase) |
| `passwordHash` | `String` | Not Null | `bcrypt` hash (10 rounds); never returned in API responses |
| `fullName` | `String` | Not Null | Trimmed NIC-style full name (3–100 chars) |
| `role` | `Role` (Enum) | Not Null | Enforced server-side as `Role.STAFF` on public signup |
| `roleApprovalStatus` | `RoleApprovalStatus` (Enum) | Not Null, `@default(APPROVED)` | Created as `RoleApprovalStatus.PENDING` on public signup |
| `phone` | `String` | `@unique`, Not Null | Stored in canonical `+94XXXXXXXXX` Sri Lankan format |
| `nic` | `String?` | `@unique`, Nullable | Optional on registration; normalized uppercase if provided (`9+V/X` or `12` digits) |
| `isMasterOwner` | `Boolean` | Not Null, `@default(false)` | Strictly `false` for self-registered users |
| `failedLoginAttempts` | `Int` | Not Null, `@default(0)` | Account lockout counter |
| `lockedUntil` | `DateTime?` | Nullable | Temporary lockout expiration timestamp |
| `createdAt` | `DateTime` | Not Null, `@default(now())` | Creation timestamp |
| `updatedAt` | `DateTime` | Not Null, `@updatedAt` | Last update timestamp |

Related writes executed atomically inside `prisma.$transaction`:
- `refresh_tokens`: Stores SHA-256 hash of the generated high-entropy refresh token (`7` days standard lifetime).
- `audit_logs`: Records `action: 'USER_REGISTERED'` on `resource: 'auth'`.

---

## 3. Registration Endpoint (`POST /auth/register`)

### Request Schema (`RegisterDto`)

| Field | Type | Required | Rules |
| :--- | :--- | :--- | :--- |
| `fullName` | `string` | Yes | 3–100 chars; pattern `/^[a-zA-Z\s\.\-']+$/` |
| `email` | `string` | Yes | Valid email format; trimmed & lowercased |
| `phone` | `string` | Conditional* | Valid Sri Lankan number (`/^(?:(?:\+94\|94)\|0)?[1-9][0-9]{8}$/`); canonicalized to `+94XXXXXXXXX` |
| `mobile` | `string` | Conditional* | Accepted alias for `phone`; if both supplied, canonical values must match |
| `password` | `string` | Yes | 8–128 chars; at least 1 digit (`/(?=.*[0-9])/`) |
| `nic` | `string` | No | Sri Lankan old (`9 digits + V/X`) or new (`12 digits`) NIC |

\* At least one of `phone` or `mobile` is required.  
\* `role` and `isMasterOwner` cannot be self-assigned. Unknown fields are stripped by `ValidationPipe` (`whitelist: true`) and rejected inside `AuthService.register` as defense-in-depth.

### Response Schema (`RegisterResponseDto` — `201 Created`)

```json
{
  "statusCode": 201,
  "message": "User registered successfully",
  "user": {
    "id": "550e8400-e29b-41d4-a716-446655440000",
    "fullName": "Kamal Silva",
    "email": "kamal.silva@construction.lk",
    "phone": "+94771234567",
    "nic": "199212345678",
    "role": "STAFF",
    "roleApprovalStatus": "PENDING",
    "createdAt": "2026-11-30T15:00:00.000Z"
  },
  "accessToken": "<jwt-access-token>",
  "refreshToken": "<80-char-hex-refresh-token>",
  "tokenType": "Bearer",
  "expiresIn": 900
}
```

### `400 Bad Request` Examples (Validation Failure)

**Weak password (no number):**
```json
{
  "message": [
    "Password must contain at least 1 number"
  ],
  "error": "Bad Request",
  "statusCode": 400
}
```

**Weak password (< 8 characters) & invalid mobile:**
```json
{
  "message": [
    "Invalid Sri Lankan phone number format. Must be a valid 9 or 10-digit number (e.g. 0771234567, +94771234567)",
    "Password must be at least 8 characters long"
  ],
  "error": "Bad Request",
  "statusCode": 400
}
```

### `409 Conflict` Examples (Duplicates & Concurrent Races)

**Duplicate Email:**
```json
{
  "message": "Email is already registered. Please login or use a different email address.",
  "error": "Conflict",
  "statusCode": 409
}
```

**Duplicate Mobile (matches across `0771234567`, `94771234567`, `+94771234567`):**
```json
{
  "message": "Mobile number is already registered. Please login or use a different mobile number.",
  "error": "Conflict",
  "statusCode": 409
}
```

**Duplicate NIC:**
```json
{
  "message": "NIC is already registered. Please check the National Identity Card number entered.",
  "error": "Conflict",
  "statusCode": 409
}
```

---

## 4. Availability Check Endpoint (`GET /auth/availability`)

### Query Schema (`CheckAvailabilityDto`)

| Query Param | Type | Required | Rules |
| :--- | :--- | :--- | :--- |
| `email` | `string` | Conditional* | Valid email format |
| `phone` | `string` | Conditional* | Valid Sri Lankan phone format |
| `mobile` | `string` | Conditional* | Alias for `phone`; if both passed, canonical values must match |
| `nic` | `string` | Conditional* | Valid Sri Lankan NIC format |

\* At least one identifier (`email`, `phone`, `mobile`, or `nic`) must be provided.

### `200 OK` Response Examples (`AvailabilityResponseDto`)

**All Checked Identifiers Available:**
```json
{
  "available": true,
  "message": "All checked identifiers are available",
  "email": {
    "checked": true,
    "available": true,
    "message": "Email address is available"
  },
  "phone": {
    "checked": true,
    "available": true,
    "message": "Mobile number is available"
  }
}
```

**Email or Mobile Already Taken:**
```json
{
  "available": false,
  "message": "The following identifier(s) are already registered: email",
  "email": {
    "checked": true,
    "available": false,
    "message": "Email address is already registered"
  },
  "phone": {
    "checked": true,
    "available": true,
    "message": "Mobile number is available"
  }
}
```

### `400 Bad Request` Examples

**Missing query parameters:**
```json
{
  "message": "At least one identifier (email, phone, mobile, or nic) must be provided to check availability",
  "error": "Bad Request",
  "statusCode": 400
}
```

**Invalid email / phone query format:**
```json
{
  "message": [
    "Invalid email address format",
    "Invalid Sri Lankan phone number format. Must be a valid 9 or 10-digit number (e.g. 0771234567, +94771234567)"
  ],
  "error": "Bad Request",
  "statusCode": 400
}
```
