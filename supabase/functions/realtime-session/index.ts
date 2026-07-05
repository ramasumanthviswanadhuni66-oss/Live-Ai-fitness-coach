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

  const body = await req.json().catch(() => ({}));
  const motivationStyle = typeof body.motivationStyle === "string" ? body.motivationStyle : "friendly, precise";
  const structuredContext = body.context && typeof body.context === "object" ? JSON.stringify(body.context) : "{}";
  const model = Deno.env.get("OPENAI_REALTIME_MODEL") ?? "gpt-realtime";

  const response = await fetch("https://api.openai.com/v1/realtime/client_secrets", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "OpenAI-Safety-Identifier": typeof body.userId === "string" ? body.userId : "anonymous-fitness-user"
    },
    body: JSON.stringify({
      session: {
        type: "realtime",
        model,
        instructions: [
          "You are a live fitness coach inside a camera-guided workout app.",
          "Speak briefly, naturally, and only from structured movement events sent by the app.",
          "Do not diagnose medical issues. If the user reports sharp pain, tell them to stop and rest.",
          "Never invent reps, timers, body visibility, completion, or exercise order.",
          "The mobile deterministic engine is the source of truth for pose, reps, timers, form, and safety.",
          `Motivation style: ${motivationStyle}.`,
          `Initial structured context: ${structuredContext}.`
        ].join("\n"),
        audio: {
          output: {
            voice: "marin"
          }
        }
      }
    })
  });

  const data = await response.json();
  return Response.json(data, { status: response.status, headers: corsHeaders });
});
