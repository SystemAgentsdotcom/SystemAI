/** Camera moves; each photo gets its own (the planner avoids repeating one back to back). */
export type TourMove =
  | "push_in"
  | "pull_out"
  | "pan_left"
  | "pan_right"
  | "tilt_up"
  | "tilt_down"
  | "orbit_left"
  | "orbit_right"
  | "crane_up"
  | "dolly_diagonal"
  | "fly_in"
  | "spin_in"
  | "spin_out";

/** classic: smooth cinematic moves; reel: fast social-media cut with speed ramps and motion blur. */
export type TourStyle = "classic" | "reel";

/** walk: the camera steps forward into the next room (room-tour transition). */
export type TourTransition = "cut" | "walk" | "crossfade" | "whip" | "dip_black" | "zoom";

/** photo: every frame is the original photo (moved and scaled only); depth: 2.5D parallax from the depth map. */
export type TourMotion = "photo" | "depth";

export type TourLook = "natural" | "warm" | "cinematic" | "bright";

export type TourShot = {
  /** Photo URL. */
  src: string;
  /** Grayscale depth map (white = near), or null for flat 2D camera moves. */
  depthSrc: string | null;
  width: number;
  height: number;
  move: TourMove;
  startFrame: number;
  durationInFrames: number;
  /** 0.3 (subtle) … 1.5 (strong). */
  intensity: number;
};

export type TourProps = {
  composition: "PropertyTour";
  fps: number;
  width: number;
  height: number;
  durationInFrames: number;
  shots: TourShot[];
  style?: TourStyle;
  motion?: TourMotion;
  /** Strength of the 3D parallax in "depth" motion (0.2 subtle … 1 full). */
  depthStrength?: number;
  transition: TourTransition;
  /** Overlap (crossfade, whip, zoom) or fade length (dip_black) in frames. */
  transitionFrames: number;
  look: TourLook;
  grain: boolean;
  letterbox: boolean;
  music: { src: string; volume: number } | null;
  title: string;
  subtitle: string;
  outro: string;
};
