"use client";

import { useMemo, useState } from "react";
import { fold } from "@/lib/family-rules";
import type { ViewPerson } from "@/lib/types";
import { useDialog } from "./dialog";

/** After entering the code: pick yourself so the tree can say "You" and
 *  label everyone by how they're related to you. Skippable. */
export function WhoAreYou({ people, onPick, onSkip }: { people: ViewPerson[]; onPick: (id: string) => void; onSkip: () => void }) {
  const ref = useDialog(onSkip);
  const [q, setQ] = useState("");
  const list = useMemo(() => {
    const f = fold(q);
    return people
      .filter((p) => !f || p.searchText.includes(f) || fold(p.cardName).includes(f))
      .sort((a, b) => a.cardName.localeCompare(b.cardName));
  }, [people, q]);
  return (
    <>
      <div className="scrim" aria-hidden="true" />
      <div className="modal" role="dialog" aria-modal="true" aria-labelledby="way-title" ref={ref}>
        <div className="modal-body">
          <h2 id="way-title" className="heading-2">
            Who are you?
          </h2>
          <p className="muted">Find yourself in the tree. Everyone will be labelled by how they&rsquo;re related to you. You can change this later.</p>
          <div className="field" style={{ marginBottom: 0 }}>
            <label htmlFor="way-q">Search by name</label>
            <input id="way-q" className="input" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" data-autofocus />
          </div>
          <ul className="pick-list">
            {list.map((p) => (
              <li key={p.id}>
                <button type="button" onClick={() => onPick(p.id)}>
                  <span>{p.cardName}</span>
                  <span className="muted mono" style={{ fontSize: 12 }}>
                    {p.yearsLabel}
                  </span>
                </button>
              </li>
            ))}
            {!list.length ? <li className="muted">No one matches. Try another spelling, or skip for now.</li> : null}
          </ul>
          <div style={{ marginTop: 16 }}>
            <button type="button" className="btn btn-ghost" onClick={onSkip}>
              Skip for now
            </button>
          </div>
        </div>
      </div>
    </>
  );
}
