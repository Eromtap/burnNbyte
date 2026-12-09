import { after, NextResponse } from "next/server";
import { requireAppApiSession } from "@/lib/auth";
import prisma from "@/lib/prisma";
import { refreshStoreSummariesForDates } from '@/lib/grocerySummary';
import OpenAI from "openai";
import { createAiCompletion, aiUsageErrorResponse } from '@/lib/aiUsage';

export const runtime = "nodejs";

function toUTCDateFromLocalYMD(ymd) {
  const [y, m, d] = String(ymd || "").split("-").map(Number);
  return new Date(Date.UTC(y || 0, (m || 1) - 1, d || 1));
}

function toBase64(buf) {
  return Buffer.from(buf).toString("base64");
}

export async function POST(req) {
  try {
    const auth = await requireAppApiSession();
    if (auth.response) return auth.response;
    const { session } = auth;

    const form = await req.formData();
    const photo = form.get("photo");
    if (!photo || typeof photo === "string") {
      return NextResponse.json({ error: "No image provided. Include a file named 'photo'." }, { status: 400 });
    }

    const type = (form.get("type") || "dinner").toString().toLowerCase();
    const dateIso = (form.get("date") || "").toString().slice(0, 10);
    const baseUtc = toUTCDateFromLocalYMD(dateIso);
    const portion = (form.get("portion") || "medium").toString().toLowerCase();
    const foodDescription = (form.get("foodDescription") || "").toString().trim();
    const portionNote = (form.get("portionNote") || "").toString();
    const portionHint = (() => {
      if (portion === "small") return "Portion size hint: small / light portion (~0.6x standard).";
      if (portion === "large") return "Portion size hint: large portion (~1.5-2x standard).";
      if (portionNote) return `Portion size hint: ${portionNote}`;
      return "Portion size hint: medium / standard portion unless the photo shows otherwise.";
    })();

    const arrayBuffer = await photo.arrayBuffer();
    const b64 = toBase64(arrayBuffer);
    const dataUrl = `data:${photo.type || "image/jpeg"};base64,${b64}`;

    const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY, timeout: 90000, maxRetries: 0 });
    if (!openai.apiKey) {
      return NextResponse.json({ error: "Missing OPENAI_API_KEY server env var" }, { status: 500 });
    }

    const moderation = await openai.moderations.create({
      model: "omni-moderation-latest",
      input: [{ type: "image_url", image_url: { url: dataUrl } }]
    });
    const moderationResult = moderation?.results?.[0] || {};
    const categories = moderationResult?.categories || {};
    const flagged = moderationResult?.flagged
      || categories?.sexual
      || categories?.["sexual/minors"]
      || categories?.nudity
      || categories?.["nudity/sexual"];
    if (flagged) {
      return NextResponse.json(
        { error: "Image rejected due to explicit content.", code: "moderation_blocked" },
        { status: 400 }
      );
    }

    const MEAL_SCHEMA = {
      name: "meal_macros",
      strict: true,
      schema: {
        type: "object",
        additionalProperties: false,
        required: ["name", "calories", "costPerServing", "protein", "carbs", "fat", "ingredients", "notes", "needsClarification", "clarificationQuestion"],
        properties: {
          name: { type: "string" },
          calories: { anyOf: [{ type: "integer" }, { type: "number" }] },
          costPerServing: { anyOf: [{ type: "integer" }, { type: "number" }] },
          protein: { anyOf: [{ type: "integer" }, { type: "number" }] },
          carbs: { anyOf: [{ type: "integer" }, { type: "number" }] },
          fat: { anyOf: [{ type: "integer" }, { type: "number" }] },
          ingredients: { type: "array", items: { type: "string" } },
          notes: { type: "string" },
          needsClarification: { type: "boolean" },
          clarificationQuestion: { type: "string" }
        }
      }
    };

    const prompt = {
      role: "user",
      content: [
        {
          type: "text",
          text: [
            "You are a nutrition assistant.",
            "Analyze the meal photo and estimate macros for the photographed portion only: calories, protein, carbs, fat (grams).",
            "Never add or count oil, butter, dressing, toppings, or other ingredients just because they are commonly used. Vinegar is not oil. Honor the user's description and any exclusions over the photo. Include only foods explicitly described by the user or clearly distinguishable in the photo; invisible ingredients cannot be confirmed by the photo.",
            "For a recognizable prepared dish such as lasagna, estimate the dish as a whole using a typical recipe and say that in notes. Do not add separate toppings, sides, or dressings that the user did not mention or that are not clearly visible.",
            "If the food or its contents cannot be identified well enough to estimate without inventing ingredients, set needsClarification to true and ask a short clarificationQuestion. Otherwise set needsClarification to false and clarificationQuestion to an empty string.",
            "Estimate an approximate costPerServing in USD for the photographed portion using typical U.S. grocery pricing.",
            "Infer portion size from visual cues (plate size, utensils, hands, container) and DO NOT assume a default serving; scale strictly to the amount visible.",
            "Base calories on estimated portion mass/volume. When uncertain, pick a mid-point estimate and avoid extreme under-counts.",
            "Return a short meal name, only confirmed or clearly visible ingredients, and a brief note about estimated portion size. Do not invent a fixed number of ingredients.",
            foodDescription ? `User's description of the food: ${foodDescription}` : "",
            portionHint,
            "Respond ONLY with JSON that matches the schema."
          ].join("\n")
        },
        { type: "image_url", image_url: { url: dataUrl } }
      ]
    };

    const completion = await createAiCompletion(openai, session.user.id, 'meal_photo', {
      messages: [prompt],
      response_format: { type: "json_schema", json_schema: MEAL_SCHEMA },
      temperature: 0.3
    });

    let content = completion.choices?.[0]?.message?.content ?? "";
    if (content.trim().startsWith("```")) {
      content = content.replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
    }

    let parsed;
    try {
      parsed = JSON.parse(content);
    } catch (err) {
      return NextResponse.json({ error: "Failed to parse AI response" }, { status: 502 });
    }

    if (parsed.needsClarification) {
      return NextResponse.json({ error: parsed.clarificationQuestion || 'Please describe the ingredients so we can estimate this meal without adding anything.', code: 'meal_details_needed' }, { status: 422 });
    }

    // Persist: find or create meal plan, replace meals of the same type
    const result = await prisma.$transaction(async (tx) => {
      let plan = await tx.mealPlan.findFirst({
        where: { userId: session.user.id, date: baseUtc },
        include: { meals: true }
      });

      if (!plan) {
        plan = await tx.mealPlan.create({
          data: {
            userId: session.user.id,
            title: `Meal Plan ${dateIso || ""}`.trim(),
            date: baseUtc
          }
        });
      }

      await tx.meal.deleteMany({
        where: {
          mealPlanId: plan.id,
          type
        }
      });

      const created = await tx.meal.create({
        data: {
          mealPlanId: plan.id,
          name: parsed.name,
          type,
          calories: Number(parsed.calories) || null,
          costPerServing: Number(parsed.costPerServing) || null,
          protein: Number(parsed.protein) || null,
          carbs: Number(parsed.carbs) || null,
          fat: Number(parsed.fat) || null,
          ingredients: Array.isArray(parsed.ingredients) ? parsed.ingredients.slice(0, 12) : [],
          recipe: parsed.notes || ""
        }
      });

      const totalCalories = await tx.meal.aggregate({
        where: { mealPlanId: plan.id },
        _sum: { calories: true }
      });

      await tx.mealPlan.update({
        where: { id: plan.id },
        data: { totalCalories: totalCalories?._sum?.calories || null }
      });

      return { planId: plan.id, meal: created, date: plan.date };
    });

    after(async () => {
      try {
        await refreshStoreSummariesForDates({
          userId: session.user.id,
          dates: [baseUtc.toISOString().slice(0, 10)],
        });
      } catch (groceryError) {
        console.error('Automatic grocery summary refresh failed', groceryError);
      }
    });

    return NextResponse.json({ ...parsed, type, date: baseUtc, mealId: result.meal.id });
  } catch (err) {
    const usageError = aiUsageErrorResponse(err);
    if (usageError) return usageError;
    console.error("mealPlans/photo POST failed", err);
    const timedOut = err?.name === "APIConnectionTimeoutError";
    return NextResponse.json(
      { error: timedOut ? "Photo analysis took too long. Please try again." : "Server error" },
      { status: timedOut ? 504 : 500 }
    );
  }
}
