// Interactive experiments (three.js and the like) cost a WebGL context and GPU memory for as long as
// they exist. This decides which of the ones on a page run, which wait, and which are thrown away
// (leaving a picture of themselves behind). components/ExperimentSlot.tsx puts one on a page.

export type Experiment = {
  /** Resolves once the first frame is on screen. */
  ready: Promise<void>;
  /** Stop all animation loops; keep everything else. */
  pause(): void;
  resume(): void;
  /** A picture of what is on screen. Must capture it before returning, as `dispose` may follow at once. */
  snapshot(): Promise<Blob | null>;
  /** Whatever the visitor changed, to hand back to the factory next time. */
  save(): unknown;
  dispose(): void;
};
export type ExperimentFactory = (into: HTMLElement, saved?: unknown) => Experiment;

export type State = "running" | "paused" | "unloaded";

/** How many are kept alive at once (more only if more are on screen together). */
export const MAX_ALIVE = 2;
/** Created when this close to the screen, in screen heights... */
export const LOAD_WITHIN = 0.6;
/** ...and only thrown away again when this far off, so scrolling back and forth does not reload it. */
export const KEEP_WITHIN = 1.5;

/** `distance`: how far off screen, in screen heights (0 = visible). `alive`: exists right now. */
export function plan(slots: { distance: number; alive: boolean }[], hidden = false): State[] {
  const states: State[] = slots.map(() => "unloaded");
  let alive = 0;
  // nearest first; between equals, what already exists
  const order = slots.map((_, i) => i).sort((a, b) => slots[a]!.distance - slots[b]!.distance || Number(slots[b]!.alive) - Number(slots[a]!.alive));
  for (const i of order) {
    const { distance, alive: exists } = slots[i]!;
    const visible = distance === 0;
    const wanted = visible || (alive < MAX_ALIVE && distance <= (exists ? KEEP_WITHIN : LOAD_WITHIN));
    if (!wanted) continue;
    alive++;
    states[i] = visible && !hidden ? "running" : "paused";
  }
  return states;
}

export type Slot = { element: HTMLElement; alive: () => boolean; set: (state: State) => void };

const slots = new Set<Slot>();
let frame = 0;

function update() {
  frame = 0;
  const list = [...slots];
  const height = window.innerHeight || 1;
  const states = plan(
    list.map((slot) => {
      const { top, bottom } = slot.element.getBoundingClientRect();
      return { distance: Math.max(0, top - height, -bottom) / height, alive: slot.alive() };
    }),
    document.hidden,
  );
  // free first, then create: never more alive than planned, even for a moment
  list.forEach((slot, i) => states[i] === "unloaded" && slot.set("unloaded"));
  list.forEach((slot, i) => states[i] !== "unloaded" && slot.set(states[i]!));
}
const schedule = () => { frame ||= requestAnimationFrame(update); };

/** Puts a slot under this management; returns how to take it out again. */
export function manage(slot: Slot): () => void {
  if (!slots.size) {
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    document.addEventListener("visibilitychange", update); // no frames run in a hidden tab, so not scheduled
  }
  slots.add(slot);
  schedule();
  return () => {
    slots.delete(slot);
    if (slots.size) return schedule();
    window.removeEventListener("scroll", schedule);
    window.removeEventListener("resize", schedule);
    document.removeEventListener("visibilitychange", update);
    cancelAnimationFrame(frame);
    frame = 0;
  };
}
