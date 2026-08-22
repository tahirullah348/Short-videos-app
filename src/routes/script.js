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

const LANGUAGE_NAMES = { ur: "Urdu (native Urdu script, not Roman Urdu)", en: "English" };

function buildUserPrompt({ productName, description, audience, tone, duration, platform, language }) {
  const langName = LANGUAGE_NAMES[language] || LANGUAGE_NAMES.ur;

  return `Write a ${duration}-second vertical (9:16) ad script for this product, structured
in exactly THREE parts:

1. OPENING scene (0-8 seconds, max): a real person talking to camera - a hook line.
2. MIDDLE scene(s): the product's own photos shown beautifully - NO people, no hands, no one
   "using" the product (AI video tools cannot keep a product's exact appearance consistent,
   so this ad only ever shows the seller's real, actual product photos here, never an
   AI-generated person interacting with it). This part can be as long as needed to fill the
   remaining time.
3. CLOSING scene (last 8 seconds, max): a real person talking to camera - benefit + call to
   action.

The OPENING and CLOSING scenes will be generated separately by the seller using Google Flow
(an AI video tool that makes an 8-second clip of a realistic person speaking) - so those two
scenes' dialogue must fit naturally into an 8-second clip (roughly 15-20 words).

Product name: ${productName || "(untitled product)"}
Product description / notes from the seller: ${description || "(none provided)"}
Target audience: ${audience || "general online shoppers"}
Tone: ${tone || "casual, upbeat, authentic - like a real customer, not an ad"}
Primary platform: ${platform || "TikTok/Instagram Reels/Facebook"}
Spoken/voiceover language: ${langName}. Write "voiceover" and "on_screen_text" in this
language. Keep "visual_direction" and "veo_prompt" in English (they're instructions for the
video tool), but put the actual spoken line for Flow inside the veo_prompt in quotes, in
${langName}.

Total duration must sum to exactly ${duration} seconds across all scenes.

Each scene needs:
- start/end timestamps (seconds)
- "shot": "avatar_hook" for the opening/closing person scenes, "product_demo" for the
  middle photo-showcase scene(s)
- "voiceover": the exact words to be spoken during that scene, in ${langName}
- "on_screen_text": a short caption/text overlay for that scene (max 6 words), in
  ${langName}, or "" if none
- "visual_direction": one sentence describing what the camera should show (English)
- "veo_prompt": for avatar_hook scenes only, a ready-to-paste prompt for Google Flow -
  vertical 9:16, realistic phone-selfie UGC style, natural lighting, describe the person and
  setting, and include the spoken line in quotes in ${langName}. For product_demo scenes,
  set this to "" (empty) since no AI video is generated for them.

Return ONLY this JSON shape, no markdown fences:
{
  "title": "short internal title for this ad",
  "total_duration": ${duration},
  "scenes": [
    { "start": 0, "end": 8, "shot": "avatar_hook", "voiceover": "...", "on_screen_text": "...", "visual_direction": "...", "veo_prompt": "..." },
    { "start": 8, "end": ${duration - 8}, "shot": "product_demo", "voiceover": "...", "on_screen_text": "...", "visual_direction": "...", "veo_prompt": "" },
    { "start": ${duration - 8}, "end": ${duration}, "shot": "avatar_hook", "voiceover": "...", "on_screen_text": "...", "visual_direction": "...", "veo_prompt": "..." }
  ],
  "full_voiceover": "the full voiceover script as one block of text, scene breaks as line breaks, in ${langName}",
  "caption_suggestion": "a short social media caption with 3-5 relevant hashtags for this ad, in ${langName}"
}`;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The free Gemini tier occasionally returns 503 "model overloaded" during
// busy periods - it's transient, so retry a couple of times with a short
// backoff before giving up and surfacing an error to the user.
async function callGeminiWithRetry(url, body, attempts = 3) {
  let lastErrText = "";
  for (let i = 0; i < attempts; i++) {
    const resp = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (resp.ok) return resp;
    lastErrText = await resp.text();
    const retryable = resp.status === 503 || resp.status === 429 || resp.status === 500;
    if (!retryable || i === attempts - 1) {
      const err = new Error(`Gemini API error (${resp.status}): ${lastErrText.slice(0, 500)}`);
      err.status = resp.status;
      throw err;
    }
    await sleep(1500 * (i + 1)); // 1.5s, then 3s
  }
}

router.post("/generate", async (req, res) => {
  try {
    const { productName, description, audience, tone, duration, platform, language } = req.body || {};
    const dur = Number(duration) || 30;
    const lang = ["ur", "en"].includes(language) ? language : "ur";
    if (![20, 24, 30].includes(dur)) {
      return res.status(400).json({ error: "duration must be 20, 24, or 30 seconds" });
    }

    if (!process.env.GEMINI_API_KEY) {
      return res.json({
        preview: true,
        note: "GEMINI_API_KEY is not set on the server, so here is a placeholder script. It's free - see .env.example for how to get one from Google in under a minute.",
        script: placeholderScript(productName, dur, lang),
      });
    }

    let resp;
    try {
      resp = await callGeminiWithRetry(GEMINI_URL(process.env.GEMINI_API_KEY), {
        systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
        contents: [{ role: "user", parts: [{ text: buildUserPrompt({ productName, description, audience, tone, duration: dur, platform, language: lang }) }] }],
        generationConfig: { temperature: 0.9, responseMimeType: "application/json" },
      });
    } catch (err) {
      const status = err.status === 503 ? 503 : 502;
      const friendly =
        status === 503
          ? "Gemini's free tier is overloaded right now (this is temporary and on Google's side, not a bug) - please try again in a few seconds."
          : err.message;
      return res.status(status).json({ error: friendly });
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

function placeholderScript(productName, dur, lang = "ur") {
  const name = productName || (lang === "ur" ? "یہ پروڈکٹ" : "this product");
  const mid = dur - 16;

  const copy =
    lang === "ur"
      ? {
          hookVo: `رکیں، یہ ${name} دیکھیں۔`,
          hookText: "رکیں...",
          midVo: `${name} واقعی بہت زبردست ہے، بالکل ویسا ہی جیسا تصویروں میں نظر آتا ہے۔`,
          midText: "زبردست کوالٹی",
          ctaVo: `ابھی نیچے لنک پر جا کر اپنا آرڈر کریں۔`,
          ctaText: "ابھی خریدیں ⬇️",
          caption: `${name} - جتنا سنا اتنا ہی اچھا 😱 #شاپنگ #پاکستان`,
        }
      : {
          hookVo: `Wait, you need to see ${name}.`,
          hookText: "wait...",
          midVo: `${name} really is exactly as good as the photos show.`,
          midText: "so good",
          ctaVo: `Link is right there - go grab yours now.`,
          ctaText: "shop now ⬇️",
          caption: `${name} lived up to the hype 😱 #musthave #smallbusiness`,
        };

  const scenes = [
    {
      start: 0,
      end: 8,
      shot: "avatar_hook",
      voiceover: copy.hookVo,
      on_screen_text: copy.hookText,
      visual_direction: "Close up, surprised/excited expression, talking to camera.",
      veo_prompt: `Vertical 9:16 selfie-style video of a person looking surprised and excited, talking directly to camera in natural indoor lighting, casual UGC style, saying: "${copy.hookVo}". No on-screen text.`,
    },
    {
      start: 8,
      end: 8 + mid,
      shot: "product_demo",
      voiceover: copy.midVo,
      on_screen_text: copy.midText,
      visual_direction: "Clean, well-lit showcase of the product photo itself - no people, no hands, gentle zoom/pan only.",
      veo_prompt: "",
    },
    {
      start: 8 + mid,
      end: dur,
      shot: "avatar_hook",
      voiceover: copy.ctaVo,
      on_screen_text: copy.ctaText,
      visual_direction: "Talking to camera, smiling, pointing toward link.",
      veo_prompt: `Vertical 9:16 selfie-style video of a person smiling and pointing downward as if pointing at a link, casual UGC style, natural lighting, saying: "${copy.ctaVo}". No on-screen text.`,
    },
  ];

  return {
    title: `${name} - ${dur}s ad`,
    total_duration: dur,
    scenes,
    full_voiceover: scenes.map((s) => s.voiceover).join("\n"),
    caption_suggestion: copy.caption,
  };
}

module.exports = router;
