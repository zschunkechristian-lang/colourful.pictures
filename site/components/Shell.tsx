import { useEffect, useRef, useState } from "react";
import homeSvg from "../assets/nav-home.svg?raw";
import playSvg from "../assets/nav-play.svg?raw";
import infoSvg from "../assets/nav-info.svg?raw";
import mailSvg from "../assets/nav-mail.svg?raw";
import contactSvg from "../assets/contact-vertical.svg?raw";

const Svg = ({ src }: { src: string }) => <span style={{ display: "contents" }} dangerouslySetInnerHTML={{ __html: src }} />;

type Theme = "light" | "dark";

const EYE_OUTLINE = "M0 8L3.07945 4.30466C4.29638 2.84434 6.09909 2 8 2C9.90091 2 11.7036 2.84434 12.9206 4.30466L16 8L12.9206 11.6953C11.7036 13.1557 9.90091 14 8 14C6.09909 14 4.29638 13.1557 3.07945 11.6953L0 8Z";
const SHUT_MS = 1000; // how long the eye stays closed while the background fades

/** Light/dark toggle, drawn as an eye: the pupil follows the cursor, the lid blinks as the theme flips.
 *  Follows the system theme until the visitor picks one. */
function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>("light");
  const lid = useRef<SVGRectElement>(null);
  const hole = useRef<SVGCircleElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const eye = useRef({ x: 0, y: 0, tx: 0, ty: 0, open: 1, target: 1, busy: false, onShut: null as null | (() => void) });

  useEffect(() => {
    const read = () => setTheme((document.documentElement.dataset.theme as Theme | undefined) ?? (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
    read();
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    mq.addEventListener("change", read);
    return () => mq.removeEventListener("change", read);
  }, []);

  useEffect(() => {
    const e = eye.current;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const move = (ev: PointerEvent) => {
      if (ev.pointerType !== "mouse" || still || !svg.current) return;
      const r = svg.current.getBoundingClientRect();
      const dx = ev.clientX - (r.left + r.width / 2), dy = ev.clientY - (r.top + r.height / 2);
      const d = Math.hypot(dx, dy) || 1, k = Math.min(d / 260, 1);
      e.tx = (dx / d) * 2.6 * k;
      e.ty = (dy / d) * 1.4 * k;
    };
    const leave = () => { e.tx = 0; e.ty = 0; };
    window.addEventListener("pointermove", move);
    document.documentElement.addEventListener("pointerleave", leave);
    let raf = 0;
    const tick = () => {
      e.x += (e.tx - e.x) * 0.16;
      e.y += (e.ty - e.y) * 0.16;
      e.open += (e.target - e.open) * 0.38;
      if (e.onShut && e.open < 0.02) {
        e.open = 0;
        const done = e.onShut;
        e.onShut = null;
        done();
      }
      hole.current?.setAttribute("cx", (8 + e.x).toFixed(3));
      hole.current?.setAttribute("cy", (8 + e.y).toFixed(3));
      // the lid clips the shape top and bottom around the centre line; the eye itself keeps its proportions
      lid.current?.setAttribute("y", (8 - 7 * e.open).toFixed(3));
      lid.current?.setAttribute("height", (14 * e.open).toFixed(3));
      raf = requestAnimationFrame(tick);
    };
    tick();
    return () => { cancelAnimationFrame(raf); window.removeEventListener("pointermove", move); document.documentElement.removeEventListener("pointerleave", leave); };
  }, []);

  const apply = () => {
    const root = document.documentElement;
    const system = window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    const current = (root.dataset.theme as Theme | undefined) ?? system;
    const next: Theme = current === "dark" ? "light" : "dark";
    root.dataset.theme = next;
    setTheme(next);
    try { localStorage.setItem("theme", next); } catch {}
  };
  const toggle = () => {
    const e = eye.current;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return apply();
    if (e.busy) return;
    e.busy = true;
    e.target = 0; // clip the eye until it is shut completely
    e.onShut = () => {
      apply(); // flip the theme while the eye is closed
      setTimeout(() => { e.target = 1; e.busy = false; }, SHUT_MS);
    };
  };
  return (
    <div className="nav__theme">
      <button onClick={toggle} aria-label="Dark mode" aria-pressed={theme === "dark"}>
        <svg ref={svg} viewBox="0 0 16 16">
          <defs>
            <mask id="eye-pupil" maskUnits="userSpaceOnUse" x="0" y="0" width="16" height="16">
              <rect width="16" height="16" fill="#fff" />
              <circle ref={hole} cx="8" cy="8" r="3" fill="#000" />
            </mask>
            <clipPath id="eye-lid">
              <rect ref={lid} x="0" y="1" width="16" height="14" />
            </clipPath>
          </defs>
          <path d={EYE_OUTLINE} mask="url(#eye-pupil)" clipPath="url(#eye-lid)" />
        </svg>
      </button>
    </div>
  );
}

/** Custom dot cursor. Only activates once a real mouse is detected (not touch). */
export function Cursor() {
  useEffect(() => {
    const el = document.querySelector<HTMLElement>(".custom-cursor")!;
    const interactive = 'a, button, input, textarea, select, [role="button"]';
    let active = false;
    const move = (e: MouseEvent) => { el.style.left = `${e.clientX}px`; el.style.top = `${e.clientY}px`; };
    const over = (e: MouseEvent) => ((e.target as Element).closest?.(interactive) ? el.classList.add("hover") : el.classList.remove("hover"));
    const activate = (e: PointerEvent) => {
      if (active) return;
      active = true;
      document.body.classList.add("has-fine-pointer");
      el.style.left = `${e.clientX}px`;
      el.style.top = `${e.clientY}px`;
      document.addEventListener("mousemove", move, true);
      document.addEventListener("mouseover", over);
    };
    const deactivate = () => {
      if (!active) return;
      active = false;
      document.body.classList.remove("has-fine-pointer");
      el.classList.remove("hover");
      document.removeEventListener("mousemove", move, true);
      document.removeEventListener("mouseover", over);
    };
    // A trackpad on iPadOS reports pointerType "mouse"; a finger reports "touch".
    const ptr = (e: PointerEvent) => {
      if (e.pointerType === "mouse") activate(e);
      else if (e.type === "pointerdown" && e.pointerType === "touch") deactivate();
    };
    window.addEventListener("pointerdown", ptr, true);
    window.addEventListener("pointermove", ptr, true);
    window.addEventListener("touchstart", deactivate, true);
    return () => {
      window.removeEventListener("pointerdown", ptr, true);
      window.removeEventListener("pointermove", ptr, true);
      window.removeEventListener("touchstart", deactivate, true);
      deactivate();
    };
  }, []);
  return <div className="custom-cursor" />;
}

/** Lenis smooth scrolling on non-touch devices, wired into ScrollTrigger. */
export function useSmoothScroll(enabled = true) {
  useEffect(() => {
    if (!enabled) return;
    if (window.matchMedia("(hover: none) and (pointer: coarse)").matches) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return; // native scrolling for reduced-motion visitors
    let destroy = () => {};
    let cancelled = false;
    (async () => {
      const [{ default: Lenis }, { ScrollTrigger }] = await Promise.all([import("lenis"), import("gsap/ScrollTrigger")]);
      if (cancelled) return;
      const lenis = new Lenis({ autoRaf: true, anchors: true, allowNestedScroll: true, naiveDimensions: true, stopInertiaOnNavigate: true });
      lenis.on("scroll", ScrollTrigger.update);
      (window as unknown as { __lenis?: unknown }).__lenis = lenis; // lib/page-motion.ts resets it on navigation
      destroy = () => { (window as unknown as { __lenis?: unknown }).__lenis = undefined; lenis.destroy(); };
    })();
    return () => {
      cancelled = true;
      destroy();
    };
  }, [enabled]);
}

/** `contactHref`: where the vertical artwork leads; the footer, except on pages that have none. */
export function Nav({ current = "", contactHref = "#contact" }: { current?: string; contactHref?: string }) {
  const link = (href: string, svg: string, label: string) => (
    <a className="nav__link" href={href} aria-label={label} aria-current={current === href ? "page" : undefined}>
      <Svg src={svg} />
    </a>
  );
  return (
    <nav className="nav">
      <div className="nav__links">
        {link("/", homeSvg, "Home")}
        {link("/play", playSvg, "Play")}
        {link("/info", infoSvg, "Info")}
        {link("mailto:hello@colourful.pictures", mailSvg, "Mail")}
      </div>
      <ThemeToggle />
      <div className="nav__contact">
        <a href={contactHref} aria-label="Get in touch">
          <Svg src={contactSvg} />
        </a>
      </div>
    </nav>
  );
}
