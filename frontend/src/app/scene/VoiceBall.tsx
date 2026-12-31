import { useRef } from "react";
import { clamp, glow, mix, TURN } from "./draw";
import { useScene } from "./useScene";

const POINTS = 2200;
/** Spread evenly over a ball. */
const BALL = Array.from({ length: POINTS }, (_, index) => {
  const y = 1 - (2 * (index + 0.5)) / POINTS;
  const radius = Math.sqrt(1 - y * y);
  const angle = index * 2.39996;
  return [Math.cos(angle) * radius, y, Math.sin(angle) * radius] as const;
});
const HUES = { idle: 256, speaking: 282, recording: 172, thinking: 222 };

/** A ball of light that moves with the voice. The stage around it sets the mood. */
export function VoiceBall() {
  const now = useRef({ level: 0, hue: HUES.idle, turn: 0 });
  const canvas = useScene(({ c, width, height, time, step, detail }) => {
    const stage = c.canvas.closest<HTMLElement>(".iv-stage");
    const mood =
      (["recording", "speaking", "thinking"] as const).find((name) =>
        stage?.classList.contains(`voice-${name}`),
      ) ?? "idle";
    const heard = Number(stage?.style.getPropertyValue("--voice-level")) || 0;
    const wanted =
      mood === "recording"
        ? heard
        : mood === "speaking"
          ? 0.35 + 0.25 * Math.sin(time * 9) * Math.sin(time * 4.1)
          : 0;
    const state = now.current;
    const soften = step ? 1 - Math.exp(-step * 9) : 1;
    state.level = mix(state.level, wanted, soften);
    state.hue = mix(state.hue, HUES[mood], soften * 0.5);
    state.turn += step * (mood === "thinking" ? 1.5 : 0.32);
    const { hue, turn } = state;
    const level = clamp(state.level);

    const x0 = width / 2;
    const y0 = height / 2;
    const size = Math.min(width, height) * 0.24 * (1 + level * 0.1);
    c.globalCompositeOperation = "lighter";
    glow(c, x0, y0, size * 1.85, "120,90,255", 0.42 + level * 0.3);
    for (let line = 0; line < 4; line++) {
      c.beginPath();
      for (let point = 0; point <= 110; point++) {
        const angle = (point / 110) * TURN;
        const wave =
          Math.sin(angle * (3 + line) + time * (2 + line * 0.4)) *
          Math.sin(angle * 2 - time * 1.3);
        const radius =
          size * (1.24 + line * 0.06 + (0.02 + level * 0.24) * wave);
        c.lineTo(x0 + Math.cos(angle) * radius, y0 + Math.sin(angle) * radius);
      }
      c.strokeStyle = `hsla(${hue + line * 16},90%,76%,${0.5 - line * 0.1})`;
      c.lineWidth = 1.4;
      c.stroke();
    }
    const move = 0.03 + level * 0.17;
    const every = detail < 0.5 ? 3 : detail < 0.8 ? 2 : 1;
    for (let index = 0; index < POINTS; index += every) {
      const [x, y, z] = BALL[index]!;
      const out =
        1 +
        move *
          (Math.sin(x * 3.1 + time * 2.3) * Math.cos(y * 3.7 - time * 1.7) +
            0.6 * Math.sin(z * 5.3 + time * 3.1 + y * 4));
      const across = x * Math.cos(turn) - z * Math.sin(turn);
      const deep = x * Math.sin(turn) + z * Math.cos(turn);
      const down = y * 0.94 - deep * 0.34;
      const near = y * 0.34 + deep * 0.94;
      const scale = (1.15 / (1.35 - near * 0.3)) * size * out;
      c.fillStyle = `hsla(${hue + 46 * Math.sin(across * 1.7 + down * 1.3 + time * 0.7)},95%,${68 + 12 * near}%,${0.16 + 0.7 * ((near + 1) / 2) ** 1.7})`;
      const dotSize = (0.8 + 0.9 * ((near + 1) / 2)) * (every > 1 ? 1.4 : 1);
      c.fillRect(
        x0 + across * scale - dotSize / 2,
        y0 + down * scale - dotSize / 2,
        dotSize,
        dotSize,
      );
    }
  });
  return <canvas ref={canvas} className="scene" />;
}
