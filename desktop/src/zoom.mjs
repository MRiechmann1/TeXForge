export const MIN_ZOOM_FACTOR = 0.7;
export const MAX_ZOOM_FACTOR = 1.6;
export const DEFAULT_ZOOM_FACTOR = 1.0;
export const ZOOM_STEP = 0.1;

export function normalizeZoomFactor(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return DEFAULT_ZOOM_FACTOR;
  }

  const clamped = Math.min(MAX_ZOOM_FACTOR, Math.max(MIN_ZOOM_FACTOR, value));
  return Math.round(clamped * 100) / 100;
}

export function stepZoomFactor(current, delta) {
  const base = normalizeZoomFactor(current);
  const step = typeof delta === "number" && Number.isFinite(delta) ? delta : 0;
  return normalizeZoomFactor(base + step);
}
