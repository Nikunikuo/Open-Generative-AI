/**
 * Imagen 3 (Gemini API) — server-side only. GEMINI_API_KEY from env (never sent to browser).
 * @see https://ai.google.dev/gemini-api/docs/imagen
 */

import { GoogleGenAI, PersonGeneration } from "@google/genai";

export const runtime = "nodejs";
export const maxDuration = 300;

const MODEL_ID = "imagen-3.0-generate-002";

function jsonError(status, body, logDetail) {
  if (logDetail !== undefined) {
    console.error("[api/imagen/generate]", logDetail);
  }
  return Response.json(body, { status });
}

export async function POST(request) {
  const key = process.env.GEMINI_API_KEY;
  if (!key?.trim()) {
    return jsonError(
      500,
      {
        code: "MISSING_API_KEY",
        error: "GEMINI_API_KEY is not set on the server",
        userMessage: "サーバー設定エラー: GEMINI_API_KEY がありません。",
      },
      "GEMINI_API_KEY missing",
    );
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonError(400, { code: "BAD_JSON", error: "Invalid JSON body" }, "Invalid JSON");
  }

  const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
  if (!prompt) {
    return jsonError(400, { code: "MISSING_PROMPT", error: "prompt is required" }, "Missing prompt");
  }

  // 既定は公式サンプルに合わせ image/jpeg（PNG もリクエスト可）
  const outputMimeType =
    body.output_mime_type === "image/jpeg" || body.output_mime_type === "image/png"
      ? body.output_mime_type
      : "image/jpeg";

  const aspectRatio = typeof body.aspect_ratio === "string" ? body.aspect_ratio : "16:9";

  // apiKey 明示: Next のサーバーで確実に読む（{} だけでも SDK が GEMINI_API_KEY を拾う場合あり）
  const ai = new GoogleGenAI({ apiKey: key.trim() });

  try {
    const response = await ai.models.generateImages({
      model: MODEL_ID,
      prompt,
      config: {
        numberOfImages: 1,
        aspectRatio,
        outputMimeType,
        personGeneration: PersonGeneration.ALLOW_ADULT,
        includeRaiReason: true,
      },
    });

    const generated = response.generatedImages;
    if (!generated?.length) {
      return jsonError(
        400,
        {
          code: "SAFETY_BLOCKED",
          error: "No image returned (likely filtered)",
          userMessage: "プロンプトがポリシーによりブロックされました。",
        },
        { response: JSON.stringify(response, null, 2).slice(0, 4000) },
      );
    }

    const first = generated[0];
    const rai = first.raiFilteredReason;
    if (rai) {
      return jsonError(
        400,
        {
          code: "SAFETY_BLOCKED",
          error: rai,
          userMessage: "プロンプトがポリシーによりブロックされました。",
        },
        { raiFilteredReason: rai },
      );
    }

    const bytes = first.image?.imageBytes;
    if (!bytes) {
      return jsonError(
        500,
        {
          code: "NO_IMAGE_BYTES",
          error: "No image bytes in response",
          userMessage: "画像データを取得できませんでした。",
        },
        { first: JSON.stringify(first).slice(0, 2000) },
      );
    }

    const mime = first.image?.mimeType || outputMimeType;
    const dataUrl = `data:${mime};base64,${bytes}`;

    return Response.json({
      ok: true,
      id: `imagen-${Date.now()}`,
      url: dataUrl,
      mimeType: mime,
    });
  } catch (err) {
    const status = err?.status ?? err?.statusCode ?? err?.code;
    const msg = String(err?.message || err);

    console.error("[api/imagen/generate] SDK error:", {
      message: msg,
      status,
      stack: err?.stack,
      cause: err?.cause,
    });

    if (status === 429 || /429|RESOURCE_EXHAUSTED|quota/i.test(msg)) {
      return jsonError(429, {
        code: "RATE_LIMIT",
        error: msg,
        userMessage:
          "APIの制限に達しました。しばらく待ってから再試行してください。",
      });
    }

    if (status === 400 || /safety|blocked|policy|SAFETY/i.test(msg)) {
      return jsonError(400, {
        code: "SAFETY_OR_BAD_REQUEST",
        error: msg,
        userMessage: "プロンプトがポリシーによりブロックされました。",
      });
    }

    return jsonError(500, {
      code: "IMAGEN_FAILED",
      error: msg,
      userMessage: "画像の生成に失敗しました。コンソールログを確認してください。",
    });
  }
}
