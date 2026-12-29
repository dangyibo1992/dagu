// Copyright The Dagu Authors
// SPDX-License-Identifier: GPL-3.0-or-later

import { describe, expect, it } from 'vitest';
import { resourceCurve } from '../resourceCurve';

function recorder() {
  const ops: [string, ...number[]][] = [];
  const context = {
    moveTo: (x: number, y: number) => ops.push(['M', x, y]),
    lineTo: (x: number, y: number) => ops.push(['L', x, y]),
    bezierCurveTo: (...p: number[]) => ops.push(['C', ...p]),
    closePath: () => ops.push(['Z']),
  };
  const curve = resourceCurve(
    context as unknown as Parameters<typeof resourceCurve>[0]
  );
  function draw(points: number[][]) {
    curve.lineStart();
    for (const p of points) curve.point(p[0]!, p[1]!);
    curve.lineEnd();
  }
  return { ops, curve, draw };
}
describe('resource curve', () => {
  it('keeps the approved peak radius and passes through every sample', () => {
    const { draw, ops } = recorder();
    draw([
      [0, 30],
      [10, 94],
      [20, 25],
    ]);
    expect(ops[0]).toEqual(['M', 0, 30]);
    expect(ops[1]!.slice(3)).toEqual([5.8, 94, 10, 94]);
    expect(ops[2]!.slice(1, 3)).toEqual([14.2, 94]);
    expect(ops[2]!.slice(-2)).toEqual([20, 25]);
  });
  it('bounds both control points on irregular intervals, plateaus and duplicate times', () => {
    const points = [
      [0, 0],
      [1, 30],
      [2, 35],
      [14, 36],
      [16, 36],
      [16, 41],
      [35, 100],
      [36, 2],
      [40, 1],
    ];
    const { draw, ops } = recorder();
    draw(points);
    expect(ops).toHaveLength(points.length);
    for (let i = 1; i < ops.length; i++) {
      const [kind, ...coords] = ops[i]!;
      const [x, y] = points[i - 1]! as [number, number];
      const [u, v] = points[i]! as [number, number];
      expect(coords.slice(-2)).toEqual([u, v]);
      if (u === x) {
        expect(kind).toBe('L');
        continue;
      }
      expect(kind).toBe('C');
      for (const j of [0, 2]) {
        expect(coords[j]).toBeGreaterThanOrEqual(x);
        expect(coords[j]).toBeLessThanOrEqual(u);
        expect(coords[j + 1]).toBeGreaterThanOrEqual(Math.min(y, v));
        expect(coords[j + 1]).toBeLessThanOrEqual(Math.max(y, v));
      }
    }
  });
  it('closes each area along the reversed baseline and leaves gaps open', () => {
    const { draw, curve, ops } = recorder();
    curve.areaStart();
    draw([
      [1, 2],
      [2, 4],
      [3, 6],
    ]);
    draw([
      [3, 9],
      [2, 9],
      [1, 9],
    ]);
    curve.areaEnd();
    draw([[6, 2]]);
    expect(ops.map((op) => op[0])).toEqual([
      'M',
      'C',
      'C',
      'L',
      'L',
      'L',
      'Z',
      'M',
    ]);
  });
});
