/**
 * Imagen 3（Gemini）— GEMINI_API_KEY。Novita — NOVITA_API_KEY（サーバールート）。
 * First API-key arg kept for compatibility; ignored for both backends.
 */

import { getModelById } from "./models.js";

export async function generateImageViaImagen3(params) {
  const outputMime =
    params.output_mime_type === "image/jpeg" || params.output_mime_type === "image/png"
      ? params.output_mime_type
      : "image/jpeg";
  const res = await fetch("/api/imagen/generate", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      prompt: params.prompt,
      aspect_ratio: params.aspect_ratio || "16:9",
      output_mime_type: outputMime,
      references: params.references || [],
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.userMessage || data.error || `HTTP ${res.status}`);
    err.httpStatus = res.status;
    err.code = data.code;
    throw err;
  }
  if (!data.url) {
    throw new Error("No image URL returned by Imagen API");
  }
  return {
    url: data.url,
    id: data.id,
    task_id: data.task_id,
    echo: data.echo,
  };
}

/**
 * Novita v3 async txt2img（`/api/novita/txt2img`）。モデル id はサーバー allowlist と一致必須。
 * @param {object} params
 * @param {Array<{model_name?: string, strength?: number}>} [params.loras]
 */
export async function generateImageViaNovita(params) {
  const modelId = typeof params.model === "string" ? params.model : "";
  const refs = Array.isArray(params.references) ? params.references : [];
  const firstRefWithData = refs.find(
    (r) => typeof r?.dataUrl === "string" && /^data:image\//i.test(r.dataUrl),
  );
  const useImg2Img =
    params.novita_image_mode === "img2img" &&
    Boolean(firstRefWithData?.dataUrl);
  const endpoint = useImg2Img ? "/api/novita/img2img" : "/api/novita/txt2img";

  const res = await fetch(endpoint, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: modelId,
      prompt: params.prompt,
      negative_prompt: params.negative_prompt,
      aspect_ratio: params.aspect_ratio || "16:9",
      output_mime_type: params.output_mime_type || "image/png",
      loras: params.loras,
      image_num: params.quantity || 1,
      image_strength: Number.isFinite(Number(params.img2img_strength))
        ? Number(params.img2img_strength)
        : 0.45,
      reference_data_url: useImg2Img ? firstRefWithData.dataUrl : undefined,
    }),
  });
  const text = await res.text();
  let data = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch (e) {
    console.warn("[muapi] Failed to parse Novita response as JSON:", text.slice(0, 100));
    data = { error: `Invalid Server Response: ${text.slice(0, 50)}...` };
  }

  if (!res.ok) {
    const err = new Error(data.userMessage || data.error || `HTTP ${res.status}`);
    err.httpStatus = res.status;
    err.code = data.code;
    err.task_id = data.task_id;
    throw err;
  }
  if (!data.url) {
    throw new Error("No image URL returned by Novita API");
  }
  return {
    url: data.url,
    id: data.id,
    echo: data.echo,
  };
}

/** @param {string} _apiKey unused (server env) */
export async function generateImage(_apiKey, params) {
  const m = getModelById(params.model);
  if (m?.provider === "novita-txt2img") {
    return generateImageViaNovita(params);
  }
  return generateImageViaImagen3(params);
}
