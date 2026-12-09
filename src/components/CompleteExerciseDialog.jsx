'use client';

import { useEffect, useRef, useState } from 'react';

export default function CompleteExerciseDialog({ exercise, onClose, onSaved }) {
  const dialogRef = useRef(null);
  const [form, setForm] = useState({ weight: '', sets: '', reps: '', distance: '', pace: '' });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const dialog = dialogRef.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);

  function update(field, value) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  async function save(event) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      const type = form.distance || form.pace ? 'cardio' : form.weight || form.sets || form.reps ? 'weighted' : 'other';
      const response = await fetch('/api/progress/exercise', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, type, workoutId: exercise.workoutId, exerciseName: exercise.name }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Could not log this exercise.');
      onSaved(data.log);
    } catch (err) {
      setError(err.message || 'Could not log this exercise.');
      setSaving(false);
    }
  }

  return (
    <dialog ref={dialogRef} className="complete-exercise-dialog" onCancel={(event) => { event.preventDefault(); if (!saving) onClose(); }} aria-labelledby="complete-exercise-title">
      <header className="modal-head">
        <div><h3 id="complete-exercise-title">Complete exercise</h3><div className="sub">{exercise.name}</div></div>
        <button type="button" className="modal-close-icon" onClick={onClose} disabled={saving} aria-label="Close">✕</button>
      </header>
      <form className="form modal-body" onSubmit={save}>
        <label><span>Weight (lb) · optional</span><input autoFocus type="number" inputMode="decimal" min="0" step="any" placeholder="No weight used" value={form.weight} onChange={(event) => update('weight', event.target.value)} /></label>
        <details>
          <summary> Add more details (optional)</summary>
          <div className="manual-workout-metrics" style={{ marginTop: 12 }}>
            <label><span>Sets</span><input type="number" inputMode="numeric" min="1" step="1" value={form.sets} onChange={(event) => update('sets', event.target.value)} /></label>
            <label><span>Reps per set</span><input type="number" inputMode="numeric" min="1" step="1" value={form.reps} onChange={(event) => update('reps', event.target.value)} /></label>
            <label><span>Distance (mi)</span><input type="number" inputMode="decimal" min="0.01" step="any" value={form.distance} onChange={(event) => update('distance', event.target.value)} /></label>
            <label><span>Pace (min/mi)</span><input type="number" inputMode="decimal" min="0.01" step="any" value={form.pace} onChange={(event) => update('pace', event.target.value)} /></label>
          </div>
        </details>
        {error && <div className="alert alert-error" role="alert">{error}</div>}
        <button type="submit" className="btn btn-primary" disabled={saving}>{saving ? 'Saving…' : 'Save completed exercise'}</button>
      </form>
    </dialog>
  );
}
