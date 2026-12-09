const { test } = require('node:test');
const assert = require('node:assert/strict');
const { exerciseNameFromInstruction, exerciseIsLogged } = require('../src/lib/exerciseCompletion.cjs');

test('recognizes logged exercises across instruction and name formatting', () => {
  const logs = [{ exerciseName: '  BENCH   PRESS  ' }, { exerciseName: 'Pull-up' }];
  assert.equal(exerciseNameFromInstruction('1. Bench Press: 3 sets of 8'), 'Bench Press');
  assert.equal(exerciseIsLogged('1. Bench Press: 3 sets of 8', logs), true);
  assert.equal(exerciseIsLogged('Pull-up - 3 sets of 8', logs), true);
  assert.equal(exerciseIsLogged('Squat: 3 sets of 8', logs), false);
});
