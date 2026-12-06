// Look and feel of the live avatar. To tune these with sliders, use the prototype's
// settings panel and paste the values from "Copy settings" here.
// Units: head radius = 1, seconds.

// How the swarm behaves. Switch here:
//   'click'  (experiment) starts empty; each click/tap adds 1-5 shapes (up to SWARM.max) that grow in
//            and stay; the start button shows on every device.
//   'swarm'  (original) the swarm is already there and follows the cursor; it leaves with the cursor.
//            The start button shows on touch devices only.
export const MODE = 'click';

export const SWARM = {
  max: 138,              // 'click' mode: most shapes on screen
  count: 138,
  size: 0.28,            // average bounding radius of one object
  sizeVariation: 0.51,    // 0 = all equal, 0.9 = very mixed
  shapes: 5,              // how many different shapes are used
  density: 16,            // relative to the character (1). Higher = hits are felt more.
  speed: 1,               // overall tempo of the swarm
  attraction: 3.3,          // average pull towards the cursor
  attractionVariation: 3, // each object gets between pull / this and pull * this
  damping: 0.22,          // damping ratio. Below 1 = overshoot; lower = more overshoot
  wander: 1.3,            // radius of each object's personal aim offset around the cursor
  restitution: 0.6,       // bounciness against the character and each other
  minRebound: 0.6,        // objects never just rest on the character
};

export const PARTS = {
  frequency: 4.1,           // return spring (rad/s) for a part with the head's mass
  massInfluence: 0.24,    // heavier parts return slower: frequency ~ mass^-massInfluence
  dampingRatio: 1.23,      // lower = parts wobble longer
  rotationDampingRatio: 0.53,
  restitution: 0.4,       // bounciness when parts hit each other
  maxOffset: 1.8,        // safety limit for how far a part can be knocked away
};

export const LIGHT = {
  hdri: '/avatar/avatar_hdri.exr', // lights the scene but is not visible itself
  background: '#ccfb4b',  // flat colour behind the character, no effect on the lighting
  intensity: 1.15,           // brightness of the HDRI
  rotation: -78,            // turns the HDRI around the vertical axis, in degrees
  exposure: 1.1,
  toneMapping: 3,         // 0 = none, 1 = neutral, 2 = AgX, 3 = ACES filmic
  keyIntensity: 1,      // shadow-casting light, in addition to the HDRI (0 = off)
  keyAzimuth: -71,        // degrees from the camera direction, negative = from the left
  keyElevation: 57,       // degrees above the horizon
  shadowSoftness: 3,      // blur radius of the shadow edge
  aoStrength: 0.75,          // ambient occlusion, 0 = off
  aoRadius: 0.4,         // how far occlusion reaches (head radius is about 1)
};

export const SIM = {
  step: 1 / 240,          // fixed physics step, small enough to prevent tunnelling
};
