/**
 * Type declarations so the editor (TypeScript language service) understands
 * Supabase Edge Function code.
 *
 * IMPORTANT: Edge Functions run in the Deno runtime. Deno injects its own
 * globals (`Deno`, `Request`, `Response`, …) at deploy/runtime — the CLI also
 * bundles a real Deno binary that type-checks and bundles this code during
 * `supabase functions deploy`. These declarations are ONLY for local editor
 * ergonomics; the actual truth is validated by Deno at deploy time.
 */

// ---- Deno global ----
declare namespace Deno {
  function serve(handler: (request: Request) => Response | Promise<Response> | void): void;

  namespace env {
    function get(key: string): string | undefined;
  }
}

// ---- The shared supabase client resolves to the real package on the Deno
// runtime via "jsr:@supabase/supabase-js@2". This shim exists purely so the
// type-checker can resolve the import; exact client typings are provided by
// the actual package at build/runtime.
declare module "jsr:@supabase/supabase-js@2" {
  export interface SupabaseClient {
    [key: string]: any;
    auth: {
      admin: {
        createUser(opts: any): Promise<any>;
        deleteUser(id: string): Promise<any>;
      };
      getUser(token: string): Promise<any>;
      signInWithPassword(opts: any): Promise<any>;
    };
    from(table: string): any;
    rpc(fn: string, args: any): Promise<any>;
  }
  export interface SupabaseClientOptions {
    auth?: Record<string, unknown>;
  }
  export function createClient(url: string, key: string, options?: SupabaseClientOptions): SupabaseClient;
}