/** Public iCloud link to the "Ins Familienkochbuch" Apple Shortcut. Empty → the app shows manual setup steps. */
export const SHORTCUT_ICLOUD_URL = '';

export const FUNCTIONS_REGION = 'europe-west3';

/** Upload limits (see docs/ARCHITECTURE.md). */
export const IMPORT_MAX_EDGE = 2000; // px, keeps handwriting legible; the server shrinks further for the AI
export const IMPORT_JPEG_QUALITY = 0.9;
export const DISPLAY_MAX_EDGE = 1600; // px, comment + main photos
export const DISPLAY_JPEG_QUALITY = 0.8;
export const MAX_IMPORT_PHOTOS = 10;
export const MAX_IMPORT_PDFS = 3;
export const MAX_IMPORT_PDF_BYTES = 15 * 1024 * 1024;
export const MAX_IMPORT_AUDIO = 5;
export const MAX_COMMENT_PHOTOS = 4;
