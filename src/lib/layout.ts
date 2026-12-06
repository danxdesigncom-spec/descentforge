// Tree layouts for the canvas views. Pure: positions in px, plus SVG paths.
// Family/Bloodline: descendants of the Root in generation rows, oldest at top,
// partners side by side, children hanging from the partnership.
// Ancestors: a pedigree with the focus person at the bottom.

import { FamilyGraph, lineTop } from "./family-rules";

export const CARD_W = 160;
export const CARD_H = 64;
const PARTNER_GAP = 28;
const SIBLING_GAP = 28;
const ROW_GAP = 76;
const ROW_H = CARD_H + ROW_GAP;
const PAD = 48;

export interface Box {
  id: string;
  x: number;
  y: number;
}
export interface EdgePath {
  key: string;
  d: string;
  dashed?: boolean;
}
export interface Layout {
  boxes: Box[];
  edges: EdgePath[];
  width: number;
  height: number;
}

interface Unit {
  members: string[]; // left → right
  anchor: string;
  groups: { partnerId: string | null; children: Unit[] }[];
  width: number;
}

const byBirth = (g: FamilyGraph) => (a: string, b: string) => {
  const pa = g.get(a);
  const pb = g.get(b);
  return (pa?.birthDate ?? "9999").localeCompare(pb?.birthDate ?? "9999") || (pa?.firstName ?? "").localeCompare(pb?.firstName ?? "");
};

interface Out {
  boxes: Box[];
  edges: EdgePath[];
  pos: Map<string, Box>;
}
const newOut = (): Out => ({ boxes: [], edges: [], pos: new Map() });

/** Keep one person's line at one edge: ancestors of `id` sort to that side. */
interface Pin {
  id: string;
  side: "left" | "right";
  path: Set<string>;
}

/**
 * Builds descendant units. One `placed` set is shared by every build call, so
 * several trees built from the same engine never show a person twice.
 */
function makeEngine(g: FamilyGraph) {
  const placed = new Set<string>();
  const levelOf = new Map<string, number>();
  const order = byBirth(g);
  const state = { include: (_id: string) => true, maxLevel: Infinity, pin: null as Pin | null };

  const build = (id: string, level: number, forcedPartner?: string): Unit => {
    const { include, maxLevel, pin } = state;
    placed.add(id);
    levelOf.set(id, level);
    const partners = g
      .partnerships(id)
      .map((p) => (p.a === id ? p.b : p.a))
      .filter((p) => include(p) && !placed.has(p));
    if (forcedPartner && !partners.includes(forcedPartner) && !placed.has(forcedPartner)) partners.unshift(forcedPartner);
    for (const p of partners) {
      placed.add(p);
      levelOf.set(p, level);
    }
    let members: string[];
    if (pin && pin.id === id) {
      members = pin.side === "right" ? [...partners, id] : [id, ...partners];
    } else {
      const left: string[] = [];
      const right: string[] = [];
      partners.forEach((p, i) => (i % 2 === 0 ? right : left).push(p));
      members = [...left.reverse(), id, ...right];
    }

    const groups: Unit["groups"] = [];
    if (level < maxLevel) {
      const kids = new Set<string>();
      for (const m of members) for (const c of g.children(m)) if (include(c) && !placed.has(c)) kids.add(c);
      // Children hang from the pair they belong to; otherwise from their parent.
      const pairs: (string | null)[] = [...partners, null];
      const assigned = new Set<string>();
      for (const pid of pairs) {
        const list = [...kids].filter((k) => {
          if (assigned.has(k)) return false;
          const ps = g.parents(k);
          if (pid) return ps.includes(id) && ps.includes(pid);
          return true;
        });
        list.sort(order);
        if (pin) {
          // The pinned person's line goes to the outside edge.
          const onPath = list.filter((k) => pin.path.has(k));
          const rest = list.filter((k) => !pin.path.has(k));
          list.splice(0, list.length, ...(pin.side === "right" ? [...rest, ...onPath] : [...onPath, ...rest]));
        }
        for (const k of list) assigned.add(k);
        const children: Unit[] = [];
        for (const k of list) if (!placed.has(k)) children.push(build(k, level + 1));
        if (children.length) groups.push({ partnerId: pid, children });
      }
      // Lay groups out left → right in the same order as the partners above,
      // so lines from each couple don't cross.
      const slot = (pid: string | null) => members.indexOf(pid ?? id);
      groups.sort((x, y) => slot(x.partnerId) - slot(y.partnerId));
    }
    const membersW = members.length * CARD_W + (members.length - 1) * PARTNER_GAP;
    const kidsW = groups.flatMap((gr) => gr.children).reduce((s, u, i) => s + u.width + (i ? SIBLING_GAP : 0), 0);
    return { members, anchor: id, groups, width: Math.max(membersW, kidsW) };
  };

  /** Build the descendants of up to two root people (a couple, or two separate trees). */
  const buildRoots = (rootIds: string[]) => {
    const roots: Unit[] = [];
    const startIds = rootIds.filter((r) => g.people.has(r) && state.include(r) && !placed.has(r));
    if (startIds.length) {
      const [a, b] = startIds;
      roots.push(build(a!, 0, b && g.partnershipBetween(a!, b) ? b : undefined));
      if (b && !placed.has(b)) roots.push(build(b, 0));
    }
    return roots;
  };

  return { build, buildRoots, placed, levelOf, state };
}

function placeUnit(g: FamilyGraph, u: Unit, left: number, top: number, out: Out) {
  const { pos } = out;
  const membersW = u.members.length * CARD_W + (u.members.length - 1) * PARTNER_GAP;
  let x = left + (u.width - membersW) / 2;
  for (const m of u.members) {
    const box = { id: m, x, y: top };
    out.boxes.push(box);
    pos.set(m, box);
    x += CARD_W + PARTNER_GAP;
  }
  const anchor = pos.get(u.anchor)!;
  // Partnership lines
  u.members
    .filter((m) => m !== u.anchor)
    .forEach((m, i) => {
      const b = pos.get(m)!;
      const pt = g.partnershipBetween(u.anchor, m);
      const y = top + CARD_H / 2 + (Math.abs(u.members.indexOf(m) - u.members.indexOf(u.anchor)) > 1 ? 10 + i * 4 : 0);
      const [x1, x2] = b.x > anchor.x ? [anchor.x + CARD_W, b.x] : [b.x + CARD_W, anchor.x];
      out.edges.push({ key: `p-${u.anchor}-${m}`, d: `M${x1},${y} H${x2}`, dashed: isEnded(pt?.type) });
    });

  const all = u.groups.flatMap((gr) => gr.children);
  const kidsW = all.reduce((s, c, i) => s + c.width + (i ? SIBLING_GAP : 0), 0);
  let cx = left + (u.width - kidsW) / 2;
  const childTop = top + ROW_H;
  u.groups.forEach((gr, gi) => {
    const origin = (() => {
      if (gr.partnerId) {
        const p = pos.get(gr.partnerId)!;
        const [l, r] = p.x > anchor.x ? [anchor.x + CARD_W, p.x] : [p.x + CARD_W, anchor.x];
        return { x: (l + r) / 2, y: top + CARD_H / 2 };
      }
      return { x: anchor.x + CARD_W / 2, y: top + CARD_H };
    })();
    const centers: number[] = [];
    for (const c of gr.children) {
      placeUnit(g, c, cx, childTop, out);
      centers.push(pos.get(c.anchor)!.x + CARD_W / 2);
      cx += c.width + SIBLING_GAP;
    }
    out.edges.push({ key: `c-${u.anchor}-${gr.partnerId ?? "solo"}`, d: busPath(origin, centers, top + CARD_H + ROW_GAP / 2 + gi * 6, childTop) });
  });
}

function busPath(origin: { x: number; y: number }, centers: number[], busY: number, childTop: number) {
  const minX = Math.min(origin.x, ...centers);
  const maxX = Math.max(origin.x, ...centers);
  let d = `M${origin.x},${origin.y} V${busY} M${minX},${busY} H${maxX}`;
  for (const x of centers) d += ` M${x},${busY} V${childTop}`;
  return d;
}

const isEnded = (t?: string) => t === "divorced" || t === "separated";

/** Lay units side by side starting at `left`; returns the right edge. */
function placeRow(g: FamilyGraph, units: Unit[], left: number, top: number, out: Out, gap = SIBLING_GAP * 2) {
  let x = left;
  units.forEach((u, i) => {
    if (i) x += gap;
    placeUnit(g, u, x, top, out);
    x += u.width;
  });
  return x;
}

function bounds(boxes: Box[]) {
  let maxX = 0;
  let maxY = 0;
  for (const b of boxes) {
    maxX = Math.max(maxX, b.x + CARD_W);
    maxY = Math.max(maxY, b.y + CARD_H);
  }
  return { maxX, maxY };
}

export function layoutDescendants(
  g: FamilyGraph,
  rootIds: string[],
  opts: { depth: number | null; include?: (id: string) => boolean },
): Layout {
  const e = makeEngine(g);
  if (opts.include) e.state.include = opts.include;
  e.state.maxLevel = opts.depth == null ? Infinity : opts.depth - 1;
  const roots = e.buildRoots(rootIds);
  const out = newOut();
  const right = placeRow(g, roots, PAD, PAD, out);
  return finish(out.boxes, out.edges, right + PAD, bounds(out.boxes).maxY + PAD);
}

// ---------------------------------------------------------------------------
// Family View: both sides of a couple
// ---------------------------------------------------------------------------

/** Per-row horizontal extent of a set of boxes. */
function contour(boxes: Box[]) {
  const m = new Map<number, { min: number; max: number }>();
  for (const b of boxes) {
    const r = m.get(b.y);
    if (r) {
      r.min = Math.min(r.min, b.x);
      r.max = Math.max(r.max, b.x + CARD_W);
    } else m.set(b.y, { min: b.x, max: b.x + CARD_W });
  }
  return m;
}

/** Smallest shift for `b` so it sits right of `a` on every shared row. */
function minShift(a: ReturnType<typeof contour>, b: ReturnType<typeof contour>, gap: (y: number) => number, aDx = 0) {
  let s = -Infinity;
  for (const [y, rb] of b) {
    const ra = a.get(y);
    if (ra) s = Math.max(s, ra.max + aDx + gap(y) - rb.min);
  }
  return s;
}

const ALL_LINKS = undefined;

function reachDown(g: FamilyGraph, ids: string[]) {
  const seen = new Set(ids.filter((i) => g.people.has(i)));
  const queue = [...seen];
  while (queue.length) {
    const cur = queue.shift()!;
    for (const c of g.children(cur, ALL_LINKS)) {
      if (!seen.has(c)) {
        seen.add(c);
        queue.push(c);
      }
    }
  }
  return seen;
}

function reachUp(g: FamilyGraph, id: string) {
  const seen = new Set([id]);
  const queue = [id];
  while (queue.length) {
    const cur = queue.shift()!;
    for (const p of g.parents(cur, ALL_LINKS)) {
      if (!seen.has(p)) {
        seen.add(p);
        queue.push(p);
      }
    }
  }
  return seen;
}

/**
 * Family View. Centred on a couple (`anchorId` and their current partner):
 * one partner's family on the left (the Root's tree), the other partner's
 * parents, brothers and sisters on the right, and the couple's children
 * below them. Each side grows as people are added. Falls back to the plain
 * descendant tree when the anchor has no partner.
 *
 * `depth` counts generations up and down from the couple.
 */
export function layoutFamily(
  g: FamilyGraph,
  rootIds: string[],
  anchorIds: (string | null | undefined)[],
  opts: { depth: number | null },
): Layout {
  const fallback = () => layoutDescendants(g, rootIds, opts);
  const anchor = anchorIds.find((id): id is string => !!id && g.people.has(id) && g.partners(id).length > 0);
  if (!anchor) return fallback();
  const partner = g.partners(anchor)[0]!;
  const reach = reachDown(g, rootIds);
  let main = anchor;
  let other = partner;
  if (!reach.has(anchor) && reach.has(partner)) [main, other] = [partner, anchor];
  else if (reach.has(anchor) && reach.has(partner)) return fallback(); // both already in the Root's tree

  const up = opts.depth == null ? null : opts.depth - 1;
  const topMain = lineTop(g, main, up);
  const topOther = lineTop(g, other, up);
  const useRoot = up == null && reach.has(main) && !rootIds.includes(other);
  const jointKids = new Set(g.children(main).filter((c) => g.parents(c).includes(other)));

  const e = makeEngine(g);
  // Left: the main partner's family, with their line kept on the right edge.
  e.state.include = (id) => id !== other && !jointKids.has(id);
  e.state.pin = { id: main, side: "right", path: reachUp(g, main) };
  e.state.maxLevel = up == null ? Infinity : topMain.steps + up;
  const left = e.buildRoots(useRoot ? rootIds : topMain.ids);
  if (!e.placed.has(main)) return fallback();
  const mainLevel = e.levelOf.get(main)!;

  // The couple's children, under the couple.
  e.state.include = () => true;
  e.state.pin = null;
  e.state.maxLevel = up == null ? Infinity : up - 1;
  const kids = up === 0 ? [] : [...jointKids].filter((k) => !e.placed.has(k)).sort(byBirth(g)).map((k) => e.build(k, 0));

  // Right: the other partner's family, with their line kept on the left edge.
  e.levelOf.clear();
  e.state.pin = { id: other, side: "left", path: reachUp(g, other) };
  e.state.maxLevel = up == null ? Infinity : topOther.steps + up;
  const right = e.buildRoots(topOther.ids);
  const otherLevel = e.levelOf.get(other) ?? 0;

  const coupleRow = Math.max(mainLevel, otherLevel);
  const topL = PAD + (coupleRow - mainLevel) * ROW_H;
  const topR = PAD + (coupleRow - otherLevel) * ROW_H;
  const coupleY = PAD + coupleRow * ROW_H;
  const topK = coupleY + ROW_H;

  // Trial placement to measure each block, then shift so nothing overlaps.
  const trialL = newOut();
  placeRow(g, left, 0, topL, trialL);
  const trialR = newOut();
  placeRow(g, right, 0, topR, trialR);
  const trialK = newOut();
  const kw = placeRow(g, kids, 0, topK, trialK, SIBLING_GAP);
  const cl = contour(trialL.boxes);
  const cr = contour(trialR.boxes);
  const ck = contour(trialK.boxes);
  const gap = (y: number) => (y === coupleY ? PARTNER_GAP : SIBLING_GAP * 2);

  const mx = trialL.pos.get(main)!.x;
  const ox = trialR.pos.get(other)?.x ?? 0;
  let dxR = Math.max(mx + CARD_W + PARTNER_GAP - ox, minShift(cl, cr, gap));
  let dxK = 0;
  if (kids.length) {
    const centreK = (dxr: number) => (mx + CARD_W + ox + dxr) / 2 - kw / 2;
    dxK = Math.max(centreK(dxR), minShift(cl, ck, gap));
    dxR = Math.max(dxR, minShift(ck, cr, gap, dxK));
    // Re-centre the children if the right side moved, without touching it.
    const room = Math.min(...[...ck].map(([y, r]) => (cr.get(y) ? cr.get(y)!.min + dxR - gap(y) - r.max : Infinity)));
    dxK = Math.max(minShift(cl, ck, gap), Math.min(centreK(dxR), dxK + room));
  }

  const allMin = Math.min(
    ...trialL.boxes.map((b) => b.x),
    ...trialR.boxes.map((b) => b.x + dxR),
    ...trialK.boxes.map((b) => b.x + dxK),
  );
  const shift = PAD - allMin;

  const out = newOut();
  placeRow(g, left, shift, topL, out);
  placeRow(g, right, dxR + shift, topR, out);
  placeRow(g, kids, dxK + shift, topK, out, SIBLING_GAP);

  const m = out.pos.get(main)!;
  const o = out.pos.get(other);
  if (o) {
    const y = coupleY + CARD_H / 2;
    out.edges.push({ key: `p-${main}-${other}`, d: `M${m.x + CARD_W},${y} H${o.x}`, dashed: isEnded(g.partnershipBetween(main, other)?.type) });
    if (kids.length) {
      const origin = { x: (m.x + CARD_W + o.x) / 2, y };
      const centers = kids.map((k) => out.pos.get(k.anchor)!.x + CARD_W / 2);
      out.edges.push({ key: `c-${main}-${other}`, d: busPath(origin, centers, coupleY + CARD_H + ROW_GAP / 2, topK) });
    }
  }
  const b = bounds(out.boxes);
  return finish(out.boxes, out.edges, b.maxX + PAD, b.maxY + PAD);
}

interface AncNode {
  id: string;
  parents: AncNode[];
  width: number;
}

const LINE = new Set(["biological", "adopted"]);

/** Pedigree: focus at the bottom, two parents above each person. */
export function layoutAncestors(g: FamilyGraph, focusId: string, depth: number | null): Layout {
  if (!g.people.has(focusId)) return { boxes: [], edges: [], width: 0, height: 0 };
  const seen = new Set<string>();
  let maxLevel = 0;
  const limit = depth == null ? Infinity : depth - 1;
  const build = (id: string, level: number): AncNode => {
    seen.add(id);
    maxLevel = Math.max(maxLevel, level);
    let parents: AncNode[] = [];
    if (level < limit) {
      const ps = g.parents(id, LINE).filter((p) => !seen.has(p));
      const sorted = ps.sort((a, b) => sexRank(g, a) - sexRank(g, b)).slice(0, 2);
      parents = sorted.map((p) => build(p, level + 1));
    }
    const pw = parents.reduce((s, p, i) => s + p.width + (i ? PARTNER_GAP : 0), 0);
    return { id, parents, width: Math.max(CARD_W, pw) };
  };
  const root = build(focusId, 0);
  const boxes: Box[] = [];
  const edges: EdgePath[] = [];
  const place = (n: AncNode, left: number, level: number): Box => {
    const top = PAD + (maxLevel - level) * ROW_H;
    const box = { id: n.id, x: left + (n.width - CARD_W) / 2, y: top };
    boxes.push(box);
    if (n.parents.length) {
      let x = left + (n.width - n.parents.reduce((s, p, i) => s + p.width + (i ? PARTNER_GAP : 0), 0)) / 2;
      const pb: Box[] = [];
      for (const p of n.parents) {
        pb.push(place(p, x, level + 1));
        x += p.width + PARTNER_GAP;
      }
      const parentTop = pb[0]!.y;
      const childCx = box.x + CARD_W / 2;
      if (pb.length === 2) {
        const [l, r] = [pb[0]!, pb[1]!];
        const y = parentTop + CARD_H / 2;
        const pt = g.partnershipBetween(l.id, r.id);
        edges.push({ key: `p-${l.id}-${r.id}`, d: `M${l.x + CARD_W},${y} H${r.x}`, dashed: pt?.type === "divorced" || pt?.type === "separated" });
        const mid = (l.x + CARD_W + r.x) / 2;
        const busY = parentTop + CARD_H + ROW_GAP / 2;
        edges.push({ key: `c-${n.id}`, d: `M${mid},${y} V${busY} H${childCx} V${top}` });
      } else {
        const p = pb[0]!;
        const busY = parentTop + CARD_H + ROW_GAP / 2;
        edges.push({ key: `c-${n.id}`, d: `M${p.x + CARD_W / 2},${parentTop + CARD_H} V${busY} H${childCx} V${top}` });
      }
    }
    return box;
  };
  place(root, PAD, 0);
  return finish(boxes, edges, root.width + PAD * 2, PAD * 2 + maxLevel * ROW_H + CARD_H);
}

function sexRank(g: FamilyGraph, id: string) {
  const s = g.get(id)?.sex;
  return s === "male" ? 0 : s === "female" ? 1 : 2;
}

function finish(boxes: Box[], edges: EdgePath[], width: number, height: number): Layout {
  return { boxes, edges, width: Math.max(width, CARD_W + PAD * 2), height: Math.max(height, CARD_H + PAD * 2) };
}
