"use client";

import { useMemo, useState } from "react";
import { AlertCircle, Trash2 } from "lucide-react";
import type { Person, TreeView, ViewPerson } from "@/lib/types";
import { api, ApiError } from "./api";

type Kind = "parent" | "partner" | "child" | "sibling";
export const ADD_LABEL: Record<Kind, string> = { parent: "Add a parent", partner: "Add a partner", child: "Add a child", sibling: "Add a sibling" };

const LINK_TYPES = ["biological", "adopted", "step", "foster", "guardian", "unknown"] as const;
const PARTNER_TYPES = ["married", "partners", "engaged", "divorced", "separated", "widowed"] as const;
const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1);

interface FormState {
  firstName: string;
  middleName: string;
  lastName: string;
  birthSurname: string;
  nickname: string;
  suffix: string;
  sex: "male" | "female" | "unknown";
  status: "auto" | "living" | "deceased";
  birth: string;
  death: string;
  birthPlace: string;
  lastKnownLocation: string;
  hideAdoptedLabel: boolean;
  bio: string;
}

const datePart = (d?: string | null, p?: string | null) => {
  if (!d) return "";
  if (p === "year" || p === "about" || p === "before" || p === "after" || p === "between") return d.slice(0, 4);
  if (p === "month") return d.slice(0, 7);
  return d;
};

function initial(p?: Person | null, defaults: Partial<FormState> = {}): FormState {
  return {
    firstName: p?.firstName ?? "",
    middleName: p?.middleName ?? "",
    lastName: p?.lastName ?? defaults.lastName ?? "",
    birthSurname: p?.birthSurname ?? "",
    nickname: p?.nickname ?? "",
    suffix: p?.suffix ?? "",
    sex: p?.sex ?? "unknown",
    status: p?.isLivingOverride == null ? "auto" : p.isLivingOverride ? "living" : "deceased",
    birth: datePart(p?.birthDate, p?.birthPrecision),
    death: datePart(p?.deathDate, p?.deathPrecision),
    birthPlace: p?.birthPlace ?? "",
    lastKnownLocation: p?.lastKnownLocation ?? "",
    hideAdoptedLabel: p?.hideAdoptedLabel ?? false,
    bio: p?.bio ?? "",
  };
}

function Field({ id, label, hint, children }: { id: string; label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children}
      {hint ? <span className="hint">{hint}</span> : null}
    </div>
  );
}

function PersonFields({ f, set, full }: { f: FormState; set: (p: Partial<FormState>) => void; full: boolean }) {
  return (
    <>
      <div className="row">
        <Field id="pe-first" label="First name">
          <input id="pe-first" className="input" value={f.firstName} onChange={(e) => set({ firstName: e.target.value })} required maxLength={80} data-autofocus />
        </Field>
        <Field id="pe-middle" label="Middle name">
          <input id="pe-middle" className="input" value={f.middleName} onChange={(e) => set({ middleName: e.target.value })} maxLength={80} />
        </Field>
      </div>
      <div className="row">
        <Field id="pe-last" label="Last name">
          <input id="pe-last" className="input" value={f.lastName} onChange={(e) => set({ lastName: e.target.value })} maxLength={80} />
        </Field>
        <Field id="pe-nick" label="Nickname">
          <input id="pe-nick" className="input" value={f.nickname} onChange={(e) => set({ nickname: e.target.value })} maxLength={40} />
        </Field>
      </div>
      <div className="row">
        <Field id="pe-sex" label="Sex">
          <select id="pe-sex" className="select" value={f.sex} onChange={(e) => set({ sex: e.target.value as FormState["sex"] })}>
            <option value="male">Male</option>
            <option value="female">Female</option>
            <option value="unknown">Unknown</option>
          </select>
        </Field>
        <Field id="pe-status" label="Living or deceased">
          <select id="pe-status" className="select" value={f.status} onChange={(e) => set({ status: e.target.value as FormState["status"] })}>
            <option value="auto">Work it out from dates</option>
            <option value="living">Living</option>
            <option value="deceased">Deceased</option>
          </select>
        </Field>
      </div>
      <div className="row">
        <Field id="pe-birth" label="Born" hint="YYYY, YYYY-MM or YYYY-MM-DD">
          <input id="pe-birth" className="input mono" value={f.birth} onChange={(e) => set({ birth: e.target.value.trim() })} placeholder="1962-04-12" maxLength={10} />
        </Field>
        <Field id="pe-death" label="Died">
          <input id="pe-death" className="input mono" value={f.death} onChange={(e) => set({ death: e.target.value.trim() })} placeholder="Leave blank if living" maxLength={10} />
        </Field>
      </div>
      <Field id="pe-loc" label="Last known location" hint="Shown as approximate, e.g. Riverside, CA">
        <input id="pe-loc" className="input" value={f.lastKnownLocation} onChange={(e) => set({ lastKnownLocation: e.target.value })} maxLength={120} />
      </Field>
      {full ? (
        <>
          <div className="row">
            <Field id="pe-bsur" label="Birth surname">
              <input id="pe-bsur" className="input" value={f.birthSurname} onChange={(e) => set({ birthSurname: e.target.value })} maxLength={80} />
            </Field>
            <Field id="pe-suffix" label="Suffix">
              <input id="pe-suffix" className="input" value={f.suffix} onChange={(e) => set({ suffix: e.target.value })} maxLength={20} placeholder="Jr." />
            </Field>
          </div>
          <Field id="pe-bplace" label="Birthplace">
            <input id="pe-bplace" className="input" value={f.birthPlace} onChange={(e) => set({ birthPlace: e.target.value })} maxLength={120} />
          </Field>
          <Field id="pe-bio" label="Notes">
            <textarea id="pe-bio" className="textarea" value={f.bio} onChange={(e) => set({ bio: e.target.value })} maxLength={10000} />
          </Field>
          <label className="check">
            <input type="checkbox" checked={f.hideAdoptedLabel} onChange={(e) => set({ hideAdoptedLabel: e.target.checked })} />
            Hide the &ldquo;Adopted&rdquo; label for this person
          </label>
        </>
      ) : null}
    </>
  );
}

function ErrorNote({ message }: { message: string }) {
  return (
    <div className="notice notice-danger" role="alert" style={{ marginBottom: 14 }}>
      <AlertCircle aria-hidden="true" />
      <span>{message}</span>
    </div>
  );
}

// ---------------------------------------------------------------------------

export function AddRelativeForm({
  slug,
  view,
  of,
  kind,
  onSaved,
  onCancel,
}: {
  slug: string;
  view: TreeView;
  of: ViewPerson;
  kind: Kind;
  onSaved: (msg: string) => void;
  onCancel: () => void;
}) {
  const ofFull = of.full;
  const names = useMemo(() => new Map(view.people.map((p) => [p.id, p.cardName])), [view.people]);
  const parentsOfOf = view.links.filter((l) => l.childId === of.id).map((l) => l.parentId);
  const partnersOfOf = view.partnerships.filter((p) => p.a === of.id || p.b === of.id).map((p) => (p.a === of.id ? p.b : p.a));

  const [f, setF] = useState<FormState>(() => initial(null, { lastName: kind === "child" || kind === "sibling" ? (ofFull?.lastName ?? "") : "" }));
  const set = (p: Partial<FormState>) => setF((x) => ({ ...x, ...p }));
  const [linkType, setLinkType] = useState<(typeof LINK_TYPES)[number]>("biological");
  const [partnerType, setPartnerType] = useState<(typeof PARTNER_TYPES)[number]>("married");
  const [otherParent, setOtherParent] = useState<string>(partnersOfOf[0] ?? "");
  const [shared, setShared] = useState<string[]>(parentsOfOf);
  const [alsoPartner, setAlsoPartner] = useState(parentsOfOf.length === 1);
  const [error, setError] = useState<string | null>(null);
  const [dups, setDups] = useState<{ id: string; name: string; birthYear: string | null }[] | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async (force = false) => {
    setError(null);
    setBusy(true);
    try {
      await api(`/api/t/${slug}/people`, {
        body: {
          force,
          person: f,
          relation: {
            kind,
            of: of.id,
            linkType,
            partnershipType: partnerType,
            otherParentId: kind === "child" ? otherParent || null : null,
            sharedParentIds: kind === "sibling" ? shared : undefined,
            alsoPartnerOf: kind === "parent" && alsoPartner && parentsOfOf.length === 1 ? parentsOfOf[0] : null,
          },
        },
      });
      onSaved(`Added ${f.firstName}`);
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) setDups(e.data.duplicates as typeof dups);
      else setError(e instanceof Error ? e.message : "Couldn't save");
    } finally {
      setBusy(false);
    }
  };

  if (kind === "sibling" && parentsOfOf.length === 0) {
    return (
      <div className="stack">
        <p>Siblings share parents. Add a parent for {of.cardName} first, then add siblings who share them.</p>
        <button className="btn" type="button" onClick={onCancel} data-autofocus>
          Back
        </button>
      </div>
    );
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void save(false);
      }}
    >
      <PersonFields f={f} set={set} full={false} />
      {kind === "parent" || kind === "child" ? (
        <Field id="pe-link" label="Type of link">
          <select id="pe-link" className="select" value={linkType} onChange={(e) => setLinkType(e.target.value as typeof linkType)}>
            {LINK_TYPES.map((t) => (
              <option key={t} value={t}>
                {cap(t)}
              </option>
            ))}
          </select>
        </Field>
      ) : null}
      {kind === "partner" || (kind === "parent" && alsoPartner && parentsOfOf.length === 1) ? (
        <Field id="pe-ptype" label="Partnership">
          <select id="pe-ptype" className="select" value={partnerType} onChange={(e) => setPartnerType(e.target.value as typeof partnerType)}>
            {PARTNER_TYPES.map((t) => (
              <option key={t} value={t}>
                {cap(t)}
              </option>
            ))}
          </select>
        </Field>
      ) : null}
      {kind === "parent" && parentsOfOf.length === 1 ? (
        <label className="check" style={{ marginBottom: 14 }}>
          <input type="checkbox" checked={alsoPartner} onChange={(e) => setAlsoPartner(e.target.checked)} />
          Partner of {names.get(parentsOfOf[0]!)}
        </label>
      ) : null}
      {kind === "child" ? (
        <Field id="pe-other" label="Other parent">
          <select id="pe-other" className="select" value={otherParent} onChange={(e) => setOtherParent(e.target.value)}>
            {partnersOfOf.map((id) => (
              <option key={id} value={id}>
                {names.get(id)}
              </option>
            ))}
            <option value="">Not in the tree / unknown</option>
          </select>
        </Field>
      ) : null}
      {kind === "sibling" ? (
        <fieldset className="field" style={{ border: 0, padding: 0, margin: "0 0 14px" }}>
          <legend className="label-text" style={{ marginBottom: 6, fontWeight: 600, fontSize: 13 }}>
            Which parents do they share?
          </legend>
          {parentsOfOf.map((id) => (
            <label key={id} className="check">
              <input type="checkbox" checked={shared.includes(id)} onChange={(e) => setShared((s) => (e.target.checked ? [...s, id] : s.filter((x) => x !== id)))} />
              {names.get(id)}
            </label>
          ))}
          <span className="hint">Share one for a half-sibling.</span>
        </fieldset>
      ) : null}
      {dups ? (
        <div className="notice" role="alert" style={{ marginBottom: 14, display: "block" }}>
          <strong>Already in the tree?</strong>
          <ul style={{ margin: "6px 0 10px", paddingLeft: 18 }}>
            {dups.map((d) => (
              <li key={d.id}>
                {d.name}
                {d.birthYear ? ` (b. ${d.birthYear})` : ""}
              </li>
            ))}
          </ul>
          <button className="btn btn-sm" type="button" onClick={() => void save(true)} disabled={busy}>
            Add anyway
          </button>
        </div>
      ) : null}
      {error ? <ErrorNote message={error} /> : null}
      <div className="row" style={{ flexWrap: "wrap" }}>
        <button className="btn btn-primary" type="submit" disabled={busy || !f.firstName.trim()}>
          {busy ? "Saving" : ADD_LABEL[kind]}
        </button>
        <button className="btn btn-ghost" type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------

export function EditPersonForm({
  slug,
  view,
  person,
  onSaved,
  onCancel,
  onRemoved,
}: {
  slug: string;
  view: TreeView;
  person: ViewPerson;
  onSaved: (msg: string) => void;
  onCancel: () => void;
  onRemoved: (activityId: number, name: string) => void;
}) {
  const [f, setF] = useState<FormState>(() => initial(person.full));
  const set = (p: Partial<FormState>) => setF((x) => ({ ...x, ...p }));
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const names = useMemo(() => new Map(view.people.map((p) => [p.id, p.cardName])), [view.people]);
  const parents = view.links.filter((l) => l.childId === person.id);
  const children = view.links.filter((l) => l.parentId === person.id);
  const partners = view.partnerships.filter((p) => p.a === person.id || p.b === person.id);
  const others = view.people.filter((p) => p.id !== person.id).sort((a, b) => a.cardName.localeCompare(b.cardName));
  const [linkTo, setLinkTo] = useState({ kind: "parent", id: "", type: "biological" });

  const rel = async (body: Record<string, unknown>, msg: string) => {
    setError(null);
    try {
      await api(`/api/t/${slug}/relationships`, { body });
      onSaved(msg);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't save");
    }
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api(`/api/t/${slug}/people/${person.id}`, { method: "PATCH", body: f });
      onSaved(`Saved ${f.firstName}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save");
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    try {
      const r = await api<{ activityId: number }>(`/api/t/${slug}/people/${person.id}`, { method: "DELETE" });
      onRemoved(r.activityId, person.cardName);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't remove");
      setConfirmRemove(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={save}>
      <PersonFields f={f} set={set} full />
      <h3 className="heading-3" style={{ margin: "8px 0 4px" }}>
        Relationships
      </h3>
      <ul className="list-plain rel-list">
        {parents.map((l) => (
          <li key={l.id}>
            <span>
              Parent: <strong>{names.get(l.parentId)}</strong>
            </span>
            <span className="row" style={{ flex: "none", gap: 6 }}>
              <select className="select" aria-label={`Link type for ${names.get(l.parentId)}`} value={l.type} onChange={(e) => void rel({ op: "link_type", linkId: l.id, type: e.target.value }, "Saved")}>
                {LINK_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {cap(t)}
                  </option>
                ))}
              </select>
              <button type="button" className="btn btn-sm btn-icon btn-ghost" aria-label={`Remove parent link to ${names.get(l.parentId)}`} onClick={() => void rel({ op: "link_remove", linkId: l.id }, "Link removed")}>
                <Trash2 aria-hidden="true" />
              </button>
            </span>
          </li>
        ))}
        {partners.map((p) => {
          const other = p.a === person.id ? p.b : p.a;
          return (
            <li key={p.id}>
              <span>
                Partner: <strong>{names.get(other)}</strong>
              </span>
              <span className="row" style={{ flex: "none", gap: 6 }}>
                <select className="select" aria-label={`Partnership with ${names.get(other)}`} value={p.type} onChange={(e) => void rel({ op: "partner_type", partnershipId: p.id, type: e.target.value }, "Saved")}>
                  {PARTNER_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {cap(t)}
                    </option>
                  ))}
                </select>
                <button type="button" className="btn btn-sm btn-icon btn-ghost" aria-label={`Remove partnership with ${names.get(other)}`} onClick={() => void rel({ op: "partner_remove", partnershipId: p.id }, "Partnership removed")}>
                  <Trash2 aria-hidden="true" />
                </button>
              </span>
            </li>
          );
        })}
        {children.map((l) => (
          <li key={l.id}>
            <span>
              Child: <strong>{names.get(l.childId)}</strong>
            </span>
            <span className="row" style={{ flex: "none", gap: 6 }}>
              <select className="select" aria-label={`Link type for ${names.get(l.childId)}`} value={l.type} onChange={(e) => void rel({ op: "link_type", linkId: l.id, type: e.target.value }, "Saved")}>
                {LINK_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {cap(t)}
                  </option>
                ))}
              </select>
              <button type="button" className="btn btn-sm btn-icon btn-ghost" aria-label={`Remove child link to ${names.get(l.childId)}`} onClick={() => void rel({ op: "link_remove", linkId: l.id }, "Link removed")}>
                <Trash2 aria-hidden="true" />
              </button>
            </span>
          </li>
        ))}
      </ul>
      <div className="field" style={{ marginTop: 12 }}>
        <span className="label-text">Link someone already in the tree</span>
        <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
          <select className="select" aria-label="Relationship" value={linkTo.kind} onChange={(e) => setLinkTo((x) => ({ ...x, kind: e.target.value }))}>
            <option value="parent">as a parent</option>
            <option value="child">as a child</option>
            <option value="partner">as a partner</option>
          </select>
          <select className="select" aria-label="Person" value={linkTo.id} onChange={(e) => setLinkTo((x) => ({ ...x, id: e.target.value }))}>
            <option value="">Choose a person</option>
            {others.map((o) => (
              <option key={o.id} value={o.id}>
                {o.cardName}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="btn btn-sm"
            disabled={!linkTo.id}
            onClick={() =>
              void rel(
                linkTo.kind === "partner"
                  ? { op: "partner_add", a: person.id, b: linkTo.id, type: "married" }
                  : linkTo.kind === "parent"
                    ? { op: "link_add", parentId: linkTo.id, childId: person.id, type: "biological" }
                    : { op: "link_add", parentId: person.id, childId: linkTo.id, type: "biological" },
                "Linked",
              )
            }
          >
            Link
          </button>
        </div>
      </div>
      {error ? <ErrorNote message={error} /> : null}
      {confirmRemove ? (
        <div className="notice" role="alertdialog" aria-label="Confirm removal" style={{ display: "block", marginBottom: 14 }}>
          <p style={{ marginTop: 0 }}>
            Remove {person.cardName} from this tree? Their links stay in the history, and you can undo this.
          </p>
          <div className="row" style={{ flexWrap: "wrap" }}>
            <button type="button" className="btn btn-danger" onClick={() => void remove()} disabled={busy}>
              Remove
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => setConfirmRemove(false)}>
              Keep
            </button>
          </div>
        </div>
      ) : null}
      <div className="row" style={{ flexWrap: "wrap" }}>
        <button className="btn btn-primary" type="submit" disabled={busy || !f.firstName.trim()}>
          Save changes
        </button>
        <button className="btn btn-ghost" type="button" onClick={onCancel}>
          Cancel
        </button>
        <button className="btn btn-ghost" type="button" onClick={() => setConfirmRemove(true)} style={{ color: "var(--danger)" }}>
          Remove person
        </button>
      </div>
    </form>
  );
}
