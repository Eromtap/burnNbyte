const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseManualWorkout, formatManualExercise } = require('../src/lib/manualWorkout.cjs');

test('a manual lifting entry preserves date, sets, reps, and weight', () => {
  const { data } = parseManualWorkout({ date: '2026-12-09', exerciseName: ' Bench press ', sets: '5', reps: '8', weight: '205' });
  assert.equal(data.exerciseName, 'Bench press');
  assert.equal(data.performedDate.toISOString(), '2026-12-09T00:00:00.000Z');
  assert.equal(data.sets, 5);
  assert.equal(data.reps, 8);
  assert.equal(data.weight, 205);
  assert.equal(formatManualExercise(data), '5 sets × 8 reps @ 205 lb');
});

test('manual cardio can record time, distance, or both', () => {
  const { data } = parseManualWorkout({ date: '2026-12-09', exerciseName: 'Run', durationMinutes: '30', distance: '3.2' });
  assert.equal(data.type, 'cardio');
  assert.equal(data.durationMinutes, 30);
  assert.equal(data.distance, 3.2);
  assert.equal(data.weight, null);
  assert.equal(formatManualExercise(data), '30 min · 3.2 mi');
});

test('a bodyweight exercise can be logged without a weight', () => {
  const { data } = parseManualWorkout({ date: '2026-12-09', exerciseName: 'Pushups', sets: '3', reps: '12' });
  assert.equal(data.weight, null);
  assert.equal(formatManualExercise(data), '3 sets × 12 reps');
});

test('rejects invalid dates, numbers, and entries without measurements', () => {
  assert.ok(parseManualWorkout({ date: '2026-02-30', exerciseName: 'Run', distance: 3 }).error);
  assert.ok(parseManualWorkout({ date: '2026-12-09', exerciseName: 'Bench', sets: -1 }).error);
  assert.ok(parseManualWorkout({ date: '2026-12-09', exerciseName: 'Bench', reps: 2.5 }).error);
  assert.ok(parseManualWorkout({ date: '2026-12-09', exerciseName: 'Bench' }).error);
  assert.equal(parseManualWorkout({ date: '2026-12-09', exerciseName: 'Pushups', reps: 8, weight: 0 }).data.weight, 0);
});
