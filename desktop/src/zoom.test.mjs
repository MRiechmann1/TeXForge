import assert from "node:assert/strict";
import test from "node:test";

import {
  DEFAULT_ZOOM_FACTOR,
  MAX_ZOOM_FACTOR,
  MIN_ZOOM_FACTOR,
  normalizeZoomFactor,
  stepZoomFactor,
  ZOOM_STEP,
} from "./zoom.mjs";

test("normalizeZoomFactor clamps values to supported desktop bounds and rounds to two decimals", () => {
  assert.equal(normalizeZoomFactor(undefined), DEFAULT_ZOOM_FACTOR);
  assert.equal(normalizeZoomFactor(null), DEFAULT_ZOOM_FACTOR);
  assert.equal(normalizeZoomFactor(Number.NaN), DEFAULT_ZOOM_FACTOR);
  assert.equal(normalizeZoomFactor("1.2"), DEFAULT_ZOOM_FACTOR);
  assert.equal(normalizeZoomFactor(0.2), MIN_ZOOM_FACTOR);
  assert.equal(normalizeZoomFactor(2.8), MAX_ZOOM_FACTOR);
  assert.equal(normalizeZoomFactor(1.149), 1.15);
  assert.equal(normalizeZoomFactor(1.0), 1.0);
});

test("stepZoomFactor avoids floating-point drift and respects min/max bounds", () => {
  assert.equal(stepZoomFactor(1.0, ZOOM_STEP), 1.1);
  assert.equal(stepZoomFactor(1.1, ZOOM_STEP), 1.2);
  assert.equal(stepZoomFactor(1.2, ZOOM_STEP), 1.3);
  assert.equal(stepZoomFactor(1.0, -ZOOM_STEP), 0.9);
  assert.equal(stepZoomFactor(MIN_ZOOM_FACTOR, -ZOOM_STEP), MIN_ZOOM_FACTOR);
  assert.equal(stepZoomFactor(MAX_ZOOM_FACTOR, ZOOM_STEP), MAX_ZOOM_FACTOR);
  assert.equal(stepZoomFactor(undefined, ZOOM_STEP), 1.1);
});
