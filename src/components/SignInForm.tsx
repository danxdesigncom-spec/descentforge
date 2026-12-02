"use client";

import { useState } from "react";
import { AlertCircle, CheckCircle2, Mail } from "lucide-react";
import { api } from "./api";

export function SignInForm({ next, error: initialError, preview, previewUsers }: { next: string; error: string | null; preview: boolean; previewUsers: { id: string; label: string; detail: string }[] }) {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(initialError);
  const [busy, setBusy] = useState(false);

  if (preview) {
    return (
      <div className="stack">
        <div className="notice">
          <AlertCircle aria-hidden="true" />
          <span>Preview mode has no email. Pick a sample account to sign in as.</span>
        </div>
        <ul className="pick-list" style={{ maxHeight: "none" }}>
          {previewUsers.map((u) => (
            <li key={u.id}>
              <button
                type="button"
                onClick={async () => {
                  const r = await api<{ next: string }>("/api/auth/local", { body: { userId: u.id } });
                  window.location.href = next || r.next;
                }}
              >
                <span>
                  <strong>{u.label}</strong>
                  <br />
                  <span className="muted" style={{ fontSize: 13 }}>{u.detail}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  return (
    <div className="stack">
      {sent ? (
        <div className="notice notice-success" role="status">
          <CheckCircle2 aria-hidden="true" />
          <span>{sent}</span>
        </div>
      ) : (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError(null);
            try {
              const r = await api<{ message: string }>("/api/auth/magic-link", { body: { email, next } });
              setSent(r.message);
            } catch (err) {
              setError(err instanceof Error ? err.message : "Couldn't send the link");
            } finally {
              setBusy(false);
            }
          }}
        >
          <div className="field">
            <label htmlFor="email">Email</label>
            <input id="email" type="email" className="input" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required autoFocus />
          </div>
          {error ? (
            <div className="notice notice-danger" role="alert" style={{ marginBottom: 14 }}>
              <AlertCircle aria-hidden="true" />
              <span>{error}</span>
            </div>
          ) : null}
          <button type="submit" className="btn btn-primary" style={{ width: "100%" }} disabled={busy}>
            <Mail aria-hidden="true" /> {busy ? "Sending" : "Email me a sign-in link"}
          </button>
        </form>
      )}
      <a className="btn" style={{ width: "100%" }} href={`/api/auth/google${next ? `?next=${encodeURIComponent(next)}` : ""}`}>
        Continue with Google
      </a>
    </div>
  );
}
