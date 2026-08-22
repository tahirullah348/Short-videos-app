const { spawn } = require("child_process");
const path = require("path");
const fs = require("fs");
const { synthesizeSpeech, probeDuration } = require("./tts");

// Lower-resolution vertical 9:16 output - still fully valid for TikTok /
// Reels / Facebook, but much lighter to encode on a free-tier host with
// limited RAM/CPU (e.g. Render's free plan: 512MB RAM, 0.1 CPU).
const W = 720;
const H = 1280;

// Cheap, low-memory encode settings for constrained hosts.
const ENCODE_FLAGS = ["-threads", "1", "-preset", "ultrafast", "-crf", "28"];

// A font that actually renders Urdu/Arabic script (ffmpeg's default font
// does not, and would silently draw empty boxes instead of your captions).
// Installed via the Dockerfile's `fonts-noto-core` package.
const URDU_FONT = "/usr/share/fonts/truetype/noto/NotoNaskhArabic-Bold.ttf";
const FALLBACK_FONT = fs.existsSync(URDU_FONT) ? URDU_FONT : null;

function run(args) {
  return new Promise((resolve, reject) => {
    const proc = spawn("ffmpeg", ["-y", ...args]);
    let stderr = "";
    proc.stderr.on("data", (d) => (stderr += d.toString()));
    proc.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg exited with code ${code}\n${stderr.slice(-2000)}`));
    });
  });
}

function hasAudioStream(filePath) {
  return new Promise((resolve) => {
    const proc = spawn("ffprobe", [
      "-v", "error",
      "-select_streams", "a",
      "-show_entries", "stream=index",
      "-of", "csv=p=0",
      filePath,
    ]);
    let out = "";
    proc.stdout.on("data", (d) => (out += d.toString()));
    proc.on("close", (code) => resolve(code === 0 && out.trim().length > 0));
    proc.on("error", () => resolve(false));
  });
}

function escapeDrawtext(str = "") {
  return str.replace(/\\/g, "\\\\").replace(/:/g, "\\:").replace(/'/g, "\u2019");
}

// "Best fit, high quality" product framing: instead of harshly cropping a
// photo to fill 9:16 (which can cut off parts of the product), show the
// FULL photo centered and letterboxed over a softly blurred, scaled-up
// copy of the same image as the background - no black bars, nothing cut
// off. `zoomFrames` adds a gentle Ken Burns zoom for photo scenes; pass
// null for real video clips (which already have their own motion).
function containBlurGraph(zoomFrames) {
  const base =
    `[0:v]split=2[bg0][fg0];` +
    `[bg0]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},gblur=sigma=18[bg];` +
    `[fg0]scale=${W}:${H}:force_original_aspect_ratio=decrease[fg];` +
    `[bg][fg]overlay=(W-w)/2:(H-h)/2`;
  if (zoomFrames) {
    return `${base},zoompan=z='min(zoom+0.0012,1.12)':d=${zoomFrames}:s=${W}x${H}:fps=20,setsar=1[outv]`;
  }
  return `${base},fps=20,setsar=1[outv]`;
}

// Build one scene's clip and report back its ACTUAL duration - which may
// differ from the script's guessed timing once real narration audio is
// measured, so captions can be re-timed against reality afterwards.
async function buildSceneClip({ scene, uploadedPath, uploadedIsVideo, fallbackImagePath, language, gender, index, tmpDir }) {
  const outPath = path.join(tmpDir, `_scene_${index}.mp4`);
  const scriptedDuration = Math.max(0.5, scene.end - scene.start);

  // Case 1: a real generated clip (e.g. from Google Flow) - keep its full
  // natural length and its own baked-in voice, just reframe it to 9:16.
  // Every scene clip must end up with an audio stream (even a silent one),
  // so a video with no audio track of its own gets one added here -
  // otherwise concatenating it with narrated scenes later breaks the audio.
  if (uploadedPath && uploadedIsVideo) {
    const naturalDuration = (await probeDuration(uploadedPath)) || scriptedDuration;
    const hasAudio = await hasAudioStream(uploadedPath);
    const audioInputArgs = hasAudio ? [] : ["-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo"];
    const audioMap = hasAudio ? "0:a" : "1:a";

    await run([
      "-i", uploadedPath,
      ...audioInputArgs,
      "-filter_complex", containBlurGraph(null),
      "-map", "[outv]",
      "-map", audioMap,
      "-af", "apad",
      "-t", naturalDuration.toFixed(3),
      ...ENCODE_FLAGS,
      "-c:v", "libx264",
      "-pix_fmt", "yuv420p",
      "-c:a", "aac", "-ar", "44100", "-ac", "2",
      outPath,
    ]);
    return { path: outPath, duration: naturalDuration };
  }

  // Case 2: a photo scene (either a photo you picked specifically for this
  // scene, or the automatically-assigned product photo) - Ken Burns motion
  // plus synthesized narration in your chosen language.
  const imagePath = uploadedPath && !uploadedIsVideo ? uploadedPath : fallbackImagePath;
  const ttsPath = path.join(tmpDir, `_tts_${index}.wav`);
  const ttsDuration = await synthesizeSpeech(scene.voiceover, { language, gender, outPath: ttsPath });
  // Never cut narration short - if the real speech runs longer than the
  // script guessed, give the scene the extra time it needs (+0.4s buffer).
  const finalDuration = ttsDuration ? Math.max(scriptedDuration, ttsDuration + 0.4) : scriptedDuration;
  const zoomFrames = Math.max(1, Math.round(finalDuration * 20));

  const audioInputArgs = ttsDuration
    ? ["-i", ttsPath]
    : ["-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo"];

  await run([
    "-loop", "1",
    "-i", imagePath,
    ...audioInputArgs,
    "-filter_complex", containBlurGraph(zoomFrames),
    "-map", "[outv]",
    "-map", "1:a",
    "-af", "apad",
    "-t", finalDuration.toFixed(3),
    ...ENCODE_FLAGS,
    "-c:v", "libx264",
    "-pix_fmt", "yuv420p",
    "-c:a", "aac", "-ar", "44100", "-ac", "2",
    outPath,
  ]);

  fs.rm(ttsPath, { force: true }, () => {});
  return { path: outPath, duration: finalDuration };
}

// Assemble the full ad: build each scene's clip (real clip or photo+
// narration fallback), stitch them together in order, burn in per-scene
// captions at their REAL timing (not the script's original guess, since
// narration length can shift things), and report the true final duration.
async function assembleVideo({ scenes, sceneSources, language = "ur", gender = "female", outPath, tmpDir }) {
  const built = [];
  for (let i = 0; i < scenes.length; i++) {
    const src = sceneSources[i] || {};
    const clip = await buildSceneClip({
      scene: scenes[i],
      uploadedPath: src.uploadedPath || null,
      uploadedIsVideo: !!src.uploadedIsVideo,
      fallbackImagePath: src.fallbackImagePath,
      language,
      gender,
      index: i,
      tmpDir,
    });
    built.push(clip);
  }

  // Re-time captions against the clips' real, as-built durations.
  let cum = 0;
  const timed = scenes.map((s, i) => {
    const start = cum;
    const end = cum + built[i].duration;
    cum = end;
    return { ...s, actualStart: start, actualEnd: end };
  });
  const finalDurationSeconds = cum;

  const listFile = path.join(tmpDir, "_concat_list.txt");
  fs.writeFileSync(listFile, built.map((c) => `file '${c.path}'`).join("\n"));
  const rawConcat = path.join(tmpDir, "_raw_concat.mp4");
  await run(["-f", "concat", "-safe", "0", "-i", listFile, "-c", "copy", rawConcat]);

  const drawtextFilters = timed
    .filter((s) => s.on_screen_text)
    .map((s) => {
      const text = escapeDrawtext(s.on_screen_text);
      const fontfile = FALLBACK_FONT ? `fontfile=${FALLBACK_FONT}:` : "";
      return (
        `drawtext=${fontfile}text='${text}':fontcolor=white:fontsize=56:borderw=4:bordercolor=black:` +
        `x=(w-text_w)/2:y=h*0.78:enable='between(t,${s.actualStart.toFixed(3)},${s.actualEnd.toFixed(3)})'`
      );
    });

  const args = ["-i", rawConcat];
  if (drawtextFilters.length) args.push("-vf", drawtextFilters.join(","));
  args.push(...ENCODE_FLAGS, "-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "copy", outPath);
  await run(args);

  for (const p of [...built.map((c) => c.path), listFile, rawConcat]) {
    fs.rm(p, { force: true }, () => {});
  }

  return { finalDurationSeconds };
}

module.exports = { assembleVideo, W, H };
