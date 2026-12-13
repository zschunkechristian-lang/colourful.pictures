// The interactive block of shapes (experience/blocks), as a section of a page or on its own page.
import { useEffect, useRef } from "react";
import { ExperimentSlot } from "./ExperimentSlot";

const load = () => import("../experience/blocks/block-field").then((m) => m.createBlockField);

/** `tune`: show the sliders for every setting (the block then stays loaded). */
export function Blocks({ tune }: { tune?: boolean }) {
  if (tune) return <TunedBlocks />;
  return <ExperimentSlot load={load} label="An interactive block of coloured shapes" />;
}

function TunedBlocks() {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let dispose: (() => void) | undefined;
    let gone = false;
    import("../experience/blocks/tune").then(({ createTunePanel }) => {
      if (!gone && box.current) dispose = createTunePanel(box.current);
    });
    return () => {
      gone = true;
      dispose?.();
    };
  }, []);
  return <div ref={box} className="experiment" />;
}
