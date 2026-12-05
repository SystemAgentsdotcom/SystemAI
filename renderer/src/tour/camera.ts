import type { TourMove } from "./types";

/**
 * A virtual camera over one photo, evaluated per frame.
 *   zoom    1 = the photo just covers the frame (cover fit)
 *   cx, cy  centre of the view in photo coordinates (0..1)
 *   px, py  parallax shift: near pixels (depth 1) move by this much more than far ones (depth 0)
 *   dolly   depth-dependent zoom: near pixels grow faster than far ones (a real dolly, not a zoom)
 *   roll    rotation of the view in radians (a banking drone / gimbal roll)
 * With a depth map these give a 2.5D "3D photo" camera; without one they are smooth 2D moves.
 */
export type Camera = { zoom: number; cx: number; cy: number; px: number; py: number; dolly: number; roll: number };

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

/**
 * Extra zoom so a view rolled by `roll` radians still shows only the photo, never its edge.
 * In frame-height units the frame is frameAspect × 1 and the cover-fitted photo is at least as big.
 */
const rollCover = (roll: number, frameAspect: number, imgAspect: number) => {
  if (!roll) return 1;
  const c = Math.cos(Math.abs(roll));
  const s = Math.sin(Math.abs(roll));
  const photoW = Math.max(frameAspect, imgAspect);
  const photoH = imgAspect > frameAspect ? 1 : frameAspect / imgAspect;
  return Math.max(1, (frameAspect * c + s) / photoW, (frameAspect * s + c) / photoH);
};

/**
 * A gimbal operator walking through a room: the frame floats very slightly (a few thousandths of the photo)
 * and breathes in and out, so a flat photo feels filmed rather than scanned. `sec` is seconds into the shot.
 */
export const gimbalFloat = (camera: Camera, sec: number, seed: number): Camera => {
  const a = 0.0022;
  const dx = a * (Math.sin(sec * 1.7 + seed) + 0.5 * Math.sin(sec * 0.63 + seed * 2.1));
  const dy = a * 0.8 * (Math.sin(sec * 1.21 + seed * 1.3) + 0.5 * Math.sin(sec * 0.47 + seed * 0.7));
  return { ...camera, cx: camera.cx + dx, cy: camera.cy + dy, zoom: camera.zoom * (1.012 + 0.004 * Math.sin(sec * 0.9 + seed)) };
};

/**
 * Social-reel timing: the camera bursts in fast (each cut lands mid-motion) and settles toward the end,
 * like a drone or gimbal shot that was speed-ramped in the edit.
 */
export const reelTime = (t: number) => {
  const c = Math.min(1, Math.max(0, t));
  return 1 - Math.pow(1 - c, 2.4);
};

/**
 * depth: whether (true / false) or how strongly (0 … 1) the depth map shifts pixels. 0 / false gives flat
 * moves where the photo is only moved and scaled, never warped.
 */
export const cameraAt = (move: TourMove, t: number, imgAspect: number, frameAspect: number, intensity = 1, depth: boolean | number = true): Camera => {
  const p = glide(t);
  const k = Math.max(0.2, Math.min(1.6, intensity));
  const par = typeof depth === "number" ? Math.max(0, Math.min(1, depth)) : depth ? 1 : 0;
  const base = 1.1; // headroom so parallax never shows the photo's edge
  const c = (zoom: number, cx = 0.5, cy = 0.5, px = 0, py = 0, dolly = 0, roll = 0): Camera =>
    ({ zoom: zoom * rollCover(roll, frameAspect, imgAspect), cx, cy, px: px * par, py: py * par, dolly: dolly * par, roll });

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
    case "fly_in":
      // A fast, deep push through the room, as if flying in on a drone.
      return c(lerp(base, base + 0.42 * k, p), 0.5, lerp(0.52, 0.48, p), 0, 0, 0.6 * k * p);
    case "spin_in":
    case "spin_out": {
      // Push in (or pull out) while the camera banks: the turning reveal of social-media tours.
      const q = move === "spin_in" ? p : 1 - p;
      return c(lerp(base, base + 0.3 * k, q), 0.5, 0.5, 0, 0, 0.4 * k * q, lerp(-0.13, 0.05, p) * k);
    }
    case "dolly_diagonal": {
      const z = lerp(base + 0.04 * k, base + 0.2 * k, p);
      const sl = slack(imgAspect, frameAspect, z);
      return c(z, 0.5 + lerp(-sl.x, sl.x, p) * 0.6, 0.5 + lerp(sl.y, -sl.y, p) * 0.4, 0.03 * k * (p - 0.5), 0, 0.25 * k * p);
    }
  }
};
