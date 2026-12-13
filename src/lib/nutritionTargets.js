const ACTIVITY_MULTIPLIERS = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  active: 1.725,
  'very active': 1.9,
};

const GOAL_PRESETS = {
  fat_loss: { proteinPct: 25, carbsPct: 45, fatPct: 30, calorieAdjustment: -250 },
  muscle_gain: { proteinPct: 25, carbsPct: 50, fatPct: 25, calorieAdjustment: 250 },
  general_fitness: { proteinPct: 20, carbsPct: 50, fatPct: 30, calorieAdjustment: 0 },
  run_5k_10k: { proteinPct: 20, carbsPct: 55, fatPct: 25, calorieAdjustment: 150 },
  half_marathon: { proteinPct: 20, carbsPct: 55, fatPct: 25, calorieAdjustment: 250 },
  marathon: { proteinPct: 20, carbsPct: 55, fatPct: 25, calorieAdjustment: 350 },
  cycling_event: { proteinPct: 20, carbsPct: 55, fatPct: 25, calorieAdjustment: 300 },
  triathlon: { proteinPct: 20, carbsPct: 55, fatPct: 25, calorieAdjustment: 325 },
  powerlifting_meet: { proteinPct: 25, carbsPct: 50, fatPct: 25, calorieAdjustment: 200 },
  weightlifting_meet: { proteinPct: 25, carbsPct: 50, fatPct: 25, calorieAdjustment: 150 },
  mobility_return: { proteinPct: 20, carbsPct: 50, fatPct: 30, calorieAdjustment: -150 },
};

export function getMinimumSafeCalories(gender) {
  const normalized = String(gender || '').toLowerCase();
  if (normalized === 'male') return 1500;
  if (normalized === 'female') return 1200;
  return 1200;
}

function normalizeNumber(value) {
  if (value === '' || value == null) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function roundToWhole(value, minimum = 0) {
  return Math.max(minimum, Math.round(value));
}

function ageFromBirthday(value) {
  if (!value) return null;
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return null;
  const today = new Date();
  let age = today.getUTCFullYear() - date.getUTCFullYear();
  if (today.getUTCMonth() < date.getUTCMonth() || (today.getUTCMonth() === date.getUTCMonth() && today.getUTCDate() < date.getUTCDate())) age -= 1;
  return age >= 18 && age <= 120 ? age : null;
}

function percentagesFromCalories({ calories, protein, carbs, fat }) {
  const proteinPct = Math.round(((protein * 4) / calories) * 100);
  const carbsPct = Math.round(((carbs * 4) / calories) * 100);
  const fatPct = Math.max(0, 100 - proteinPct - carbsPct);
  return { proteinPct, carbsPct, fatPct };
}

export function derivePercentageTargets(profile = {}) {
  const derived = deriveNutritionTargets({ ...profile, macroTargetMode: 'grams' });
  const explicitProteinPct = normalizeNumber(profile.proteinPctTarget);
  const explicitCarbsPct = normalizeNumber(profile.carbsPctTarget);
  const explicitFatPct = normalizeNumber(profile.fatPctTarget);
  const explicitCalories = normalizeNumber(profile.calorieTarget);
  const mode = String(profile.macroTargetMode || 'grams');

  if (
    mode === 'percentages' &&
    explicitCalories != null &&
    explicitProteinPct != null &&
    explicitCarbsPct != null &&
    explicitFatPct != null
  ) {
    return {
      calories: explicitCalories,
      proteinPct: explicitProteinPct,
      carbsPct: explicitCarbsPct,
      fatPct: explicitFatPct,
      source: 'explicit',
    };
  }

  return {
    calories: derived.calories,
    ...percentagesFromCalories(derived),
    source: 'derived',
  };
}

export function deriveNutritionTargets(profile = {}) {
  const mode = String(profile.macroTargetMode || 'grams');
  const explicitCalories = normalizeNumber(profile.calorieTarget);
  const explicitProtein = normalizeNumber(profile.proteinTarget);
  const explicitCarbs = normalizeNumber(profile.carbsTarget);
  const explicitFat = normalizeNumber(profile.fatTarget);
  const explicitProteinPct = normalizeNumber(profile.proteinPctTarget);
  const explicitCarbsPct = normalizeNumber(profile.carbsPctTarget);
  const explicitFatPct = normalizeNumber(profile.fatPctTarget);

  if (
    mode === 'percentages' &&
    explicitCalories != null &&
    explicitProteinPct != null &&
    explicitCarbsPct != null &&
    explicitFatPct != null
  ) {
    return {
      calories: explicitCalories,
      protein: (explicitCalories * (explicitProteinPct / 100)) / 4,
      carbs: (explicitCalories * (explicitCarbsPct / 100)) / 4,
      fat: (explicitCalories * (explicitFatPct / 100)) / 9,
      proteinPct: explicitProteinPct,
      carbsPct: explicitCarbsPct,
      fatPct: explicitFatPct,
      source: 'explicit',
      mode: 'percentages',
    };
  }

  if (
    mode === 'grams' &&
    explicitCalories != null &&
    explicitProtein != null &&
    explicitCarbs != null &&
    explicitFat != null
  ) {
    return {
      calories: explicitCalories,
      protein: explicitProtein,
      carbs: explicitCarbs,
      fat: explicitFat,
      ...percentagesFromCalories({
        calories: explicitCalories,
        protein: explicitProtein,
        carbs: explicitCarbs,
        fat: explicitFat,
      }),
      source: 'explicit',
      mode: 'grams',
    };
  }

  const primaryGoal = profile.fitnessGoal || (Array.isArray(profile.fitnessGoals) ? profile.fitnessGoals[0] : null) || 'general_fitness';
  const preset = GOAL_PRESETS[primaryGoal] || GOAL_PRESETS.general_fitness;
  const weight = normalizeNumber(profile.weight);
  const activityLevel = String(profile.activityLevel || '').toLowerCase();
  const activityMultiplier = ACTIVITY_MULTIPLIERS[activityLevel] || ACTIVITY_MULTIPLIERS.sedentary;
  const minimumCalories = getMinimumSafeCalories(profile.gender);
  const age = ageFromBirthday(profile.birthday);
  const feet = normalizeNumber(profile.heightFt);
  const inches = normalizeNumber(profile.heightIn);
  const heightCm = feet != null && inches != null ? (feet * 12 + inches) * 2.54 : null;
  const weightKg = weight != null && weight > 0 ? weight * 0.45359237 : null;
  const gender = String(profile.gender || '').toLowerCase();
  // Mifflin-St Jeor has male and female coefficients; use their midpoint for
  // other or unspecified values, and expose that assumption in the result.
  const coefficient = gender === 'male' ? 5 : gender === 'female' ? -161 : -78;
  const hasMeasurements = age != null && heightCm > 0 && weightKg != null;
  const resting = hasMeasurements ? 10 * weightKg + 6.25 * heightCm - 5 * age + coefficient : null;
  const maintenance = resting > 0 ? resting * activityMultiplier : null;
  // Incomplete profiles retain a clearly marked provisional estimate.
  const base = maintenance ?? (weight ? weight * 12 : 2100);
  const adjustment = Math.max(-500, Math.min(1000, preset.calorieAdjustment));
  const estimatedCalories = roundToWhole(base + adjustment, Math.min(minimumCalories, base + 1000));
  const calories = explicitCalories != null && mode === 'auto' ? explicitCalories : estimatedCalories;
  const desiredProtein = Math.max(50, weightKg != null ? weightKg * 0.8 : 50, calories * preset.proteinPct / 400);
  // If a manually entered calorie budget cannot support this minimum, keep
  // the macros within that budget and surface the conflict to the caller.
  const minimumsFit = desiredProtein * 4 + 130 * 4 + calories * 0.2 <= calories;
  const protein = minimumsFit ? desiredProtein : calories * preset.proteinPct / 400;
  const remainingCalories = calories - protein * 4;
  const proposedFatCalories = remainingCalories * preset.fatPct / (preset.fatPct + preset.carbsPct);
  const fatCalories = minimumsFit ? Math.max(calories * 0.2, Math.min(proposedFatCalories, remainingCalories - 130 * 4)) : proposedFatCalories;
  const carbs = (remainingCalories - fatCalories) / 4;
  const fat = fatCalories / 9;

  return {
    calories,
    protein,
    carbs,
    fat,
    ...percentagesFromCalories({ calories, protein, carbs, fat }),
    source: explicitCalories != null && mode === 'auto' ? 'explicit' : 'derived',
    mode: 'auto',
    estimateMethod: maintenance == null ? 'incomplete-profile' : (gender === 'male' || gender === 'female' ? 'mifflin-st-jeor' : 'mifflin-st-jeor-midpoint'),
    maintenanceCalories: maintenance == null ? null : Math.round(maintenance),
    macroMinimumsFit: minimumsFit,
  };
}

export function applyNutritionTargetOverride(baseTargets, override) {
  if (!override) return baseTargets;
  const calories = normalizeNumber(override.calories);
  const protein = normalizeNumber(override.protein);
  const carbs = normalizeNumber(override.carbs);
  const fat = normalizeNumber(override.fat);
  if ([calories, protein, carbs, fat].some((value) => value == null)) return baseTargets;

  return {
    ...baseTargets,
    calories,
    protein,
    carbs,
    fat,
    ...percentagesFromCalories({ calories, protein, carbs, fat }),
    source: 'cheat-adjusted',
    adjustmentReason: override.reason || 'Cheat-plan adjustment',
  };
}
