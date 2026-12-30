/* ============================================================
   Ajju AI Enhancer — app.js
   ------------------------------------------------------------
   EDIT HERE: connect your AI image-enhancement API.

   1) Paste your API endpoint in `apiEndpoint`.
      Example: "https://your-api.example.com/enhance"
      or a Cloudflare Pages Function: "/api/enhance"
   2) If the API needs a key, put it in `apiKey`.
      WARNING: a key in frontend code is visible to everyone.
      For a public site, keep the key on a server / Pages
      Function and point `apiEndpoint` to that instead.
   3) The API should accept multipart form-data with the photo
      in the `image` field (plus a `mode` field), and return
      either the enhanced image directly, or JSON like:
        { "imageUrl": "https://.../enhanced.jpg" }

   If `apiEndpoint` is empty (or the API fails and
   `fallbackToDevice` is true), the photo is enhanced
   on-device in the browser: 2x upscale + sharpen + colour.
   ============================================================ */
const CONFIG = {
  apiEndpoint: "",          // <-- your AI API URL (leave "" for on-device)
  apiKey: "",               // <-- API key, if your API needs one
  apiFieldName: "image",    // form field name your API expects
  apiTimeoutMs: 90000,      // give up on the API after 90 seconds
  fallbackToDevice: true,   // if API fails, enhance on-device instead
  maxFileSizeMB: 15,
};

/* Enhance modes: used by the on-device engine, and sent to the API. */
const MODES = {
  auto:     { filter: "contrast(1.08) saturate(1.14) brightness(1.03)", sharpen: 0.55 },
  portrait: { filter: "contrast(1.05) saturate(1.08) brightness(1.06)", sharpen: 0.35 },
  vivid:    { filter: "contrast(1.12) saturate(1.38) brightness(1.04)", sharpen: 0.5 },
  sharp:    { filter: "contrast(1.14) saturate(1.1) brightness(1.02)",  sharpen: 1.0 },
};

const LOADER_STEPS = [
  "Photo analyze ho rahi hai…",
  "Details sharp ho rahe hain…",
  "Colours enhance ho rahe hain…",
  "HD quality ready ho rahi hai…",
];

/* ---------------- State + elements ---------------- */
const state = {
  file: null,          // original File
  originalUrl: null,   // object URL of the original
  enhancedBlob: null,  // enhanced image Blob (for download/share)
  enhancedUrl: null,   // object URL of the enhanced image
  mode: "auto",
  busy: false,
};

const $ = (id) => document.getElementById(id);
const els = {
  badge: $("engineBadge"),
  uploadZone: $("uploadZone"),
  fileInput: $("fileInput"),
  stage: $("stage"),
  compare: $("compare"),
  beforeImg: $("beforeImg"),
  afterWrap: $("afterWrap"),
  afterImg: $("afterImg"),
  beforeLabel: $("beforeLabel"),
  afterLabel: $("afterLabel"),
  handle: $("compareHandle"),
  loader: $("loader"),
  loaderText: $("loaderText"),
  loaderBarFill: $("loaderBarFill"),
  fileName: $("fileName"),
  fileInfo: $("fileInfo"),
  changePhotoBtn: $("changePhotoBtn"),
  modeRow: $("modeRow"),
  statusBox: $("statusBox"),
  enhanceBtn: $("enhanceBtn"),
  enhanceBtnText: $("enhanceBtnText"),
  resultActions: $("resultActions"),
  downloadBtn: $("downloadBtn"),
  shareBtn: $("shareBtn"),
  newPhotoBtn: $("newPhotoBtn"),
  toast: $("toast"),
};

els.badge.textContent = CONFIG.apiEndpoint ? "AI API" : "On-device";

/* ---------------- Small helpers ---------------- */
let toastTimer = null;
function toast(message) {
  els.toast.textContent = message;
  els.toast.classList.remove("hidden");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.add("hidden"), 3600);
}

function showStatus(message, type = "error") {
  els.statusBox.textContent = message;
  els.statusBox.className = `status status--${type}`;
}
function hideStatus() {
  els.statusBox.className = "status hidden";
  els.statusBox.textContent = "";
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Photo load nahi ho payi. Dusri photo try karo."));
    img.src = src;
  });
}

/* ============================================================
   1) EXTERNAL AI API  —  enhanceImageWithAI(file, mode)
   Returns a Blob of the enhanced image. Throws on failure
   so the caller can show an error / use the fallback.
   ============================================================ */
async function enhanceImageWithAI(file, mode) {
  if (!CONFIG.apiEndpoint) throw new Error("AI API connect nahi hai.");

  const form = new FormData();
  form.append(CONFIG.apiFieldName, file);
  form.append("mode", mode);
  form.append("scale", "2");

  const headers = { Accept: "image/*, application/json" };
  if (CONFIG.apiKey) headers.Authorization = `Bearer ${CONFIG.apiKey}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CONFIG.apiTimeoutMs);

  let response;
  try {
    response = await fetch(CONFIG.apiEndpoint, {
      method: "POST",
      headers,
      body: form,
      signal: controller.signal,
    });
  } catch (err) {
    throw new Error(
      err.name === "AbortError"
        ? "AI API ne bahut time liya (timeout). Dobara try karo."
        : "AI API se connect nahi ho paya. Internet check karke dobara try karo."
    );
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    const detail = (await response.text().catch(() => "")).slice(0, 140);
    throw new Error(`AI API error (${response.status})${detail ? ": " + detail : ""}`);
  }

  const contentType = response.headers.get("content-type") || "";

  // API returned the image directly.
  if (contentType.startsWith("image/")) return response.blob();

  // API returned JSON — find the enhanced image URL inside it.
  const data = await response.json().catch(() => null);
  const url =
    data?.imageUrl || data?.enhancedUrl || data?.enhanced_image_url ||
    data?.url || data?.result || data?.data?.url ||
    (Array.isArray(data?.output) ? data.output[0] : data?.output);

  if (!url || typeof url !== "string") {
    throw new Error("AI API ke response mein enhanced photo nahi mili.");
  }
  if (url.startsWith("data:image/")) {
    return (await fetch(url)).blob();
  }
  const imageResponse = await fetch(url);
  if (!imageResponse.ok) throw new Error("Enhanced photo download nahi ho payi.");
  return imageResponse.blob();
}

/* ============================================================
   2) ON-DEVICE ENHANCEMENT (fallback / no-API mode)
   Upscale + colour/contrast + sharpen, all in the browser.
   ============================================================ */
async function enhanceOnDevice(file, mode) {
  const preset = MODES[mode] || MODES.auto;
  const bitmap = await createImageBitmap(file).catch(() => null);
  const source = bitmap || (await loadImage(state.originalUrl));
  const srcW = bitmap ? bitmap.width : source.naturalWidth;
  const srcH = bitmap ? bitmap.height : source.naturalHeight;

  // Small photos get 2x, medium 1.5x, big photos keep size. Cap at 2560px.
  const longest = Math.max(srcW, srcH);
  let scale = longest < 1200 ? 2 : longest < 2000 ? 1.5 : 1;
  scale = Math.min(scale, 2560 / longest);
  const outW = Math.max(1, Math.round(srcW * scale));
  const outH = Math.max(1, Math.round(srcH * scale));

  const canvas = document.createElement("canvas");
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.filter = preset.filter;
  ctx.drawImage(source, 0, 0, outW, outH);
  ctx.filter = "none";
  if (bitmap) bitmap.close();

  sharpenCanvas(ctx, outW, outH, preset.sharpen);

  const type = file.type === "image/png" ? "image/png" : "image/jpeg";
  const blob = await new Promise((resolve) =>
    canvas.toBlob(resolve, type, 0.92)
  );
  if (!blob) throw new Error("Enhanced photo ban nahi payi. Dobara try karo.");
  return { blob, width: outW, height: outH };
}

/* Simple convolution sharpen. Skipped on very large images
   so the phone does not freeze. */
function sharpenCanvas(ctx, width, height, amount) {
  if (!amount || width * height > 7_000_000) return;
  const imageData = ctx.getImageData(0, 0, width, height);
  const src = imageData.data;
  const out = new Uint8ClampedArray(src);
  const center = 1 + 4 * amount;

  for (let y = 1; y < height - 1; y++) {
    for (let x = 1; x < width - 1; x++) {
      const i = (y * width + x) * 4;
      for (let c = 0; c < 3; c++) {
        out[i + c] =
          src[i + c] * center -
          amount * (src[i - 4 + c] + src[i + 4 + c] + src[i - width * 4 + c] + src[i + width * 4 + c]);
      }
    }
  }
  imageData.data.set(out);
  ctx.putImageData(imageData, 0, 0);
}

/* ---------------- Upload handling ---------------- */
function resetResult() {
  if (state.enhancedUrl) URL.revokeObjectURL(state.enhancedUrl);
  state.enhancedBlob = null;
  state.enhancedUrl = null;
  els.afterImg.removeAttribute("src");
  els.afterLabel.classList.add("hidden");
  els.handle.classList.add("hidden");
  els.resultActions.classList.add("hidden");
  setCompare(50);
  els.enhanceBtnText.textContent = "Enhance Now";
}

async function handleFile(file) {
  hideStatus();
  if (!file) return;
  if (!file.type.startsWith("image/")) {
    showStatus("Ye photo nahi hai. JPG, PNG ya WEBP photo upload karo.");
    return;
  }
  if (file.size > CONFIG.maxFileSizeMB * 1024 * 1024) {
    showStatus(`Photo bahut badi hai (${formatBytes(file.size)}). Max ${CONFIG.maxFileSizeMB} MB ki photo upload karo.`);
    return;
  }

  if (state.originalUrl) URL.revokeObjectURL(state.originalUrl);
  state.file = file;
  state.originalUrl = URL.createObjectURL(file);
  resetResult();

  try {
    const img = await loadImage(state.originalUrl);
    els.beforeImg.src = state.originalUrl;
    els.fileName.textContent = file.name || "photo";
    els.fileInfo.textContent = `${img.naturalWidth} × ${img.naturalHeight} · ${formatBytes(file.size)}`;
    els.uploadZone.classList.add("hidden");
    els.stage.classList.remove("hidden");
    els.enhanceBtn.disabled = false;
    els.stage.scrollIntoView({ behavior: "smooth", block: "nearest" });
  } catch (err) {
    showStatus(err.message);
    state.file = null;
    els.enhanceBtn.disabled = true;
  }
}

els.uploadZone.addEventListener("click", () => els.fileInput.click());
els.uploadZone.addEventListener("keydown", (e) => {
  if (e.key === "Enter" || e.key === " ") { e.preventDefault(); els.fileInput.click(); }
});
els.fileInput.addEventListener("change", () => {
  handleFile(els.fileInput.files[0]);
  els.fileInput.value = ""; // allow re-selecting the same photo
});
["dragenter", "dragover"].forEach((name) =>
  els.uploadZone.addEventListener(name, (e) => { e.preventDefault(); els.uploadZone.classList.add("is-dragover"); })
);
["dragleave", "drop"].forEach((name) =>
  els.uploadZone.addEventListener(name, (e) => { e.preventDefault(); els.uploadZone.classList.remove("is-dragover"); })
);
els.uploadZone.addEventListener("drop", (e) => handleFile(e.dataTransfer.files[0]));
window.addEventListener("paste", (e) => {
  const file = [...(e.clipboardData?.files || [])].find((f) => f.type.startsWith("image/"));
  if (file) handleFile(file);
});

function newPhoto() {
  if (state.busy) return;
  if (state.originalUrl) URL.revokeObjectURL(state.originalUrl);
  state.file = null;
  state.originalUrl = null;
  resetResult();
  hideStatus();
  els.stage.classList.add("hidden");
  els.uploadZone.classList.remove("hidden");
  els.enhanceBtn.disabled = true;
  window.scrollTo({ top: 0, behavior: "smooth" });
}
els.changePhotoBtn.addEventListener("click", () => els.fileInput.click());
els.newPhotoBtn.addEventListener("click", newPhoto);

/* ---------------- Mode chips ---------------- */
els.modeRow.addEventListener("click", (e) => {
  const chip = e.target.closest(".chip");
  if (!chip || state.busy) return;
  state.mode = chip.dataset.mode;
  els.modeRow.querySelectorAll(".chip").forEach((c) => {
    const active = c === chip;
    c.classList.toggle("is-active", active);
    c.setAttribute("aria-checked", String(active));
  });
});

/* ---------------- Before / after slider ---------------- */
function setCompare(percent) {
  const p = Math.min(98, Math.max(2, percent));
  els.afterWrap.style.clipPath = `inset(0 0 0 ${p}%)`;
  els.handle.style.left = `${p}%`;
}
let comparing = false;
function compareFromEvent(e) {
  const rect = els.compare.getBoundingClientRect();
  setCompare(((e.clientX - rect.left) / rect.width) * 100);
}
els.compare.addEventListener("pointerdown", (e) => {
  if (!state.enhancedUrl || state.busy) return;
  comparing = true;
  els.compare.setPointerCapture(e.pointerId);
  compareFromEvent(e);
});
els.compare.addEventListener("pointermove", (e) => { if (comparing) compareFromEvent(e); });
["pointerup", "pointercancel"].forEach((name) =>
  els.compare.addEventListener(name, () => { comparing = false; })
);

/* ---------------- Loading animation ---------------- */
let loaderTimer = null;
function startLoader() {
  els.loader.classList.remove("hidden");
  let step = 0;
  let progress = 8;
  els.loaderText.textContent = LOADER_STEPS[0];
  els.loaderBarFill.style.width = `${progress}%`;
  loaderTimer = setInterval(() => {
    step = Math.min(step + 1, LOADER_STEPS.length - 1);
    progress = Math.min(progress + 14 + Math.random() * 12, 92);
    els.loaderText.textContent = LOADER_STEPS[step];
    els.loaderBarFill.style.width = `${progress}%`;
  }, 650);
}
function stopLoader() {
  clearInterval(loaderTimer);
  els.loaderBarFill.style.width = "100%";
  setTimeout(() => els.loader.classList.add("hidden"), 280);
}

/* ---------------- Enhance flow ---------------- */
els.enhanceBtn.addEventListener("click", async () => {
  if (!state.file || state.busy) return;
  state.busy = true;
  hideStatus();
  els.enhanceBtn.disabled = true;
  els.enhanceBtnText.textContent = "Enhancing…";
  startLoader();

  // Let the loading animation paint before heavy canvas work.
  await new Promise((r) => setTimeout(r, 60));

  try {
    let blob;
    let note = "";
    let dims = "";

    if (CONFIG.apiEndpoint) {
      try {
        blob = await enhanceImageWithAI(state.file, state.mode);
        note = "AI API se enhance ho gayi";
      } catch (apiError) {
        if (!CONFIG.fallbackToDevice) throw apiError;
        toast("AI API fail ho gayi — on-device enhance kar rahe hain.");
        const local = await enhanceOnDevice(state.file, state.mode);
        blob = local.blob;
        dims = ` · ${local.width} × ${local.height}`;
        note = "AI API fail hui, isliye on-device enhance ki gayi";
      }
    } else {
      const local = await enhanceOnDevice(state.file, state.mode);
      blob = local.blob;
      dims = ` · ${local.width} × ${local.height}`;
      note = "On-device enhance ho gayi";
    }

    if (state.enhancedUrl) URL.revokeObjectURL(state.enhancedUrl);
    state.enhancedBlob = blob;
    state.enhancedUrl = URL.createObjectURL(blob);
    els.afterImg.src = state.enhancedUrl;
    await loadImage(state.enhancedUrl);

    els.afterLabel.classList.remove("hidden");
    els.handle.classList.remove("hidden");
    els.resultActions.classList.remove("hidden");
    setCompare(50);
    els.enhanceBtnText.textContent = "Enhance Again";
    showStatus(`Done! ${note}${dims}. Slider ghuma kar before/after dekho.`, "ok");
    toast("Photo enhance ho gayi ✦");
  } catch (err) {
    console.error(err);
    showStatus(err.message || "Kuch galat ho gaya. Dobara try karo.");
    els.enhanceBtnText.textContent = state.enhancedUrl ? "Enhance Again" : "Enhance Now";
  } finally {
    stopLoader();
    state.busy = false;
    els.enhanceBtn.disabled = !state.file;
  }
});

/* ---------------- Download + share ---------------- */
function enhancedFileName() {
  const ext = state.enhancedBlob?.type === "image/png" ? "png" : "jpg";
  const base = (state.file?.name || "photo").replace(/\.[^.]+$/, "");
  return `${base}-ajju-enhanced.${ext}`;
}

els.downloadBtn.addEventListener("click", () => {
  if (!state.enhancedUrl) return;
  const a = document.createElement("a");
  a.href = state.enhancedUrl;
  a.download = enhancedFileName();
  document.body.appendChild(a);
  a.click();
  a.remove();
  toast("HD photo download ho rahi hai.");
});

els.shareBtn.addEventListener("click", async () => {
  if (!state.enhancedBlob) return;
  const file = new File([state.enhancedBlob], enhancedFileName(), { type: state.enhancedBlob.type });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: "Ajju AI Enhancer" });
    } catch { /* user cancelled share — no error needed */ }
  } else {
    toast("Is browser mein share nahi hai — Download HD use karo.");
  }
});
