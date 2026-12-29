// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import type { CurveProps } from 'recharts';

type Factory = Exclude<CurveProps['type'], string | undefined>;
type Point = { x: number; y: number };

// Compute slopes in screen coordinates. Zero tangents at extrema keep peaks
// on the samples. Irregular time intervals weight the adjacent slopes.
function tangents(points: Point[]) {
  const n = points.length;
  const dx = new Float64Array(n);
  const slope = new Float64Array(n);
  const m = new Float64Array(n);
  for (let i = 1; i < n; i++) {
    const a = points[i - 1]!,
      b = points[i]!;
    dx[i] = b.x - a.x;
    slope[i] = dx[i]! > 0 ? (b.y - a.y) / dx[i]! : 0;
  }
  m[0] = slope[1]!;
  m[n - 1] = slope[n - 1]!;
  // Bounded relaxation of the cubic spline equations. On a flat segment
  // or a direction change leave the shared tangent at zero.
  for (let pass = 0; pass < 18; pass++) {
    let delta = 0;
    for (let i = 1; i < n - 1; i++) {
      const a = slope[i]!,
        b = slope[i + 1]!;
      if (a * b <= 0) continue;
      const left = dx[i]!,
        right = dx[i + 1]!;
      const ideal =
        ((3 * a - m[i - 1]!) * right + (3 * b - m[i + 1]!) * left) /
        (2 * (left + right));
      const limit = 2.4 * Math.min(Math.abs(a), Math.abs(b));
      const next =
        Math.sign(a) * Math.max(0, Math.min(limit, Math.sign(a) * ideal));
      delta = Math.max(delta, Math.abs(next - m[i]!));
      m[i] = next;
    }
    if (delta < 1e-7) break;
  }
  return m;
}

// Recharts uses the same D3 factory for the stroke and the filled area.
// Each defined segment starts fresh. The area baseline arrives in reverse.
export const resourceCurve: Factory = (context) => {
  let points: Point[] = [];
  let area = false;
  let baseline = false;
  return {
    areaStart() {
      area = true;
      baseline = false;
    },
    areaEnd() {
      area = false;
      baseline = false;
    },
    lineStart() {
      points = [];
    },
    point(x: number, y: number) {
      points.push({ x, y });
    },
    lineEnd() {
      const first = points[0];
      if (!first) return;
      if (baseline) {
        for (const { x, y } of points) context.lineTo(x, y);
        context.closePath();
        baseline = false;
        return;
      }
      context.moveTo(first.x, first.y);
      baseline = area;
      if (points.length === 1) return;
      const m = tangents(points);
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1]!,
          b = points[i]!;
        const width = b.x - a.x;
        if (width <= 0) {
          context.lineTo(b.x, b.y);
          continue;
        }
        // Longer horizontal handles round the turns without moving the samples.
        const left = width * (m[i - 1] === 0 ? 0.42 : 0.333);
        const right = width * (m[i] === 0 ? 0.42 : 0.333);
        const u = m[i - 1]! * left,
          v = m[i]! * right;
        // Keep the two controls ordered inside the segment's value range.
        const scale = Math.min(
          1,
          Math.abs(b.y - a.y) / (Math.abs(u) + Math.abs(v) || 1)
        );
        context.bezierCurveTo(
          a.x + left,
          a.y + u * scale,
          b.x - right,
          b.y - v * scale,
          b.x,
          b.y
        );
      }
    },
  };
};
