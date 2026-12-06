import { describe, expect, it } from "vitest";
import { FamilyGraph, lineTop, resolveRoot } from "./family-rules";
import { CARD_H, CARD_W, layoutFamily } from "./layout";
import { RODRIGUEZ, alvarezGraph, rodriguezGraph } from "./fixtures";
import type { Sex, TreeGraph } from "./types";

const overlaps = (boxes: { x: number; y: number }[]) => {
  for (let i = 0; i < boxes.length; i++)
    for (let j = i + 1; j < boxes.length; j++) {
      const a = boxes[i]!;
      const b = boxes[j]!;
      if (Math.abs(a.x - b.x) < CARD_W && Math.abs(a.y - b.y) < CARD_H) return true;
    }
  return false;
};

/** Rodriguez seed plus both sets of parents, brothers and sisters, and some of their families. */
function bothSides(): TreeGraph {
  const g = rodriguezGraph();
  const { david, selena } = RODRIGUEZ;
  const add = (id: string, sex: Sex, born: string) => g.people.push({ id, firstName: id, lastName: "X", sex, birthDate: born });
  const kid = (parents: string[], c: string) => parents.forEach((p) => g.links.push({ id: `l-${p}-${c}`, parentId: p, childId: c, type: "biological" }));
  const marry = (a: string, b: string) => g.partnerships.push({ id: `pt-${a}-${b}`, a, b, type: "married" });
  // David's side
  add("gpa", "male", "1930-01-01");
  add("gma", "female", "1932-01-01");
  add("dad", "male", "1955-01-01");
  add("mom", "female", "1957-01-01");
  add("uncle", "male", "1958-01-01");
  add("bro", "male", "1984-01-01");
  add("broWife", "female", "1985-01-01");
  add("nephew", "male", "2010-01-01");
  add("niece", "female", "2012-01-01");
  add("sis", "female", "1992-01-01");
  marry("gpa", "gma");
  kid(["gpa", "gma"], "dad");
  kid(["gpa", "gma"], "uncle");
  marry("dad", "mom");
  for (const c of ["bro", david, "sis"]) kid(["dad", "mom"], c);
  marry("bro", "broWife");
  kid(["bro", "broWife"], "nephew");
  kid(["bro", "broWife"], "niece");
  // Selena's side
  add("sdad", "male", "1958-01-01");
  add("smom", "female", "1960-01-01");
  add("ssis", "female", "1986-01-01");
  add("ssisHusband", "male", "1984-01-01");
  add("scousin1", "male", "2008-01-01");
  add("scousin2", "female", "2011-01-01");
  add("sbro", "male", "1995-01-01");
  marry("sdad", "smom");
  for (const c of [selena, "ssis", "sbro"]) kid(["sdad", "smom"], c);
  marry("ssis", "ssisHusband");
  kid(["ssis", "ssisHusband"], "scousin1");
  kid(["ssis", "ssisHusband"], "scousin2");
  return g;
}

describe("Family View (both sides)", () => {
  it("shows both partners' parents and siblings, with the couple's children below them", () => {
    const data = bothSides();
    const g = new FamilyGraph(data);
    const root = resolveRoot(g, { mode: "auto", ownerPersonId: RODRIGUEZ.david });
    expect(root).toEqual(["gpa", "gma"]);
    const l = layoutFamily(g, root, [RODRIGUEZ.david], { depth: null });
    const ids = new Set(l.boxes.map((b) => b.id));
    expect(ids.size).toBe(l.boxes.length);
    expect(ids.size).toBe(data.people.length); // everyone is on the canvas
    expect(overlaps(l.boxes)).toBe(false);
    const at = (id: string) => l.boxes.find((b) => b.id === id)!;
    const { david, selena, onyx, orianna } = RODRIGUEZ;
    expect(at(david).y).toBe(at(selena).y);
    expect(at(selena).x).toBeGreaterThan(at(david).x); // David's family left, Selena's right
    expect(at("sdad").y).toBeLessThan(at(selena).y);
    expect(at("dad").y).toBe(at("sdad").y);
    expect(at(onyx).y).toBeGreaterThan(at(david).y);
    // The children sit between their parents' sides, not under an aunt or uncle.
    const kidsMid = (at(onyx).x + at(orianna).x + CARD_W) / 2;
    expect(kidsMid).toBeGreaterThan(at("sis").x);
    expect(kidsMid).toBeLessThan(at("ssis").x + CARD_W);
    // Nobody is drawn between David and Selena.
    const row = l.boxes.filter((b) => b.y === at(david).y && b.x > at(david).x && b.x < at(selena).x);
    expect(row).toEqual([]);
  });

  it("grows from the seed: adding Selena's parents alone shows them above her", () => {
    const data = rodriguezGraph();
    data.people.push({ id: "sdad", firstName: "Luis", sex: "male" }, { id: "smom", firstName: "Ana", sex: "female" });
    data.partnerships.push({ id: "spt", a: "sdad", b: "smom", type: "married" });
    for (const p of ["sdad", "smom"]) data.links.push({ id: `l-${p}`, parentId: p, childId: RODRIGUEZ.selena, type: "biological" });
    const g = new FamilyGraph(data);
    const root = resolveRoot(g, { mode: "auto", ownerPersonId: RODRIGUEZ.david });
    const l = layoutFamily(g, root, [RODRIGUEZ.david], { depth: null });
    expect(l.boxes.map((b) => b.id).sort()).toEqual([...data.people.map((p) => p.id)].sort());
    expect(overlaps(l.boxes)).toBe(false);
  });

  it("adding only a mother still moves the Root up, so she appears", () => {
    const data = rodriguezGraph();
    data.people.push({ id: "mom", firstName: "Maria", sex: "female" });
    data.links.push({ id: "l-mom", parentId: "mom", childId: RODRIGUEZ.david, type: "biological" });
    const g = new FamilyGraph(data);
    expect(resolveRoot(g, { mode: "auto", ownerPersonId: RODRIGUEZ.david })).toEqual(["mom"]);
    expect(lineTop(g, RODRIGUEZ.david).steps).toBe(1);
    const l = layoutFamily(g, ["mom"], [RODRIGUEZ.david], { depth: null });
    expect(l.boxes.some((b) => b.id === "mom")).toBe(true);
  });

  it("depth counts generations up and down from the couple", () => {
    const g = new FamilyGraph(bothSides());
    const root = resolveRoot(g, { mode: "auto", ownerPersonId: RODRIGUEZ.david });
    const l = layoutFamily(g, root, [RODRIGUEZ.david], { depth: 2 });
    const ids = new Set(l.boxes.map((b) => b.id));
    expect(ids.has("gpa")).toBe(false);
    expect(ids.has("dad")).toBe(true);
    expect(ids.has("sdad")).toBe(true);
    expect(ids.has(RODRIGUEZ.onyx)).toBe(true);
    expect(ids.has("nephew")).toBe(true);
    expect(new Set(l.boxes.map((b) => b.y)).size).toBe(3);
    expect(overlaps(l.boxes)).toBe(false);
  });

  it("the seed tree and the Alvarez demo lay out without overlaps", () => {
    const seed = new FamilyGraph(rodriguezGraph());
    const s = layoutFamily(seed, [RODRIGUEZ.david], [RODRIGUEZ.david], { depth: null });
    expect(s.boxes.length).toBe(4);
    const { graph, ids } = alvarezGraph();
    const g = new FamilyGraph(graph);
    const root = resolveRoot(g, { mode: "auto", ownerPersonId: ids.daniel });
    for (const who of Object.values(ids)) {
      const l = layoutFamily(g, root, [who, ids.daniel], { depth: null });
      expect(overlaps(l.boxes), `anchor ${who}`).toBe(false);
      expect(new Set(l.boxes.map((b) => b.id)).size).toBe(l.boxes.length);
    }
  });
});
