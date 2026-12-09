const { test } = require('node:test');
const assert = require('node:assert/strict');
const { buildCalendarEvents } = require('../src/lib/calendarEvents.cjs');

test('calendar combines logged and planned meals once per date', () => {
  const events = buildCalendarEvents({
    workouts: [{ date: new Date('2026-12-08T00:00:00Z') }],
    mealPlans: [{ date: new Date('2026-12-08T00:00:00Z'), meals: [{ name: 'Lunch' }] }, { date: new Date('2026-12-07T00:00:00Z'), meals: [] }],
    foodLogDates: [{ date: new Date('2026-12-08T00:00:00Z') }, { date: new Date('2026-12-07T00:00:00Z') }],
  });
  assert.deepEqual(events.filter((event) => event.title === 'Meals').map((event) => event.date).sort(), ['2026-12-07', '2026-12-08']);
  assert.equal(events.filter((event) => event.title === 'Workout').length, 1);
});

test('an empty meal plan does not create a calendar entry', () => {
  assert.deepEqual(buildCalendarEvents({ mealPlans: [{ date: new Date('2026-12-07T00:00:00Z'), meals: [] }] }), []);
});

test('manual workout entries appear once per day, alongside any planned workout', () => {
  const date = new Date('2026-12-09T00:00:00Z');
  const events = buildCalendarEvents({ workouts: [{ date }], manualWorkouts: [{ performedDate: date }, { performedDate: date }] });
  assert.equal(events.filter((event) => event.extendedProps.type === 'manualWorkout').length, 1);
  assert.equal(events.filter((event) => event.extendedProps.type === 'workout').length, 1);
  assert.equal(events.find((event) => event.extendedProps.type === 'manualWorkout').date, '2026-12-09');
});
