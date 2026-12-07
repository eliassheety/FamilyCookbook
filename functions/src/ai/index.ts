// Public interface of the AI module (see docs/ARCHITECTURE.md "AI module interface").
export { extractRecipe, imageMediaType, isPdfBuffer, MAX_IMAGES, MAX_PDFS, MAX_PDF_BYTES } from './extract';
export { translateRecipeText, translateComment, shouldSkipCommentTranslation, translationTargets } from './translate';
export { assignLabels } from './labels';
export { createAnthropicClient, DEFAULT_MODEL, DEFAULT_MODEL_FAST } from './client';
export { normalizeUrl, findUrls, platformOf, defaultFetchUrl } from './url';
export { parseRecipeJsonLd, parseIsoDuration, parseYield } from './jsonld';
export type { AiClient, AiOptions, AudioClip, ExtractContext, LabelLike, UsageInfo } from './types';
export { estimateNutritionFor, repairNutrition, ingredientLines } from './nutrition';
export {
  DEFAULT_GEMINI_MODEL,
  extractGeminiTranscript,
  transcribeAudioClips,
  normalizeAudioMediaType,
  MAX_AUDIO_CLIPS,
  MAX_AUDIO_BYTES,
  VOICE_NO_KEY_MESSAGE,
} from './transcribe';
