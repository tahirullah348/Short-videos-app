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
    const card = document.createElement("div");
    card.className = "scene-card";
    card.innerHTML = `
      <div class="meta">
        <span>${scene.start}s–${scene.end}s · ${scene.shot === "product_demo" ? "🎬 Product shot" : "🗣️ Talking to camera"}</span>
      </div>
      <textarea data-i="${i}" data-field="voiceover">${scene.voiceover || ""}</textarea>
      <input type="text" data-i="${i}" data-field="on_screen_text" placeholder="On-screen text" value="${(scene.on_screen_text || "").replace(/"/g, "&quot;")}" />

      <details class="veo-box">
        <summary>🎬 Want a real AI person in this scene? (free, optional, +1 min)</summary>
        <p class="hint">Copy this prompt into <a href="https://vids.new" target="_blank" rel="noopener">Google Vids</a> (free, no card needed), generate an 8s clip, download it, then upload it below. Skip this and the scene will use an animated version of your product photo instead.</p>
        <textarea class="veo-prompt" readonly>${(scene.veo_prompt || "").replace(/</g, "&lt;")}</textarea>
        <div class="veo-actions">
          <button type="button" class="ghost small copy-btn" data-i="${i}">📋 Copy prompt</button>
          <a class="ghost small" href="https://vids.new" target="_blank" rel="noopener">Open Google Vids ↗</a>
        </div>
        <label class="field">
          <span>Upload your downloaded clip for this scene</span>
          <input type="file" class="scene-clip-input" data-i="${i}" accept="video/*" />
        </label>
        <div class="clip-status" data-i="${i}"></div>
      </details>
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
        if (!job.realClipCount) {
          note.style.display = "block";
          note.textContent = "This video uses animated product photos throughout. For a version with a real AI person, use the 'Want a real AI person in this scene?' option on Step 2 for any scene, then create another video.";
        } else {
          note.style.display = "block";
          note.textContent = `This video uses ${job.realClipCount} real generated clip(s) plus animated photos for the rest.`;
        }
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
