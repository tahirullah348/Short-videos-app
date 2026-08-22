const { spawn } = require("child_process");
const path = require("path");
const fs = require("fs");

// Lower-resolution vertical 9:16 output - still fully valid for TikTok /
// Reels / Facebook, but much lighter to encode on a free-tier host with
// limited RAM/CPU (e.g. Render's free plan: 512MB RAM, 0.1 CPU).
const W = 720;
const H = 1280;

// Cheap, low-memory encode settings for constrained hosts.
const ENCODE_FLAGS = ["-threads", "1", "-preset", "ultrafast", "-crf", "28"];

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

function escapeDrawtext(str = "") {
  return str.replace(/\\/g, "\\\\").replace(/:/g, "\\:").replace(/'/g, "\u2019");
}

// Build one scene's clip: if the user supplied a real generated clip
// (e.g. downloaded from Google Vids / Veo), crop it to 9:16 and trim it to
// the scene's exact length. Otherwise, animate one of the product photos
// with a gentle Ken-Burns zoom for the scene's exact length - so the app
// always produces a complete video even with zero manual video-gen steps.
async function buildSceneClip({ scene, userClipPath, fallbackImagePath, outPath }) {
  const duration = Math.max(0.5, scene.end - scene.start);

  if (userClipPath) {
    await run([
      "-i", userClipPath,
      "-t", duration.toFixed(3),
      "-vf", `scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},setsar=1,fps=20`,
      "-an",
      ...ENCODE_FLAGS,
      "-c:v", "libx264",
      "-pix_fmt", "yuv420p",
      outPath,
    ]);
    return;
  }

  const zoomFrames = Math.max(1, Math.round(duration * 20));
  await run([
    "-loop", "1",
    "-i", fallbackImagePath,
    "-t", duration.toFixed(3),
    "-vf",
    `scale=${W * 1.15}:${H * 1.15}:force_original_aspect_ratio=increase,crop=${W * 1.15}:${H * 1.15},` +
      `zoompan=z='min(zoom+0.0015,1.15)':d=${zoomFrames}:s=${W}x${H}:fps=20,setsar=1`,
    ...ENCODE_FLAGS,
    "-c:v", "libx264",
    "-pix_fmt", "yuv420p",
    outPath,
  ]);
}

// Assemble the full ad: build each scene's clip (real or fallback), stitch
// them together in order, burn in per-scene captions at the right offsets,
// and hard-trim to the exact requested total duration.
async function assembleVideo({ scenes, sceneSources, outPath, tmpDir }) {
  const clipPaths = [];
  for (let i = 0; i < scenes.length; i++) {
    const clipOut = path.join(tmpDir, `_scene_${i}.mp4`);
    const src = sceneSources[i] || {};
    await buildSceneClip({
      scene: scenes[i],
      userClipPath: src.userClipPath || null,
      fallbackImagePath: src.fallbackImagePath,
      outPath: clipOut,
    });
    clipPaths.push(clipOut);
  }

  const listFile = path.join(tmpDir, "_concat_list.txt");
  fs.writeFileSync(listFile, clipPaths.map((p) => `file '${p}'`).join("\n"));
  const rawConcat = path.join(tmpDir, "_raw_concat.mp4");
  await run(["-f", "concat", "-safe", "0", "-i", listFile, "-c", "copy", rawConcat]);

  const drawtextFilters = scenes
    .filter((s) => s.on_screen_text)
    .map((s) => {
      const text = escapeDrawtext(s.on_screen_text.toUpperCase());
      return (
        `drawtext=text='${text}':fontcolor=white:fontsize=64:borderw=4:bordercolor=black:` +
        `x=(w-text_w)/2:y=h*0.78:enable='between(t,${s.start},${s.end})'`
      );
    });

  const totalDuration = scenes.at(-1).end;
  const padFilter = `tpad=stop_mode=clone:stop_duration=2`;
  const vf = [...drawtextFilters, padFilter].join(",");

  await run([
    "-i", rawConcat,
    "-vf", vf,
    "-t", String(totalDuration),
    ...ENCODE_FLAGS,
    "-c:v", "libx264",
    "-pix_fmt", "yuv420p",
    outPath,
  ]);

  for (const p of [...clipPaths, listFile, rawConcat]) {
    fs.rm(p, { force: true }, () => {});
  }
}

module.exports = { assembleVideo, W, H };
