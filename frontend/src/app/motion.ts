import { flushSync } from "react-dom";
import "./motion.css";

export const lessMotion = () =>
  typeof window.matchMedia !== "function" ||
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** What was clicked last, so the next screen can grow out of it. */
let origin: { box: DOMRect; at: number } | null = null;
const RECENT_MS = 700;
window.addEventListener(
  "click",
  (event) => {
    const target =
      event.target instanceof Element &&
      event.target.closest("button, a, [data-grow]");
    origin = target
      ? { box: target.getBoundingClientRect(), at: performance.now() }
      : null;
  },
  true,
);

function run(kind: "grow" | "fade" | "theme", change: () => void) {
  const root = document.documentElement;
  root.dataset.moving = kind;
  const transition = document.startViewTransition(() => flushSync(change));
  const done = () => {
    delete root.dataset.moving;
  };
  // A newer transition skips this one, which is not an error.
  transition.ready.catch(() => {});
  transition.finished.then(done, done);
}

const canMove = () =>
  typeof document.startViewTransition === "function" &&
  !document.hidden &&
  !lessMotion();

/** Changes the screen. It grows out of the button that was just pressed. */
export function moveTo(change: () => void) {
  if (!canMove()) {
    change();
    return;
  }
  const box =
    origin && performance.now() - origin.at < RECENT_MS ? origin.box : null;
  if (box) {
    const { style } = document.documentElement;
    style.setProperty("--from-top", `${Math.max(0, box.top)}px`);
    style.setProperty("--from-left", `${Math.max(0, box.left)}px`);
    style.setProperty(
      "--from-right",
      `${Math.max(0, window.innerWidth - box.right)}px`,
    );
    style.setProperty(
      "--from-bottom",
      `${Math.max(0, window.innerHeight - box.bottom)}px`,
    );
  }
  run(box ? "grow" : "fade", change);
}

/** Sweeps the other theme across the screen, starting at the switch. */
export function sweep(change: () => void) {
  if (!canMove()) {
    change();
    return;
  }
  const { style } = document.documentElement;
  const box = origin?.box;
  style.setProperty("--from-x", box ? `${box.left + box.width / 2}px` : "50%");
  style.setProperty("--from-y", box ? `${box.top + box.height / 2}px` : "0px");
  run("theme", change);
}
