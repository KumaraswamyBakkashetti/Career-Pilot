import type { PlannedSkill } from "../../api/coaching";

type Canvas = CanvasRenderingContext2D;
/** Red, green and blue as "r,g,b", so the strength can be added. */
export type Rgb = string;

export const TURN = Math.PI * 2;
export const MINT: Rgb = "110,245,191";
export const AMBER: Rgb = "255,198,92";
export const GREY: Rgb = "150,154,198";
export const VIOLET: Rgb = "150,130,255";
export const FONT = '"Inter Variable", Inter, sans-serif';

export const clamp = (value: number, low = 0, high = 1) =>
  Math.min(high, Math.max(low, value));
export const mix = (from: number, to: number, part: number) =>
  from + (to - from) * part;
/** How far a change from one moment to another is, slowing down at the end. */
export const eased = (time: number, start: number, end: number) =>
  1 - (1 - clamp((time - start) / (end - start))) ** 3;
export const smooth = (x: number) =>
  x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2;

/** The same "random" numbers every time, so a picture does not change. */
export function seeded(seed: number) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
}

export function glow(
  c: Canvas,
  x: number,
  y: number,
  radius: number,
  colour: Rgb,
  strength: number,
) {
  if (radius < 0.5 || strength < 0.004) return;
  const light = c.createRadialGradient(x, y, 0, x, y, radius);
  light.addColorStop(0, `rgba(${colour},${strength})`);
  light.addColorStop(0.4, `rgba(${colour},${strength * 0.32})`);
  light.addColorStop(1, `rgba(${colour},0)`);
  c.fillStyle = light;
  c.fillRect(x - radius, y - radius, radius * 2, radius * 2);
}

export function dot(c: Canvas, x: number, y: number, radius: number) {
  c.beginPath();
  c.arc(x, y, Math.max(radius, 0), 0, TURN);
  c.fill();
}

export function shorten(c: Canvas, text: string, width: number) {
  if (c.measureText(text).width <= width) return text;
  let end = text.length;
  while (end > 1 && c.measureText(`${text.slice(0, end)}…`).width > width)
    end -= 1;
  return `${text.slice(0, end).trimEnd()}…`;
}

/** What the interviews showed. Not tested stays its own group: it is not a gap. */
export type SkillGroup = "well" | "practise" | "untested";
export const groupOf = ({ state }: PlannedSkill): SkillGroup =>
  state === "ANSWERED_WELL"
    ? "well"
    : state === "NOT_TESTED"
      ? "untested"
      : "practise";
export const GROUP_COLOURS: Record<SkillGroup, Rgb> = {
  well: MINT,
  practise: AMBER,
  untested: GREY,
};
