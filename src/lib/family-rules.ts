// DescentForge rules engine — pure functions, no I/O.
// Everything here is calculated on every render and never stored:
// root couple, family status, generation, living, minor, age, display names
// and relationship labels. See docs/build-brief.md §7.

import type {
  FamilyStatus,
  ParentLink,
  Partnership,
  PartnershipType,
  Person,
  Sex,
  TreeGraph,
} from "./types";

// ---------------------------------------------------------------------------
// Graph helpers
// ---------------------------------------------------------------------------

/** Links that make someone a "line" relative: blood and legal adoption. */
const LINE_LINKS = new Set(["biological", "adopted"]);
const ENDED: PartnershipType[] = ["divorced", "separated"];

export class FamilyGraph {
  readonly people = new Map<string, Person>();
  private parentsOf = new Map<string, ParentLink[]>();
  private childrenOf = new Map<string, ParentLink[]>();
  private partnersOf = new Map<string, Partnership[]>();

  constructor(readonly data: TreeGraph) {
    for (const p of data.people) this.people.set(p.id, p);
    for (const l of data.links) {
      if (!this.people.has(l.parentId) || !this.people.has(l.childId)) continue;
      push(this.parentsOf, l.childId, l);
      push(this.childrenOf, l.parentId, l);
    }
    for (const pt of data.partnerships) {
      if (!this.people.has(pt.a) || !this.people.has(pt.b)) continue;
      push(this.partnersOf, pt.a, pt);
      push(this.partnersOf, pt.b, pt);
    }
    for (const list of this.partnersOf.values()) list.sort(partnershipOrder);
  }

  get(id: string) {
    return this.people.get(id);
  }

  parentLinks(id: string, types?: Set<string>) {
    const all = this.parentsOf.get(id) ?? [];
    return types ? all.filter((l) => types.has(l.type)) : all;
  }

  childLinks(id: string, types?: Set<string>) {
    const all = this.childrenOf.get(id) ?? [];
    return types ? all.filter((l) => types.has(l.type)) : all;
  }

  parents(id: string, types?: Set<string>) {
    return this.parentLinks(id, types).map((l) => l.parentId);
  }

  children(id: string, types?: Set<string>) {
    return this.childLinks(id, types).map((l) => l.childId);
  }

  partnerships(id: string) {
    return this.partnersOf.get(id) ?? [];
  }

  partners(id: string, opts: { includeEnded?: boolean } = {}) {
    return this.partnerships(id)
      .filter((p) => opts.includeEnded === true || !ENDED.includes(p.type))
      .map((p) => (p.a === id ? p.b : p.a));
  }

  partnershipBetween(x: string, y: string) {
    return this.partnerships(x).find((p) => p.a === y || p.b === y);
  }

  /** The biological father, if recorded. */
  bioFather(id: string) {
    return this.parentLinks(id, new Set(["biological"]))
      .map((l) => this.get(l.parentId))
      .find((p) => p?.sex === "male");
  }

  /** Ancestors with their distance (1 = parent), following the given link types. */
  ancestors(id: string, types: Set<string> = LINE_LINKS) {
    const depth = new Map<string, number>([[id, 0]]);
    const queue = [id];
    while (queue.length) {
      const cur = queue.shift()!;
      for (const p of this.parents(cur, types)) {
        if (!depth.has(p)) {
          depth.set(p, depth.get(cur)! + 1);
          queue.push(p);
        }
      }
    }
    return depth; // includes self at 0
  }

  descendants(ids: Iterable<string>, types: Set<string> = LINE_LINKS) {
    const seen = new Set<string>(ids);
    const queue = [...seen];
    while (queue.length) {
      const cur = queue.shift()!;
      for (const c of this.children(cur, types)) {
        if (!seen.has(c)) {
          seen.add(c);
          queue.push(c);
        }
      }
    }
    return seen;
  }
}

function push<K, V>(m: Map<K, V[]>, k: K, v: V) {
  const list = m.get(k);
  if (list) list.push(v);
  else m.set(k, [v]);
}

function partnershipOrder(x: Partnership, y: Partnership) {
  const so = (x.sortOrder ?? 0) - (y.sortOrder ?? 0);
  if (so) return so;
  return (x.startDate ?? "9999").localeCompare(y.startDate ?? "9999");
}

// ---------------------------------------------------------------------------
// Root couple
// ---------------------------------------------------------------------------

/**
 * Auto: follow biological fathers up from the Owner's own card to the oldest
 * man in that line (through the mother where no father is recorded, so adding
 * only a mother still grows the tree upward). The Root is that person plus the
 * other parent of the next person down the line (falling back to their first
 * partner). When the Owner is the top of his own line, he is the Root alone
 * (seed: David alone).
 * Manual: root_person_a / root_person_b.
 */
export function resolveRoot(
  graph: FamilyGraph,
  opts: { mode: "auto" | "manual"; ownerPersonId?: string | null; rootA?: string | null; rootB?: string | null },
): string[] {
  const valid = (id?: string | null): id is string => !!id && graph.people.has(id);
  if (opts.mode === "manual" || !valid(opts.ownerPersonId)) {
    const ids = [opts.rootA, opts.rootB].filter(valid);
    if (ids.length) return [...new Set(ids)];
    if (!valid(opts.ownerPersonId)) return [];
  }
  return lineTop(graph, opts.ownerPersonId!).ids;
}

/**
 * The top of someone's line: follow the biological father up (the mother
 * when no father is recorded) as far as it goes, or at most `maxSteps`.
 * Returns that person plus the other parent of the next person down (falling
 * back to their first partner), and how many steps up it went.
 */
export function lineTop(graph: FamilyGraph, id: string, maxSteps: number | null = null): { ids: string[]; steps: number } {
  const bio = new Set(["biological"]);
  let cur = id;
  let below: string | null = null;
  let steps = 0;
  const seen = new Set([cur]);
  while (maxSteps == null || steps < maxSteps) {
    const ps = graph.parents(cur, bio).filter((p) => !seen.has(p));
    const next = graph.bioFather(cur)?.id ?? ps.find((p) => graph.get(p)?.sex === "female") ?? ps[0];
    if (!next || seen.has(next)) break;
    seen.add(next);
    below = cur;
    cur = next;
    steps++;
  }
  if (!below) return { ids: [cur], steps };
  const coParent = graph.parents(below, bio).find((p) => p !== cur);
  if (coParent) return { ids: [cur, coParent], steps };
  const firstPartner = graph.partners(cur, { includeEnded: true })[0];
  return { ids: firstPartner ? [cur, firstPartner] : [cur], steps };
}

// ---------------------------------------------------------------------------
// Family status
// ---------------------------------------------------------------------------

/**
 * Classify everyone.
 * - Bloodline: the root people, their biological ancestors and their
 *   biological descendants. With `mySide`, the reference is the viewer:
 *   the viewer's biological ancestors plus all of their biological descendants.
 * - Adopted: adopted by a Bloodline/Adopted parent, plus their descendants.
 * - Married-in: a partner of a Bloodline/Adopted person.
 * - In-law: everyone else. Step, foster and guardian links never carry status,
 *   so a step child takes the status of their biological parents.
 */
export function computeStatuses(
  graph: FamilyGraph,
  rootIds: string[],
  opts: { mySideOf?: string | null } = {},
): Map<string, FamilyStatus> {
  const bio = new Set(["biological"]);
  const blood = new Set<string>();
  if (opts.mySideOf && graph.people.has(opts.mySideOf)) {
    const anc = [...graph.ancestors(opts.mySideOf, bio).keys()];
    for (const id of graph.descendants(anc, bio)) blood.add(id);
  } else {
    for (const r of rootIds) {
      for (const a of graph.ancestors(r, bio).keys()) blood.add(a);
    }
    for (const id of graph.descendants(rootIds, bio)) blood.add(id);
  }

  const adopted = new Set<string>();
  // Fixpoint: adoption by a line member starts an Adopted line; any line link
  // (biological or adopted) continues it.
  let changed = true;
  while (changed) {
    changed = false;
    for (const l of graph.data.links) {
      if (!LINE_LINKS.has(l.type)) continue;
      if (blood.has(l.childId) || adopted.has(l.childId)) continue;
      const parentInLine = blood.has(l.parentId) || adopted.has(l.parentId);
      if (!parentInLine) continue;
      if (l.type === "adopted" || adopted.has(l.parentId)) {
        adopted.add(l.childId);
        changed = true;
      }
    }
  }

  const out = new Map<string, FamilyStatus>();
  for (const id of graph.people.keys()) {
    if (blood.has(id)) out.set(id, "bloodline");
    else if (adopted.has(id)) out.set(id, "adopted");
  }
  for (const id of graph.people.keys()) {
    if (out.has(id)) continue;
    const inLine = graph.partners(id, { includeEnded: true }).some((p) => blood.has(p) || adopted.has(p));
    out.set(id, inLine ? "married-in" : "in-law");
  }
  return out;
}

export const STATUS_LABEL: Record<FamilyStatus, string> = {
  bloodline: "Bloodline",
  adopted: "Adopted",
  "married-in": "Married in",
  "in-law": "In-law",
};

// ---------------------------------------------------------------------------
// Generations (root row = 0; ancestors negative; partners share a row)
// ---------------------------------------------------------------------------

export function computeGenerations(graph: FamilyGraph, rootIds: string[]) {
  const gen = new Map<string, number>();
  const queue: string[] = [];
  const seed = (id: string, g: number) => {
    if (!gen.has(id)) {
      gen.set(id, g);
      queue.push(id);
    }
  };
  const starts = rootIds.length ? rootIds : [...graph.people.keys()].slice(0, 1);
  for (const r of starts) seed(r, 0);
  const run = () => {
    while (queue.length) {
      const cur = queue.shift()!;
      const g = gen.get(cur)!;
      for (const p of graph.partners(cur, { includeEnded: true })) seed(p, g);
      for (const c of graph.children(cur)) seed(c, g + 1);
      for (const p of graph.parents(cur)) seed(p, g - 1);
    }
  };
  run();
  // Disconnected people: start each island at 0.
  for (const id of graph.people.keys()) {
    if (!gen.has(id)) {
      seed(id, 0);
      run();
    }
  }
  return gen;
}

// ---------------------------------------------------------------------------
// Living, minor, age
// ---------------------------------------------------------------------------

const year = (d?: string | null) => (d ? Number(d.slice(0, 4)) : null);

export function isLiving(p: Person, now = new Date()): boolean {
  if (p.isLivingOverride != null) return p.isLivingOverride;
  if (p.deathDate) return false;
  const by = year(p.birthDate);
  return by == null || by > now.getFullYear() - 100;
}

/** Exact age when the day is known. Year-only (or vaguer) births count as the
 *  younger possible age, so an uncertain 17/18 stays protected. */
export function ageInYears(p: Person, now = new Date()): number | null {
  if (!p.birthDate) return null;
  const [y, m, d] = p.birthDate.split("-").map(Number);
  const precise = !p.birthPrecision || p.birthPrecision === "day";
  const monthKnown = precise || p.birthPrecision === "month";
  const bm = monthKnown ? m : 12;
  const bd = precise ? d : monthKnown ? 31 : 31;
  let age = now.getFullYear() - y;
  const nm = now.getMonth() + 1;
  const nd = now.getDate();
  if (nm < bm || (nm === bm && nd < bd)) age -= 1;
  return age;
}

/** Minor = living AND (no birth date OR under 18). */
export function isMinor(p: Person, now = new Date()): boolean {
  if (!isLiving(p, now)) return false;
  const age = ageInYears(p, now);
  return age == null || age < 18;
}

export function approximateAge(p: Person, now = new Date()): string | null {
  const by = year(p.birthDate);
  if (by == null) return null;
  if (isLiving(p, now)) return `About ${now.getFullYear() - by}`;
  const dy = year(p.deathDate);
  return dy == null ? null : `Died at about ${dy - by}`;
}

export function yearsLabel(p: Person, minorMasked: boolean, now = new Date()): string {
  if (minorMasked) return "Under 18";
  const by = year(p.birthDate);
  const dy = year(p.deathDate);
  if (!isLiving(p, now)) {
    if (by && dy) return `${by}–${dy}`;
    if (dy) return `d. ${dy}`;
    if (by) return `b. ${by}`;
    return "";
  }
  return by ? `b. ${by}` : "";
}

// ---------------------------------------------------------------------------
// Names
// ---------------------------------------------------------------------------

const initial = (s?: string | null) => (s ? `${s.trim()[0]!.toUpperCase()}.` : "");
const clean = (s?: string | null) => (s ?? "").trim();

export function fold(s: string) {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
}

function baseCardName(p: Person) {
  const nick = clean(p.nickname) ? ` "${clean(p.nickname)}"` : "";
  const last = initial(p.lastName);
  return `${clean(p.firstName)}${nick}${last ? ` ${last}` : ""}`;
}

/**
 * Card names: `First "Nick" L.`. When two people would show the same card name
 * (case-insensitive), both add the middle initial (`Maria L. A.`); if still the
 * same, they add the birth year. People in `protectedIds` (minors shown to code
 * viewers) never get a middle initial or birth year.
 */
export function cardNames(people: Person[], protectedIds: Set<string> = new Set()) {
  const out = new Map<string, string>();
  const groups = new Map<string, Person[]>();
  for (const p of people) push(groups, fold(baseCardName(p)), p);
  for (const group of groups.values()) {
    if (group.length === 1) {
      out.set(group[0]!.id, baseCardName(group[0]!));
      continue;
    }
    const withMiddle = (p: Person) => {
      if (protectedIds.has(p.id) || !clean(p.middleName)) return baseCardName(p);
      const nick = clean(p.nickname) ? ` "${clean(p.nickname)}"` : "";
      const last = initial(p.lastName);
      return `${clean(p.firstName)}${nick} ${initial(p.middleName)}${last ? ` ${last}` : ""}`;
    };
    const second = new Map<string, Person[]>();
    for (const p of group) push(second, fold(withMiddle(p)), p);
    for (const sub of second.values()) {
      for (const p of sub) {
        const name = withMiddle(p);
        const by = year(p.birthDate);
        out.set(p.id, sub.length > 1 && by && !protectedIds.has(p.id) ? `${name} (${by})` : name);
      }
    }
  }
  return out;
}

/** Pop-up name: `First M. Last "Nick"` (plus suffix). */
export function popupName(p: Person) {
  const parts = [clean(p.firstName), initial(p.middleName), clean(p.lastName), clean(p.suffix)].filter(Boolean);
  const nick = clean(p.nickname) ? ` "${clean(p.nickname)}"` : "";
  return parts.join(" ") + nick;
}

export function initialsOf(p: Pick<Person, "firstName" | "lastName">) {
  return `${clean(p.firstName)[0] ?? ""}${clean(p.lastName)[0] ?? ""}`.toUpperCase() || "?";
}

export function searchKeys(p: Person, minor: boolean) {
  const parts = minor
    ? [p.firstName, p.nickname] // a minor's full name never leaves the server for code viewers
    : [p.firstName, p.nickname, p.middleName, p.lastName, p.birthSurname];
  return fold(parts.filter(Boolean).join(" "));
}

// ---------------------------------------------------------------------------
// Relationship labels (to the viewer)
// ---------------------------------------------------------------------------

type Terms = [male: string, female: string, neutral: string];
const pick = (sex: Sex, [m, f, n]: Terms) => (sex === "male" ? m : sex === "female" ? f : n);

function greats(n: number) {
  // n = number of "great" prefixes
  if (n <= 0) return "";
  if (n <= 2) return "great-".repeat(n);
  return `${ordinal(n)} great-`;
}

function ordinal(n: number) {
  const s = ["th", "st", "nd", "rd"];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]!);
}

function ordinalWord(n: number) {
  return ["", "first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth"][n] ?? ordinal(n);
}

function removed(n: number) {
  if (n === 0) return "";
  if (n === 1) return " once removed";
  if (n === 2) return " twice removed";
  return ` ${n} times removed`;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Blood/adoptive relationship from viewer to target, or null. */
function lineLabel(g: FamilyGraph, viewer: string, target: string, sex: Sex): string | null {
  const va = g.ancestors(viewer);
  const ta = g.ancestors(target);
  let best: { a: number; b: number } | null = null;
  for (const [id, a] of va) {
    const b = ta.get(id);
    if (b == null) continue;
    if (!best || a + b < best.a + best.b) best = { a, b };
  }
  if (!best) return null;
  const { a, b } = best;
  if (a === 0) {
    // target is a descendant of the viewer
    if (b === 1) return pick(sex, ["son", "daughter", "child"]);
    return greats(b - 2) + pick(sex, ["grandson", "granddaughter", "grandchild"]);
  }
  if (b === 0) {
    if (a === 1) return pick(sex, ["father", "mother", "parent"]);
    return greats(a - 2) + pick(sex, ["grandfather", "grandmother", "grandparent"]);
  }
  if (a === 1 && b === 1) {
    const vp = g.parents(viewer, LINE_LINKS);
    const tp = g.parents(target, LINE_LINKS);
    const shared = vp.filter((p) => tp.includes(p)).length;
    const half = shared === 1 && vp.length >= 2 && tp.length >= 2;
    return (half ? "half-" : "") + pick(sex, ["brother", "sister", "sibling"]);
  }
  if (a === 1) {
    // target descends from the viewer's sibling
    const base = pick(sex, ["nephew", "niece", "nibling"]);
    if (b === 2) return base;
    return greats(b - 3) + "grand" + base;
  }
  if (b === 1) {
    const base = pick(sex, ["uncle", "aunt", "parent's sibling"]);
    if (a === 2) return base;
    return greats(a - 2) + base;
  }
  const degree = Math.min(a, b) - 1;
  return `${ordinalWord(degree)} cousin${removed(Math.abs(a - b))}`;
}

export function relationshipLabel(g: FamilyGraph, viewerId: string | null, targetId: string): string | null {
  if (!viewerId || !g.people.has(viewerId) || !g.people.has(targetId)) return null;
  if (viewerId === targetId) return "You";
  const t = g.get(targetId)!;
  const sex = t.sex;

  // Partner
  const pt = g.partnershipBetween(viewerId, targetId);
  if (pt) {
    if (ENDED.includes(pt.type)) return pick(sex, ["Former husband", "Former wife", "Former spouse"]);
    if (pt.type === "married" || pt.type === "widowed") return pick(sex, ["Husband", "Wife", "Spouse"]);
    return "Partner";
  }

  const line = lineLabel(g, viewerId, targetId, sex);
  if (line) return cap(line);

  // Step relationships
  const myLineParents = g.parents(viewerId, LINE_LINKS);
  const myStepParents = new Set([
    ...g.parents(viewerId, new Set(["step"])),
    ...myLineParents.flatMap((p) => g.partners(p)),
  ]);
  for (const p of myLineParents) myStepParents.delete(p);
  if (myStepParents.has(targetId)) return cap(pick(sex, ["stepfather", "stepmother", "step-parent"]));

  const myLineChildren = g.children(viewerId, LINE_LINKS);
  const myStepChildren = new Set([
    ...g.children(viewerId, new Set(["step"])),
    ...g.partners(viewerId).flatMap((p) => g.children(p, LINE_LINKS)),
  ]);
  for (const c of myLineChildren) myStepChildren.delete(c);
  if (myStepChildren.has(targetId)) return cap(pick(sex, ["stepson", "stepdaughter", "stepchild"]));

  const stepSiblings = new Set([...myStepParents].flatMap((sp) => g.children(sp, LINE_LINKS)));
  if (stepSiblings.has(targetId) && !myLineParents.some((p) => g.parents(targetId, LINE_LINKS).includes(p))) {
    return cap(pick(sex, ["stepbrother", "stepsister", "step-sibling"]));
  }

  // In-laws
  const myPartners = g.partners(viewerId);
  for (const c of myLineChildren) {
    if (g.partners(c).includes(targetId)) return cap(pick(sex, ["son-in-law", "daughter-in-law", "child-in-law"]));
  }
  for (const p of myPartners) {
    if (g.parents(p, LINE_LINKS).includes(targetId)) return cap(pick(sex, ["father-in-law", "mother-in-law", "parent-in-law"]));
  }
  const isSibling = (x: string, y: string) => {
    const xp = g.parents(x, LINE_LINKS);
    return x !== y && xp.length > 0 && g.parents(y, LINE_LINKS).some((p) => xp.includes(p));
  };
  for (const p of myPartners) {
    if (isSibling(p, targetId)) return cap(pick(sex, ["brother-in-law", "sister-in-law", "sibling-in-law"]));
  }
  for (const tp of g.partners(targetId)) {
    if (isSibling(viewerId, tp)) return cap(pick(sex, ["brother-in-law", "sister-in-law", "sibling-in-law"]));
  }
  // Uncle/aunt by marriage: partner of a blood uncle/aunt
  for (const tp of g.partners(targetId)) {
    const l = lineLabel(g, viewerId, tp, g.get(tp)!.sex);
    if (l && /^(great-|\d+\w\w great-)*(uncle|aunt|parent's sibling)$/.test(l)) {
      const greatPrefix = l.replace(/(uncle|aunt|parent's sibling)$/, "");
      return cap(greatPrefix + pick(sex, ["uncle (by marriage)", "aunt (by marriage)", "parent's sibling (by marriage)"]));
    }
  }
  return "Relative";
}
