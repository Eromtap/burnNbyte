const { test } = require('node:test');
const assert = require('node:assert/strict');
const { estimateWorkoutMinutes, workoutExceedsTimeBudget } = require('../src/lib/workoutTimeBudget.cjs');

test('accounts for weighted rest, per-leg sets, warm-up and cooldown', () => {
  const workout = { instructions: [
    'Warm up with 5 minutes of walking.',
    'Leg Press: 3 sets of 10 reps at a moderate weight.',
    'Romanian Deadlift: 3 sets of 8 reps with dumbbells.',
    'Walking Lunges: 3 sets of 10 reps per leg with light dumbbells.',
    'Seated Leg Curl: 3 sets of 12 reps.',
    'Leg Extension: 2 sets of 12 reps.',
    'Standing Calf Raise: 3 sets of 15 reps.',
    'Plank: 3 sets of 30 to 45 seconds.',
    'Cool down with 5 minutes of stretching.',
  ] };
  assert.equal(workoutExceedsTimeBudget(workout, 45), true);
  assert.equal(workoutExceedsTimeBudget({ instructions: workout.instructions.slice(0, 4).concat(workout.instructions.at(-1)) }, 45), false);
});

test('does not apply weighted rest to explicitly unweighted movements', () => {
  assert.equal(estimateWorkoutMinutes(['Plank: 3 sets of 30 seconds.']), 2.5);
  assert.equal(estimateWorkoutMinutes(['Weighted plank: 3 sets of 30 seconds.']), 6.5);
  assert.equal(estimateWorkoutMinutes(['Squat: 3 sets of 8 reps, rest 2 minutes between sets.']), 6.5);
});
