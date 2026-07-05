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
            "Generate safe, progressive 12-week calisthenics-focused workout plans for an iOS AI fitness coach. Return JSON only. Include 5-6 weekly training days based on preference, warm-up, stamina/endurance, strength, core, cool down, rest periods, calories, target muscles, coaching cues, common mistakes, regressions, progressions, safety constraints, and progression gates. Keep the plan realistic and usable by deterministic timers and pose analyzers."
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
                planLengthWeeks: { type: "number" },
                goal: { type: "string" },
                level: { type: "string" },
                daysPerWeek: { type: "number" },
                progression: { type: "array", items: { type: "object", additionalProperties: true } },
                weeks: { type: "array", items: { type: "object", additionalProperties: true } },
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
            required: ["planLengthWeeks", "daysPerWeek", "weeks", "today", "safety", "progressionGate"]
            }
          }
        }
    })
  });

  const data = await response.json();
  return Response.json(data, { status: response.status, headers: corsHeaders });
});
