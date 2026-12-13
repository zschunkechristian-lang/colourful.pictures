// A place on a page for an interactive experiment (lib/experiments.ts). Its code is only downloaded
// when it first comes near the screen; far away it is replaced by a picture of itself.
import { useEffect, useRef } from "react";
import { manage, type Experiment, type ExperimentFactory } from "../lib/experiments";

/** `load` fetches the experiment's code; it has to be the same function on every render. */
export function ExperimentSlot({ load, label }: { load: () => Promise<ExperimentFactory>; label: string }) {
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = box.current;
    if (!element) return;
    let experiment: Experiment | undefined;
    let poster: HTMLImageElement | undefined;
    let saved: unknown;
    let paused = false;
    let loading = false;
    let wanted = false;
    let gone = false;
    let failed = false;

    const dropPoster = () => {
      if (!poster) return;
      URL.revokeObjectURL(poster.src);
      poster.remove();
      poster = undefined;
    };

    async function create() {
      loading = true;
      try {
        const factory = await load();
        if (gone || !wanted) return;
        const created = (experiment = factory(element!, saved));
        if (paused) created.pause();
        created.ready.then(() => { if (experiment === created) dropPoster(); });
      } catch (error) {
        failed = true; // e.g. no WebGL: leave the slot empty rather than trying on every scroll
        console.warn("Experiment unavailable.", error);
      } finally {
        loading = false;
      }
    }

    function unload() {
      if (!experiment) return;
      const old = experiment;
      experiment = undefined;
      const picture = old.snapshot(); // captured now, encoded later
      saved = old.save();
      old.dispose();
      picture.then((blob) => {
        if (!blob || gone || experiment) return;
        dropPoster();
        poster = new Image();
        poster.src = URL.createObjectURL(blob);
        poster.alt = "";
        poster.className = "experiment__poster";
        element!.appendChild(poster);
      });
    }

    const release = manage({
      element,
      alive: () => !!experiment || loading,
      set(state) {
        wanted = state !== "unloaded";
        paused = state === "paused";
        if (!wanted) return unload();
        if (experiment) return paused ? experiment.pause() : experiment.resume();
        if (!loading && !failed) create();
      },
    });

    return () => {
      gone = true;
      release();
      experiment?.dispose();
      experiment = undefined;
      dropPoster();
    };
  }, [load]);

  return <div ref={box} className="experiment" role="img" aria-label={label} />;
}
