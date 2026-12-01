import { describe, expect, it } from "vitest";
import {
  FamilyGraph,
  approximateAge,
  cardNames,
  computeGenerations,
  computeStatuses,
  isLiving,
  isMinor,
  popupName,
  relationshipLabel,
  resolveRoot,
  yearsLabel,
} from "./family-rules";
import { RODRIGUEZ, alvarezGraph, rodriguezGraph } from "./fixtures";
import type { Person, TreeGraph } from "./types";

const NOW = new Date("2026-12-01T12:00:00Z");
const person = (over: Partial<Person>): Person => ({ id: "x", firstName: "Test", sex: "unknown", ...over });

describe("Rodriguez seed", () => {
  const g = new FamilyGraph(rodriguezGraph());
  const root = resolveRoot(g, { mode: "auto", ownerPersonId: RODRIGUEZ.david });

  it("David alone is the Root", () => {
    expect(root).toEqual([RODRIGUEZ.david]);
  });

  it("David, Onyx and Orianna are Bloodline; Selena is Married-in", () => {
    const s = computeStatuses(g, root);
    expect(s.get(RODRIGUEZ.david)).toBe("bloodline");
    expect(s.get(RODRIGUEZ.onyx)).toBe("bloodline");
    expect(s.get(RODRIGUEZ.orianna)).toBe("bloodline");
    expect(s.get(RODRIGUEZ.selena)).toBe("married-in");
  });

  it("adding David's parents moves the Root up and his siblings become Bloodline", () => {
    const data = rodriguezGraph();
    data.people.push(
      { id: "dad", firstName: "Jose", lastName: "Rodriguez", sex: "male" },
      { id: "mom", firstName: "Maria", lastName: "Rodriguez", sex: "female" },
      { id: "sis", firstName: "Ana", lastName: "Rodriguez", sex: "female" },
    );
    data.partnerships.push({ id: "pp", a: "dad", b: "mom", type: "married" });
    for (const c of [RODRIGUEZ.david, "sis"]) {
      data.links.push({ id: `l-dad-${c}`, parentId: "dad", childId: c, type: "biological" });
      data.links.push({ id: `l-mom-${c}`, parentId: "mom", childId: c, type: "biological" });
    }
    const g2 = new FamilyGraph(data);
    const r2 = resolveRoot(g2, { mode: "auto", ownerPersonId: RODRIGUEZ.david });
    expect(r2).toEqual(["dad", "mom"]);
    const s = computeStatuses(g2, r2);
    expect(s.get("sis")).toBe("bloodline");
    expect(s.get(RODRIGUEZ.selena)).toBe("married-in");
  });

  it("Selena's parents are In-law", () => {
    const data = rodriguezGraph();
    data.people.push({ id: "sdad", firstName: "Luis", lastName: "Dominguez", sex: "male" });
    data.links.push({ id: "l1", parentId: "sdad", childId: RODRIGUEZ.selena, type: "biological" });
    const g2 = new FamilyGraph(data);
    const s = computeStatuses(g2, resolveRoot(g2, { mode: "auto", ownerPersonId: RODRIGUEZ.david }));
    expect(s.get("sdad")).toBe("in-law");
  });

  it("an adopted child of a Bloodline parent is Adopted, not Bloodline", () => {
    const data = rodriguezGraph();
    data.people.push({ id: "kid", firstName: "Kai", lastName: "Rodriguez", sex: "male" });
    data.links.push({ id: "l1", parentId: RODRIGUEZ.david, childId: "kid", type: "adopted" });
    const g2 = new FamilyGraph(data);
    expect(computeStatuses(g2, [RODRIGUEZ.david]).get("kid")).toBe("adopted");
  });

  it("manual root mode uses root_person_a/b", () => {
    expect(resolveRoot(g, { mode: "manual", ownerPersonId: RODRIGUEZ.david, rootA: RODRIGUEZ.selena })).toEqual([
      RODRIGUEZ.selena,
    ]);
  });
});

describe("Alvarez fixture classification", () => {
  const { graph, ids } = alvarezGraph();
  const g = new FamilyGraph(graph);
  const root = resolveRoot(g, { mode: "auto", ownerPersonId: ids.daniel });
  const s = computeStatuses(g, root);
  const status = (k: string) => s.get(ids[k]!);

  it("auto Root is the oldest father-line man plus the mother of the next person down", () => {
    expect(root).toEqual([ids.francisco, ids.lucia]);
  });

  it.each(["francisco", "lucia", "miguel", "ramon", "teresa", "pablo", "antonio", "maria_luisa", "carmen", "daniel", "sofia", "lucas", "emily", "noah", "leo", "mia"])(
    "%s is Bloodline",
    (k) => expect(status(k)).toBe("bloodline"),
  );
  it.each(["jorge", "maria_isabel", "diego", "ava"])("%s is Adopted (adoption or Adopted line)", (k) =>
    expect(status(k)).toBe("adopted"),
  );
  it.each(["rosa", "elena", "patricia", "robert", "sam", "ana", "grace", "alex"])("%s is Married-in", (k) =>
    expect(status(k)).toBe("married-in"),
  );
  it.each(["mateo", "henry", "joan", "peter", "ignacio", "dolores"])("%s is In-law", (k) =>
    expect(status(k)).toBe("in-law"),
  );

  it("'My side' makes the viewer's maternal relatives Bloodline", () => {
    const mine = computeStatuses(g, root, { mySideOf: ids.daniel });
    expect(mine.get(ids.rosa)).toBe("bloodline");
    expect(mine.get(ids.ignacio)).toBe("bloodline");
    expect(mine.get(ids.elena)).toBe("bloodline");
    expect(mine.get(ids.grace)).toBe("married-in");
  });

  it("generations put the Root at 0 and partners on the same row", () => {
    const gen = computeGenerations(g, root);
    expect(gen.get(ids.francisco)).toBe(0);
    expect(gen.get(ids.miguel)).toBe(1);
    expect(gen.get(ids.rosa)).toBe(1);
    expect(gen.get(ids.ignacio)).toBe(0);
    expect(gen.get(ids.leo)).toBe(4);
  });
});

describe("living, minor and age", () => {
  it("born 1962 and living, viewed in 2026 → About 64", () => {
    expect(approximateAge(person({ birthDate: "1962-05-01" }), NOW)).toBe("About 64");
  });
  it("born 1938, died 2015 → Died at about 77", () => {
    expect(approximateAge(person({ birthDate: "1938-06-01", deathDate: "2015-02-14" }), NOW)).toBe("Died at about 77");
  });
  it("hides the age when the birth year is unknown", () => {
    expect(approximateAge(person({}), NOW)).toBeNull();
  });
  it("someone born over 100 years ago with no death date counts as deceased", () => {
    expect(isLiving(person({ birthDate: "1920-01-01" }), NOW)).toBe(false);
    expect(isLiving(person({ birthDate: "1920-01-01", isLivingOverride: true }), NOW)).toBe(true);
  });
  it("no birth date → treated as a minor", () => {
    expect(isMinor(person({}), NOW)).toBe(true);
  });
  it("a deceased person is never a minor", () => {
    expect(isMinor(person({ deathDate: "2010-01-01" }), NOW)).toBe(false);
  });
  it("exact birthday decides 17 vs 18", () => {
    expect(isMinor(person({ birthDate: "2008-12-01", birthPrecision: "day" }), NOW)).toBe(false);
    expect(isMinor(person({ birthDate: "2008-12-02", birthPrecision: "day" }), NOW)).toBe(true);
  });
  it("a year-only birth counts as the younger age", () => {
    expect(isMinor(person({ birthDate: "2008-01-01", birthPrecision: "year" }), NOW)).toBe(true);
    expect(isMinor(person({ birthDate: "2007-01-01", birthPrecision: "year" }), NOW)).toBe(false);
  });
  it("years labels", () => {
    expect(yearsLabel(person({ birthDate: "1962-01-01" }), false, NOW)).toBe("b. 1962");
    expect(yearsLabel(person({ birthDate: "1938-01-01", deathDate: "2015-01-01" }), false, NOW)).toBe("1938–2015");
    expect(yearsLabel(person({ birthDate: "2015-01-01" }), true, NOW)).toBe("Under 18");
  });
});

describe("names", () => {
  it("card name is first + nickname + last initial", () => {
    const p = person({ id: "a", firstName: "Miguel", nickname: "Mike", lastName: "Alvarez" });
    expect(cardNames([p]).get("a")).toBe('Miguel "Mike" A.');
  });
  it("colliding names both add the middle initial", () => {
    const a = person({ id: "a", firstName: "Maria", middleName: "Luisa", lastName: "Alvarez" });
    const b = person({ id: "b", firstName: "maria", middleName: "Isabel", lastName: "Arce" });
    const n = cardNames([a, b]);
    expect(n.get("a")).toBe("Maria L. A.");
    expect(n.get("b")).toBe("maria I. A.");
  });
  it("still the same after middle initials → add the birth year", () => {
    const a = person({ id: "a", firstName: "Maria", lastName: "Alvarez", birthDate: "1962-01-01" });
    const b = person({ id: "b", firstName: "Maria", lastName: "Arce", birthDate: "1990-01-01" });
    const n = cardNames([a, b]);
    expect(n.get("a")).toBe("Maria A. (1962)");
    expect(n.get("b")).toBe("Maria A. (1990)");
  });
  it("protected minors never get a middle initial or birth year", () => {
    const a = person({ id: "a", firstName: "Maria", middleName: "Luisa", lastName: "Alvarez", birthDate: "1964-01-01" });
    const b = person({ id: "b", firstName: "Maria", middleName: "Isabel", lastName: "Alvarez", birthDate: "2012-01-01" });
    const n = cardNames([a, b], new Set(["b"]));
    expect(n.get("a")).toBe("Maria L. A.");
    expect(n.get("b")).toBe("Maria A.");
  });
  it("pop-up name is First M. Last \"Nick\"", () => {
    expect(popupName(person({ firstName: "Miguel", middleName: "Ramón", lastName: "Alvarez", nickname: "Mike" }))).toBe(
      'Miguel R. Alvarez "Mike"',
    );
  });
});

describe("relationship labels", () => {
  const { graph, ids } = alvarezGraph();
  const g = new FamilyGraph(graph);
  const label = (viewer: string, target: string) => relationshipLabel(g, ids[viewer]!, ids[target]!);

  it.each([
    ["daniel", "daniel", "You"],
    ["daniel", "antonio", "Father"],
    ["daniel", "elena", "Mother"],
    ["daniel", "sofia", "Sister"],
    ["daniel", "lucas", "Half-brother"],
    ["daniel", "patricia", "Stepmother"],
    ["daniel", "mateo", "Stepbrother"],
    ["daniel", "grace", "Wife"],
    ["grace", "daniel", "Husband"],
    ["antonio", "elena", "Former wife"],
    ["daniel", "leo", "Son"],
    ["daniel", "mia", "Daughter"],
    ["daniel", "miguel", "Grandfather"],
    ["daniel", "rosa", "Grandmother"],
    ["daniel", "francisco", "Great-grandfather"],
    ["leo", "francisco", "Great-great-grandfather"],
    ["francisco", "leo", "Great-great-grandson"],
    ["miguel", "mia", "Great-granddaughter"],
    ["miguel", "daniel", "Grandson"],
    ["rosa", "sofia", "Granddaughter"],
    ["daniel", "maria_luisa", "Aunt"],
    ["daniel", "jorge", "Uncle"],
    ["daniel", "ramon", "Great-uncle"],
    ["daniel", "robert", "Uncle (by marriage)"],
    ["daniel", "ana", "Aunt (by marriage)"],
    ["daniel", "sam", "Uncle (by marriage)"],
    ["maria_luisa", "daniel", "Nephew"],
    ["maria_luisa", "sofia", "Niece"],
    ["maria_luisa", "leo", "Grandnephew"],
    ["daniel", "emily", "First cousin"],
    ["daniel", "noah", "First cousin"],
    ["daniel", "maria_isabel", "First cousin"],
    ["daniel", "ava", "First cousin once removed"],
    ["daniel", "teresa", "First cousin once removed"],
    ["daniel", "pablo", "Second cousin"],
    ["leo", "pablo", "Second cousin once removed"],
    ["daniel", "henry", "Father-in-law"],
    ["daniel", "joan", "Mother-in-law"],
    ["daniel", "peter", "Brother-in-law"],
    ["daniel", "alex", "Sibling-in-law"],
    ["sofia", "alex", "Partner"],
    ["antonio", "grace", "Daughter-in-law"],
    ["henry", "daniel", "Son-in-law"],
    ["grace", "sofia", "Sister-in-law"],
    ["antonio", "mateo", "Stepson"],
    ["mateo", "antonio", "Stepfather"],
    ["daniel", "ignacio", "Great-grandfather"],
    ["sofia", "rosa", "Grandmother"],
  ])("%s → %s is %s", (viewer, target, expected) => {
    expect(label(viewer, target)).toBe(expected);
  });

  it("unknown sex falls back to neutral terms", () => {
    const data: TreeGraph = {
      people: [
        { id: "p", firstName: "P", sex: "male" },
        { id: "c", firstName: "C", sex: "unknown" },
        { id: "s", firstName: "S", sex: "unknown" },
      ],
      links: [
        { id: "1", parentId: "p", childId: "c", type: "biological" },
        { id: "2", parentId: "p", childId: "s", type: "biological" },
      ],
      partnerships: [],
    };
    const g2 = new FamilyGraph(data);
    expect(relationshipLabel(g2, "p", "c")).toBe("Child");
    expect(relationshipLabel(g2, "c", "s")).toBe("Sibling");
    expect(relationshipLabel(g2, "c", "p")).toBe("Father");
  });

  it("unconnected people are Relative", () => {
    const data: TreeGraph = {
      people: [
        { id: "a", firstName: "A", sex: "male" },
        { id: "b", firstName: "B", sex: "female" },
      ],
      links: [],
      partnerships: [],
    };
    expect(relationshipLabel(new FamilyGraph(data), "a", "b")).toBe("Relative");
  });

  it("returns null without a viewer", () => {
    expect(relationshipLabel(g, null, ids.daniel!)).toBeNull();
  });
});
