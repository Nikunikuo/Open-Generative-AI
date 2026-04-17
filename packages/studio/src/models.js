/**
 * @see https://ai.google.dev/gemini-api/docs/image-generation?hl=ja
 * Nano Banana 2 = gemini-3.1-flash-image-preview / Pro = gemini-3-pro-image-preview / 標準 = gemini-2.5-flash-image
 */

export const DEFAULT_IMAGE_MODEL_ID = "gemini-3.1-flash-image-preview";

export const t2iModels = [
  {
    id: "novita-sdxl-base",
    name: "Novita · SDXL Base 1.0",
    provider: "novita-txt2img",
    inputs: { aspect_ratio: { default: "16:9" } },
  },
  {
    id: "novita-animagine-xl-v31",
    name: "Novita · Animagine XL V3.1",
    provider: "novita-txt2img",
    inputs: { aspect_ratio: { default: "16:9" } },
  },
  {
    id: "gemini-3.1-flash-image-preview",
    name: "Nano Banana 2",
    provider: "gemini-native-image",
    inputs: { aspect_ratio: { default: "16:9" } },
  },
  {
    id: "gemini-3-pro-image-preview",
    name: "Nano Banana Pro",
    provider: "gemini-native-image",
    inputs: { aspect_ratio: { default: "16:9" } },
  },
  {
    id: "gemini-2.5-flash-image",
    name: "Nano Banana",
    provider: "gemini-native-image",
    inputs: { aspect_ratio: { default: "16:9" } },
  }
];

export const i2iModels = [];

export function getModelById(id) {
  return t2iModels.find((m) => m.id === id) ?? null;
}

/** 公式ページ記載の aspectRatio 候補に合わせる */
export function getAspectRatiosForModel() {
  return [
    "1:1",
    "2:3",
    "3:2",
    "3:4",
    "4:3",
    "4:5",
    "5:4",
    "9:16",
    "16:9",
    "21:9",
    "1:4",
    "4:1",
    "1:8",
    "8:1",
  ];
}

export function getResolutionsForModel() {
  return [];
}

export function getQualityFieldForModel() {
  return null;
}

export function getAspectRatiosForI2IModel() {
  return [];
}

export function getResolutionsForI2IModel() {
  return [];
}

export function getQualityFieldForI2IModel() {
  return null;
}

export function getMaxImagesForI2IModel() {
  return 0;
}
