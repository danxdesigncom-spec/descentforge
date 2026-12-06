// Builds what the browser receives. Code viewers get a projected, minor-masked
// view; signed-in members get everything. Pure: the server calls it after the
// access check, and tests call it directly to prove nothing leaks.

import {
  FamilyGraph,
  approximateAge,
  cardNames,
  computeGenerations,
  computeStatuses,
  initialsOf,
  isLiving,
  isMinor,
  popupName,
  resolveRoot,
  searchKeys,
  yearsLabel,
} from "./family-rules";
import type { ParentLink, Partnership, Tree, TreeGraph, TreeView, ViewPerson, ViewerInfo } from "./types";

export interface ProjectionInput {
  tree: Tree;
  graph: TreeGraph;
  ownerPersonId: string | null;
  viewer: ViewerInfo;
  now?: Date;
}

export function projectTree({ tree, graph, ownerPersonId, viewer, now = new Date() }: ProjectionInput): TreeView {
  const g = new FamilyGraph(graph);
  const rootIds = resolveRoot(g, {
    mode: tree.rootMode,
    ownerPersonId,
    rootA: tree.rootPersonA,
    rootB: tree.rootPersonB,
  });
  const statuses = computeStatuses(g, rootIds);
  const generations = computeGenerations(g, rootIds);
  const isGuest = viewer.kind !== "member";
  const masked = new Set(isGuest ? graph.people.filter((p) => isMinor(p, now)).map((p) => p.id) : []);
  const names = cardNames(graph.people, masked);

  const people: ViewPerson[] = graph.people.map((p) => {
    const minor = masked.has(p.id);
    const cardName = names.get(p.id)!;
    const base: ViewPerson = {
      id: p.id,
      cardName,
      popupName: minor ? cardName : popupName(p),
      initials: initialsOf(p),
      sex: p.sex,
      status: statuses.get(p.id)!,
      showAdoptedLabel: statuses.get(p.id) === "adopted" && !p.hideAdoptedLabel,
      minor,
      living: minor ? true : isLiving(p, now),
      yearsLabel: yearsLabel(p, minor, now),
      generation: generations.get(p.id) ?? 0,
      searchText: searchKeys(p, minor),
    };
    if (minor) return base; // nothing else about a minor leaves the server
    return {
      ...base,
      birthYear: p.birthDate ? Number(p.birthDate.slice(0, 4)) : null,
      ageLabel: approximateAge(p, now),
      lastKnownLocation: p.lastKnownLocation ?? null,
      ...(isGuest ? {} : { full: p }),
    };
  });

  // Hidden adoptions show as biological to code viewers, and a minor's foster or
  // guardian links show as step, so link types can't reveal what the cards hide.
  const hiddenAdoption = new Set(graph.people.filter((p) => p.hideAdoptedLabel).map((p) => p.id));
  const links: ParentLink[] = graph.links.map((l) => {
    if (!isGuest) return l;
    let type = l.type;
    if (type === "adopted" && hiddenAdoption.has(l.childId)) type = "biological";
    if ((type === "foster" || type === "guardian") && masked.has(l.childId)) type = "step";
    return { id: l.id, parentId: l.parentId, childId: l.childId, type };
  });
  const partnerships: Partnership[] = graph.partnerships.map((pt) =>
    isGuest ? { id: pt.id, a: pt.a, b: pt.b, type: pt.type, sortOrder: pt.sortOrder ?? 0 } : pt,
  );

  return {
    tree: { id: tree.id, slug: tree.slug, name: tree.name, defaultView: tree.defaultView, rootMode: tree.rootMode },
    rootIds,
    ownerPersonId: ownerPersonId && g.people.has(ownerPersonId) ? ownerPersonId : null,
    people,
    links,
    partnerships,
    viewer,
  };
}

/** Fields that must never appear for a masked minor. Used by tests and a
 *  runtime check in the API before responding to a code viewer. */
const MINOR_FORBIDDEN = ["birthYear", "ageLabel", "lastKnownLocation", "full"] as const;

export function assertNoMinorLeak(view: TreeView) {
  if (view.viewer.kind === "member") return;
  for (const p of view.people) {
    if (!p.minor) continue;
    for (const k of MINOR_FORBIDDEN) {
      if ((p as unknown as Record<string, unknown>)[k] !== undefined) {
        throw new Error(`Projection leak: ${k} on a minor`);
      }
    }
  }
}
