const NOVITA_BASE = "https://api.novita.ai";

function sizeFromAspect(aspect) {
  const MAP = {
    "1:1": [1024, 1024],
    "2:3": [832, 1216],
    "3:2": [1216, 832],
    "3:4": [896, 1152],
    "4:3": [1152, 896],
    "4:5": [832, 1024],
    "5:4": [1024, 832],
    "9:16": [704, 1280],
    "16:9": [1216, 832],
    "21:9": [1344, 576],
  };
  return MAP[aspect] || [1024, 1024];
}

const CHECKPOINT_BY_MODEL_ID = {
  "novita-sdxl-base": "sd_xl_base_1.0.safetensors",
  "novita-animagine-xl-v31": "animagineXLV31_v31_325600.safetensors",
};

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function clampRunes(value, maxRunes) {
  const src = typeof value === "string" ? value : "";
  const runes = Array.from(src);
  if (runes.length <= maxRunes) {
    return { text: src, original: runes.length, clamped: runes.length, truncated: false };
  }
  const clamped = runes.slice(0, maxRunes).join("");
  return { text: clamped, original: runes.length, clamped: maxRunes, truncated: true };
}

function jsonError(status, body, logDetail) {
  if (logDetail !== undefined) console.error("[api/novita/img2img]", logDetail);
  return Response.json(body, { status });
}

function isTerminalSuccess(status) {
  return status === "TASK_STATUS_SUCCEED" || status === "SUCCESS";
}

function isTerminalFail(status) {
  return status === "TASK_STATUS_FAILED" || status === "FAILED";
}

function imagesFromTaskResult(taskData) {
  if (!taskData || typeof taskData !== "object") return [];
  const root = Array.isArray(taskData.images) ? taskData.images : [];
  if (root.length) return root;
  const legacy = Array.isArray(taskData.imgs) ? taskData.imgs : [];
  if (legacy.length) return legacy;
  return Array.isArray(taskData.task?.images) ? taskData.task.images : [];
}

function parseDataUrlToBase64(dataUrl) {
  if (typeof dataUrl !== "string") return "";
  const m = dataUrl.match(/^data:image\/[a-zA-Z0-9.+-]+;base64,(.+)$/);
  return m?.[1]?.trim() || "";
}

async function fetchJsonWithRetry(url, init, { retries = 5 } = {}) {
  let lastText = "";
  for (let attempt = 1; attempt <= retries; attempt++) {
    const res = await fetch(url, init);
    const text = await res.text();
    lastText = text;
    let data;
    try {
      data = text ? JSON.parse(text) : {};
    } catch {
      if (res.status >= 400 && res.status < 500) {
        data = { _nonJsonBody: text?.slice(0, 4000) };
      } else if (attempt === retries) {
        throw new Error(`Invalid JSON from Novita (${res.status}): ${text.slice(0, 200)}`);
      } else {
        await sleep(Math.min(16_000, 1000 * 2 ** (attempt - 1)));
        continue;
      }
    }
    if (res.ok) return { res, data };
    if ((res.status === 429 || res.status >= 500) && attempt < retries) {
      await sleep(Math.min(30_000, 1000 * 2 ** (attempt - 1)));
      continue;
    }
    console.error(
      "[api/novita/img2img] 【Novita エラー応答】",
      "HTTP",
      res.status,
      "\nraw:",
      text?.slice(0, 4000),
      "\nparsed:",
      typeof data === "object" ? JSON.stringify(data) : data,
    );
    const msg = data?.message || data?.error || data?.msg || text || `HTTP ${res.status}`;
    const err = new Error(msg);
    err.httpStatus = res.status;
    err.payload = data;
    err.rawBody = text;
    throw err;
  }
  throw new Error(lastText?.slice(0, 200) || "fetch failed");
}

export async function POST(request) {
  const apiKey = process.env.NOVITA_API_KEY?.trim();
  if (!apiKey) {
    return jsonError(500, { code: "MISSING_API_KEY", error: "NOVITA_API_KEY is not set on the server" });
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonError(400, { code: "BAD_JSON", error: "Invalid JSON body" });
  }

  const modelId = typeof body.model === "string" ? body.model.trim() : "";
  console.log("[api/novita/img2img] Received request for model:", modelId);
  const checkpoint = CHECKPOINT_BY_MODEL_ID[modelId];
  if (!checkpoint) {
    return jsonError(400, {
      code: "UNKNOWN_NOVITA_MODEL",
      error: `Unknown or disallowed Novita model id: ${modelId || "(empty)"}`,
    });
  }

  const envOverride = process.env.NOVITA_TXT2IMG_MODEL?.trim();
  const modelName = envOverride || checkpoint;

  const promptRaw = typeof body.prompt === "string" ? body.prompt.trim() : "";
  if (!promptRaw) {
    return jsonError(400, { code: "MISSING_PROMPT", error: "prompt is required" });
  }
  const cleanPrompt = promptRaw.replace(/[\r\n]+/g, " ").replace(/@image\d+/g, "").trim();
  const promptInfo = clampRunes(cleanPrompt, 1024);
  const prompt = promptInfo.text;
  if (!prompt) {
    return jsonError(400, { code: "MISSING_PROMPT", error: "prompt is empty after cleanup" });
  }

  const negativePromptRaw =
    typeof body.negative_prompt === "string" && body.negative_prompt.trim()
      ? body.negative_prompt.trim()
      : "nsfw, lowres, bad anatomy, bad hands, text, error, watermark, signature, username, worst quality, jpeg artifacts";
  const negativeInfo = clampRunes(negativePromptRaw, 1024);
  const negativePrompt = negativeInfo.text;

  const dataUrl = typeof body.reference_data_url === "string" ? body.reference_data_url.trim() : "";
  const imageBase64 = parseDataUrlToBase64(dataUrl);
  if (!imageBase64) {
    return jsonError(400, {
      code: "MISSING_REFERENCE_IMAGE",
      error: "reference_data_url (data:image/...;base64,...) is required for img2img",
      userMessage: "img2img には参照画像が必要です。",
    });
  }

  const aspectRatio = typeof body.aspect_ratio === "string" ? body.aspect_ratio : "16:9";
  const [width, height] = sizeFromAspect(aspectRatio);
  const imageNum = Math.min(8, Math.max(1, Number.isFinite(Number(body.image_num)) ? Number(body.image_num) : 1));
  const strength = Number.isFinite(Number(body.image_strength))
    ? Math.min(0.95, Math.max(0.05, Number(body.image_strength)))
    : 0.45;

  const responseImageType =
    body.output_mime_type === "image/webp"
      ? "webp"
      : body.output_mime_type === "image/png"
        ? "png"
        : "jpeg";

  const defaults =
    modelId === "novita-animagine-xl-v31"
      ? {
          steps: Number.isFinite(Number(process.env.NOVITA_ANIMAGINE_STEPS))
            ? Number(process.env.NOVITA_ANIMAGINE_STEPS)
            : 28,
          clip_skip: Number.isFinite(Number(process.env.NOVITA_ANIMAGINE_CLIP_SKIP))
            ? Number(process.env.NOVITA_ANIMAGINE_CLIP_SKIP)
            : 2,
          sampler_name: process.env.NOVITA_ANIMAGINE_SAMPLER?.trim() || "Euler a",
          guidance_scale: Number.isFinite(Number(process.env.NOVITA_ANIMAGINE_CFG))
            ? Number(process.env.NOVITA_ANIMAGINE_CFG)
            : 7,
        }
      : { steps: 28, clip_skip: 1, sampler_name: "Euler a", guidance_scale: 7.5 };

  const novitaRequest = {
    model_name: modelName,
    image_base64: imageBase64,
    strength,
    prompt,
    negative_prompt: negativePrompt,
    width,
    height,
    image_num: imageNum,
    steps: Number.isFinite(Number(body.steps)) ? Number(body.steps) : defaults.steps,
    guidance_scale: Number.isFinite(Number(body.guidance_scale))
      ? Number(body.guidance_scale)
      : defaults.guidance_scale,
    sampler_name:
      typeof body.sampler_name === "string" && body.sampler_name.trim()
        ? body.sampler_name.trim()
        : defaults.sampler_name,
    clip_skip: Number.isFinite(Number(body.clip_skip)) ? Number(body.clip_skip) : defaults.clip_skip,
    seed: Number.isFinite(Number(body.seed)) ? Number(body.seed) : -1,
  };

  if (process.env.NOVITA_SD_VAE?.trim()) {
    novitaRequest.sd_vae = process.env.NOVITA_SD_VAE.trim();
  }
  if (Array.isArray(body.loras) && body.loras.length > 0) {
    novitaRequest.loras = body.loras
      .filter((l) => l?.model_name && String(l.model_name).trim() !== "")
      .map((l) => ({
        model_name: String(l.model_name).trim(),
        strength: Number.isFinite(Number(l?.strength)) ? Math.min(1, Math.max(0, Number(l.strength))) : 0.8,
      }))
      .slice(0, 5);
  }

  const enableNsfw = body.enable_nsfw_detection === true || process.env.NOVITA_ENABLE_NSFW_DETECTION === "1";
  const payload = {
    extra: { response_image_type: responseImageType, enable_nsfw_detection: enableNsfw },
    request: novitaRequest,
  };
  const auth = { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" };

  console.log("[api/novita/img2img] Sending payload to Novita:", JSON.stringify(payload, null, 2));

  let taskId;
  try {
    const { data: submitData } = await fetchJsonWithRetry(
      `${NOVITA_BASE}/v3/async/img2img`,
      { method: "POST", headers: auth, body: JSON.stringify(payload) },
      { retries: 5 },
    );
    taskId = submitData?.task_id || submitData?.data?.task_id;
    if (!taskId) {
      return jsonError(502, { code: "NO_TASK_ID", error: "Novita did not return task_id", detail: submitData });
    }
  } catch (e) {
    return jsonError(e?.httpStatus && e.httpStatus < 500 ? e.httpStatus : 502, {
      code: "NOVITA_SUBMIT_FAILED",
      error: String(e?.message || e),
      details: e?.payload ?? e?.rawBody ?? null,
    });
  }

  const pollStarted = Date.now();
  const pollBudgetMs = 280_000;
  const pollIntervalMs = 2500;
  while (Date.now() - pollStarted < pollBudgetMs) {
    await sleep(pollIntervalMs);

    let taskData;
    try {
      const { data } = await fetchJsonWithRetry(
        `${NOVITA_BASE}/v3/async/task-result?task_id=${encodeURIComponent(taskId)}`,
        { method: "GET", headers: { Authorization: `Bearer ${apiKey}` } },
        { retries: 4 },
      );
      taskData = data;
    } catch {
      continue;
    }

    const status = taskData?.task?.status;
    if (isTerminalSuccess(status)) {
      const images = imagesFromTaskResult(taskData);
      const urls = images.map((img) => img?.image_url).filter(Boolean);
      if (urls.length > 0) {
        const first = images[0];
        return Response.json({
          ok: true,
          url: urls[0],
          urls,
          id: `novita-${taskId}`,
          task_id: taskId,
          echo: {
            backend: "novita-img2img",
            mode: "img2img",
            model: modelId,
            model_name: modelName,
            response_image_type: responseImageType,
            prompt_runes: promptInfo.clamped,
            prompt_truncated: promptInfo.truncated,
            negative_prompt_runes: negativeInfo.clamped,
            negative_prompt_truncated: negativeInfo.truncated,
            strength,
            sampler_name: novitaRequest.sampler_name ?? null,
            steps: novitaRequest.steps ?? null,
            guidance_scale: novitaRequest.guidance_scale ?? null,
            clip_skip: novitaRequest.clip_skip ?? null,
            nsfw_detection_result: first?.nsfw_detection_result ?? null,
            image_type: first?.image_type ?? null,
          },
        });
      }
      return jsonError(500, { code: "EMPTY_IMAGES", error: "Task success but no images returned", taskData });
    }

    if (isTerminalFail(status)) {
      return jsonError(500, {
        code: "TASK_FAILED",
        error: `Novita task failed with status: ${status}`,
        reason: taskData?.task?.reason,
      });
    }
  }

  return jsonError(504, { code: "POLL_TIMEOUT", error: "Timed out waiting for Novita task" });
}
