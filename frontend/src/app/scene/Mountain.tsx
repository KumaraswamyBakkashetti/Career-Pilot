import {
  AMBER,
  clamp,
  dot,
  eased,
  FONT,
  glow,
  MINT,
  mix,
  seeded,
  shorten,
  TURN,
} from "./draw";
import { useScene } from "./useScene";

/** The height of the ground. The main mountain stands at x 0, z 11. */
const ground = (x: number, z: number) =>
  5.6 *
    Math.exp(-(x * x) / 7.5 - (z - 11) ** 2 / 11) *
    (1 + 0.1 * Math.sin(x * 2.3 + z) + 0.07 * Math.sin(z * 3.1 - x * 1.7)) +
  2.3 * Math.exp(-((x - 6.5) ** 2) / 8 - (z - 14) ** 2 / 8) +
  2.7 * Math.exp(-((x + 6.8) ** 2) / 9 - (z - 15) ** 2 / 9) +
  0.16 * Math.sin(x * 1.6 + z * 0.8) +
  0.13 * Math.sin(z * 1.9 - x);

const STEPS = 200;
const TRAIL = Array.from({ length: STEPS + 1 }, (_, index) => {
  const part = index / STEPS;
  const z = mix(6.1, 11, part ** 0.95);
  const x = Math.sin(part * 12.5 + 0.4) * mix(3.1, 0, part ** 0.75);
  return [x, ground(x, z) + 0.06, z] as const;
});
const next = seeded(5);
const STARS = Array.from({ length: 160 }, () => [
  next(),
  next() * 0.7,
  next(),
  next(),
]) as [number, number, number, number][];

/** The way to the job as a mountain trail. Scrolling the list climbs it. */
export function Mountain({
  done,
  steps,
  goal,
}: {
  /** The part of the skills that was answered well, from 0 to 1. */
  done: number;
  /** What to practise, in order. */
  steps: string[];
  goal: string;
}) {
  const canvas = useScene(
    ({ c, width, height, time, detail, still, mouse }) => {
      const list = c.canvas.closest(".pg-climb")?.getBoundingClientRect();
      const room = Math.max((list?.height ?? 0) - window.innerHeight * 0.7, 1);
      const climbed = clamp((90 - (list?.top ?? 0)) / room);
      const opening = still ? 1 : eased(time, 0, 1.8);
      const turn = mix(-0.5, 0.3, climbed) + mouse.x * 0.03;
      const eyeY = mix(2.9, 4.6, climbed);
      const eyeZ = mix(-4.4, -1.6, climbed) - 3 * (1 - opening);
      const cos = Math.cos(turn);
      const sin = Math.sin(turn);
      const zoom = Math.min(width * 1.25, height * 1.1);
      const x0 = width / 2;
      const y0 = height * 0.62;

      const sky = c.createLinearGradient(0, 0, 0, height * 0.85);
      sky.addColorStop(0, "#04061a");
      sky.addColorStop(0.5, "#0c1546");
      sky.addColorStop(0.85, "#3b2a7c");
      sky.addColorStop(1, "#7a3f8e");
      c.fillStyle = sky;
      c.fillRect(0, 0, width, height);
      for (const [x, y, bright, phase] of STARS) {
        c.fillStyle = `rgba(255,255,255,${bright * (0.55 + 0.45 * Math.sin(time * 2 + phase * 30))})`;
        dot(c, x * width, y * height, 0.5 + phase);
      }

      c.globalCompositeOperation = "lighter";
      const strip = detail < 0.6 ? 12 : 5;
      const unit = height / 900;
      for (let x = 0; x < width; x += strip)
        for (const [colour, phase, base] of [
          ["80,255,190", 0, 0.38],
          ["150,110,255", 2.2, 0.29],
        ] as const) {
          const u = x / unit;
          const bottom =
            base * height +
            (Math.sin(u * 0.0031 + time * 0.28 + phase) * 90 +
              Math.sin(u * 0.0082 - time * 0.22 + phase * 2) * 40) *
              unit;
          const tall =
            (260 + 90 * Math.sin(u * 0.013 + time * 0.7 + phase)) * unit;
          const light = clamp(
            0.15 +
              0.12 * Math.sin(u * 0.021 + time * 0.9 + phase) +
              0.05 * Math.sin(u * 0.09 + time),
            0.02,
          );
          const curtain = c.createLinearGradient(
            0,
            bottom - tall,
            0,
            bottom + 24,
          );
          curtain.addColorStop(0, `rgba(${colour},0)`);
          curtain.addColorStop(0.85, `rgba(${colour},${light * opening})`);
          curtain.addColorStop(1, `rgba(${colour},0)`);
          c.fillStyle = curtain;
          c.fillRect(x, bottom - tall, strip, tall + 24);
        }
      const moonX = width * (0.76 - turn * 0.12);
      const moonY = height * 0.24;
      const moonSize = Math.min(width, height) * 0.075;
      glow(c, moonX, moonY, moonSize * 4.4, "255,214,170", 0.55);
      c.globalCompositeOperation = "source-over";
      const moon = c.createRadialGradient(
        moonX - moonSize * 0.3,
        moonY - moonSize * 0.3,
        moonSize * 0.1,
        moonX,
        moonY,
        moonSize,
      );
      moon.addColorStop(0, "#fffaf0");
      moon.addColorStop(1, "#ffcf9e");
      c.fillStyle = moon;
      dot(c, moonX, moonY, moonSize);

      const place = (x: number, y: number, z: number): [number, number] => {
        const deep = z - 11;
        const distance = x * sin + deep * cos + 11 - eyeZ;
        return [
          x0 + ((x * cos - deep * sin) * zoom) / distance,
          y0 - ((y - eyeY) * zoom) / distance,
        ];
      };
      const edge = c.createLinearGradient(0, height * 0.16, 0, height);
      edge.addColorStop(0, "#fff0d8");
      edge.addColorStop(0.22, "#ff9db0");
      edge.addColorStop(0.5, "#9a86ff");
      edge.addColorStop(1, "#2f2d7c");
      const body = c.createLinearGradient(0, height * 0.18, 0, height);
      body.addColorStop(0, "#3a2466");
      body.addColorStop(0.5, "#141440");
      body.addColorStop(1, "#070818");
      c.strokeStyle = edge;
      const rows = Math.round(mix(34, 66, detail));
      const columns = Math.round(mix(60, 120, detail));
      for (let row = 0; row < rows; row++) {
        const part = row / (rows - 1);
        const distance = mix(24, 2, part ** 0.9);
        c.beginPath();
        for (let column = 0; column <= columns; column++) {
          const across = (column / columns - 0.5) * 2.6 * distance;
          const deep = distance + eyeZ - 11;
          const x = across * cos + deep * sin;
          const z = -across * sin + deep * cos + 11;
          c.lineTo(
            x0 + (across * zoom) / distance,
            y0 - ((ground(x, z) * opening - eyeY) * zoom) / distance,
          );
        }
        c.globalAlpha = clamp((24 - distance) / 7) * 0.75;
        c.lineWidth = mix(0.7, 1.8, part);
        c.stroke();
        c.lineTo(width + 900, height + 60);
        c.lineTo(-900, height + 60);
        c.closePath();
        c.globalAlpha = 1;
        c.globalCompositeOperation = "source-over";
        c.fillStyle = body;
        // Fill below the line, but keep the line itself visible.
        c.save();
        c.translate(0, 1.2);
        c.fill();
        c.restore();
      }

      const trail = TRAIL.map(([x, y, z]) => place(x, y * opening, z));
      const line = (from: number, to: number) => {
        c.beginPath();
        for (let index = from; index <= to; index++) c.lineTo(...trail[index]!);
        c.stroke();
      };
      const here = Math.round(STEPS * mix(0.08, 0.98, done) * opening);
      c.lineCap = "round";
      c.lineJoin = "round";
      c.setLineDash([1, 9]);
      c.strokeStyle = "rgba(255,255,255,.6)";
      c.lineWidth = 3;
      line(here, STEPS);
      c.setLineDash([]);
      c.globalCompositeOperation = "lighter";
      for (const [size, colour] of [
        [18, "rgba(255,190,80,.14)"],
        [9, "rgba(255,190,80,.3)"],
        [3.6, "rgba(255,240,200,1)"],
      ] as const) {
        c.lineWidth = size;
        c.strokeStyle = colour;
        line(0, here);
      }
      glow(c, ...trail[here]!, 60, "255,215,140", 1);
      const wave = (time * 0.6) % 1;
      c.strokeStyle = `rgba(255,230,190,${1 - wave})`;
      c.lineWidth = 2;
      c.beginPath();
      c.arc(...trail[here]!, 8 + 26 * wave, 0, TURN);
      c.stroke();
      c.globalCompositeOperation = "source-over";

      const shown = steps.slice(0, width > 460 ? 3 : 2);
      const start = here / STEPS;
      const signs = [
        { name: "You are here", at: start, colour: "255,220,150", pole: 46 },
        ...shown.map((name, index) => ({
          name,
          at: mix(start, 0.97, (index + 1) / (shown.length + 1)),
          colour: AMBER,
          pole: 46,
        })),
        { name: goal || "Your goal", at: 1, colour: MINT, pole: 74 },
      ];
      c.font = `600 13.5px ${FONT}`;
      signs.forEach(({ name, at, colour, pole }, index) => {
        const visible = still
          ? 1
          : eased(time, 1 + index * 0.15, 1.6 + index * 0.15);
        if (!visible) return;
        const [x, y] = trail[Math.round(at * STEPS)]!;
        if (y > height + 20) return;
        c.globalAlpha = visible;
        const text = shorten(c, name, Math.min(170, width * 0.4));
        const wide = c.measureText(text).width + 24;
        const left = clamp(
          index % 2 ? x - wide + 2 : x - 2,
          8,
          width - wide - 8,
        );
        const top = Math.max(y - pole - 30, 8);
        c.strokeStyle = "rgba(255,255,255,.75)";
        c.lineWidth = 2;
        c.beginPath();
        c.moveTo(x, y);
        c.lineTo(x, top + 28);
        c.stroke();
        glow(c, x, y, 20, colour, 0.9);
        c.fillStyle = "#fff";
        dot(c, x, y, 4.5);
        c.fillStyle = "#1b1a40";
        c.strokeStyle = `rgba(${colour},.75)`;
        c.lineWidth = 1.2;
        c.beginPath();
        c.roundRect(left, top, wide, 30, 15);
        c.fill();
        c.stroke();
        c.fillStyle = "#fff";
        c.textAlign = "left";
        c.fillText(text, left + 12, top + 20);
        c.globalAlpha = 1;
      });
    },
  );
  return <canvas ref={canvas} className="scene" aria-hidden="true" />;
}
