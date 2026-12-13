import test from "node:test";
import assert from "node:assert/strict";
import { plan } from "../site/lib/experiments.ts";

const slots = (...distances: number[]) => distances.map((distance) => ({ distance, alive: false }));

test("what is on screen runs, what is near waits, what is far is not loaded", () => {
  assert.deepEqual(plan(slots(0, 0.3, 3)), ["running", "paused", "unloaded"]);
});

test("only the nearest two are kept, unless more are on screen", () => {
  assert.deepEqual(plan(slots(0.5, 0.1, 0.2)), ["unloaded", "paused", "paused"]);
  assert.deepEqual(plan(slots(0, 0, 0, 0.1)), ["running", "running", "running", "unloaded"]);
});

test("a loaded one survives further off than a new one would be loaded", () => {
  assert.deepEqual(plan([{ distance: 1, alive: true }, { distance: 1, alive: false }]), ["paused", "unloaded"]);
  assert.deepEqual(plan([{ distance: 2, alive: true }]), ["unloaded"]);
});

test("nothing runs in a hidden tab", () => {
  assert.deepEqual(plan(slots(0), true), ["paused"]);
});
