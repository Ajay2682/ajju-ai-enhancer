/* ============================================================
   Ajju AI Enhancer — app.js
   ------------------------------------------------------------
   FREE AI API: AI Horde (aihorde.net) Real-ESRGAN x4plus.

   AI Horde is a free, community-powered AI network run by a
   non-profit. There is no bill and no card: the key below is
   AI Horde's public anonymous key, so it is safe in frontend
   code. Anonymous requests get the lowest queue priority, so
   enhancement can sometimes take a while. For faster queue
   priority, register free at https://aihorde.net/register and
   replace `hordeApiKey` with your own key.

   Note: photos are processed by a volunteer worker on the
   AI Horde network. If the free API is busy or fails and
   `fallbackToDevice` is true, the photo is enhanced
   on-device in the browser instead.
   ============================================================ */
const CONFIG = {
  hordeApiKey: "0000000000", // AI Horde public anonymous key (free)
  hordeForm: "RealESRGAN_x4plus", // AI upscaler model (4x)
  apiTimeoutMs: 240000,      // give up on the free AI queue after 4 minutes
  fallbackToDevice: true,    // if AI fails, enhance on-device instead
  maxFileSizeMB: 15,
};

/* Enhance modes: used by the on-device engine, and sent to the API. */
const MODES = {
  auto:     { filter: "contrast(1.08) saturate(1.14) brightness(1.03)", sharpen: 0.55 },
  portrait: { filter: "contrast(1.05) saturate(1.08) brightness(1.06)", sharpen: 0.35 },
  vivid:    { filter: "contrast(1.12) saturate(1.38) brightness(1.04)", sharpen: 0.5 },
  sharp:    { filter: "contrast(1.14) saturate(1.1) brightness(1.02)",  sharpen: 1.0 },
};

/* AI tools: each runs one or more free AI Horde models in order. */
const TOOLS = {
  enhance4x: { label: "AI Enhance 4x", forms: ["RealESRGAN_x4plus"] },
  facefix:   { label: "Face Fix", forms: ["GFPGAN"] },
  restore:   { label: "Old Photo Restore", forms: ["GFPGAN", "RealESRGAN_x4plus"] },
  upscale2x: { label: "Upscale 2x", forms: ["RealESRGAN_x2plus"] },
};

const LOADER_STEPS = [
  "Sending photo to free AI…",
  "AI is enhancing details…",
  "Upscaling to HD quality…",
  "Almost done — free queue can take a moment…",
];

/* ---------------- State + elements ---------------- */
const state = {
  file: null,          // original File
  originalUrl: null,   // object URL of the original
  enhancedBlob: null,  // enhanced image Blob (for download/share)
  enhancedUrl: null,   // object URL of the enhanced image
  mode: "auto",
  tool: "enhance4x",
  format: "jpg",
  adjust: { brightness: 100, contrast: 100, saturation: 100 },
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
  enhanceHint: $("enhanceHint"),
  demoCompare: $("demoCompare"),
  demoRange: $("demoRange"),
  resultActions: $("resultActions"),
  downloadBtn: $("downloadBtn"),
  shareBtn: $("shareBtn"),
  newPhotoBtn: $("newPhotoBtn"),
  toast: $("toast"),
  installBtn: $("installBtn"),
  sampleBtn: $("sampleBtn"),
  toolRow: $("toolRow"),
  rotateLeftBtn: $("rotateLeftBtn"),
  rotateRightBtn: $("rotateRightBtn"),
  flipBtn: $("flipBtn"),
  adjustPanel: $("adjustPanel"),
  adjustResetBtn: $("adjustResetBtn"),
  adjBrightness: $("adjBrightness"),
  adjContrast: $("adjContrast"),
  adjSaturation: $("adjSaturation"),
  formatRow: $("formatRow"),
};

els.badge.textContent = "Free AI";

/* Hint under Enhance: explains why it is disabled / when it is ready. */
function updateEnhanceHint() {
  if (!els.enhanceHint) return;
  if (state.busy) {
    els.enhanceHint.textContent = "Enhancing your photo…";
    els.enhanceHint.classList.remove("is-ready");
  } else if (state.file) {
    els.enhanceHint.textContent = "Photo ready — tap Enhance Now";
    els.enhanceHint.classList.add("is-ready");
  } else {
    els.enhanceHint.textContent = "Choose a photo first to enable Enhance";
    els.enhanceHint.classList.remove("is-ready");
  }
}

/* Hero demo before/after slider (touch, mouse and keyboard via range input). */
if (els.demoCompare && els.demoRange) {
  const syncDemo = () => {
    els.demoCompare.style.setProperty("--pos", `${els.demoRange.value}%`);
    els.demoRange.setAttribute("aria-valuetext", `${els.demoRange.value}% after`);
  };
  els.demoRange.addEventListener("input", syncDemo);
  syncDemo();
}
updateEnhanceHint();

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
    img.onerror = () => reject(new Error("Could not load that photo. Please try another one."));
    img.src = src;
  });
}

/* ============================================================
   1) FREE AI API — AI Horde Real-ESRGAN
   enhanceImageWithAI(file, mode) returns { blob, width, height }.
   Throws on failure so the caller can use the on-device fallback.
   ============================================================ */
async function prepareForAI(file) {
  // Real-ESRGAN upscales 4x, so cap the input at 1024px on the
  // longest side (output up to ~4096px) to keep it fast and light.
  const bitmap = await createImageBitmap(file).catch(() => null);
  let tempUrl = null;
  let source = bitmap;
  if (!source) {
    tempUrl = URL.createObjectURL(file);
    source = await loadImage(tempUrl);
  }
  const srcW = bitmap ? bitmap.width : source.naturalWidth;
  const srcH = bitmap ? bitmap.height : source.naturalHeight;
  const scale = Math.min(1, 1024 / Math.max(srcW, srcH));
  const w = Math.max(1, Math.round(srcW * scale));
  const h = Math.max(1, Math.round(srcH * scale));

  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(source, 0, 0, w, h);
  if (bitmap) bitmap.close();
  if (tempUrl) URL.revokeObjectURL(tempUrl);

  const type = file.type === "image/png" ? "image/png" : "image/jpeg";
  const dataUrl = canvas.toDataURL(type, 0.92);
  return dataUrl.split(",")[1]; // base64 without the data: prefix
}

async function applyModeFinish(blob, file, mode) {
  // Light colour finish per mode on top of the AI result,
  // and convert WebP output to JPG/PNG for easy sharing.
  const preset = MODES[mode] || MODES.auto;
  const url = URL.createObjectURL(blob);
  try {
    const img = await loadImage(url);
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext("2d");
    ctx.filter = preset.filter;
    ctx.drawImage(img, 0, 0);
    const type = file.type === "image/png" ? "image/png" : "image/jpeg";
    const out = await new Promise((resolve) => canvas.toBlob(resolve, type, 0.94));
    if (out) return { blob: out, width: canvas.width, height: canvas.height };
    return { blob, width: img.naturalWidth, height: img.naturalHeight };
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function hordeRun(blob, formName) {
  const headers = {
    "Content-Type": "application/json",
    apikey: CONFIG.hordeApiKey,
    "Client-Agent": "AjjuAIEnhancer:1.0:https://ajju-ai-enhancer.pages.dev",
  };
  const sourceImage = await prepareForAI(blob);

  let submit;
  try {
    submit = await fetch("https://aihorde.net/api/v2/interrogate/async", {
      method: "POST",
      headers,
      body: JSON.stringify({ forms: [{ name: formName }], source_image: sourceImage }),
    });
  } catch {
    throw new Error("Could not connect to the free AI API. Check your internet and try again.");
  }
  if (!submit.ok) throw new Error(`Free AI API error (${submit.status}). Please try again.`);
  const { id } = await submit.json().catch(() => ({}));
  if (!id) throw new Error("Free AI API did not accept the photo. Please try again.");

  const deadline = Date.now() + CONFIG.apiTimeoutMs;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 4000));
    let status;
    try {
      const res = await fetch(`https://aihorde.net/api/v2/interrogate/status/${id}`, { headers });
      if (!res.ok) continue;
      status = await res.json();
    } catch {
      continue;
    }
    const form = (status.forms || [])[0] || {};
    if (form.state === "faulted" || status.state === "faulted") {
      throw new Error("The free AI worker could not process this photo.");
    }
    if (form.state === "done" || status.state === "done") {
      const resultUrl = form.result?.[formName];
      if (!resultUrl) throw new Error("The AI result was empty. Please try again.");
      const imageRes = await fetch(resultUrl);
      if (!imageRes.ok) throw new Error("Could not download the enhanced photo.");
      return imageRes.blob();
    }
  }
  throw new Error("The free AI queue is very busy right now (timeout). Please try again.");
}

async function enhanceImageWithAI(file, mode, tool) {
  const forms = (TOOLS[tool] || TOOLS.enhance4x).forms;
  let blob = file;
  for (const formName of forms) {
    blob = await hordeRun(blob, formName);
  }
  return applyModeFinish(blob, file, mode);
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
  if (!blob) throw new Error("Could not create the enhanced photo. Please try again.");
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
  els.adjustPanel.classList.add("hidden");
  resetAdjust();
  setCompare(50);
  els.enhanceBtnText.textContent = "Enhance Now";
}

async function handleFile(file) {
  hideStatus();
  if (!file) return;
  if (!file.type.startsWith("image/")) {
    showStatus("That is not a photo. Please upload a JPG, PNG or WEBP image.");
    return;
  }
  if (file.size > CONFIG.maxFileSizeMB * 1024 * 1024) {
    showStatus(`That photo is too large (${formatBytes(file.size)}). Please upload a photo under ${CONFIG.maxFileSizeMB} MB.`);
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
    updateEnhanceHint();
    els.stage.scrollIntoView({ behavior: "smooth", block: "nearest" });
  } catch (err) {
    showStatus(err.message);
    state.file = null;
    els.enhanceBtn.disabled = true;
    updateEnhanceHint();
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
  updateEnhanceHint();
  window.scrollTo({ top: 0, behavior: "smooth" });
}
els.changePhotoBtn.addEventListener("click", () => els.fileInput.click());
els.newPhotoBtn.addEventListener("click", newPhoto);

/* ---------------- Chip rows (mode / AI tool / format) ---------------- */
function chipRow(row, dataKey, apply) {
  row.addEventListener("click", (e) => {
    const chip = e.target.closest(".chip");
    if (!chip || state.busy) return;
    apply(chip.dataset[dataKey]);
    row.querySelectorAll(".chip").forEach((c) => {
      const active = c === chip;
      c.classList.toggle("is-active", active);
      c.setAttribute("aria-checked", String(active));
    });
  });
}
chipRow(els.modeRow, "mode", (v) => { state.mode = v; });
chipRow(els.toolRow, "tool", (v) => { state.tool = v; });
chipRow(els.formatRow, "format", (v) => { state.format = v; });

/* ---------------- Adjust sliders ---------------- */
function applyAdjust() {
  const a = state.adjust;
  els.afterImg.style.filter =
    `brightness(${a.brightness}%) contrast(${a.contrast}%) saturate(${a.saturation}%)`;
}
function resetAdjust() {
  state.adjust = { brightness: 100, contrast: 100, saturation: 100 };
  els.adjBrightness.value = 100;
  els.adjContrast.value = 100;
  els.adjSaturation.value = 100;
  els.afterImg.style.filter = "";
}
[["adjBrightness", "brightness"], ["adjContrast", "contrast"], ["adjSaturation", "saturation"]]
  .forEach(([el, key]) => {
    els[el].addEventListener("input", () => {
      state.adjust[key] = Number(els[el].value);
      applyAdjust();
    });
  });
els.adjustResetBtn.addEventListener("click", resetAdjust);

/* ---------------- Rotate / flip original ---------------- */
async function transformOriginal(kind) {
  if (!state.file || state.busy) return;
  const bitmap = await createImageBitmap(state.file).catch(() => null);
  const source = bitmap || (await loadImage(state.originalUrl));
  const w = bitmap ? bitmap.width : source.naturalWidth;
  const h = bitmap ? bitmap.height : source.naturalHeight;
  const swap = kind === "left" || kind === "right";
  const canvas = document.createElement("canvas");
  canvas.width = swap ? h : w;
  canvas.height = swap ? w : h;
  const ctx = canvas.getContext("2d");
  ctx.translate(canvas.width / 2, canvas.height / 2);
  if (kind === "left") ctx.rotate(-Math.PI / 2);
  if (kind === "right") ctx.rotate(Math.PI / 2);
  if (kind === "flip") ctx.scale(-1, 1);
  ctx.drawImage(source, -w / 2, -h / 2, w, h);
  if (bitmap) bitmap.close();
  const type = state.file.type === "image/png" ? "image/png" : "image/jpeg";
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, type, 0.94));
  if (!blob) return toast("Could not transform the photo. Please try again.");
  handleFile(new File([blob], state.file.name || "photo.jpg", { type }));
}
els.rotateLeftBtn.addEventListener("click", () => transformOriginal("left"));
els.rotateRightBtn.addEventListener("click", () => transformOriginal("right"));
els.flipBtn.addEventListener("click", () => transformOriginal("flip"));

/* ---------------- Sample photo ---------------- */
els.sampleBtn.addEventListener("click", (e) => {
  e.stopPropagation();
  const canvas = document.createElement("canvas");
  canvas.width = 640; canvas.height = 480;
  const ctx = canvas.getContext("2d");
  const sky = ctx.createLinearGradient(0, 0, 0, 480);
  sky.addColorStop(0, "#2b1055"); sky.addColorStop(0.6, "#7597de"); sky.addColorStop(1, "#f7b267");
  ctx.fillStyle = sky; ctx.fillRect(0, 0, 640, 480);
  ctx.fillStyle = "#ffd166";
  ctx.beginPath(); ctx.arc(480, 120, 52, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#3a2a6b";
  ctx.beginPath(); ctx.moveTo(0, 480); ctx.lineTo(180, 240); ctx.lineTo(360, 480); ctx.closePath(); ctx.fill();
  ctx.fillStyle = "#241547";
  ctx.beginPath(); ctx.moveTo(220, 480); ctx.lineTo(450, 200); ctx.lineTo(640, 480); ctx.closePath(); ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,0.85)";
  [[90, 80], [180, 55], [300, 95], [560, 60]].forEach(([x, y]) => {
    ctx.beginPath(); ctx.ellipse(x, y, 46, 15, 0, 0, Math.PI * 2); ctx.fill();
  });
  canvas.toBlob((blob) => {
    if (blob) handleFile(new File([blob], "sample-photo.jpg", { type: "image/jpeg" }));
  }, "image/jpeg", 0.55);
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
  updateEnhanceHint();
  els.enhanceBtnText.textContent = "Enhancing…";
  startLoader();

  // Let the loading animation paint before heavy canvas work.
  await new Promise((r) => setTimeout(r, 60));

  try {
    let blob;
    let note = "";
    let dims = "";

    try {
      const ai = await enhanceImageWithAI(state.file, state.mode, state.tool);
      blob = ai.blob;
      dims = ` · ${ai.width} × ${ai.height}`;
      note = `Enhanced with free AI (${(TOOLS[state.tool] || TOOLS.enhance4x).label})`;
    } catch (apiError) {
      if (!CONFIG.fallbackToDevice) throw apiError;
      toast("Free AI is busy — enhancing on your device instead.");
      const local = await enhanceOnDevice(state.file, state.mode);
      blob = local.blob;
      dims = ` · ${local.width} × ${local.height}`;
      note = "Free AI was busy, so this was enhanced on your device";
    }

    if (state.enhancedUrl) URL.revokeObjectURL(state.enhancedUrl);
    state.enhancedBlob = blob;
    state.enhancedUrl = URL.createObjectURL(blob);
    els.afterImg.src = state.enhancedUrl;
    await loadImage(state.enhancedUrl);

    els.afterLabel.classList.remove("hidden");
    els.handle.classList.remove("hidden");
    els.resultActions.classList.remove("hidden");
    els.adjustPanel.classList.remove("hidden");
    setCompare(50);
    els.enhanceBtnText.textContent = "Enhance Again";
    showStatus(`Done! ${note}${dims}. Drag the slider to compare before/after.`, "ok");
    toast("Photo enhanced ✦");
  } catch (err) {
    console.error(err);
    showStatus(err.message || "Something went wrong. Please try again.");
    els.enhanceBtnText.textContent = state.enhancedUrl ? "Enhance Again" : "Enhance Now";
  } finally {
    stopLoader();
    state.busy = false;
    els.enhanceBtn.disabled = !state.file;
    updateEnhanceHint();
  }
});

/* ---------------- Download + share ---------------- */
const FORMAT_TYPES = { jpg: "image/jpeg", png: "image/png", webp: "image/webp" };

function enhancedFileName() {
  const base = (state.file?.name || "photo").replace(/\.[^.]+$/, "");
  return `${base}-ajju-enhanced.${state.format}`;
}

/* Bake adjust sliders + chosen format into the final file. */
async function finalBlob() {
  const type = FORMAT_TYPES[state.format] || "image/jpeg";
  const a = state.adjust;
  const adjusted = a.brightness !== 100 || a.contrast !== 100 || a.saturation !== 100;
  if (!adjusted && state.enhancedBlob.type === type) return state.enhancedBlob;
  const url = URL.createObjectURL(state.enhancedBlob);
  try {
    const img = await loadImage(url);
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext("2d");
    if (type === "image/jpeg") { ctx.fillStyle = "#000"; ctx.fillRect(0, 0, canvas.width, canvas.height); }
    ctx.filter = `brightness(${a.brightness}%) contrast(${a.contrast}%) saturate(${a.saturation}%)`;
    ctx.drawImage(img, 0, 0);
    return (await new Promise((resolve) => canvas.toBlob(resolve, type, 0.94))) || state.enhancedBlob;
  } finally {
    URL.revokeObjectURL(url);
  }
}

els.downloadBtn.addEventListener("click", async () => {
  if (!state.enhancedBlob) return;
  const blob = await finalBlob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = enhancedFileName();
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  toast("Downloading your HD photo.");
});

els.shareBtn.addEventListener("click", async () => {
  if (!state.enhancedBlob) return;
  const blob = await finalBlob();
  const file = new File([blob], enhancedFileName(), { type: blob.type });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: "Ajju AI Enhancer" });
    } catch { /* user cancelled share — no error needed */ }
  } else {
    toast("Sharing is not available in this browser — use Download HD.");
  }
});

/* ---------------- Install app (PWA) ---------------- */
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  });
}

let deferredInstallPrompt = null;
const isStandalone =
  window.matchMedia("(display-mode: standalone)").matches || window.navigator.standalone === true;
if (isStandalone) els.installBtn.classList.add("hidden");

window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  deferredInstallPrompt = e;
});

window.addEventListener("appinstalled", () => {
  deferredInstallPrompt = null;
  els.installBtn.classList.add("hidden");
  toast("App installed ✦ Open it from your home screen.");
});

els.installBtn.addEventListener("click", async () => {
  if (deferredInstallPrompt) {
    deferredInstallPrompt.prompt();
    const choice = await deferredInstallPrompt.userChoice.catch(() => null);
    if (choice?.outcome === "accepted") els.installBtn.classList.add("hidden");
    deferredInstallPrompt = null;
    return;
  }
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
  toast(
    isIOS
      ? "Tap Share, then \"Add to Home Screen\" to install the app."
      : "Open the browser menu (⋮) and tap \"Install app\" or \"Add to Home screen\"."
  );
});
