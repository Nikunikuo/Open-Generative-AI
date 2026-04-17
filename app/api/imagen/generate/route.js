/**
 * Gemini API 画像生成（Nano Banana / 参照画像サポート）
 * @see https://ai.google.dev/gemini-api/docs/image-generation?hl=ja
 */
import { GoogleGenAI } from "@google/genai";
import fs from 'fs';
import path from 'path';
import sharp from 'sharp';

export const runtime = "nodejs";
export const maxDuration = 300;

const DEFAULT_GEMINI_IMAGE_MODEL = "gemini-3.1-flash-image-preview";

function jsonError(status, body, logDetail) {
  if (logDetail !== undefined) {
    console.error("[api/imagen/generate]", logDetail);
  }
  return Response.json(body, { status });
}

/** generateContent 応答から最初のインライン画像を取り出す */
function extractInlineImageFromContent(response) {
  const parts = response.candidates?.[0]?.content?.parts;
  if (!parts?.length) return null;
  for (const part of parts) {
    const id = part.inlineData;
    if (id?.data && id.mimeType) {
      return { mime: id.mimeType, dataUrl: `data:${id.mimeType};base64,${id.data}` };
    }
  }
  return null;
}

export async function POST(request) {
  const key = process.env.GEMINI_API_KEY;
  if (!key?.trim()) {
    return jsonError(
      500,
      { code: "MISSING_API_KEY", error: "GEMINI_API_KEY is not set on the server" },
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
  const negativePromptStr = (typeof body.negative_prompt === "string" && body.negative_prompt.trim()) ? body.negative_prompt.trim() : "";
  if (!prompt) {
    return jsonError(400, { code: "MISSING_PROMPT", error: "prompt is required" }, "Missing prompt");
  }

  const aspectRatio = typeof body.aspect_ratio === "string" ? body.aspect_ratio : "16:9";
  const modelIdRaw = (typeof body.model === "string" && body.model.trim()) || process.env.GEMINI_IMAGE_MODEL?.trim() || DEFAULT_GEMINI_IMAGE_MODEL;

  const ai = new GoogleGenAI({ apiKey: key.trim() });
  const references = Array.isArray(body.references) ? body.references : [];
  const charRefs = references.filter((r) => r && r.type === "character");

  /** dataUrl 欠落・履歴から復元された参照などで undefined になり得る */
  function base64FromDataUrl(dataUrl) {
    if (typeof dataUrl !== "string" || !dataUrl.includes(",")) return null;
    const b64 = dataUrl.split(",")[1];
    return b64 || null;
  }

  // ─── Step 0: Negative Prompt to Positive Constraint Translation (Pre-processing) ───
  let positiveConstraintText = "";
  if (negativePromptStr) {
      try {
          const preProcessResp = await ai.models.generateContent({
              model: "gemini-2.5-flash",
              contents: `あなたはプロのアートディレクター兼プロンプターです。ユーザーが指定した以下の「排除したいネガティブ要素」を、画像生成モデルが絶対に誤認して書き込まないような【肯定的な制約（空間指示・状態指示）】のみに翻訳して、簡潔な1文で出力してください。「〜を描かない」などの表現は避け、「〜が完全にない状態にする」「〜の代わりに〇〇だけを描く」などのポジティブ表現のルールにしてください。

ユーザーの指定: ${negativePromptStr}`,
              config: { temperature: 0.1 }
          });
          positiveConstraintText = preProcessResp.text || "";
      } catch (e) {
          console.error("Failed to translate negative prompt to positive constraint", e);
      }
  }

  // ─── Step 1: Payload Sandwich Formatting ───
  let finalContents = [];
  
  if (references.length > 0) {
      finalContents.push({ text: "【生成・デザインの定義基準】\n以下は、今回の画像生成において基準となる設定情報です。" });
      const parts = prompt.split(/(@image\d+)/g);
      
      let charCount = 0;
      let styleCount = 0;
      let ctxCount = 0;

      for (let part of parts) {
          const match = part.match(/^@image(\d+)$/);
          if (match) {
              const ref = references.find(r => r.tag === part);
              if (ref) {
                  const base64Data = base64FromDataUrl(ref.dataUrl);
                  if (!base64Data) continue;
                  if (ref.type === "character") {
                      charCount++;
                      finalContents.push({ text: `\n■ キャラクター絶対参照資料 ${charRefs.length > 1 ? charCount : ""} : ` });
                  } else if (ref.type === "style") {
                      styleCount++;
                      finalContents.push({ text: `\n■ 画風・テクスチャ参照資料 ${styleCount} : ` });
                  } else {
                      ctxCount++;
                      finalContents.push({ text: `\n■ コンテキスト参照画像 ${ctxCount} : ` });
                  }
                  finalContents.push({ inlineData: { data: base64Data, mimeType: ref.mimeType || "image/jpeg" } });
                  ref._used = true;
              }
          }
      }
      for (let ref of references) {
          if (!ref._used) {
              const base64Data = base64FromDataUrl(ref.dataUrl);
              if (!base64Data) continue;
              if (ref.type === "character") {
                  charCount++;
                  finalContents.push({ text: `\n■ キャラクター絶対参照資料 ${charRefs.length > 1 ? charCount : ""} : ` });
              } else if (ref.type === "style") {
                  styleCount++;
                  finalContents.push({ text: `\n■ 画風・テクスチャ参照資料 ${styleCount} : ` });
              } else {
                  ctxCount++;
                  finalContents.push({ text: `\n■ コンテキスト参照画像 ${ctxCount} : ` });
              }
              finalContents.push({ inlineData: { data: base64Data, mimeType: ref.mimeType || "image/jpeg" } });
          }
      }
  }

  // Apply Strict Constraints
  let strictText = "【厳密な禁止事項・厳守事項（必ず守ること）】\n";
  let hasConstraints = false;
  if (charRefs.length > 0) {
      if (charRefs.length === 1) {
          strictText += "・提供されたキャラクター資料のアイデンティティ（顔立ち、髪型、体型、特徴的なディテール）を「同一人物に見えるレベルで」完全に維持・踏襲すること。\n";
      } else {
          strictText += "・プロンプト内で指定された画像タグ（@image1等）に対応する各キャラクターは、それぞれの参照資料のアイデンティティ（顔立ち・髪型など）を完全に個別に維持・踏襲し、正確に描写・描き分けること。\n";
      }
      hasConstraints = true;
  }
  if (positiveConstraintText) {
      strictText += `・画面構成上の絶対ルール: ${positiveConstraintText.trim()}\n`;
      hasConstraints = true;
  } else if (negativePromptStr) {
      // Fallback
      strictText += `・以下の要素は絶対に描写してはいけません（完全に排除してください）: ${negativePromptStr}\n`;
      hasConstraints = true;
  }
  if (hasConstraints) finalContents.push({ text: "\n" + strictText });

  const cleanPrompt = prompt.replace(/@image\d+/g, "").trim();
  finalContents.push({ text: "\n【シーンの生成指示】\n上記の基準と厳守事項をすべて反映した上で、以下のシーンを高品質に描画してください：\n" + cleanPrompt });

  // ─── Step 2: Verification Loop (Up to 3 attempts if character is referenced) ───
  const hasCharRef = references.some(r => r.type === "character");
  const MAX_ATTEMPTS = hasCharRef ? 3 : 1;
  let attempt = 0;
  let bestImg = null;

  while (attempt < MAX_ATTEMPTS) {
      attempt++;
      try {
          const response = await ai.models.generateContent({
              model: modelIdRaw,
              contents: finalContents,
              config: {
                  responseModalities: ["TEXT", "IMAGE"],
                  imageConfig: { aspectRatio },
              },
          });

          const blocked = response.promptFeedback?.blockReason;
          if (blocked) {
              if (attempt === MAX_ATTEMPTS) return jsonError(400, { code: "PROMPT_BLOCKED", error: String(blocked) }, "Blocked");
              continue;
          }

          const img = extractInlineImageFromContent(response);
          if (!img) {
              if (attempt === MAX_ATTEMPTS) return jsonError(400, { code: "NO_IMAGE", error: "No image" }, "No image");
              continue;
          }

          bestImg = img; // Fallback image

          if (MAX_ATTEMPTS > 1) {
              const charRefsForCheck = charRefs;
              // Call Gemini 2.5 Pro to verify identity
              const verifyPayload = [
                  { text: `あなたはプロのアニメーター・アートディレクターです。ユーザーは以下のプロンプト指示で画像生成を発注しました：\n『${cleanPrompt}』\n\n提供された「元のキャラクター設定資料${charRefsForCheck.length > 1 ? "群" : ""}」と「今回生成された出力画像」を見比べてください。\nプロンプトの文脈を踏まえて、画面内に指定されたすべてのキャラクターが、それぞれ対応する設定資料と「同一人物として許容できるレベルで」正確に維持・描き分けられているか判定してください。\n\n【重要な判定基準】\n顔立ちや髪型など「キャラクターの核となるアイデンティティ」が維持されているかを最も重視してください。もしプロンプトで「服装の変更（水着や宇宙服など）」「ポーズ」「独自のシチュエーション」が指示されていた場合、設定資料と服装が全く違っていても同一人物と見なして合格（pass: true）としてください。` + (negativePromptStr ? `また、「${negativePromptStr}」が描かれてしまっていないかどうかも確認してください。` : '') + '\n純粋なJSON形式で {"pass": true 又は false, "reason": "合格理由または不合格箇所と修正指示の簡潔な説明"} とだけ出力してください。' },
                  { text: `▼ 元のキャラクター設定資料${charRefsForCheck.length > 1 ? "群" : ""}` }
              ];
              
              charRefsForCheck.forEach((cr, idx) => {
                  if (charRefsForCheck.length > 1) verifyPayload.push({ text: `資料 ${idx + 1}:` });
                  verifyPayload.push({ inlineData: { data: cr.dataUrl.split(",")[1], mimeType: cr.mimeType || "image/jpeg" } });
              });

              verifyPayload.push({ text: "▼ 今回生成された出力画像" });
              verifyPayload.push({ inlineData: { data: img.dataUrl.split(",")[1], mimeType: img.mime } });

              const vResp = await ai.models.generateContent({
                  model: "gemini-2.5-pro",
                  contents: verifyPayload,
                  config: { responseMimeType: "application/json", temperature: 0.2 }
              });

              const vText = vResp.text || "";
              let vResult = { pass: true, reason: "" };
              try {
                  vResult = JSON.parse(vText.trim());
              } catch (e) {
                  // JSON parse fail means we just accept it
              }

              const saveAndReturn = async (imageData) => {
                  const base64Data = imageData.dataUrl.split(",")[1];
                  const dirPath = path.join(process.cwd(), "public", "outputs");
                  if (!fs.existsSync(dirPath)) {
                      fs.mkdirSync(dirPath, { recursive: true });
                  }
                  
                  const pngBuffer = await sharp(Buffer.from(base64Data, "base64")).png().toBuffer();
                  const fileName = `gen_${Date.now()}_${Math.random().toString(36).substring(2,7)}.png`;
                  const filePath = path.join(dirPath, fileName);
                  fs.writeFileSync(filePath, pngBuffer);
                  
                  return Response.json({
                      ok: true,
                      id: `gemini-${Date.now()}`,
                      url: `/outputs/${fileName}`,
                      mimeType: "image/png",
                      echo: { prompt, model: modelIdRaw, aspectRatio, backend: "gemini-native" }
                  });
              };

              if (vResult.pass || attempt === MAX_ATTEMPTS) {
                  return await saveAndReturn(img);
              } else {
                  console.log(`[Validation Failed at Attempt ${attempt}]:`, vResult.reason);
                  finalContents.push({ text: `\n【前回の修正・改善指示】\n前回の出力では以下の問題がありました。次はこのエラーを必ず直してください：\n「${vResult.reason}」` });
              }
          } else {
              const saveAndReturn = async (imageData) => {
                  const base64Data = imageData.dataUrl.split(",")[1];
                  const dirPath = path.join(process.cwd(), "public", "outputs");
                  if (!fs.existsSync(dirPath)) {
                      fs.mkdirSync(dirPath, { recursive: true });
                  }
                  
                  const pngBuffer = await sharp(Buffer.from(base64Data, "base64")).png().toBuffer();
                  const fileName = `gen_${Date.now()}_${Math.random().toString(36).substring(2,7)}.png`;
                  const filePath = path.join(dirPath, fileName);
                  fs.writeFileSync(filePath, pngBuffer);
                  
                  return Response.json({
                      ok: true,
                      id: `gemini-${Date.now()}`,
                      url: `/outputs/${fileName}`,
                      mimeType: "image/png",
                      echo: { prompt, model: modelIdRaw, aspectRatio, backend: "gemini-native" }
                  });
              };
              return await saveAndReturn(img);
          }
      } catch (err) {
          const status = err?.status ?? err?.statusCode ?? err?.code;
          const msg = String(err?.message || err);
          console.error("[api/imagen/generate] SDK error:", msg);
          
          if (attempt === MAX_ATTEMPTS) {
              if (status === 429 || /429|RESOURCE_EXHAUSTED|quota/i.test(msg)) {
                  return jsonError(429, { code: "RATE_LIMIT", error: msg, userMessage: "API制限に達しました。" });
              }
              return jsonError(500, { code: "GEMINI_IMAGE_FAILED", error: msg, userMessage: "画像生成に失敗しました。" });
          }
      }
  }

  if (bestImg) {
      return Response.json({
          ok: true,
          id: `gemini-${Date.now()}`,
          url: bestImg.dataUrl,
          mimeType: bestImg.mime,
          echo: { prompt, model: modelIdRaw, aspectRatio, backend: "gemini-native" }
      });
  }
}
