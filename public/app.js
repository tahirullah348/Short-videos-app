let currentScript = null;
let uploadedFiles = [];
let sceneClipFiles = {}; // { sceneIndex: File }

const $ = (id) => document.getElementById(id);

function showPanel(n) {
  document.querySelectorAll(".panel").forEach((p) => p.classList.remove("active"));
  $(`panel-${n}`).classList.add("active");
  document.querySelectorAll(".step-dot").forEach((d) => {
    d.classList.toggle("active", Number(d.dataset.step) <= n);
  });
}

$("photos").addEventListener("change", (e) => {
  uploadedFiles = Array.from(e.target.files).slice(0, 8);
  const grid = $("photoPreview");
  grid.innerHTML = "";
  uploadedFiles.forEach((f) => {
    const img = document.createElement("img");
    img.src = URL.createObjectURL(f);
    grid.appendChild(img);
  });
});

function currentFormValues() {
  return {
    productName: $("productName").value.trim(),
    description: $("description").value.trim(),
    audience: $("audience").value.trim(),
    tone: $("tone").value,
    duration: $("duration").value,
    platform: $("platform").value,
    language: $("language").value,
  };
}

async function generateScript() {
  if (!uploadedFiles.length) {
    alert("Please upload at least one product photo first.");
    return false;
  }
  const btn = $("toStep2");
  btn.disabled = true;
  btn.textContent = "Writing script...";
  try {
    const resp = await fetch("/api/script/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(currentFormValues()),
    });
    const data = await resp.json();
    if (!resp.ok) throw new Error(data.error || "Script generation failed");

    currentScript = data.script;
    sceneClipFiles = {};
    const note = $("scriptNote");
    if (data.preview) {
      note.style.display = "block";
      note.textContent = data.note;
    } else {
      note.style.display = "none";
    }
    renderScenes(currentScript);
    $("captionSuggestion").value = currentScript.caption_suggestion || "";
    return true;
  } catch (err) {
    alert(err.message);
    return false;
  } finally {
    btn.disabled = false;
    btn.textContent = "Write my script →";
  }
}

function renderScenes(script) {
  const wrap = $("scenesEditor");
  wrap.innerHTML = "";
  script.scenes.forEach((scene, i) => {
    const isPerson = scene.shot === "avatar_hook";
    const card = document.createElement("div");
    card.className = "scene-card";
    card.innerHTML = `
      <div class="meta">
        <span>${scene.start}s–${scene.end}s · ${isPerson ? "🗣️ Real person (Google Flow)" : "🖼️ Product photo only"}</span>
      </div>
      <textarea data-i="${i}" data-field="voiceover" dir="auto">${scene.voiceover || ""}</textarea>
      <input type="text" data-i="${i}" data-field="on_screen_text" placeholder="On-screen text" dir="auto" value="${(scene.on_screen_text || "").replace(/"/g, "&quot;")}" />

      ${
        isPerson
          ? `
      <details class="veo-box">
        <summary>🎬 Add your Google Flow clip for this scene (optional, +1 min)</summary>
        <p class="hint">Copy this prompt into <a href="https://labs.google/fx/tools/flow" target="_blank" rel="noopener">Google Flow</a>, generate your 8s clip, download it, then upload it below. Skip this and the scene will use a narrated product photo instead.</p>
        <textarea class="veo-prompt" readonly dir="auto">${(scene.veo_prompt || "").replace(/</g, "&lt;")}</textarea>
        <div class="veo-actions">
          <button type="button" class="ghost small copy-btn" data-i="${i}">📋 Copy prompt</button>
          <a class="ghost small" href="https://labs.google/fx/tools/flow" target="_blank" rel="noopener">Open Google Flow ↗</a>
        </div>
        <label class="field">
          <span>Upload your Flow clip for this scene</span>
          <input type="file" class="scene-clip-input" data-i="${i}" accept="video/*,image/*" />
        </label>
        <div class="clip-status" data-i="${i}"></div>
      </details>`
          : `
      <details class="veo-box">
        <summary>🖼️ Use a specific photo for this scene? (optional)</summary>
        <p class="hint">By default this scene automatically uses one of your uploaded product photos, narrated in your chosen voice. Pick a specific one here if you want a particular photo in this exact spot.</p>
        <label class="field">
          <span>Choose a photo for this scene</span>
          <input type="file" class="scene-clip-input" data-i="${i}" accept="image/*" />
        </label>
        <div class="clip-status" data-i="${i}"></div>
      </details>`
      }
    `;
    wrap.appendChild(card);
  });

  wrap.querySelectorAll("textarea[data-field], input[data-field]").forEach((el) => {
    el.addEventListener("input", (e) => {
      const i = Number(e.target.dataset.i);
      const field = e.target.dataset.field;
      currentScript.scenes[i][field] = e.target.value;
    });
  });

  wrap.querySelectorAll(".copy-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const i = Number(btn.dataset.i);
      try {
        await navigator.clipboard.writeText(currentScript.scenes[i].veo_prompt || "");
        btn.textContent = "✅ Copied";
        setTimeout(() => (btn.textContent = "📋 Copy prompt"), 1500);
      } catch {
        alert("Could not copy automatically - select and copy the text manually.");
      }
    });
  });

  wrap.querySelectorAll(".scene-clip-input").forEach((input) => {
    input.addEventListener("change", (e) => {
      const i = Number(e.target.dataset.i);
      const statusEl = wrap.querySelector(`.clip-status[data-i="${i}"]`);
      if (e.target.files[0]) {
        sceneClipFiles[i] = e.target.files[0];
        statusEl.textContent = `✅ ${e.target.files[0].name} will be used for this scene`;
      } else {
        delete sceneClipFiles[i];
        statusEl.textContent = "";
      }
    });
  });
}

$("toStep2").addEventListener("click", async () => {
  if (await generateScript()) showPanel(2);
});

$("backTo1").addEventListener("click", () => showPanel(1));

$("regenerate").addEventListener("click", async () => {
  await generateScript();
});

$("toStep3").addEventListener("click", async () => {
  currentScript.caption_suggestion = $("captionSuggestion").value;
  showPanel(3);
  $("progressFill").style.width = "5%";
  $("progressMsg").textContent = "Uploading...";

  const form = new FormData();
  uploadedFiles.forEach((f) => form.append("photos", f));
  form.append("script", JSON.stringify(currentScript));
  form.append("duration", $("duration").value);
  form.append("language", $("language").value);
  form.append("gender", $("gender").value);
  Object.entries(sceneClipFiles).forEach(([i, file]) => {
    form.append(`sceneClip_${i}`, file);
  });

  try {
    const startResp = await fetch("/api/video/start", { method: "POST", body: form });
    const startData = await startResp.json();
    if (!startResp.ok) throw new Error(startData.error || "Could not start video generation");

    pollJob(startData.jobId);
  } catch (err) {
    $("progressMsg").textContent = `❌ ${err.message}`;
  }
});

function pollJob(jobId) {
  const iv = setInterval(async () => {
    try {
      const resp = await fetch(`/api/video/status/${jobId}`);
      const job = await resp.json();
      if (!resp.ok) throw new Error(job.error || "Job lookup failed");

      $("progressFill").style.width = `${job.progress || 0}%`;
      $("progressMsg").textContent = job.message || job.status;

      if (job.status === "done") {
        clearInterval(iv);
        const note = $("modeNote");
        const requested = Number($("duration").value);
        const actual = job.finalDurationSeconds ? Math.round(job.finalDurationSeconds * 10) / 10 : null;
        const durationNote =
          actual && Math.abs(actual - requested) >= 1
            ? ` Final length: ${actual}s (extended slightly so the narration wasn't cut off).`
            : "";
        note.style.display = "block";
        note.textContent = job.realClipCount
          ? `This video uses ${job.realClipCount} of your Google Flow clip(s) plus narrated product photos for the rest.${durationNote}`
          : `This video uses narrated product photos throughout - add your Flow clips on Step 2 for real people in the opening/closing.${durationNote}`;
        const url = `/api/video/result/${jobId}`;
        $("resultVideo").src = url;
        $("downloadBtn").href = url;
        showPanel(4);
      } else if (job.status === "error") {
        clearInterval(iv);
        $("progressMsg").textContent = `❌ ${job.error}`;
      }
    } catch (err) {
      clearInterval(iv);
      $("progressMsg").textContent = `❌ ${err.message}`;
    }
  }, 2000);
}

$("startOver").addEventListener("click", () => {
  uploadedFiles = [];
  currentScript = null;
  sceneClipFiles = {};
  $("photoPreview").innerHTML = "";
  $("photos").value = "";
  showPanel(1);
});
