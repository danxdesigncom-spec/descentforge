"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AlertCircle, ArrowLeft, ArrowRight, Check, Copy, RefreshCw, Undo2, X } from "lucide-react";
import { api } from "./api";
import { Logo } from "./Logo";

type Tab = "review" | "code" | "tree" | "editors" | "activity";

interface ReviewItem {
  id: string;
  kind: string;
  personId: string | null;
  personName: string | null;
  field: string | null;
  fieldLabel: string | null;
  currentValue: unknown;
  proposedValue: unknown;
  note: string | null;
  senderName: string;
  senderEmail: string | null;
  status: string;
  reviewNote: string | null;
  createdAt: string;
  reviewedAt: string | null;
  autoApply: boolean;
}

interface Settings {
  role: "owner" | "editor";
  tree: { name: string; rootMode: "auto" | "manual"; rootPersonA: string | null; rootPersonB: string | null };
  people: { id: string; name: string }[];
  familyCode: string | null;
  hasCode: boolean;
  codeUnreadable: boolean;
  sessionDays: number;
  rotatedAt: string | null;
  members: { role: string; email: string | null; person: string | null }[];
  invites: { id: string; email: string; person: string | null; expiresAt: string; acceptedAt: string | null; revokedAt: string | null }[];
  preview: boolean;
}

const fmtDate = (s: string | null) => (s ? new Date(s).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "");

function show(v: unknown): string {
  if (v == null || v === "") return "(blank)";
  if (typeof v === "boolean") return v ? "Living" : "Deceased";
  if (typeof v === "object") {
    const n = v as Record<string, string | null>;
    return [n.firstName, n.middleName, n.lastName].filter(Boolean).join(" ") + (n.nickname ? ` "${n.nickname}"` : "");
  }
  return String(v);
}

export function Manage({ slug, treeName, role }: { slug: string; treeName: string; role: "owner" | "editor" }) {
  const [tab, setTab] = useState<Tab>("review");
  const [pendingCount, setPendingCount] = useState<number | null>(null);
  const tabs: [Tab, string][] = [
    ["review", "Review"],
    ["code", "Family code"],
    ["tree", "Tree"],
    ["editors", "Editors"],
    ["activity", "Activity"],
  ];
  return (
    <div className="shell">
      <header className="topbar">
        <Logo />
        <span className="spacer" />
        <Link href={`/t/${slug}`} className="btn btn-sm">
          <ArrowLeft aria-hidden="true" /> Back to the tree
        </Link>
      </header>
      <main className="page">
        <h1 className="heading-1" style={{ marginBottom: 4 }}>
          {treeName}
        </h1>
        <p className="muted" style={{ marginTop: 0 }}>
          You&rsquo;re the {role === "owner" ? "Owner" : "an Editor"} of this tree.
        </p>
        <div className="manage-tabs" role="tablist">
          {tabs.map(([k, l]) => (
            <button key={k} role="tab" type="button" aria-selected={tab === k} onClick={() => setTab(k)}>
              {l}
              {k === "review" && pendingCount ? <span className="count-dot">{pendingCount}</span> : null}
            </button>
          ))}
        </div>
        {tab === "review" ? <Review slug={slug} onCount={setPendingCount} /> : null}
        {tab === "code" ? <CodeTab slug={slug} /> : null}
        {tab === "tree" ? <TreeTab slug={slug} /> : null}
        {tab === "editors" ? <EditorsTab slug={slug} /> : null}
        {tab === "activity" ? <ActivityTab slug={slug} /> : null}
      </main>
    </div>
  );
}

function useLoad<T>(path: string) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      setData(await api<T>(path));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load");
    }
  }, [path]);
  useEffect(() => {
    void load();
  }, [load]);
  return { data, error, reload: load };
}

function Err({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <div className="notice notice-danger" role="alert" style={{ margin: "12px 0" }}>
      <AlertCircle aria-hidden="true" />
      <span>{message}</span>
    </div>
  );
}

// ---------------------------------------------------------------------------

function Review({ slug, onCount }: { slug: string; onCount: (n: number) => void }) {
  const { data, error, reload } = useLoad<{ pending: ReviewItem[]; decided: ReviewItem[] }>(`/api/t/${slug}/review`);
  useEffect(() => {
    if (data) onCount(data.pending.length);
  }, [data, onCount]);
  if (error) return <Err message={error} />;
  if (!data) return <p className="muted">Loading</p>;
  const sorted = [...data.pending].sort((a, b) => `${a.personName}${a.field}`.localeCompare(`${b.personName}${b.field}`));
  return (
    <div>
      {sorted.length === 0 ? <p className="muted">Nothing to review. New corrections from relatives show up here.</p> : null}
      {sorted.map((c) => (
        <ReviewCard key={c.id} slug={slug} item={c} onDone={reload} />
      ))}
      {data.decided.length ? (
        <>
          <h2 className="heading-3" style={{ margin: "32px 0 8px" }}>
            Reviewed
          </h2>
          <ul className="list-plain">
            {data.decided.map((c) => (
              <li key={c.id}>
                <span>
                  {c.personName ?? "New person"} · {c.fieldLabel}: {show(c.proposedValue)}
                  <br />
                  <span className="muted" style={{ fontSize: 13 }}>
                    From {c.senderName} · {fmtDate(c.reviewedAt)}
                    {c.reviewNote ? ` · ${c.reviewNote}` : ""}
                  </span>
                </span>
                <span className="badge">{c.status[0]!.toUpperCase() + c.status.slice(1)}</span>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}

function ReviewCard({ slug, item: c, onDone }: { slug: string; item: ReviewItem; onDone: () => void }) {
  const [editing, setEditing] = useState(false);
  const [declining, setDeclining] = useState(false);
  const [value, setValue] = useState<unknown>(() => initialEditValue(c));
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const act = async (action: "approve" | "decline", withValue?: unknown) => {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/t/${slug}/review`, { body: { id: c.id, action, value: withValue, note: note || undefined } });
      onDone();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save");
    } finally {
      setBusy(false);
    }
  };

  return (
    <article className="review-item" aria-label={`Correction for ${c.personName ?? "the tree"}`}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <strong>
          {c.personName ?? "Someone's missing"} · {c.fieldLabel}
        </strong>
        <span className="muted" style={{ fontSize: 13 }}>
          {fmtDate(c.createdAt)}
        </span>
      </div>
      <div className="diff">
        {c.personId && c.autoApply ? (
          <>
            <span className="old">{show(c.currentValue)}</span>
            <ArrowRight aria-label="changes to" style={{ width: 16, height: 16 }} />
          </>
        ) : null}
        <strong>{show(c.proposedValue)}</strong>
      </div>
      {c.note ? <p style={{ margin: "0 0 8px" }}>&ldquo;{c.note}&rdquo;</p> : null}
      <p className="muted" style={{ margin: "0 0 12px", fontSize: 13 }}>
        From {c.senderName}
        {c.senderEmail ? (
          <>
            {" "}
            · <a href={`mailto:${c.senderEmail}`}>{c.senderEmail}</a>
          </>
        ) : null}
      </p>
      {!c.autoApply ? (
        <p className="muted" style={{ fontSize: 13, marginTop: 0 }}>
          This one can&rsquo;t be applied automatically. Make the change in the tree, then mark it done.
        </p>
      ) : null}
      {editing ? <EditValue field={c.field} value={value} onChange={setValue} /> : null}
      {declining ? (
        <div className="field">
          <label htmlFor={`dn-${c.id}`}>Note to keep with the decision (optional)</label>
          <input id={`dn-${c.id}`} className="input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
        </div>
      ) : null}
      <Err message={error} />
      <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
        {declining ? (
          <>
            <button type="button" className="btn btn-danger" disabled={busy} onClick={() => void act("decline")}>
              Decline
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => setDeclining(false)}>
              Cancel
            </button>
          </>
        ) : editing ? (
          <>
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void act("approve", value)}>
              <Check aria-hidden="true" /> Save and approve
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => setEditing(false)}>
              Cancel
            </button>
          </>
        ) : (
          <>
            <button type="button" className="btn btn-primary" disabled={busy} onClick={() => void act("approve")}>
              <Check aria-hidden="true" /> {c.autoApply ? "Approve" : "Mark done"}
            </button>
            {c.autoApply ? (
              <button type="button" className="btn" onClick={() => setEditing(true)}>
                Edit then approve
              </button>
            ) : null}
            <button type="button" className="btn btn-ghost" onClick={() => setDeclining(true)}>
              <X aria-hidden="true" /> Decline
            </button>
          </>
        )}
      </div>
    </article>
  );
}

function initialEditValue(c: ReviewItem): unknown {
  if (c.field === "name") {
    const text = String(c.proposedValue ?? "");
    const nick = text.match(/"([^"]+)"/)?.[1] ?? "";
    const parts = text.replace(/"[^"]*"/g, "").trim().split(/\s+/).filter(Boolean);
    return { firstName: parts[0] ?? "", middleName: parts.length > 2 ? parts.slice(1, -1).join(" ") : "", lastName: parts.length > 1 ? parts.at(-1) : "", nickname: nick };
  }
  return c.proposedValue;
}

function EditValue({ field, value, onChange }: { field: string | null; value: unknown; onChange: (v: unknown) => void }) {
  if (field === "name") {
    const v = value as Record<string, string>;
    const set = (k: string, x: string) => onChange({ ...v, [k]: x });
    return (
      <div className="row" style={{ flexWrap: "wrap" }}>
        {(["firstName", "middleName", "lastName", "nickname"] as const).map((k) => (
          <div className="field" key={k} style={{ minWidth: 140 }}>
            <label htmlFor={`ev-${k}`}>{{ firstName: "First", middleName: "Middle", lastName: "Last", nickname: "Nickname" }[k]}</label>
            <input id={`ev-${k}`} className="input" value={v[k] ?? ""} onChange={(e) => set(k, e.target.value)} />
          </div>
        ))}
      </div>
    );
  }
  if (field === "living" || field === "sex") {
    const opts = field === "living" ? ["Living", "Deceased"] : ["Male", "Female", "Unknown"];
    return (
      <div className="field">
        <label htmlFor="ev-sel">Approve as</label>
        <select id="ev-sel" className="select" value={String(value)} onChange={(e) => onChange(e.target.value)}>
          {opts.map((o) => (
            <option key={o}>{o}</option>
          ))}
        </select>
      </div>
    );
  }
  return (
    <div className="field">
      <label htmlFor="ev-txt">Approve as</label>
      <input id="ev-txt" className={`input${field === "birth_year" ? " mono" : ""}`} value={String(value ?? "")} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

// ---------------------------------------------------------------------------

function CodeTab({ slug }: { slug: string }) {
  const { data, error, reload } = useLoad<Settings>(`/api/t/${slug}/settings`);
  const [confirm, setConfirm] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  if (error) return <Err message={error} />;
  if (!data) return <p className="muted">Loading</p>;
  const owner = data.role === "owner";
  const link = typeof window !== "undefined" ? `${window.location.origin}/t/${slug}` : `/t/${slug}`;
  const copy = async (text: string, what: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setMsg(`${what} copied`);
    } catch {
      setMsg("Copy didn't work. Select the text instead.");
    }
  };
  const rotate = async () => {
    setErr(null);
    try {
      await api(`/api/t/${slug}/settings`, { body: { op: "rotate" } });
      setConfirm(false);
      setMsg("New code made. Everyone who used the old code will need this one.");
      void reload();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Couldn't rotate");
    }
  };
  return (
    <div className="stack">
      <section className="panel stack">
        <h2 className="heading-3">Family code</h2>
        {data.hasCode && data.familyCode ? (
          <div className="row" style={{ alignItems: "center", flexWrap: "wrap" }}>
            <span className="code-display" style={{ flex: "none" }}>
              {data.familyCode}
            </span>
            <button type="button" className="btn btn-sm" style={{ flex: "none" }} onClick={() => void copy(data.familyCode!, "Code")}>
              <Copy aria-hidden="true" /> Copy code
            </button>
          </div>
        ) : (
          <p className="muted">{data.codeUnreadable ? "The code can't be read with the current key. Make a new one." : "No code yet. Make one to let relatives in."}</p>
        )}
        <div className="field" style={{ marginBottom: 0 }}>
          <span className="label-text">Link to send with the code</span>
          <div className="row" style={{ flexWrap: "wrap" }}>
            <input className="input mono" readOnly value={link} aria-label="Tree link" onFocus={(e) => e.target.select()} />
            <button type="button" className="btn btn-sm" style={{ flex: "none" }} onClick={() => void copy(link, "Link")}>
              <Copy aria-hidden="true" /> Copy link
            </button>
          </div>
        </div>
        {msg ? (
          <p role="status" className="muted" style={{ margin: 0 }}>
            {msg}
          </p>
        ) : null}
        <p className="muted" style={{ fontSize: 13, margin: 0 }}>
          Last changed {fmtDate(data.rotatedAt)}
        </p>
      </section>
      {owner ? (
        <section className="panel stack">
          <h2 className="heading-3">{data.hasCode ? "Make a new code" : "Make the first code"}</h2>
          <p className="muted" style={{ margin: 0 }}>
            A new code signs everyone out on their next visit. They&rsquo;ll need the new code to get back in.
          </p>
          {confirm ? (
            <div className="row" style={{ flexWrap: "wrap" }}>
              <button type="button" className="btn btn-danger" onClick={() => void rotate()}>
                <RefreshCw aria-hidden="true" /> Yes, make a new code
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => setConfirm(false)}>
                Keep the current code
              </button>
            </div>
          ) : (
            <div>
              <button type="button" className="btn" onClick={() => (data.hasCode ? setConfirm(true) : void rotate())}>
                <RefreshCw aria-hidden="true" /> {data.hasCode ? "Make a new code" : "Make a code"}
              </button>
            </div>
          )}
          <Err message={err} />
          <div className="field" style={{ marginBottom: 0 }}>
            <label htmlFor="sess">Stay signed in on a device for</label>
            <select
              id="sess"
              className="select"
              style={{ maxWidth: 260 }}
              value={data.sessionDays}
              onChange={async (e) => {
                await api(`/api/t/${slug}/settings`, { body: { op: "session_days", days: Number(e.target.value) } });
                setMsg("Saved. Applies to new entries.");
                void reload();
              }}
            >
              <option value={0}>Ask every visit</option>
              <option value={1}>1 day</option>
              <option value={7}>7 days</option>
              <option value={30}>30 days</option>
              <option value={90}>90 days</option>
            </select>
          </div>
        </section>
      ) : null}
    </div>
  );
}

function TreeTab({ slug }: { slug: string }) {
  const { data, error, reload } = useLoad<Settings>(`/api/t/${slug}/settings`);
  const [name, setName] = useState("");
  const [mode, setMode] = useState<"auto" | "manual">("auto");
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!data) return;
    setName(data.tree.name);
    setMode(data.tree.rootMode);
    setA(data.tree.rootPersonA ?? "");
    setB(data.tree.rootPersonB ?? "");
  }, [data]);
  if (error) return <Err message={error} />;
  if (!data) return <p className="muted">Loading</p>;
  const owner = data.role === "owner";
  const save = async (body: Record<string, unknown>) => {
    setErr(null);
    try {
      await api(`/api/t/${slug}/settings`, { body });
      setMsg("Saved");
      void reload();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Couldn't save");
    }
  };
  return (
    <div className="stack">
      {!owner ? <p className="muted">Only the Owner can change these.</p> : null}
      <section className="panel">
        <div className="field">
          <label htmlFor="tname">Tree name</label>
          <input id="tname" className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} disabled={!owner} />
        </div>
        <button type="button" className="btn" disabled={!owner || !name.trim()} onClick={() => void save({ op: "rename", name })}>
          Save name
        </button>
      </section>
      <section className="panel">
        <h2 className="heading-3" style={{ marginBottom: 8 }}>
          Root
        </h2>
        <p className="muted" style={{ marginTop: 0 }}>
          The Root is the couple at the top of the Family View. Bloodline is worked out from them. Automatic follows your father&rsquo;s line up to the oldest person you&rsquo;ve added.
        </p>
        <div className="field">
          <label htmlFor="rmode">Root</label>
          <select id="rmode" className="select" value={mode} onChange={(e) => setMode(e.target.value as "auto")} disabled={!owner}>
            <option value="auto">Automatic</option>
            <option value="manual">Choose people</option>
          </select>
        </div>
        {mode === "manual" ? (
          <div className="row" style={{ flexWrap: "wrap" }}>
            {[
              ["ra", "First Root person", a, setA],
              ["rb", "Second Root person (optional)", b, setB],
            ].map(([id, label, val, set]) => (
              <div className="field" key={id as string}>
                <label htmlFor={id as string}>{label as string}</label>
                <select id={id as string} className="select" value={val as string} onChange={(e) => (set as (v: string) => void)(e.target.value)} disabled={!owner}>
                  <option value="">None</option>
                  {data.people.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>
        ) : null}
        <button type="button" className="btn" disabled={!owner} onClick={() => void save({ op: "root", mode, a: a || null, b: b || null })}>
          Save root
        </button>
      </section>
      {msg ? <p role="status" className="muted">{msg}</p> : null}
      <Err message={err} />
    </div>
  );
}

function EditorsTab({ slug }: { slug: string }) {
  const { data, error, reload } = useLoad<Settings>(`/api/t/${slug}/settings`);
  const [email, setEmail] = useState("");
  const [person, setPerson] = useState("");
  const [result, setResult] = useState<{ link: string; emailed: boolean } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  if (error) return <Err message={error} />;
  if (!data) return <p className="muted">Loading</p>;
  return (
    <div className="stack">
      <section className="panel">
        <h2 className="heading-3" style={{ marginBottom: 8 }}>
          People who can edit
        </h2>
        <ul className="list-plain">
          {data.members.map((m, i) => (
            <li key={i}>
              <span>
                {m.person ?? m.email ?? "Member"}
                {m.email ? <span className="muted"> · {m.email}</span> : null}
              </span>
              <span className="badge">{m.role === "owner" ? "Owner" : "Editor"}</span>
            </li>
          ))}
        </ul>
      </section>
      {data.role === "owner" ? (
        <section className="panel">
          <h2 className="heading-3" style={{ marginBottom: 8 }}>
            Invite an editor
          </h2>
          <p className="muted" style={{ marginTop: 0 }}>
            Editors add and edit people and review corrections. They sign in with their own email.
          </p>
          {data.preview ? (
            <div className="notice" style={{ marginBottom: 14 }}>
              <AlertCircle aria-hidden="true" />
              <span>Invites need the real database. In the preview, Selena is already an Editor: sign in as her to try it.</span>
            </div>
          ) : null}
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setErr(null);
              try {
                setResult(await api(`/api/t/${slug}/invites`, { body: { email, personId: person || null } }));
                setEmail("");
                void reload();
              } catch (x) {
                setErr(x instanceof Error ? x.message : "Couldn't invite");
              }
            }}
          >
            <div className="row" style={{ flexWrap: "wrap" }}>
              <div className="field">
                <label htmlFor="inv-email">Email</label>
                <input id="inv-email" type="email" className="input" value={email} onChange={(e) => setEmail(e.target.value)} required />
              </div>
              <div className="field">
                <label htmlFor="inv-person">Their card in the tree</label>
                <select id="inv-person" className="select" value={person} onChange={(e) => setPerson(e.target.value)}>
                  <option value="">Not linked</option>
                  {data.people.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <button type="submit" className="btn" disabled={!email || data.preview}>
              Send invite
            </button>
          </form>
          <Err message={err} />
          {result ? (
            <div className="notice notice-success" style={{ marginTop: 14, display: "block" }} role="status">
              {result.emailed ? "Invite emailed. " : "Couldn't email it. "}
              They can also use this link: <span className="mono" style={{ wordBreak: "break-all" }}>{result.link}</span>
            </div>
          ) : null}
          {data.invites.length ? (
            <ul className="list-plain" style={{ marginTop: 16 }}>
              {data.invites.map((i) => (
                <li key={i.id}>
                  <span>
                    {i.email}
                    {i.person ? <span className="muted"> · {i.person}</span> : null}
                  </span>
                  <span className="badge">{i.acceptedAt ? "Joined" : i.revokedAt ? "Revoked" : new Date(i.expiresAt) < new Date() ? "Expired" : "Pending"}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}

interface ActivityItem {
  id: number;
  action: string;
  targetTable: string;
  targetName: string | null;
  actorLabel: string | null;
  createdAt: string;
  fields: string[];
  undoable: boolean;
}

const ACTION: Record<string, string> = {
  create: "Added",
  update: "Edited",
  delete: "Removed",
  restore: "Restored",
  approve: "Approved a correction",
  decline: "Declined a correction",
  code_rotate: "Made a new family code",
};
const TABLE: Record<string, string> = { people: "", parent_child: "a parent link", partnerships: "a partnership", trees: "tree settings", access_codes: "", change_requests: "" };

function ActivityTab({ slug }: { slug: string }) {
  const { data, error, reload } = useLoad<{ activity: ActivityItem[] }>(`/api/t/${slug}/activity`);
  const [err, setErr] = useState<string | null>(null);
  if (error) return <Err message={error} />;
  if (!data) return <p className="muted">Loading</p>;
  if (!data.activity.length) return <p className="muted">No changes yet.</p>;
  return (
    <>
      <Err message={err} />
      <ul className="list-plain">
        {data.activity.map((a) => (
          <li key={a.id}>
            <span>
              {ACTION[a.action] ?? a.action} {a.targetName ?? TABLE[a.targetTable] ?? ""}
              {a.fields.length ? <span className="muted"> · {a.fields.join(", ")}</span> : null}
              <br />
              <span className="muted" style={{ fontSize: 13 }}>
                {fmtDate(a.createdAt)}
                {a.actorLabel ? ` · ${a.action === "approve" || a.action === "decline" ? "from " : ""}${a.actorLabel}` : ""}
              </span>
            </span>
            {a.undoable ? (
              <button
                type="button"
                className="btn btn-sm"
                onClick={async () => {
                  setErr(null);
                  try {
                    await api(`/api/t/${slug}/activity`, { body: { undo: a.id } });
                    void reload();
                  } catch (x) {
                    setErr(x instanceof Error ? x.message : "Couldn't undo");
                  }
                }}
              >
                <Undo2 aria-hidden="true" /> Undo
              </button>
            ) : null}
          </li>
        ))}
      </ul>
    </>
  );
}
