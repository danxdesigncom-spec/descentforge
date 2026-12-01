// Tree layouts for the canvas views. Pure: positions in px, plus SVG paths.
// Family/Bloodline: descendants of the Root in generation rows, oldest at top,
// partners side by side, children hanging from the partnership.
// Ancestors: a pedigree with the focus person at the bottom.

import { FamilyGraph } from "./family-rules";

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

export function layoutDescendants(
  g: FamilyGraph,
  rootIds: string[],
  opts: { depth: number | null; include?: (id: string) => boolean },
): Layout {
  const include = opts.include ?? (() => true);
  const placed = new Set<string>();
  const maxLevel = opts.depth == null ? Infinity : opts.depth - 1;
  const order = byBirth(g);

  const build = (id: string, level: number, forcedPartner?: string): Unit => {
    placed.add(id);
    const partners = g
      .partnerships(id)
      .map((p) => (p.a === id ? p.b : p.a))
      .filter((p) => include(p) && !placed.has(p));
    if (forcedPartner && !partners.includes(forcedPartner) && !placed.has(forcedPartner)) partners.unshift(forcedPartner);
    for (const p of partners) placed.add(p);
    const left: string[] = [];
    const right: string[] = [];
    partners.forEach((p, i) => (i % 2 === 0 ? right : left).push(p));
    const members = [...left.reverse(), id, ...right];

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

  const roots: Unit[] = [];
  const startIds = rootIds.filter((r) => g.people.has(r) && include(r));
  if (startIds.length) {
    const [a, b] = startIds;
    roots.push(build(a!, 0, b && g.partnershipBetween(a!, b) ? b : undefined));
    if (b && !placed.has(b)) roots.push(build(b, 0));
  }

  const boxes: Box[] = [];
  const edges: EdgePath[] = [];
  let maxY = 0;
  const pos = new Map<string, Box>();

  const place = (u: Unit, left: number, top: number) => {
    const membersW = u.members.length * CARD_W + (u.members.length - 1) * PARTNER_GAP;
    let x = left + (u.width - membersW) / 2;
    for (const m of u.members) {
      const box = { id: m, x, y: top };
      boxes.push(box);
      pos.set(m, box);
      x += CARD_W + PARTNER_GAP;
    }
    maxY = Math.max(maxY, top + CARD_H);
    const anchor = pos.get(u.anchor)!;
    // Partnership lines
    u.members
      .filter((m) => m !== u.anchor)
      .forEach((m, i) => {
        const b = pos.get(m)!;
        const pt = g.partnershipBetween(u.anchor, m);
        const y = top + CARD_H / 2 + (Math.abs(u.members.indexOf(m) - u.members.indexOf(u.anchor)) > 1 ? 10 + i * 4 : 0);
        const [x1, x2] = b.x > anchor.x ? [anchor.x + CARD_W, b.x] : [b.x + CARD_W, anchor.x];
        edges.push({ key: `p-${u.anchor}-${m}`, d: `M${x1},${y} H${x2}`, dashed: pt?.type === "divorced" || pt?.type === "separated" });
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
      const busY = top + CARD_H + ROW_GAP / 2 + gi * 6;
      const centers: number[] = [];
      for (const c of gr.children) {
        place(c, cx, childTop);
        const childBox = pos.get(c.anchor)!;
        centers.push(childBox.x + CARD_W / 2);
        cx += c.width + SIBLING_GAP;
      }
      const minX = Math.min(origin.x, ...centers);
      const maxX = Math.max(origin.x, ...centers);
      let d = `M${origin.x},${origin.y} V${busY} M${minX},${busY} H${maxX}`;
      for (const x of centers) d += ` M${x},${busY} V${childTop}`;
      edges.push({ key: `c-${u.anchor}-${gr.partnerId ?? "solo"}`, d });
    });
  };

  let left = PAD;
  for (const r of roots) {
    place(r, left, PAD);
    left += r.width + SIBLING_GAP * 2;
  }
  return finish(boxes, edges, left - SIBLING_GAP * 2 + PAD, maxY + PAD);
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
