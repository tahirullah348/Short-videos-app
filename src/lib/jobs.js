// Simple in-memory job store. Good enough for a single-instance app.
// Swap for Redis/SQLite if you need multiple server instances.

const jobs = new Map();

function createJob(initial = {}) {
  const id = `job_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  const job = {
    id,
    status: "queued", // queued -> writing_clips -> assembling -> done -> error
    progress: 0,
    message: "Queued",
    error: null,
    resultPath: null,
    createdAt: Date.now(),
    ...initial,
  };
  jobs.set(id, job);
  return job;
}

function getJob(id) {
  return jobs.get(id) || null;
}

function updateJob(id, patch) {
  const job = jobs.get(id);
  if (!job) return null;
  Object.assign(job, patch);
  jobs.set(id, job);
  return job;
}

// Clean up finished jobs after 2 hours so memory doesn't grow forever.
setInterval(() => {
  const cutoff = Date.now() - 2 * 60 * 60 * 1000;
  for (const [id, job] of jobs.entries()) {
    if (job.createdAt < cutoff) jobs.delete(id);
  }
}, 30 * 60 * 1000).unref();

module.exports = { createJob, getJob, updateJob };
