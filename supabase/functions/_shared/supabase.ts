// Service-role Supabase client for Edge Functions.
//
// The service role bypasses RLS and is NOT safe to ship to the browser — it
// lives only inside the Edge Function runtime (server-side). Secrets come from
// env vars: SUPABASE_URL is injected automatically; SUPABASE_SERVICE_ROLE_KEY
// must be set in the dashboard / `supabase secrets set`.

import {
  createClient,
  type SupabaseClient,
} from "jsr:@supabase/supabase-js@2";

export function createAdminClient(): SupabaseClient {
  const url = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

  if (!url || !serviceRoleKey) {
    throw new Error(
      "Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY environment variables.",
    );
  }

  return createClient(url, serviceRoleKey, {
    auth: {
      // Server-side client; never persist or auto-refresh a session here.
      persistSession: false,
      autoRefreshToken: false,
    },
  });
}