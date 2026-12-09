import prisma from '@/lib/prisma';

export async function getManualWorkoutLogs(userId, date) {
  const end = new Date(date.getTime() + 86400000);
  return prisma.exerciseLog.findMany({
    where: {
      userId: String(userId),
      workoutId: null,
      OR: [{ performedDate: date }, { performedDate: null, createdAt: { gte: date, lt: end } }],
    },
    orderBy: { createdAt: 'desc' },
  });
}
