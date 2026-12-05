// The live avatar, in a hero section with `"avatar": true` and in the footer. The server renders the flat
// background colour; the browser then loads three.js and the model and draws over it.
// Where that is not wanted or not possible, the section's video is shown as before.
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { LIGHT } from "../avatar/config.js";
import type { Media } from "../lib/assets";
import { MediaView } from "./Media";

/** `lazy`: wait until the slot is nearly on screen before fetching three.js and the model. */
export function Avatar({ media, lazy }: { media: Media | null; lazy?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  const [fallback, setFallback] = useState(false);

  useEffect(() => {
    const el = box.current;
    const slot = el?.parentElement; // .hero__media / .footer__media
    const section = slot?.parentElement; // .avatar-stage
    if (!slot || !section) return;
    // reduced motion and data saver get the video's still frame instead (see useLazyVideo)
    const saveData = !!(navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
    if (saveData || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return setFallback(true);

    let gone = false;
    let avatar: { dispose: () => void } | undefined;
    const release = () => { avatar?.dispose(); avatar = undefined; };
    const fail = (error: unknown) => {
      console.warn("Live avatar unavailable, showing the video instead.", error);
      release();
      if (!gone) setFallback(true);
    };
    const start = () => {
      import("../avatar/engine.js")
        .then(({ createAvatar }) => createAvatar({ section, box: slot, onLost: () => fail("WebGL context lost") }))
        .then((created) => {
          if (gone) return created.dispose();
          avatar = created;
          if (import.meta.env.DEV) (window as unknown as { __avatar?: unknown }).__avatar = created;
        })
        .catch(fail);
    };
    let near: IntersectionObserver | undefined;
    if (lazy) {
      near = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) { near!.disconnect(); start(); } }, { rootMargin: "600px" });
      near.observe(slot);
    } else start();
    return () => { gone = true; near?.disconnect(); release(); };
  }, [lazy]);

  if (fallback) return <MediaView media={media} resume />;
  return <div ref={box} className="avatar" role="img" aria-label={media?.alt || "Animated avatar"} style={{ "--avatar-bg": LIGHT.background } as CSSProperties} />;
}
