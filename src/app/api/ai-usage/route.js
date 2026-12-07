import { requireAppApiSession } from '@/lib/auth';
import { getAiUsageSummary } from '@/lib/aiUsage';

export async function GET() {
  const auth = await requireAppApiSession();
  if (auth.response) return auth.response;
  try {
    const usage = await getAiUsageSummary(auth.session.user.id);
    return Response.json({ percentUsed: Math.min(100, Math.round(usage.usedMicros / usage.limitMicros * 100)), resetsAt: usage.resetsAt });
  } catch (error) {
    console.error('AI usage lookup failed', error);
    return Response.json({ error: 'Unable to load AI usage.' }, { status: 503 });
  }
}
