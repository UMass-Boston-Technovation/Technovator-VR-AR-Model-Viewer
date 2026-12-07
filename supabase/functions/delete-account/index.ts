// Deletes the signed-in user's account: first every file in their folder of the
// "models" bucket, then the login itself. Needs the service role key, which is why
// this runs as an Edge Function and not in the browser.
//
// Deploy: supabase functions deploy delete-account
// (SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are provided automatically.)
import { createClient } from "npm:@supabase/supabase-js@2";

const BUCKET = "models";
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function reply(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return reply(405, { error: "Use POST" });

  const url = Deno.env.get("SUPABASE_URL")!;
  const authHeader = req.headers.get("Authorization") ?? "";

  // Find out who is calling from their own access token
  const asUser = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: { user }, error: userError } = await asUser.auth.getUser();
  if (userError || !user) return reply(401, { error: "Not signed in" });

  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  // Remove the user's files, a page at a time, until the folder is empty
  for (;;) {
    const { data: files, error } = await admin.storage.from(BUCKET).list(user.id, { limit: 100 });
    if (error) return reply(500, { error: "Could not list models: " + error.message });
    if (!files || files.length === 0) break;
    const { error: removeError } = await admin.storage.from(BUCKET)
      .remove(files.map((f) => `${user.id}/${f.name}`));
    if (removeError) return reply(500, { error: "Could not delete models: " + removeError.message });
  }

  const { error: deleteError } = await admin.auth.admin.deleteUser(user.id);
  if (deleteError) return reply(500, { error: "Could not delete account: " + deleteError.message });

  return reply(200, { deleted: true });
});
