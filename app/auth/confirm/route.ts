import { type NextRequest, NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

// Owner 2026-12-08: the link of the recovery email (Supabase template «Reset password»: {{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery).
// The one-time code becomes a session in THIS browser, then the page asks for the new password. Only recovery; the target is fixed, never from the URL.
export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const tokenHash = url.searchParams.get("token_hash") ?? "";
  const type = url.searchParams.get("type");
  const target = new URL("/owner-login/reset", url.origin);
  if (type === "recovery" && /^[A-Za-z0-9_-]{10,200}$/u.test(tokenHash)) {
    try {
      const supabase = await createServerSupabaseClient();
      const { error } = await supabase.auth.verifyOtp({ type: "recovery", token_hash: tokenHash });
      if (!error) return NextResponse.redirect(target);
    } catch {}
  }
  target.searchParams.set("error", "link");
  return NextResponse.redirect(target);
}
