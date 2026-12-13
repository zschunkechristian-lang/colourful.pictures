// A block of shapes on a grid: one shape per cell, some cells left empty by 3D noise, every shape
// turned in 90 degree steps. The cursor turns the shapes around it by another quarter turn. A click
// takes away the front shape under it, or fills that spot again if it is empty all the way through.
import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { GTAOPass } from "three/addons/postprocessing/GTAOPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { ImprovedNoise } from "three/addons/math/ImprovedNoise.js";
import { SHAPES } from "./shapes";
import { GRADIENTS, gradientAtlas } from "./gradients";
// lit like the avatar: same HDRI, key light direction and output stage
import { LIGHT } from "../../avatar/config.js";
import { loadEnvironment } from "../../avatar/look.js";
import type { Experiment } from "../../lib/experiments";
import { OutputShader } from "../../avatar/postprocess.js";

export const TONE_MAPPINGS = {
  none: THREE.NoToneMapping,
  neutral: THREE.NeutralToneMapping,
  agx: THREE.AgXToneMapping,
  filmic: THREE.ACESFilmicToneMapping,
};

/** Every setting. Open /blocks?tune to try them with sliders, then paste "Copy settings" over this. */
export const DEFAULTS = {
  // block (changing these rebuilds it)
  /** Rough size of a cell on screen, in CSS pixels. The nearest whole number of columns and rows
   *  is used, and the cells are stretched a little so the block meets the frame on all sides. */
  cellSize: 72,
  layers: 5,
  /** A new pattern on every page load. Put a number here to keep one (the panel shows the current one). */
  seed: 1 + Math.floor(Math.random() * 999),
  /** Share of cells kept (0..1). */
  fill: 0.8,
  /** Size of the holes: lower values make bigger clumps. */
  noiseScale: 0.33,
  /** Thins out the cells near the outline: 0 = the block reaches the frame, 1 = ragged outline. */
  edgeFray: 1,

  // cursor
  /** Cursor radius, in cells. */
  radius: 2.5,
  /** Duration of one quarter turn, in ms. */
  turnMs: 700,
  /** How long the turn takes to travel to the edge of the radius, in ms. */
  rippleMs: 160,

  // click
  /** Share of the depth that gets a shape when an empty spot is clicked (at least one does). */
  refill: 0.65,
  /** How long a shape takes to appear or vanish, in ms. */
  popMs: 350,

  // material
  roughness: 0.38,
  metalness: 0,
  clearcoat: 0.4,
  clearcoatRoughness: 0.2,
  /** Oil-film colour shift, 0 = off. */
  iridescence: 0,
  /** How hard the three gradient projections meet: low blends them, high keeps them apart. */
  blendSharpness: 4,
  /** How much the layers further back are darkened. */
  depthShade: 0.3,

  // light that casts the shadows
  keyIntensity: 2.4,
  keyColor: "#ffffff",
  /** Degrees left (negative) or right of the camera, and above the horizon. */
  keyAzimuth: -38,
  keyElevation: 38,
  shadowSoftness: LIGHT.shadowSoftness as number,
  // soft light from the front: the HDRI has little from that side, where the flat faces look
  fillIntensity: 0.8,
  fillAzimuth: 9,
  fillElevation: 17,
  // the avatar's HDRI
  hdriIntensity: LIGHT.intensity as number,
  hdriRotation: LIGHT.rotation as number,
  exposure: LIGHT.exposure as number,
  toneMapping: "neutral" as keyof typeof TONE_MAPPINGS,

  // bounce light: each shape picks up colour from the shapes in the cells around it
  /** Strength, 0 = off. */
  bounce: 4,
  /** How far a shape's colour carries, in cells (at most 1.5, the cells touching). */
  bounceReach: 1.5,
  /** 0: only surfaces facing a neighbour pick up its colour. 1: it spills round to the sides too. */
  bounceWrap: 0.8,
  /** 0: physical, a surface only reflects colours it has itself. 1: the neighbour's colour shows on anything. */
  bounceTint: 0.35,

  // ambient occlusion: strength (0 = off), reach in cells, contrast
  aoStrength: 1,
  aoRadius: 1,
  aoScale: 1.8,
};
export type BlockOptions = Partial<typeof DEFAULTS>;

/** Rendering more pixels than this costs a lot and shows little (the avatar draws the same line). */
const MAX_PIXELS = 3e6;

/** The block as the visitor left it, to rebuild it after it was unloaded. */
type Saved = {
  columns: number;
  rows: number;
  layers: number;
  seed: number;
  shapes: { cell: [number, number, number]; shape: number; gradient: number; rotation: number[] }[];
};

type Item = {
  mesh: THREE.InstancedMesh;
  /** Which of SHAPES this is. */
  shape: number;
  index: number;
  position: THREE.Vector3;
  from: THREE.Quaternion;
  to: THREE.Quaternion;
  /** When the running turn starts (ms); null while at rest. */
  start: number | null;
  inside: boolean;
  /** Its place in the grid, and its gradient's mean colour (what it throws onto its neighbours). */
  cell: [number, number, number];
  gradient: number;
  colour: THREE.Color;
  /** When it starts to grow in, or to shrink away (ms); null otherwise. */
  born: number | null;
  dying: number | null;
};

/** Small seeded random generator, so a seed always builds the same block. */
function mulberry32(seed: number) {
  return () => {
    let t = (seed += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type GradientUniforms = {
  uSharpness: { value: number };
  uDepthShade: { value: number };
  /** One texel a cell: the colour standing there (black if empty). */
  uCells: { value: THREE.Data3DTexture | null };
  uBounce: { value: number };
  uReach: { value: number };
  uWrap: { value: number };
  uTint: { value: number };
};

/** Standard lit material whose colour is a gradient projected onto the shape from all three axes.
 *  The projection is in the shape's own space, so the colours turn with it. */
function gradientMaterial(atlas: THREE.Texture, uniforms: GradientUniforms) {
  const material = new THREE.MeshPhysicalMaterial({ side: THREE.DoubleSide });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uAtlas = { value: atlas };
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>
        attribute vec2 aGradient; // x: row in the atlas, y: depth (0 back, 1 front)
        varying vec2 vGradient;
        varying vec3 vCellPos;
        varying vec3 vCellNormal;
        varying vec3 vGridPos;    // in cells, from the first cell of the block
        varying vec3 vGridNormal;
        flat varying ivec3 vOwnCell;
        uniform highp sampler3D uCells;`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>
        vGradient = aGradient;
        vCellPos = position;
        vCellNormal = normal;
        vec3 halfGrid = (vec3(textureSize(uCells, 0)) - 1.0) * 0.5;
        vGridPos = (instanceMatrix * vec4(position, 1.0)).xyz + halfGrid;
        vGridNormal = mat3(instanceMatrix) * normal;
        vOwnCell = ivec3(floor(instanceMatrix[3].xyz + halfGrid + 0.5));`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>
        uniform sampler2D uAtlas;
        uniform float uSharpness, uDepthShade;
        uniform highp sampler3D uCells;
        uniform float uBounce, uReach, uWrap, uTint;
        varying vec3 vGridPos;
        varying vec3 vGridNormal;
        flat varying ivec3 vOwnCell;
        // light thrown back by the cells touching this one
        vec3 bounceAt(vec3 p, vec3 n) {
          ivec3 size = textureSize(uCells, 0);
          vec3 light = vec3(0.0);
          for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
            ivec3 c = vOwnCell + ivec3(x, y, z);
            if ((x == 0 && y == 0 && z == 0) || any(lessThan(c, ivec3(0))) || any(greaterThanEqual(c, size))) continue;
            vec3 to = vec3(c) - p;
            float dist = length(to);
            float near = max(0.0, 1.0 - dist / uReach);
            float facing = clamp((dot(n, to / max(dist, 0.001)) + uWrap) / (1.0 + uWrap), 0.0, 1.0);
            light += texelFetch(uCells, c, 0).rgb * facing * near * near;
          }
          return light;
        }
        varying vec2 vGradient;
        varying vec3 vCellPos;
        varying vec3 vCellNormal;
        vec3 gradientAt(float t) {
          return texture2D(uAtlas, vec2(clamp(t, 0.0, 1.0), (vGradient.x + 0.5) / ${GRADIENTS.length}.0)).rgb;
        }`)
      .replace("#include <color_fragment>", `#include <color_fragment>
        vec3 weight = pow(abs(normalize(vCellNormal)), vec3(uSharpness));
        weight /= weight.x + weight.y + weight.z;
        vec3 p = vCellPos + 0.5;
        // one projection per axis: onto the sides facing x, y and z
        vec3 gradient = gradientAt(p.y) * weight.x
                      + gradientAt(p.x) * weight.y
                      + gradientAt(mix(p.x, p.y, 0.8)) * weight.z;
        diffuseColor.rgb *= gradient * (1.0 - uDepthShade * (1.0 - vGradient.y));`)
      .replace("#include <lights_fragment_end>", `#include <lights_fragment_end>
        if (uBounce > 0.0) {
          vec3 n = normalize(vGridNormal) * (gl_FrontFacing ? 1.0 : -1.0);
          reflectedLight.indirectDiffuse += bounceAt(vGridPos, n) * uBounce * mix(material.diffuseColor, vec3(0.25), uTint);
        }`);
  };
  return material;
}

export function createBlockField(container: HTMLElement, saved?: unknown, options: BlockOptions = {}) {
  const o = { ...DEFAULTS, ...options };
  let restore = saved as Saved | undefined;
  if (restore) o.seed = restore.seed;
  let paused = false;
  let shown: () => void;
  const ready = new Promise<void>((resolve) => (shown = resolve));
  // how many cells fit the container; set on the first measurement
  let columns = 0;
  let rows = 0;
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const lite = window.matchMedia("(max-width: 991px), (pointer: coarse)").matches; // as the avatar: no AO on phones

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }); // transparent: the page colour shows through
  renderer.setClearColor(0x000000, 0); // the canvas stays see-through, with or without the AO pass
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap; // the variant that supports a blur radius
  renderer.shadowMap.autoUpdate = false; // once per frame, not again for the AO pass
  container.appendChild(renderer.domElement);
  Object.assign(renderer.domElement.style, { display: "block", width: "100%", height: "100%", touchAction: "pan-y" });

  const scene = new THREE.Scene();

  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 200);
  camera.position.set(0, 0, 100);

  const sun = new THREE.DirectionalLight();
  let span = 1; // half size of the area the shadows cover
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.near = 1;
  sun.shadow.bias = -0.0003;
  sun.shadow.normalBias = 0.02;
  scene.add(sun);
  const fill = new THREE.DirectionalLight();
  scene.add(fill);

  // scene -> ambient occlusion -> tone mapping, on transparency
  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
  const ao = new GTAOPass(scene, camera);
  const output = new ShaderPass(OutputShader);
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(ao);
  composer.addPass(output);

  // the HDRI arrives a moment later; nothing is drawn before it does
  let environment: THREE.Texture | undefined;
  let disposed = false;
  loadEnvironment().then((texture) => {
    if (disposed) return texture.dispose();
    environment = scene.environment = texture;
    wake();
  });

  // ── one instanced mesh per shape ────────────────────────────────────────
  const atlas = gradientAtlas();
  const uniforms: GradientUniforms = {
    uSharpness: { value: 0 },
    uDepthShade: { value: 0 },
    uCells: { value: null },
    uBounce: { value: 0 },
    uReach: { value: 1.5 },
    uWrap: { value: 0 },
    uTint: { value: 0 },
  };
  const material = gradientMaterial(atlas, uniforms);
  let meshes: THREE.InstancedMesh[] = [];
  /** The items of each mesh, in the order of its instances. */
  let slots: Item[][] = [];
  /** The items standing in the grid (not the ones shrinking away). */
  const grid = new Map<string, Item>();
  const items = new Set<Item>();
  const key = (x: number, y: number, z: number) => `${x},${y},${z}`;
  const place3 = (x: number, y: number, z: number) => new THREE.Vector3(x - (columns - 1) / 2, y - (rows - 1) / 2, z - (o.layers - 1) / 2);

  const means = GRADIENTS.map((stops) => {
    const mean = new THREE.Color(0, 0, 0);
    for (const stop of stops) mean.add(new THREE.Color(stop));
    return mean.multiplyScalar(1 / stops.length);
  });
  /** What the bounce light reads: the colour standing in each cell. `size` fades it as a shape comes or goes. */
  function paint(cell: Item["cell"], colour: THREE.Color | null, size = 1) {
    const texture = uniforms.uCells.value!;
    const data = texture.image.data as unknown as Float32Array; // made as floats in build()
    const [x, y, z] = cell;
    const depth = z / Math.max(1, o.layers - 1);
    const shade = colour ? size * (1 - o.depthShade * (1 - depth)) : 0;
    const i = ((z * rows + y) * columns + x) * 4;
    data.set([(colour?.r ?? 0) * shade, (colour?.g ?? 0) * shade, (colour?.b ?? 0) * shade, 1], i);
    texture.needsUpdate = true;
  }

  const matrix = new THREE.Matrix4();
  const one = new THREE.Vector3(1, 1, 1);

  /** A random turn in quarter steps and a random gradient. */
  function dice(rand: () => number) {
    const quarter = () => (Math.floor(rand() * 4) * Math.PI) / 2;
    const rotation = new THREE.Quaternion().setFromEuler(new THREE.Euler(quarter(), quarter(), quarter()));
    return { rotation, gradient: Math.floor(rand() * GRADIENTS.length) };
  }

  function add(position: THREE.Vector3, shape: number, { rotation, gradient }: ReturnType<typeof dice>) {
    const mesh = meshes[shape]!;
    const index = mesh.count++;
    const gradients = mesh.geometry.getAttribute("aGradient") as THREE.InstancedBufferAttribute;
    gradients.setXY(index, gradient, (position.z + (o.layers - 1) / 2) / Math.max(1, o.layers - 1));
    gradients.needsUpdate = true;
    mesh.setMatrixAt(index, matrix.compose(position, rotation, one));
    mesh.instanceMatrix.needsUpdate = true;
    const item: Item = { mesh, shape, index, position, from: rotation.clone(), to: rotation.clone(), start: null, inside: false, born: null, dying: null, gradient, colour: means[gradient]!, cell: [
      Math.round(position.x + (columns - 1) / 2),
      Math.round(position.y + (rows - 1) / 2),
      Math.round(position.z + (o.layers - 1) / 2),
    ] };
    slots[shape]!.push(item);
    items.add(item);
    grid.set(key(...item.cell), item);
    paint(item.cell, item.colour);
    return item;
  }

  /** Frees an instance: the last one of its mesh moves into the gap. */
  function discard(item: Item) {
    const { mesh, index } = item;
    const list = slots[item.shape]!;
    const last = list.pop()!;
    mesh.count--;
    if (last !== item) {
      const gradients = mesh.geometry.getAttribute("aGradient") as THREE.InstancedBufferAttribute;
      mesh.getMatrixAt(last.index, matrix);
      mesh.setMatrixAt(index, matrix);
      gradients.copyAt(index, gradients, last.index);
      gradients.needsUpdate = true;
      last.index = index;
      list[index] = last;
    }
    mesh.instanceMatrix.needsUpdate = true;
    items.delete(item);
  }

  const totalWeight = SHAPES.reduce((sum, s) => sum + s.weight, 0);
  const pickShape = (rand: () => number) => {
    let r = rand() * totalWeight;
    return Math.max(SHAPES.findIndex((s) => (r -= s.weight) < 0), 0);
  };
  function clear() {
    for (const mesh of meshes) {
      scene.remove(mesh);
      mesh.geometry.dispose();
      mesh.dispose();
    }
    grid.clear();
    items.clear();
  }

  /** Fills a block of the current size. The same size and seed always give the same block. */
  function build() {
    clear();
    const random = mulberry32(o.seed);
    // every mesh has room for a full block, so clicks can add any shape anywhere
    const capacity = columns * rows * o.layers;
    meshes = SHAPES.map((shape) => {
      const geometry = shape.geometry();
      geometry.setAttribute("aGradient", new THREE.InstancedBufferAttribute(new Float32Array(capacity * 2), 2));
      const mesh = new THREE.InstancedMesh(geometry, material, capacity);
      mesh.count = 0;
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      scene.add(mesh);
      return mesh;
    });
    slots = meshes.map(() => []);
    uniforms.uCells.value?.dispose();
    const cellColours = new THREE.Data3DTexture(new Float32Array(capacity * 4), columns, rows, o.layers);
    cellColours.type = THREE.FloatType; // read texel by texel, so no filtering
    uniforms.uCells.value = cellColours;

    // ── which cells are filled ──────────────────────────────────────────────
    const noise = new ImprovedNoise();
    const offset = [random() * 100, random() * 100, random() * 100] as const;
    const cells: THREE.Vector3[] = [];
    // a narrow grid is mostly edge: fray it less, or hardly anything would be left (phones)
    const fraying = o.edgeFray * 0.45 * THREE.MathUtils.clamp((Math.min(columns, rows) - 4) / 10, 0, 1);
    for (let x = 0; x < columns; x++) {
      for (let y = 0; y < rows; y++) {
        for (let z = 0; z < o.layers; z++) {
          const s = o.noiseScale;
          const n = noise.noise(x * s + offset[0], y * s + offset[1], z * s + offset[2]); // about -0.7..0.7
          // cells near the outline need a higher noise value, which frays the silhouette
          const edge = Math.min(x, y, columns - 1 - x, rows - 1 - y);
          const fray = Math.max(0, 1 - edge / 4) * fraying;
          if (n + (random() - 0.5) * 0.25 < o.fill - 0.5 - fray) {
            cells.push(new THREE.Vector3(x - (columns - 1) / 2, y - (rows - 1) / 2, z - (o.layers - 1) / 2));
          }
        }
      }
    }

    if (restore && restore.columns === columns && restore.rows === rows && restore.layers === o.layers) {
      for (const { cell, shape, gradient, rotation } of restore.shapes) add(place3(...cell), shape, { gradient, rotation: new THREE.Quaternion().fromArray(rotation) });
    } else {
      const byShape: THREE.Vector3[][] = SHAPES.map(() => []);
      for (const cell of cells) byShape[pickShape(random)]!.push(cell);
      byShape.forEach((positions, shape) => positions.forEach((position) => add(position, shape, dice(random))));
    }
    restore = undefined; // only for the first build: another size is another block

    span = Math.max(columns, rows) * 0.8;
    Object.assign(sun.shadow.camera, { left: -span, right: span, top: span, bottom: -span, far: span * 6 });
    sun.shadow.camera.updateProjectionMatrix();
    place(sun, span * 3, o.keyAzimuth, o.keyElevation);
  }

  // ── settings that can change while it runs ──────────────────────────────
  const toRad = THREE.MathUtils.degToRad;
  const place = (light: THREE.Light, distance: number, azimuth: number, elevation: number) =>
    light.position.setFromSphericalCoords(distance, toRad(90 - elevation), toRad(azimuth));

  function apply() {
    material.roughness = o.roughness;
    material.metalness = o.metalness;
    material.clearcoat = o.clearcoat;
    material.clearcoatRoughness = o.clearcoatRoughness;
    material.iridescence = o.iridescence;
    uniforms.uSharpness.value = o.blendSharpness;
    uniforms.uDepthShade.value = o.depthShade;
    uniforms.uBounce.value = o.bounce;
    uniforms.uReach.value = o.bounceReach;
    uniforms.uWrap.value = o.bounceWrap;
    uniforms.uTint.value = o.bounceTint;
    for (const item of grid.values()) paint(item.cell, item.colour); // the depth shading is baked into it

    place(sun, span * 3, o.keyAzimuth, o.keyElevation);
    sun.intensity = o.keyIntensity;
    sun.color.set(o.keyColor);
    sun.shadow.radius = o.shadowSoftness;
    place(fill, 1, o.fillAzimuth, o.fillElevation);
    fill.intensity = o.fillIntensity;
    scene.environmentIntensity = o.hdriIntensity;
    scene.environmentRotation.y = toRad(o.hdriRotation);
    renderer.toneMapping = TONE_MAPPINGS[o.toneMapping];
    renderer.toneMappingExposure = o.exposure;

    ao.enabled = !lite && o.aoStrength > 0;
    ao.blendIntensity = o.aoStrength;
    ao.updateGtaoMaterial({ radius: o.aoRadius, thickness: 1, distanceExponent: 1, scale: o.aoScale, samples: 16 });
  }
  apply();

  // ── cursor ──────────────────────────────────────────────────────────────
  const raycaster = new THREE.Raycaster();
  const front = new THREE.Plane(new THREE.Vector3(0, 0, 1), -o.layers / 2);
  const pointer = new THREE.Vector2();
  const hit = new THREE.Vector3();
  const last = new THREE.Vector3();
  let tracking = false;
  const AXES = [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0)] as const;
  const step = new THREE.Quaternion();

  /** Where the pointer is on the front face of the block, written to `hit`. */
  function locate(event: MouseEvent) {
    const rect = renderer.domElement.getBoundingClientRect();
    pointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, 1 - ((event.clientY - rect.top) / rect.height) * 2);
    raycaster.setFromCamera(pointer, camera);
    return raycaster.ray.intersectPlane(front, hit);
  }

  // a click removes the front shape of that spot; an empty spot gets a new random handful in depth
  const down = new THREE.Vector2();
  function press(event: PointerEvent) {
    down.set(event.clientX, event.clientY);
  }
  function click(event: MouseEvent) {
    if (Math.hypot(event.clientX - down.x, event.clientY - down.y) > 8 || !locate(event)) return; // a drag, not a click
    const x = Math.round(hit.x + (columns - 1) / 2);
    const y = Math.round(hit.y + (rows - 1) / 2);
    if (x < 0 || y < 0 || x >= columns || y >= rows) return;
    const now = performance.now();
    for (let z = o.layers - 1; z >= 0; z--) {
      const item = grid.get(key(x, y, z));
      if (!item) continue;
      grid.delete(key(x, y, z));
      item.born = null;
      item.dying = now;
      wake();
      return;
    }
    const layers = Array.from({ length: o.layers }, (_, z) => z).filter(() => Math.random() < o.refill);
    if (!layers.length) layers.push(Math.floor(Math.random() * o.layers));
    layers.forEach((z, i) => {
      const item = add(place3(x, y, z), pickShape(Math.random), dice(Math.random));
      item.born = now + i * 60; // back to front
      item.inside = true; // the cursor is on it: no turn until it leaves and comes back
      item.mesh.setMatrixAt(item.index, matrix.compose(item.position, item.to, new THREE.Vector3()));
      paint(item.cell, item.colour, 0);
    });
    wake();
  }

  function touch(event: PointerEvent) {
    if (!locate(event)) return;
    // the shapes roll the way the cursor travels
    const dx = tracking ? hit.x - last.x : 1;
    const dy = tracking ? hit.y - last.y : 0;
    last.copy(hit);
    tracking = true;
    const horizontal = Math.abs(dx) >= Math.abs(dy);
    const axis = AXES[horizontal ? 1 : 0];
    const angle = (Math.PI / 2) * ((horizontal ? dx : -dy) >= 0 ? 1 : -1);
    const now = performance.now();
    for (const item of items) {
      const distance = Math.hypot(item.position.x - hit.x, item.position.y - hit.y); // all layers under the cursor
      const inside = distance <= o.radius;
      // once per visit: a shape turns again only after the cursor has left it
      if (inside && !item.inside && item.start === null && item.dying === null) {
        item.from.copy(item.to);
        item.to.premultiply(step.setFromAxisAngle(axis, angle)).normalize();
        item.start = now + (distance / o.radius) * o.rippleMs;
        wake();
      }
      item.inside = inside;
    }
  }
  function leave() {
    tracking = false;
    for (const item of items) item.inside = false;
  }
  renderer.domElement.addEventListener("pointermove", touch);
  renderer.domElement.addEventListener("pointerdown", press);
  renderer.domElement.addEventListener("click", click);
  renderer.domElement.addEventListener("pointerleave", leave);
  renderer.domElement.addEventListener("pointercancel", leave);

  // ── drawing: only while something is turning ────────────────────────────
  let frame = 0;
  const rotation = new THREE.Quaternion();
  const scale = new THREE.Vector3();

  function draw(now: number) {
    frame = 0;
    const duration = reduceMotion ? 1 : o.turnMs;
    let moving = false;
    const pop = reduceMotion ? 1 : o.popMs;
    for (const item of items) {
      if (item.start === null && item.born === null && item.dying === null) continue;
      let size = 1;
      if (item.start !== null) {
        const t = THREE.MathUtils.clamp((now - item.start) / duration, 0, 1);
        const eased = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
        rotation.slerpQuaternions(item.from, item.to, eased);
        // shrink a little mid-turn so the corners clear the neighbours
        size = 1 - 0.18 * Math.sin(Math.PI * eased);
        if (t === 1) item.start = null;
        else moving = true;
      } else rotation.copy(item.to);
      if (item.born !== null) {
        const t = THREE.MathUtils.clamp((now - item.born) / pop, 0, 1);
        size *= 1 - Math.pow(1 - t, 3);
        if (t === 1) item.born = null;
        else moving = true;
      }
      if (item.dying !== null) {
        const t = THREE.MathUtils.clamp((now - item.dying) / pop, 0, 1);
        size *= 1 - t * t * t;
        // a refill may already have taken the cell over
        const taken = grid.has(key(...item.cell));
        if (!taken) paint(item.cell, item.colour, t === 1 ? 0 : size);
        if (t === 1) {
          discard(item);
          continue;
        }
        moving = true;
      }
      if (item.dying === null) paint(item.cell, item.colour, item.start === null ? size : 1);
      item.mesh.setMatrixAt(item.index, matrix.compose(item.position, rotation, scale.setScalar(size)));
      item.mesh.instanceMatrix.needsUpdate = true;
    }
    renderer.shadowMap.needsUpdate = true;
    if (environment) {
      composer.render();
      shown();
    }
    if (moving) wake();
  }
  function wake() {
    if (!paused) frame ||= requestAnimationFrame(draw);
  }

  /** Fits a whole number of cells of about `cellSize` pixels into the canvas, stretched to meet its
   *  edges, and rebuilds if that number changed. */
  function fit(width: number, height: number) {
    const fitColumns = Math.max(1, Math.round(width / o.cellSize));
    const fitRows = Math.max(1, Math.round(height / o.cellSize));
    Object.assign(camera, { left: -fitColumns / 2, right: fitColumns / 2, top: fitRows / 2, bottom: -fitRows / 2 });
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    if (fitColumns === columns && fitRows === rows) return;
    columns = fitColumns;
    rows = fitRows;
    build();
  }

  const resize = new ResizeObserver(() => {
    // the canvas, not the container: that leaves the container's padding out
    const { clientWidth: width, clientHeight: height } = renderer.domElement;
    if (!width || !height) return;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, lite ? 1.5 : 2, Math.sqrt(MAX_PIXELS / (width * height))));
    renderer.setSize(width, height, false);
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(width, height);
    fit(width, height);
    wake();
  });
  resize.observe(container);

  /** Changes settings on the running block. The block's own layout only changes with a new field. */
  function update(changes: BlockOptions) {
    Object.assign(o, changes);
    apply();
    wake();
  }

  function dispose() {
    cancelAnimationFrame(frame);
    resize.disconnect();
    renderer.domElement.removeEventListener("pointermove", touch);
    renderer.domElement.removeEventListener("pointerdown", press);
    renderer.domElement.removeEventListener("click", click);
    renderer.domElement.removeEventListener("pointerleave", leave);
    renderer.domElement.removeEventListener("pointercancel", leave);
    clear();
    material.dispose();
    atlas.dispose();
    uniforms.uCells.value?.dispose();
    disposed = true;
    environment?.dispose();
    ao.dispose();
    output.dispose();
    composer.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
    renderer.domElement.remove();
  }

  const experiment: Experiment = {
    ready,
    pause() {
      paused = true;
      cancelAnimationFrame(frame);
      frame = 0;
    },
    resume() {
      if (!paused) return;
      paused = false;
      wake(); // turns are timed, so any that were under way land where they should
    },
    snapshot() {
      if (!environment) return Promise.resolve(null);
      renderer.shadowMap.needsUpdate = true; // it may not have been drawn yet
      composer.render(); // the drawing buffer is only readable in the same task as a render
      return new Promise((resolve) => renderer.domElement.toBlob(resolve, "image/webp", 0.92));
    },
    save: (): Saved => ({
      columns,
      rows,
      layers: o.layers,
      seed: o.seed,
      shapes: [...grid.values()].map((item) => ({ cell: item.cell, shape: item.shape, gradient: item.gradient, rotation: item.to.toArray() })),
    }),
    dispose,
  };
  return { ...experiment, update };
}
