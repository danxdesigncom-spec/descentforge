import type { MemberRole, ParentLink, Partnership, Person, Tree, TreeGraph } from "@/lib/types";

export interface AccessCodeRow {
  id: string;
  treeId: string;
  codeEncrypted: string;
  codeLookup: string;
  sessionDays: number;
  rotatedAt: string | null;
  createdAt: string;
}

export interface GuestSessionRow {
  id: string;
  treeId: string;
  accessCodeId: string;
  tokenHash: string;
  deviceId: string;
  nameEntered: string | null;
  selfPersonId: string | null;
  askedWhoAreYou: boolean;
  createdAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
}

export interface MemberRow {
  treeId: string;
  userId: string;
  role: MemberRole;
  linkedPersonId: string | null;
  email?: string | null;
}

export type ChangeStatus = "pending" | "approved" | "edited" | "declined" | "superseded";
export type ChangeKind = "correction" | "add_self" | "missing_person";

export interface ChangeRequestRow {
  id: string;
  treeId: string;
  kind: ChangeKind;
  guestSessionId: string | null;
  deviceId: string | null;
  senderName: string;
  senderEmail: string | null;
  personId: string | null;
  field: string | null;
  currentValue: unknown;
  proposedValue: unknown;
  note: string | null;
  status: ChangeStatus;
  reviewedBy: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
  createdAt: string;
}

export interface ActivityRow {
  id: number;
  treeId: string;
  actorUserId: string | null;
  actorLabel: string | null;
  action: string;
  targetTable: string;
  targetId: string | null;
  before: unknown;
  after: unknown;
  changeRequestId: string | null;
  createdAt: string;
}

export interface InviteRow {
  id: string;
  treeId: string;
  email: string;
  personId: string | null;
  tokenHash: string;
  expiresAt: string;
  acceptedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export type NewPerson = Omit<Person, "id"> & { id?: string };

/**
 * Data access for the server. Two implementations: LocalStore (JSON file, for
 * the preview) and SupabaseStore (service role, server only). Callers do the
 * access checks; the store just reads and writes.
 */
export interface Store {
  listTrees(): Promise<Tree[]>;
  getTreeBySlug(slug: string): Promise<Tree | null>;
  updateTree(treeId: string, patch: Partial<Omit<Tree, "id" | "slug">>): Promise<void>;
  getGraph(treeId: string): Promise<TreeGraph>;
  getPerson(treeId: string, personId: string, opts?: { includeDeleted?: boolean }): Promise<Person | null>;
  listDeletedPeople(treeId: string): Promise<Person[]>;

  insertPerson(treeId: string, p: NewPerson, createdBy: string | null): Promise<Person>;
  updatePerson(treeId: string, personId: string, patch: Partial<Person>): Promise<Person>;
  setPersonDeleted(treeId: string, personId: string, deleted: boolean): Promise<void>;

  addParentLink(treeId: string, link: Omit<ParentLink, "id">): Promise<ParentLink>;
  updateParentLink(treeId: string, linkId: string, patch: Partial<Pick<ParentLink, "type">>): Promise<void>;
  removeParentLink(treeId: string, linkId: string): Promise<void>;
  addPartnership(treeId: string, pt: Omit<Partnership, "id">): Promise<Partnership>;
  updatePartnership(treeId: string, id: string, patch: Partial<Omit<Partnership, "id" | "a" | "b">>): Promise<void>;
  removePartnership(treeId: string, id: string): Promise<void>;

  getMember(treeId: string, userId: string): Promise<MemberRow | null>;
  listMembers(treeId: string): Promise<MemberRow[]>;
  memberTrees(userId: string): Promise<{ tree: Tree; role: MemberRole }[]>;
  addMember(m: MemberRow): Promise<void>;
  ownerPersonId(treeId: string): Promise<string | null>;

  createInvite(i: Omit<InviteRow, "id" | "createdAt" | "acceptedAt" | "revokedAt"> & { createdBy: string }): Promise<InviteRow>;
  findInviteByTokenHash(hash: string): Promise<InviteRow | null>;
  listInvites(treeId: string): Promise<InviteRow[]>;
  markInvite(id: string, patch: { acceptedAt?: string; revokedAt?: string }): Promise<void>;

  getAccessCode(treeId: string): Promise<AccessCodeRow | null>;
  /** Replace the tree's Family Code and revoke every guest session. */
  rotateAccessCode(treeId: string, codeEncrypted: string, codeLookup: string): Promise<AccessCodeRow>;
  setSessionDays(treeId: string, days: number): Promise<void>;

  countGateFailures(treeId: string, since: string, by: { deviceId: string; ip: string | null }): Promise<{ device: number; ip: number }>;
  recordGateAttempt(a: { treeId: string; deviceId: string; ip: string | null; succeeded: boolean }): Promise<void>;

  createGuestSession(s: Omit<GuestSessionRow, "id" | "createdAt" | "revokedAt" | "selfPersonId" | "askedWhoAreYou">): Promise<GuestSessionRow>;
  findGuestSession(tokenHash: string): Promise<GuestSessionRow | null>;
  updateGuestSession(id: string, patch: Partial<Pick<GuestSessionRow, "selfPersonId" | "askedWhoAreYou" | "nameEntered" | "revokedAt">>): Promise<void>;

  createChangeRequest(r: Omit<ChangeRequestRow, "id" | "createdAt" | "status" | "reviewedBy" | "reviewedAt" | "reviewNote">): Promise<ChangeRequestRow>;
  countChangeRequestsByDevice(treeId: string, deviceId: string, since: string): Promise<number>;
  listChangeRequests(treeId: string, status?: ChangeStatus): Promise<ChangeRequestRow[]>;
  getChangeRequest(treeId: string, id: string): Promise<ChangeRequestRow | null>;
  updateChangeRequest(treeId: string, id: string, patch: Partial<ChangeRequestRow>): Promise<void>;

  logActivity(a: Omit<ActivityRow, "id" | "createdAt">): Promise<ActivityRow>;
  listActivity(treeId: string, limit?: number): Promise<ActivityRow[]>;
  getActivity(treeId: string, id: number): Promise<ActivityRow | null>;
}
