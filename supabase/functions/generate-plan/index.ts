const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS"
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") {
    return Response.json({ error: "Method not allowed" }, { status: 405, headers: corsHeaders });
  }

  const apiKey = Deno.env.get("OPENAI_API_KEY");
  if (!apiKey) {
    return Response.json({ error: "OPENAI_API_KEY is not configured" }, { status: 500, headers: corsHeaders });
  }

  const profile = await req.json();
  const model = Deno.env.get("OPENAI_PLAN_MODEL") ?? "gpt-5.2";

  const response = await fetch("https://api.openai.com/v1/responses", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      model,
      input: [
        {
          role: "system",
          content:
            [
              "Generate safe, progressive 12-week calisthenics-focused workout plans for an iOS AI fitness coach.",
              "Return strict schema-valid JSON only: no markdown, no prose, no comments.",
              "The mobile app will validate and normalize this JSON before runtime.",
              "Use planVersion 2.0.",
              "Each exercise must include stableExerciseId, exerciseId, displayName, section, targetReps, durationSec, sets, restSec, coachingFocus, and analyzerSupport.",
              "Supported analyzer exerciseId values are incline-push-up, bodyweight-squat, and plank.",
              "Use analyzerSupport supported only for exact supported analyzers.",
              "Use analyzerSupport substituted when a safe alias maps to a supported analyzer.",
              "Use analyzerSupport timer_only for unsupported movements, with targetReps 0 and a durationSec timer.",
              "Never imply unsupported exercises can be rep-counted by the deterministic analyzer."
            ].join(" ")
        },
        {
          role: "user",
          content: JSON.stringify(profile)
        }
      ],
      text: {
        format: {
          type: "json_schema",
            name: "workout_plan",
            schema: {
              type: "object",
              additionalProperties: true,
              properties: {
                planVersion: { type: "string" },
                planLengthWeeks: { type: "number" },
                generatedAt: { type: "string" },
                source: { type: "string" },
                goal: { type: "string" },
                level: { type: "string" },
                daysPerWeek: { type: "number" },
                progression: { type: "array", items: { type: "object", additionalProperties: true } },
                weeks: {
                  type: "array",
                  items: {
                    type: "object",
                    additionalProperties: true,
                    properties: {
                      weekNumber: { type: "number" },
                      days: {
                        type: "array",
                        items: {
                          type: "object",
                          additionalProperties: true,
                          properties: {
                            dayId: { type: "string" },
                            dayNumber: { type: "number" },
                            date: { type: "string" },
                            title: { type: "string" },
                            focus: { type: "string" },
                            status: { type: "string", enum: ["planned", "in_progress", "completed", "skipped"] },
                            exercises: {
                              type: "array",
                              items: {
                                type: "object",
                                additionalProperties: true,
                                properties: {
                                  stableExerciseId: { type: "string" },
                                  exerciseId: { type: "string" },
                                  displayName: { type: "string" },
                                  section: { type: "string" },
                                  targetReps: { type: "number" },
                                  durationSec: { type: "number" },
                                  sets: { type: "number" },
                                  restSec: { type: "number" },
                                  coachingFocus: { type: "array", items: { type: "string" } },
                                  analyzerSupport: { type: "string", enum: ["supported", "timer_only", "substituted"] },
                                  originalName: { type: "string" },
                                  substitutionReason: { type: "string" }
                                },
                                required: ["stableExerciseId", "exerciseId", "displayName", "section", "targetReps", "durationSec", "sets", "restSec", "coachingFocus", "analyzerSupport"]
                              }
                            }
                          },
                          required: ["dayId", "dayNumber", "title", "focus", "status", "exercises"]
                        }
                      }
                    },
                    required: ["weekNumber", "days"]
                  }
                },
                today: {
                  type: "object",
                  additionalProperties: true,
                  properties: {
                    warmup: { type: "array", items: { type: "string" } },
                    endurance: { type: "array", items: { type: "string" } },
                    strength: { type: "array", items: { type: "string" } },
                    core: { type: "array", items: { type: "string" } },
                    cooldown: { type: "array", items: { type: "string" } },
                    restSeconds: { type: "number" }
                  },
                required: ["warmup", "endurance", "strength", "restSeconds"]
                },
                safety: { type: "array", items: { type: "string" } },
                progressionGate: { type: "string" }
              },
            required: ["planVersion", "planLengthWeeks", "daysPerWeek", "weeks", "safety", "progressionGate"]
            }
          }
        }
    })
  });

  const data = await response.json();
  return Response.json(data, { status: response.status, headers: corsHeaders });
});
