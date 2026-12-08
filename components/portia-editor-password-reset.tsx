"use client";

import { useState } from "react";

// Owner 2026-12-08: «сбрасывать пароли» — one press emails the editor a link to set a new password (POST /api/editors/password-reset). The owner
// never sees or sets the password; a second press waits for the answer of the first.
export function PasswordResetButton({ email }: { email: string }) {
  const [state, setState] = useState<{ busy: boolean; text: string; error: boolean }>({ busy: false, text: "", error: false });
  const send = async () => {
    setState({ busy: true, text: "", error: false });
    try {
      const response = await fetch("/api/editors/password-reset", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email }) });
      const body = await response.json().catch(() => ({})) as { message?: string; error?: string };
      setState({ busy: false, text: response.ok ? body.message ?? "Письмо отправлено." : body.error ?? "Не удалось отправить письмо.", error: !response.ok });
    } catch {
      setState({ busy: false, text: "Нет связи с сервером.", error: true });
    }
  };
  return <span className="access-password-reset">
    <button type="button" className="secondary-control" disabled={state.busy} onClick={() => void send()}>{state.busy ? "ОТПРАВКА…" : "СБРОС ПАРОЛЯ"}</button>
    {state.text && <span className={`access-tab-note${state.error ? " is-error" : ""}`} role="status">{state.text}</span>}
  </span>;
}
