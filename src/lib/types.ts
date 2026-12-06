// Domain types shared by the server, the rules engine and the UI.
// Dates are ISO strings (YYYY-MM-DD). Calculated values (status, labels,
// generation, living, minor, age, display names) are never stored.

export type Sex = "male" | "female" | "unknown";
export type LinkType = "biological" | "adopted" | "step" | "foster" | "guardian" | "unknown";
export type PartnershipType = "married" | "partners" | "engaged" | "divorced" | "separated" | "widowed";
export type DatePrecision = "day" | "month" | "year" | "about" | "before" | "after" | "between";
export type MemberRole = "owner" | "editor";
export type FamilyStatus = "bloodline" | "adopted" | "married-in" | "in-law";
export type ViewName = "family" | "ancestors" | "bloodline" | "generation";

export interface Person {
  id: string;
  firstName: string;
  middleName?: string | null;
  lastName?: string | null;
  birthSurname?: string | null;
  nickname?: string | null;
  suffix?: string | null;
  sex: Sex;
  birthDate?: string | null;
  birthPrecision?: DatePrecision | null;
  birthPlace?: string | null;
  deathDate?: string | null;
  deathPrecision?: DatePrecision | null;
  deathPlace?: string | null;
  isLivingOverride?: boolean | null;
  lastKnownLocation?: string | null;
  hideAdoptedLabel?: boolean;
  bio?: string | null;
  profilePhotoPath?: string | null;
}

export interface ParentLink {
  id: string;
  parentId: string;
  childId: string;
  type: LinkType;
  isPrimary?: boolean;
}

export interface Partnership {
  id: string;
  a: string;
  b: string;
  type: PartnershipType;
  startDate?: string | null;
  endDate?: string | null;
  sortOrder?: number;
}

export interface TreeGraph {
  people: Person[];
  links: ParentLink[];
  partnerships: Partnership[];
}

export interface Tree {
  id: string;
  slug: string;
  name: string;
  rootMode: "auto" | "manual";
  rootPersonA?: string | null;
  rootPersonB?: string | null;
  defaultView: ViewName;
}

/** What the browser receives for one person. Code viewers get the projected
 *  (minor-masked) version; members get `full` as well, for editing. */
export interface ViewPerson {
  id: string;
  cardName: string;
  popupName: string;
  initials: string;
  sex: Sex;
  status: FamilyStatus;
  showAdoptedLabel: boolean;
  minor: boolean;
  living: boolean;
  yearsLabel: string;
  birthYear?: number | null;
  ageLabel?: string | null;
  lastKnownLocation?: string | null;
  generation: number;
  /** Search keys (accent-folded); minors only get first name + last name. */
  searchText: string;
  full?: Person;
}

export interface TreeView {
  tree: Pick<Tree, "id" | "slug" | "name" | "defaultView" | "rootMode">;
  rootIds: string[];
  /** The Owner's own card; the Family View centres on them when the viewer hasn't said who they are. */
  ownerPersonId?: string | null;
  people: ViewPerson[];
  links: ParentLink[];
  partnerships: Partnership[];
  viewer: ViewerInfo;
}

export interface ViewerInfo {
  kind: "member" | "guest";
  role?: MemberRole;
  selfPersonId: string | null;
  askWhoAreYou: boolean;
  displayName?: string | null;
  pendingReviews?: number;
  preview: boolean;
}
