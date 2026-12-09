'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Plus } from 'lucide-react';
import Link from 'next/link';

function todayLocal() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

const EMPTY = { exerciseName: '', sets: '', reps: '', weight: '', durationMinutes: '', distance: '' };

export default function ManualWorkoutLog({ initialDate, onSaved }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const dialogRef = useRef(null);
  const [today, setToday] = useState('');
  const date = initialDate || today;
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => { setToday(todayLocal()); }, []);
  useEffect(() => {
    if (!open) return;
    const dialog = dialogRef.current;
    dialog.showModal();
    return () => dialog.close();
  }, [open]);
  function update(key, value) { setForm((current) => ({ ...current, [key]: value })); }

  async function save(event) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      const response = await fetch('/api/workout-log', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, date }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Could not save this exercise.');
      onSaved?.(data.log);
      setForm(EMPTY);
      setOpen(false);
      router.refresh();
    } catch (err) {
      setError(err.message || 'Could not save this exercise.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="card bn-route-stage manual-workout-log">
      <header className="card-head">
        <div><h3>Log your own workout</h3><div className="sub">Record an exercise without creating a plan.</div></div>
        <button type="button" className="btn btn-primary" onClick={() => { setOpen(true); setError(''); }} aria-haspopup="dialog">
          <Plus size={17} aria-hidden /> Log an exercise
        </button>
      </header>
      {open && <dialog ref={dialogRef} className="complete-exercise-dialog" aria-labelledby="manual-exercise-title" onCancel={(event) => { event.preventDefault(); if (!saving) setOpen(false); }}>
      <header className="modal-head">
        <h3 id="manual-exercise-title">Log an exercise</h3>
        <button type="button" className="modal-close-icon" onClick={() => setOpen(false)} disabled={saving} aria-label="Close">✕</button>
      </header>
      <form id="manual-exercise-form" className="form modal-body manual-workout-form" onSubmit={save}>
        <label><span>Exercise</span><input autoFocus type="text" autoComplete="off" maxLength={120} placeholder="e.g. Bench press" required value={form.exerciseName} onChange={(event) => update('exerciseName', event.target.value)} /></label>
        <p className="muted">Logging for {date ? new Date(`${date}T00:00:00.000Z`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : 'today…'}. <Link href="/healthCalendar">Choose another day</Link></p>
        <p className="muted">Add the details that apply. For example, 5 sets of 8 reps at 205 lb.</p>
        <div className="manual-workout-metrics">
          <label><span>Sets</span><input type="number" inputMode="numeric" min="1" step="1" placeholder="5" value={form.sets} onChange={(event) => update('sets', event.target.value)} /></label>
          <label><span>Reps per set</span><input type="number" inputMode="numeric" min="1" step="1" placeholder="8" value={form.reps} onChange={(event) => update('reps', event.target.value)} /></label>
          <label><span>Weight (lb) · optional</span><input type="number" inputMode="decimal" min="0" step="any" placeholder="Optional" value={form.weight} onChange={(event) => update('weight', event.target.value)} /></label>
          <label><span>Time (min)</span><input type="number" inputMode="decimal" min="0.01" step="any" placeholder="Optional" value={form.durationMinutes} onChange={(event) => update('durationMinutes', event.target.value)} /></label>
          <label><span>Distance (mi)</span><input type="number" inputMode="decimal" min="0.01" step="any" placeholder="Optional" value={form.distance} onChange={(event) => update('distance', event.target.value)} /></label>
        </div>
        {error && <div className="alert alert-error" role="alert">{error}</div>}
        <button type="submit" className="btn btn-primary" disabled={saving || !date}>{saving ? 'Saving…' : 'Save exercise'}</button>
      </form>
      </dialog>}
    </section>
  );
}
