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

export type TourTransition = "cut" | "crossfade" | "whip" | "dip_black" | "zoom";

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
