// The live avatar: a character whose parts react to a swarm that follows the mouse.
// It draws on one canvas laid over the whole hero section, so the swarm can roam over
// the text side too (the text stays on top). The character is framed in the media box.
// Loaded on demand by components/Avatar.tsx, so three.js stays out of the main bundle.
import * as THREE from 'three';
import { SWARM, SIM, MODE } from './config.js';
import { addKeyLight, loadEnvironment, applyLighting } from './look.js';
import { loadCharacter, HEAD_CENTER } from './character.js';
import { massProperties } from './mass.js';
import { Part } from './parts.js';
import { Swarm } from './swarm.js';
import { createPipeline } from './postprocess.js';
import { createPartCollisions } from './partCollisions.js';

// framing of the character inside the media box, matching the original portrait render
const VIEW_HEIGHT = 5.65, VIEW_CENTER = { x: 0.05, y: -0.49 };
const MAX_PIXELS = 3e6; // keeps large high-density screens affordable
const TAP_HOLD_MS = 2200; // touch: how long the swarm stays after a tap
const TILT_RANGE = 22;    // tilt: degrees from the middle to the edge of the canvas
const TILT_SMOOTH = 0.2;  // tilt: share of the remaining distance covered per sensor reading
const TILT_DRIFT = 0.002; // tilt: how fast the middle follows the way the phone is held
const CLICK_MODE = MODE === 'click'; // see config.js
const BLEED = 24; // px the canvas reaches below the box; the cut-off edge (and the blur's fade) stays out of sight
const REST = 1e-6;

const atRest = (p) => p.offset.lengthSq() < REST && p.velocity.lengthSq() < REST
  && p.omega.lengthSq() < REST && 1 - Math.abs(p.twist.w) < REST;

// `section` receives the canvas and the pointer events, `box` is where the character sits
// (a positioned child of `section`). Rejects if WebGL or an asset is unavailable.
export async function createAvatar({ section, box, onLost }) {
  // phones and tablets: fewer objects, no ambient occlusion, lower resolution
  const lite = matchMedia('(max-width: 991px), (pointer: coarse)').matches;

  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true }); // throws without WebGL 2
  const scene = new THREE.Scene();
  let definitions, environment;
  try {
    [definitions, environment] = await Promise.all([loadCharacter(), loadEnvironment()]);
  } catch (error) {
    renderer.dispose();
    renderer.forceContextLoss();
    throw error;
  }

  const canvas = renderer.domElement;
  canvas.setAttribute('aria-hidden', 'true');
  section.appendChild(canvas);

  scene.environment = environment;
  const keyLight = addKeyLight(renderer, scene);
  applyLighting(renderer, scene, keyLight);

  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 5, 40);
  camera.position.set(VIEW_CENTER.x, VIEW_CENTER.y, 20);
  const pipeline = createPipeline(renderer, scene, camera);
  pipeline.apply({ ambientOcclusion: !lite });

  const headMass = massProperties(definitions.find((d) => d.name === 'head').geometries[0]).volume;
  const parts = definitions.map((d) => new Part(d, headMass));
  parts.forEach((p) => scene.add(p.object));
  const collideParts = createPartCollisions(parts);

  const swarm = CLICK_MODE
    ? new Swarm(scene, { persistent: true })
    : new Swarm(scene, { count: Math.round(SWARM.count * (lite ? 0.5 : 1)) }); // phones: half as many
  let dirty = true; // draw even though nothing moves

  // --- size and framing --------------------------------------------------------
  function resize() {
    const width = section.clientWidth, height = box.offsetHeight;
    if (!width || !height || !box.offsetWidth) return;

    const full = height + BLEED; // the character carries on below the box, hidden by the clip
    const ratio = Math.min(devicePixelRatio, lite ? 1.5 : 2, Math.sqrt(MAX_PIXELS / (width * full)));
    renderer.setPixelRatio(ratio);
    renderer.setSize(width, full);
    pipeline.setSize(width, full);
    canvas.style.setProperty('--bleed', `${BLEED}px`); // the stylesheet clips the strip off
    canvas.style.top = `${box.offsetTop}px`;
    placeStartButton();

    const fit = Math.max(1, 0.8 / (box.offsetWidth / height)); // keep the character visible in narrow boxes
    const unit = height / (VIEW_HEIGHT * fit); // pixels per scene unit
    const centerX = box.offsetLeft + box.offsetWidth / 2, centerY = height / 2; // character, in canvas pixels
    camera.left = -centerX / unit;
    camera.right = (width - centerX) / unit;
    camera.top = centerY / unit;
    camera.bottom = -(full - centerY) / unit;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();

    swarm.view = {
      x: width / 2 / unit,
      y: height / 2 / unit,
      center: { x: VIEW_CENTER.x + (width / 2 - centerX) / unit, y: VIEW_CENTER.y },
    };
    dirty = true;
  }

  // --- pointer -> invisible x/y plane through the character ---------------------
  const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -HEAD_CENTER.z);
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const point = new THREE.Vector3(), outward = new THREE.Vector3(1, 0, 0);
  let mouse = null; // last mouse position, to follow along while the page scrolls
  let pressed = null, tapTimer = 0;

  // false when the position is not over the canvas
  function project({ clientX, clientY }) {
    const rect = canvas.getBoundingClientRect();
    ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, 1 - ((clientY - rect.top) / rect.height) * 2);
    raycaster.setFromCamera(ndc, camera);
    raycaster.ray.intersectPlane(plane, point);
    // direction from the character to the pointer, used for entering and leaving
    outward.subVectors(point, HEAD_CENTER).setZ(0);
    if (outward.lengthSq() < 1e-6) outward.set(1, 0, 0);
    outward.normalize();
    return Math.abs(ndc.x) <= 1 && Math.abs(ndc.y) <= 1 && clientY <= rect.bottom - BLEED;
  }

  function follow() {
    if (swarm.following) swarm.target.copy(point);
    else swarm.enter(point, outward);
  }

  function leave() {
    clearTimeout(tapTimer);
    if (swarm.following) swarm.leave(outward, 12);
  }

  // --- start button (experiment: on every device) ---
  let startButton = null;
  if (CLICK_MODE || matchMedia('(pointer: coarse)').matches) {
    startButton = document.createElement('button');
    startButton.type = 'button';
    startButton.className = 'avatar-start';
    startButton.textContent = 'tap to give me ideas';
    section.classList.add('avatar-stage--idle');
    section.appendChild(startButton);
    placeStartButton();
  }

  // dead centre of the avatar box, which is where the character stands
  function placeStartButton() {
    if (!startButton) return;
    startButton.style.left = `${box.offsetLeft + box.offsetWidth / 2}px`;
    startButton.style.top = `${box.offsetTop + box.offsetHeight / 2}px`;
  }

  // --- tilt (phones): the swarm follows how the phone is held ----------------------
  // Needs HTTPS. iOS asks for permission, and only from a tap; Android just allows it.
  const touchDevice = matchMedia('(pointer: coarse)').matches;
  let tiltOn = false, tiltAsked = false, visible = true;
  let base = null, tiltX = 0.5, tiltY = 0.5; // base: how the phone was held; tilt: 0..1 across the canvas

  function onOrientation(event) {
    if (event.beta == null || event.gamma == null || !visible) return;
    // work out left-right and front-back tilt for the way the screen is turned
    let h = event.gamma, v = event.beta;
    switch (screen.orientation?.angle ?? 0) {
      case 90: [h, v] = [event.beta, -event.gamma]; break;
      case 180: [h, v] = [-event.gamma, -event.beta]; break;
      case 270: [h, v] = [-event.beta, event.gamma]; break;
    }
    if (!base) base = { h, v };
    base.h += (h - base.h) * TILT_DRIFT; // a new way of holding the phone becomes the middle
    base.v += (v - base.v) * TILT_DRIFT;
    const goalX = 0.5 + (h - base.h) / (2 * TILT_RANGE);
    const goalY = 0.5 + (v - base.v) / (2 * TILT_RANGE);
    tiltX += (Math.min(Math.max(goalX, 0), 1) - tiltX) * TILT_SMOOTH;
    tiltY += (Math.min(Math.max(goalY, 0), 1) - tiltY) * TILT_SMOOTH;
    const rect = canvas.getBoundingClientRect();
    project({ clientX: rect.left + tiltX * rect.width, clientY: rect.top + tiltY * rect.height });
    follow();
  }

  async function enableTilt() {
    if (tiltOn || tiltAsked || !touchDevice || !('DeviceOrientationEvent' in window)) return;
    tiltAsked = true; // ask once: a "no" stays a "no" until the page is reloaded
    try {
      if (typeof DeviceOrientationEvent.requestPermission === 'function'
        && await DeviceOrientationEvent.requestPermission() !== 'granted') return;
    } catch { return; }
    tiltOn = true;
    clearTimeout(tapTimer);
    addEventListener('deviceorientation', onOrientation);
    addEventListener('orientationchange', resetTilt);
  }

  function resetTilt() { base = null; }

  // a small ring where the tap landed; it removes itself when its animation ends
  function showTap({ clientX, clientY }) {
    const rect = section.getBoundingClientRect();
    const ring = document.createElement('span');
    ring.className = 'avatar-tap';
    ring.setAttribute('aria-hidden', 'true');
    ring.style.left = `${clientX - rect.left}px`;
    ring.style.top = `${clientY - rect.top}px`;
    ring.addEventListener('animationend', () => ring.remove());
    section.appendChild(ring);
  }

  const handlers = {
    click(event) {
      enableTilt(); // must run inside the tap for iOS to show its prompt
      if (event.target.closest?.('a, input, textarea, select')) return;
      // the first click anywhere on the stage starts it, and already adds shapes
      if (startButton) {
        section.classList.remove('avatar-stage--idle');
        startButton.remove();
        startButton = null;
      }
      if (!CLICK_MODE || event.target.closest?.('button:not(.avatar-start)')) return;
      // experiment: every click or tap on the canvas adds 1-5 shapes
      if (!project(event)) return;
      for (let n = 1 + Math.floor(Math.random() * 5); n > 0; n--) swarm.add(point, SWARM.max);
      follow();
      showTap(event);
      dirty = true;
    },
    pointermove(event) {
      if (event.pointerType === 'touch') return; // a finger moving is scrolling the page
      mouse = { clientX: event.clientX, clientY: event.clientY };
      if (project(mouse)) follow();
      else leave();
    },
    pointerleave(event) {
      if (event.pointerType === 'touch') return;
      mouse = null;
      project(event);
      leave();
    },
    // touch: a tap calls the swarm over for a moment
    pointerdown(event) {
      pressed = event.pointerType === 'touch' ? { x: event.clientX, y: event.clientY } : null;
    },
    pointerup(event) {
      if (!pressed || Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) > 10) return;
      pressed = null;
      if (!project(event)) return;
      clearTimeout(tapTimer);
      follow();
      if (!tiltOn) tapTimer = setTimeout(leave, TAP_HOLD_MS);
    },
  };
  for (const [type, handler] of Object.entries(handlers)) section.addEventListener(type, handler);

  const onScroll = () => {
    if (!mouse) return;
    if (project(mouse)) follow();
    else leave();
  };
  const onBlur = () => { mouse = null; leave(); };
  addEventListener('scroll', onScroll, { passive: true });
  addEventListener('blur', onBlur);

  // --- loop with fixed physics step ---------------------------------------------
  let time = 0, accumulator = 0, last = performance.now();

  function advance(seconds) {
    accumulator += seconds;
    while (accumulator >= SIM.step) {
      time += SIM.step;
      for (const p of parts) p.step(SIM.step);
      collideParts();
      swarm.step(parts, time, SIM.step);
      accumulator -= SIM.step;
    }
    for (const p of parts) p.sync();
    swarm.sync(seconds);
    pipeline.render();
    canvas.setAttribute('data-ready', '');
  }

  function frame(now) {
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    // nothing is moving: keep the last picture and spare the GPU
    if (!dirty && !swarm.active && parts.every(atRest)) return;
    dirty = false;
    advance(Math.max(dt, 0));
  }

  const resizeObserver = new ResizeObserver(resize);
  resizeObserver.observe(section);
  resizeObserver.observe(box);
  resize();

  // no work while the hero is scrolled out of view
  const viewObserver = new IntersectionObserver((entries) => {
    // a fast jump can deliver several changes at once: only the newest one counts
    visible = entries[entries.length - 1].isIntersecting;
    if (visible) {
      last = performance.now();
      dirty = true;
      renderer.setAnimationLoop(frame);
    } else {
      renderer.setAnimationLoop(null);
      if (tiltOn) leave();
    }
  });
  viewObserver.observe(canvas);

  const onContextLost = () => onLost?.();
  canvas.addEventListener('webglcontextlost', onContextLost);

  return {
    parts,
    swarm,
    advance, // for testing: moves time on and draws
    dispose() {
      renderer.setAnimationLoop(null);
      clearTimeout(tapTimer);
      resizeObserver.disconnect();
      viewObserver.disconnect();
      canvas.removeEventListener('webglcontextlost', onContextLost);
      for (const [type, handler] of Object.entries(handlers)) section.removeEventListener(type, handler);
      removeEventListener('scroll', onScroll);
      removeEventListener('blur', onBlur);
      removeEventListener('deviceorientation', onOrientation);
      removeEventListener('orientationchange', resetTilt);
      scene.traverse((object) => {
        object.geometry?.dispose();
        object.material?.dispose();
      });
      startButton?.remove();
      section.querySelectorAll('.avatar-tap').forEach((ring) => ring.remove());
      section.classList.remove('avatar-stage--idle');
      keyLight.dispose();
      environment.dispose();
      pipeline.dispose();
      renderer.dispose();
      renderer.forceContextLoss(); // browsers allow only a few live WebGL contexts
      canvas.remove();
    },
  };
}
