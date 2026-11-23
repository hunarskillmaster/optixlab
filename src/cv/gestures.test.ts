import test from 'node:test';
import assert from 'node:assert/strict';
import { generateDemoHandLandmarks } from './demoHand';
import { analyzeHandLandmarks, jointAngleDeg, smoothLandmarks } from './gestures';
import type { GestureId } from './types';

const GESTURE_CASES: Exclude<GestureId, 'unknown'>[] = [
  'open_palm',
  'pinch',
  'fist',
  'point',
  'peace',
  'thumbs_up',
  'spread',
];

test('analyzeHandLandmarks classifies all 7 primary hand gestures accurately', () => {
  for (const expected of GESTURE_CASES) {
    const { landmarks } = generateDemoHandLandmarks(0.4, expected, { x: 0.5, y: 0.5 }, 16 / 9);
    const analyzed = analyzeHandLandmarks(landmarks, 'Right', null, 1 / 60);
    assert.equal(
      analyzed.gesture,
      expected,
      `Expected gesture "${expected}", got "${analyzed.gesture}" (pinch=${analyzed.pinchDistance.toFixed(
        2
      )}, spread=${analyzed.spreadScore.toFixed(2)}, ext=${analyzed.extendedCount})`
    );
    assert.ok(analyzed.confidence >= 0.7);
  }
});

test('jointAngleDeg measures right and straight angles correctly', () => {
  const straight = jointAngleDeg({ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 });
  assert.ok(Math.abs(straight - 180) < 0.01);

  const right = jointAngleDeg({ x: 0, y: 1 }, { x: 0, y: 0 }, { x: 1, y: 0 });
  assert.ok(Math.abs(right - 90) < 0.01);
});

test('analyzeHandLandmarks computes hand velocity from previous palm center', () => {
  const { landmarks } = generateDemoHandLandmarks(0, 'open_palm', { x: 0.6, y: 0.5 }, 16 / 9);
  const analyzed = analyzeHandLandmarks(landmarks, 'Left', { x: 0.4, y: 0.5 }, 0.1);
  assert.ok(analyzed.velocity.vx > 1.5);
  assert.ok(analyzed.velocity.speed > 1.5);
  assert.equal(analyzed.handedness, 'Left');
});

test('smoothLandmarks interpolates between previous and next landmarks', () => {
  const { landmarks: a } = generateDemoHandLandmarks(0, 'open_palm', { x: 0.3, y: 0.5 }, 16 / 9);
  const { landmarks: b } = generateDemoHandLandmarks(0, 'open_palm', { x: 0.7, y: 0.5 }, 16 / 9);
  const mid = smoothLandmarks(a, b, 0.5);
  assert.equal(mid.length, 21);
  assert.ok(mid[0].x > a[0].x && mid[0].x < b[0].x);
});
