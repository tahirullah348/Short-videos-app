const express = require("express");
const multer = require("multer");
const path = require("path");
const fs = require("fs");
const { nanoid } = require("nanoid");

const { createJob, getJob, updateJob } = require("../lib/jobs");
const { assembleVideo } = require("../lib/ffmpegAssemble");

const router = express.Router();

const uploadDir = path.join(__dirname, "..", "..", "uploads");
const outputDir = path.join(__dirname, "..", "..", "output");
fs.mkdirSync(uploadDir, { recursive: true });
fs.mkdirSync(outputDir, { recursive: true });

const upload = multer({
  storage: multer.diskStorage({
    destination: (_req, _file, cb) => cb(null, uploadDir),
    filename: (_req, file, cb) => cb(null, `${nanoid(8)}${path.extname(file.originalname) || ""}`),
  }),
  limits: { fileSize: 60 * 1024 * 1024, files: 20 },
});

// "photos" = product photos (1-8, used automatically for the middle
//   photo-showcase scene(s), and as a fallback for any other scene).
// "sceneClip_<i>" = an optional upload for scene i - either a real video
//   clip (e.g. an 8s Google Flow generation) or a specific photo you want
//   used for that exact scene instead of the auto-assigned one. The app
//   tells these apart by file type, not by field name, so any format works.
router.post(
  "/start",
  upload.fields([
    { name: "photos", maxCount: 8 },
    ...Array.from({ length: 12 }, (_, i) => ({ name: `sceneClip_${i}`, maxCount: 1 })),
  ]),
  async (req, res) => {
    try {
      const photos = (req.files?.photos || []).map((f) => f.path);
      const script = JSON.parse(req.body.script || "{}");
      const duration = Number(req.body.duration) || script.total_duration || 30;
      const language = ["ur", "en"].includes(req.body.language) ? req.body.language : "ur";
      const gender = req.body.gender === "male" ? "male" : "female";

      if (!photos.length) return res.status(400).json({ error: "Upload at least one product photo" });
      if (!script.scenes || !script.scenes.length) return res.status(400).json({ error: "A script is required" });

      const sceneUploads = {};
      for (const [field, files] of Object.entries(req.files || {})) {
        const match = field.match(/^sceneClip_(\d+)$/);
        if (match && files?.[0]) {
          sceneUploads[Number(match[1])] = {
            path: files[0].path,
            isVideo: (files[0].mimetype || "").startsWith("video/"),
          };
        }
      }

      const job = createJob({ status: "queued", message: "Starting...", photos, sceneUploads, script, duration, language, gender });
      res.json({ jobId: job.id });

      runJob(job.id).catch((err) => {
        console.error("Job failed:", err);
        updateJob(job.id, { status: "error", error: err.message, message: "Failed" });
      });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: err.message || "Could not start video job" });
    }
  }
);

router.get("/status/:id", (req, res) => {
  const job = getJob(req.params.id);
  if (!job) return res.status(404).json({ error: "Job not found" });
  const { photos, sceneUploads, ...safe } = job;
  res.json(safe);
});

router.get("/result/:id", (req, res) => {
  const job = getJob(req.params.id);
  if (!job || job.status !== "done" || !job.resultPath) {
    return res.status(404).json({ error: "Video not ready" });
  }
  res.download(job.resultPath, "ad-video.mp4");
});

async function runJob(jobId) {
  const job = getJob(jobId);
  const outPath = path.join(outputDir, `${jobId}.mp4`);

  const usedRealClips = Object.values(job.sceneUploads || {}).filter((u) => u.isVideo).length;
  updateJob(jobId, {
    status: "assembling",
    progress: 15,
    message: usedRealClips
      ? `Assembling your ad (${usedRealClips} real clip${usedRealClips > 1 ? "s" : ""} + narrated photos for the rest)...`
      : "Writing narration and assembling your ad from your photos...",
  });

  const sceneSources = job.script.scenes.map((_, i) => {
    const upload = job.sceneUploads?.[i];
    return {
      uploadedPath: upload?.path || null,
      uploadedIsVideo: !!upload?.isVideo,
      fallbackImagePath: job.photos[i % job.photos.length],
    };
  });

  const { finalDurationSeconds } = await assembleVideo({
    scenes: job.script.scenes,
    sceneSources,
    language: job.language,
    gender: job.gender,
    outPath,
    tmpDir: uploadDir,
  });

  for (const p of [...job.photos, ...Object.values(job.sceneUploads || {}).map((u) => u.path)]) {
    fs.rm(p, { force: true }, () => {});
  }

  updateJob(jobId, {
    status: "done",
    progress: 100,
    message: "Done",
    resultPath: outPath,
    realClipCount: usedRealClips,
    finalDurationSeconds,
  });
}

module.exports = router;
