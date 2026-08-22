// Free Urdu (and other language) narration, no API key, no card.
//
// This uses the same free backend as Microsoft Edge's built-in "Read Aloud"
// feature, via the community "msedge-tts" package - not an official public
// API, so Microsoft can change it without notice. If it ever breaks, every
// caller here is wrapped so the app falls back to a silent clip (still with
// burned-in captions) instead of crashing - see ffmpegAssemble.js.
const { MsEdgeTTS, OUTPUT_FORMAT } = require("msedge-tts");
const { spawn } = require("child_process");

const VOICES = {
  ur: { label: "Urdu", female: "ur-PK-UzmaNeural", male: "ur-PK-AsadNeural" },
  en: { label: "English", female: "en-US-AvaNeural", male: "en-US-AndrewNeural" },
};

function resolveVoice(language = "ur", gender = "female") {
  const lang = VOICES[language] ? language : "ur";
  return VOICES[lang][gender] || VOICES[lang].female;
}

// Synthesize `text` to audio at outPath. Returns the audio duration in
// seconds (via ffprobe) on success, or null if every option failed (the
// caller then falls back to a silent clip with burned-in captions only).
//
// Two tiers, best quality first:
//   1. Microsoft Edge's free neural voices (natural-sounding, but this is a
//      reverse-engineered free service with no guarantees - cloud-hosted
//      servers are sometimes blocked/rate-limited by Microsoft even with
//      correct headers, so this can simply fail depending on where you
//      deploy).
//   2. eSpeak-NG (offline, always works, no network needed at all) - more
//      robotic-sounding, but 100% reliable, so narration is never silently
//      dropped just because the free cloud voice was unreachable that day.
async function synthesizeSpeech(text, { language = "ur", gender = "female", outPath }) {
  if (!text || !text.trim()) return null;

  const edgeResult = await trySynthesizeEdge(text, { language, gender, outPath });
  if (edgeResult) return edgeResult;

  console.error("Edge TTS unavailable, falling back to offline eSpeak-NG voice.");
  return trySynthesizeEspeak(text, { language, outPath });
}

async function trySynthesizeEdge(text, { language, gender, outPath }) {
  try {
    const tts = new MsEdgeTTS();
    await tts.setMetadata(resolveVoice(language, gender), OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
    const outDir = require("path").dirname(outPath);
    const { audioFilePath } = await tts.toFile(outDir, text);
    if (audioFilePath !== outPath) {
      require("fs").renameSync(audioFilePath, outPath);
    }
    return await probeDuration(outPath);
  } catch (err) {
    console.error("Edge TTS failed:", err.message);
    return null;
  }
}

function trySynthesizeEspeak(text, { language, outPath }) {
  return new Promise((resolve) => {
    const espeakLang = language === "en" ? "en-us" : "ur";
    // -s (words/min) slowed slightly from eSpeak's fast default for clarity.
    const proc = spawn("espeak-ng", ["-v", espeakLang, "-s", "150", "-w", outPath, text]);
    proc.on("close", async (code) => {
      if (code !== 0) return resolve(null);
      resolve(await probeDuration(outPath));
    });
    proc.on("error", () => resolve(null));
  });
}

function probeDuration(filePath) {
  return new Promise((resolve) => {
    const proc = spawn("ffprobe", [
      "-v", "error",
      "-show_entries", "format=duration",
      "-of", "default=noprint_wrappers=1:nokey=1",
      filePath,
    ]);
    let out = "";
    proc.stdout.on("data", (d) => (out += d.toString()));
    proc.on("close", (code) => {
      const val = parseFloat(out.trim());
      resolve(code === 0 && !Number.isNaN(val) ? val : null);
    });
    proc.on("error", () => resolve(null));
  });
}

module.exports = { synthesizeSpeech, resolveVoice, probeDuration, VOICES };
