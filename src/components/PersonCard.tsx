"use client";

import type { ViewPerson } from "@/lib/types";
import { STATUS_LABEL } from "@/lib/family-rules";

const SEX = { male: "♂", female: "♀", unknown: "?" } as const;
const SEX_SR = { male: "male", female: "female", unknown: "sex unknown" } as const;

export interface PersonCardProps {
  person: ViewPerson;
  you?: boolean;
  relation?: string | null;
  style?: React.CSSProperties;
  pulse?: boolean;
  staticPos?: boolean;
  onOpen: (id: string, el: HTMLButtonElement) => void;
  onFocusCard?: (id: string) => void;
}

/** 160×64 Person Card. Status is shown by border weight/style plus a symbol
 *  or label, never colour alone; the whole card is one button. */
export function PersonCard({ person: p, you, relation, style, pulse, staticPos, onOpen, onFocusCard }: PersonCardProps) {
  const cls = ["pcard", `s-${p.status}`, p.living ? "" : "deceased", you ? "you" : "", pulse ? "pulse" : "", staticPos ? "static" : ""]
    .filter(Boolean)
    .join(" ");
  const life = p.living ? "Living" : "Deceased";
  const sr = [
    p.cardName,
    you ? "You" : relation,
    SEX_SR[p.sex],
    life,
    p.yearsLabel,
    STATUS_LABEL[p.status],
    p.showAdoptedLabel ? "Adopted" : null,
  ]
    .filter(Boolean)
    .join(", ");
  return (
    <button
      type="button"
      id={`card-${p.id}`}
      data-person={p.id}
      className={cls}
      style={style}
      aria-label={sr}
      onClick={(e) => onOpen(p.id, e.currentTarget)}
      onFocus={() => onFocusCard?.(p.id)}
    >
      <span className="avatar" aria-hidden="true">
        {p.initials}
        <span className="sex">{SEX[p.sex]}</span>
      </span>
      <span className="info" aria-hidden="true">
        <span className="name">{p.cardName}</span>
        <span className="life">
          <b>{life}</b>
        </span>
        {p.yearsLabel ? <span className="years">{p.yearsLabel}</span> : null}
      </span>
      {you ? (
        <span className="chip chip-you" aria-hidden="true">
          You
        </span>
      ) : null}
      {p.status === "married-in" && !you ? <RingIcon /> : null}
      {p.showAdoptedLabel ? (
        <span className="chip chip-adopted" aria-hidden="true">
          Adopted
        </span>
      ) : null}
    </button>
  );
}

/** Two linked rings: "married in". */
export function RingIcon({ className = "ring" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 16 12" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.6">
      <circle cx="5.5" cy="6" r="4" />
      <circle cx="10.5" cy="6" r="4" />
    </svg>
  );
}
