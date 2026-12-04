import test from 'node:test';
import assert from 'node:assert/strict';
import { beginTiming, observeTiming, closeTiming, observedDuration } from '../dist/native/timing.js';
test('execution intervals exclude waits and count one outer interval despite repeated checkpoints', () => {
  let timing = beginTiming(undefined, 'execution-a', false, 100);
  observeTiming(timing, 200); observeTiming(timing, 200); closeTiming(timing, false, 300);
  assert.equal(observedDuration(timing), 200);
  timing = beginTiming(timing, 'execution-b', false, 10000);
  observeTiming(timing, 10100); closeTiming(timing, false, 10200);
  assert.equal(observedDuration(timing), 400);
  assert.equal(timing.incomplete, false);
  assert.throws(() => beginTiming(timing, 'execution-b', false, 10000), /Duplicate/);
});
test('crash recovery preserves only last observed duration and labels incomplete time', () => {
  let timing = beginTiming(undefined, 'crashed', false, 0);
  observeTiming(timing, 123);
  timing = JSON.parse(JSON.stringify(timing));
  closeTiming(timing, true, 1000000);
  assert.equal(observedDuration(timing), 123); assert.equal(timing.incomplete, true);
  timing = beginTiming(timing, 'recovered', false, 2000000);
  closeTiming(timing, false, 2000010);
  assert.equal(observedDuration(timing), 133);
  assert.equal(observedDuration(undefined), null);
});
