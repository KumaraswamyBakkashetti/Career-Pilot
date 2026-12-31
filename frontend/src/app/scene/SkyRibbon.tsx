import {
  clamp,
  dot,
  eased,
  FONT,
  glow,
  mix,
  seeded,
  shorten,
  TURN,
  VIOLET,
} from "./draw";
import { useScene } from "./useScene";

/** Sky colours from top to bottom, dark enough for white text all day. */
const SKIES = {
  dawn: ["#171241", "#43256f", "#7d3a78", "#c9705f"],
  day: ["#101a4a", "#1d2f78", "#2f4f9c", "#5a7fc0"],
  dusk: ["#140f3a", "#3a1f66", "#7a2f6e", "#b8574f"],
  night: ["#04051a", "#0b1140", "#1e2670", "#4a3fa8"],
} as const;

function skyAt(hour: number): keyof typeof SKIES {
  if (hour >= 5 && hour < 9) return "dawn";
  if (hour >= 9 && hour < 17) return "day";
  return hour >= 17 && hour < 20 ? "dusk" : "night";
}

const LINES = 80;
const next = seeded(21);
const STARS = Array.from({ length: 200 }, () => [
  next(),
  next() * 0.7,
  next(),
  next(),
]) as [number, number, number, number][];

/** A ribbon of light from where the student is to the job they want. */
export function SkyRibbon({ steps, goal }: { steps: string[]; goal: string }) {
  const sky = skyAt(new Date().getHours());
  const canvas = useScene(({ c, width, height, time, detail, mouse }) => {
    const wide = width > 760;
    const back = c.createLinearGradient(0, 0, 0, height);
    SKIES[sky].forEach((colour, index) =>
      back.addColorStop([0, 0.45, 0.78, 1][index]!, colour),
    );
    c.fillStyle = back;
    c.fillRect(0, 0, width, height);

    c.globalCompositeOperation = "lighter";
    const shiftX = mouse.x * 14;
    const shiftY = mouse.y * 10;
    if (sky === "night") {
      glow(
        c,
        width * 0.8 - shiftX,
        height * 0.2,
        height * 0.5,
        "190,200,255",
        0.42,
      );
      for (const [x, y, bright, phase] of STARS) {
        c.fillStyle = `rgba(255,255,255,${bright * (0.6 + 0.4 * Math.sin(time * 2 + phase * 30))})`;
        dot(
          c,
          x * width - shiftX * phase,
          y * height - shiftY * phase,
          0.5 + phase * 1.1,
        );
      }
    } else
      glow(
        c,
        width * 0.78 - shiftX,
        height * (sky === "day" ? 0.1 : 0.94),
        height * 0.95,
        sky === "day" ? "170,210,255" : "255,160,110",
        0.42,
      );

    const middle = (u: number): [number, number] => [
      mix(-0.06, 1.07, u) * width,
      (mix(0.93, wide ? 0.2 : 0.42, u ** 1.25) +
        Math.sin(u * 6.5 + time * 0.55) * 0.035) *
        height,
    ];
    const colours = c.createLinearGradient(0, 0, width, 0);
    [
      [0, "255,150,120"],
      [0.35, "255,120,190"],
      [0.62, "150,120,255"],
      [1, "110,245,200"],
    ].forEach(([stop, colour]) =>
      colours.addColorStop(
        Number(stop),
        `rgba(${colour},${wide ? 0.34 : 0.22})`,
      ),
    );
    c.strokeStyle = colours;
    const lines = Math.round(LINES * detail);
    const drawn = eased(time, 0.1, 2);
    for (let line = 0; line < lines; line++) {
      const side = line / (lines - 1) - 0.5;
      c.lineWidth = line % 9 ? 1.1 : 2.2;
      c.beginPath();
      for (let point = 0; point <= 80 * drawn; point++) {
        const u = point / 80;
        const [x, y] = middle(u);
        const spread = (0.07 + 0.3 * Math.sin(u * Math.PI)) * height;
        c.lineTo(
          x - shiftX * 1.6,
          y +
            side *
              spread *
              Math.cos(u * 5.2 + time * 0.5 + side * 1.9) *
              (wide ? 1 : 0.7) +
            Math.sin(u * 11 + side * 5 + time * 0.8) * height * 0.015 -
            shiftY * 1.4,
        );
      }
      c.stroke();
    }

    if (!wide) return;
    const stops = [
      { name: "You are here", at: 0.47, main: true },
      ...steps.slice(0, 2).map((name, index) => ({
        name,
        at: 0.57 + index * 0.095,
        main: false,
      })),
      ...(goal ? [{ name: goal, at: 0.85, main: true }] : []),
    ];
    stops.forEach(({ name, at, main }, index) => {
      const shown = eased(time, 0.9 + index * 0.25, 1.6 + index * 0.25);
      if (!shown) return;
      const [x0, y0] = middle(at);
      const x = x0 - shiftX * 1.6;
      const y = y0 - shiftY * 1.4;
      glow(
        c,
        x,
        y,
        (main ? 76 : 46) * shown,
        index ? VIOLET : "255,220,170",
        0.9,
      );
      c.fillStyle = "#fff";
      dot(c, x, y, (main ? 8 : 5) * shown);
      if (!index) {
        const wave = (time * 0.6) % 1;
        c.strokeStyle = `rgba(255,230,190,${(1 - wave) * shown})`;
        c.lineWidth = 2;
        c.beginPath();
        c.arc(x, y, 9 + 34 * wave, 0, TURN);
        c.stroke();
      }
      c.globalCompositeOperation = "source-over";
      c.font = `600 ${main ? 17 : 14}px ${FONT}`;
      c.textAlign = "center";
      c.shadowColor = "rgba(6,5,26,.9)";
      c.shadowBlur = 12;
      c.fillStyle = `rgba(255,255,255,${shown})`;
      const label = shorten(c, name, 190);
      const half = c.measureText(label).width / 2;
      c.fillText(label, clamp(x, half + 12, width - half - 14), y - 26);
      c.shadowBlur = 0;
      c.globalCompositeOperation = "lighter";
    });
  });
  return <canvas ref={canvas} className="scene" aria-hidden="true" />;
}
