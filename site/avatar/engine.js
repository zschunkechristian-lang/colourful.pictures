// The live avatar: a character whose parts react to a swarm that follows the mouse.
// It draws on one canvas laid over the whole hero section, so the swarm can roam over
// the text side too (the text stays on top). The character is framed in the media box.
// Loaded on demand by components/Avatar.tsx, so three.js stays out of the main bundle.
import * as THREE from 'three';
import { SWARM, SIM } from './config.js';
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
const OBJECT_COUNT = SWARM.count;
const REST = 1e-6;

const atRest = (p) => p.offset.lengthSq() < REST && p.velocity.lengthSq() < REST
  && p.omega.lengthSq() < REST && 1 - Math.abs(p.twist.w) < REST;

// `section` receives the canvas and the pointer events, `box` is where the character sits
// (a positioned child of `section`). Rejects if WebGL or an asset is unavailable.
export async function createAvatar({ section, box, onLost }) {
  // phones and tablets: fewer objects, no ambient occlusion, lower resolution
  const lite = matchMedia('(max-width: 991px), (pointer: coarse)').matches;
  SWARM.count = Math.round(OBJECT_COUNT * (lite ? 0.5 : 1));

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

  const swarm = new Swarm(scene);
  let dirty = true; // draw even though nothing moves

  // --- size and framing --------------------------------------------------------
  function resize() {
    const width = section.clientWidth, height = box.offsetHeight;
    if (!width || !height || !box.offsetWidth) return;

    const ratio = Math.min(devicePixelRatio, lite ? 1.5 : 2, Math.sqrt(MAX_PIXELS / (width * height)));
    renderer.setPixelRatio(ratio);
    renderer.setSize(width, height);
    pipeline.setSize(width, height);
    canvas.style.top = `${box.offsetTop}px`;

    const fit = Math.max(1, 0.8 / (box.offsetWidth / height)); // keep the character visible in narrow boxes
    const unit = height / (VIEW_HEIGHT * fit); // pixels per scene unit
    const centerX = box.offsetLeft + box.offsetWidth / 2, centerY = height / 2; // character, in canvas pixels
    camera.left = -centerX / unit;
    camera.right = (width - centerX) / unit;
    camera.top = centerY / unit;
    camera.bottom = -(height - centerY) / unit;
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
    return Math.abs(ndc.x) <= 1 && Math.abs(ndc.y) <= 1;
  }

  function follow() {
    if (swarm.following) swarm.target.copy(point);
    else swarm.enter(point, outward);
  }

  function leave() {
    clearTimeout(tapTimer);
    if (swarm.following) swarm.leave(outward, 12);
  }

  const handlers = {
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
      tapTimer = setTimeout(leave, TAP_HOLD_MS);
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
    if (entries[entries.length - 1].isIntersecting) {
      last = performance.now();
      dirty = true;
      renderer.setAnimationLoop(frame);
    } else {
      renderer.setAnimationLoop(null);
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
      scene.traverse((object) => {
        object.geometry?.dispose();
        object.material?.dispose();
      });
      keyLight.dispose();
      environment.dispose();
      pipeline.dispose();
      renderer.dispose();
      renderer.forceContextLoss(); // browsers allow only a few live WebGL contexts
      canvas.remove();
    },
  };
}
