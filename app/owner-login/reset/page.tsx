import Link from "next/link";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import { setNewPassword } from "./actions";

export const dynamic = "force-dynamic";

const errors: Record<string, string> = {
  link: "Ссылка устарела. Нужна новая от владельца.",
  short: "Пароль — не короче 8 символов.",
  mismatch: "Пароли не совпадают.",
  weak: "Пароль слишком простой.",
  same: "Новый пароль совпадает со старым.",
  failed: "Не удалось сменить пароль. Повторите позже.",
};

// Owner 2026-12-08: the page of the recovery link — a new password for the editor's own account.
export default async function ResetPasswordPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  let signedIn = false;
  try {
    const supabase = await createServerSupabaseClient();
    signedIn = Boolean((await supabase.auth.getUser()).data.user);
  } catch {}
  return (
    <main className="owner-login-page">
      <section className="owner-login-card">
        <span className="eyebrow">PORTIA // РЕДАКТОР</span>
        <h1>Новый пароль</h1>
        {error && <div className="owner-login-alert">{errors[error] ?? errors.failed}</div>}
        {signedIn ? (
          <form action={setNewPassword}>
            <label><span>Новый пароль</span><input name="password" type="password" autoComplete="new-password" minLength={8} required /></label>
            <label><span>Ещё раз</span><input name="repeat" type="password" autoComplete="new-password" minLength={8} required /></label>
            <div className="owner-login-actions"><button type="submit">СОХРАНИТЬ ПАРОЛЬ</button></div>
          </form>
        ) : !error && <div className="owner-login-alert">{errors.link}</div>}
        <Link href="/owner-login">← КО ВХОДУ</Link>
      </section>
    </main>
  );
}
