---
title: Open Generative AI — Imagen 3 (Gemini API) 統合
type: spec
project: Open-Generative-AI
stack: Next.js 15, React 19, @google/genai
status: implemented
updated: 2026-04-15
tags:
  - gemini-api
  - imagen-3
  - nextjs
  - observability
---

# Imagen 3 統合仕様（Obsidian / PROJECT_HUB 用）

## 概要

`Open-Generative-AI` をベースに、**テキスト→画像（Text-to-Image）** の一部を **Google Gemini API の Imagen 3**（モデル ID: `imagen-3.0-generate-002`）に差し替えた。API キーは **サーバー専用**（`GEMINI_API_KEY`）、ブラウザには出さない。

## 環境変数

| 変数名 | 必須 | 説明 |
|--------|------|------|
| `GEMINI_API_KEY` | はい | Google AI Studio で発行したキー。`.env.local` にのみ記載。 |

ひな形: リポジトリ直下の `.env.local.example` をコピーして `.env.local` を作成。

## API スキーマ（アプリ内）

### `POST /api/imagen/generate`

**Request (JSON)**

| フィールド | 型 | 必須 | 説明 |
|------------|-----|------|------|
| `prompt` | string | はい | 生成プロンプト |
| `aspect_ratio` | string | いいえ | 既定 `16:9`（要件に合わせ固定運用可） |
| `output_mime_type` | string | いいえ | `image/jpeg` または `image/png`（未指定は `image/jpeg`・公式サンプル準拠） |

**Response (成功 200)**

| フィールド | 型 | 説明 |
|------------|-----|------|
| `ok` | boolean | `true` |
| `id` | string | クライアント側履歴用 ID |
| `url` | string | **Data URL**（`data:image/...;base64,...`）。`<img src>` でそのまま表示可 |
| `mimeType` | string | 画像 MIME |

**Response（エラー）**

| HTTP | `code` 例 | `userMessage`（ユーザー向け） |
|------|-----------|-------------------------------|
| 429 | `RATE_LIMIT` | APIの制限に達しました。しばらく待ってから再試行してください。 |
| 400 | `SAFETY_BLOCKED` 等 | プロンプトがポリシーによりブロックされました。 |
| 500 | `IMAGEN_FAILED` 等 | 生成失敗（詳細はサーバーログ） |

## フロントエンド接続

- `packages/studio/src/muapi.js` の `generateImage` が、モデル `imagen-3.0-generate-002`（または `provider: google-imagen`）のとき **`fetch` で上記 API のみ** を呼ぶ。
- MuAPI キーは不要（Imagen 経路では未使用）。既存の他モデルは従来どおり MuAPI。

## エラーハンドリング方針

- **429**: SDK / エラーメッセージから判定し、日本語の固定メッセージを返す。
- **安全・モデレーション**: 空画像・`raiFilteredReason`・400 系のキーワードを `SAFETY_BLOCKED` 系として扱い、ユーザーにはポリシー文言を表示。
- **ログ**: `console.error` に詳細（スタック・レスポンス断片）を残す（ローカル高スペック前提で詳細優先）。

## 変更ファイル一覧

| パス | 内容 |
|------|------|
| `app/api/imagen/generate/route.js` | Imagen 3 呼び出し |
| `packages/studio/src/muapi.js` | Imagen 分岐 + `generateImageViaImagen3` |
| `packages/studio/src/models.js` | t2i 先頭に Imagen 3 モデル定義 |
| `packages/studio/src/components/ImageStudio.jsx` | エラー表示文字数の拡張 |

## 今後の拡張アイデア

- **MIME 選択 UI**: フロントに `output_mime_type` を渡すドロップダウンを追加。
- **アスペクト比**: 仕様では `16:9` 固定だが、Imagen がサポートする他比率を `models.js` の `enum` と API に同期。
- **Electron ビルド**: 同一オリジンでない場合は `fetch` のベース URL を環境変数化。
- **監視**: 429 時のリトライバックオフ（指数バックオフ + 最大回数）。
- **Observability**: 構造化ログ（JSON）で `requestId` を付与。

## 参考リンク

- [Gemini API — Imagen](https://ai.google.dev/gemini-api/docs/imagen)
- [モデル: Imagen 3](https://docs.cloud.google.com/vertex-ai/generative-ai/docs/models/imagen/3-0-generate-002)（Vertex 側の説明・パラメータ整合の参考）
