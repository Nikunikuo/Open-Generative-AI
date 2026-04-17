const NOVITA_BASE = "https://api.novita.ai";

/** SDXL 推奨解像度へのマッピング */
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
  if (logDetail !== undefined) console.error("[api/novita/txt2img]", logDetail);
  return Response.json(body, { status });
}

function isTerminalSuccess(status) {
  return status === "TASK_STATUS_SUCCEED" || status === "SUCCESS";
}

function isTerminalFail(status) {
  return status === "TASK_STATUS_FAILED" || status === "FAILED";
}

/** task-result の画像配列（images 優先。古い docs の imgs もフォールバック） */
function imagesFromTaskResult(taskData) {
  if (!taskData || typeof taskData !== "object") return [];
  const root = Array.isArray(taskData.images) ? taskData.images : [];
  if (root.length) return root;
  const legacy = Array.isArray(taskData.imgs) ? taskData.imgs : [];
  if (legacy.length) return legacy;
  return Array.isArray(taskData.task?.images) ? taskData.task.images : [];
}

/** GET /v3/model の応答から checkpoint を名前照合（被写体ゼロ・抽象ノイズは「別モデルが動いている」が典型） */
const checkpointVerifyCache = new Map();

function findCheckpointMatch(models, modelName) {
  const norm = (s) => String(s || "").trim().toLowerCase();
  const want = norm(modelName);
  const wantNoExt = want.replace(/\.safetensors$/i, "").replace(/\.ckpt$/i, "");
  for (const m of models) {
    const api = norm(m?.sd_name_in_api || "");
    const sd = norm(m?.sd_name || "");
    if (api === want || sd === want) return m;
    if (wantNoExt && (api === wantNoExt || sd === wantNoExt)) return m;
    if (wantNoExt && (api.endsWith(wantNoExt) || sd.endsWith(wantNoExt))) return m;
  }
  return null;
}

async function fetchCheckpointPage(apiKey, { cursor, search } = {}) {
  const q = new URLSearchParams({
    "filter.visibility": "public",
    "filter.types": "checkpoint",
    "filter.is_sdxl": "true",
    "pagination.limit": "100",
  });
  if (cursor) q.set("pagination.cursor", cursor);
  if (search) q.set("filter.search", search);
  const url = `${NOVITA_BASE}/v3/model?${q.toString()}`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" } });
  const text = await res.text();
  if (!res.ok) return { models: [], next: null, httpError: res.status };
  try {
    const data = text ? JSON.parse(text) : {};
    return {
      models: Array.isArray(data.models) ? data.models : [],
      next: data.pagination?.next_cursor || null,
      httpError: null,
    };
  } catch {
    return { models: [], next: null, httpError: "parse" };
  }
}

/**
 * カタログ照合は NOVITA_VERIFY_CHECKPOINT=1 のときのみ（毎回の大量 /v3/model は遅延の原因）
 */
async function verifyCheckpointInCatalog(apiKey, modelName) {
  if (process.env.NOVITA_VERIFY_CHECKPOINT !== "1") {
    return { ok: true, skipped: true };
  }
  const cached = checkpointVerifyCache.get(modelName);
  if (cached && Date.now() - cached.at < 3_600_000) return cached;

  const wantNoExt = String(modelName)
    .trim()
    .replace(/\.safetensors$/i, "")
    .replace(/\.ckpt$/i, "");
  const searchTerms = [
    wantNoExt,
    wantNoExt.split("_")[0],
    process.env.NOVITA_CHECKPOINT_SEARCH?.trim(),
  ].filter((x) => x && x.length > 0);

  for (const term of searchTerms) {
    let cursor = null;
    for (let p = 0; p < 4; p++) {
      const { models, next, httpError } = await fetchCheckpointPage(apiKey, { cursor, search: term });
      if (httpError) break;
      const hit = findCheckpointMatch(models, modelName);
      if (hit) {
        const name = String(hit.sd_name_in_api || hit.sd_name || "").trim();
        const result = { ok: true, matched_sd_name_in_api: name, at: Date.now() };
        checkpointVerifyCache.set(modelName, result);
        return result;
      }
      if (!next) break;
      cursor = next;
    }
  }

  let cursor = null;
  for (let page = 0; page < 8; page++) {
    const { models, next, httpError } = await fetchCheckpointPage(apiKey, { cursor, search: undefined });
    if (httpError) break;
    const hit = findCheckpointMatch(models, modelName);
    if (hit) {
      const name = String(hit.sd_name_in_api || hit.sd_name || "").trim();
      const result = { ok: true, matched_sd_name_in_api: name, at: Date.now() };
      checkpointVerifyCache.set(modelName, result);
      return result;
    }
    if (!next) break;
    cursor = next;
  }

  const miss = {
    ok: false,
    reason: "checkpoint_not_found_in_catalog",
    hint: "Novita ダッシュボードの Model で checkpoint の sd_name_in_api を確認し NOVITA_TXT2IMG_MODEL に完全一致させる",
    at: Date.now(),
  };
  checkpointVerifyCache.set(modelName, miss);
  return miss;
}

function parseNovitaDebugRequestInfo(taskData) {
  try {
    const raw = taskData?.extra?.debug_info?.request_info;
    if (typeof raw !== "string" || !raw.trim()) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/** 実際に GPU が使った model / 解像度（送った payload と違うと「何も描かれない」原因の切り分けに使う） */
function summarizeNovitaExecuted(taskData, requested) {
  const d = parseNovitaDebugRequestInfo(taskData);
  if (!d || typeof d !== "object") {
    return { parsed: null, dimension_mismatch: null, debug_info_present: !!taskData?.extra?.debug_info };
  }
  const parsed = {
    model: d.model ?? d.model_name ?? null,
    width: d.width ?? null,
    height: d.height ?? null,
    guidance_scale: d.guidance_scale ?? null,
    num_inference_steps: d.num_inference_steps ?? null,
    sampler_name: d.sampler_name ?? null,
  };
  let dimension_mismatch = null;
  const rw = Number(parsed.width);
  const rh = Number(parsed.height);
  if (
    requested &&
    Number.isFinite(requested.width) &&
    Number.isFinite(requested.height) &&
    Number.isFinite(rw) &&
    Number.isFinite(rh)
  ) {
    if (requested.width !== rw || requested.height !== rh) {
      dimension_mismatch = {
        requested: { w: requested.width, h: requested.height },
        ran: { w: rw, h: rh },
      };
    }
  }
  return { parsed, dimension_mismatch, debug_info_present: true };
}

/** 返却 URL が PNG/JPEG マジックか（壊れたバイト列の切り分け） */
async function probeImageBytes(url) {
  if (!url || process.env.NOVITA_SKIP_IMAGE_PROBE === "1") return null;
  try {
    const r = await fetch(url, { headers: { Range: "bytes=0-31" } });
    const ab = await r.arrayBuffer();
    const buf = new Uint8Array(ab);
    const png =
      buf.length >= 4 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
    const jpeg = buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xd8;
    return { ok: png || jpeg, png, jpeg, httpStatus: r.status, byteLen: buf.length };
  } catch (e) {
    return { ok: false, error: String(e?.message || e) };
  }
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
      // 4xx で HTML/非 JSON のときはリトライしない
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
    // 400 などはリトライせず、Novita の本文をターミナルにそのまま出す
    console.error(
      "[api/novita/txt2img] 【Novita エラー応答】",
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
    return jsonError(
      500,
      { code: "MISSING_API_KEY", error: "NOVITA_API_KEY is not set on the server" },
      "NOVITA_API_KEY missing",
    );
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonError(400, { code: "BAD_JSON", error: "Invalid JSON body" });
  }

  const modelId = typeof body.model === "string" ? body.model.trim() : "";
  console.log("[api/novita/txt2img] Received request for model:", modelId);
  const checkpoint = CHECKPOINT_BY_MODEL_ID[modelId];
  if (!checkpoint) {
    console.error("[api/novita/txt2img] UNKNOWN MODEL:", modelId);
    return jsonError(400, {
      code: "UNKNOWN_NOVITA_MODEL",
      error: `Unknown or disallowed Novita model id: ${modelId || "(empty)"}`,
    });
  }

  const envOverride = process.env.NOVITA_TXT2IMG_MODEL?.trim();
  let modelName = envOverride || checkpoint;

  let checkpointVerifyResult = { ok: true, skipped: true };
  checkpointVerifyResult = await verifyCheckpointInCatalog(apiKey, modelName);
  if (
    process.env.NOVITA_STRICT_CHECKPOINT === "1" &&
    checkpointVerifyResult &&
    !checkpointVerifyResult.ok &&
    !checkpointVerifyResult.skipped
  ) {
    return jsonError(400, {
      code: "CHECKPOINT_NOT_IN_CATALOG",
      error: `Checkpoint not found in Novita catalog: ${modelName}`,
      hint: checkpointVerifyResult.hint,
    });
  }
  if (checkpointVerifyResult?.ok && checkpointVerifyResult.matched_sd_name_in_api) {
    const resolved = String(checkpointVerifyResult.matched_sd_name_in_api).trim();
    if (resolved !== modelName.trim()) {
      console.warn("[api/novita/txt2img] model_name → catalog sd_name_in_api:", resolved, "(was:", modelName, ")");
    }
    modelName = resolved;
  } else if (checkpointVerifyResult && !checkpointVerifyResult.ok && !checkpointVerifyResult.skipped) {
    console.error(
      "[api/novita/txt2img] CHECKPOINT NOT IN CATALOG — may be wrong pipeline / abstract output:",
      modelName,
      checkpointVerifyResult.hint,
    );
  }

  const promptRaw = typeof body.prompt === "string" ? body.prompt.trim() : "";
  if (!promptRaw) {
    return jsonError(400, { code: "MISSING_PROMPT", error: "prompt is required" });
  }

  // Clean prompt: Remove newlines and @image mentions
  const cleanPrompt = promptRaw.replace(/[\r\n]+/g, " ").replace(/@image\d+/g, "").trim();
  const promptInfo = clampRunes(cleanPrompt, 1024);
  const prompt = promptInfo.text;
  if (!prompt) {
    return jsonError(400, {
      code: "MISSING_PROMPT",
      error: "prompt is empty after cleanup",
      userMessage: "プロンプトが空です。内容を入れてください。",
    });
  }
  if (promptInfo.truncated) {
    console.warn(
      "[api/novita/txt2img] prompt truncated to 1024 runes",
      { original: promptInfo.original, clamped: promptInfo.clamped },
    );
  }

  // LoRA: Novita は strength 0〜1。UI で 1.5 まで指定できるとノイズ・白化の原因になり得る（公式例どおり 0.8 前後）
  let loras = [];
  if (Array.isArray(body.loras)) {
    loras = body.loras
      .filter((l) => l?.model_name && String(l.model_name).trim() !== "")
      .map((l) => {
        const strength = Number(
          l.strength !== undefined ? l.strength : l.weight !== undefined ? l.weight : 0.8,
        );
        const s = Number.isFinite(strength) ? Math.min(1, Math.max(0, strength)) : 0.8;
        return { model_name: String(l.model_name).trim(), strength: s };
      })
      .slice(0, 5);
  }

  // ネガ長文は条件潰れで抽象ノイズ化しやすい → 短く（カスタムは body.negative_prompt）
  const negativePromptRaw =
    typeof body.negative_prompt === "string" && body.negative_prompt.trim()
      ? body.negative_prompt.trim()
      : "nsfw, lowres, bad anatomy, bad hands, text, error, watermark, signature, username, worst quality, jpeg artifacts";
  const negativeInfo = clampRunes(negativePromptRaw, 1024);
  const negativePrompt = negativeInfo.text;
  if (negativeInfo.truncated) {
    console.warn(
      "[api/novita/txt2img] negative_prompt truncated to 1024 runes",
      { original: negativeInfo.original, clamped: negativeInfo.clamped },
    );
  }

  const aspectRatio = typeof body.aspect_ratio === "string" ? body.aspect_ratio : "16:9";
  let [width, height] = sizeFromAspect(aspectRatio);
  // SDXL は 1024 前後が安定しやすい

  const responseImageType = (() => {
    if (body.output_mime_type === "image/webp") return "webp";
    if (body.output_mime_type === "image/png") return "png";
    if (process.env.NOVITA_FORCE_JPEG === "1") return "jpeg";
    return "jpeg";
  })();

  const imageNum = Math.min(
    8,
    Math.max(1, Number.isFinite(Number(body.image_num)) ? Number(body.image_num) : 1),
  );

  // Novita 公式 SDXL curl と同系を基本に、Animagine は clip_skip=2 を許容
  const novitaDefaults =
    modelId === "novita-animagine-xl-v31"
        ? {
            steps: Number.isFinite(Number(process.env.NOVITA_ANIMAGINE_STEPS))
              ? Number(process.env.NOVITA_ANIMAGINE_STEPS)
              : 28,
            clip_skip: Number.isFinite(Number(process.env.NOVITA_ANIMAGINE_CLIP_SKIP))
              ? Number(process.env.NOVITA_ANIMAGINE_CLIP_SKIP)
              : 2,
            sampler_name:
              process.env.NOVITA_ANIMAGINE_SAMPLER?.trim() || "Euler a",
            guidance_scale: Number.isFinite(Number(process.env.NOVITA_ANIMAGINE_CFG))
              ? Number(process.env.NOVITA_ANIMAGINE_CFG)
              : 7,
          }
        : {
            steps: 28,
            clip_skip: 1,
            sampler_name: "Euler a",
            guidance_scale: 7.5,
          };

  const novitaRequest = {
    model_name: modelName,
    prompt,
    negative_prompt: negativePrompt,
    width,
    height,
    image_num: imageNum,
    steps: Number.isFinite(Number(body.steps)) ? Number(body.steps) : novitaDefaults.steps,
    guidance_scale: Number.isFinite(Number(body.guidance_scale))
      ? Number(body.guidance_scale)
      : novitaDefaults.guidance_scale,
    // Novita txt2img は request 内に sampler / clip_skip が必要（欠けると 400 になり得る）
    sampler_name:
      typeof body.sampler_name === "string" && body.sampler_name.trim()
        ? body.sampler_name.trim()
        : novitaDefaults.sampler_name,
    clip_skip: Number.isFinite(Number(body.clip_skip))
      ? Number(body.clip_skip)
      : novitaDefaults.clip_skip,
  };

  // 公式 curl 例は seed: -1。未指定時は -1 を明示（省略挙動の差を避ける）
  const seedNum = Number(body.seed);
  novitaRequest.seed = Number.isFinite(seedNum) ? seedNum : -1;

  if (loras.length > 0) {
    novitaRequest.loras = loras;
  }

  if (process.env.NOVITA_SD_VAE?.trim()) {
    novitaRequest.sd_vae = process.env.NOVITA_SD_VAE.trim();
  }

  // NSFW 検出 ON は差し替え・品質低下の原因になり得る（ドキュメント上も別料金）。既定は OFF。
  const enableNsfw =
    body.enable_nsfw_detection === true ||
    process.env.NOVITA_ENABLE_NSFW_DETECTION === "1";

  const payload = {
    extra: {
      response_image_type: responseImageType,
      enable_nsfw_detection: enableNsfw,
    },
    request: novitaRequest,
  };

  const auth = { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" };

  console.log("[api/novita/txt2img] Sending payload to Novita:", JSON.stringify(payload, null, 2));

  let taskId;
  try {
    const { data: submitData } = await fetchJsonWithRetry(
      `${NOVITA_BASE}/v3/async/txt2img`,
      { method: "POST", headers: auth, body: JSON.stringify(payload) },
      { retries: 5 },
    );
    console.log("[api/novita/txt2img] Novita submit response:", JSON.stringify(submitData, null, 2));
    taskId = submitData?.task_id || submitData?.data?.task_id;
    if (!taskId) {
      return jsonError(502, {
        code: "NO_TASK_ID",
        error: "Novita did not return task_id",
        detail: submitData,
      });
    }
  } catch (e) {
    const msg = String(e?.message || e);
    if (e?.rawBody) {
      console.error("[api/novita/txt2img] submit catch rawBody:", e.rawBody?.slice?.(0, 2000));
    }
    return jsonError(e?.httpStatus && e.httpStatus < 500 ? e.httpStatus : 502, {
      code: "NOVITA_SUBMIT_FAILED",
      error: msg,
      userMessage: "Novita への送信に失敗しました。",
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
    } catch (e) {
      console.warn("[api/novita/txt2img] poll transient error", e?.message || e);
      continue;
    }

    const task = taskData?.task || {};
    const status = task.status;

    if (isTerminalSuccess(status)) {
      const images = imagesFromTaskResult(taskData);
      const urls = images.map((img) => img?.image_url).filter(Boolean);
      if (urls.length > 0) {
        const first = images[0];
        const execSummary = summarizeNovitaExecuted(taskData, { width: novitaRequest.width, height: novitaRequest.height });
        if (execSummary.parsed) {
          console.log("[api/novita/txt2img] Novita executed (debug_info):", JSON.stringify(execSummary.parsed));
        }
        if (execSummary.dimension_mismatch) {
          console.error("[api/novita/txt2img] DIMENSION MISMATCH vs request:", execSummary.dimension_mismatch);
        }
        const probe = await probeImageBytes(urls[0]);
        if (probe && probe.ok === false) {
          console.error("[api/novita/txt2img] output URL bytes not PNG/JPEG magic:", probe);
        }
        console.log(
          "[api/novita/txt2img] OK",
          { w: width, h: height, urlLen: urls[0]?.length, image_type: first?.image_type, probe },
        );
        return Response.json({
          ok: true,
          url: urls[0],
          urls,
          id: `novita-${taskId}`,
          task_id: taskId,
          echo: {
            backend: "novita-txt2img",
            model: modelId,
            model_name: modelName,
            response_image_type: responseImageType,
            prompt_runes: promptInfo.clamped,
            prompt_truncated: promptInfo.truncated,
            negative_prompt_runes: negativeInfo.clamped,
            negative_prompt_truncated: negativeInfo.truncated,
            checkpoint_catalog_ok: checkpointVerifyResult?.ok ?? null,
            checkpoint_catalog: checkpointVerifyResult?.matched_sd_name_in_api
              ? { matched_sd_name_in_api: checkpointVerifyResult.matched_sd_name_in_api }
              : checkpointVerifyResult && !checkpointVerifyResult.ok
                ? { warning: checkpointVerifyResult.reason, hint: checkpointVerifyResult.hint }
                : null,
            novita_executed: execSummary.parsed,
            dimension_mismatch: execSummary.dimension_mismatch,
            debug_info_present: execSummary.debug_info_present,
            sd_vae: novitaRequest.sd_vae ?? null,
            sampler_name: novitaRequest.sampler_name ?? null,
            steps: novitaRequest.steps ?? null,
            guidance_scale: novitaRequest.guidance_scale ?? null,
            clip_skip: novitaRequest.clip_skip ?? null,
            nsfw_detection_result: first?.nsfw_detection_result ?? null,
            image_type: first?.image_type ?? null,
            image_probe: probe,
          },
        });
      }
      return jsonError(500, {
        code: "EMPTY_IMAGES",
        error: "Task success but no images returned",
        taskData: taskData ?? null,
      });
    }

    if (isTerminalFail(status)) {
      return jsonError(500, {
        code: "TASK_FAILED",
        error: `Novita task failed with status: ${status}`,
        reason: task.reason,
      });
    }
  }

  return jsonError(504, { code: "POLL_TIMEOUT", error: "Timed out waiting for Novita task" });
}
