// The gradients painted on the shapes. Each is a list of colour stops running from one side of
// the cell to the other. Add a line to add a gradient.
import * as THREE from "three";

export const GRADIENTS: string[][] = [
  ["#8a6a00", "#e8b800", "#f3df55", "#f6ecb8"], // yellow
  ["#7a0626", "#d4103a", "#ee6a6a", "#f4e8ac"], // red to cream
  ["#06286e", "#1470c4", "#62b4e4", "#e4eef2"], // blue
  ["#12004e", "#1c18b0", "#8630c0", "#dcaee6"], // violet
  ["#0c4a14", "#2c8c26", "#8cc84a", "#e0eeb0"], // green
  ["#4a1c00", "#a85404", "#e89a1c", "#f6d490"], // amber
  ["#6a3ca8", "#b488dc", "#e6d4f0"], // lilac
  ["#04102e", "#0e4478", "#4aa0b0", "#eee6bc"], // deep water
  ["#3cc0dc", "#c4ecb4", "#f0b4e4", "#9c80ec", "#f6dc50", "#4c9ce8"], // prism
  ["#14006c", "#c40c40", "#f0c81c"], // sunset
];

/** All gradients in one texture, one row each, sampled left to right. */
export function gradientAtlas(gradients = GRADIENTS) {
  const width = 256;
  const data = new Uint8Array(width * gradients.length * 4);
  gradients.forEach((stops, row) => {
    // mixed as sRGB values: mixing in linear light washes the middle tones out
    const colors = stops.map((s) => new THREE.Color(s).convertLinearToSRGB());
    const color = new THREE.Color();
    for (let x = 0; x < width; x++) {
      const t = (x / (width - 1)) * (colors.length - 1);
      const i = Math.min(Math.floor(t), colors.length - 2);
      color.lerpColors(colors[i]!, colors[i + 1]!, t - i);
      data.set([color.r * 255, color.g * 255, color.b * 255, 255], (row * width + x) * 4);
    }
  });
  const texture = new THREE.DataTexture(data, width, gradients.length);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}
