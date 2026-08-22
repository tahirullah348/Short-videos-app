// Thin client for Creatify's API (https://docs.creatify.ai).
// Creatify is used for two things here:
//   1. "lipsyncs" endpoint -> a realistic AI avatar speaking the hook/CTA lines
//   2. "assets" (product video) endpoint -> turns your uploaded product photo
//      into a short studio-quality clip of that exact product
//
// Creatify's API evolves - if an endpoint below 404s, check
// https://docs.creatify.ai/api-reference for the current path/schema and
// update the two request builders below. Everything else in the app
// (script writing, job polling, ffmpeg assembly) does not need to change.

const fetch = require("node-fetch");

const BASE_URL = "https://api.creatify.ai/api";

function authHeaders() {
  return {
    "X-API-ID": process.env.CREATIFY_API_ID || "",
    "X-API-KEY": process.env.CREATIFY_API_KEY,
    "Content-Type": "application/json",
  };
}

function isConfigured() {
  return Boolean(process.env.CREATIFY_API_KEY);
}

// Kick off an AI avatar clip for one line of dialogue.
async function createAvatarClip({ text, avatarId, aspectRatio = "9:16" }) {
  const resp = await fetch(`${BASE_URL}/lipsyncs/`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({
      text,
      creator: avatarId || process.env.CREATIFY_AVATAR_ID || undefined,
      aspect_ratio: aspectRatio,
    }),
  });
  if (!resp.ok) {
    throw new Error(`Creatify avatar request failed (${resp.status}): ${await resp.text()}`);
  }
  return resp.json(); // { id, status, ... }
}

// Kick off a product b-roll clip generated from an uploaded photo.
async function createProductClip({ imageUrl, direction, aspectRatio = "9:16" }) {
  const resp = await fetch(`${BASE_URL}/product_videos/`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({
      product_image_url: imageUrl,
      prompt: direction,
      aspect_ratio: aspectRatio,
    }),
  });
  if (!resp.ok) {
    throw new Error(`Creatify product-clip request failed (${resp.status}): ${await resp.text()}`);
  }
  return resp.json(); // { id, status, ... }
}

async function getStatus(kind, id) {
  const path = kind === "avatar" ? "lipsyncs" : "product_videos";
  const resp = await fetch(`${BASE_URL}/${path}/${id}/`, {
    headers: authHeaders(),
  });
  if (!resp.ok) {
    throw new Error(`Creatify status check failed (${resp.status}): ${await resp.text()}`);
  }
  return resp.json(); // expect { status: "done"|"pending"|"failed", output: "<video url>" }
}

// Poll until a clip is finished or times out.
async function waitForClip(kind, id, { timeoutMs = 6 * 60 * 1000, intervalMs = 5000 } = {}) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const result = await getStatus(kind, id);
    if (result.status === "done" || result.status === "success") return result;
    if (result.status === "failed" || result.status === "error") {
      throw new Error(`Creatify clip ${id} failed: ${result.error || "unknown error"}`);
    }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error(`Creatify clip ${id} timed out after ${timeoutMs}ms`);
}

module.exports = { isConfigured, createAvatarClip, createProductClip, getStatus, waitForClip };
