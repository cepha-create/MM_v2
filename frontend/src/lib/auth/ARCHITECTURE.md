# Frontend Auth Architecture

This folder (`src/lib/`) is the single source of truth for how the frontend
talks to the backend and manages sessions. Read this before touching anything
auth-related.

## Files at a glance

| File | Responsibility |
|---|---|
| `supabase.ts` | One shared Supabase client (publishable/anon key). |
| `api.ts` | **Central API wrapper / interceptor** — everything passes through it. |
| `apiErrors.ts` | Typed error model (`ApiError` + codes). |
| `auth.ts` | High-level ops: `signUp`, `login`, `logout`, `resetPassword`, `fetchMe`. |

## The three rules

1. **Every authenticated request goes through `api.ts`.**
   Never call `fetch` directly to an Edge Function. `api.get` / `api.post`
   attach the Bearer token automatically and normalise errors.

2. **Error handling is centralised.**
   All error parsing lives in `apiErrors.ts`. Call sites never parse HTTP
   status codes themselves.

3. **Subscription suspension is handled in exactly one place.**
   Inside `api.ts`, if any response comes back with `school_suspended`, it
   signs the user out and invokes the registered `onSchoolSuspended` callback
   (once per session). `App.tsx` registers that callback once. No screen ever
   checks for `school_suspended` on its own.

## How the suspension flow works end-to-end

```
Backend raises the flag:
   update schools set subscription_status='suspended' where school_code='X';

User's next request:
   React screen calls api.post('/learn', ...)
      → api.ts attaches token, fetches
      → Edge Function withAuth returns 403 { code: "school_suspended" }
      → api.ts catches it, calls supabase.auth.signOut()
      → api.ts invokes onSchoolSuspended()
      → App.tsx sets state to render <ServiceUnavailable />

Result: that school's users are cut off on their next request, with zero
per-user or per-screen changes.
```

To restore access, flip `subscription_status` back to `'active'` — users simply
log in again.

## Signup flow (what the UI calls)

`SignUpScreen` collects the fields and calls `onSignUp`, which `App.tsx`
implements by calling `auth.signUp(input)` → `api.post('/signup', input)`.

The backend returns one of these codes, and `SignUpScreen` maps each to a
field-level message:

| Code | Where shown |
|---|---|
| `invalid_school_code` | School code field |
| `school_suspended` | Form-level banner |
| `invalid_admission_number` | Admission number field |
| `admission_number_used` | Admission number field |
| `email_taken` | Email field |
| `network` | Form-level banner (offline) |

## Session lifecycle

- `supabase.ts` configures the client with `persistSession: true` and
  `detectSessionInUrl: true`.
- `App.tsx` listens to `supabase.auth.onAuthStateChange`:
  - On app load it restores the session and calls `fetchMe()` — an early
    subscription check that also pulls the user's profile + school.
  - `SIGNED_OUT` events reset to the login screen (unless we're already showing
    Service Unavailable).
- Login/logout use standard Supabase sessions. There is **no** single-device
  enforcement by design.

## Adding a new authenticated endpoint

Never write a new fetch. Instead:

```ts
import { api } from "@/lib/api";

const { data, error } = await api.get<MyType>("my-route");
if (error) { /* handle typed ApiError */ }
```

The new route is automatically suspension-aware because the backend wraps every
route in `withAuth` and the wrapper here catches `school_suspended` globally.

## Environment variables

`.env.example` defines:

```env
VITE_SUPABASE_URL=https://vpcdrbdgogrnavqvrnra.supabase.co
VITE_SUPABASE_ANON_KEY=sb_publishable_...
```

These are build-time (Vite namespace). The service-role key must **never** be
placed here — it stays server-side in the Edge Functions.
