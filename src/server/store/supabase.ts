import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { MemberRole, ParentLink, Partnership, Person, Tree, TreeGraph } from "@/lib/types";
import { config } from "../config";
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

// Service-role client: bypasses RLS, so every caller must have done the
// member/guest check first. Never import this from client code.

type Row = Record<string, unknown>;

const PERSON_COLS: [keyof Person, string][] = [
  ["id", "id"],
  ["firstName", "first_name"],
  ["middleName", "middle_name"],
  ["lastName", "last_name"],
  ["birthSurname", "birth_surname"],
  ["nickname", "nickname"],
  ["suffix", "suffix"],
  ["sex", "sex"],
  ["birthDate", "birth_date"],
  ["birthPrecision", "birth_precision"],
  ["birthPlace", "birth_place"],
  ["deathDate", "death_date"],
  ["deathPrecision", "death_precision"],
  ["deathPlace", "death_place"],
  ["isLivingOverride", "is_living_override"],
  ["lastKnownLocation", "last_known_location"],
  ["hideAdoptedLabel", "hide_adopted_label"],
  ["bio", "bio"],
  ["profilePhotoPath", "profile_photo_path"],
];
const PERSON_SELECT = PERSON_COLS.map(([, c]) => c).join(",");

function toPerson(r: Row): Person {
  const p: Row = {};
  for (const [k, c] of PERSON_COLS) p[k] = r[c] ?? null;
  p.hideAdoptedLabel = !!r.hide_adopted_label;
  return p as unknown as Person;
}

function fromPerson(p: Partial<Person>): Row {
  const r: Row = {};
  for (const [k, c] of PERSON_COLS) if (k in p && k !== "id") r[c] = (p as Row)[k] ?? null;
  if ("hideAdoptedLabel" in p) r.hide_adopted_label = !!p.hideAdoptedLabel;
  return r;
}

const toTree = (r: Row): Tree => ({
  id: r.id as string,
  slug: r.slug as string,
  name: r.name as string,
  rootMode: r.root_mode as Tree["rootMode"],
  rootPersonA: (r.root_person_a as string) ?? null,
  rootPersonB: (r.root_person_b as string) ?? null,
  defaultView: r.default_view as Tree["defaultView"],
});

const toLink = (r: Row): ParentLink => ({
  id: r.id as string,
  parentId: r.parent_id as string,
  childId: r.child_id as string,
  type: r.link_type as ParentLink["type"],
  isPrimary: r.is_primary as boolean,
});

const toPartnership = (r: Row): Partnership => ({
  id: r.id as string,
  a: r.person_a as string,
  b: r.person_b as string,
  type: r.type as Partnership["type"],
  startDate: (r.start_date as string) ?? null,
  endDate: (r.end_date as string) ?? null,
  sortOrder: (r.sort_order as number) ?? 0,
});

const toCode = (r: Row): AccessCodeRow => ({
  id: r.id as string,
  treeId: r.tree_id as string,
  codeEncrypted: r.code_encrypted as string,
  codeLookup: r.code_lookup as string,
  sessionDays: r.session_days as number,
  rotatedAt: (r.rotated_at as string) ?? null,
  createdAt: r.created_at as string,
});

const toGuest = (r: Row): GuestSessionRow => ({
  id: r.id as string,
  treeId: r.tree_id as string,
  accessCodeId: r.access_code_id as string,
  tokenHash: r.token_hash as string,
  deviceId: r.device_id as string,
  nameEntered: (r.name_entered as string) ?? null,
  selfPersonId: (r.self_person_id as string) ?? null,
  askedWhoAreYou: !!r.asked_who_are_you,
  createdAt: r.created_at as string,
  expiresAt: (r.expires_at as string) ?? null,
  revokedAt: (r.revoked_at as string) ?? null,
});

const toChange = (r: Row): ChangeRequestRow => ({
  id: r.id as string,
  treeId: r.tree_id as string,
  kind: r.kind as ChangeRequestRow["kind"],
  guestSessionId: (r.guest_session_id as string) ?? null,
  deviceId: (r.device_id as string) ?? null,
  senderName: r.sender_name as string,
  senderEmail: (r.sender_email as string) ?? null,
  personId: (r.person_id as string) ?? null,
  field: (r.field as string) ?? null,
  currentValue: r.current_value ?? null,
  proposedValue: r.proposed_value,
  note: (r.note as string) ?? null,
  status: r.status as ChangeRequestRow["status"],
  reviewedBy: (r.reviewed_by as string) ?? null,
  reviewedAt: (r.reviewed_at as string) ?? null,
  reviewNote: (r.review_note as string) ?? null,
  createdAt: r.created_at as string,
});

const CHANGE_COLS: Record<string, string> = {
  status: "status",
  reviewedBy: "reviewed_by",
  reviewedAt: "reviewed_at",
  reviewNote: "review_note",
  proposedValue: "proposed_value",
};

const toActivity = (r: Row): ActivityRow => ({
  id: Number(r.id),
  treeId: r.tree_id as string,
  actorUserId: (r.actor_user_id as string) ?? null,
  actorLabel: (r.actor_label as string) ?? null,
  action: r.action as string,
  targetTable: r.target_table as string,
  targetId: (r.target_id as string) ?? null,
  before: r.before ?? null,
  after: r.after ?? null,
  changeRequestId: (r.change_request_id as string) ?? null,
  createdAt: r.created_at as string,
});

const toInvite = (r: Row): InviteRow => ({
  id: r.id as string,
  treeId: r.tree_id as string,
  email: r.email as string,
  personId: (r.person_id as string) ?? null,
  tokenHash: r.token_hash as string,
  expiresAt: r.expires_at as string,
  acceptedAt: (r.accepted_at as string) ?? null,
  revokedAt: (r.revoked_at as string) ?? null,
  createdAt: r.created_at as string,
});

function check<T>(res: { data: T; error: { message: string } | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data;
}

let client: SupabaseClient | null = null;
export function serviceClient() {
  client ??= createClient(config.supabaseUrl(), config.supabaseServiceKey(), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return client;
}

export class SupabaseStore implements Store {
  private get sb() {
    return serviceClient();
  }

  async listTrees() {
    return (check(await this.sb.from("trees").select("*").is("deleted_at", null)) as Row[]).map(toTree);
  }
  async getTreeBySlug(slug: string) {
    const r = check(await this.sb.from("trees").select("*").eq("slug", slug).is("deleted_at", null).maybeSingle()) as Row | null;
    return r ? toTree(r) : null;
  }
  async updateTree(treeId: string, patch: Partial<Tree>) {
    const r: Row = {};
    if (patch.name !== undefined) r.name = patch.name;
    if (patch.rootMode !== undefined) r.root_mode = patch.rootMode;
    if (patch.rootPersonA !== undefined) r.root_person_a = patch.rootPersonA;
    if (patch.rootPersonB !== undefined) r.root_person_b = patch.rootPersonB;
    if (patch.defaultView !== undefined) r.default_view = patch.defaultView;
    check(await this.sb.from("trees").update(r).eq("id", treeId));
  }

  async getGraph(treeId: string): Promise<TreeGraph> {
    const [people, links, partnerships] = await Promise.all([
      this.sb.from("people").select(PERSON_SELECT).eq("tree_id", treeId).is("deleted_at", null),
      this.sb.from("parent_child").select("*").eq("tree_id", treeId),
      this.sb.from("partnerships").select("*").eq("tree_id", treeId),
    ]);
    const ps = (check(people) as unknown as Row[]).map(toPerson);
    const live = new Set(ps.map((p) => p.id));
    return {
      people: ps,
      links: (check(links) as Row[]).map(toLink).filter((l) => live.has(l.parentId) && live.has(l.childId)),
      partnerships: (check(partnerships) as Row[]).map(toPartnership).filter((p) => live.has(p.a) && live.has(p.b)),
    };
  }
  async getPerson(treeId: string, personId: string, opts: { includeDeleted?: boolean } = {}) {
    let q = this.sb.from("people").select(PERSON_SELECT).eq("tree_id", treeId).eq("id", personId);
    if (!opts.includeDeleted) q = q.is("deleted_at", null);
    const r = check(await q.maybeSingle()) as unknown as Row | null;
    return r ? toPerson(r) : null;
  }
  async listDeletedPeople(treeId: string) {
    return (check(await this.sb.from("people").select(PERSON_SELECT).eq("tree_id", treeId).not("deleted_at", "is", null)) as unknown as Row[]).map(toPerson);
  }
  async insertPerson(treeId: string, p: NewPerson, createdBy: string | null) {
    const row = { ...fromPerson(p), tree_id: treeId, created_by: createdBy, ...(p.id ? { id: p.id } : {}) };
    return toPerson(check(await this.sb.from("people").insert(row).select(PERSON_SELECT).single()) as unknown as Row);
  }
  async updatePerson(treeId: string, personId: string, patch: Partial<Person>) {
    const row = { ...fromPerson(patch), updated_at: new Date().toISOString() };
    return toPerson(check(await this.sb.from("people").update(row).eq("tree_id", treeId).eq("id", personId).select(PERSON_SELECT).single()) as unknown as Row);
  }
  async setPersonDeleted(treeId: string, personId: string, deleted: boolean) {
    check(await this.sb.from("people").update({ deleted_at: deleted ? new Date().toISOString() : null }).eq("tree_id", treeId).eq("id", personId));
  }

  async addParentLink(treeId: string, link: Omit<ParentLink, "id">) {
    const r = check(
      await this.sb
        .from("parent_child")
        .insert({ tree_id: treeId, parent_id: link.parentId, child_id: link.childId, link_type: link.type, is_primary: link.isPrimary ?? true })
        .select("*")
        .single(),
    ) as Row;
    return toLink(r);
  }
  async updateParentLink(treeId: string, linkId: string, patch: Partial<Pick<ParentLink, "type">>) {
    if (patch.type) check(await this.sb.from("parent_child").update({ link_type: patch.type }).eq("tree_id", treeId).eq("id", linkId));
  }
  async removeParentLink(treeId: string, linkId: string) {
    check(await this.sb.from("parent_child").delete().eq("tree_id", treeId).eq("id", linkId));
  }
  async addPartnership(treeId: string, pt: Omit<Partnership, "id">) {
    const r = check(
      await this.sb
        .from("partnerships")
        .insert({ tree_id: treeId, person_a: pt.a, person_b: pt.b, type: pt.type, start_date: pt.startDate ?? null, end_date: pt.endDate ?? null, sort_order: pt.sortOrder ?? 0 })
        .select("*")
        .single(),
    ) as Row;
    return toPartnership(r);
  }
  async updatePartnership(treeId: string, id: string, patch: Partial<Partnership>) {
    const r: Row = {};
    if (patch.type) r.type = patch.type;
    if (patch.startDate !== undefined) r.start_date = patch.startDate;
    if (patch.endDate !== undefined) r.end_date = patch.endDate;
    if (patch.sortOrder !== undefined) r.sort_order = patch.sortOrder;
    check(await this.sb.from("partnerships").update(r).eq("tree_id", treeId).eq("id", id));
  }
  async removePartnership(treeId: string, id: string) {
    check(await this.sb.from("partnerships").delete().eq("tree_id", treeId).eq("id", id));
  }

  private toMember = (r: Row): MemberRow => ({
    treeId: r.tree_id as string,
    userId: r.user_id as string,
    role: r.role as MemberRole,
    linkedPersonId: (r.linked_person_id as string) ?? null,
  });
  async getMember(treeId: string, userId: string) {
    const r = check(await this.sb.from("tree_members").select("*").eq("tree_id", treeId).eq("user_id", userId).maybeSingle()) as Row | null;
    return r ? this.toMember(r) : null;
  }
  async listMembers(treeId: string) {
    const rows = (check(await this.sb.from("tree_members").select("*").eq("tree_id", treeId)) as Row[]).map(this.toMember);
    for (const m of rows) {
      const u = await this.sb.auth.admin.getUserById(m.userId);
      m.email = u.data.user?.email ?? null;
    }
    return rows;
  }
  async memberTrees(userId: string) {
    const rows = check(await this.sb.from("tree_members").select("role, trees(*)").eq("user_id", userId)) as unknown as { role: MemberRole; trees: Row | null }[];
    return rows.filter((r) => r.trees && !r.trees.deleted_at).map((r) => ({ tree: toTree(r.trees!), role: r.role }));
  }
  async addMember(m: MemberRow) {
    check(
      await this.sb
        .from("tree_members")
        .upsert({ tree_id: m.treeId, user_id: m.userId, role: m.role, linked_person_id: m.linkedPersonId }, { onConflict: "tree_id,user_id", ignoreDuplicates: true }),
    );
  }
  async ownerPersonId(treeId: string) {
    const r = check(await this.sb.from("tree_members").select("linked_person_id").eq("tree_id", treeId).eq("role", "owner").maybeSingle()) as Row | null;
    return (r?.linked_person_id as string) ?? null;
  }

  async createInvite(i: Omit<InviteRow, "id" | "createdAt" | "acceptedAt" | "revokedAt"> & { createdBy?: string }) {
    const r = check(
      await this.sb
        .from("editor_invites")
        .insert({ tree_id: i.treeId, email: i.email, person_id: i.personId, token_hash: i.tokenHash, expires_at: i.expiresAt, created_by: i.createdBy })
        .select("*")
        .single(),
    ) as Row;
    return toInvite(r);
  }
  async findInviteByTokenHash(hash: string) {
    const r = check(await this.sb.from("editor_invites").select("*").eq("token_hash", hash).maybeSingle()) as Row | null;
    return r ? toInvite(r) : null;
  }
  async listInvites(treeId: string) {
    return (check(await this.sb.from("editor_invites").select("*").eq("tree_id", treeId).order("created_at", { ascending: false })) as Row[]).map(toInvite);
  }
  async markInvite(id: string, patch: { acceptedAt?: string; revokedAt?: string }) {
    const r: Row = {};
    if (patch.acceptedAt) r.accepted_at = patch.acceptedAt;
    if (patch.revokedAt) r.revoked_at = patch.revokedAt;
    check(await this.sb.from("editor_invites").update(r).eq("id", id));
  }

  async getAccessCode(treeId: string) {
    const r = check(await this.sb.from("access_codes").select("*").eq("tree_id", treeId).maybeSingle()) as Row | null;
    return r ? toCode(r) : null;
  }
  async rotateAccessCode(treeId: string, codeEncrypted: string, lookup: string) {
    // One SQL function so the new code and the session revocation land together.
    const r = check(await this.sb.rpc("df_rotate_access_code", { p_tree: treeId, p_encrypted: codeEncrypted, p_lookup: lookup })) as Row | Row[];
    return toCode(Array.isArray(r) ? r[0]! : r);
  }
  async setSessionDays(treeId: string, days: number) {
    check(await this.sb.from("access_codes").update({ session_days: days }).eq("tree_id", treeId));
  }

  async countGateFailures(treeId: string, since: string, by: { deviceId: string; ip: string | null }) {
    const base = () => this.sb.from("gate_attempts").select("id", { count: "exact", head: true }).eq("tree_id", treeId).eq("succeeded", false).gte("created_at", since);
    const d = await base().eq("device_id", by.deviceId);
    const ip = by.ip ? await base().eq("ip", by.ip) : { count: 0, error: null };
    if (d.error) throw new Error(d.error.message);
    return { device: d.count ?? 0, ip: ip.count ?? 0 };
  }
  async recordGateAttempt(a: { treeId: string; deviceId: string; ip: string | null; succeeded: boolean }) {
    check(await this.sb.from("gate_attempts").insert({ tree_id: a.treeId, device_id: a.deviceId, ip: a.ip, succeeded: a.succeeded }));
  }

  async createGuestSession(s: Omit<GuestSessionRow, "id" | "createdAt" | "revokedAt" | "selfPersonId" | "askedWhoAreYou">) {
    const r = check(
      await this.sb
        .from("guest_sessions")
        .insert({ tree_id: s.treeId, access_code_id: s.accessCodeId, token_hash: s.tokenHash, device_id: s.deviceId, name_entered: s.nameEntered, expires_at: s.expiresAt })
        .select("*")
        .single(),
    ) as Row;
    return toGuest(r);
  }
  async findGuestSession(tokenHash: string) {
    const r = check(await this.sb.from("guest_sessions").select("*").eq("token_hash", tokenHash).maybeSingle()) as Row | null;
    return r ? toGuest(r) : null;
  }
  async updateGuestSession(id: string, patch: Partial<GuestSessionRow>) {
    const r: Row = {};
    if (patch.selfPersonId !== undefined) r.self_person_id = patch.selfPersonId;
    if (patch.askedWhoAreYou !== undefined) r.asked_who_are_you = patch.askedWhoAreYou;
    if (patch.nameEntered !== undefined) r.name_entered = patch.nameEntered;
    if (patch.revokedAt !== undefined) r.revoked_at = patch.revokedAt;
    check(await this.sb.from("guest_sessions").update(r).eq("id", id));
  }

  async createChangeRequest(c: Omit<ChangeRequestRow, "id" | "createdAt" | "status" | "reviewedBy" | "reviewedAt" | "reviewNote">) {
    const r = check(
      await this.sb
        .from("change_requests")
        .insert({
          tree_id: c.treeId,
          kind: c.kind,
          guest_session_id: c.guestSessionId,
          device_id: c.deviceId,
          sender_name: c.senderName,
          sender_email: c.senderEmail,
          person_id: c.personId,
          field: c.field,
          current_value: c.currentValue ?? null,
          proposed_value: c.proposedValue,
          note: c.note,
        })
        .select("*")
        .single(),
    ) as Row;
    return toChange(r);
  }
  async countChangeRequestsByDevice(treeId: string, deviceId: string, since: string) {
    const r = await this.sb.from("change_requests").select("id", { count: "exact", head: true }).eq("tree_id", treeId).eq("device_id", deviceId).gte("created_at", since);
    if (r.error) throw new Error(r.error.message);
    return r.count ?? 0;
  }
  async listChangeRequests(treeId: string, status?: ChangeRequestRow["status"]) {
    let q = this.sb.from("change_requests").select("*").eq("tree_id", treeId).order("created_at", { ascending: false });
    if (status) q = q.eq("status", status);
    return (check(await q) as Row[]).map(toChange);
  }
  async getChangeRequest(treeId: string, id: string) {
    const r = check(await this.sb.from("change_requests").select("*").eq("tree_id", treeId).eq("id", id).maybeSingle()) as Row | null;
    return r ? toChange(r) : null;
  }
  async updateChangeRequest(treeId: string, id: string, patch: Partial<ChangeRequestRow>) {
    const r: Row = {};
    for (const [k, c] of Object.entries(CHANGE_COLS)) if (k in patch) r[c] = (patch as Row)[k];
    check(await this.sb.from("change_requests").update(r).eq("tree_id", treeId).eq("id", id));
  }

  async logActivity(a: Omit<ActivityRow, "id" | "createdAt">) {
    const r = check(
      await this.sb
        .from("activity_log")
        .insert({
          tree_id: a.treeId,
          actor_user_id: a.actorUserId,
          actor_label: a.actorLabel,
          action: a.action,
          target_table: a.targetTable,
          target_id: a.targetId,
          before: a.before ?? null,
          after: a.after ?? null,
          change_request_id: a.changeRequestId,
        })
        .select("*")
        .single(),
    ) as Row;
    return toActivity(r);
  }
  async listActivity(treeId: string, limit = 100) {
    return (check(await this.sb.from("activity_log").select("*").eq("tree_id", treeId).order("created_at", { ascending: false }).limit(limit)) as Row[]).map(toActivity);
  }
  async getActivity(treeId: string, id: number) {
    const r = check(await this.sb.from("activity_log").select("*").eq("tree_id", treeId).eq("id", id).maybeSingle()) as Row | null;
    return r ? toActivity(r) : null;
  }
}
