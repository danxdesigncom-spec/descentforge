import { beforeEach, describe, expect, it } from "vitest";
import os from "node:os";
import path from "node:path";

process.env.LOCAL_DB_PATH = path.join(os.tmpdir(), `df-test-${process.pid}.json`);
process.env.DATA_BACKEND = "local";

const { resetLocalDb } = await import("./store/local");
const { getStore } = await import("./store");
const svc = await import("./service");
const { guestSessionValid } = await import("./auth");
const { sha256Hex } = await import("./crypto");
const { projectTree, assertNoMinorLeak } = await import("@/lib/projection");
const { alvarezGraph, RODRIGUEZ } = await import("@/lib/fixtures");

type Viewer = import("./auth").Viewer;

const store = getStore();
const tree = async (slug = "alvarez-demo") => (await store.getTreeBySlug(slug))!;
const owner = async (slug = "alvarez-demo"): Promise<Viewer> => {
  const t = await tree(slug);
  const uid = slug === "alvarez-demo" ? "local-daniel" : "local-david";
  const m = (await store.getMember(t.id, uid))!;
  return { kind: "member", userId: uid, role: m.role, linkedPersonId: m.linkedPersonId, email: null };
};
async function guest(slug = "alvarez-demo", device = "dev-1"): Promise<Viewer> {
  const t = await tree(slug);
  const r = await svc.enterGate(t, { code: slug === "alvarez-demo" ? "demo 2026" : "rod-2026", deviceId: device, ip: "10.0.0.1" });
  if (!r.ok) throw new Error(r.error);
  const s = (await store.findGuestSession(sha256Hex(r.token)))!;
  return { kind: "guest", session: s };
}

beforeEach(() => resetLocalDb());

describe("Gate", () => {
  it("accepts the code case-, space- and dash-insensitively", async () => {
    const t = await tree();
    const r = await svc.enterGate(t, { code: " demo-2026 ", deviceId: "a", ip: null });
    expect(r.ok).toBe(true);
  });

  it("locks a device for 15 minutes after 5 wrong codes", async () => {
    const t = await tree();
    for (let i = 0; i < 4; i++) {
      const r = await svc.enterGate(t, { code: "WRONG", deviceId: "bad", ip: `10.0.0.${i}` });
      expect(r.ok).toBe(false);
    }
    const fifth = await svc.enterGate(t, { code: "WRONG", deviceId: "bad", ip: "10.0.0.9" });
    expect(fifth.ok ? 0 : fifth.lockedForSeconds).toBe(900);
    // Even the right code is refused while locked.
    const locked = await svc.enterGate(t, { code: "DEMO2026", deviceId: "bad", ip: "10.0.0.10" });
    expect(locked.ok).toBe(false);
    expect(locked.ok ? 0 : locked.status).toBe(429);
    // Another device is unaffected.
    expect((await svc.enterGate(t, { code: "DEMO2026", deviceId: "good", ip: "10.0.0.11" })).ok).toBe(true);
  });

  it("rotating the Family Code ends every guest session", async () => {
    const g = await guest();
    const t = await tree();
    expect(guestSessionValid((await store.findGuestSession(g.kind === "guest" ? g.session.tokenHash : ""))!, t.id)).toBe(true);
    const r = await svc.changeSettings(t, await owner(), { op: "rotate" });
    expect(r).toHaveProperty("familyCode");
    const after = await store.findGuestSession(g.kind === "guest" ? g.session.tokenHash : "");
    expect(guestSessionValid(after, t.id)).toBe(false);
    // Old code no longer works, new one does.
    expect((await svc.enterGate(t, { code: "DEMO-2026", deviceId: "x", ip: null })).ok).toBe(false);
    expect((await svc.enterGate(t, { code: (r as { familyCode: string }).familyCode, deviceId: "y", ip: null })).ok).toBe(true);
  });

  it("only the Owner can rotate", async () => {
    const t = await tree("rodriguez-preview");
    const m = (await store.getMember(t.id, "local-selena"))!;
    await expect(svc.changeSettings(t, { kind: "member", userId: "local-selena", role: m.role, linkedPersonId: null, email: null }, { op: "rotate" })).rejects.toThrow(
      "Only the Owner",
    );
  });
});

describe("under-18 projection (API layer)", () => {
  it("a code viewer gets only name, sex and status for minors and people with no birth date", async () => {
    const t = await tree();
    const view = await svc.buildTreeView(t, await guest());
    const { ids } = alvarezGraph();
    for (const id of [ids.noah, ids.peter, ids.leo, ids.maria_isabel]) {
      const p = view.people.find((x) => x.id === id)!;
      expect(p.minor).toBe(true);
      expect(p.yearsLabel).toBe("Under 18");
      expect(p).not.toHaveProperty("birthYear");
      expect(p).not.toHaveProperty("ageLabel");
      expect(p).not.toHaveProperty("lastKnownLocation");
      expect(p).not.toHaveProperty("full");
      expect(JSON.stringify(p)).not.toMatch(/20(09|12|18)/);
    }
    // Minor's card name never gains a middle initial or birth year for code viewers.
    expect(view.people.find((x) => x.id === ids.maria_isabel)!.cardName).toBe("Maria A.");
    expect(view.people.find((x) => x.id === ids.maria_luisa)!.cardName).toBe("Maria L. A.");
    // No full Person objects at all for code viewers.
    expect(view.people.every((p) => p.full === undefined)).toBe(true);
  });

  it("a signed-in member sees everything", async () => {
    const t = await tree();
    const view = await svc.buildTreeView(t, await owner());
    const { ids } = alvarezGraph();
    const noah = view.people.find((x) => x.id === ids.noah)!;
    expect(noah.minor).toBe(false);
    expect(noah.birthYear).toBe(2009);
    expect(noah.full?.birthDate).toBe("2009-10-01");
  });

  it("the seed hides everyone until birth dates are entered", async () => {
    const t = await tree("rodriguez-preview");
    const view = await svc.buildTreeView(t, await guest("rodriguez-preview"));
    expect(view.people.every((p) => p.minor)).toBe(true);
    const david = view.people.find((p) => p.id === RODRIGUEZ.david)!;
    expect(david.status).toBe("bloodline");
    expect(view.people.find((p) => p.id === RODRIGUEZ.selena)!.status).toBe("married-in");
  });

  it("hidden adoptions show as biological, and a minor's foster link as step", () => {
    const { graph, ids } = alvarezGraph();
    const jorge = graph.people.find((p) => p.id === ids.jorge)!;
    jorge.hideAdoptedLabel = true;
    graph.links.push({ id: "foster-1", parentId: ids.carmen!, childId: ids.leo!, type: "foster" });
    const t = { id: "t", slug: "s", name: "n", rootMode: "auto" as const, defaultView: "family" as const };
    const view = projectTree({ tree: t, graph, ownerPersonId: ids.daniel!, viewer: { kind: "guest", selfPersonId: null, askWhoAreYou: false, preview: true } });
    expect(view.links.find((l) => l.childId === ids.jorge)!.type).toBe("biological");
    expect(view.links.find((l) => l.id === "foster-1")!.type).toBe("step");
    expect(view.people.find((p) => p.id === ids.jorge)!.showAdoptedLabel).toBe(false);
    assertNoMinorLeak(view);
  });

  it("the leak guard throws if a minor field slips through", () => {
    expect(() =>
      assertNoMinorLeak({
        tree: { id: "t", slug: "s", name: "n", rootMode: "auto", defaultView: "family" },
        rootIds: [],
        links: [],
        partnerships: [],
        viewer: { kind: "guest", selfPersonId: null, askWhoAreYou: false, preview: true },
        people: [{ id: "x", cardName: "A", popupName: "A", initials: "A", sex: "male", status: "bloodline", showAdoptedLabel: false, minor: true, living: true, yearsLabel: "Under 18", generation: 0, searchText: "a", birthYear: 2012 }],
      }),
    ).toThrow("Projection leak");
  });
});

describe("Send a Correction and review", () => {
  it("requires a name", async () => {
    const t = await tree();
    const { ids } = alvarezGraph();
    await expect(svc.submitCorrection(t, await guest(), { personId: ids.antonio, field: "birth_year", proposed: "1961", senderName: "  " }, "dev-1")).rejects.toThrow(
      "Add your name so the owner knows who sent this",
    );
  });

  it("is sent for review and changes nothing until approved; approval credits the sender and can be undone", async () => {
    const t = await tree();
    const { ids } = alvarezGraph();
    await svc.submitCorrection(t, await guest(), { personId: ids.antonio, field: "birth_year", proposed: "1961", senderName: "Tía Carmen" }, "dev-1");
    expect((await store.getPerson(t.id, ids.antonio!))!.birthDate).toBe("1962-01-20");

    const own = await owner();
    const { pending } = await svc.listReview(t, own);
    expect(pending).toHaveLength(1);
    expect(pending[0]!.currentValue).toBe(1962);
    const r = await svc.reviewChange(t, own, { id: pending[0]!.id, action: "approve" });
    expect(r.status).toBe("approved");
    expect((await store.getPerson(t.id, ids.antonio!))!.birthDate).toBe("1961-01-01");
    const log = await store.listActivity(t.id);
    expect(log[0]!.actorLabel).toBe("Tía Carmen");
    expect(log[0]!.action).toBe("approve");

    await svc.undoActivity(t, own, log[0]!.id);
    const back = (await store.getPerson(t.id, ids.antonio!))!;
    expect(back.birthDate).toBe("1962-01-20");
    expect(back.birthPrecision).toBe("day");
  });

  it("approving one correction supersedes others for the same field", async () => {
    const t = await tree();
    const { ids } = alvarezGraph();
    const g = await guest();
    await svc.submitCorrection(t, g, { personId: ids.rosa, field: "last_known_location", proposed: "Austin, TX", senderName: "A" }, "dev-1");
    await svc.submitCorrection(t, g, { personId: ids.rosa, field: "last_known_location", proposed: "Dallas, TX", senderName: "B" }, "dev-1");
    const own = await owner();
    const { pending } = await svc.listReview(t, own);
    await svc.reviewChange(t, own, { id: pending.find((p) => p.senderName === "B")!.id, action: "approve", value: "Dallas, Texas" });
    const after = await svc.listReview(t, own);
    expect(after.pending).toHaveLength(0);
    expect(after.decided.map((d) => d.status).sort()).toEqual(["edited", "superseded"]);
    expect((await store.getPerson(t.id, ids.rosa!))!.lastKnownLocation).toBe("Dallas, Texas");
  });

  it("refuses an 11th correction from one device in a day", async () => {
    const t = await tree();
    const g = await guest();
    for (let i = 0; i < 10; i++) {
      await svc.submitCorrection(t, g, { field: "other", proposed: `note ${i}`, senderName: "Sam" }, "dev-1");
    }
    await expect(svc.submitCorrection(t, g, { field: "other", proposed: "one more", senderName: "Sam" }, "dev-1")).rejects.toThrow(/Try again tomorrow/);
  });

  it("guests can't use member endpoints", async () => {
    const t = await tree();
    await expect(svc.addPerson(t, await guest(), { person: { firstName: "X" } })).rejects.toThrow(/Sign in/);
    await expect(svc.listReview(t, await guest())).rejects.toThrow(/Sign in/);
    await expect(svc.getSettings(t, await guest())).rejects.toThrow(/Sign in/);
  });
});

describe("People editor", () => {
  it("adding David's parents moves the Root up", async () => {
    const t = await tree("rodriguez-preview");
    const own = await owner("rodriguez-preview");
    const dad = await svc.addPerson(t, own, { person: { firstName: "José", lastName: "Rodriguez", sex: "male", birth: "1955" }, relation: { kind: "parent", of: RODRIGUEZ.david } });
    await svc.addPerson(t, own, {
      person: { firstName: "María", lastName: "Rodriguez", sex: "female", birth: "1957" },
      relation: { kind: "parent", of: RODRIGUEZ.david, alsoPartnerOf: dad.id },
    });
    const view = await svc.buildTreeView(t, own);
    expect(view.rootIds[0]).toBe(dad.id);
    expect(view.rootIds).toHaveLength(2);
    expect(view.people.find((p) => p.id === dad.id)!.status).toBe("bloodline");
  });

  it("warns about duplicates (same name, birth year within 2) unless forced", async () => {
    const t = await tree();
    const own = await owner();
    await expect(svc.addPerson(t, own, { person: { firstName: "antonio", lastName: "ALVAREZ", birth: "1963" } })).rejects.toThrow(/already in the tree/);
    await expect(svc.addPerson(t, own, { person: { firstName: "Antonio", lastName: "Alvarez", birth: "1963" }, force: true })).resolves.toHaveProperty("id");
  });

  it("soft-deletes with undo, and refuses to make someone their own ancestor", async () => {
    const t = await tree();
    const own = await owner();
    const { ids } = alvarezGraph();
    const a = await svc.deletePerson(t, own, ids.mateo!);
    expect(await store.getPerson(t.id, ids.mateo!)).toBeNull();
    await svc.undoActivity(t, own, a.id);
    expect(await store.getPerson(t.id, ids.mateo!)).not.toBeNull();
    await expect(svc.changeRelationship(t, own, { op: "link_add", parentId: ids.leo, childId: ids.miguel, type: "biological" })).rejects.toThrow(/own ancestor/);
  });
});
