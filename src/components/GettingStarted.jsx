'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';

export default function GettingStarted({ userId, hasFood, hasWorkout, hasCustomTarget }) {
  const key = `burnnbyte:getting-started:${userId}`;
  const [state, setState] = useState(null);
  const [showCompleted, setShowCompleted] = useState(false);

  useEffect(() => {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(key) || '{}') || {}; } catch (_) { /* Use defaults. */ }
    const url = new URL(window.location.href);
    if (url.searchParams.has('gettingStarted')) {
      saved.dismissed = false;
      setShowCompleted(Boolean((hasCustomTarget || saved.targets) && hasFood && hasWorkout && saved.meals));
      try { localStorage.setItem(key, JSON.stringify(saved)); } catch (_) { /* Still show it for this visit. */ }
      url.searchParams.delete('gettingStarted');
      window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
    }
    setState(saved);
  }, [key, hasCustomTarget, hasFood, hasWorkout]);

  useEffect(() => {
    function showChecklist() {
      setShowCompleted(Boolean((hasCustomTarget || state?.targets) && hasFood && hasWorkout && state?.meals));
      setState((current) => {
        const next = { ...current, dismissed: false };
        try { localStorage.setItem(key, JSON.stringify(next)); } catch (_) { /* Still show it for this visit. */ }
        return next;
      });
    }
    window.addEventListener('show-getting-started', showChecklist);
    return () => window.removeEventListener('show-getting-started', showChecklist);
  }, [key, hasCustomTarget, hasFood, hasWorkout, state]);

  function update(changes) {
    const next = { ...state, ...changes };
    setState(next);
    try { localStorage.setItem(key, JSON.stringify(next)); } catch (_) { /* Keep the current session usable. */ }
  }

  if (!state || state.dismissed) return null;
  const items = [
    { label: 'Review your daily targets', href: '/profile#nutrition-targets', done: hasCustomTarget || state.targets, flag: 'targets' },
    { label: 'Log your first food', href: '/#today-food', done: hasFood },
    { label: 'Create or log a workout', href: '/workouts', done: hasWorkout },
    { label: 'Explore your meal plan', href: '/meals', done: state.meals, flag: 'meals' },
  ];
  const completed = items.filter((item) => item.done).length;
  if (completed === items.length && !showCompleted) return null;

  return (
    <section className="card bn-getting-started" aria-label="Getting started">
      <div className="bn-getting-started-head">
        <div><h2>Get started</h2><p className="muted">A few ways to make burnNbyte yours. {completed} of {items.length} complete.</p></div>
        <button type="button" className="btn btn-ghost" onClick={() => update({ dismissed: true })}>{completed === items.length ? 'Close' : 'Dismiss'}</button>
      </div>
      <ul>
        {items.map((item) => (
          <li key={item.label}>
            <span aria-label={item.done ? 'Complete' : 'Not complete'}>{item.done ? '✓' : '○'}</span>
            <Link href={item.href} onClick={() => { if (item.flag) update({ [item.flag]: true }); }}>{item.label}</Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
