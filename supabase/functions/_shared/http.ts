// Shared CORS + JSON response helpers for Edge Functions.
// Every function should honor the OPTIONS preflight so the browser can call it.

export const corsHeaders: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
};

/** Build a JSON Response with CORS headers. */
export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
    },
  });
}

/** Respond to an OPTIONS preflight. */
export function preflight(): Response {
  return new Response("ok", { headers: corsHeaders });
}