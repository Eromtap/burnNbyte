import { NextResponse } from "next/server";
import { requireAppApiSession } from "@/lib/auth";
import prisma from "@/lib/prisma";
import OpenAI from "openai";
import { createAiCompletion, aiUsageErrorResponse } from '@/lib/aiUsage';
import { mealPlanIngredientGuidance } from '@/lib/mealPlanIngredientPrompt';
import { describeDietaryPreferences } from "@/constants/dietaryPreferences";
import { describeFitnessGoals, normalizeFitnessGoals } from "@/constants/fitnessGoals";
import { summarizeMealFeedbackForPrompt } from "@/lib/mealFeedback";
import { deriveNutritionTargets } from "@/lib/nutritionTargets";

export const runtime = "nodejs";

function toBase64(buf) {
  return Buffer.from(buf).toString("base64");
}

export async function POST(req) {
  try {
    const auth = await requireAppApiSession();
    if (auth.response) return auth.response;
    const { session } = auth;

    const form = await req.formData();
    const unitSystem = (form.get("unitSystem") || "imperial").toString();
    const days = Math.min(7, Math.max(1, Number(form.get("days") || 3)));
    const sourcingMode = (form.get("sourcingMode") || "pantry_plus_groceries").toString();

    // Support up to 3 images. Prefer 'photos' (multi) but allow legacy 'photo'.
    let photos = form.getAll("photos").filter(Boolean);
    const legacy = form.get("photo");
    if ((!photos || photos.length === 0) && legacy) photos = [legacy];
    photos = (photos || []).filter((f) => typeof f !== "string");
    if (!photos.length) {
      return NextResponse.json({ error: "No images provided. Include 1-3 files named 'photos'." }, { status: 400 });
    }
    if (photos.length > 3) photos = photos.slice(0, 3);

    // Pull preferences
    const profile = await prisma.userProfile.findUnique({ where: { userId: String(session.user.id) } });
    const dietaryPreferences = Array.isArray(profile?.dietaryPreferences) ? profile.dietaryPreferences : [];
    const dislikedFoods = Array.isArray(profile?.dislikedFoods) ? profile.dislikedFoods : [];
    const mealPrepMode = Boolean(profile?.mealPrepMode);
    const dietaryPrefFriendly = describeDietaryPreferences(dietaryPreferences);
    // allergies stored as string in schema; split to array defensively
    const allergies = typeof profile?.allergies === "string"
      ? profile.allergies.split(",").map(s=>s.trim()).filter(Boolean)
      : Array.isArray(profile?.allergies) ? profile.allergies : [];
    const fitnessGoal = profile?.fitnessGoal || null;
    const fitnessGoals = Array.isArray(profile?.fitnessGoals) ? profile.fitnessGoals : [];
    const goalList = normalizeFitnessGoals(fitnessGoals.length ? fitnessGoals : fitnessGoal);
    const goalFriendly = describeFitnessGoals(goalList);
    const goalForPrompt = goalFriendly.length ? goalFriendly : (goalList.length ? goalList : (fitnessGoal ? [fitnessGoal] : []));
    const macroTargets = deriveNutritionTargets(profile || {});
    const mealFeedback = typeof prisma.mealFeedback?.findMany === "function"
      ? await prisma.mealFeedback.findMany({
          where: { userId: session.user.id },
          orderBy: { createdAt: "desc" },
          take: 200,
        })
      : [];
    const {
      dislikedMeals,
      likedMeals,
      recentLikedMeals,
    } = summarizeMealFeedbackForPrompt(mealFeedback);

    // Convert images to data URLs
    const dataUrls = [];
    for (const file of photos) {
      const arrayBuffer = await file.arrayBuffer();
      const b64 = toBase64(arrayBuffer);
      dataUrls.push(`data:${file.type || "image/jpeg"};base64,${b64}`);
    }

    const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY, timeout: 90000, maxRetries: 0 });
    if (!openai.apiKey) {
      return NextResponse.json({ error: "Missing OPENAI_API_KEY server env var" }, { status: 500 });
    }

    const moderation = await openai.moderations.create({
      model: "omni-moderation-latest",
      input: dataUrls.map((url) => ({ type: "image_url", image_url: { url } }))
    });
    const results = Array.isArray(moderation?.results) ? moderation.results : [];
    const blocked = results.some((result) => {
      const categories = result?.categories || {};
      return result?.flagged
        || categories?.sexual
        || categories?.["sexual/minors"]
        || categories?.nudity
        || categories?.["nudity/sexual"];
    });
    if (blocked) {
      return NextResponse.json(
        { error: "Image rejected due to explicit content.", code: "moderation_blocked" },
        { status: 400 }
      );
    }

    const PLAN_SCHEMA = {
      name: "pantry_meals",
      strict: true,
      schema: {
        type: "object",
        additionalProperties: false,
        required: ["ingredients", "meals"],
        properties: {
          ingredients: {
            type: "array",
            minItems: 1,
            items: {
              type: "object",
              additionalProperties: false,
              required: ["name", "estimatedQuantity"],
              properties: {
                name: { type: "string" },
                estimatedQuantity: { type: "string" }
              }
            }
          },
          meals: {
            type: "array",
            minItems: 1,
            items: {
              type: "object",
              additionalProperties: false,
              // Strict schema: required must include every key in properties
              required: ["name", "type", "calories", "costPerServing", "protein", "carbs", "fat", "ingredients", "recipe"],
              properties: {
                name: { type: "string" },
                type: { enum: ["breakfast", "lunch", "dinner", "snack"] },
                calories: { anyOf: [{ type: "integer" }, { type: "number" }] },
                costPerServing: { anyOf: [{ type: "integer" }, { type: "number" }] },
                protein: { anyOf: [{ type: "integer" }, { type: "number" }] },
                carbs:   { anyOf: [{ type: "integer" }, { type: "number" }] },
                fat:     { anyOf: [{ type: "integer" }, { type: "number" }] },
                ingredients: { type: "array", items: { type: "string" } },
                recipe: { type: "string" }
              }
            }
          }
        }
      }
    };

    const prompt = {
      role: "user",
      content: [
        { type: "text", text: [
          "You are a nutrition assistant.",
          `Analyze the pantry or fridge photo and list recognizable edible items (ingredients).`,
          sourcingMode === "pantry_only"
            ? `Then propose ${days} meals using only those visible items plus basic pantry staples only when absolutely necessary (salt, pepper, water, common oil). Do not assume a grocery trip.`
            : `Then propose ${days} meals that primarily use those items and can be rounded out with a realistic grocery trip when needed.`,
          `- fitnessGoals: ${JSON.stringify(goalForPrompt)}`,
          `- dailyCalorieTarget: ${JSON.stringify(macroTargets.calories)}`,
          `- dailyMacroTargetsInGrams: ${JSON.stringify({ protein: macroTargets.protein, carbs: macroTargets.carbs, fat: macroTargets.fat })}`,
          `- dietaryPreferences (soft): ${JSON.stringify(dietaryPrefFriendly.length ? dietaryPrefFriendly : dietaryPreferences)}`,
          `- dislikedFoods (soft avoid): ${JSON.stringify(dislikedFoods)}`,
          `- allergies (HARD AVOID): ${JSON.stringify(allergies)}`,
          `- mealPrepMode: ${JSON.stringify(mealPrepMode)}`,
          `- dislikedMeals from explicit feedback (strong soft avoid): ${JSON.stringify(dislikedMeals)}`,
          `- likedMeals older than 14 days: ${JSON.stringify(likedMeals)}`,
          `- recentLikedMeals to avoid repeating unless mealPrepMode is true: ${JSON.stringify(recentLikedMeals)}`,
          `- units: ${unitSystem}`,
          `- sourcingMode: ${sourcingMode}`,
          `- if mealPrepMode is true, prefer batch-cook, storage-friendly pantry meals that can be repeated for several weekday servings`,
          sourcingMode === "pantry_only"
            ? `- every suggested meal should be feasible from the visible pantry or fridge items without assuming missing proteins, produce, or grains`
            : `- when the visible items are incomplete, you may add a small number of realistic grocery items to make complete meals`,
          `- treat calorie and macro targets as goals to get close to, not exact hard requirements`,
          `- if a calorie target is provided, keep each meal day's total calories reasonably close to it`,
          `- if macro targets are provided, keep the combined protein/carbs/fat reasonably close to them while staying realistic`,
          `- include a realistic AI-estimated costPerServing in USD for every meal`,
          `- recipe instructions: provide a single string of 3-6 numbered steps so the cook can follow prep, cooking, and serving without guesswork`,
          mealPlanIngredientGuidance,
          "Respond ONLY with JSON that matches the provided schema; no prose."
        ].join("\n") },
        ...dataUrls.map((u) => ({ type: "image_url", image_url: { url: u } }))
      ]
    };

    const completion = await createAiCompletion(openai, session.user.id, 'pantry_plan', {
      messages: [prompt],
      response_format: { type: "json_schema", json_schema: PLAN_SCHEMA },
      temperature: 0.4
    });

    let content = completion.choices?.[0]?.message?.content ?? "";
    if (content.trim().startsWith("```")) {
      content = content.replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
    }
    let out;
    try { out = JSON.parse(content); }
    catch { return NextResponse.json({ error: "Failed to parse AI response" }, { status: 502 }); }

    return NextResponse.json({ unitSystem, days, sourcingMode, ...out });
  } catch (err) {
    const usageError = aiUsageErrorResponse(err);
    if (usageError) return usageError;
    console.error("pantry/plan POST failed", err);
    const timedOut = err?.name === "APIConnectionTimeoutError";
    return NextResponse.json(
      { error: timedOut ? "Pantry planning took too long. Please try again." : "Server error" },
      { status: timedOut ? 504 : 500 }
    );
  }
}
