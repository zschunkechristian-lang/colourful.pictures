// Slider panel for dialling in the click ripple. Shown in dev, or on any page with ?debug in the URL.
import { RIPPLE } from './postprocess.js';

const SLIDERS = [
  ['seconds', 'duration (s)', 0.5, 8, 0.1],
  ['reach', 'reach (heights)', 0.2, 3, 0.05],
  ['strength', 'distortion', 0, 0.3, 0.005],
  ['width', 'ring width', 0.005, 0.2, 0.005],
  ['spread', 'blur growth', 0, 0.4, 0.005],
  ['ease', 'ease-out power', 1, 6, 0.1],
  ['fade', 'fade power', 0.5, 6, 0.1],
];

export function mountRippleDebug(onReplay) {
  const panel = document.createElement('div');
  panel.style.cssText = 'position:fixed;right:12px;bottom:12px;z-index:99999;width:230px;padding:10px 12px;'
    + 'background:rgba(0,0,0,.85);color:#fff;font:11px/1.4 monospace;border-radius:8px';
  panel.addEventListener('click', (e) => e.stopPropagation()); // clicks on the panel are not ripples
  panel.addEventListener('pointerdown', (e) => e.stopPropagation());
  panel.innerHTML = '<b>ripple</b>';
  const defaults = { ...RIPPLE };
  const inputs = [];
  for (const [key, label, min, max, step] of SLIDERS) {
    const row = document.createElement('label');
    row.style.cssText = 'display:grid;grid-template-columns:90px 1fr 38px;gap:6px;align-items:center;margin-top:4px';
    const input = Object.assign(document.createElement('input'), { type: 'range', min, max, step, value: RIPPLE[key] });
    const out = document.createElement('span');
    const show = () => { out.textContent = Number(RIPPLE[key]).toFixed(3).replace(/\.?0+$/, ''); };
    input.addEventListener('input', () => { RIPPLE[key] = +input.value; show(); });
    show();
    row.append(label, input, out);
    panel.append(row);
    inputs.push([key, input, show]);
  }
  const buttons = document.createElement('div');
  buttons.style.cssText = 'display:flex;gap:6px;margin-top:8px';
  const button = (text, fn) => {
    const b = Object.assign(document.createElement('button'), { type: 'button', textContent: text });
    b.style.cssText = 'flex:1;font:inherit;padding:3px;cursor:pointer';
    b.addEventListener('click', fn);
    buttons.append(b);
  };
  button('replay', onReplay);
  button('reset', () => { Object.assign(RIPPLE, defaults); inputs.forEach(([k, i, show]) => { i.value = RIPPLE[k]; show(); }); });
  button('copy', () => navigator.clipboard?.writeText(`export const RIPPLE = ${JSON.stringify(RIPPLE)};`));
  panel.append(buttons);
  document.body.append(panel);
  return () => panel.remove();
}
