import test from 'node:test';
import assert from 'node:assert/strict';
import { generateDemoHandLandmarks } from './demoHand';
import type { DemoGestureMode } from './types';

const MODES: DemoGestureMode[] = [
  'auto',
  'open_palm',
  'pinch',
  'spread',
  'point',
  'peace',
  'fist',
  'thumbs_up',
];

test('generateDemoHandLandmarks returns 21 valid finite landmarks for every mode', () => {
  for (const mode of MODES) {
    const { landmarks } = generateDemoHandLandmarks(1.5, mode, null, 16 / 9);
    assert.equal(landmarks.length, 21, `Expected 21 landmarks for mode ${mode}`);
    for (const lm of landmarks) {
      assert.ok(Number.isFinite(lm.x) && Number.isFinite(lm.y) && Number.isFinite(lm.z));
      assert.ok(lm.x >= 0 && lm.x <= 1, `x out of bounds for ${mode}: ${lm.x}`);
      assert.ok(lm.y >= 0 && lm.y <= 1, `y out of bounds for ${mode}: ${lm.y}`);
    }
  }
});

test('generateDemoHandLandmarks tracks pointer target coordinates', () => {
  const left = generateDemoHandLandmarks(0, 'open_palm', { x: 0.25, y: 0.5 }, 16 / 9);
  const right = generateDemoHandLandmarks(0, 'open_palm', { x: 0.75, y: 0.5 }, 16 / 9);
  assert.ok(right.landmarks[9].x - left.landmarks[9].x > 0.4);
});
