import { requireAppSession } from "@/lib/auth";
import Calendar from "@/components/Calendar";
import { getSessionUserProfile } from "@/lib/auth";
import prisma from "@/lib/prisma";
import { redirect } from "next/navigation";
import calendarEvents from '@/lib/calendarEvents.cjs';

export default async function HealthCalendar() {
  const { session } = await requireAppSession();
  const profile = await getSessionUserProfile(session);
  if (!profile) redirect('/onboarding/1');

  const [workouts, mealPlans, foodLogDates, manualWorkouts] = await Promise.all([
    prisma.workout.findMany({
      where: { userId: session.user.id },
      orderBy: { date: 'asc' },
    }),
    prisma.mealPlan.findMany({
      where: { userId: session.user.id },
      include: { meals: true },
      orderBy: { date: 'asc' },
    }),
    prisma.foodLogEntry.findMany({
      where: { userId: session.user.id },
      select: { date: true },
      distinct: ['date'],
    }),
    prisma.exerciseLog.findMany({
      where: { userId: session.user.id, workoutId: null },
      select: { performedDate: true, createdAt: true },
    }),
  ]);

  const initialEvents = calendarEvents.buildCalendarEvents({ workouts, mealPlans, foodLogDates, manualWorkouts });

  return (
    <main className="bn-route-page bn-calendar-page">
      <div className="page-shell stack">
        <section className="bn-route-intro">
          <div>
            <div className="eyebrow">Training rhythm</div>
            <h1>See the week before<br /><em>it gets away.</em></h1>
            <p>Workouts and meals share one timeline, so your plan reads like a schedule instead of a checklist.</p>
          </div>
          <aside>
            <span>Calendar view</span>
            <strong>One plan. Two signals.</strong>
            <small>Training and nutrition, aligned by day</small>
          </aside>
        </section>
        <Calendar
          calendarTitle="My Health Calendar"
          initialEvents={initialEvents}
        />
      </div>
    </main>
  );
}
