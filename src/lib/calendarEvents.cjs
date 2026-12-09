function calendarDate(value) {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString().slice(0, 10);
}

function buildCalendarEvents({ workouts = [], mealPlans = [], foodLogDates = [], manualWorkouts = [] }) {
  const events = [];
  const mealDates = new Set();
  for (const workout of workouts) {
    const date = calendarDate(workout.date);
    if (date) events.push({ title: 'Workout', date, classNames: ['event-workout'], extendedProps: { type: 'workout' } });
  }
  const manualDates = new Set();
  for (const log of manualWorkouts) {
    const date = calendarDate(log.performedDate || log.createdAt);
    if (date) manualDates.add(date);
  }
  for (const date of manualDates) {
    events.push({ title: 'Workout log', date, classNames: ['event-workout'], extendedProps: { type: 'manualWorkout' } });
  }
  for (const plan of mealPlans) {
    if (!Array.isArray(plan.meals) || !plan.meals.length) continue;
    const date = calendarDate(plan.date);
    if (date) mealDates.add(date);
  }
  for (const entry of foodLogDates) {
    const date = calendarDate(entry.date);
    if (date) mealDates.add(date);
  }
  for (const date of mealDates) {
    events.push({ title: 'Meals', date, classNames: ['event-meal'], extendedProps: { type: 'mealPlan' } });
  }
  return events;
}

module.exports = { buildCalendarEvents };
