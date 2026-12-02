"use client";

import { useEffect, useState } from "react";
import { AlertCircle, CheckCircle2 } from "lucide-react";
import type { ViewPerson } from "@/lib/types";
import { api, ApiError } from "./api";

const FIELDS: [string, string][] = [
  ["birth_year", "Year born"],
  ["living", "Living or deceased"],
  ["last_known_location", "Last known location"],
  ["name", "Name"],
  ["sex", "Sex"],
  ["relationship", "Relationship"],
  ["missing_person", "Someone's missing"],
  ["other", "Something else"],
];

const NAME_KEY = "df-sender-name";
const EMAIL_KEY = "df-sender-email";

function remembered(key: string) {
  try {
    return localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

export function CorrectionForm({ slug, person, onDone, onCancel }: { slug: string; person: ViewPerson | null; onDone: () => void; onCancel: () => void }) {
  const [field, setField] = useState(person ? "birth_year" : "missing_person");
  const [proposed, setProposed] = useState("");
  const [note, setNote] = useState("");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [error, setError] = useState<{ message: string; field?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  useEffect(() => {
    setName(remembered(NAME_KEY));
    setEmail(remembered(EMAIL_KEY));
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError({ message: "Add your name so the owner knows who sent this", field: "senderName" });
      return;
    }
    setBusy(true);
    try {
      await api(`/api/t/${slug}/corrections`, {
        body: { personId: person?.id ?? null, field, proposed, note: note || null, senderName: name, senderEmail: email || null },
      });
      try {
        localStorage.setItem(NAME_KEY, name.trim());
        if (email) localStorage.setItem(EMAIL_KEY, email.trim());
      } catch {
        /* storage blocked */
      }
      setSent(true);
    } catch (err) {
      setError(err instanceof ApiError ? { message: err.message, field: err.data.field as string | undefined } : { message: "Couldn't send. Try again." });
    } finally {
      setBusy(false);
    }
  };

  if (sent) {
    return (
      <div className="stack">
        <div className="notice notice-success" role="status">
          <CheckCircle2 aria-hidden="true" />
          <div>
            <strong>Sent for review</strong>
            <div>The tree owner will check it. Nothing changes until they approve it.</div>
          </div>
        </div>
        <button className="btn" type="button" onClick={onDone} data-autofocus>
          Done
        </button>
      </div>
    );
  }

  const proposedInput = (() => {
    if (field === "living")
      return (
        <select id="cf-proposed" className="select" value={proposed} onChange={(e) => setProposed(e.target.value)} required>
          <option value="">Choose</option>
          <option value="Living">Living</option>
          <option value="Deceased">Deceased</option>
        </select>
      );
    if (field === "sex")
      return (
        <select id="cf-proposed" className="select" value={proposed} onChange={(e) => setProposed(e.target.value)} required>
          <option value="">Choose</option>
          <option value="Male">Male</option>
          <option value="Female">Female</option>
          <option value="Unknown">Unknown</option>
        </select>
      );
    if (field === "birth_year")
      return <input id="cf-proposed" className="input mono" inputMode="numeric" placeholder="1962" maxLength={4} value={proposed} onChange={(e) => setProposed(e.target.value.replace(/\D/g, ""))} required />;
    if (field === "last_known_location" || field === "name")
      return <input id="cf-proposed" className="input" value={proposed} placeholder={field === "name" ? 'First Middle Last "Nickname"' : "City, state, country"} onChange={(e) => setProposed(e.target.value)} required maxLength={500} />;
    return <textarea id="cf-proposed" className="textarea" value={proposed} onChange={(e) => setProposed(e.target.value)} required maxLength={500} placeholder={field === "missing_person" ? "Who's missing and how they're related" : ""} />;
  })();

  return (
    <form onSubmit={submit} noValidate>
      <p className="muted" style={{ marginTop: 0 }}>
        {person ? `Suggest a fix for ${person.cardName.replace(/\.$/, "")}.` : "Tell the owner who's missing."} The owner reviews every change.
      </p>
      <div className="field">
        <label htmlFor="cf-field">What needs fixing</label>
        <select id="cf-field" className="select" value={field} onChange={(e) => { setField(e.target.value); setProposed(""); }} data-autofocus>
          {FIELDS.filter(([k]) => person || k === "missing_person" || k === "other").map(([k, l]) => (
            <option key={k} value={k}>
              {l}
            </option>
          ))}
        </select>
      </div>
      <div className="field">
        <label htmlFor="cf-proposed">Correct information</label>
        {proposedInput}
      </div>
      <div className="field">
        <label htmlFor="cf-note">Note or source (optional)</label>
        <textarea id="cf-note" className="textarea" value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} placeholder="e.g. From Grandma's birth certificate" />
      </div>
      <div className="field">
        <label htmlFor="cf-name">Your name</label>
        <input
          id="cf-name"
          className="input"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={80}
          autoComplete="name"
          aria-invalid={error?.field === "senderName"}
          aria-describedby={error?.field === "senderName" ? "cf-err" : undefined}
        />
      </div>
      <div className="field">
        <label htmlFor="cf-email">Your email (optional)</label>
        <input id="cf-email" className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
        <span className="hint">Only the owner sees it, in case they have a question.</span>
      </div>
      {error ? (
        <div className="notice notice-danger" role="alert" id="cf-err" style={{ marginBottom: 14 }}>
          <AlertCircle aria-hidden="true" />
          <span>{error.message}</span>
        </div>
      ) : null}
      <div className="row" style={{ flexWrap: "wrap" }}>
        <button className="btn btn-primary" type="submit" disabled={busy}>
          {busy ? "Sending" : "Send for review"}
        </button>
        <button className="btn btn-ghost" type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}
