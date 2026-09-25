# MwalimuMkononi — Backend (Supabase)

This directory contains the entire backend for MwalimuMkononi:

- **`migrations/`** — SQL migrations that define the database schema, RLS, indexes, and the concurrency-safe signup primitives.
- **`functions/`** — Supabase Edge Functions (server-side, Deno). The `signup` and `me` functions, plus shared helpers under `functions/_shared/`.

---

## Architecture overview

```
browser (React)
   │  fetch() with Bearer JWT
   ▼
Edge Functions  .................  Deno runtime, service-role client
   │  withAuth middleware
   │    • verify JWT
   │    • load profile + school
   │    • enforce subscription_status
   ▼
Postgres (Supabase)
   schools ──▶ admission_numbers
      │
      └──▶ profiles ──▶ auth.users (GoTrue)
```

Two things matter most about this design:

1. **Single choke point for subscription gating.** Every protected Edge Function
   is wrapped in `withAuth` (`functions/_shared/auth.ts`). It verifies the JWT,
   loads the caller's school, and returns `school_suspended` if the school is
   not `active`. There is exactly **one** place on the backend that enforces
   this, and **one** place on the frontend that reacts to it.

2. **Concurrency-safe signup.** The admission-number claim is atomic in
   Postgres (see below), so with 10k+ users two people can never claim the same
   number simultaneously.

---

## Database schema

| Table | Purpose | Key columns |
|---|---|---|
| `schools` | Tenant per school | `school_code` (unique), `subscription_status` (enum), `slots_purchased` |
| `admission_numbers` | One-time signup tokens | composite PK `(admission_number, school_id)`, `is_used`, `used_by_user_id` |
| `profiles` | Per-user app data | `user_id` (PK → auth.users), `school_id`, `full_name`, `grade` |

- **`admission_numbers`** uses a composite primary key `(admission_number,
  school_id)`, so the same number can exist in different schools but never twice
  within one school.
- **RLS** is enabled everywhere. `admission_numbers` has **no** client-facing
  policies — it's only reachable via service-role Edge Functions, so a browser
  can never enumerate or alter admission numbers.

---

## Signup flow (races are handled)

```
POST /functions/v1/signup
  {
    name, email, password, grade, schoolCode, admissionNumber
  }
```

1. **`claim_admission_number(school_code, admission_number)`** — a
   `security definer` Postgres function. It locks the admission row with
   `SELECT ... FOR UPDATE`, validates the school is `active`, validates the
   number belongs to that school and is unused, and reserves it (`is_used =
   true`). Returns a typed code on any validation failure.
2. **Create the auth user** with `admin.createUser({ email_confirm: true })`
   (no email step required). Email already registered → `email_taken`.
3. **Insert the profile row.**
4. **`finalize_admission_number(...)`** binds the number to the new user id.
5. **On any failure after step 1**, the function compensates: deletes the
   orphaned auth user (if created) and calls `release_admission_number(...)` to
   restore the slot. A student is never permanently locked out by a blip.

### Error codes returned by signup

| Code | Meaning | HTTP |
|---|---|---|
| `invalid_school_code` | no school with that code | 400 |
| `school_suspended` | school not active | 403 |
| `invalid_admission_number` | number not tied to this school | 400 |
| `admission_number_used` | already consumed | 400 |
| `email_taken` | email already registered | 409 |
| `bad_request` / `internal_error` | malformed body / server fault | 400 / 500 |

---

## Subscription suspension (the important piece)

To cut off an entire school:

```sql
update schools set subscription_status = 'suspended' where school_code = 'XXXX';
```

That's it. On their **next** request, any user at that school hits `withAuth`,
which returns `403 { code: "school_suspended" }`. The frontend's API wrapper
catches this **in one place**, signs the user out locally, and shows the
"Service unavailable" screen.

> No per-user changes. No signing people out individually. The backend raises
> the flag, the middleware enforces it, the frontend reacts globally.

---

## Deploying

Edge Functions need two secrets. Set them once:

```bash
supabase link --project-ref vpcdrbdgogrnavqvrnra
supabase secrets set SUPABASE_SERVICE_ROLE_KEY=<your-service-role-key>
# SUPABASE_URL is injected automatically by the runtime
```

Then deploy:

```bash
supabase functions deploy signup
supabase functions deploy me
```

Apply migrations:

```bash
supabase db push
```

---

## Extending with a new protected route

1. Create `functions/<route>/index.ts`.
2. Import `withAuth` and wrap your handler:

```ts
import { withAuth } from "../_shared/auth.ts";
import { jsonResponse } from "../_shared/http.ts";

Deno.serve(withAuth(async ({ user, profile, school }) => {
  // `school.subscription_status` is guaranteed to be 'active' here.
  return jsonResponse({ ok: true });
}));
```

Because `withAuth` enforces the subscription gate, your new route is
automatically suspension-aware with zero extra code.

---

## Bulk-importing admission numbers

See [`/scripts`](../scripts/README.md). Convert a school's Excel/PDF roster to a
CSV with columns `school_code,admission_number`, then run the import script.
