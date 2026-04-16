/**
 * Imagen 3 only — server route uses GEMINI_API_KEY (never exposed to browser).
 * First arg kept for API compatibility; ignored.
 */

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
    echo: data.echo,
  };
}

/** @param {string} _apiKey unused (Imagen uses server env) */
export async function generateImage(_apiKey, params) {
  return generateImageViaImagen3(params);
}
