import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { cancelRender, continueRender, delayRender, useCurrentFrame, useVideoConfig } from "remotion";
import type { Camera } from "./camera";
import type { TourLook } from "./types";

/*
 * One photo drawn with WebGL as a 2.5D scene: every output pixel looks up its source pixel through the
 * camera, and the depth map shifts near pixels more than far ones (parallax) and makes them grow faster
 * when the camera moves in (dolly). A few fixed-point iterations resolve which depth a pixel lands on.
 * Colour grade, vignette and film grain are applied in the same pass.
 */

const VERT = `
attribute vec2 aPos;
varying vec2 vUv;
void main() {
  vUv = vec2(aPos.x * 0.5 + 0.5, 0.5 - aPos.y * 0.5);
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const FRAG = `
precision highp float;
varying vec2 vUv;
uniform sampler2D uImage;
uniform sampler2D uDepth;
uniform float uHasDepth;
uniform float uImgAspect;
uniform float uFrameAspect;
// Camera now (index 0) and one frame earlier (index 1): zoom, centre, parallax, dolly, roll.
uniform float uZoom;
uniform vec2 uCenter;
uniform vec2 uPar;
uniform float uDolly;
uniform float uRoll;
uniform float uZoom1;
uniform vec2 uCenter1;
uniform vec2 uPar1;
uniform float uDolly1;
uniform float uRoll1;
// Motion blur: number of camera positions averaged between the two (1 = off).
uniform float uSamples;
// Transition blur (the whole picture moving on screen): a directional streak (whip pans, in frame UV) and a
// radial streak (zooms, log of the scale change), both over the time the shutter is open.
uniform vec2 uStreak;
uniform float uZoomStreak;
uniform vec2 uRes;
uniform float uSeed;
uniform float uContrast;
uniform float uSaturation;
uniform vec3 uTint;
uniform float uLift;
uniform float uVignette;
uniform float uGrain;

float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

vec3 look(vec2 uv, float zoom, vec2 center, vec2 par, float dolly, float roll) {
  vec2 vis = uImgAspect > uFrameAspect ? vec2(uFrameAspect / uImgAspect, 1.0) : vec2(1.0, uImgAspect / uFrameAspect);
  // Roll the view around the frame centre (in square pixels, so the picture is not skewed).
  vec2 p = (uv - 0.5) * vec2(uFrameAspect, 1.0);
  float cr = cos(roll);
  float sr = sin(roll);
  p = vec2(cr * p.x - sr * p.y, sr * p.x + cr * p.y);
  vec2 rel = p / vec2(uFrameAspect, 1.0) * vis;
  float d = 0.5;
  vec2 src = center + rel / zoom;
  for (int i = 0; i < 6; i++) {
    float z = zoom * (1.0 + dolly * (d - 0.5));
    src = center + rel / z + par * (d - 0.5);
    d = mix(0.5, texture2D(uDepth, clamp(src, 0.0, 1.0)).r, uHasDepth);
  }
  return texture2D(uImage, clamp(src, 0.0005, 0.9995)).rgb;
}

void main() {
  vec3 c = vec3(0.0);
  float n = 0.0;
  for (int i = 0; i < 16; i++) {
    if (float(i) >= uSamples) break;
    float k = uSamples > 1.0 ? float(i) / (uSamples - 1.0) : 0.0;
    // Samples spread over the open shutter; a little jitter turns banding into fine noise.
    float j = uSamples > 1.0 ? (hash(vUv * uRes + float(i) + uSeed) - 0.5) / uSamples : 0.0;
    float kk = k + j;
    vec2 uv = vUv - uStreak * (kk - 0.5);
    uv = 0.5 + (uv - 0.5) * exp(-uZoomStreak * (kk - 0.5));
    c += look(uv, mix(uZoom, uZoom1, k), mix(uCenter, uCenter1, k), mix(uPar, uPar1, k), mix(uDolly, uDolly1, k), mix(uRoll, uRoll1, k));
    n += 1.0;
  }
  c /= n;

  c = c * (1.0 - uLift) + uLift;
  c = (c - 0.5) * uContrast + 0.5;
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(l), c, uSaturation) * uTint;
  vec2 q = vUv - 0.5;
  q.x *= uFrameAspect;
  c *= 1.0 - uVignette * smoothstep(0.35, 1.05, length(q) * 1.4);
  c += (hash(vUv * uRes + uSeed) - 0.5) * uGrain;
  gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

type Grade = { contrast: number; saturation: number; tint: [number, number, number]; lift: number; vignette: number };

export const GRADES: Record<TourLook, Grade> = {
  natural: { contrast: 1.04, saturation: 1.04, tint: [1, 1, 1], lift: 0.0, vignette: 0.18 },
  warm: { contrast: 1.06, saturation: 1.08, tint: [1.05, 1.0, 0.92], lift: 0.02, vignette: 0.25 },
  cinematic: { contrast: 1.12, saturation: 0.9, tint: [1.02, 1.0, 0.95], lift: 0.035, vignette: 0.38 },
  bright: { contrast: 1.0, saturation: 1.1, tint: [1.02, 1.02, 1.0], lift: 0.05, vignette: 0.08 },
};

const loadImage = (src: string) =>
  new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Could not load ${src.split("?")[0]}`));
    img.src = src;
  });

/**
 * How many camera positions to average for motion blur: about one per 6 px the picture moves while the
 * shutter is open, none while the camera is slow.
 */
const blurSamples = (a: Camera, b: Camera, width: number, height: number, streak: [number, number] = [0, 0], zoomStreak = 0) => {
  const size = Math.max(width, height);
  const travel = Math.hypot(a.cx - b.cx, a.cy - b.cy) * size * a.zoom
    + Math.abs(Math.log(a.zoom / b.zoom)) * size * 0.5
    + Math.abs(a.roll - b.roll) * size * 0.5
    + Math.hypot(a.px - b.px, a.py - b.py) * size * 0.5
    + Math.hypot(streak[0] * width, streak[1] * height)
    + Math.abs(zoomStreak) * size * 0.5;
  // One sample per ~5 px of travel (the jitter in the shader hides the steps in between).
  return travel < 3 ? 1 : Math.min(16, Math.ceil(travel / 5) + 1);
};

type GLState = { gl: WebGLRenderingContext; uni: Record<string, WebGLUniformLocation | null> };

const setup = (canvas: HTMLCanvasElement, image: HTMLImageElement, depth: HTMLImageElement | null): GLState => {
  const opts = { preserveDrawingBuffer: true, antialias: false, premultipliedAlpha: false };
  const gl2 = canvas.getContext("webgl2", opts) as WebGL2RenderingContext | null;
  const gl = (gl2 ?? canvas.getContext("webgl", opts)) as WebGLRenderingContext | null;
  if (!gl) throw new Error("WebGL is not available in the renderer.");

  const compile = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? "shader error");
    return s;
  };
  const prog = gl.createProgram()!;
  gl.attachShader(prog, compile(gl.VERTEX_SHADER, VERT));
  gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) ?? "link error");
  gl.useProgram(prog);

  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, "aPos");
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

  const texture = (unit: number, img: TexImageSource | null, mip: boolean) => {
    const t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    if (img) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([128, 128, 128, 255]));
    }
    // WebGL2 can mipmap any size: downscaled photos stay sharp instead of shimmering.
    if (mip && gl2 && img) {
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    } else {
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    }
  };
  texture(0, image, true);
  texture(1, depth, false);

  const names = ["uImage", "uDepth", "uHasDepth", "uImgAspect", "uFrameAspect", "uZoom", "uCenter", "uPar", "uDolly", "uRoll",
    "uZoom1", "uCenter1", "uPar1", "uDolly1", "uRoll1", "uSamples", "uStreak", "uZoomStreak", "uRes", "uSeed",
    "uContrast", "uSaturation", "uTint", "uLift", "uVignette", "uGrain"];
  const uni = Object.fromEntries(names.map((n) => [n, gl.getUniformLocation(prog, n)]));
  gl.uniform1i(uni.uImage, 0);
  gl.uniform1i(uni.uDepth, 1);
  gl.uniform1f(uni.uHasDepth, depth ? 1 : 0);
  gl.uniform1f(uni.uImgAspect, image.naturalWidth / image.naturalHeight);
  return { gl, uni };
};

export const DepthPhoto: React.FC<{
  src: string;
  depthSrc: string | null;
  camera: Camera;
  /** The camera when the shutter opened (half a frame earlier); when the camera moves fast, the frame gets motion blur. */
  previous?: Camera;
  /** How far the whole picture moves on screen while the shutter is open (frame UV), for whip blur. */
  streak?: [number, number];
  /** Scale change while the shutter is open (log), for zoom blur. */
  zoomStreak?: number;
  look: TourLook;
  grain: boolean;
}> = ({ src, depthSrc, camera, previous, streak, zoomStreak, look, grain }) => {
  const frame = useCurrentFrame();
  const { width, height } = useVideoConfig();
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useRef<HTMLCanvasElement>(null);
  const [state, setState] = useState<GLState | null>(null);
  const [handle] = useState(() => delayRender(`Loading photo ${src.split("?")[0].split("/").pop()}`));

  useEffect(() => {
    let alive = true;
    Promise.all([loadImage(src), depthSrc ? loadImage(depthSrc).catch(() => null) : Promise.resolve(null)])
      .then(([img, depth]) => {
        if (!alive || !canvas.current) return;
        setState(setup(canvas.current, img, depth));
        continueRender(handle);
      })
      .catch((err) => cancelRender(err));
    return () => {
      alive = false;
    };
  }, [src, depthSrc, handle]);

  useLayoutEffect(() => {
    if (!state) return;
    const { gl, uni } = state;
    const g = GRADES[look];
    gl.viewport(0, 0, width, height);
    gl.uniform1f(uni.uFrameAspect, width / height);
    gl.uniform1f(uni.uZoom, camera.zoom);
    gl.uniform2f(uni.uCenter, camera.cx, camera.cy);
    gl.uniform2f(uni.uPar, camera.px, camera.py);
    gl.uniform1f(uni.uDolly, camera.dolly);
    gl.uniform1f(uni.uRoll, camera.roll);
    const prev = previous ?? camera;
    gl.uniform1f(uni.uZoom1, prev.zoom);
    gl.uniform2f(uni.uCenter1, prev.cx, prev.cy);
    gl.uniform2f(uni.uPar1, prev.px, prev.py);
    gl.uniform1f(uni.uDolly1, prev.dolly);
    gl.uniform1f(uni.uRoll1, prev.roll);
    const st: [number, number] = streak ?? [0, 0];
    gl.uniform2f(uni.uStreak, st[0], st[1]);
    gl.uniform1f(uni.uZoomStreak, zoomStreak ?? 0);
    gl.uniform1f(uni.uSamples, blurSamples(camera, prev, width, height, st, zoomStreak ?? 0));
    gl.uniform2f(uni.uRes, width, height);
    gl.uniform1f(uni.uSeed, (frame % 97) * 1.37);
    gl.uniform1f(uni.uContrast, g.contrast);
    gl.uniform1f(uni.uSaturation, g.saturation);
    gl.uniform3f(uni.uTint, ...g.tint);
    gl.uniform1f(uni.uLift, g.lift);
    gl.uniform1f(uni.uVignette, g.vignette);
    gl.uniform1f(uni.uGrain, grain ? 0.045 : 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    // Show the frame through a plain 2D canvas. With software GL (swangle) the renderer's screenshot of a
    // WebGL canvas sometimes caught a broken buffer: a frame with the picture repeated in bands.
    const out = view.current?.getContext("2d");
    if (out) {
      out.clearRect(0, 0, width, height);
      out.drawImage(gl.canvas as HTMLCanvasElement, 0, 0);
    }
  }, [state, camera, previous, streak, zoomStreak, look, grain, frame, width, height]);

  return (
    <>
      {/* WebGL draws off screen; the visible canvas gets a copy of each finished frame. */}
      <canvas ref={canvas} width={width} height={height} style={{ display: "none" }} />
      <canvas ref={view} width={width} height={height} style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }} />
    </>
  );
};
