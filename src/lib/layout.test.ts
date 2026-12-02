import { describe, expect, it } from "vitest";
import { FamilyGraph, computeStatuses, resolveRoot } from "./family-rules";
import { CARD_H, CARD_W, layoutAncestors, layoutDescendants } from "./layout";
import { alvarezGraph } from "./fixtures";
import type { TreeGraph } from "./types";

/** A 5-generation tree with ~200 people: each couple has 3 children. */
function bigTree(): TreeGraph {
  const g: TreeGraph = { people: [], links: [], partnerships: [] };
  let n = 0;
  const person = (sex: "male" | "female") => {
    const id = `p${n++}`;
    g.people.push({ id, firstName: id, sex, birthDate: `${1900 + n}-01-01` });
    return id;
  };
  let couples = [[person("male"), person("female")]];
  for (let gen = 0; gen < 4 && g.people.length < 200; gen++) {
    const next: string[][] = [];
    for (const [a, b] of couples) {
      for (let k = 0; k < 3 && g.people.length < 200; k++) {
        const c = person(k % 2 ? "female" : "male");
        g.links.push({ id: `l${a}${c}`, parentId: a!, childId: c, type: "biological" }, { id: `l${b}${c}`, parentId: b!, childId: c, type: "biological" });
        const partner = person(k % 2 ? "male" : "female");
        g.partnerships.push({ id: `pt${c}`, a: c, b: partner, type: "married" });
        next.push([c, partner]);
      }
    }
    couples = next;
  }
  return g;
}

const overlaps = (boxes: { x: number; y: number }[]) => {
  for (let i = 0; i < boxes.length; i++)
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i]!;
      const b = boxes[j]!;
      if (Math.abs(a.x - b.x) < CARD_W && Math.abs(a.y - b.y) < CARD_H) return true;
    }
  return false;
};

describe("layout", () => {
  it("lays out ~200 people fast, with every descendant placed once and no overlaps", () => {
    const data = bigTree();
    expect(data.people.length).toBeGreaterThanOrEqual(190);
    const g = new FamilyGraph(data);
    const t0 = performance.now();
    const l = layoutDescendants(g, ["p0", "p1"], { depth: null });
    const ms = performance.now() - t0;
    expect(ms).toBeLessThan(100);
    expect(new Set(l.boxes.map((b) => b.id)).size).toBe(l.boxes.length);
    expect(l.boxes.length).toBe(data.people.length);
    expect(overlaps(l.boxes)).toBe(false);
  });

  it("depth control limits the rows", () => {
    const g = new FamilyGraph(bigTree());
    const l = layoutDescendants(g, ["p0", "p1"], { depth: 2 });
    expect(new Set(l.boxes.map((b) => b.y)).size).toBe(2);
  });

  it("the Alvarez Family View has no overlapping cards and Bloodline drops married-in partners", () => {
    const { graph, ids } = alvarezGraph();
    const g = new FamilyGraph(graph);
    const root = resolveRoot(g, { mode: "auto", ownerPersonId: ids.daniel });
    const family = layoutDescendants(g, root, { depth: null });
    expect(overlaps(family.boxes)).toBe(false);
    const st = computeStatuses(g, root);
    const blood = layoutDescendants(g, root, { depth: null, include: (id) => ["bloodline", "adopted"].includes(st.get(id)!) });
    expect(blood.boxes.some((b) => b.id === ids.grace)).toBe(false);
    expect(blood.boxes.some((b) => b.id === ids.leo)).toBe(true);
  });

  it("Ancestors puts the focus at the bottom and parents above", () => {
    const { graph, ids } = alvarezGraph();
    const l = layoutAncestors(new FamilyGraph(graph), ids.daniel!, null);
    const y = (id: string) => l.boxes.find((b) => b.id === id)!.y;
    expect(y(ids.daniel!)).toBeGreaterThan(y(ids.antonio!));
    expect(y(ids.antonio!)).toBeGreaterThan(y(ids.miguel!));
    expect(overlaps(l.boxes)).toBe(false);
  });
});
