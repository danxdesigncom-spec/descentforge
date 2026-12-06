"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { TransformComponent, TransformWrapper, type ReactZoomPanPinchRef } from "react-zoom-pan-pinch";
import { Info, LocateFixed, LogOut, Maximize, Minus, Plus, Search, Settings, UserRound } from "lucide-react";
import { FamilyGraph, STATUS_LABEL, computeStatuses, fold, relationshipLabel } from "@/lib/family-rules";
import { CARD_H, CARD_W, layoutAncestors, layoutDescendants, layoutFamily, type Layout } from "@/lib/layout";
import type { FamilyStatus, Person, TreeView, ViewName, ViewPerson } from "@/lib/types";
import { api } from "./api";
import { Logo } from "./Logo";
import { PersonCard, RingIcon } from "./PersonCard";
import { PersonSheet } from "./PersonSheet";
import { Toast, type ToastState } from "./Toast";
import { WhoAreYou } from "./WhoAreYou";

const VIEWS: [ViewName, string][] = [
  ["family", "Family"],
  ["ancestors", "Ancestors"],
  ["bloodline", "Bloodline"],
  ["generation", "Generation"],
];

function toGraph(view: TreeView) {
  // The client only needs structure, sex and an ordering hint for layout.
  const people: Person[] = view.people.map((p) => ({
    id: p.id,
    firstName: p.cardName,
    sex: p.sex,
    birthDate: p.full?.birthDate ?? (p.birthYear ? `${p.birthYear}-01-01` : null),
  }));
  return new FamilyGraph({ people, links: view.links, partnerships: view.partnerships });
}

function readPref<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const v = localStorage.getItem(key) as T | null;
    return v && allowed.includes(v) ? v : fallback;
  } catch {
    return fallback;
  }
}

function generationLabel(gen: number, selfGen: number | null, minGen: number) {
  if (selfGen == null) return `Generation ${gen - minGen + 1}`;
  const d = gen - selfGen;
  const named: Record<number, string> = {
    0: "Your generation",
    [-1]: "Parents' generation",
    [-2]: "Grandparents' generation",
    [-3]: "Great-grandparents' generation",
    1: "Children's generation",
    2: "Grandchildren's generation",
    3: "Great-grandchildren's generation",
  };
  return named[d] ?? (d < 0 ? `${-d} generations up` : `${d} generations down`);
}

export function TreeApp({ initial, slug }: { initial: TreeView; slug: string }) {
  const [view, setView] = useState(initial);
  const [tab, setTab] = useState<ViewName>(initial.tree.defaultView);
  const [depth, setDepth] = useState<number | null>(initial.people.length > 80 ? 4 : null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [mySide, setMySide] = useState(false);
  const [open, setOpen] = useState<{ id: string; el: HTMLElement | null } | null>(null);
  const [askWho, setAskWho] = useState(initial.viewer.askWhoAreYou);
  const [legend, setLegend] = useState(false);
  const [pulse, setPulse] = useState<string | null>(null);
  const [toast, setToast] = useState<ToastState | null>(null);
  const zoom = useRef<ReactZoomPanPinchRef>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  const prefKey = `df-view-${view.tree.id}`;
  useEffect(() => {
    setTab(readPref(prefKey, ["family", "ancestors", "bloodline", "generation"] as const, initial.tree.defaultView));
  }, [prefKey, initial.tree.defaultView]);
  const chooseTab = (t: ViewName) => {
    setTab(t);
    try {
      localStorage.setItem(prefKey, t);
    } catch {
      /* storage blocked */
    }
  };

  const refresh = useCallback(async () => {
    const next = await api<TreeView>(`/api/t/${slug}/tree`);
    setView(next);
  }, [slug]);

  const self = view.viewer.selfPersonId;
  const graph = useMemo(() => toGraph(view), [view]);
  const byId = useMemo(() => new Map(view.people.map((p) => [p.id, p])), [view.people]);
  const statuses = useMemo<Map<string, FamilyStatus>>(() => {
    if (mySide && self) return computeStatuses(graph, view.rootIds, { mySideOf: self });
    return new Map(view.people.map((p) => [p.id, p.status]));
  }, [graph, mySide, self, view.people, view.rootIds]);
  const people = useMemo(
    () =>
      new Map(
        view.people.map((p) => {
          const status = statuses.get(p.id) ?? p.status;
          return [p.id, status === p.status ? p : { ...p, status, showAdoptedLabel: status === "adopted" && p.showAdoptedLabel }];
        }),
      ),
    [view.people, statuses],
  );
  const labels = useMemo(() => {
    const m = new Map<string, string | null>();
    if (!self) return m;
    for (const p of view.people) m.set(p.id, relationshipLabel(graph, self, p.id));
    return m;
  }, [graph, self, view.people]);

  const roots = useMemo(() => {
    if (view.rootIds.length) return view.rootIds;
    const minGen = Math.min(...view.people.map((p) => p.generation));
    return view.people.filter((p) => p.generation === minGen && graph.parents(p.id).length === 0).map((p) => p.id).slice(0, 2);
  }, [view.rootIds, view.people, graph]);

  const ancestorsFocus = focusId ?? self ?? view.rootIds[0] ?? view.people[0]?.id ?? null;
  const layout: Layout | null = useMemo(() => {
    if (tab === "generation") return null;
    if (tab === "ancestors") return ancestorsFocus ? layoutAncestors(graph, ancestorsFocus, depth) : null;
    if (tab === "family") return layoutFamily(graph, roots, [self, view.ownerPersonId, ...roots], { depth });
    const include = (id: string) => ["bloodline", "adopted"].includes(statuses.get(id) ?? "");
    return layoutDescendants(graph, roots, { depth, include });
  }, [tab, graph, roots, depth, statuses, ancestorsFocus, self, view.ownerPersonId]);
  const inLayout = useMemo(() => new Set(layout?.boxes.map((b) => b.id) ?? []), [layout]);

  // Re-centre when the layout changes shape.
  const layoutKey = `${tab}-${depth}-${ancestorsFocus}-${layout?.width}x${layout?.height}`;
  useEffect(() => {
    const t = setTimeout(() => {
      const fit = fitScale();
      if (fit >= 0.6) {
        zoom.current?.centerView(fit, 0);
        return;
      }
      // Too big to read when fitted (e.g. on a phone): start at a readable
      // zoom, centred on the viewer's own card, else the Root.
      const start = [self, ...roots].find((id) => id && inLayout.has(id));
      const el = start ? document.getElementById(`card-${start}`) : null;
      if (el) zoom.current?.zoomToElement(el, 0.8, 0);
      else zoom.current?.centerView(fit, 0);
    }, 30);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layoutKey]);

  function fitScale() {
    const wrap = wrapRef.current;
    if (!wrap || !layout) return 1;
    const s = Math.min(wrap.clientWidth / layout.width, (wrap.clientHeight - 70) / layout.height, 1);
    return Math.max(0.25, s);
  }

  const goTo = useCallback(
    (id: string, opts: { pulse?: boolean } = {}) => {
      const show = () => {
        const el = document.getElementById(`card-${id}`);
        if (!el) return;
        if (tab === "generation") el.scrollIntoView({ block: "center", behavior: "smooth" });
        else zoom.current?.zoomToElement(el, Math.max(zoom.current.state.scale, 0.9), 300);
        if (opts.pulse) {
          setPulse(id);
          setTimeout(() => setPulse(null), 3000);
        }
      };
      if (tab === "generation" || inLayout.has(id)) {
        show();
      } else {
        // Not in this view (e.g. a cousin's in-laws in the Family View): use the Generation view, which shows everyone.
        chooseTab("generation");
        setTimeout(show, 80);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tab, inLayout],
  );

  const onCardFocus = useCallback(
    (id: string) => {
      if (tab === "generation") return;
      const el = document.getElementById(`card-${id}`);
      const wrap = wrapRef.current;
      if (!el || !wrap) return;
      const r = el.getBoundingClientRect();
      const w = wrap.getBoundingClientRect();
      if (r.left < w.left || r.right > w.right || r.top < w.top || r.bottom > w.bottom) {
        zoom.current?.zoomToElement(el, zoom.current.state.scale, 150);
      }
    },
    [tab],
  );

  const pickSelf = async (personId: string | null) => {
    setAskWho(false);
    if (view.viewer.kind !== "guest") return;
    await api(`/api/t/${slug}/self`, { body: { personId } });
    await refresh();
  };

  const leave = async () => {
    if (view.viewer.kind === "member") await api("/api/auth/signout", { body: {} });
    else await api(`/api/t/${slug}/leave`, { body: {} });
    window.location.reload();
  };

  const openPerson = openFor(open, people);

  return (
    <div className="app">
      {view.viewer.preview ? (
        <div className="preview-banner">Preview mode · sample data stored on this computer only · nothing is emailed or published</div>
      ) : null}
      <header className="app-header">
        <Logo compact />
        <span className="tree-name" title={view.tree.name}>
          {view.tree.name}
        </span>
        <div className="tabs" role="tablist" aria-label="Views">
          {VIEWS.map(([k, label]) => (
            <button key={k} role="tab" type="button" className="tab" aria-selected={tab === k} onClick={() => chooseTab(k)}>
              {label}
            </button>
          ))}
        </div>
        <span className="spacer" />
        <SearchBox people={view.people} onPick={(id) => goTo(id, { pulse: true })} />
        {view.viewer.kind === "guest" ? (
          <button type="button" className="btn btn-sm" onClick={() => setAskWho(true)} title="Who are you?">
            <UserRound aria-hidden="true" />
            <span className="hide-sm">{self ? `You: ${byId.get(self)?.cardName ?? ""}` : "Who are you?"}</span>
          </button>
        ) : (
          <Link href={`/t/${slug}/manage`} className="btn btn-sm">
            <Settings aria-hidden="true" />
            <span className="hide-sm">Manage</span>
            {view.viewer.pendingReviews ? (
              <span className="count-dot" aria-label={`${view.viewer.pendingReviews} corrections to review`}>
                {view.viewer.pendingReviews}
              </span>
            ) : null}
          </Link>
        )}
        <button type="button" className="btn btn-sm btn-ghost btn-icon" onClick={() => void leave()} aria-label={view.viewer.kind === "member" ? "Sign out" : "Leave this tree on this device"} title={view.viewer.kind === "member" ? "Sign out" : "Leave this tree"}>
          <LogOut aria-hidden="true" />
        </button>
      </header>

      <div className="canvas-wrap" ref={wrapRef}>
        {tab === "generation" ? (
          <GenerationView people={[...people.values()]} self={self} labels={labels} pulse={pulse} onOpen={(id, el) => setOpen({ id, el })} />
        ) : layout && layout.boxes.length ? (
          <TransformWrapper ref={zoom} minScale={0.2} maxScale={2.5} initialScale={1} limitToBounds={false} centerOnInit doubleClick={{ disabled: true }} wheel={{ step: 0.08 }}>
            <TransformComponent wrapperStyle={{ width: "100%", height: "100%" }}>
              <div className="canvas-content" style={{ width: layout.width, height: layout.height }}>
                <svg className="edges" width={layout.width} height={layout.height} aria-hidden="true">
                  {layout.edges.map((e) => (
                    <path key={e.key} d={e.d} className={`edge${e.dashed ? " edge-dashed" : ""}`} />
                  ))}
                </svg>
                {layout.boxes.map((b) => {
                  const p = people.get(b.id);
                  if (!p) return null;
                  return (
                    <PersonCard
                      key={b.id}
                      person={p}
                      you={b.id === self}
                      relation={labels.get(b.id)}
                      pulse={pulse === b.id}
                      style={{ left: b.x, top: b.y, width: CARD_W, height: CARD_H }}
                      onOpen={(id, el) => setOpen({ id, el })}
                      onFocusCard={onCardFocus}
                    />
                  );
                })}
              </div>
            </TransformComponent>
          </TransformWrapper>
        ) : (
          <div className="empty-state">
            <div>
              <p>
                <strong>No one to show here yet.</strong>
              </p>
              <p>{tab === "bloodline" ? "Bloodline shows the Root and their descendants by birth or adoption." : "Add people from any card to grow the tree."}</p>
            </div>
          </div>
        )}

        <div className="canvas-toolbar" role="toolbar" aria-label="Tree controls">
          {tab !== "generation" ? (
            <>
              <button type="button" className="btn btn-sm btn-icon" onClick={() => zoom.current?.zoomOut(0.25)} aria-label="Zoom out">
                <Minus aria-hidden="true" />
              </button>
              <button type="button" className="btn btn-sm btn-icon" onClick={() => zoom.current?.zoomIn(0.25)} aria-label="Zoom in">
                <Plus aria-hidden="true" />
              </button>
              <button type="button" className="btn btn-sm btn-icon" onClick={() => zoom.current?.centerView(fitScale(), 250)} aria-label="Fit the tree on screen">
                <Maximize aria-hidden="true" />
              </button>
              <label className="sr-only" htmlFor="depth">
                Generations shown
              </label>
              <select id="depth" className="select" value={depth ?? "all"} onChange={(e) => setDepth(e.target.value === "all" ? null : Number(e.target.value))}>
                <option value="2">2 generations</option>
                <option value="3">3 generations</option>
                <option value="4">4 generations</option>
                <option value="all">All generations</option>
              </select>
            </>
          ) : null}
          {self ? (
            <button type="button" className="btn btn-sm" onClick={() => goTo(self, { pulse: true })}>
              <LocateFixed aria-hidden="true" /> Go to me
            </button>
          ) : null}
          {tab === "ancestors" && self ? (
            <label className="check" style={{ padding: "0 6px" }}>
              <input type="checkbox" checked={mySide} onChange={(e) => setMySide(e.target.checked)} />
              My side
            </label>
          ) : null}
          {tab === "ancestors" && ancestorsFocus ? <span className="muted hide-sm" style={{ fontSize: 13, padding: "0 6px" }}>Ancestors of {people.get(ancestorsFocus)?.cardName}</span> : null}
          <button type="button" className="btn btn-sm" aria-expanded={legend} onClick={() => setLegend((v) => !v)}>
            <Info aria-hidden="true" /> Legend
          </button>
        </div>
        {legend ? <Legend onClose={() => setLegend(false)} /> : null}
      </div>

      {openPerson ? (
        <PersonSheet
          key={openPerson.id}
          slug={slug}
          view={view}
          person={openPerson}
          relation={labels.get(openPerson.id) ?? null}
          isYou={openPerson.id === self}
          returnTo={open?.el ?? null}
          onClose={() => setOpen(null)}
          onFocusHere={(id) => {
            setFocusId(id);
            setOpen(null);
            chooseTab("ancestors");
          }}
          onChanged={(msg) => {
            setToast({ id: Date.now(), message: msg });
            void refresh();
          }}
          onRemoved={(activityId, name) => {
            setOpen(null);
            void refresh();
            setToast({
              id: Date.now(),
              message: `Removed ${name}`,
              ms: 10_000,
              action: {
                label: "Undo",
                run: async () => {
                  await api(`/api/t/${slug}/activity`, { body: { undo: activityId } });
                  await refresh();
                },
              },
            });
          }}
        />
      ) : null}

      {askWho && view.viewer.kind === "guest" ? <WhoAreYou people={view.people} onPick={(id) => void pickSelf(id)} onSkip={() => void pickSelf(self ?? null)} /> : null}
      <Toast toast={toast} onDone={() => setToast(null)} />
    </div>
  );
}

function openFor(open: { id: string } | null, people: Map<string, ViewPerson>) {
  return open ? (people.get(open.id) ?? null) : null;
}

function SearchBox({ people, onPick }: { people: ViewPerson[]; onPick: (id: string) => void }) {
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const [openList, setOpenList] = useState(false);
  const results = useMemo(() => {
    const f = fold(q);
    if (!f) return [];
    const words = f.split(/\s+/);
    return people.filter((p) => words.every((w) => p.searchText.includes(w) || fold(p.cardName).includes(w))).slice(0, 8);
  }, [people, q]);
  const pick = (id: string) => {
    onPick(id);
    setQ("");
    setOpenList(false);
  };
  return (
    <div className="search" role="search">
      <Search aria-hidden="true" />
      <label htmlFor="tree-search" className="sr-only">
        Search people
      </label>
      <input
        id="tree-search"
        className="input"
        placeholder="Search names"
        value={q}
        autoComplete="off"
        role="combobox"
        aria-expanded={openList && results.length > 0}
        aria-controls="search-results"
        aria-activedescendant={results[active] ? `sr-${results[active]!.id}` : undefined}
        onChange={(e) => {
          setQ(e.target.value);
          setActive(0);
          setOpenList(true);
        }}
        onBlur={() => setTimeout(() => setOpenList(false), 150)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setActive((a) => Math.min(a + 1, results.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActive((a) => Math.max(a - 1, 0));
          } else if (e.key === "Enter" && results[active]) {
            e.preventDefault();
            pick(results[active]!.id);
          } else if (e.key === "Escape") {
            setQ("");
          }
        }}
      />
      {openList && results.length ? (
        <ul id="search-results" className="search-results" role="listbox">
          {results.map((p, i) => (
            <li key={p.id} id={`sr-${p.id}`} role="option" aria-selected={i === active} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(p.id)}>
              <span>{p.cardName}</span>
              <span className="muted mono" style={{ fontSize: 12 }}>
                {p.yearsLabel}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
      {openList && q && !results.length ? (
        <ul className="search-results">
          <li className="muted">No one matches &ldquo;{q}&rdquo;</li>
        </ul>
      ) : null}
    </div>
  );
}

function GenerationView({
  people,
  self,
  labels,
  pulse,
  onOpen,
}: {
  people: ViewPerson[];
  self: string | null;
  labels: Map<string, string | null>;
  pulse: string | null;
  onOpen: (id: string, el: HTMLButtonElement) => void;
}) {
  const rows = useMemo(() => {
    const m = new Map<number, ViewPerson[]>();
    for (const p of people) m.set(p.generation, [...(m.get(p.generation) ?? []), p]);
    return [...m.entries()].sort((a, b) => a[0] - b[0]).map(([g, list]) => [g, list.sort((a, b) => a.cardName.localeCompare(b.cardName))] as const);
  }, [people]);
  const selfGen = self ? (people.find((p) => p.id === self)?.generation ?? null) : null;
  const minGen = rows[0]?.[0] ?? 0;
  return (
    <div className="gen-view">
      {rows.map(([g, list]) => (
        <section key={g} className="gen-row" aria-labelledby={`gen-${g}`}>
          <h3 id={`gen-${g}`}>
            {generationLabel(g, selfGen, minGen)} <span className="muted">· {list.length}</span>
          </h3>
          <div className="gen-cards">
            {list.map((p) => (
              <PersonCard key={p.id} person={p} staticPos you={p.id === self} relation={labels.get(p.id)} pulse={pulse === p.id} onOpen={onOpen} />
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}

function Legend({ onClose }: { onClose: () => void }) {
  return (
    <div className="legend" role="dialog" aria-label="Legend" onKeyDown={(e) => e.key === "Escape" && onClose()}>
      <strong>How to read the cards</strong>
      <ul>
        <li>
          <span className="swatch" style={{ border: "2px solid var(--status-bloodline)" }} aria-hidden="true" />
          {STATUS_LABEL.bloodline}: bright, thick border
        </li>
        <li>
          <span className="swatch" style={{ border: "1px solid var(--status-married-in)", display: "grid", placeItems: "center" }} aria-hidden="true">
            <RingIcon className="ring-inline" />
          </span>
          {STATUS_LABEL["married-in"]}: thin border and rings
        </li>
        <li>
          <span className="swatch" style={{ border: "1px dashed var(--status-in-law)" }} aria-hidden="true" />
          {STATUS_LABEL["in-law"]}: dashed border
        </li>
        <li>
          <span className="swatch" style={{ border: "1px solid var(--status-married-in)", fontSize: 10, display: "grid", placeItems: "center" }} aria-hidden="true">
            Adopted
          </span>
          Adopted: thin border and label
        </li>
        <li>
          <span className="swatch" style={{ background: "var(--card-deceased)", border: "1px solid var(--line-strong)" }} aria-hidden="true" />
          Deceased: darker card
        </li>
        <li>
          <span className="swatch" style={{ border: "2px solid var(--ember)" }} aria-hidden="true" />
          You
        </li>
        <li>
          <svg width="40" height="10" aria-hidden="true">
            <path d="M2,5 H38" className="edge edge-dashed" />
          </svg>
          Divorced or separated
        </li>
      </ul>
      <p className="muted" style={{ margin: "10px 0 0" }}>
        ♂ male · ♀ female · ? unknown
      </p>
    </div>
  );
}
