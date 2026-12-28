"use client";

import { useEffect, useRef } from "react";

/** The signal flags this site uses, each drawn on a unit square as coloured shapes. */
type Point = readonly [number, number];
type Shape = { fill: string; points: Point[] };

const BLUE = "var(--blue)";
const RED = "var(--red)";
const YELLOW = "var(--yellow)";
const WHITE = "#fff";

const box = (fill: string, x: number, y: number, w: number, h: number): Shape => ({
  fill,
  points: [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
  ],
});

const whole = (fill: string) => box(fill, 0, 0, 1, 1);

const FLAGS = {
  C: [
    box(BLUE, 0, 0, 1, 0.2),
    box(WHITE, 0, 0.2, 1, 0.2),
    box(RED, 0, 0.4, 1, 0.2),
    box(WHITE, 0, 0.6, 1, 0.2),
    box(BLUE, 0, 0.8, 1, 0.2),
  ],
  K: [box(YELLOW, 0, 0, 0.5, 1), box(BLUE, 0.5, 0, 0.5, 1)],
  N: Array.from({ length: 16 }, (_, index) => {
    const row = Math.floor(index / 4);
    const column = index % 4;
    return box((row + column) % 2 ? WHITE : BLUE, column / 4, row / 4, 0.25, 0.25);
  }),
  M: [
    whole(BLUE),
    {
      fill: WHITE,
      points: [
        [0, 0],
        [0.16, 0],
        [1, 0.84],
        [1, 1],
        [0.84, 1],
        [0, 0.16],
      ],
    },
    {
      fill: WHITE,
      points: [
        [1, 0],
        [1, 0.16],
        [0.16, 1],
        [0, 1],
        [0, 0.84],
        [0.84, 0],
      ],
    },
  ],
  U: [
    box(RED, 0, 0, 0.5, 0.5),
    box(WHITE, 0.5, 0, 0.5, 0.5),
    box(WHITE, 0, 0.5, 0.5, 0.5),
    box(RED, 0.5, 0.5, 0.5, 0.5),
  ],
  S: [whole(WHITE), box(BLUE, 0.28, 0.28, 0.44, 0.44)],
  T: [box(RED, 0, 0, 1 / 3, 1), box(WHITE, 1 / 3, 0, 1 / 3, 1), box(BLUE, 2 / 3, 0, 1 / 3, 1)],
  E: [box(BLUE, 0, 0, 1, 0.5), box(RED, 0, 0.5, 1, 0.5)],
  R: [whole(RED), box(YELLOW, 0.4, 0, 0.2, 1), box(YELLOW, 0, 0.4, 1, 0.2)],
} satisfies Record<string, Shape[]>;

export type FlagName = keyof typeof FLAGS;

export const VERDICT_FLAG = { ALLOW: "C", ASK: "K", BLOCK: "N" } as const;

const W = 100;
const H = 84;
const STEPS = 14;

/** Where a point of the cloth sits when it hangs from its top edge in a wind. */
function blown([u, v]: Point, wind: number, phase: number): Point {
  const fold = Math.sin(u * 7.2 - phase);
  return [
    u * W + v * v * (3 + 9 * wind) + Math.cos(u * 7.2 - phase) * v * 1.6,
    v * H * (1 - 0.05 * wind) + fold * v * (2 + 5 * wind) - v * v * wind * 5,
  ];
}

function path(points: Point[], wind: number, phase: number): string {
  const out: string[] = [];
  points.forEach((from, index) => {
    const to = points[(index + 1) % points.length];
    for (let step = 0; step < STEPS; step += 1) {
      const t = step / STEPS;
      const [x, y] = blown(
        [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t],
        wind,
        phase,
      );
      out.push(`${x.toFixed(2)} ${y.toFixed(2)}`);
    }
  });
  return `M${out.join("L")}Z`;
}

const EDGE = whole("none").points;
const REST = 0.28;

/**
 * One flag hanging in the wind. Raising `gust` blows it about once, then it settles. People
 * who ask for less motion see it still.
 */
export function Flag({
  name,
  gust = 0,
  delay = 0,
  seed = 0,
}: {
  name: FlagName;
  gust?: number;
  delay?: number;
  seed?: number;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const shapes = FLAGS[name];
  const rest = seed * 1.7;

  useEffect(() => {
    if (gust === 0 || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const paths = [...(svg.current?.querySelectorAll("path") ?? [])];
    const lasts = 2600;
    let frame = 0;
    const began = performance.now() + delay;
    const draw = (now: number) => {
      const t = Math.min(Math.max((now - began) / lasts, 0), 1);
      const calm = (1 - t) ** 2;
      const wind = REST + calm * Math.min(t * 8, 1);
      // Slows as it settles, and ends on a whole turn, where it began.
      const phase = rest + (1 - (1 - t) ** 2) * Math.PI * 6;
      paths.forEach((item, index) => {
        const points = index < shapes.length ? shapes[index].points : EDGE;
        item.setAttribute("d", path(points, wind, phase));
      });
      if (t < 1) frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [gust, delay, rest, shapes]);

  return (
    <svg ref={svg} className="flag" viewBox="-2 0 114 94" aria-hidden="true">
      {shapes.map((shape, index) => (
        <path key={index} fill={shape.fill} d={path(shape.points, REST, rest)} />
      ))}
      <path className="flag-edge" d={path(EDGE, REST, rest)} />
    </svg>
  );
}

/** The same flag laid flat, filling whatever space it is given. */
export function FlatFlag({ name }: { name: FlagName }) {
  return (
    <svg
      className="flat-flag"
      viewBox="0 0 1 1"
      preserveAspectRatio="none"
      shapeRendering="crispEdges"
      aria-hidden="true"
    >
      {FLAGS[name].map((shape, index) => (
        <polygon key={index} fill={shape.fill} points={shape.points.join(" ")} />
      ))}
    </svg>
  );
}
