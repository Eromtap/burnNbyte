'use client';

import DateStrip from '@/components/DateStrip';
import Link from 'next/link';
import GenerateMealPlan from '@/components/GenerateMealPlan';
import { sumMealMacros, formatMacro, portionGuidance, scaledMealValue } from '@/lib/macros';
import ReplaceMealButton from '@/components/ReplaceMealButton';
import MealCompletionToggle from '@/components/MealCompletionToggle';
import FoodLogCompletionToggle from '@/components/FoodLogCompletionToggle';
import MealDeleteButton from '@/components/MealDeleteButton';
import { useRef, useState } from 'react';
import MobileDisclosure from '@/components/MobileDisclosure';
import MealFeedbackButtons from '@/components/MealFeedbackButtons';
import SaveMealToLibraryButton from '@/components/SaveMealToLibraryButton';
import { normalizeMealIdentity } from '@/lib/mealFeedback';
import AddFoodPanel from '@/components/AddFoodPanel';
import { deriveNutritionTargets } from '@/lib/nutritionTargets';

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

function groupMeals(meals){
  return (Array.isArray(meals) ? meals : []).reduce((acc, meal) => {
    const type = String(meal?.type || '').toLowerCase();
    acc[type] = acc[type] || [];
    acc[type].push(meal);
    return acc;
  }, {});
}

function getInitialOpenMealType(groupedMeals) {
  const orderedTypes = ['breakfast', 'lunch', 'dinner', 'snack'];
  const firstIncomplete = orderedTypes.find((type) =>
    (groupedMeals[type] || []).some((meal) => !meal?.isCompleted)
  );
  if (firstIncomplete) return firstIncomplete;

  const firstAvailable = orderedTypes.find((type) => (groupedMeals[type] || []).length > 0);
  return firstAvailable || 'breakfast';
}

function formatCost(value) {
  if (value == null || Number.isNaN(Number(value))) return null;
  return `$${Number(value).toFixed(2)}`;
}

function servingGuidance(meal) {
  const yieldCount = Number(meal?.recipeYield);
  return Number.isFinite(yieldCount) && yieldCount >= 1
    ? `Makes ${yieldCount} serving${yieldCount === 1 ? '' : 's'} • nutrition shown per serving`
    : 'Serving yield needs review • nutrition is per serving';
}

export default function MealsPageClient({
  profile,
  initialSelectedISO,
  initialMealPlan = null,
  initialFoodLogs = [],
  todayISO,
  initialMealFeedback = {},
  initialLibraryItems = [],
  initialMacroTargets = null,
}){
  const [selectedISO, setSelectedISO] = useState(initialSelectedISO);
  const [mealPlan, setMealPlan] = useState(initialMealPlan);
  const [foodLogs, setFoodLogs] = useState(initialFoodLogs);
  const requestRef = useRef(0);
  const [mealFeedback, setMealFeedback] = useState(initialMealFeedback || {});
  const [loadingDay, setLoadingDay] = useState(false);
  const [loadError, setLoadError] = useState(null);
  const [composerType, setComposerType] = useState('');
  const [composerSignal, setComposerSignal] = useState(0);
  const [composerOpen, setComposerOpen] = useState(false);
  const [defaultOpenMealType, setDefaultOpenMealType] = useState(
    getInitialOpenMealType(groupMeals([...(initialMealPlan?.meals || []), ...initialFoodLogs]))
  );
  const [macroTargets, setMacroTargets] = useState(initialMacroTargets || deriveNutritionTargets(profile || {}));

  const meals = mealPlan?.meals || [];
  const mealMacros = sumMealMacros(meals);
  const eatenMacros = sumMealMacros([...meals, ...foodLogs].filter((item) => item.isCompleted));
  const grouped = groupMeals(meals);
  const groupedLogs = groupMeals(foodLogs);

  function syncUrl(nextISO){
    window.history.replaceState(null, '', `/meals?date=${nextISO}`);
  }

  async function refreshSelectedDay(nextISO = selectedISO){
    const requestId = ++requestRef.current;
    setLoadingDay(true);
    setLoadError(null);
    try {
      const [res, logRes] = await Promise.all([
        fetch(`/api/mealPlans?date=${encodeURIComponent(nextISO)}`, { credentials: 'same-origin' }),
        fetch(`/api/foodLogs?date=${encodeURIComponent(nextISO)}`, { credentials: 'same-origin' }),
      ]);
      const [data, logData] = await Promise.all([res.json().catch(() => ({})), logRes.json().catch(() => ({}))]);
      if (!res.ok || !logRes.ok) throw new Error(data?.error || logData?.error || 'Failed to load meals');
      if (requestId !== requestRef.current) return;
      if (nextISO !== selectedISO) {
        syncUrl(nextISO);
        setSelectedISO(nextISO);
      }
      const nextMealPlan = data?.mealPlan || null;
      setMealPlan(nextMealPlan);
      setFoodLogs(logData?.entries || []);
      setMealFeedback(data?.mealFeedback || {});
      setMacroTargets(data?.nutritionTarget || deriveNutritionTargets(profile || {}));
      setDefaultOpenMealType(getInitialOpenMealType(groupMeals([...(nextMealPlan?.meals || []), ...(logData?.entries || [])])));
    } catch (err) {
      if (requestId === requestRef.current) setLoadError(err?.message || 'Failed to load meals');
    } finally {
      if (requestId === requestRef.current) setLoadingDay(false);
    }
  }

  function handleShiftWeek(direction){
    const shifted = addDaysLocal(parseYMDLocal(selectedISO), direction * 7);
    refreshSelectedDay(toYMDLocal(shifted));
  }

  function openAddFood(type = '') {
    setComposerType(type);
    setComposerSignal((current) => current + 1);
    setComposerOpen(true);
  }

  return (
    <>
      <DateStrip
        basePath="/meals"
        selectedISO={selectedISO}
        pastDays={3}
        onSelectDate={refreshSelectedDay}
        onShiftWeek={handleShiftWeek}
      />

      <section className="bn-meals-toolbar">
        <div className="bn-meals-target">
          <span>Daily target</span>
          <strong>{formatMacro(macroTargets.calories)} <small>kcal</small></strong>
          <small>{formatMacro(macroTargets.protein)}g protein · {formatMacro(macroTargets.carbs)}g carbs · {formatMacro(macroTargets.fat)}g fat</small>
          {macroTargets.source === 'cheat-adjusted' && <small className="meal-target-adjusted">Cheat-plan adjusted for this day; your regular target is separate.</small>}
          {macroTargets.estimateMethod === 'incomplete-profile' && <small>Provisional estimate: check your birthday, height and weight in Profile.</small>}
          {macroTargets.estimateMethod === 'mifflin-st-jeor-midpoint' && <small>Estimate uses the midpoint of male and female equation coefficients.</small>}
          {macroTargets.macroMinimumsFit === false && <small>These calories may not accommodate suggested macro minimums; consider speaking with a dietitian.</small>}
          <Link href="/profile#nutrition-targets">Edit regular targets</Link>
        </div>
        <div className="bn-meals-actions">
          <button type="button" className="btn btn-outline" onClick={() => openAddFood()}>Add food</button>
          <ReplaceMealButton
            dateISO={selectedISO}
            className="btn btn-outline"
            label="Swap meal"
            onReplaced={() => refreshSelectedDay()}
          />
          {!mealPlan && selectedISO >= todayISO && (
            <GenerateMealPlan
              initialPreferences={profile}
              selectedISO={selectedISO}
              hasMealPlan={false}
              onGenerated={() => refreshSelectedDay()}
            />
          )}
        </div>
      </section>

      <section className="section-grid meal-page-layout bn-route-grid">
        <article id="planner" className="card span-full meals-stage">
          <header className="card-head">
            <div>
              <h3>{selectedISO === todayISO ? 'Today’s meals' : 'Meals for this day'}</h3>
              <div className="sub">
                {loadingDay ? 'Loading my meals...' : null}
              </div>
            </div>
            {(mealPlan || foodLogs.length > 0) && <div className="section-badge section-badge-meal">{meals.length + foodLogs.length} items</div>}
          </header>
          {loadError && <div className="list-row"><span className="muted">{loadError}</span></div>}
          {!loadError && !mealPlan && !foodLogs.length && !loadingDay && (
            <div className="list-row"><span className="muted">No meals planned or food logged for this date yet. Your tracking target is {formatMacro(macroTargets.calories)} kcal with {formatMacro(macroTargets.protein)}g protein, {formatMacro(macroTargets.carbs)}g carbs, and {formatMacro(macroTargets.fat)}g fat.</span></div>
          )}
          {(mealPlan || foodLogs.length > 0) && (
            <div className="stack">
              {mealPlan && <div className="list-row">
                <span>Plan total vs target</span>
                <span className="muted">{mealMacros.calories} kcal planned • {formatMacro(macroTargets.calories)} kcal target</span>
              </div>}
              {foodLogs.length > 0 && <div className="list-row">
                <span>Eaten</span>
                <span className="muted">{formatMacro(eatenMacros.calories)} kcal • {formatMacro(eatenMacros.protein)}g protein • {formatMacro(eatenMacros.carbs)}g carbs • {formatMacro(eatenMacros.fat)}g fat</span>
              </div>}
              <div className="planner">
                {["breakfast", "lunch", "dinner", "snack"].map((type) => (
                  <MobileDisclosure
                    key={`${selectedISO}-${type}`}
                    className="meal-group mobile-disclosure"
                    summaryClassName="mobile-disclosure-summary meal-group-summary"
                    panelClassName="mobile-disclosure-panel"
                    defaultOpenMobile={type === defaultOpenMealType}
                    anchorId={`meal-${type}`}
                    summary={
                      <>
                        <div className="planner-head" style={{ textTransform: 'capitalize' }}>{type}</div>
                        <span className="mobile-disclosure-meta">{(grouped[type] || []).length + (groupedLogs[type] || []).length} item{(grouped[type] || []).length + (groupedLogs[type] || []).length === 1 ? '' : 's'}</span>
                      </>
                    }
                  >
                      {(grouped[type] || []).length || (groupedLogs[type] || []).length ? (
                        <>
                        {(grouped[type] || []).map((meal) => (
                          <article key={meal.id} className="card meal-entry">
                            <header className="card-head">
                              <div>
                                <h3>{meal.name}</h3>
                                <div className="sub">{formatMacro(scaledMealValue(meal, 'calories'))} kcal • {formatMacro(scaledMealValue(meal, 'protein'))}g protein • {formatMacro(scaledMealValue(meal, 'carbs'))}g carbs • {formatMacro(scaledMealValue(meal, 'fat'))}g fat{formatCost(meal.costPerServing) ? ` • ~${formatCost(meal.costPerServing)}/serving` : ''}</div>
                                <div className="meal-serving-guidance">{servingGuidance(meal)}</div>
                                {portionGuidance(meal) && <div className="meal-portion-guidance">{portionGuidance(meal)}</div>}
                              </div>
                              <div className="page-hero-actions" style={{ alignItems: 'center' }}>
                                <MealCompletionToggle
                                  mealId={meal.id}
                                  initialCompleted={meal.isCompleted}
                                  className="meal-entry-toggle"
                                  onUpdated={(updatedMeal) => {
                                    if (!updatedMeal) return;
                                    setMealPlan((prev) => {
                                      if (!prev) return prev;
                                      return {
                                        ...prev,
                                        meals: (prev.meals || []).map((mealItem) => (
                                          mealItem.id === updatedMeal.id ? { ...mealItem, ...updatedMeal } : mealItem
                                        )),
                                      };
                                    });
                                  }}
                                />
                                <MealDeleteButton
                                  mealId={meal.id}
                                  mealName={meal.name}
                                  onDeleted={() => refreshSelectedDay()}
                                />
                              </div>
                            </header>
                            <div className="list-row" style={{ justifyContent: 'space-between', gap: 12, alignItems: 'center', flexWrap: 'wrap', marginBottom: 12 }}>
                              <span className="muted" style={{ fontSize: 12 }}>
                                Teach the planner what to bring back and what to stop suggesting.
                              </span>
                              <MealFeedbackButtons
                                mealId={meal.id}
                                initialFeedback={mealFeedback[normalizeMealIdentity({ mealName: meal.name, mealType: meal.type })]?.feedback || null}
                                onUpdated={(savedFeedback) => {
                                  if (!savedFeedback) return;
                                  const key = normalizeMealIdentity(savedFeedback);
                                  setMealFeedback((prev) => ({
                                    ...prev,
                                    [key]: {
                                      feedback: savedFeedback.feedback,
                                      mealName: savedFeedback.mealName,
                                      mealType: savedFeedback.mealType || null,
                                      createdAt: savedFeedback.createdAt,
                                    },
                                  }));
                                }}
                              />
                              <SaveMealToLibraryButton meal={meal} />
                            </div>
                            <div className="stack">
                              {Array.isArray(meal.ingredients) && meal.ingredients.length > 0 && (
                                <MobileDisclosure
                                  className="mobile-disclosure detail-disclosure"
                                  summaryClassName="mobile-disclosure-summary detail-disclosure-summary"
                                  panelClassName="mobile-disclosure-panel"
                                  summary={
                                    <>
                                      <span className="planner-head">Ingredients</span>
                                      <span className="mobile-disclosure-meta">{meal.ingredients.length}</span>
                                    </>
                                  }
                                >
                                    <ul className="list">
                                      {meal.ingredients.map((ingredient, index) => (
                                        <li key={index} className="list-row"><span>{ingredient}</span></li>
                                      ))}
                                    </ul>
                                </MobileDisclosure>
                              )}
                              {meal.recipe && (
                                <MobileDisclosure
                                  className="mobile-disclosure detail-disclosure"
                                  summaryClassName="mobile-disclosure-summary detail-disclosure-summary"
                                  panelClassName="mobile-disclosure-panel"
                                  summary={
                                    <>
                                      <span className="planner-head">Recipe</span>
                                      <span className="mobile-disclosure-meta">Steps</span>
                                    </>
                                  }
                                >
                                    <div className="list-row meal-entry-recipe"><span style={{ whiteSpace: 'pre-wrap' }}>{meal.recipe}</span></div>
                                </MobileDisclosure>
                              )}
                            </div>
                          </article>
                        ))}
                        {(groupedLogs[type] || []).map((entry) => (
                          <article key={`log-${entry.id}`} className="card meal-entry">
                            <header className="card-head">
                              <div>
                                <h3>{entry.name}</h3>
                                <div className="sub">{formatMacro(scaledMealValue(entry, 'calories'))} kcal • {formatMacro(scaledMealValue(entry, 'protein'))}g protein • {formatMacro(scaledMealValue(entry, 'carbs'))}g carbs • {formatMacro(scaledMealValue(entry, 'fat'))}g fat</div>
                                <div className="meal-serving-guidance" style={{ textTransform: 'capitalize' }}>{type} · Food log</div>
                              </div>
                              <FoodLogCompletionToggle key={`${entry.id}-${entry.isCompleted}`} entryId={entry.id} initialCompleted={entry.isCompleted} onUpdated={(updated) => {
                                if (updated) setFoodLogs((current) => current.map((item) => item.id === updated.id ? { ...item, ...updated } : item));
                              }} />
                            </header>
                          </article>
                        ))}
                        </>
                      ) : (
                        <div className="list-row"><span className="muted">No {type} planned or logged.</span></div>
                      )}
                  </MobileDisclosure>
                ))}
              </div>
            </div>
          )}
        </article>
      </section>

      {mealPlan && selectedISO >= todayISO && (
        <section className="section-grid bn-route-grid meal-plan-regenerate-section">
          <article className="card span-full">
            <header className="card-head">
              <div>
                <h3>Plan ahead</h3>
                <div className="sub">Keep this day as-is, rebuild the selected week, or regenerate only this date.</div>
              </div>
            </header>
            <GenerateMealPlan
              initialPreferences={profile}
              selectedISO={selectedISO}
              hasMealPlan
              onGenerated={() => refreshSelectedDay()}
            />
          </article>
        </section>
      )}

      <AddFoodPanel
        open={composerOpen}
        onClose={() => setComposerOpen(false)}
        selectedISO={selectedISO}
        initialType={composerType}
        typeSignal={composerSignal}
        initialLibraryItems={initialLibraryItems}
        onSaved={async () => {
          await refreshSelectedDay();
          setComposerOpen(false);
        }}
        purpose="plan"
      />
    </>
  );
}
