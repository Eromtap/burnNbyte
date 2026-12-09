function exerciseNameFromInstruction(step) {
  if (typeof step !== 'string') return '';
  const name = step.replace(/^\s*\d+[.)]\s*/, '').split(/:|\s+[–—-]\s+/)[0]
    .replace(/\s+\b\d+\s*(?:x|×)\s*\d+\b.*$/i, '')
    .replace(/\s+\b\d+\s*(?:reps?|sets?|secs?|seconds?|mins?|minutes?)\b.*$/i, '').trim();
  return name || step.trim();
}

function exerciseIsLogged(step, logs) {
  const normalize = (value) => exerciseNameFromInstruction(value).replace(/\s+/g, ' ').trim().toLowerCase();
  const name = normalize(step);
  return Boolean(name) && logs.some((log) => normalize(log.exerciseName) === name);
}

module.exports = { exerciseNameFromInstruction, exerciseIsLogged };
