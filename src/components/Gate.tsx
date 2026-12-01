"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AlertCircle, KeyRound } from "lucide-react";
import { api, ApiError } from "./api";

declare global {
  interface Window {
    turnstile?: { render: (el: HTMLElement, opts: Record<string, unknown>) => string; reset: (id?: string) => void };
  }
}

/** The only thing a visitor without a session ever sees: tree name + code box. */
export function Gate({ slug, treeName, siteKey, previewCode }: { slug: string; treeName: string; siteKey?: string; previewCode?: string }) {
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [locked, setLocked] = useState(false);
  const [needsBot, setNeedsBot] = useState(false);
  const [botToken, setBotToken] = useState<string | undefined>();
  const botRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!needsBot || !siteKey || !botRef.current) return;
    const render = () => window.turnstile?.render(botRef.current!, { sitekey: siteKey, callback: (t: string) => setBotToken(t) });
    if (window.turnstile) render();
    else {
      const s = document.createElement("script");
      s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js";
      s.async = true;
      s.onload = render;
      document.head.appendChild(s);
    }
  }, [needsBot, siteKey]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!code.trim()) {
      setError("Enter the family code");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api(`/api/t/${slug}/gate`, { body: { code, botToken } });
      window.location.reload();
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
        setLocked(!!err.data.lockedForSeconds);
        if (err.data.needsBotCheck) setNeedsBot(true);
      } else setError("Couldn't check the code. Try again.");
      setBotToken(undefined);
      window.turnstile?.reset();
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="gate">
      <div className="gate-card">
        <div className="gate-cover" aria-hidden="true">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/df-mark-on-dark.svg" alt="" width={56} height={56} />
        </div>
        <h1 className="heading-1" style={{ marginBottom: 8 }}>
          {treeName}
        </h1>
        <p className="muted" style={{ marginTop: 0 }}>
          This family tree is private. Enter the family code you were sent to view it.
        </p>
        <form onSubmit={submit} noValidate>
          <div className="field">
            <label htmlFor="family-code">Family code</label>
            <input
              id="family-code"
              className="input mono"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              autoComplete="off"
              autoCapitalize="characters"
              spellCheck={false}
              placeholder="XXXXX-XXXXX"
              maxLength={64}
              aria-invalid={!!error}
              aria-describedby={error ? "gate-err" : "gate-hint"}
              disabled={locked}
              autoFocus
            />
            <span className="hint" id="gate-hint">
              Capitals, spaces and dashes don&rsquo;t matter.
            </span>
          </div>
          {needsBot && siteKey ? <div ref={botRef} style={{ marginBottom: 14 }} /> : null}
          {error ? (
            <div className="notice notice-danger" role="alert" id="gate-err" style={{ marginBottom: 14 }}>
              <AlertCircle aria-hidden="true" />
              <span>{error}</span>
            </div>
          ) : null}
          <button className="btn btn-primary" type="submit" disabled={busy || locked} style={{ width: "100%" }}>
            <KeyRound aria-hidden="true" /> {busy ? "Checking" : "Enter"}
          </button>
        </form>
        <p className="muted" style={{ fontSize: 14, marginTop: 24 }}>
          Owner or editor? <Link href={`/signin?next=${encodeURIComponent(`/t/${slug}`)}`}>Sign in</Link>
        </p>
        {previewCode ? (
          <p className="muted mono" style={{ fontSize: 12 }}>
            Preview code: {previewCode}
          </p>
        ) : null}
      </div>
    </main>
  );
}
