const express = require("express");
const fetch = require("node-fetch");

const router = express.Router();

// Google's free-forever Gemini API (no credit card required to get a key).
// Docs: https://ai.google.dev/gemini-api/docs
const GEMINI_MODEL = "gemini-3.6-flash";
const GEMINI_URL = (key) =>
  `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${key}`;

const SYSTEM_PROMPT = `You are an expert direct-response copywriter who writes short-form
UGC-style ad scripts for Facebook, Instagram Reels, and TikTok. Your scripts read like a
real, relatable person talking straight to camera about a product they genuinely like -
never like a corporate commercial. Punchy hook in the first 2 seconds, one clear benefit,
one clear call to action. You always return valid JSON matching the requested schema and
nothing else - no markdown fences, no commentary.`;

function buildUserPrompt({ productName, description, audience, tone, duration, platform }) {
  return `Write a ${duration}-second vertical (9:16) UGC-style ad script for this product.

Product name: ${productName || "(untitled product)"}
Product description / notes from the seller: ${description || "(none provided)"}
Target audience: ${audience || "general online shoppers"}
Tone: ${tone || "casual, upbeat, authentic - like a real customer, not an ad"}
Primary platform: ${platform || "TikTok/Instagram Reels/Facebook"}

Break the script into scenes that sum to exactly ${duration} seconds. IMPORTANT: no single
scene may be longer than 8 seconds (free AI video tools only generate up to 8s clips), so a
${duration}s ad needs roughly ${Math.ceil(duration / 7)}-${Math.ceil(duration / 5)} scenes.

Each scene needs:
- start/end timestamps (seconds), each scene at most 8 seconds long
- "shot": either "avatar_hook" (a person talking to camera) or "product_demo" (close-up of
  the product itself being used/held/shown - this must feature the EXACT product photo the
  seller uploaded, not a generic replacement product)
- "voiceover": the exact words to be spoken during that scene
- "on_screen_text": a short caption/text overlay for that scene (max 6 words), or "" if none
- "visual_direction": one sentence describing what the camera should show
- "veo_prompt": a ready-to-paste prompt for an AI video generator (like Google's Veo) that
  would produce this exact shot - vertical 9:16, realistic phone-selfie UGC style, natural
  lighting, describe the person/action/setting in detail, mention "no on-screen text/no
  captions" so it doesn't burn in its own captions

Structure guidance for a ${duration}s ad:
1. Hook (first scene): avatar_hook, pattern-interrupt line or bold claim/question
2. Problem/relatable moment (avatar_hook or product_demo)
3. Product demo / "here's how it works" (product_demo, using the real uploaded product)
4. Benefit / social proof (avatar_hook)
5. Call to action (avatar_hook), e.g. "link in bio" / "shop now"

Return ONLY this JSON shape, no markdown fences:
{
  "title": "short internal title for this ad",
  "total_duration": ${duration},
  "scenes": [
    { "start": 0, "end": 6, "shot": "avatar_hook", "voiceover": "...", "on_screen_text": "...", "visual_direction": "...", "veo_prompt": "..." }
  ],
  "full_voiceover": "the full voiceover script as one block of text, scene breaks as line breaks",
  "caption_suggestion": "a short social media caption with 3-5 relevant hashtags for this ad"
}`;
}

router.post("/generate", async (req, res) => {
  try {
    const { productName, description, audience, tone, duration, platform } = req.body || {};
    const dur = Number(duration) || 30;
    if (![20, 24, 30].includes(dur)) {
      return res.status(400).json({ error: "duration must be 20, 24, or 30 seconds" });
    }

    if (!process.env.GEMINI_API_KEY) {
      return res.json({
        preview: true,
        note: "GEMINI_API_KEY is not set on the server, so here is a placeholder script. It's free - see .env.example for how to get one from Google in under a minute.",
        script: placeholderScript(productName, dur),
      });
    }

    const resp = await fetch(GEMINI_URL(process.env.GEMINI_API_KEY), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
        contents: [{ role: "user", parts: [{ text: buildUserPrompt({ productName, description, audience, tone, duration: dur, platform }) }] }],
        generationConfig: { temperature: 0.9, responseMimeType: "application/json" },
      }),
    });

    if (!resp.ok) {
      const errText = await resp.text();
      return res.status(502).json({ error: `Gemini API error (${resp.status}): ${errText.slice(0, 500)}` });
    }

    const data = await resp.json();
    const text = data?.candidates?.[0]?.content?.parts?.map((p) => p.text).join("\n")?.trim();
    if (!text) return res.status(502).json({ error: "Gemini returned no content", raw: data });

    const jsonText = text.replace(/^```json\s*|\s*```$/g, "").trim();
    let script;
    try {
      script = JSON.parse(jsonText);
    } catch (e) {
      return res.status(502).json({ error: "Gemini returned invalid JSON", raw: text });
    }

    res.json({ preview: false, script });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message || "Script generation failed" });
  }
});

function placeholderScript(productName, dur) {
  const name = productName || "this product";
  const scenes = [
    { start: 0, end: 3, shot: "avatar_hook", voiceover: `Okay wait, I need to talk about ${name}.`, on_screen_text: "wait...", visual_direction: "Close up, surprised expression, talking to camera.", veo_prompt: `Vertical 9:16 selfie-style video of a person looking surprised and excited, talking directly to camera in natural indoor lighting, casual UGC style, no on-screen text.` },
    { start: 3, end: 9, shot: "product_demo", voiceover: `I've been using ${name} for a week and it's actually solved a problem I've had forever.`, on_screen_text: "life changing", visual_direction: "Hands holding and using the exact uploaded product.", veo_prompt: `Vertical 9:16 close-up UGC-style video of hands picking up and demonstrating a product on a clean kitchen counter, natural daylight, realistic phone camera look, no on-screen text.` },
    { start: 9, end: 16, shot: "avatar_hook", voiceover: `Here's what I love: it just works, no complicated setup, and it looks great too.`, on_screen_text: "no cap", visual_direction: "Talking to camera, holding product up.", veo_prompt: `Vertical 9:16 selfie-style video of a person smiling and talking to camera while holding a product up near their face, casual bedroom or living room background, natural lighting, no on-screen text.` },
    { start: 16, end: dur, shot: "avatar_hook", voiceover: `Link is right there, go grab yours before it sells out again.`, on_screen_text: "shop now ⬇️", visual_direction: "Pointing down/at link, smiling.", veo_prompt: `Vertical 9:16 selfie-style video of a person smiling, pointing downward toward camera as if pointing at a link, casual UGC style, natural lighting, no on-screen text.` },
  ];
  return {
    title: `${name} - ${dur}s ad`,
    total_duration: dur,
    scenes,
    full_voiceover: scenes.map((s) => s.voiceover).join("\n"),
    caption_suggestion: `${name} lived up to the hype 😱 #tiktokmademebuyit #musthave #smallbusiness`,
  };
}

module.exports = router;
