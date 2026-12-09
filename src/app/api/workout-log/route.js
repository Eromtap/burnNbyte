import { requireAppApiSession } from '@/lib/auth';
import prisma from '@/lib/prisma';
import manualWorkout from '@/lib/manualWorkout.cjs';

export async function POST(req) {
  const auth = await requireAppApiSession();
  if (auth.response) return auth.response;
  try {
    const parsed = manualWorkout.parseManualWorkout(await req.json().catch(() => null));
    if (parsed.error) return Response.json({ error: parsed.error }, { status: 400 });
    const log = await prisma.exerciseLog.create({ data: { ...parsed.data, userId: String(auth.session.user.id) } });
    return Response.json({ log }, { status: 201 });
  } catch (error) {
    console.error('Manual workout log failed', error);
    return Response.json({ error: 'Could not save this exercise. Please try again.' }, { status: 500 });
  }
}
