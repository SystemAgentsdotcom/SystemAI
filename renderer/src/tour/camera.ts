import type { TourMove } from "./types";

/**
 * A virtual camera over one photo, evaluated per frame.
 *   zoom    1 = the photo just covers the frame (cover fit)
 *   cx, cy  centre of the view in photo coordinates (0..1)
 *   px, py  parallax shift: near pixels (depth 1) move by this much more than far ones (depth 0)
 *   dolly   depth-dependent zoom: near pixels grow faster than far ones (a real dolly, not a zoom)
 * With a depth map these give a 2.5D "3D photo" camera; without one they are smooth 2D moves.
 */
export type Camera = { zoom: number; cx: number; cy: number; px: number; py: number; dolly: number };

/** Mostly constant speed (like a gimbal or drone), with soft starts and stops. */
export const glide = (t: number) => {
  const c = Math.min(1, Math.max(0, t));
  const smooth = 0.5 - Math.cos(Math.PI * c) / 2;
  return 0.55 * c + 0.45 * smooth;
};

/** Half of the free room to move in x / y at a zoom, in photo coordinates. */
const slack = (imgAspect: number, frameAspect: number, zoom: number) => {
  const vw = imgAspect > frameAspect ? frameAspect / imgAspect : 1;
  const vh = imgAspect > frameAspect ? 1 : imgAspect / frameAspect;
  return { x: Math.max(0, (1 - vw / zoom) / 2), y: Math.max(0, (1 - vh / zoom) / 2) };
};

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

export const cameraAt = (move: TourMove, t: number, imgAspect: number, frameAspect: number, intensity = 1, hasDepth = true): Camera => {
  const p = glide(t);
  const k = Math.max(0.2, Math.min(1.6, intensity));
  // Without depth there is no parallax, so lean a little more on zoom and travel.
  const par = hasDepth ? 1 : 0;
  const base = 1.1; // headroom so parallax never shows the photo's edge
  const c = (zoom: number, cx = 0.5, cy = 0.5, px = 0, py = 0, dolly = 0): Camera => ({ zoom, cx, cy, px: px * par, py: py * par, dolly: dolly * par });

  switch (move) {
    case "push_in":
      return c(lerp(base, base + 0.22 * k, p), 0.5, 0.5, 0, 0, 0.35 * k * p);
    case "pull_out":
      return c(lerp(base + 0.22 * k, base, p), 0.5, 0.5, 0, 0, 0.35 * k * (1 - p));
    case "pan_left":
    case "pan_right": {
      const z = base + 0.08 * k;
      const s = slack(imgAspect, frameAspect, z).x * 0.9;
      const dir = move === "pan_right" ? 1 : -1;
      return c(z, 0.5 + dir * lerp(-s, s, p), 0.5, dir * 0.05 * k * (p - 0.5));
    }
    case "tilt_up":
    case "tilt_down": {
      const z = base + 0.08 * k;
      const s = slack(imgAspect, frameAspect, z).y * 0.9;
      const dir = move === "tilt_down" ? 1 : -1;
      return c(z, 0.5, 0.5 + dir * lerp(-s, s, p), 0, dir * 0.04 * k * (p - 0.5));
    }
    case "orbit_left":
    case "orbit_right": {
      // Truck sideways while panning back toward the subject: near things sweep past, far things stay.
      const z = base + 0.12 * k;
      const s = slack(imgAspect, frameAspect, z).x * 0.35;
      const dir = move === "orbit_right" ? 1 : -1;
      return c(z, 0.5 - dir * lerp(-s, s, p), 0.5, dir * 0.09 * k * (p - 0.5), 0, 0.08 * k);
    }
    case "crane_up": {
      const z = lerp(base + 0.14 * k, base + 0.04 * k, p);
      const s = slack(imgAspect, frameAspect, z).y * 0.7;
      return c(z, 0.5, 0.5 + lerp(s, -s, p), 0, -0.06 * k * (p - 0.5), 0.1 * k);
    }
    case "dolly_diagonal": {
      const z = lerp(base + 0.04 * k, base + 0.2 * k, p);
      const sl = slack(imgAspect, frameAspect, z);
      return c(z, 0.5 + lerp(-sl.x, sl.x, p) * 0.6, 0.5 + lerp(sl.y, -sl.y, p) * 0.4, 0.03 * k * (p - 0.5), 0, 0.25 * k * p);
    }
  }
};
