// Authored material values. They take priority over what the model file contains;
// anything not listed here comes from the model or the neutral defaults.
export const MATERIAL_DEFAULTS = {
  head: {
    color: '#feb686', sheen: 0.61, sheenColor: '#fe4d4d', scatterColor: '#fdb29b', scatter: 0.81,
  },
  body: { color: '#7a4bfb', scatterColor: '#ee4917' }, // site accent (#ccfb4b) with the hue turned 180°
  cap: { color: '#7a4bfb', roughness: 0.48, emissiveIntensity: 0 },
  glasses: {
    color: '#ff7b00', roughness: 0.33, transparency: 0.19, ior: 1.44,
    emissive: '#e3deab', emissiveIntensity: 0,
    patternColor: '#702500', patternAmount: 1, patternScale: 6.6, patternBalance: 0.53, patternTransparency: 0.03,
  },
};
