'use client';

import { useEffect, useState } from 'react';

export default function AiUsageCard() {
  const [usage, setUsage] = useState(null);
  useEffect(() => {
    const controller = new AbortController();
    fetch('/api/ai-usage', { signal: controller.signal, cache: 'no-store' })
      .then((response) => response.ok ? response.json() : null)
      .then(setUsage)
      .catch(() => {});
    return () => controller.abort();
  }, []);
  if (!usage) return null;
  const reset = new Date(usage.resetsAt).toLocaleDateString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' });
  return (
    <article className="card bn-route-stage">
      <header className="card-head"><div><h3>AI planning</h3><div className="sub">Your monthly allowance for AI-powered features.</div></div></header>
      <p>{usage.percentUsed}% used · Resets {reset} (UTC)</p>
      <progress max="100" value={usage.percentUsed} aria-label="AI planning allowance used" />
      <p className="muted">Logging food and tracking workouts don’t use your AI allowance.</p>
    </article>
  );
}
