// Seed trees for the local preview store and the tests.
// - Rodriguez Family: the real pilot seed (matches supabase/seed.sql).
// - Alvarez Demo Family: a fictional, deliberately messy tree (remarriage,
//   half- and step-siblings, adoption, cousins, minors, unknown sex, deceased)
//   used to exercise the rules engine and to make the preview worth clicking.

import type { ParentLink, Partnership, Person, Sex, TreeGraph, LinkType, PartnershipType } from "./types";

export const RODRIGUEZ_TREE_ID = "a0000000-0000-4000-8000-000000000001";
export const RODRIGUEZ = {
  david: "b0000000-0000-4000-8000-000000000001",
  selena: "b0000000-0000-4000-8000-000000000002",
  onyx: "b0000000-0000-4000-8000-000000000003",
  orianna: "b0000000-0000-4000-8000-000000000004",
};

export function rodriguezGraph(): TreeGraph {
  const { david, selena, onyx, orianna } = RODRIGUEZ;
  return {
    people: [
      { id: david, firstName: "David", lastName: "Rodriguez", sex: "male" },
      { id: selena, firstName: "Selena", lastName: "Dominguez", sex: "female" },
      { id: onyx, firstName: "Onyx", lastName: "Rodriguez", sex: "male" },
      { id: orianna, firstName: "Orianna", lastName: "Rodriguez", sex: "female" },
    ],
    partnerships: [{ id: "c0000000-0000-4000-8000-000000000001", a: david, b: selena, type: "married" }],
    links: [
      { id: "d0000000-0000-4000-8000-000000000001", parentId: david, childId: onyx, type: "biological" },
      { id: "d0000000-0000-4000-8000-000000000002", parentId: selena, childId: onyx, type: "biological" },
      { id: "d0000000-0000-4000-8000-000000000003", parentId: david, childId: orianna, type: "biological" },
      { id: "d0000000-0000-4000-8000-000000000004", parentId: selena, childId: orianna, type: "biological" },
    ],
  };
}

// ---------------------------------------------------------------------------

type P = [key: string, first: string, last: string | null, sex: Sex, born?: string | null, died?: string | null, extra?: Partial<Person>];

const ALVAREZ_PEOPLE: P[] = [
  ["francisco", "Francisco", "Alvarez", "male", "1910-03-02", "1980-07-19"],
  ["lucia", "Lucía", "Alvarez", "female", "1914-05-11", "1999-01-30", { birthSurname: "Morales" }],
  ["ignacio", "Ignacio", "León", "male", "1915", "1990"],
  ["dolores", "Dolores", "León", "female", "1918", "2010"],
  ["miguel", "Miguel", "Alvarez", "male", "1938-06-01", "2015-02-14", { middleName: "Ramón", nickname: "Mike", lastKnownLocation: "San Antonio, TX" }],
  ["rosa", "Rosa", "Alvarez", "female", "1941-09-23", null, { birthSurname: "León", lastKnownLocation: "San Antonio, TX" }],
  ["ramon", "Ramón", "Alvarez", "male", "1945-02-10", "2020-12-01"],
  ["teresa", "Teresa", "Alvarez", "female", "1972-04-04", null, { lastKnownLocation: "Phoenix, AZ" }],
  ["pablo", "Pablo", "Alvarez", "male", "2001-08-15", null],
  ["antonio", "Antonio", "Alvarez", "male", "1962-01-20", null, { lastKnownLocation: "Riverside, CA" }],
  ["elena", "Elena", "Ruiz", "female", "1963-11-02", null],
  ["patricia", "Patricia", "Gomez", "female", "1968-03-30", null],
  ["mateo", "Mateo", "Gomez", "male", "1994-07-07", null],
  ["maria_luisa", "Maria", "Alvarez", "female", "1964-10-10", null, { middleName: "Luisa", lastKnownLocation: "Austin, TX" }],
  ["robert", "Robert", "Chen", "male", "1961-12-12", null],
  ["carmen", "Carmen", "Alvarez", "female", "1967-05-05", null],
  ["sam", "Sam", "Okafor", "male", "1966-01-01", null],
  ["jorge", "Jorge", "Alvarez", "male", "1970-06-18", null],
  ["ana", "Ana", "Torres", "female", "1975-02-02", null],
  ["daniel", "Daniel", "Alvarez", "male", "1988-04-12", null, { nickname: "Danny", lastKnownLocation: "Los Angeles, CA" }],
  ["grace", "Grace", "Kim", "female", "1989-09-09", null],
  ["sofia", "Sofia", "Alvarez", "female", "1990-12-24", null],
  ["alex", "Alex", "Rivera", "unknown", "1991-03-03", null],
  ["lucas", "Lucas", "Alvarez", "male", "1999-11-11", null],
  ["emily", "Emily", "Chen", "female", "1992-08-08", null],
  ["ava", "Ava", "Chen", "female", "2020-02-20", null],
  ["noah", "Noah", "Okafor", "male", "2009-10-01", null],
  ["maria_isabel", "Maria", "Alvarez", "female", "2012-01-15", null, { middleName: "Isabel" }],
  ["diego", "Diego", "Alvarez", "male", "2015-03-03", null],
  ["leo", "Leo", "Alvarez", "male", "2018-06-06", null],
  ["mia", "Mia", "Alvarez", "female", "2021-07-07", null],
  ["henry", "Henry", "Kim", "male", "1958-04-04", null],
  ["joan", "Joan", "Kim", "female", "1960-05-05", null],
  ["peter", "Peter", "Kim", "male", null, null],
];

const ALVAREZ_PARTNERS: [string, string, PartnershipType][] = [
  ["francisco", "lucia", "widowed"],
  ["ignacio", "dolores", "married"],
  ["miguel", "rosa", "married"],
  ["antonio", "elena", "divorced"],
  ["antonio", "patricia", "married"],
  ["maria_luisa", "robert", "married"],
  ["carmen", "sam", "partners"],
  ["jorge", "ana", "married"],
  ["daniel", "grace", "married"],
  ["sofia", "alex", "engaged"],
  ["henry", "joan", "married"],
];

const ALVAREZ_LINKS: [string, string[], string, LinkType?][] = [
  // [parent(s)…, child, type]
  ["", ["francisco", "lucia"], "miguel"],
  ["", ["francisco", "lucia"], "ramon"],
  ["", ["ignacio", "dolores"], "rosa"],
  ["", ["ramon"], "teresa"],
  ["", ["teresa"], "pablo"],
  ["", ["miguel", "rosa"], "antonio"],
  ["", ["miguel", "rosa"], "maria_luisa"],
  ["", ["miguel", "rosa"], "carmen"],
  ["", ["miguel", "rosa"], "jorge", "adopted"],
  ["", ["antonio", "elena"], "daniel"],
  ["", ["antonio", "elena"], "sofia"],
  ["", ["antonio", "patricia"], "lucas"],
  ["", ["patricia"], "mateo"],
  ["", ["antonio"], "mateo", "step"],
  ["", ["maria_luisa", "robert"], "emily"],
  ["", ["emily"], "ava", "adopted"],
  ["", ["carmen", "sam"], "noah"],
  ["", ["jorge", "ana"], "maria_isabel"],
  ["", ["jorge", "ana"], "diego"],
  ["", ["daniel", "grace"], "leo"],
  ["", ["daniel", "grace"], "mia"],
  ["", ["henry", "joan"], "grace"],
  ["", ["henry", "joan"], "peter"],
];

function hex(n: number, width = 12) {
  return n.toString(16).padStart(width, "0");
}

export const ALVAREZ_TREE_ID = "a1000000-0000-4000-8000-000000000001";

export function alvarezGraph(): { graph: TreeGraph; ids: Record<string, string> } {
  const ids: Record<string, string> = {};
  ALVAREZ_PEOPLE.forEach(([key], i) => (ids[key] = `b1000000-0000-4000-8000-${hex(i + 1)}`));
  const date = (s?: string | null) => (s ? (s.length === 4 ? `${s}-01-01` : s) : null);
  const precision = (s?: string | null) => (s ? (s.length === 4 ? ("year" as const) : ("day" as const)) : null);
  const people: Person[] = ALVAREZ_PEOPLE.map(([key, first, last, sex, born, died, extra]) => ({
    id: ids[key]!,
    firstName: first,
    lastName: last,
    sex,
    birthDate: date(born),
    birthPrecision: precision(born),
    deathDate: date(died),
    deathPrecision: precision(died),
    ...extra,
  }));
  const partnerships: Partnership[] = ALVAREZ_PARTNERS.map(([a, b, type], i) => ({
    id: `c1000000-0000-4000-8000-${hex(i + 1)}`,
    a: ids[a]!,
    b: ids[b]!,
    type,
    sortOrder: i,
  }));
  const links: ParentLink[] = [];
  for (const [, parents, child, type] of ALVAREZ_LINKS) {
    for (const parent of parents) {
      links.push({
        id: `d1000000-0000-4000-8000-${hex(links.length + 1)}`,
        parentId: ids[parent]!,
        childId: ids[child]!,
        type: type ?? "biological",
      });
    }
  }
  return { graph: { people, partnerships, links }, ids };
}
