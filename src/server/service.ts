import "server-only";
import { z } from "zod";
import { FamilyGraph, fold, isMinor } from "@/lib/family-rules";
import { assertNoMinorLeak, projectTree } from "@/lib/projection";
import type { LinkType, PartnershipType, Person, Tree, TreeView } from "@/lib/types";
import { HttpError, type Viewer } from "./auth";
import { config } from "./config";
import { codeLookup, decryptCode, encryptCode, formatCode, generateFamilyCode, normalizeCode, randomToken, sha256Hex } from "./crypto";
import { getStore } from "./store";
import type { ActivityRow, ChangeRequestRow } from "./store/types";

const store = () => getStore();
const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();

// ---------------------------------------------------------------------------
// Views
// ---------------------------------------------------------------------------

export async function buildTreeView(tree: Tree, viewer: Viewer): Promise<TreeView> {
  const s = store();
  const [graph, ownerPersonId] = await Promise.all([s.getGraph(tree.id), s.ownerPersonId(tree.id)]);
  const isMember = viewer.kind === "member";
  const pending = isMember ? (await s.listChangeRequests(tree.id, "pending")).length : undefined;
  const selfPersonId = isMember ? viewer.linkedPersonId : viewer.session.selfPersonId;
  const view = projectTree({
    tree,
    graph,
    ownerPersonId,
    viewer: {
      kind: viewer.kind,
      role: isMember ? viewer.role : undefined,
      selfPersonId: selfPersonId && graph.people.some((p) => p.id === selfPersonId) ? selfPersonId : null,
      askWhoAreYou: !isMember && !viewer.session.askedWhoAreYou && !viewer.session.selfPersonId,
      displayName: isMember ? viewer.email : viewer.session.nameEntered,
      pendingReviews: pending,
      preview: config.isPreview(),
    },
  });
  assertNoMinorLeak(view); // runtime guard: a leak is a 500, never a response
  return view;
}

// ---------------------------------------------------------------------------
// Gate
// ---------------------------------------------------------------------------

export type GateResult =
  | { ok: true; token: string; maxAgeSeconds: number | null }
  | { ok: false; status: number; error: string; needsBotCheck?: boolean; lockedForSeconds?: number };

async function verifyTurnstile(token: string | undefined, ip: string | null) {
  const secret = config.turnstileSecret();
  if (!secret) return true; // not configured (preview / before launch)
  if (!token) return false;
  const body = new URLSearchParams({ secret, response: token, ...(ip ? { remoteip: ip } : {}) });
  try {
    const r = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", { method: "POST", body });
    return ((await r.json()) as { success?: boolean }).success === true;
  } catch {
    return false;
  }
}

export async function enterGate(
  tree: Tree,
  input: { code: string; deviceId: string; ip: string | null; botToken?: string },
): Promise<GateResult> {
  const s = store();
  const since = minutesAgo(15);
  const fails = await s.countGateFailures(tree.id, since, { deviceId: input.deviceId, ip: input.ip });
  const locked = fails.device >= config.gateDeviceLimit() || fails.ip >= config.gateIpLimit();
  if (locked) {
    return { ok: false, status: 429, error: "Too many wrong codes. Try again in 15 minutes.", lockedForSeconds: 900 };
  }
  const needsBot = Math.max(fails.device, fails.ip) >= 3 && !!config.turnstileSecret();
  if (needsBot && !(await verifyTurnstile(input.botToken, input.ip))) {
    return { ok: false, status: 400, error: "Complete the check below, then try again.", needsBotCheck: true };
  }

  const code = await s.getAccessCode(tree.id);
  const normalized = normalizeCode(input.code);
  const match = !!code && normalized.length > 0 && codeLookup(normalized) === code.codeLookup;
  await s.recordGateAttempt({ treeId: tree.id, deviceId: input.deviceId, ip: input.ip, succeeded: match });
  if (!match || !code) {
    const after = { device: fails.device + 1, ip: fails.ip + 1 };
    const nowLocked = after.device >= config.gateDeviceLimit() || after.ip >= config.gateIpLimit();
    return {
      ok: false,
      status: nowLocked ? 429 : 400,
      error: nowLocked ? "Too many wrong codes. Try again in 15 minutes." : "That code doesn't match. Check it and try again.",
      needsBotCheck: Math.max(after.device, after.ip) >= 3 && !!config.turnstileSecret(),
      lockedForSeconds: nowLocked ? 900 : undefined,
    };
  }

  const token = randomToken();
  const days = code.sessionDays;
  // 0 = "every visit": a browser-session cookie, and the server row lasts 12 hours.
  const expiresAt = new Date(Date.now() + (days === 0 ? 12 * 3600_000 : days * 86400_000)).toISOString();
  await s.createGuestSession({ treeId: tree.id, accessCodeId: code.id, tokenHash: sha256Hex(token), deviceId: input.deviceId, nameEntered: null, expiresAt });
  return { ok: true, token, maxAgeSeconds: days === 0 ? null : days * 86400 };
}

// ---------------------------------------------------------------------------
// Who are you?
// ---------------------------------------------------------------------------

export async function setSelf(tree: Tree, viewer: Viewer, personId: string | null) {
  if (viewer.kind !== "guest") throw new HttpError(400, "Signed-in members are linked to their own card");
  if (personId) {
    const p = await store().getPerson(tree.id, personId);
    if (!p) throw new HttpError(404, "Person not found");
  }
  await store().updateGuestSession(viewer.session.id, { selfPersonId: personId, askedWhoAreYou: true });
}

// ---------------------------------------------------------------------------
// Send a Correction
// ---------------------------------------------------------------------------

export const CORRECTION_FIELDS = {
  birth_year: "Year born",
  living: "Living or deceased",
  last_known_location: "Last known location",
  name: "Name",
  sex: "Sex",
  relationship: "Relationship",
  missing_person: "Someone's missing",
  other: "Something else",
} as const;
export type CorrectionField = keyof typeof CORRECTION_FIELDS;

const NAME_REQUIRED = "Add your name so the owner knows who sent this";

export const correctionSchema = z.object({
  personId: z.string().uuid().nullable().optional(),
  field: z.enum(Object.keys(CORRECTION_FIELDS) as [CorrectionField, ...CorrectionField[]]),
  proposed: z.string().trim().min(1, "Add the correct information").max(500),
  note: z.string().trim().max(2000).optional().nullable(),
  senderName: z.string({ error: NAME_REQUIRED }).trim().min(1, NAME_REQUIRED).max(80),
  senderEmail: z.string().trim().email("That email doesn't look right").max(200).optional().nullable().or(z.literal("")),
});

function currentValueFor(p: Person | null, field: CorrectionField): unknown {
  if (!p) return null;
  switch (field) {
    case "birth_year":
      return p.birthDate ? Number(p.birthDate.slice(0, 4)) : null;
    case "living":
      return p.isLivingOverride ?? (p.deathDate ? false : null);
    case "last_known_location":
      return p.lastKnownLocation ?? null;
    case "name":
      return { firstName: p.firstName, middleName: p.middleName ?? null, lastName: p.lastName ?? null, nickname: p.nickname ?? null };
    case "sex":
      return p.sex;
    default:
      return null;
  }
}

export async function submitCorrection(tree: Tree, viewer: Viewer, raw: unknown, deviceId: string | null) {
  const parsed = correctionSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0]!;
    throw new HttpError(400, issue.message, { field: issue.path.join(".") });
  }
  const input = parsed.data;
  const s = store();
  if (viewer.kind === "guest") {
    const dev = deviceId ?? viewer.session.deviceId;
    const count = await s.countChangeRequestsByDevice(tree.id, dev, minutesAgo(24 * 60));
    if (count >= config.correctionsPerDay()) {
      throw new HttpError(429, `You've sent ${config.correctionsPerDay()} corrections today. Try again tomorrow.`);
    }
  }
  const person = input.personId ? await s.getPerson(tree.id, input.personId) : null;
  if (input.personId && !person) throw new HttpError(404, "Person not found");
  await s.createChangeRequest({
    treeId: tree.id,
    kind: input.field === "missing_person" ? "missing_person" : "correction",
    guestSessionId: viewer.kind === "guest" ? viewer.session.id : null,
    deviceId: viewer.kind === "guest" ? (deviceId ?? viewer.session.deviceId) : null,
    senderName: input.senderName,
    senderEmail: input.senderEmail || null,
    personId: person?.id ?? null,
    field: input.field,
    currentValue: currentValueFor(person, input.field),
    proposedValue: input.proposed,
    note: input.note || null,
  });
  if (viewer.kind === "guest" && !viewer.session.nameEntered) {
    await s.updateGuestSession(viewer.session.id, { nameEntered: input.senderName });
  }
}

// ---------------------------------------------------------------------------
// Members: guards
// ---------------------------------------------------------------------------

export function requireMember(viewer: Viewer | null, role?: "owner"): Extract<Viewer, { kind: "member" }> {
  if (!viewer || viewer.kind !== "member") throw new HttpError(403, "Sign in as the Owner or an Editor");
  if (role === "owner" && viewer.role !== "owner") throw new HttpError(403, "Only the Owner can do this");
  return viewer;
}

// ---------------------------------------------------------------------------
// People editor
// ---------------------------------------------------------------------------

const opt = (max: number) => z.string().trim().max(max).nullable().optional().transform((v) => (v ? v : null));
const isoDate = z
  .string()
  .regex(/^\d{4}(-\d{2}(-\d{2})?)?$/, "Use YYYY, YYYY-MM or YYYY-MM-DD")
  .nullable()
  .optional()
  .or(z.literal(""));

export const personSchema = z.object({
  firstName: z.string().trim().min(1, "Add a first name").max(80),
  middleName: opt(80),
  lastName: opt(80),
  birthSurname: opt(80),
  nickname: opt(40),
  suffix: opt(20),
  sex: z.enum(["male", "female", "unknown"]).default("unknown"),
  birth: isoDate,
  death: isoDate,
  status: z.enum(["auto", "living", "deceased"]).default("auto"),
  birthPlace: opt(120),
  deathPlace: opt(120),
  lastKnownLocation: opt(120),
  hideAdoptedLabel: z.boolean().optional(),
  bio: opt(10000),
});
export type PersonInput = z.input<typeof personSchema>;

function dateFields(v: string | null | undefined) {
  if (!v) return { date: null, precision: null };
  if (v.length === 4) return { date: `${v}-01-01`, precision: "year" as const };
  if (v.length === 7) return { date: `${v}-01`, precision: "month" as const };
  return { date: v, precision: "day" as const };
}

function toPersonPatch(input: z.output<typeof personSchema>): Omit<Person, "id"> {
  const b = dateFields(input.birth);
  const d = dateFields(input.death);
  return {
    firstName: input.firstName,
    middleName: input.middleName,
    lastName: input.lastName,
    birthSurname: input.birthSurname,
    nickname: input.nickname,
    suffix: input.suffix,
    sex: input.sex,
    birthDate: b.date,
    birthPrecision: b.precision,
    deathDate: d.date,
    deathPrecision: d.precision,
    birthPlace: input.birthPlace,
    deathPlace: input.deathPlace,
    isLivingOverride: input.status === "auto" ? null : input.status === "living",
    lastKnownLocation: input.lastKnownLocation,
    hideAdoptedLabel: input.hideAdoptedLabel ?? false,
    bio: input.bio,
  };
}

function parsePerson(raw: unknown) {
  const r = personSchema.safeParse(raw);
  if (!r.success) {
    const issue = r.error.issues[0]!;
    throw new HttpError(400, issue.message, { field: issue.path.join(".") });
  }
  return toPersonPatch(r.data);
}

const LINK_TYPES = ["biological", "adopted", "step", "foster", "guardian", "unknown"] as const;
const PARTNER_TYPES = ["married", "partners", "engaged", "divorced", "separated", "widowed"] as const;

export const addSchema = z.object({
  person: z.unknown(),
  force: z.boolean().optional(),
  relation: z
    .object({
      kind: z.enum(["parent", "partner", "child", "sibling"]),
      of: z.string().uuid(),
      linkType: z.enum(LINK_TYPES).optional(),
      partnershipType: z.enum(PARTNER_TYPES).optional(),
      otherParentId: z.string().uuid().nullable().optional(),
      sharedParentIds: z.array(z.string().uuid()).optional(),
      alsoPartnerOf: z.string().uuid().nullable().optional(),
    })
    .optional(),
});

export function findDuplicates(people: Person[], p: Omit<Person, "id">) {
  const by = p.birthDate ? Number(p.birthDate.slice(0, 4)) : null;
  return people.filter((x) => {
    if (fold(x.firstName) !== fold(p.firstName)) return false;
    if (fold(x.lastName ?? "") !== fold(p.lastName ?? "")) return false;
    const xy = x.birthDate ? Number(x.birthDate.slice(0, 4)) : null;
    return by == null || xy == null || Math.abs(by - xy) <= 2;
  });
}

export async function addPerson(tree: Tree, viewer: Viewer | null, raw: unknown) {
  const m = requireMember(viewer);
  const body = addSchema.parse(raw);
  const data = parsePerson(body.person);
  const s = store();
  const graph = await s.getGraph(tree.id);
  const ids = new Set(graph.people.map((p) => p.id));
  const rel = body.relation;
  if (rel && !ids.has(rel.of)) throw new HttpError(404, "That person isn't in this tree");
  if (rel?.kind === "sibling") {
    const parents = graph.links.filter((l) => l.childId === rel.of).map((l) => l.parentId);
    const shared = (rel.sharedParentIds ?? []).filter((id) => parents.includes(id));
    if (!shared.length) throw new HttpError(400, "Add a parent first, then add siblings who share them");
  }
  if (!body.force) {
    const dups = findDuplicates(graph.people, data);
    if (dups.length) {
      throw new HttpError(409, "Someone with this name is already in the tree", {
        duplicates: dups.map((d) => ({ id: d.id, name: [d.firstName, d.lastName].filter(Boolean).join(" "), birthYear: d.birthDate?.slice(0, 4) ?? null })),
      });
    }
  }

  const created = await s.insertPerson(tree.id, data, m.userId);
  const links: unknown[] = [];
  if (rel) {
    const lt = (rel.linkType ?? "biological") as LinkType;
    if (rel.kind === "parent") {
      links.push(await s.addParentLink(tree.id, { parentId: created.id, childId: rel.of, type: lt }));
      if (rel.alsoPartnerOf && ids.has(rel.alsoPartnerOf)) {
        links.push(await s.addPartnership(tree.id, { a: rel.alsoPartnerOf, b: created.id, type: (rel.partnershipType ?? "married") as PartnershipType }));
      }
    } else if (rel.kind === "partner") {
      const order = graph.partnerships.filter((p) => p.a === rel.of || p.b === rel.of).length;
      links.push(await s.addPartnership(tree.id, { a: rel.of, b: created.id, type: (rel.partnershipType ?? "married") as PartnershipType, sortOrder: order }));
    } else if (rel.kind === "child") {
      links.push(await s.addParentLink(tree.id, { parentId: rel.of, childId: created.id, type: lt }));
      if (rel.otherParentId && ids.has(rel.otherParentId)) {
        links.push(await s.addParentLink(tree.id, { parentId: rel.otherParentId, childId: created.id, type: lt }));
      }
    } else if (rel.kind === "sibling") {
      for (const pid of rel.sharedParentIds ?? []) {
        links.push(await s.addParentLink(tree.id, { parentId: pid, childId: created.id, type: "biological" }));
      }
    }
  }
  await s.logActivity({ treeId: tree.id, actorUserId: m.userId, actorLabel: null, action: "create", targetTable: "people", targetId: created.id, before: null, after: { person: created, links }, changeRequestId: null });
  return created;
}

export async function updatePerson(tree: Tree, viewer: Viewer | null, personId: string, raw: unknown) {
  const m = requireMember(viewer);
  const data = parsePerson(raw);
  const s = store();
  const before = await s.getPerson(tree.id, personId);
  if (!before) throw new HttpError(404, "Person not found");
  const after = await s.updatePerson(tree.id, personId, data);
  await s.logActivity({ treeId: tree.id, actorUserId: m.userId, actorLabel: null, action: "update", targetTable: "people", targetId: personId, before, after, changeRequestId: null });
  return after;
}

export async function deletePerson(tree: Tree, viewer: Viewer | null, personId: string) {
  const m = requireMember(viewer);
  const s = store();
  const p = await s.getPerson(tree.id, personId);
  if (!p) throw new HttpError(404, "Person not found");
  const owner = await s.ownerPersonId(tree.id);
  if (owner === personId) throw new HttpError(400, "The Owner's own card can't be removed");
  await s.setPersonDeleted(tree.id, personId, true);
  return s.logActivity({ treeId: tree.id, actorUserId: m.userId, actorLabel: null, action: "delete", targetTable: "people", targetId: personId, before: p, after: null, changeRequestId: null });
}

export const relationshipOpSchema = z.discriminatedUnion("op", [
  z.object({ op: z.literal("link_type"), linkId: z.string().uuid(), type: z.enum(LINK_TYPES) }),
  z.object({ op: z.literal("link_remove"), linkId: z.string().uuid() }),
  z.object({ op: z.literal("link_add"), parentId: z.string().uuid(), childId: z.string().uuid(), type: z.enum(LINK_TYPES) }),
  z.object({ op: z.literal("partner_type"), partnershipId: z.string().uuid(), type: z.enum(PARTNER_TYPES) }),
  z.object({ op: z.literal("partner_remove"), partnershipId: z.string().uuid() }),
  z.object({ op: z.literal("partner_add"), a: z.string().uuid(), b: z.string().uuid(), type: z.enum(PARTNER_TYPES) }),
]);

function createsCycle(links: { parentId: string; childId: string }[], parentId: string, childId: string) {
  // Adding parent→child is a cycle if parent is already a descendant of child.
  const kids = new Map<string, string[]>();
  for (const l of links) kids.set(l.parentId, [...(kids.get(l.parentId) ?? []), l.childId]);
  const stack = [childId];
  const seen = new Set<string>();
  while (stack.length) {
    const cur = stack.pop()!;
    if (cur === parentId) return true;
    if (seen.has(cur)) continue;
    seen.add(cur);
    stack.push(...(kids.get(cur) ?? []));
  }
  return false;
}

export async function changeRelationship(tree: Tree, viewer: Viewer | null, raw: unknown) {
  const m = requireMember(viewer);
  const op = relationshipOpSchema.parse(raw);
  const s = store();
  const graph = await s.getGraph(tree.id);
  const ids = new Set(graph.people.map((p) => p.id));
  const log = (action: string, before: unknown, after: unknown, targetTable: string, targetId: string | null) =>
    s.logActivity({ treeId: tree.id, actorUserId: m.userId, actorLabel: null, action, targetTable, targetId, before, after, changeRequestId: null });

  switch (op.op) {
    case "link_type": {
      const l = graph.links.find((x) => x.id === op.linkId);
      if (!l) throw new HttpError(404, "Link not found");
      await s.updateParentLink(tree.id, l.id, { type: op.type });
      return log("update", l, { ...l, type: op.type }, "parent_child", l.id);
    }
    case "link_remove": {
      const l = graph.links.find((x) => x.id === op.linkId);
      if (!l) throw new HttpError(404, "Link not found");
      await s.removeParentLink(tree.id, l.id);
      return log("delete", l, null, "parent_child", l.id);
    }
    case "link_add": {
      if (!ids.has(op.parentId) || !ids.has(op.childId) || op.parentId === op.childId) throw new HttpError(400, "Pick two different people from this tree");
      if (createsCycle(graph.links, op.parentId, op.childId)) throw new HttpError(400, "That would make someone their own ancestor");
      const l = await s.addParentLink(tree.id, { parentId: op.parentId, childId: op.childId, type: op.type });
      return log("create", null, l, "parent_child", l.id);
    }
    case "partner_type": {
      const p = graph.partnerships.find((x) => x.id === op.partnershipId);
      if (!p) throw new HttpError(404, "Partnership not found");
      await s.updatePartnership(tree.id, p.id, { type: op.type });
      return log("update", p, { ...p, type: op.type }, "partnerships", p.id);
    }
    case "partner_remove": {
      const p = graph.partnerships.find((x) => x.id === op.partnershipId);
      if (!p) throw new HttpError(404, "Partnership not found");
      await s.removePartnership(tree.id, p.id);
      return log("delete", p, null, "partnerships", p.id);
    }
    case "partner_add": {
      if (!ids.has(op.a) || !ids.has(op.b) || op.a === op.b) throw new HttpError(400, "Pick two different people from this tree");
      if (graph.partnerships.some((p) => (p.a === op.a && p.b === op.b) || (p.a === op.b && p.b === op.a))) throw new HttpError(400, "They're already partners");
      const p = await s.addPartnership(tree.id, { a: op.a, b: op.b, type: op.type });
      return log("create", null, p, "partnerships", p.id);
    }
  }
}

// ---------------------------------------------------------------------------
// Review list
// ---------------------------------------------------------------------------

export async function listReview(tree: Tree, viewer: Viewer | null) {
  requireMember(viewer);
  const s = store();
  const [all, graph] = await Promise.all([s.listChangeRequests(tree.id), s.getGraph(tree.id)]);
  const names = new Map(graph.people.map((p) => [p.id, [p.firstName, p.lastName].filter(Boolean).join(" ")]));
  const shape = (c: ChangeRequestRow) => ({
    id: c.id,
    kind: c.kind,
    personId: c.personId,
    personName: c.personId ? (names.get(c.personId) ?? "Removed person") : null,
    field: c.field,
    fieldLabel: c.field ? (CORRECTION_FIELDS[c.field as CorrectionField] ?? c.field) : null,
    currentValue: c.currentValue,
    proposedValue: c.proposedValue,
    note: c.note,
    senderName: c.senderName,
    senderEmail: c.senderEmail,
    status: c.status,
    reviewNote: c.reviewNote,
    createdAt: c.createdAt,
    reviewedAt: c.reviewedAt,
    autoApply: ["birth_year", "living", "last_known_location", "name", "sex"].includes(c.field ?? ""),
  });
  return {
    pending: all.filter((c) => c.status === "pending").map(shape),
    decided: all.filter((c) => c.status !== "pending").slice(0, 50).map(shape),
  };
}

/** Turn an approved correction into a person patch. Returns null when the
 *  change can't be applied automatically (the owner edits the tree instead). */
export function correctionPatch(field: string | null, value: unknown, person: Person): Partial<Person> | null {
  const text = typeof value === "string" ? value.trim() : value;
  switch (field) {
    case "birth_year": {
      const m = String(text).match(/\b(1[5-9]\d\d|20\d\d)\b/);
      if (!m) throw new HttpError(400, "Couldn't find a year (YYYY) in that value. Use Edit then approve.");
      const y = m[1]!;
      if (person.birthDate?.startsWith(y)) return {};
      return { birthDate: `${y}-01-01`, birthPrecision: "year" };
    }
    case "living": {
      const v = fold(String(text));
      if (/^(living|alive|yes|vivo|viva)/.test(v)) return { isLivingOverride: true, deathDate: null, deathPrecision: null };
      if (/^(deceased|dead|died|passed|no|fallecid)/.test(v)) return { isLivingOverride: false };
      throw new HttpError(400, "Say Living or Deceased. Use Edit then approve.");
    }
    case "sex": {
      const v = fold(String(text));
      const sex = /^(m|male|man|boy|hombre)/.test(v) ? "male" : /^(f|female|woman|girl|mujer)/.test(v) ? "female" : /^(u|unknown)/.test(v) ? "unknown" : null;
      if (!sex) throw new HttpError(400, "Say Male, Female or Unknown. Use Edit then approve.");
      return { sex };
    }
    case "last_known_location":
      return { lastKnownLocation: String(text) || null };
    case "name": {
      if (text && typeof text === "object") {
        const n = text as Record<string, string | null>;
        if (!n.firstName?.trim()) throw new HttpError(400, "Add a first name");
        return { firstName: n.firstName.trim(), middleName: n.middleName?.trim() || null, lastName: n.lastName?.trim() || null, nickname: n.nickname?.trim() || null };
      }
      const nick = String(text).match(/"([^"]+)"/)?.[1] ?? null;
      const parts = String(text).replace(/"[^"]*"/g, "").trim().split(/\s+/).filter(Boolean);
      if (!parts.length) throw new HttpError(400, "Add a name");
      return {
        firstName: parts[0]!,
        middleName: parts.length > 2 ? parts.slice(1, -1).join(" ") : null,
        lastName: parts.length > 1 ? parts.at(-1)! : (person.lastName ?? null),
        nickname: nick ?? person.nickname ?? null,
      };
    }
    default:
      return null;
  }
}

export async function reviewChange(
  tree: Tree,
  viewer: Viewer | null,
  raw: unknown,
) {
  const m = requireMember(viewer);
  const body = z
    .object({ id: z.string().uuid(), action: z.enum(["approve", "decline"]), value: z.unknown().optional(), note: z.string().trim().max(500).optional() })
    .parse(raw);
  const s = store();
  const c = await s.getChangeRequest(tree.id, body.id);
  if (!c) throw new HttpError(404, "Correction not found");
  if (c.status !== "pending") throw new HttpError(409, "This correction was already reviewed");
  const reviewed = { reviewedBy: m.userId.startsWith("local-") ? null : m.userId, reviewedAt: new Date().toISOString(), reviewNote: body.note || null };

  if (body.action === "decline") {
    await s.updateChangeRequest(tree.id, c.id, { status: "declined", ...reviewed });
    await s.logActivity({ treeId: tree.id, actorUserId: reviewed.reviewedBy, actorLabel: c.senderName, action: "decline", targetTable: "change_requests", targetId: c.id, before: null, after: { note: body.note ?? null }, changeRequestId: c.id });
    return { status: "declined" };
  }

  const edited = body.value !== undefined && JSON.stringify(body.value) !== JSON.stringify(c.proposedValue);
  const value = body.value !== undefined ? body.value : c.proposedValue;
  let activity: ActivityRow | null = null;
  if (c.personId) {
    const person = await s.getPerson(tree.id, c.personId);
    if (!person) throw new HttpError(404, "That person was removed from the tree");
    const patch = correctionPatch(c.field, value, person);
    if (patch && Object.keys(patch).length) {
      const before: Partial<Person> = {};
      for (const k of Object.keys(patch) as (keyof Person)[]) (before as Record<string, unknown>)[k] = person[k] ?? null;
      await s.updatePerson(tree.id, person.id, patch);
      activity = await s.logActivity({ treeId: tree.id, actorUserId: reviewed.reviewedBy, actorLabel: c.senderName, action: "approve", targetTable: "people", targetId: person.id, before, after: patch, changeRequestId: c.id });
    }
  }
  if (!activity) {
    activity = await s.logActivity({ treeId: tree.id, actorUserId: reviewed.reviewedBy, actorLabel: c.senderName, action: "approve", targetTable: "change_requests", targetId: c.id, before: null, after: { value }, changeRequestId: c.id });
  }
  await s.updateChangeRequest(tree.id, c.id, { status: edited ? "edited" : "approved", proposedValue: c.proposedValue, ...reviewed });
  // Other pending corrections to the same field of the same person are superseded.
  if (c.personId && c.field) {
    for (const o of await s.listChangeRequests(tree.id, "pending")) {
      if (o.id !== c.id && o.personId === c.personId && o.field === c.field) {
        await s.updateChangeRequest(tree.id, o.id, { status: "superseded", ...reviewed, reviewNote: "Superseded by another approved correction" });
      }
    }
  }
  return { status: edited ? "edited" : "approved", activityId: activity.id };
}

// ---------------------------------------------------------------------------
// Activity log + undo
// ---------------------------------------------------------------------------

export async function listActivity(tree: Tree, viewer: Viewer | null) {
  requireMember(viewer);
  const s = store();
  const [rows, graph, deleted] = await Promise.all([s.listActivity(tree.id, 100), s.getGraph(tree.id), s.listDeletedPeople(tree.id)]);
  const names = new Map([...graph.people, ...deleted].map((p) => [p.id, [p.firstName, p.lastName].filter(Boolean).join(" ")]));
  return rows.map((r) => ({
    id: r.id,
    action: r.action,
    targetTable: r.targetTable,
    targetName: r.targetTable === "people" && r.targetId ? (names.get(r.targetId) ?? null) : null,
    actorLabel: r.actorLabel,
    createdAt: r.createdAt,
    fields: r.action === "update" || r.action === "approve" ? changedKeys(r.before, r.after) : [],
    undoable: ["create", "update", "delete", "approve"].includes(r.action) && ["people", "parent_child", "partnerships"].includes(r.targetTable),
  }));
}

function changedKeys(before: unknown, after: unknown) {
  if (!before || !after || typeof before !== "object" || typeof after !== "object") return [];
  const b = before as Record<string, unknown>;
  const a = after as Record<string, unknown>;
  return Object.keys(a).filter((k) => k !== "id" && JSON.stringify(a[k] ?? null) !== JSON.stringify(b[k] ?? null));
}

export async function undoActivity(tree: Tree, viewer: Viewer | null, id: number) {
  const m = requireMember(viewer);
  const s = store();
  const a = await s.getActivity(tree.id, id);
  if (!a || !a.targetId) throw new HttpError(404, "Nothing to undo");
  const log = (action: string, before: unknown, after: unknown) =>
    s.logActivity({ treeId: tree.id, actorUserId: m.userId, actorLabel: `Undo #${a.id}`, action, targetTable: a.targetTable, targetId: a.targetId, before, after, changeRequestId: a.changeRequestId });

  if (a.targetTable === "people") {
    if (a.action === "delete") {
      await s.setPersonDeleted(tree.id, a.targetId, false);
      return log("restore", null, a.before);
    }
    if (a.action === "create") {
      await s.setPersonDeleted(tree.id, a.targetId, true);
      return log("delete", (a.after as { person: Person }).person, null);
    }
    if (a.action === "update" || a.action === "approve") {
      const current = await s.getPerson(tree.id, a.targetId);
      if (!current) throw new HttpError(404, "That person was removed");
      const after = a.after as Record<string, unknown>;
      const before = a.before as Record<string, unknown>;
      const keys = changedKeys(before, after);
      const drifted = keys.filter((k) => JSON.stringify((current as unknown as Record<string, unknown>)[k] ?? null) !== JSON.stringify(after[k] ?? null));
      if (drifted.length) throw new HttpError(409, "This was changed again since. Edit the person instead.");
      const patch: Record<string, unknown> = {};
      for (const k of keys) patch[k] = before[k] ?? null;
      await s.updatePerson(tree.id, a.targetId, patch as Partial<Person>);
      return log("update", after, patch);
    }
  }
  if (a.targetTable === "parent_child") {
    const graph = await s.getGraph(tree.id);
    if (a.action === "create") {
      await s.removeParentLink(tree.id, a.targetId);
      return log("delete", a.after, null);
    }
    if (a.action === "delete") {
      const l = a.before as { parentId: string; childId: string; type: LinkType };
      if (graph.links.some((x) => x.parentId === l.parentId && x.childId === l.childId)) throw new HttpError(409, "That link already exists");
      await s.addParentLink(tree.id, { parentId: l.parentId, childId: l.childId, type: l.type });
      return log("create", null, l);
    }
    if (a.action === "update") {
      await s.updateParentLink(tree.id, a.targetId, { type: (a.before as { type: LinkType }).type });
      return log("update", a.after, a.before);
    }
  }
  if (a.targetTable === "partnerships") {
    if (a.action === "create") {
      await s.removePartnership(tree.id, a.targetId);
      return log("delete", a.after, null);
    }
    if (a.action === "delete") {
      const p = a.before as { a: string; b: string; type: PartnershipType; sortOrder?: number };
      await s.addPartnership(tree.id, { a: p.a, b: p.b, type: p.type, sortOrder: p.sortOrder ?? 0 });
      return log("create", null, p);
    }
    if (a.action === "update") {
      await s.updatePartnership(tree.id, a.targetId, { type: (a.before as { type: PartnershipType }).type });
      return log("update", a.after, a.before);
    }
  }
  throw new HttpError(400, "This change can't be undone");
}

// ---------------------------------------------------------------------------
// Settings: Family Code, session length, tree name, root, editors
// ---------------------------------------------------------------------------

export async function getSettings(tree: Tree, viewer: Viewer | null) {
  const m = requireMember(viewer);
  const s = store();
  const [code, members, invites, graph] = await Promise.all([s.getAccessCode(tree.id), s.listMembers(tree.id), m.role === "owner" ? s.listInvites(tree.id) : [], s.getGraph(tree.id)]);
  let familyCode: string | null = null;
  if (code) {
    try {
      familyCode = formatCode(decryptCode(code.codeEncrypted));
    } catch {
      familyCode = null; // key changed: owner should rotate
    }
  }
  const names = new Map(graph.people.map((p) => [p.id, [p.firstName, p.lastName].filter(Boolean).join(" ")]));
  return {
    role: m.role,
    tree: { name: tree.name, rootMode: tree.rootMode, rootPersonA: tree.rootPersonA ?? null, rootPersonB: tree.rootPersonB ?? null },
    people: graph.people.map((p) => ({ id: p.id, name: names.get(p.id)! })).sort((a, b) => a.name.localeCompare(b.name)),
    familyCode,
    hasCode: !!code,
    codeUnreadable: !!code && !familyCode,
    sessionDays: code?.sessionDays ?? 30,
    rotatedAt: code?.rotatedAt ?? code?.createdAt ?? null,
    members: members.map((x) => ({ role: x.role, email: x.email ?? null, person: x.linkedPersonId ? (names.get(x.linkedPersonId) ?? null) : null })),
    invites: invites.map((i) => ({ id: i.id, email: i.email, person: i.personId ? (names.get(i.personId) ?? null) : null, expiresAt: i.expiresAt, acceptedAt: i.acceptedAt, revokedAt: i.revokedAt })),
    preview: config.isPreview(),
  };
}

export const settingsSchema = z.discriminatedUnion("op", [
  z.object({ op: z.literal("rotate") }),
  z.object({ op: z.literal("session_days"), days: z.union([z.literal(0), z.literal(1), z.literal(7), z.literal(30), z.literal(90)]) }),
  z.object({ op: z.literal("rename"), name: z.string().trim().min(1).max(80) }),
  z.object({ op: z.literal("root"), mode: z.enum(["auto", "manual"]), a: z.string().uuid().nullable().optional(), b: z.string().uuid().nullable().optional() }),
]);

export async function changeSettings(tree: Tree, viewer: Viewer | null, raw: unknown) {
  const m = requireMember(viewer, "owner");
  const op = settingsSchema.parse(raw);
  const s = store();
  const log = (action: string, before: unknown, after: unknown, table: string) =>
    s.logActivity({ treeId: tree.id, actorUserId: m.userId.startsWith("local-") ? null : m.userId, actorLabel: null, action, targetTable: table, targetId: tree.id, before, after, changeRequestId: null });
  switch (op.op) {
    case "rotate": {
      const code = normalizeCode(generateFamilyCode());
      await s.rotateAccessCode(tree.id, encryptCode(code), codeLookup(code));
      await log("code_rotate", null, null, "access_codes");
      return { familyCode: formatCode(code) };
    }
    case "session_days":
      await s.setSessionDays(tree.id, op.days);
      return {};
    case "rename":
      await s.updateTree(tree.id, { name: op.name });
      await log("update", { name: tree.name }, { name: op.name }, "trees");
      return {};
    case "root": {
      if (op.mode === "manual" && !op.a) throw new HttpError(400, "Pick at least one Root person");
      await s.updateTree(tree.id, { rootMode: op.mode, rootPersonA: op.a ?? tree.rootPersonA ?? null, rootPersonB: op.b ?? null });
      await log("update", { rootMode: tree.rootMode }, { rootMode: op.mode, a: op.a, b: op.b }, "trees");
      return {};
    }
  }
}

export async function createInvite(tree: Tree, viewer: Viewer | null, raw: unknown, origin: string) {
  const m = requireMember(viewer, "owner");
  const body = z.object({ email: z.string().trim().toLowerCase().email("That email doesn't look right"), personId: z.string().uuid().nullable().optional() }).parse(raw);
  if (config.isPreview()) throw new HttpError(400, "Invites need the real database. In the preview, sign in as Selena (Editor) instead.");
  const token = randomToken();
  const invite = await store().createInvite({
    treeId: tree.id,
    email: body.email,
    personId: body.personId ?? null,
    tokenHash: sha256Hex(token),
    expiresAt: new Date(Date.now() + 14 * 86400_000).toISOString(),
    createdBy: m.userId,
  });
  const link = `${origin}/invite/${token}`;
  // Supabase sends the email and creates the account (sign-in is invite-only).
  const { serviceClient } = await import("./store/supabase");
  const res = await serviceClient().auth.admin.inviteUserByEmail(body.email, { redirectTo: `${origin}/auth/callback?next=${encodeURIComponent(`/invite/${token}`)}` });
  const emailed = !res.error;
  return { id: invite.id, link, emailed, emailError: res.error?.message ?? null };
}

export async function acceptInvite(token: string, user: { id: string; email: string | null }) {
  const s = store();
  const inv = await s.findInviteByTokenHash(sha256Hex(token));
  if (!inv || inv.revokedAt) throw new HttpError(404, "This invite isn't valid. Ask the Owner for a new one.");
  if (inv.acceptedAt) throw new HttpError(409, "This invite was already used.");
  if (new Date(inv.expiresAt) < new Date()) throw new HttpError(410, "This invite expired. Ask the Owner for a new one.");
  if ((user.email ?? "").toLowerCase() !== inv.email.toLowerCase()) throw new HttpError(403, `This invite is for ${inv.email}. Sign in with that email.`);
  await s.addMember({ treeId: inv.treeId, userId: user.id, role: "editor", linkedPersonId: inv.personId });
  await s.markInvite(inv.id, { acceptedAt: new Date().toISOString() });
  const trees = await s.listTrees();
  return trees.find((t) => t.id === inv.treeId)!;
}

/** Owner/Editor view of a minor-status check, used by tests and the UI. */
export function minorIds(people: Person[]) {
  return new Set(people.filter((p) => isMinor(p)).map((p) => p.id));
}

export { FamilyGraph };

/** Preview mode only: the tree's current Family Code, for the home page and Gate hint. */
export async function previewFamilyCode(treeId: string): Promise<string | null> {
  if (!config.isPreview()) return null;
  const code = await store().getAccessCode(treeId);
  if (!code) return null;
  try {
    return formatCode(decryptCode(code.codeEncrypted));
  } catch {
    return null;
  }
}
