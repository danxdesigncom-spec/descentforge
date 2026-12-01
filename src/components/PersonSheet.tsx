"use client";

import { useState } from "react";
import { Crosshair, Lock, Pencil, UserPlus, X } from "lucide-react";
import { STATUS_LABEL } from "@/lib/family-rules";
import type { TreeView, ViewPerson } from "@/lib/types";
import { CorrectionForm } from "./CorrectionForm";
import { useDialog } from "./dialog";
import { ADD_LABEL, AddRelativeForm, EditPersonForm } from "./PersonEditor";
import { RingIcon } from "./PersonCard";

type Mode = { kind: "details" } | { kind: "correct" } | { kind: "edit" } | { kind: "add"; rel: "parent" | "partner" | "child" | "sibling" };

const SEX_LABEL = { male: "Male ♂", female: "Female ♀", unknown: "Unknown ?" } as const;

export function PersonSheet({
  slug,
  view,
  person,
  relation,
  isYou,
  returnTo,
  onClose,
  onFocusHere,
  onChanged,
  onRemoved,
}: {
  slug: string;
  view: TreeView;
  person: ViewPerson;
  relation: string | null;
  isYou: boolean;
  returnTo: HTMLElement | null;
  onClose: () => void;
  onFocusHere: (id: string) => void;
  onChanged: (msg: string) => void;
  onRemoved: (activityId: number, name: string) => void;
}) {
  const [mode, setMode] = useState<Mode>({ kind: "details" });
  const ref = useDialog(onClose, returnTo);
  const member = view.viewer.kind === "member";
  const title =
    mode.kind === "correct" ? "Send a correction" : mode.kind === "edit" ? `Edit ${person.cardName}` : mode.kind === "add" ? `${ADD_LABEL[mode.rel]} for ${person.cardName}` : person.popupName;

  return (
    <>
      <div className="scrim light" onClick={onClose} aria-hidden="true" />
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby="sheet-title" ref={ref}>
        <div className="sheet-head">
          <div style={{ flex: 1, minWidth: 0 }}>
            {mode.kind === "details" && (isYou || relation) ? <div className="overline">{isYou ? "You" : relation}</div> : null}
            <h2 id="sheet-title" className="heading-2">
              {title}
            </h2>
          </div>
          <button type="button" className="btn btn-ghost btn-icon" onClick={onClose} aria-label="Close">
            <X aria-hidden="true" />
          </button>
        </div>
        <div className="sheet-body">
          {mode.kind === "details" ? <Details person={person} relation={isYou ? "You" : relation} /> : null}
          {mode.kind === "correct" ? (
            <CorrectionForm slug={slug} person={person} onDone={() => setMode({ kind: "details" })} onCancel={() => setMode({ kind: "details" })} />
          ) : null}
          {mode.kind === "edit" && member ? (
            <EditPersonForm
              slug={slug}
              view={view}
              person={person}
              onSaved={(m) => {
                onChanged(m);
                if (m.startsWith("Saved ")) setMode({ kind: "details" });
              }}
              onCancel={() => setMode({ kind: "details" })}
              onRemoved={onRemoved}
            />
          ) : null}
          {mode.kind === "add" && member ? (
            <AddRelativeForm
              slug={slug}
              view={view}
              of={person}
              kind={mode.rel}
              onSaved={(m) => {
                onChanged(m);
                setMode({ kind: "details" });
              }}
              onCancel={() => setMode({ kind: "details" })}
            />
          ) : null}
        </div>
        {mode.kind === "details" ? (
          <div className="sheet-foot">
            {member ? (
              <>
                <button type="button" className="btn btn-primary" onClick={() => setMode({ kind: "edit" })}>
                  <Pencil aria-hidden="true" /> Edit
                </button>
                <AddMenu onPick={(rel) => setMode({ kind: "add", rel })} />
              </>
            ) : (
              <button type="button" className="btn btn-primary" onClick={() => setMode({ kind: "correct" })}>
                Send a correction
              </button>
            )}
            <button type="button" className="btn" onClick={() => onFocusHere(person.id)}>
              <Crosshair aria-hidden="true" /> Focus here
            </button>
            {member ? (
              <button type="button" className="btn btn-ghost" onClick={() => setMode({ kind: "correct" })}>
                Log a correction
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </>
  );
}

function AddMenu({ onPick }: { onPick: (k: "parent" | "partner" | "child" | "sibling") => void }) {
  return (
    <label className="btn" style={{ position: "relative", paddingRight: 8 }}>
      <UserPlus aria-hidden="true" />
      <span className="sr-only">Add a relative</span>
      <select
        className="select"
        aria-label="Add a relative"
        value=""
        onChange={(e) => e.target.value && onPick(e.target.value as "parent")}
        style={{ border: 0, background: "transparent", minHeight: 40, padding: "0 4px", width: "auto", fontWeight: 600 }}
      >
        <option value="">Add relative</option>
        <option value="parent">Parent</option>
        <option value="partner">Partner</option>
        <option value="child">Child</option>
        <option value="sibling">Sibling</option>
      </select>
    </label>
  );
}

function Details({ person: p, relation }: { person: ViewPerson; relation: string | null }) {
  const status = (
    <span className="status-line">
      <span className={`status-swatch s-${p.status}`} aria-hidden="true" />
      {STATUS_LABEL[p.status]}
      {p.status === "married-in" ? <RingIcon className="ring-inline" /> : null}
      {p.showAdoptedLabel && p.status !== "adopted" ? " · Adopted" : null}
    </span>
  );
  if (p.minor) {
    return (
      <>
        <dl className="facts">
          <dt>Sex</dt>
          <dd>{SEX_LABEL[p.sex]}</dd>
          {relation ? (
            <>
              <dt>Relationship</dt>
              <dd>{relation}</dd>
            </>
          ) : null}
          <dt>Family</dt>
          <dd>{status}</dd>
        </dl>
        <div className="notice minor-note">
          <Lock aria-hidden="true" />
          <span>Under 18. Details are hidden to protect younger family members. Signed-in family editors can see them.</span>
        </div>
      </>
    );
  }
  const full = p.full;
  return (
    <dl className="facts">
      <dt>Sex</dt>
      <dd>{SEX_LABEL[p.sex]}</dd>
      <dt>Status</dt>
      <dd>
        <strong>{p.living ? "Living" : "Deceased"}</strong>
      </dd>
      {p.birthYear ? (
        <>
          <dt>Year born</dt>
          <dd className="mono">{p.birthYear}</dd>
        </>
      ) : null}
      {!p.living && full?.deathDate ? (
        <>
          <dt>Year died</dt>
          <dd className="mono">{full.deathDate.slice(0, 4)}</dd>
        </>
      ) : null}
      {p.ageLabel ? (
        <>
          <dt>Age</dt>
          <dd>{p.ageLabel}</dd>
        </>
      ) : null}
      {p.lastKnownLocation ? (
        <>
          <dt>Last known location</dt>
          <dd>
            {p.lastKnownLocation} <span className="muted">(approximate)</span>
          </dd>
        </>
      ) : null}
      {relation ? (
        <>
          <dt>Relationship</dt>
          <dd>{relation}</dd>
        </>
      ) : null}
      <dt>Family</dt>
      <dd>{status}</dd>
      {full?.birthSurname ? (
        <>
          <dt>Birth surname</dt>
          <dd>{full.birthSurname}</dd>
        </>
      ) : null}
      {full?.birthPlace ? (
        <>
          <dt>Birthplace</dt>
          <dd>{full.birthPlace}</dd>
        </>
      ) : null}
      {full?.bio ? (
        <>
          <dt>Notes</dt>
          <dd style={{ whiteSpace: "pre-wrap" }}>{full.bio}</dd>
        </>
      ) : null}
    </dl>
  );
}
