import "server-only";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { MemberRole, ParentLink, Partnership, Person, Tree, TreeGraph } from "@/lib/types";
import { ALVAREZ_TREE_ID, RODRIGUEZ, RODRIGUEZ_TREE_ID, alvarezGraph, rodriguezGraph } from "@/lib/fixtures";
import { config } from "../config";
import { codeLookup, encryptCode, normalizeCode } from "../crypto";
import type {
  AccessCodeRow,
  ActivityRow,
  ChangeRequestRow,
  GuestSessionRow,
  InviteRow,
  MemberRow,
  NewPerson,
  Store,
} from "./types";

type StoredPerson = Person & { treeId: string; deletedAt: string | null; createdBy: string | null };

interface DB {
  version: 1;
  trees: Tree[];
  people: StoredPerson[];
  links: (ParentLink & { treeId: string })[];
  partnerships: (Partnership & { treeId: string })[];
  members: MemberRow[];
  invites: InviteRow[];
  codes: AccessCodeRow[];
  guestSessions: GuestSessionRow[];
  gateAttempts: { treeId: string; deviceId: string; ip: string | null; succeeded: boolean; createdAt: string }[];
  changes: ChangeRequestRow[];
  activity: ActivityRow[];
}

/** Local preview users (the sign-in page lists these in preview mode only). */
export const LOCAL_USERS = [
  { id: "local-david", label: "David Rodriguez", detail: "Owner · Rodriguez Family", email: "david@preview.local" },
  { id: "local-selena", label: "Selena Dominguez", detail: "Editor · Rodriguez Family", email: "selena@preview.local" },
  { id: "local-daniel", label: "Daniel Alvarez", detail: "Owner · Alvarez Demo Family", email: "daniel@preview.local" },
];

/** Family Codes for the preview trees (shown on the preview home page). */
export const LOCAL_CODES: Record<string, string> = {
  "rodriguez-preview": "ROD-2026",
  "alvarez-demo": "DEMO-2026",
};

const now = () => new Date().toISOString();

function seed(): DB {
  const t = now();
  const db: DB = {
    version: 1,
    trees: [
      { id: RODRIGUEZ_TREE_ID, slug: "rodriguez-preview", name: "Rodriguez Family", rootMode: "auto", rootPersonA: RODRIGUEZ.david, defaultView: "family" },
      { id: ALVAREZ_TREE_ID, slug: "alvarez-demo", name: "Alvarez Demo Family", rootMode: "auto", defaultView: "family" },
    ],
    people: [],
    links: [],
    partnerships: [],
    members: [],
    invites: [],
    codes: [],
    guestSessions: [],
    gateAttempts: [],
    changes: [],
    activity: [],
  };
  const add = (treeId: string, g: TreeGraph) => {
    db.people.push(...g.people.map((p) => ({ ...p, treeId, deletedAt: null, createdBy: null })));
    db.links.push(...g.links.map((l) => ({ ...l, treeId, isPrimary: true })));
    db.partnerships.push(...g.partnerships.map((p) => ({ ...p, treeId })));
  };
  add(RODRIGUEZ_TREE_ID, rodriguezGraph());
  const alv = alvarezGraph();
  add(ALVAREZ_TREE_ID, alv.graph);
  db.members.push(
    { treeId: RODRIGUEZ_TREE_ID, userId: "local-david", role: "owner", linkedPersonId: RODRIGUEZ.david, email: "david@preview.local" },
    { treeId: RODRIGUEZ_TREE_ID, userId: "local-selena", role: "editor", linkedPersonId: RODRIGUEZ.selena, email: "selena@preview.local" },
    { treeId: ALVAREZ_TREE_ID, userId: "local-daniel", role: "owner", linkedPersonId: alv.ids.daniel!, email: "daniel@preview.local" },
  );
  for (const tree of db.trees) {
    const code = normalizeCode(LOCAL_CODES[tree.slug]!);
    db.codes.push({ id: randomUUID(), treeId: tree.id, codeEncrypted: encryptCode(code), codeLookup: codeLookup(code), sessionDays: 30, rotatedAt: null, createdAt: t });
  }
  return db;
}

function dbPath() {
  const configured = config.localDbPath();
  if (configured) return configured;
  // Vercel's filesystem is read-only except /tmp (data resets on cold start).
  if (process.env.VERCEL) return "/tmp/descentforge-local-db.json";
  return path.join(process.cwd(), ".data", "local-db.json");
}

const g = globalThis as unknown as { __dfLocalDb?: DB };

function load(): DB {
  if (g.__dfLocalDb) return g.__dfLocalDb;
  const file = dbPath();
  let db: DB | null = null;
  try {
    db = JSON.parse(fs.readFileSync(file, "utf8")) as DB;
  } catch {
    db = null;
  }
  if (!db || db.version !== 1) {
    db = seed();
    persist(db);
  }
  g.__dfLocalDb = db;
  return db;
}

function persist(db: DB) {
  try {
    const file = dbPath();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(db, null, 1));
  } catch {
    // Read-only filesystem: keep working in memory.
  }
}

/** Test helper: start from a fresh seed. */
export function resetLocalDb() {
  g.__dfLocalDb = seed();
  persist(g.__dfLocalDb);
}

const strip = ({ treeId: _t, deletedAt: _d, createdBy: _c, ...p }: StoredPerson): Person => p;
const clone = <T>(v: T): T => (v === undefined ? v : structuredClone(v));

export class LocalStore implements Store {
  private get db() {
    return load();
  }
  private save() {
    persist(this.db);
  }

  async listTrees() {
    return clone(this.db.trees);
  }
  async getTreeBySlug(slug: string) {
    return clone(this.db.trees.find((t) => t.slug === slug) ?? null);
  }
  async updateTree(treeId: string, patch: Partial<Tree>) {
    const t = this.db.trees.find((x) => x.id === treeId);
    if (t) Object.assign(t, patch);
    this.save();
  }

  async getGraph(treeId: string): Promise<TreeGraph> {
    const live = new Set(this.db.people.filter((p) => p.treeId === treeId && !p.deletedAt).map((p) => p.id));
    return clone({
      people: this.db.people.filter((p) => live.has(p.id)).map(strip),
      links: this.db.links
        .filter((l) => l.treeId === treeId && live.has(l.parentId) && live.has(l.childId))
        .map(({ treeId: _t, ...l }) => l),
      partnerships: this.db.partnerships
        .filter((p) => p.treeId === treeId && live.has(p.a) && live.has(p.b))
        .map(({ treeId: _t, ...p }) => p),
    });
  }
  async getPerson(treeId: string, personId: string, opts: { includeDeleted?: boolean } = {}) {
    const p = this.db.people.find((x) => x.id === personId && x.treeId === treeId && (opts.includeDeleted || !x.deletedAt));
    return p ? clone(strip(p)) : null;
  }
  async listDeletedPeople(treeId: string) {
    return clone(this.db.people.filter((p) => p.treeId === treeId && p.deletedAt).map(strip));
  }
  async insertPerson(treeId: string, p: NewPerson, createdBy: string | null) {
    const row: StoredPerson = { ...p, id: p.id ?? randomUUID(), treeId, deletedAt: null, createdBy };
    this.db.people.push(row);
    this.save();
    return clone(strip(row));
  }
  async updatePerson(treeId: string, personId: string, patch: Partial<Person>) {
    const p = this.db.people.find((x) => x.id === personId && x.treeId === treeId);
    if (!p) throw new Error("Person not found");
    const { id: _id, ...rest } = patch;
    Object.assign(p, rest);
    this.save();
    return clone(strip(p));
  }
  async setPersonDeleted(treeId: string, personId: string, deleted: boolean) {
    const p = this.db.people.find((x) => x.id === personId && x.treeId === treeId);
    if (p) p.deletedAt = deleted ? now() : null;
    this.save();
  }

  async addParentLink(treeId: string, link: Omit<ParentLink, "id">) {
    const existing = this.db.links.find((l) => l.parentId === link.parentId && l.childId === link.childId);
    if (existing) throw new Error("That parent link already exists");
    const row = { ...link, id: randomUUID(), treeId };
    this.db.links.push(row);
    this.save();
    const { treeId: _t, ...out } = row;
    return out;
  }
  async updateParentLink(treeId: string, linkId: string, patch: Partial<Pick<ParentLink, "type">>) {
    const l = this.db.links.find((x) => x.id === linkId && x.treeId === treeId);
    if (l) Object.assign(l, patch);
    this.save();
  }
  async removeParentLink(treeId: string, linkId: string) {
    this.db.links = this.db.links.filter((l) => !(l.id === linkId && l.treeId === treeId));
    this.save();
  }
  async addPartnership(treeId: string, pt: Omit<Partnership, "id">) {
    const row = { ...pt, id: randomUUID(), treeId };
    this.db.partnerships.push(row);
    this.save();
    const { treeId: _t, ...out } = row;
    return out;
  }
  async updatePartnership(treeId: string, id: string, patch: Partial<Partnership>) {
    const p = this.db.partnerships.find((x) => x.id === id && x.treeId === treeId);
    if (p) Object.assign(p, patch);
    this.save();
  }
  async removePartnership(treeId: string, id: string) {
    this.db.partnerships = this.db.partnerships.filter((p) => !(p.id === id && p.treeId === treeId));
    this.save();
  }

  async getMember(treeId: string, userId: string) {
    return clone(this.db.members.find((m) => m.treeId === treeId && m.userId === userId) ?? null);
  }
  async listMembers(treeId: string) {
    return clone(this.db.members.filter((m) => m.treeId === treeId));
  }
  async memberTrees(userId: string) {
    return this.db.members
      .filter((m) => m.userId === userId)
      .map((m) => ({ tree: clone(this.db.trees.find((t) => t.id === m.treeId)!), role: m.role as MemberRole }))
      .filter((x) => x.tree);
  }
  async addMember(m: MemberRow) {
    if (!this.db.members.some((x) => x.treeId === m.treeId && x.userId === m.userId)) this.db.members.push(m);
    this.save();
  }
  async ownerPersonId(treeId: string) {
    return this.db.members.find((m) => m.treeId === treeId && m.role === "owner")?.linkedPersonId ?? null;
  }

  async createInvite({ createdBy: _c, ...i }: Omit<InviteRow, "id" | "createdAt" | "acceptedAt" | "revokedAt"> & { createdBy: string }) {
    const row: InviteRow = { ...i, id: randomUUID(), createdAt: now(), acceptedAt: null, revokedAt: null };
    this.db.invites.push(row);
    this.save();
    return clone(row);
  }
  async findInviteByTokenHash(hash: string) {
    return clone(this.db.invites.find((i) => i.tokenHash === hash) ?? null);
  }
  async listInvites(treeId: string) {
    return clone(this.db.invites.filter((i) => i.treeId === treeId));
  }
  async markInvite(id: string, patch: { acceptedAt?: string; revokedAt?: string }) {
    const i = this.db.invites.find((x) => x.id === id);
    if (i) Object.assign(i, patch);
    this.save();
  }

  async getAccessCode(treeId: string) {
    return clone(this.db.codes.find((c) => c.treeId === treeId) ?? null);
  }
  async rotateAccessCode(treeId: string, codeEncrypted: string, lookup: string) {
    const t = now();
    let c = this.db.codes.find((x) => x.treeId === treeId);
    if (c) {
      Object.assign(c, { codeEncrypted, codeLookup: lookup, rotatedAt: t });
    } else {
      c = { id: randomUUID(), treeId, codeEncrypted, codeLookup: lookup, sessionDays: 30, rotatedAt: null, createdAt: t };
      this.db.codes.push(c);
    }
    for (const s of this.db.guestSessions) if (s.treeId === treeId && !s.revokedAt) s.revokedAt = t;
    this.save();
    return clone(c);
  }
  async setSessionDays(treeId: string, days: number) {
    const c = this.db.codes.find((x) => x.treeId === treeId);
    if (c) c.sessionDays = days;
    this.save();
  }

  async countGateFailures(treeId: string, since: string, by: { deviceId: string; ip: string | null }) {
    const recent = this.db.gateAttempts.filter((a) => a.treeId === treeId && !a.succeeded && a.createdAt >= since);
    return {
      device: recent.filter((a) => a.deviceId === by.deviceId).length,
      ip: by.ip ? recent.filter((a) => a.ip === by.ip).length : 0,
    };
  }
  async recordGateAttempt(a: { treeId: string; deviceId: string; ip: string | null; succeeded: boolean }) {
    this.db.gateAttempts.push({ ...a, createdAt: now() });
    // Keep the preview file small.
    if (this.db.gateAttempts.length > 2000) this.db.gateAttempts.splice(0, 1000);
    this.save();
  }

  async createGuestSession(s: Omit<GuestSessionRow, "id" | "createdAt" | "revokedAt" | "selfPersonId" | "askedWhoAreYou">) {
    const row: GuestSessionRow = { ...s, id: randomUUID(), createdAt: now(), revokedAt: null, selfPersonId: null, askedWhoAreYou: false };
    this.db.guestSessions.push(row);
    this.save();
    return clone(row);
  }
  async findGuestSession(tokenHash: string) {
    return clone(this.db.guestSessions.find((s) => s.tokenHash === tokenHash) ?? null);
  }
  async updateGuestSession(id: string, patch: Partial<GuestSessionRow>) {
    const s = this.db.guestSessions.find((x) => x.id === id);
    if (s) Object.assign(s, patch);
    this.save();
  }

  async createChangeRequest(r: Omit<ChangeRequestRow, "id" | "createdAt" | "status" | "reviewedBy" | "reviewedAt" | "reviewNote">) {
    const row: ChangeRequestRow = { ...r, id: randomUUID(), createdAt: now(), status: "pending", reviewedBy: null, reviewedAt: null, reviewNote: null };
    this.db.changes.push(row);
    this.save();
    return clone(row);
  }
  async countChangeRequestsByDevice(treeId: string, deviceId: string, since: string) {
    return this.db.changes.filter((c) => c.treeId === treeId && c.deviceId === deviceId && c.createdAt >= since).length;
  }
  async listChangeRequests(treeId: string, status?: ChangeRequestRow["status"]) {
    return clone(
      this.db.changes
        .filter((c) => c.treeId === treeId && (!status || c.status === status))
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    );
  }
  async getChangeRequest(treeId: string, id: string) {
    return clone(this.db.changes.find((c) => c.treeId === treeId && c.id === id) ?? null);
  }
  async updateChangeRequest(treeId: string, id: string, patch: Partial<ChangeRequestRow>) {
    const c = this.db.changes.find((x) => x.treeId === treeId && x.id === id);
    if (c) Object.assign(c, patch);
    this.save();
  }

  async logActivity(a: Omit<ActivityRow, "id" | "createdAt">) {
    const row: ActivityRow = { ...a, id: (this.db.activity.at(-1)?.id ?? 0) + 1, createdAt: now() };
    this.db.activity.push(row);
    this.save();
    return clone(row);
  }
  async listActivity(treeId: string, limit = 100) {
    return clone(this.db.activity.filter((a) => a.treeId === treeId).slice(-limit).reverse());
  }
  async getActivity(treeId: string, id: number) {
    return clone(this.db.activity.find((a) => a.treeId === treeId && a.id === id) ?? null);
  }
}
