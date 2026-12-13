const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const source = readFileSync(join(__dirname, '../src/lib/nutritionTargets.js'), 'utf8');
const targets = import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);

test('automatic macros follow calories and goal without fixed gram minimums', async () => {
  const { deriveNutritionTargets } = await targets;
  const result = deriveNutritionTargets({ weight: 170, gender: 'female', activityLevel: 'sedentary', fitnessGoal: 'fat_loss' });
  assert.equal(result.calories, 1790);
  assert.equal(result.protein, 111.875);
  assert.ok(Math.abs(result.protein * 4 + result.carbs * 4 + result.fat * 9 - result.calories) < 0.001);
  const manual = deriveNutritionTargets({ calorieTarget: 1600, macroTargetMode: 'auto', fitnessGoal: 'fat_loss' });
  assert.equal(manual.protein, 100);
  assert.equal(manual.calories, 1600);
  assert.notEqual(deriveNutritionTargets({ calorieTarget: 1600, macroTargetMode: 'auto', fitnessGoal: 'marathon' }).carbs, manual.carbs);
});

test('custom gram and percentage targets remain unchanged', async () => {
  const { deriveNutritionTargets } = await targets;
  const grams = deriveNutritionTargets({ calorieTarget: 2000, macroTargetMode: 'grams', proteinTarget: 100, carbsTarget: 250, fatTarget: 67 });
  assert.equal(grams.protein, 100);
  const percentages = deriveNutritionTargets({ calorieTarget: 2000, macroTargetMode: 'percentages', proteinPctTarget: 20, carbsPctTarget: 50, fatPctTarget: 30 });
  assert.equal(percentages.protein, 100);
});

test('automatic estimates use age, height, activity and bounded adjustments', async () => {
  const { deriveNutritionTargets } = await targets;
  const profile = { birthday: '1951-01-01', heightFt: 5, heightIn: 4, weight: 170, gender: 'female', activityLevel: 'sedentary', fitnessGoal: 'fat_loss' };
  const result = deriveNutritionTargets(profile);
  assert.equal(result.estimateMethod, 'mifflin-st-jeor');
  assert.ok(result.maintenanceCalories - result.calories <= 500);
  assert.ok(result.protein >= 50 && result.carbs >= 130);
  assert.ok(deriveNutritionTargets({ ...profile, birthday: '1981-01-01' }).maintenanceCalories > result.maintenanceCalories);
  assert.ok(deriveNutritionTargets({ ...profile, heightFt: 6 }).maintenanceCalories > result.maintenanceCalories);
  assert.ok(deriveNutritionTargets({ ...profile, activityLevel: 'moderate' }).maintenanceCalories > result.maintenanceCalories);
  const gain = deriveNutritionTargets({ ...profile, fitnessGoal: 'muscle_gain' });
  assert.ok(gain.calories - gain.maintenanceCalories <= 1000);
  assert.equal(deriveNutritionTargets({ ...profile, gender: 'other' }).estimateMethod, 'mifflin-st-jeor-midpoint');
  assert.equal(deriveNutritionTargets({ ...profile, birthday: '' }).estimateMethod, 'incomplete-profile');
  assert.equal(deriveNutritionTargets({ ...profile, macroTargetMode: 'auto', calorieTarget: 500 }).macroMinimumsFit, false);
});
