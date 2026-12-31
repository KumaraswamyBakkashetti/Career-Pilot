import { useEffect, useRef } from "react";
import { lessMotion } from "../motion";
import "./scene.css";

export type Frame = {
  c: CanvasRenderingContext2D;
  width: number;
  height: number;
  /** Seconds since the scene started. Fixed when motion is reduced. */
  time: number;
  /** Seconds since the last frame. */
  step: number;
  /** From 0.3 to 1. Goes down on slow computers, so draw fewer things. */
  detail: number;
  /** Motion is reduced: draw the finished picture. */
  still: boolean;
  /** Where the mouse is, from -1 to 1 in both directions. */
  mouse: { x: number; y: number };
};

const MAX_SHARPNESS = 1.5;
const SLOW_FRAME_MS = 26;
const FRAMES_TO_JUDGE = 24;
/** Late enough for every opening animation to have finished. */
const STILL_TIME = 12;

/** Draws on a canvas for as long as it can be seen. */
export function useScene(draw: (frame: Frame) => void) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const latest = useRef(draw);
  const redraw = useRef<() => void>(() => {});

  useEffect(() => {
    latest.current = draw;
    redraw.current();
  });

  useEffect(() => {
    const element = canvas.current;
    if (!element || typeof ResizeObserver === "undefined") return;
    const c = element.getContext("2d");
    if (!c) return;
    const still = lessMotion();
    const mouse = { x: 0, y: 0 };
    let width = 0;
    let height = 0;
    let detail = 1;
    let time = still ? STILL_TIME : 0;
    let last = 0;
    let waiting = 0;
    let visible = true;
    let slow = 0;
    let judged = 0;

    const size = () => {
      const sharpness =
        detail < 0.7 ? 1 : Math.min(MAX_SHARPNESS, window.devicePixelRatio);
      width = element.clientWidth;
      height = element.clientHeight;
      element.width = Math.round(width * sharpness);
      element.height = Math.round(height * sharpness);
      c.setTransform(sharpness, 0, 0, sharpness, 0, 0);
    };
    const paint = (step: number) => {
      if (!width || !height) return;
      c.globalAlpha = 1;
      c.globalCompositeOperation = "source-over";
      c.clearRect(0, 0, width, height);
      latest.current({ c, width, height, time, step, detail, still, mouse });
    };
    const tick = (now: number) => {
      waiting = 0;
      if (!visible || document.hidden) return;
      waiting = requestAnimationFrame(tick);
      const passed = last ? now - last : 16;
      last = now;
      // An interview covers the page underneath, so do not draw there.
      if (element.closest("[inert]")) return;
      if (passed < 200) {
        slow += passed > SLOW_FRAME_MS ? 1 : 0;
        judged += 1;
      }
      if (judged >= FRAMES_TO_JUDGE) {
        if (slow > judged / 2 && detail > 0.3) {
          detail = Math.max(0.3, detail * 0.72);
          size();
        }
        slow = 0;
        judged = 0;
      }
      const step = Math.min(passed, 50) / 1000;
      time += step;
      paint(step);
    };
    const start = () => {
      if (still || waiting || !visible || document.hidden) return;
      last = 0;
      waiting = requestAnimationFrame(tick);
    };
    const follow = (event: PointerEvent) => {
      mouse.x = (event.clientX / window.innerWidth) * 2 - 1;
      mouse.y = (event.clientY / window.innerHeight) * 2 - 1;
    };

    const resized = new ResizeObserver(() => {
      size();
      paint(0);
    });
    const seen = new IntersectionObserver(([entry]) => {
      visible = entry?.isIntersecting ?? true;
      start();
    });
    resized.observe(element);
    seen.observe(element);
    document.addEventListener("visibilitychange", start);
    if (still) redraw.current = () => paint(0);
    else window.addEventListener("pointermove", follow, { passive: true });
    // Labels are drawn with the page's own font, which may still be loading.
    void document.fonts?.ready.then(() => redraw.current());
    start();
    return () => {
      cancelAnimationFrame(waiting);
      resized.disconnect();
      seen.disconnect();
      redraw.current = () => {};
      document.removeEventListener("visibilitychange", start);
      window.removeEventListener("pointermove", follow);
    };
  }, []);
  return canvas;
}
