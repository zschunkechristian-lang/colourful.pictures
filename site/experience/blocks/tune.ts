// Sliders for every setting, on /blocks?tune. "Copy settings" puts the current values on the
// clipboard, in the shape of DEFAULTS in block-field.ts.
import { GUI } from "three/addons/libs/lil-gui.module.min.js";
import { createBlockField, DEFAULTS, TONE_MAPPINGS } from "./block-field";

export function createTunePanel(container: HTMLElement) {
  const settings = { ...DEFAULTS };
  let field = createBlockField(container, undefined, settings);
  const rebuild = () => {
    field.dispose();
    field = createBlockField(container, undefined, settings);
  };

  const gui = new GUI({ title: "Blocks", width: 300 });

  const material = gui.addFolder("Material");
  material.add(settings, "roughness", 0, 1, 0.01);
  material.add(settings, "metalness", 0, 1, 0.01);
  material.add(settings, "clearcoat", 0, 1, 0.01);
  material.add(settings, "clearcoatRoughness", 0, 1, 0.01);
  material.add(settings, "iridescence", 0, 1, 0.01);
  material.add(settings, "blendSharpness", 1, 16, 0.5).name("gradient blend sharpness");
  material.add(settings, "depthShade", 0, 1, 0.01).name("darken back layers");

  const key = gui.addFolder("Shadow light");
  key.add(settings, "keyIntensity", 0, 6, 0.05).name("intensity");
  key.addColor(settings, "keyColor").name("colour");
  key.add(settings, "keyAzimuth", -90, 90, 1).name("left / right");
  key.add(settings, "keyElevation", -20, 89, 1).name("height");
  key.add(settings, "shadowSoftness", 0, 12, 0.1).name("shadow softness");

  const other = gui.addFolder("Fill, HDRI, exposure");
  other.add(settings, "fillIntensity", 0, 5, 0.05).name("fill intensity");
  other.add(settings, "fillAzimuth", -90, 90, 1).name("fill left / right");
  other.add(settings, "fillElevation", -60, 89, 1).name("fill height");
  other.add(settings, "hdriIntensity", 0, 4, 0.05).name("HDRI intensity");
  other.add(settings, "hdriRotation", -180, 180, 1).name("HDRI rotation");
  other.add(settings, "exposure", 0.2, 3, 0.01);
  other.add(settings, "toneMapping", Object.keys(TONE_MAPPINGS) as (keyof typeof TONE_MAPPINGS)[]).name("tone mapping");

  const bounce = gui.addFolder("Bounce light");
  bounce.add(settings, "bounce", 0, 8, 0.05).name("strength");
  bounce.add(settings, "bounceReach", 0.6, 1.5, 0.05).name("reach");
  bounce.add(settings, "bounceWrap", 0, 1.5, 0.05).name("spill to sides");
  bounce.add(settings, "bounceTint", 0, 1, 0.01).name("tint");

  const ao = gui.addFolder("Ambient occlusion");
  ao.add(settings, "aoStrength", 0, 1, 0.01).name("strength");
  ao.add(settings, "aoRadius", 0.05, 3, 0.05).name("radius");
  ao.add(settings, "aoScale", 0.5, 4, 0.05).name("contrast");

  const cursor = gui.addFolder("Cursor");
  cursor.add(settings, "radius", 0.5, 8, 0.1);
  cursor.add(settings, "turnMs", 100, 2500, 10).name("turn (ms)");
  cursor.add(settings, "rippleMs", 0, 800, 10).name("ripple (ms)");

  const click = gui.addFolder("Click");
  click.add(settings, "refill", 0, 1, 0.01).name("refill density");
  click.add(settings, "popMs", 50, 1500, 10).name("appear / vanish (ms)");

  // these decide which cells exist, so the block is built again when a slider is let go
  const layout = gui.addFolder("Block");
  layout.add(settings, "cellSize", 24, 160, 1).name("cell size (px)").onFinishChange(rebuild);
  layout.add(settings, "edgeFray", 0, 1, 0.01).name("edge fray").onFinishChange(rebuild);
  layout.add(settings, "layers", 1, 10, 1).onFinishChange(rebuild);
  layout.add(settings, "seed", 1, 999, 1).onFinishChange(rebuild);
  layout.add(settings, "fill", 0.2, 1.2, 0.01).onFinishChange(rebuild);
  layout.add(settings, "noiseScale", 0.05, 1.2, 0.01).name("hole size").onFinishChange(rebuild);

  // the block's folder handles itself; everything else is applied as the slider moves
  gui.onChange(({ controller }) => {
    if (controller.parent !== layout) field.update(settings);
  });

  const actions = {
    async copy() {
      const text = JSON.stringify(settings, null, 2);
      console.log(text); // in case the clipboard is not allowed
      await navigator.clipboard.writeText(text);
      copy.name("Copied");
      setTimeout(() => copy.name("Copy settings"), 1500);
    },
    reset() {
      gui.reset();
      rebuild();
    },
  };
  const copy = gui.add(actions, "copy").name("Copy settings");
  gui.add(actions, "reset").name("Reset");

  return function dispose() {
    gui.destroy();
    field.dispose();
  };
}
