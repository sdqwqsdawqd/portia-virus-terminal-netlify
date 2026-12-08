"use server";

import { redirect } from "next/navigation";
import { createServerSupabaseClient } from "@/lib/supabase/server";

// Owner 2026-12-08: the new password of an editor who opened the recovery link (/auth/confirm made the session). The session then ends, so the
// editor signs in with the new password like any other time.
export async function setNewPassword(formData: FormData) {
  const password = String(formData.get("password") ?? "");
  const repeat = String(formData.get("repeat") ?? "");
  if (password.length < 8) redirect("/owner-login/reset?error=short");
  if (password !== repeat) redirect("/owner-login/reset?error=mismatch");
  const supabase = await createServerSupabaseClient();
  const { data } = await supabase.auth.getUser();
  if (!data.user) redirect("/owner-login/reset?error=link");
  const { error } = await supabase.auth.updateUser({ password });
  if (error) redirect(`/owner-login/reset?error=${error.code === "weak_password" ? "weak" : error.code === "same_password" ? "same" : "failed"}`);
  await supabase.auth.signOut();
  redirect("/owner-login?success=password");
}
