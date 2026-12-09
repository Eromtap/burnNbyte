// src/app/api/generateWorkout/route.js
import { NextResponse } from "next/server";
import OpenAI from "openai";
import { createAiCompletion, aiUsageErrorResponse } from '@/lib/aiUsage';
import { requireAppApiSession } from "@/lib/auth";
import prisma from "@/lib/prisma";
import { describeFitnessGoals, normalizeFitnessGoals } from "@/constants/fitnessGoals";
import { normalizeEquipmentAccess } from "@/constants/equipmentAccess";
import workoutTimeBudget from '@/lib/workoutTimeBudget.cjs';



const openai = new OpenAI({
  apiKey: process.env.OPENAI_API_KEY,
  timeout: 90000,
  maxRetries: 1,
});

const WORKOUT_SCHEMA = {
  name: "workouts",
  schema: {
    type: "object",
    additionalProperties: false,
    properties: {
      workouts: {
        type: "array",
        minItems: 1,
        items: {
          type: "object",
          additionalProperties: false,
          required: ["name","description","difficulty","duration","equipment","instructions","muscleGroup","date"],
          properties: {
            name: { type: "string" },
            description: { type: "string" },
            difficulty: { enum: ["beginner","intermediate","advanced"] },
            duration: { anyOf: [{ type: "integer" }, { type: "string" }] },
            equipment: { type: "array", items: { type: "string" } },
            instructions: { type: "array", minItems: 1, items: { type: "string" } },
            muscleGroup: { type: "string" },
            date: { type: "string" } // ISO yyyy-mm-dd
          }
        }
      }
    },
    required: ["workouts"]
  },
  strict: true,
};

class WorkoutGenerationError extends Error {
  constructor(message, { code = "generation_failed", status = 502, cause } = {}) {
    super(message, { cause });
    this.name = "WorkoutGenerationError";
    this.code = code;
    this.status = status;
  }
}

function generationErrorResponse(error, fallbackMessage) {
  const usageError = aiUsageErrorResponse(error);
  if (usageError) return usageError;
  if (error?.name === "APIConnectionTimeoutError") {
    return NextResponse.json(
      { error: "Workout generation timed out. Please try again." },
      { status: 504 }
    );
  }

  if (error instanceof WorkoutGenerationError) {
    return NextResponse.json(
      { error: error.message, code: error.code },
      { status: error.status }
    );
  }

  if (error?.status === 429) {
    return NextResponse.json(
      { error: "Workout generation is temporarily busy. Please wait a moment and try again." },
      { status: 429 }
    );
  }

  if (error?.status === 401 || error?.status === 403) {
    return NextResponse.json(
      { error: "Workout generation is not configured correctly. Please contact support." },
      { status: 503 }
    );
  }

  return NextResponse.json(
    { error: fallbackMessage || "Workout generation failed. Please try again." },
    { status: 502 }
  );
}

function logGenerationError(stage, error) {
  console.error(`Workout generation ${stage} failed`, {
    name: error?.name,
    status: error?.status,
    code: error?.code,
    message: error?.message,
  });
}

function cleanInstructionStep(step) {
  if (typeof step !== "string") return "";
  return step.replace(/\s+/g, " ").trim();
}

function splitExerciseNames(value) {
  return String(value || "")
    .split(/,|\/|&|\band\b/gi)
    .map((item) => item.replace(/^\s*[-•]\s*/, "").trim())
    .filter(Boolean);
}

function normalizeSharedPrescription(step) {
  const cleaned = cleanInstructionStep(step);
  if (!cleaned) return "";
  const withoutLead = cleaned
    .replace(/^perform\s+/i, "")
    .replace(/^do\s+/i, "")
    .replace(/\s+for each exercise\b/i, "")
    .replace(/\s+on each exercise\b/i, "")
    .trim();
  return withoutLead.replace(/\.$/, "").trim();
}

function expandWorkoutInstructions(instructions) {
  if (!Array.isArray(instructions)) return [];

  const normalized = [];
  let sharedPrescription = "";

  for (const rawStep of instructions) {
    const step = cleanInstructionStep(rawStep);
    if (!step) continue;

    const exerciseListMatch = step.match(/^Exercises?\s*:\s*(.+)$/i);
    if (exerciseListMatch) {
      const exerciseNames = splitExerciseNames(exerciseListMatch[1]);
      if (exerciseNames.length) {
        for (const exerciseName of exerciseNames) {
          normalized.push(
            sharedPrescription
              ? `${exerciseName}: ${sharedPrescription}.`
              : `${exerciseName}.`
          );
        }
        sharedPrescription = "";
        continue;
      }
    }

    if (/\b(each|every)\s+exercise\b/i.test(step) && /\bsets?\b/i.test(step)) {
      sharedPrescription = normalizeSharedPrescription(step);
      continue;
    }

    normalized.push(step);
  }

  return normalized;
}

function looksLikeExerciseInstruction(step) {
  const cleaned = cleanInstructionStep(step).toLowerCase();
  if (!cleaned) return false;
  return (
    cleaned.includes(":") ||
    /\b\d+\s+sets?\b/.test(cleaned) ||
    /\b\d+\s+reps?\b/.test(cleaned) ||
    /\bminutes?\b/.test(cleaned) ||
    /\bseconds?\b/.test(cleaned) ||
    /\bcardio\b/.test(cleaned)
  );
}

function workoutHasUsableInstructions(workout) {
  const instructions = expandWorkoutInstructions(workout?.instructions);
  if (!instructions.length) return false;
  const detailedCount = instructions.filter(looksLikeExerciseInstruction).length;
  return detailedCount >= 1;
}

function workoutDoesNotFit(workout, duration) {
  return workoutTimeBudget.workoutExceedsTimeBudget({ instructions: expandWorkoutInstructions(workout?.instructions) }, duration);
}

async function generateStructuredWorkouts(userId, messages) {
  const completion = await createAiCompletion(openai, userId, 'generate_workout', {
    messages,
    response_format: { type: "json_schema", json_schema: WORKOUT_SCHEMA },
    temperature: 0.7,
  });

  const choice = completion.choices?.[0];
  const message = choice?.message;

  if (message?.refusal) {
    throw new WorkoutGenerationError(
      "The workout could not be generated from those details. Please adjust them and try again.",
      { code: "model_refusal", status: 422 }
    );
  }

  if (!choice) {
    throw new WorkoutGenerationError(
      "The workout service returned no result. Please try again.",
      { code: "empty_completion" }
    );
  }

  if (choice.finish_reason && choice.finish_reason !== "stop") {
    throw new WorkoutGenerationError(
      choice.finish_reason === "length"
        ? "The workout response was cut off before it finished. Try generating fewer days at once."
        : "The workout response did not finish successfully. Please try again.",
      { code: `incomplete_${choice.finish_reason}` }
    );
  }

  let content = message?.content ?? "";
  if (content.trim().startsWith("```")) {
    content = content.replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
  }

  if (!content.trim()) {
    throw new WorkoutGenerationError(
      "The workout service returned an empty response. Please try again.",
      { code: "empty_content" }
    );
  }

  try {
    return JSON.parse(content);
  } catch (error) {
    throw new WorkoutGenerationError(
      "The workout response was incomplete or malformed. Please try again.",
      { code: "invalid_json", cause: error }
    );
  }
}

export async function POST(req) {
  const todayDate = new Date();
  const today = todayDate.toLocaleDateString();
  const plus7Date = new Date(todayDate);
  plus7Date.setDate(plus7Date.getDate() + 7);
  const todayPlus7 = plus7Date.toLocaleDateString();
  

  try {
    const auth = await requireAppApiSession();
    if (auth.response) return auth.response;
    const { session } = auth;

    const body = await req.json();
    const {
      gender,
      heightFt,
      heightIn,
      weight,
      fitnessGoal,
      fitnessGoals,
      fitnessLevel = "beginner", 
      workoutPreference = "mixed",
      workoutDuration = "60",
      workoutDays,
      equipmentAccess,
      dateRange = today + ' - ' + todayPlus7,
      clientTodayISO,
      dates = []
    } = body;

    const goalList = normalizeFitnessGoals(fitnessGoals ?? fitnessGoal);
    const primaryGoal = goalList[0] || (typeof fitnessGoal === 'string' ? fitnessGoal : '');
    const goalDescriptions = describeFitnessGoals(goalList);
    const goalText = goalDescriptions.length ? goalDescriptions.join("; ") : primaryGoal;
    if (!primaryGoal) {
      return NextResponse.json({ error: "Missing required field: goal" }, { status: 400 });
    }
    const equipmentList = normalizeEquipmentAccess(equipmentAccess);

    const requestedTargetDates = Array.isArray(dates)
      ? dates
          .map((d) => {
            try {
              const normalized = new Date(d);
              if (Number.isNaN(normalized.getTime())) return null;
              const y = normalized.getUTCFullYear();
              const m = String(normalized.getUTCMonth() + 1).padStart(2, "0");
              const day = String(normalized.getUTCDate()).padStart(2, "0");
              return `${y}-${m}-${day}`;
            } catch {
              return null;
            }
          })
          .filter(Boolean)
      : [];
    // Calendar planning follows the user's local date. UTC can already be
    // tomorrow while it is still today on the user's device.
    const suppliedToday = String(clientTodayISO || '').slice(0, 10);
    const todayISO = /^\d{4}-\d{2}-\d{2}$/.test(suppliedToday)
      ? suppliedToday
      : new Date().toISOString().slice(0, 10);
    const targetDates = requestedTargetDates.filter((date) => date >= todayISO);

    if (!targetDates.length) {
      return NextResponse.json({ error: "Choose today or a future date to generate a workout." }, { status: 400 });
    }

    const normalizeUTCDate = (value) => {
      const d = new Date(value);
      if (Number.isNaN(d.getTime())) return null;
      d.setUTCHours(0, 0, 0, 0);
      return d;
    };
    const targetDateObjs = targetDates
      .map((d) => normalizeUTCDate(d))
      .filter(Boolean);
    const rangeStart = targetDateObjs.length ? new Date(Math.min(...targetDateObjs.map((d) => d.getTime()))) : null;
    const rangeEnd = targetDateObjs.length ? new Date(Math.max(...targetDateObjs.map((d) => d.getTime()))) : null;
    const existingWorkouts = rangeStart && rangeEnd
      ? await prisma.workout.findMany({
          where: { userId: session.user.id, date: { gte: rangeStart, lte: rangeEnd } },
          select: { date: true, name: true, muscleGroup: true, difficulty: true, duration: true },
          orderBy: { date: "asc" },
        })
      : [];
    const recentLogs = await prisma.exerciseLog.findMany({
      where: { userId: session.user.id },
      orderBy: { createdAt: "desc" },
      take: 25,
    });

    const prompt = {
      role: "user",
      content:
        `Create a workout plan for each calendar date listed. Return one workout entry per date in the same order they are provided. Only generate workouts on those dates and set the "date" field exactly to the yyyy-mm-dd string supplied.
        Make each entire session realistically fit within the allotted workout duration. Balance muscle groups across the week and avoid repeating the same muscle group on consecutive days when possible.
      - gender: "${gender}"
      - heightFt: "${heightFt}" feet
      - heightIn: "${heightIn}" inches
      - weight: "${weight}" pounds
      - fitnessGoals: ${JSON.stringify(goalList.length ? goalList : [primaryGoal])}
      - goal details: ${goalText}
      - fitness level: "${fitnessLevel}"
      - preferred split: "${workoutPreference}"
      - workoutDuration: ${workoutDuration}
      - preferred workoutDays: ${JSON.stringify(workoutDays)}
      - available equipment: ${JSON.stringify(equipmentList)}
      - targetDates: ${JSON.stringify(targetDates)}
      - existingWorkouts: ${JSON.stringify(existingWorkouts.map((w) => ({
        date: w.date?.toISOString?.().slice(0, 10) || null,
        name: w.name,
        muscleGroup: w.muscleGroup,
        difficulty: w.difficulty,
        duration: w.duration,
      })))}
      - recentExerciseLogs: ${JSON.stringify(recentLogs.map((log) => ({
        exerciseName: log.exerciseName,
        type: log.type,
        weight: log.weight,
        reps: log.reps,
        sets: log.sets,
        distance: log.distance,
        pace: log.pace,
        createdAt: log.createdAt?.toISOString?.() || null,
      })))}

      Progression rules:
      - Budget the whole session, including warm-up, cooldown, exercise execution, rest, equipment setup, and transitions. Never exceed workoutDuration.
      - For weighted exercises, budget 2 minutes of rest BETWEEN sets, plus roughly 30–60 seconds per set (longer for exercises performed per side) and about 1 minute per exercise for setup or transitions. Do not add rest after the final set of an exercise.
      - Choose fewer exercises or sets when needed. For a 45-minute weighted workout with a 5-minute warm-up and 5-minute cooldown, around 3–4 exercises of 3 sets each is a reasonable starting point, not a requirement; adjust to the actual time budget and user's needs.
      - Do not use supersets or overlapping rest to bypass the 2-minute weighted rest assumption. State appropriate rest in the exercise instructions.
      - If you include a previously logged weighted exercise, increase weight slightly (2.5-5 lb) and keep sets/reps similar.
      - If you include a previously logged cardio exercise, increase distance slightly (0.1-0.25 mi) OR improve pace slightly (5-10 sec/mi), not both.
      - Include the target weight/distance/pace in the instructions array so the user can follow the progression.
      - Every entry in "instructions" must be a single discrete step or a single discrete exercise. One exercise per array item.
      - Never combine multiple exercises into one instruction.
      - Never say "for each exercise", "repeat for all exercises", or "Exercises: squat, lunge, curl" in one item.
      - If a workout includes 5 exercises, there should be at least 5 separate exercise instruction items.
      - Include only as many instruction items and exercise prescriptions as realistically fit, even if that means fewer than 5 items.
      - Good format examples: "Squats: 3 sets of 8 reps at 135 lb.", "Walking Lunges: 3 sets of 10 reps per leg.", "Cool down with 5 minutes of stretching."
      - Treat the preferred split as a real constraint when it fits the requested number of days. For example: "full_body" should bias toward full-body sessions, "push_pull_legs" should bias toward a PPL rotation, "upper_lower" should bias toward upper/lower alternation, and "body_part" should bias toward dedicated muscle-group days.
      - If the preferred split does not fit the number of target days exactly, honor the spirit of it as closely as possible instead of ignoring it.

      Return ONLY a JSON object with these fields (no commentary, no code fences):
      {
        "name": "string",
        "description": "string",
        "difficulty": "beginner" | "intermediate" | "advanced",
        "duration": "string or number (minutes)",
        "equipment": ["string", ...],
        "instructions": ["string step", ...],
        "muscleGroup": "string",
        "date": "date"
      }

      Output requirements:
      - Return a JSON object with a single key "workouts" containing an array of workouts.
      - The array length must match the number of target dates provided.
      - Each workout's "date" must be one of the supplied target dates.
      - Each workout must include: name, description, difficulty, duration, equipment[], instructions[], muscleGroup, date (yyyy-mm-dd).
      - If only one workout is generated, it still must be inside the "workouts" array.
      - Do not include any extra keys or commentary.`
    };

    let ai;
    try {
      ai = await generateStructuredWorkouts(session.user.id, [prompt]);
    } catch (err) {
      logGenerationError("initial request", err);
      return generationErrorResponse(err);
    }

    const needsRepair =
      !Array.isArray(ai?.workouts) ||
      ai.workouts.length !== targetDates.length ||
      ai.workouts.some((workout) => !workoutHasUsableInstructions(workout) || workoutDoesNotFit(workout, workoutDuration));

    if (needsRepair) {
      const repairPrompt = {
        role: "user",
        content:
          `Repair this workout JSON so every workout has usable instructions and fits within ${workoutDuration} minutes.
          Requirements:
          - Keep the same dates and overall workout intent.
          - Return one workout per input workout.
          - Include fewer exercises or sets as needed. Account for warm-up, cooldown, setup, transitions, exercise time, and 2 minutes between weighted sets; do not rely on supersets or overlapping rest.
          - Include at least one concrete exercise prescription.
          - One exercise per instruction item.
          - Never group multiple exercises into one step.
          - Replace vague outputs like "Upper Body Strength" with actual exercise-by-exercise instructions.
          - Return only JSON matching the required schema.

          Input JSON:
          ${JSON.stringify(ai)}`
      };

      try {
        ai = await generateStructuredWorkouts(session.user.id, [prompt, repairPrompt]);
      } catch (err) {
        logGenerationError("repair request", err);
        return generationErrorResponse(err, "Failed to finalize the workout instructions. Please try again.");
      }
    }

    if (!Array.isArray(ai?.workouts) || ai.workouts.length !== targetDates.length || ai.workouts.some((workout) => !workoutHasUsableInstructions(workout) || workoutDoesNotFit(workout, workoutDuration))) {
      return NextResponse.json({ error: 'The workout could not be fitted into the requested time. Please try again.', code: 'workout_time_budget' }, { status: 502 });
    }

    const normalizedDate = (d) => {
      if (!d) return null;
      const date = new Date(d);
      if (Number.isNaN(date.getTime())) return null;
      date.setUTCHours(0, 0, 0, 0);
      return date;
    };

    const fallbackDates = targetDates
      .map((d) => normalizedDate(d))
      .filter(Boolean);

    const created = await prisma.$transaction(async (tx) => {
      const out = [];
      for (const w of ai.workouts) {
        let date = normalizedDate(w.date);
        if (!date) {
          date = fallbackDates.shift() ?? normalizedDate(Date.now());
        } else {
          const iso = date.toISOString().slice(0, 10);
          const idx = targetDates.indexOf(iso);
          if (idx !== -1) {
            fallbackDates.splice(idx, 1);
          }
        }
        if (!date) continue; // skip unparseable entries

        const existing = await tx.workout.findFirst({ where: { userId: session.user.id, date } });
        let rec;
        const dataCommon = {
          name: w.name || "Untitled Workout",
          description: w.description || "",
          difficulty: String(w.difficulty || "beginner").toLowerCase(),
          duration: Number(workoutDuration) || Number(w.duration) || 60,
          isCompleted: false,
          equipment: Array.isArray(w.equipment) ? w.equipment : [],
          instructions: expandWorkoutInstructions(w.instructions),
          muscleGroup: w.muscleGroup || null,
        };
        if (existing) {
          rec = await tx.workout.update({ where: { id: existing.id }, data: dataCommon });
        } else {
          rec = await tx.workout.create({ data: { userId: session.user.id, date, ...dataCommon } });
        }
        out.push(rec);
      }
      return out;
    });

    return NextResponse.json(created, { status: 200 });
  } catch (error) {
    console.error("generateWorkout error:", error);
    return NextResponse.json({ error: error.message || "Server error" }, { status: 500 });
  }
}



// TODO: pull in all preferences relative to workouts
