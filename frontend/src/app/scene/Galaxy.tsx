import { useRef } from "react";
import type { PlannedSkill } from "../../api/coaching";
import {
  clamp,
  dot,
  eased,
  FONT,
  glow,
  GROUP_COLOURS,
  groupOf,
  mix,
  seeded,
  shorten,
  smooth,
  TURN,
} from "./draw";
import { useScene } from "./useScene";

type Point = readonly [x: number, y: number, z: number];
const next = seeded(7);
const around = () => (next() + next() + next() - 1.5) / 1.5;
/** Where something lies on one of three spiral arms. */
const onArm = (index: number, radius: number, spread: number): Point => {
  const angle = radius * 0.0062 + (index % 3) * (TURN / 3) + around() * spread;
  return [
    Math.cos(angle) * radius,
    around() * 60,
    Math.sin(angle) * radius,
  ] as const;
};
const DUST = Array.from({ length: 4600 }, (_, index) => {
  const far = next() ** 0.7;
  return {
    at: onArm(index, 40 + 1000 * far, 0.75 - 0.3 * far),
    far,
    bright: next(),
  };
});
const CLOUDS = Array.from({ length: 42 }, (_, index) => {
  const far = (index + 3) / 45;
  return { at: onArm(index, 60 + 900 * far, 0.3), far, kind: next() };
});
const starAt = (index: number, total: number): Point => {
  const angle = index * 2.4 + 0.4;
  const radius = 170 + 440 * Math.sqrt(index / Math.max(total, 1));
  return [
    Math.cos(angle) * radius,
    Math.sin(index * 1.7) * 80,
    Math.sin(angle) * radius,
  ];
};
const SIZES: Record<string, number> = { CORE: 11, EXPECTED: 8.5 };
const NEAR_ENOUGH = 30;
const DRAG_STARTS = 5;

/** The role's skills as stars. The list below it offers the same to everyone. */
export function Galaxy({
  skills,
  selected,
  onSelect,
}: {
  skills: PlannedSkill[];
  selected: PlannedSkill | null;
  onSelect: (skill: PlannedSkill | null) => void;
}) {
  const view = useRef({
    turn: -0.9,
    speed: 0,
    /** From 0 far away to 1 beside the chosen star. */
    close: 0,
    target: [0, 0, 0] as Point,
    hover: -1,
    drag: null as { x: number; moved: number } | null,
    stars: [] as { x: number; y: number }[],
  });

  const canvas = useScene(
    ({ c, width, height, time, step, detail, still, mouse }) => {
      const state = view.current;
      const chosen = selected
        ? skills.findIndex((skill) => skill.skill_id === selected.skill_id)
        : -1;
      if (chosen >= 0 && state.close < 0.02)
        state.target = starAt(chosen, skills.length);
      if (chosen >= 0) {
        const goal = starAt(chosen, skills.length);
        const follow = still ? 1 : 1 - Math.exp(-step * 4);
        state.target = state.target.map((value, axis) =>
          mix(value, goal[axis]!, follow),
        ) as unknown as Point;
      }
      const wanted = chosen >= 0 ? 1 : 0;
      state.close = still
        ? wanted
        : clamp(state.close + Math.sign(wanted - state.close) * step * 0.75);
      if (!still && Math.abs(wanted - state.close) < step) state.close = wanted;
      const close = smooth(state.close);
      if (!state.drag) {
        state.speed *= Math.exp(-step * 2.5);
        state.turn += (state.speed + mix(0.07, 0.03, close)) * step;
      }

      const opening = still ? 1 : eased(time, 0, 1.8);
      const wide = width > 760;
      const tilt =
        mix(mix(1.25, wide ? 0.62 : 0.95, opening), 0.34, close) +
        mouse.y * 0.03;
      const away = mix(mix(2600, wide ? 1330 : 1500, opening), 470, close);
      const zoom = Math.min(width * 0.8, height * 1.55);
      const x0 = mix(width / 2, wide ? width * 0.3 : width / 2, close);
      const y0 = height * mix(0.54, 0.5, close);
      const place = ([px, py, pz]: Point) => {
        const x = px - state.target[0] * close;
        const y = py - state.target[1] * close;
        const z = pz - state.target[2] * close;
        const cos = Math.cos(state.turn);
        const sin = Math.sin(state.turn);
        const across = x * cos - z * sin;
        const deep = x * sin + z * cos;
        const down = y * Math.cos(tilt) - deep * Math.sin(tilt);
        const distance = y * Math.sin(tilt) + deep * Math.cos(tilt) + away;
        const scale = zoom / Math.max(distance, 1);
        return {
          x: x0 + across * scale,
          y: y0 + down * scale,
          scale,
          distance,
        };
      };

      c.fillStyle = "#05050f";
      c.fillRect(0, 0, width, height);
      c.globalCompositeOperation = "lighter";
      const centre = place([0, 0, 0]);
      if (centre.distance > 80) {
        const fade = opening * (1 - close * 0.5);
        glow(
          c,
          centre.x,
          centre.y,
          600 * centre.scale,
          "140,100,255",
          0.42 * fade,
        );
        glow(
          c,
          centre.x,
          centre.y,
          190 * centre.scale,
          "255,214,190",
          0.75 * fade,
        );
      }
      if (detail > 0.5)
        for (const { at, far, kind } of CLOUDS) {
          const spot = place(at);
          if (spot.distance > 120)
            glow(
              c,
              spot.x,
              spot.y,
              Math.min((150 + 130 * kind) * spot.scale, 600),
              far < 0.3
                ? "255,170,190"
                : kind > 0.6
                  ? "60,190,200"
                  : kind > 0.3
                    ? "120,90,255"
                    : "220,80,170",
              (0.16 - 0.07 * far) * opening * (1 - close * 0.35),
            );
        }
      const dust = Math.round(DUST.length * detail);
      for (let index = 0; index < dust; index++) {
        const { at, far, bright } = DUST[index]!;
        const spot = place(at);
        if (
          spot.distance < 60 ||
          spot.x < 0 ||
          spot.x > width ||
          spot.y < 0 ||
          spot.y > height
        )
          continue;
        c.fillStyle = `rgba(${
          far < 0.18
            ? "255,226,205"
            : bright > 0.72
              ? "110,235,215"
              : bright > 0.4
                ? "165,150,255"
                : "240,150,215"
        },${opening * (0.25 + 0.6 * bright) * clamp((spot.distance - 60) / 200)})`;
        const size = clamp((0.9 + 2.2 * bright) * spot.scale, 0.8, 5);
        if (size > 2) dot(c, spot.x, spot.y, size / 2);
        else c.fillRect(spot.x - size / 2, spot.y - size / 2, size, size);
      }

      const spots = skills.map((_, index) =>
        place(starAt(index, skills.length)),
      );
      state.stars = spots.map(({ x, y, distance }) =>
        distance > 90 ? { x, y } : { x: -999, y: -999 },
      );
      c.lineWidth = 1;
      c.strokeStyle = `rgba(180,170,255,${0.24 * opening * (1 - close * 0.6)})`;
      spots.forEach((spot, index) => {
        const other = spots[index - 3];
        if (!other || spot.distance < 90 || other.distance < 90) return;
        c.beginPath();
        c.moveTo(spot.x, spot.y);
        c.lineTo(other.x, other.y);
        c.stroke();
      });

      skills.forEach((skill, index) => {
        const spot = spots[index]!;
        if (spot.distance < 90) return;
        const group = groupOf(skill);
        const colour = GROUP_COLOURS[group];
        const shown = still
          ? 1
          : eased(time, 0.7 + index * 0.05, 1.4 + index * 0.05);
        const hovered = index === state.hover;
        const here = index === chosen;
        const radius =
          (SIZES[skill.importance] ?? 7) *
          spot.scale *
          shown *
          (hovered ? 1.6 : 1);
        const beat =
          group === "practise" ? 0.8 + 0.3 * Math.sin(time * 4 + index) : 1;
        c.globalCompositeOperation = "lighter";
        glow(
          c,
          spot.x,
          spot.y,
          Math.min(radius * 6 * beat, 300),
          colour,
          (group === "untested" && !hovered ? 0.32 : 0.85) *
            (here ? 1 : 1 - close * 0.4),
        );
        if (!here || close < 0.5) {
          c.fillStyle = group === "untested" ? `rgba(${colour},.75)` : "#fff";
          dot(c, spot.x, spot.y, radius * 0.55);
        }
        if (group === "practise" && !here) {
          const wave = (time * 0.7 + index * 0.3) % 1;
          c.strokeStyle = `rgba(${colour},${(1 - wave) * 0.7})`;
          c.lineWidth = 1.6;
          c.beginPath();
          c.arc(spot.x, spot.y, radius * (1 + 2.6 * wave), 0, TURN);
          c.stroke();
        }
      });

      // Names, nearest first. One that would cover another is left out.
      const taken: { left: number; right: number; y: number }[] = [];
      const nearest = skills
        .map((skill, index) => ({ skill, index, spot: spots[index]! }))
        .filter(({ index, spot }) => index !== chosen && spot.distance > 90)
        .sort(
          (a, b) =>
            Number(b.index === state.hover) - Number(a.index === state.hover) ||
            a.spot.distance - b.spot.distance,
        );
      c.globalCompositeOperation = "source-over";
      c.textAlign = "left";
      for (const { skill, index, spot } of nearest) {
        const hovered = index === state.hover;
        const strength =
          (still ? 1 : eased(time, 0.7 + index * 0.05, 1.4 + index * 0.05)) *
          (hovered ? 1 : clamp(1.9 - spot.distance / 1500, 0.65) * (1 - close));
        if (strength < 0.05) continue;
        c.font = `600 ${clamp(19.5 * spot.scale, 12, 18)}px ${FONT}`;
        const label = shorten(c, skill.skill_name, 170);
        const long = c.measureText(label).width;
        const gap = 14 * spot.scale + 7;
        const left =
          spot.x + gap + long < width - 8 ? spot.x + gap : spot.x - gap - long;
        const box = { left, right: left + long, y: spot.y };
        if (
          taken.some(
            (other) =>
              Math.abs(other.y - box.y) < 19 &&
              other.left < box.right + 6 &&
              box.left < other.right + 6,
          )
        )
          continue;
        taken.push(box);
        c.shadowColor = "#05050f";
        c.shadowBlur = 8;
        c.fillStyle = `rgba(${groupOf(skill) === "untested" ? "190,194,226" : "255,255,255"},${strength})`;
        c.fillText(label, left, spot.y + 5);
        c.shadowBlur = 0;
      }

      const planet = spots[chosen];
      if (!planet || close < 0.03) return;
      const skill = skills[chosen]!;
      const colour = GROUP_COLOURS[groupOf(skill)];
      const radius = Math.min(width * 0.12, height * 0.2) * close;
      const { x, y } = planet;
      const moons = (skill.observations[0]?.missing ?? []).slice(0, 4);
      const orbit = (front: boolean) => {
        c.strokeStyle = `rgba(${colour},${0.32 * close})`;
        c.lineWidth = 1.2;
        [1.85, 2.3].forEach((far) => {
          c.beginPath();
          c.ellipse(
            x,
            y,
            radius * far,
            radius * far * 0.35,
            -0.13,
            front ? 0 : Math.PI,
            front ? Math.PI : TURN,
          );
          c.stroke();
        });
        moons.forEach((name, index) => {
          const angle = time * 0.4 + (index * TURN) / moons.length;
          const near = Math.sin(angle);
          if (near > 0 !== front) return;
          const far = radius * (1.85 + (index % 2) * 0.45);
          const mx = x + Math.cos(angle) * far;
          const my = y + near * far * 0.35 - Math.cos(angle) * far * 0.13;
          glow(c, mx, my, 30, colour, 0.9 * close);
          c.fillStyle = `rgba(255,255,255,${close})`;
          dot(c, mx, my, 5 + 2 * near);
          c.font = `600 13px ${FONT}`;
          c.textAlign = "center";
          c.shadowColor = "#05050f";
          c.shadowBlur = 8;
          c.fillText(shorten(c, name, 130), mx, my + 24);
          c.shadowBlur = 0;
        });
      };
      c.globalCompositeOperation = "source-over";
      orbit(false);
      glow(c, x, y, radius * 2.6, colour, 0.5 * close);
      c.save();
      c.beginPath();
      c.arc(x, y, radius, 0, TURN);
      c.clip();
      const ball = c.createRadialGradient(
        x - radius * 0.45,
        y - radius * 0.5,
        radius * 0.05,
        x,
        y,
        radius * 1.15,
      );
      ball.addColorStop(0, "#ffffff");
      ball.addColorStop(0.3, `rgb(${colour})`);
      ball.addColorStop(0.68, "#6b4fd0");
      ball.addColorStop(1, "#1c1246");
      c.fillStyle = ball;
      c.fillRect(x - radius, y - radius, radius * 2, radius * 2);
      c.globalCompositeOperation = "overlay";
      for (let band = 0; band < 12; band++) {
        c.strokeStyle = band % 2 ? "rgba(255,255,255,.3)" : "rgba(40,0,80,.34)";
        c.lineWidth = radius * (0.05 + 0.06 * Math.abs(Math.sin(band * 2.3)));
        c.beginPath();
        for (let point = 0; point <= 24; point++) {
          const side = (point / 12 - 1) * radius;
          c.lineTo(
            x + side,
            y +
              (band / 11 - 0.5) * 2 * radius +
              Math.sin(point * 0.36 + time + band * 1.3) * radius * 0.05 -
              side * 0.16,
          );
        }
        c.stroke();
      }
      c.restore();
      orbit(true);
    },
  );

  const starUnder = (event: React.PointerEvent<HTMLCanvasElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - box.left;
    const y = event.clientY - box.top;
    let found = -1;
    let best = NEAR_ENOUGH;
    view.current.stars.forEach((star, index) => {
      const far = Math.hypot(star.x - x, star.y - y);
      if (far < best) {
        best = far;
        found = index;
      }
    });
    return found;
  };
  return (
    <canvas
      ref={canvas}
      className="scene"
      aria-hidden="true"
      onPointerDown={(event) => {
        view.current.drag = { x: event.clientX, moved: 0 };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        const state = view.current;
        if (state.drag) {
          const moved = event.clientX - state.drag.x;
          state.drag = {
            x: event.clientX,
            moved: state.drag.moved + Math.abs(moved),
          };
          state.turn -= moved * 0.004;
          state.speed = -moved * 0.12;
        } else state.hover = starUnder(event);
        event.currentTarget.style.cursor =
          state.hover >= 0 ? "pointer" : state.drag ? "grabbing" : "grab";
      }}
      onPointerUp={(event) => {
        const { drag } = view.current;
        view.current.drag = null;
        if (!drag || drag.moved > DRAG_STARTS) return;
        const found = starUnder(event);
        onSelect(skills[found] ?? null);
      }}
      onPointerCancel={() => {
        view.current.drag = null;
      }}
      onPointerLeave={() => {
        view.current.hover = -1;
      }}
    />
  );
}
