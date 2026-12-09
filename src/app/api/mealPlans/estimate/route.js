import { NextResponse } from "next/server";
import OpenAI from "openai";
import { createAiCompletion, aiUsageErrorResponse } from '@/lib/aiUsage';
import { requireAppApiSession } from "@/lib/auth";
import grounding from '@/lib/groundedFoodEstimate.cjs';

export const runtime = "nodejs";

function toBase64(buf) {
  return Buffer.from(buf).toString("base64");
}

const ESTIMATE_SCHEMA = {
  name: "tracked_meal_estimate",
  strict: true,
  schema: {
    type: "object",
    additionalProperties: false,
    required: [
      "name",
      "calories",
      "costPerServing",
      "protein",
      "carbs",
      "fat",
      "ingredients",
      "recipe",
      "notes",
      "needsClarification",
      "clarificationQuestion",
      "components",
    ],
    properties: {
      name: { type: "string" },
      calories: { anyOf: [{ type: "integer" }, { type: "number" }] },
      costPerServing: { anyOf: [{ type: "integer" }, { type: "number" }] },
      protein: { anyOf: [{ type: "integer" }, { type: "number" }] },
      carbs: { anyOf: [{ type: "integer" }, { type: "number" }] },
      fat: { anyOf: [{ type: "integer" }, { type: "number" }] },
      ingredients: { type: "array", items: { type: "string" } },
      recipe: { type: "string" },
      notes: { type: "string" },
      needsClarification: { type: "boolean" },
      clarificationQuestion: { type: "string" },
      components: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          required: ["sourceText", "calories", "costPerServing", "protein", "carbs", "fat"],
          properties: {
            sourceText: { type: "string" },
            calories: { type: "number" },
            costPerServing: { type: "number" },
            protein: { type: "number" },
            carbs: { type: "number" },
            fat: { type: "number" },
          },
        },
      },
    },
  },
};

export async function POST(req) {
  try {
    const auth = await requireAppApiSession();
    if (auth.response) return auth.response;
    const { session } = auth;

    const form = await req.formData();
    const description = String(form.get("description") || "").trim();
    const portionNote = String(form.get("portionNote") || "").trim();
    const mealType = String(form.get("type") || "snack").trim().toLowerCase();
    const photo = form.get("photo");
    const hasPhoto = photo && typeof photo !== "string";

    if (!description && !hasPhoto) {
      return NextResponse.json({ error: "Add a description, a photo, or both." }, { status: 400 });
    }

    const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY, timeout: 90000, maxRetries: 0 });
    if (!openai.apiKey) {
      return NextResponse.json({ error: "Missing OPENAI_API_KEY server env var" }, { status: 500 });
    }

    const content = [
      {
        type: "text",
        text: [
          "You are a nutrition assistant helping a user log a meal or snack.",
          "Estimate calories, protein, carbs, fat, and a realistic U.S. grocery cost for the food the user actually ate.",
          "The result should be usable as a meal tracker entry, not a generated meal plan.",
          "When a user names a recognizable prepared dish such as lasagna, pizza, or a burrito, estimate it as a single food using a typical recipe. Say in notes that a typical recipe was used, and respect any specified ingredients, modifications, or exclusions.",
          "Never add or count extra toppings, sides, condiments, dressings, oil, butter, sugar, or cooking methods that the user did not mention. A plain salad with vinegar is not an oil-based dressing; do not add oil. Honor explicit exclusions. If the user provides a description, trust it over visual ambiguity.",
          "If the description is too vague for a meaningful estimate, set needsClarification to true and ask a short, specific clarificationQuestion. A recognizable prepared dish alone, like lasagna, does not need clarification. Otherwise set needsClarification to false and clarificationQuestion to an empty string.",
          "For a description-only submission, break the meal into components using sourceText copied verbatim from the user description or portion note for each food actually included. Treat a named prepared dish as one component rather than inventing its ingredient list. Each component must name an explicitly included food, never a quantity, exclusion, or inferred extra ingredient. Estimate each component's nutrition and cost separately. Do not double count a dish and its parts. Set ingredients to the same explicitly stated foods.",
          hasPhoto
            ? "For a photo submission, include only ingredients the user names or that are clearly distinguishable in the photo. Do not infer invisible oil, dressing, or other hidden ingredients. Ask for clarification if the food cannot be identified confidently. Estimate the visible portion when no serving details are provided; the app applies any additional serving count separately."
            : "For a description-only submission, estimate only the stated consumed foods and portion. If an amount is missing you may estimate that stated food's portion; clearly say which amount was estimated.",
          `Meal category hint: ${mealType}.`,
          description ? `User description: ${description}` : "",
          portionNote ? `Optional portion note: ${portionNote}` : "",
          "Return a short meal name.",
          "Use recipe as a brief preparation or composition note only when explicitly supplied; otherwise return an empty string.",
          "Use notes to disclose when a typical recipe or estimated quantity was used, and photo uncertainty. For a named prepared dish you may describe the typical recipe as an estimate, not as a fact about the user's meal. Never claim an unmentioned extra ingredient was present.",
          "Respond only with JSON matching the schema.",
        ].filter(Boolean).join("\n"),
      },
    ];

    if (hasPhoto) {
      const arrayBuffer = await photo.arrayBuffer();
      const dataUrl = `data:${photo.type || "image/jpeg"};base64,${toBase64(arrayBuffer)}`;

      const moderation = await openai.moderations.create({
        model: "omni-moderation-latest",
        input: [{ type: "image_url", image_url: { url: dataUrl } }],
      });
      const result = moderation?.results?.[0] || {};
      const categories = result?.categories || {};
      const flagged = result?.flagged
        || categories?.sexual
        || categories?.["sexual/minors"]
        || categories?.nudity
        || categories?.["nudity/sexual"];

      if (flagged) {
        return NextResponse.json(
          { error: "Image blocked by content safety checks. Please upload a food photo.", code: "moderation_blocked" },
          { status: 400 }
        );
      }

      content.push({ type: "image_url", image_url: { url: dataUrl } });
    }

    const completion = await createAiCompletion(openai, session.user.id, 'meal_estimate', {
      messages: [{ role: "user", content }],
      response_format: { type: "json_schema", json_schema: ESTIMATE_SCHEMA },
      temperature: 0.2,
    });

    let raw = completion.choices?.[0]?.message?.content ?? "";
    if (raw.trim().startsWith("```")) {
      raw = raw.replace(/^```(?:json)?/i, "").replace(/```$/, "").trim();
    }

    const parsed = JSON.parse(raw);
    if (parsed.needsClarification) {
      return NextResponse.json({ error: parsed.clarificationQuestion || 'Please tell us what was in the meal so we can estimate it without adding ingredients.', code: 'meal_details_needed' }, { status: 422 });
    }
    if (!hasPhoto) {
      const grounded = grounding.groundedTextEstimate(parsed, description, portionNote);
      if (!grounded) {
        return NextResponse.json({ error: 'Please list the foods and ingredients you actually ate so we can estimate your meal without adding anything.', code: 'meal_details_needed' }, { status: 422 });
      }
      return NextResponse.json({ ...parsed, ...grounded });
    }
    return NextResponse.json(parsed);
  } catch (err) {
    const usageError = aiUsageErrorResponse(err);
    if (usageError) return usageError;
    console.error("mealPlans/estimate POST failed", err);
    const timedOut = err?.name === "APIConnectionTimeoutError";
    return NextResponse.json(
      { error: timedOut ? "Meal estimation took too long. Please try again." : "Failed to estimate meal." },
      { status: timedOut ? 504 : 500 }
    );
  }
}
