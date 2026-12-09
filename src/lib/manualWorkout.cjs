function parseDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value ? date : null;
}

function parseManualWorkout(body) {
  const exerciseName = typeof body?.exerciseName === 'string' ? body.exerciseName.trim() : '';
  const performedDate = parseDate(body?.date);
  if (!exerciseName || exerciseName.length > 120) return { error: 'Enter an exercise name (up to 120 characters).' };
  if (!performedDate) return { error: 'Choose a valid date.' };
  const fields = { sets: null, reps: null, weight: null, durationMinutes: null, distance: null };
  for (const key of Object.keys(fields)) {
    const raw = body?.[key];
    if (raw === '' || raw == null) continue;
    const value = Number(raw);
    if (!Number.isFinite(value) || value < 0 || value > 100000 || (['sets', 'reps'].includes(key) && (!Number.isInteger(value) || value < 1)) || (['distance', 'durationMinutes'].includes(key) && value === 0)) {
      return { error: `Enter a valid ${key === 'durationMinutes' ? 'time' : key}.` };
    }
    fields[key] = value;
  }
  if (Object.values(fields).every((value) => value === null)) return { error: 'Add at least one detail: sets, reps, weight, time, or distance.' };
  return { data: { exerciseName, performedDate, ...fields, type: fields.distance != null || fields.durationMinutes != null ? 'cardio' : 'weighted' } };
}

function formatManualExercise(log) {
  const setsAndReps = [log.sets != null ? `${log.sets} sets` : '', log.reps != null ? `${log.reps} reps` : ''].filter(Boolean).join(' × ');
  const lifting = [setsAndReps, log.weight != null ? `${log.weight} lb` : ''].filter(Boolean).join(' @ ');
  return [lifting, log.durationMinutes != null ? `${log.durationMinutes} min` : '', log.distance != null ? `${log.distance} mi` : '', log.pace != null ? `${log.pace} min/mi` : ''].filter(Boolean).join(' · ') || 'Logged';
}

module.exports = { parseDate, parseManualWorkout, formatManualExercise };
