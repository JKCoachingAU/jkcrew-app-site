import { createClient } from "npm:@supabase/supabase-js@2.116.0";

const allowedOrigins = new Set(["https://jkcoachingau.github.io", "http://127.0.0.1:4173", "http://localhost:4173"]);
const jsonHeaders = (origin: string | null) => ({
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Origin": origin && allowedOrigins.has(origin) ? origin : "https://jkcoachingau.github.io",
  "Content-Type": "application/json",
  "Vary": "Origin",
});
const respond = (origin: string | null, body: Record<string, unknown>, status = 200) => new Response(JSON.stringify(body), { status, headers: jsonHeaders(origin) });

const privateBuckets = ["trick-help-videos", "profile-showreels", "crew-chat-media"];

// Every file inside the account's own folder, including sub-folders.
async function filesInFolder(admin: any, bucket: string, folder: string): Promise<string[]> {
  const files: string[] = [];
  for (let offset = 0; ; offset += 100) {
    const { data, error } = await admin.storage.from(bucket).list(folder, { limit: 100, offset });
    if (error) throw error;
    for (const entry of data || []) {
      const path = `${folder}/${entry.name}`;
      if (entry.id) files.push(path); else files.push(...await filesInFolder(admin, bucket, path));
    }
    if ((data || []).length < 100) return files;
  }
}

// Returns how many files could not be removed after two tries.
async function removeFiles(admin: any, files: Map<string, string[]>): Promise<number> {
  let remaining = 0;
  for (const [bucket, paths] of files) {
    for (let start = 0; start < paths.length; start += 100) {
      const batch = paths.slice(start, start + 100);
      let error = (await admin.storage.from(bucket).remove(batch)).error;
      if (error) error = (await admin.storage.from(bucket).remove(batch)).error;
      if (error) { remaining += batch.length; console.error("Account files not removed", bucket, batch.length, error); }
    }
  }
  return remaining;
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: jsonHeaders(origin) });
  if (req.method !== "POST" || !origin || !allowedOrigins.has(origin)) return respond(origin, { error: "Account deletion is only available inside JKCREW." }, 403);
  try {
    const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "").trim() || "";
    const body = await req.json();
    const own = body.self === true;
    let targetUserId = String(body.userId || "").trim();
    if (!token || (!own && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(targetUserId))) return respond(origin, { error: "Missing account details." }, 400);
    const admin = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "", { auth: { autoRefreshToken: false, persistSession: false } });
    const { data: caller, error: callerError } = await admin.auth.getUser(token);
    if (callerError || !caller.user?.id) return respond(origin, { error: "Sign in again before deleting an account." }, 401);
    let target: { display_name: string; role: string };
    if (own) {
      // Deleting yourself: riders and parents only, and the password again.
      targetUserId = caller.user.id;
      const password = String(body.password || "");
      if (!password || !caller.user.email) return respond(origin, { error: "Enter your password." }, 400);
      const { data: found, error: targetError } = await admin.from("profiles").select("id,display_name,role").eq("id", targetUserId).maybeSingle();
      if (targetError) throw targetError;
      if (!found || !["athlete", "parent"].includes(found.role)) return respond(origin, { error: "Coach accounts are deleted by request in Profile & settings." }, 403);
      const check = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_ANON_KEY") ?? "", { auth: { autoRefreshToken: false, persistSession: false } });
      const { data: signedIn, error: passwordError } = await check.auth.signInWithPassword({ email: caller.user.email, password });
      if (passwordError || signedIn.user?.id !== targetUserId) {
        const busy = passwordError?.status === 429;
        return respond(origin, { error: busy ? "Too many tries. Wait a minute, then try again." : "That password isn’t right. Nothing was deleted." }, busy ? 429 : 403);
      }
      target = found;
    } else {
      if (caller.user.id === targetUserId) return respond(origin, { error: "You cannot delete your own account from here." }, 400);
      const userClient = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_ANON_KEY") ?? "", {
        global: { headers: { Authorization: `Bearer ${token}` } },
        auth: { autoRefreshToken: false, persistSession: false },
      });
      const { data: access, error: accessError } = await userClient.rpc("get_my_team_access");
      if (accessError || access?.approval_status !== "approved") return respond(origin, { error: "Approved team coach access is required." }, 403);
      // This check uses current database approval and every target relationship,
      // including parents with children. Platform ownership adds no team access.
      const { data: permitted, error: permissionError } = await userClient.rpc("can_coach_delete_account", { p_target_id: targetUserId });
      if (permissionError || permitted !== true) return respond(origin, { error: "That account is outside your team or cannot be deleted." }, 403);
      const { data: found, error: targetError } = await userClient.from("profiles").select("id,display_name,role").eq("id", targetUserId).maybeSingle();
      if (targetError || !found || !["athlete", "parent"].includes(found.role)) return respond(origin, { error: "That account could not be deleted." }, 403);
      const { data: prepared, error: preparationError } = await userClient.rpc("prepare_coach_account_deletion", { p_target_id: targetUserId });
      if (preparationError || prepared?.ready !== true) return respond(origin, { error: "Account deletion could not be authorized. Your account data has not been deleted." }, 403);
      target = found;
    }
    // List the account's videos and photos while the records that point to them
    // still exist, including the coach's video replies to this rider.
    const files = new Map<string, string[]>();
    for (const bucket of privateBuckets) files.set(bucket, await filesInFolder(admin, bucket, targetUserId));
    const { data: clips, error: clipsError } = await admin.from("trick_help_requests").select("coach_video_storage_path").eq("athlete_id", targetUserId);
    if (clipsError) throw clipsError;
    // A reply must sit in a team coach's own "coach" folder: never follow a path
    // that points at another rider's files.
    const replies = (clips || []).map((clip: any) => String(clip.coach_video_storage_path || "")).filter((path: string) => /^[0-9a-f-]{36}\/[^/]+\/[^/]+$/i.test(path));
    const { data: coaches, error: coachesError } = replies.length
      ? await admin.from("profiles").select("id").in("id", [...new Set(replies.map((path: string) => path.split("/")[0]))]).in("role", ["coach", "admin"])
      : { data: [], error: null };
    if (coachesError) throw coachesError;
    const coachIds = new Set((coaches || []).map((coach: any) => coach.id));
    const clipPaths = replies.filter((path: string) => coachIds.has(path.split("/")[0]));
    files.set("trick-help-videos", [...new Set([...files.get("trick-help-videos")!, ...clipPaths])]);
    // Delete through Auth only after the user-scoped database checks succeed.
    // Existing Auth foreign-key cleanup removes the associated profile data.
    // Tell the coaches first: afterwards the link to their team is gone.
    if (own) {
      const { error: noticeError } = await admin.rpc("announce_member_deleted", { p_user: targetUserId });
      if (noticeError) console.error("Coach notice not sent", noticeError);
    }
    const { error: deleteError } = await admin.auth.admin.deleteUser(targetUserId);
    if (deleteError) throw deleteError;
    // Auth clean-up does not reach stored files, so remove them here.
    const filesRemaining = await removeFiles(admin, files);
    return respond(origin, { deleted: true, displayName: target.display_name, role: target.role, filesRemaining });
  } catch (error) {
    console.error("Account deletion failed", error);
    return respond(origin, { error: "Could not delete that account. Please try again." }, 500);
  }
});
