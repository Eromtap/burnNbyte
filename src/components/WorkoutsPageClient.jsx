'use client';

import { useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import DateStrip from '@/components/DateStrip';
import CompleteExerciseDialog from '@/components/CompleteExerciseDialog';
import GenerateWorkout from '@/components/GenerateWorkout';
import WorkoutCompletionToggle from '@/components/WorkoutCompletionToggle';
import MobileDisclosure from '@/components/MobileDisclosure';
import ReplaceExerciseButton from '@/components/ReplaceExerciseButton';
import ReplaceWorkoutButton from '@/components/ReplaceWorkoutButton';
import ManualWorkoutLog from '@/components/ManualWorkoutLog';
import manualWorkout from '@/lib/manualWorkout.cjs';
import exerciseCompletion from '@/lib/exerciseCompletion.cjs';

function toYMDLocal(d){
  const x = new Date(d);
  const y = x.getFullYear();
  const m = String(x.getMonth() + 1).padStart(2, '0');
  const day = String(x.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseYMDLocal(ymd){
  if (!ymd) return new Date();
  const [y, m, d] = String(ymd).split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

function addDaysLocal(d, n){
  const next = new Date(d);
  next.setDate(next.getDate() + n);
  return next;
}

function normalizeInstructionForSearch(step){
  if (typeof step !== 'string') return '';
  let text = step.replace(/\s+/g, ' ').replace(/^\d+[.\)]\s*/, '').trim();
  if (!text) return '';
  text = text.split(/[:\-]/)[0].trim();
  text = text.replace(/\([^)]*\)/g, '').trim();
  text = text.replace(/\b\d+\s*(x|×)\s*\d+\b/gi, '').trim();
  text = text.replace(/\b\d+\s*(reps?|sets?|set|rep)\b/gi, '').trim();
  text = text.replace(/\bsets?\s*of\s*\d+\b/gi, '').trim();
  text = text.replace(/\b\d+\s*(secs?|seconds?|mins?|minutes?)\b/gi, '').trim();
  text = text.replace(/\s{2,}/g, ' ').trim();
  return text;
}

export default function WorkoutsPageClient({
  profile,
  initialSelectedISO,
  initialWorkout = null,
  initialExerciseLogs = [],
  initialManualLogs = [],
}){
  const [selectedISO, setSelectedISO] = useState(initialSelectedISO);
  const selectedDateRef = useRef(initialSelectedISO);
  const requestRef = useRef(0);
  const [workout, setWorkout] = useState(initialWorkout);
  const [exerciseLogs, setExerciseLogs] = useState(Array.isArray(initialExerciseLogs) ? initialExerciseLogs : []);
  const [manualLogs, setManualLogs] = useState(Array.isArray(initialManualLogs) ? initialManualLogs : []);
  const [exerciseToComplete, setExerciseToComplete] = useState(null);
  const [loadingDay, setLoadingDay] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const loggedExercises = [...manualLogs, ...exerciseLogs].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );

  function syncUrl(nextISO){
    window.history.replaceState(null, '', `/workouts?date=${nextISO}`);
  }

  async function loadDay(nextISO){
    if (!nextISO || nextISO === selectedISO) return;
    const requestId = ++requestRef.current;
    setLoadingDay(true);
    setLoadError(null);
    try {
      const res = await fetch(`/api/workouts?date=${encodeURIComponent(nextISO)}`, {
        credentials: 'same-origin',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Failed to load workout');
      if (requestId !== requestRef.current) return;
      syncUrl(nextISO);
      selectedDateRef.current = nextISO;
      setSelectedISO(nextISO);
      setWorkout(data?.workout || null);
      setExerciseLogs(Array.isArray(data?.exerciseLogs) ? data.exerciseLogs : []);
      setManualLogs(Array.isArray(data?.manualLogs) ? data.manualLogs : []);
      setExerciseToComplete(null);
    } catch (err) {
      if (requestId === requestRef.current) setLoadError(err?.message || 'Failed to load workout');
    } finally {
      if (requestId === requestRef.current) setLoadingDay(false);
    }
  }

  function handleShiftWeek(direction){
    const shifted = addDaysLocal(parseYMDLocal(selectedISO), direction * 7);
    loadDay(toYMDLocal(shifted));
  }

  async function refreshSelectedDay(){
    const requestId = ++requestRef.current;
    const date = selectedDateRef.current;
    setLoadingDay(true);
    setLoadError(null);
    try {
      const res = await fetch(`/api/workouts?date=${encodeURIComponent(date)}`, {
        credentials: 'same-origin',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data?.error || 'Failed to load workout');
      if (requestId !== requestRef.current) return;
      setWorkout(data?.workout || null);
      setExerciseLogs(Array.isArray(data?.exerciseLogs) ? data.exerciseLogs : []);
      setManualLogs(Array.isArray(data?.manualLogs) ? data.manualLogs : []);
    } catch (err) {
      if (requestId === requestRef.current) setLoadError(err?.message || 'Failed to load workout');
    } finally {
      if (requestId === requestRef.current) setLoadingDay(false);
    }
  }

  const generatorPanel = (
    <article id="generate" className={`card ${workout ? 'span-full' : 'section-side'}`}>
      <header className="card-head">
        <div>
          <h3>{workout ? 'Generate new workout' : 'Build my workout'}</h3>
          <div className="sub">
            {workout
              ? 'Replace the current session with a newly generated workout.'
              : 'Create a session for the selected date.'}
          </div>
        </div>
      </header>
      <GenerateWorkout
        initialPreferences={profile}
        selectedISO={selectedISO}
        onGenerated={refreshSelectedDay}
      />
    </article>
  );

  return (
    <>
      <DateStrip
        basePath="/workouts"
        selectedISO={selectedISO}
        onSelectDate={loadDay}
        onShiftWeek={handleShiftWeek}
      />

      <section className="section-grid bn-route-grid">
        {!workout && generatorPanel}

        <article id="session" className={`card ${workout ? 'span-full' : 'section-main'}`}>
          <details className="session-disclosure" key={selectedISO}>
          <summary className="session-disclosure-summary">
            <div>
              <h3>My session</h3>
              <div className="sub">
                {loadingDay
                  ? 'Loading my session...'
                  : (workout ? workout.name : 'Your exercises for this day.')}
              </div>
            </div>
            <ChevronDown size={20} aria-hidden="true" />
          </summary>
          {loadError && <div className="list-row"><span className="muted">{loadError}</span></div>}
          {!loadError && !workout && !manualLogs.length && !loadingDay && (
            <div className="list-row"><span className="muted">No workout planned or exercises logged for this date yet.</span></div>
          )}
          {workout && (
            <div className="stack">
              <div className="list-row workout-session-summary">
                <div>
                  <strong>{workout.name}</strong>
                  <div className="muted" style={{ marginTop: 4 }}>{workout.muscleGroup || 'General training'} • {workout.duration} minutes</div>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                  <ReplaceWorkoutButton
                    workoutId={workout.id}
                    workoutName={workout.name}
                    onReplaced={(updatedWorkout) => {
                      setWorkout(updatedWorkout);
                    }}
                  />
                  <WorkoutCompletionToggle
                    key={workout.id}
                    workoutId={workout.id}
                    initialCompleted={workout.isCompleted}
                    label="Workout complete"
                    className="workout-session-toggle"
                    onUpdated={(updatedWorkout) => {
                      if (!updatedWorkout) return;
                      setWorkout((prev) => (prev ? { ...prev, ...updatedWorkout } : updatedWorkout));
                    }}
                  />
                </div>
              </div>
              {Array.isArray(workout.instructions) && workout.instructions.length > 0 && (
                <MobileDisclosure
                  className="mobile-disclosure detail-disclosure"
                  summaryClassName="mobile-disclosure-summary detail-disclosure-summary"
                  panelClassName="mobile-disclosure-panel"
                  summary={
                    <>
                      <span className="planner-head">Instructions</span>
                      <span className="mobile-disclosure-meta">{workout.instructions.length} steps</span>
                    </>
                  }
                >
                    <ul className="list">
                      {workout.instructions.map((step, i) => (
                        <li key={i} className="list-row workout-instruction-row" style={{ alignItems: 'flex-start' }}>
                          <div>
                            <div className="instruction-text">{step}</div>
                            <a
                              style={{ display: 'inline-block', marginTop: 8, color: 'var(--accent)', fontSize: 12, fontWeight: 600 }}
                              href={`https://www.youtube.com/results?search_query=${encodeURIComponent(`${normalizeInstructionForSearch(step) || step} exercise demo`)}`}
                              target="_blank"
                              rel="noreferrer"
                            >
                              Watch a demo on YouTube
                            </a>
                            <div style={{ marginTop: 10, display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                              <button type="button" className={`btn btn-compact ${exerciseCompletion.exerciseIsLogged(step, loggedExercises) ? 'btn-secondary' : 'btn-primary'}`} onClick={() => setExerciseToComplete({ name: exerciseCompletion.exerciseNameFromInstruction(step), workoutId: workout.id, date: selectedISO })}>
                                {exerciseCompletion.exerciseIsLogged(step, loggedExercises) ? '✓ Completed' : 'Mark complete'}
                              </button>
                              <ReplaceExerciseButton
                                workoutId={workout.id}
                                instructionIndex={i}
                                currentInstruction={step}
                                onReplaced={(updatedWorkout) => {
                                  setWorkout(updatedWorkout);
                                }}
                              />
                            </div>
                          </div>
                        </li>
                      ))}
                    </ul>
                </MobileDisclosure>
              )}
            </div>
          )}
          </details>
        </article>

        <article id="exercise-log" className="card span-full">
          <details className="session-disclosure" key={selectedISO}>
            <summary className="session-disclosure-summary">
              <div>
                <h3>Logged exercises</h3>
                <div className="sub">{loadingDay ? 'Loading exercises...' : `${loggedExercises.length} logged ${loggedExercises.length === 1 ? 'exercise' : 'exercises'}`}</div>
              </div>
              <ChevronDown size={20} aria-hidden="true" />
            </summary>
            <ManualWorkoutLog initialDate={selectedISO} onSaved={(log) => {
              const date = log?.performedDate ? new Date(log.performedDate).toISOString().slice(0, 10) : null;
              if (date === selectedDateRef.current) setManualLogs((current) => [log, ...current.filter((item) => item.id !== log.id)]);
            }} />
            {loadError ? <div className="list-row"><span className="muted">{loadError}</span></div> : loggedExercises.length > 0 ? (
              <ul className="list">
                {loggedExercises.map((log) => (
                  <li key={log.id} className="list-row"><span>{log.exerciseName}</span><span className="muted">{manualWorkout.formatManualExercise(log)}</span></li>
                ))}
              </ul>
            ) : !loadingDay && <div className="list-row"><span className="muted">No exercises logged for this date yet.</span></div>}
          </details>
        </article>

        {workout && generatorPanel}
      </section>
      {exerciseToComplete && (
        <CompleteExerciseDialog
          exercise={exerciseToComplete}
          onClose={() => setExerciseToComplete(null)}
          onSaved={(log) => {
            if (selectedDateRef.current === exerciseToComplete.date) setExerciseLogs((current) => [log, ...current.filter((item) => item.id !== log.id)]);
            setExerciseToComplete(null);
          }}
        />
      )}
    </>
  );
}
