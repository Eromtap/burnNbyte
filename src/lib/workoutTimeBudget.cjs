// Estimate only durations we can recognize; unknown steps are left to the model's budget.
function estimateWorkoutMinutes(instructions) {
  if (!Array.isArray(instructions)) return 0;
  let minutes = 0;
  for (const step of instructions) {
    if (typeof step !== 'string') continue;
    const setsMatch = step.match(/\b(\d+)\s*(?:sets?\b|[x×]\s*\d+)/i);
    if (setsMatch) {
      const sets = Number(setsMatch[1]);
      const timed = step.match(/(?:sets?\s+of\s+|[x×]\s*)(\d+)\s*(?:to|[-–])?\s*(\d+)?\s*(seconds?|secs?|minutes?|mins?)\b/i);
      const seconds = timed ? Number(timed[2] || timed[1]) * (/^m/i.test(timed[3]) ? 60 : 1) : 30;
      const perSide = /\bper (?:leg|side|arm)\b/i.test(step) ? 2 : 1;
      const unweighted = /\b(?:bodyweight|body weight|plank|stretch(?:ing)?|mobility)\b/i.test(step) && !/\b(?:dumbbells?|barbell|weighted|weights?|\d+\s*(?:lb|lbs|kg))\b/i.test(step);
      minutes += sets * seconds * perSide / 60 + (sets - 1) * (unweighted ? 0 : 2) + 1;
    } else {
      const duration = step.match(/\b(\d+(?:\.\d+)?)\s*(?:minutes?|mins?)\b/i);
      if (duration) minutes += Number(duration[1]);
    }
  }
  return minutes;
}

function workoutExceedsTimeBudget(workout, requestedMinutes) {
  const limit = Number.parseFloat(requestedMinutes);
  return Number.isFinite(limit) && limit > 0 && estimateWorkoutMinutes(workout?.instructions) > limit;
}

module.exports = { estimateWorkoutMinutes, workoutExceedsTimeBudget };
