/**
 * Imagen 3 only — dev: run Next (`npm run dev`) and proxy `/api` → localhost:3000 in vite.config.mjs.
 */

export async function generateImage(params) {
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
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.userMessage || data.error || `HTTP ${res.status}`);
  }
  if (!data.url) {
    throw new Error("No image URL returned");
  }
  return { url: data.url, id: data.id };
}
