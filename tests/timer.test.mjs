import test from 'node:test';
import assert from 'node:assert/strict';
import { timerSegmentSeconds } from '../dist/state.mjs';

test('a timer that wakes after its deadline records only the scheduled segment', () => {
  const startedAt = 100_000;
  const deadline = startedAt + 25 * 60_000;
  const afterSleep = startedAt + 120 * 60_000;
  assert.equal(timerSegmentSeconds(startedAt, deadline, afterSleep), 25 * 60);
  assert.equal(timerSegmentSeconds(startedAt, deadline, deadline), 25 * 60);
});

test('a timer segment cannot record negative elapsed time', () => {
  assert.equal(timerSegmentSeconds(10_000, 20_000, 9_000), 0);
  assert.equal(timerSegmentSeconds(10_000, 9_000, 20_000), 0);
  assert.equal(timerSegmentSeconds(10_000, 20_000, 10_000), 0);
});

test('pause and restart count two active segments without the paused interval', () => {
  const firstStart = 100_000;
  const firstDeadline = firstStart + 25 * 60_000;
  const pausedAt = firstStart + 10 * 60_000;
  const firstElapsed = timerSegmentSeconds(firstStart, firstDeadline, pausedAt);
  const remainingSeconds = 25 * 60 - firstElapsed;
  const resumedAt = pausedAt + 60 * 60_000;
  const secondDeadline = resumedAt + remainingSeconds * 1000;
  const fiveMinutesAfterResume = timerSegmentSeconds(resumedAt, secondDeadline, resumedAt + 5 * 60_000);
  assert.equal(firstElapsed + fiveMinutesAfterResume, 15 * 60);
  const afterSecondDeadline = timerSegmentSeconds(resumedAt, secondDeadline, secondDeadline + 30 * 60_000);
  assert.equal(firstElapsed + afterSecondDeadline, 25 * 60);
});
