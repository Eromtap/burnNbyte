import { requireAppSession } from '@/lib/auth';
import prisma from '@/lib/prisma';
import WorkoutLog from '@/components/WorkoutLog';
import ManualWorkoutLog from '@/components/ManualWorkoutLog';
import manualWorkout from '@/lib/manualWorkout.cjs';
import Link from 'next/link';

export default async function WorkoutLogPage({ searchParams }) {
  const { session } = await requireAppSession();
  const params = await searchParams;
  const selectedDate = manualWorkout.parseDate(typeof params?.date === 'string' ? params.date : '');
  const endDate = selectedDate ? new Date(selectedDate.getTime() + 86400000) : null;
  const [sessions, manualLogs] = await Promise.all([prisma.workout.findMany({
    // A workout belongs in the log once the user has recorded at least one exercise.
    // Completion remains a separate, session-level status.
    where: {
      userId: session.user.id,
      ...(selectedDate ? { date: selectedDate } : {}),
      exerciseLogs: { some: { userId: session.user.id } },
    },
    include: {
      exerciseLogs: {
        where: { userId: session.user.id },
        orderBy: { createdAt: 'asc' },
      },
    },
    orderBy: { date: 'desc' },
    take: 60,
  }), prisma.exerciseLog.findMany({
    where: {
      userId: session.user.id,
      workoutId: null,
      ...(selectedDate ? { OR: [{ performedDate: selectedDate }, { performedDate: null, createdAt: { gte: selectedDate, lt: endDate } }] } : {}),
    },
    orderBy: { createdAt: 'desc' },
    take: 1000,
  })]);

  const manualByDate = new Map();
  for (const log of manualLogs) {
    const date = (log.performedDate || log.createdAt).toISOString().slice(0, 10);
    if (!manualByDate.has(date)) manualByDate.set(date, []);
    manualByDate.get(date).push(log);
  }
  const manualSessions = [...manualByDate].map(([date, exerciseLogs]) => ({ id: `manual-${date}`, name: 'Manual workout', date, isManual: true, exerciseLogs }));
  const allSessions = [...sessions, ...manualSessions].sort((a, b) => new Date(b.date) - new Date(a.date));

  return (
    <main className="bn-route-page bn-train-page">
      <div className="page-shell stack">
        <ManualWorkoutLog initialDate={selectedDate?.toISOString().slice(0, 10)} />
        {selectedDate && <p className="muted">Showing workouts for {selectedDate.toLocaleDateString('en-US', { timeZone: 'UTC', month: 'long', day: 'numeric', year: 'numeric' })}. <Link href="/workout-log">View all</Link></p>}
        <WorkoutLog sessions={allSessions} />
      </div>
    </main>
  );
}
