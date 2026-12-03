// Single source of truth for the ~75 s Family Cookbook showcase video (English + Lebanese Arabic).
// On-screen labels are verified against web/src/i18n/en.ts and web/src/i18n/ar.ts.

export type VideoLang = 'en' | 'ar';

/** Pinned Gemini TTS model (checked on ai.google.dev, Dec 2026). */
export const TTS_MODEL = 'gemini-3.8-flash-tts';

/** Warm, friendly narrator voices (prebuilt voices supported by gemini-3.8-flash-tts). */
export const TTS_VOICES: Record<VideoLang, { voiceName: string; style: string; languageCode?: string }> = {
  en: {
    voiceName: 'Sulafat',
    languageCode: 'en-US',
    style:
      'Warm, calm, friendly family-kitchen narrator speaking at a steady, even, unhurried pace from start to finish — clear and conversational, never rushing or accelerating.',
  },
  ar: {
    voiceName: 'Sulafat',
    // Omit languageCode for Arabic (Gemini 3.8 auto-detects Arabic; ar-LB is not an official BCP-47 code
    // in Gemini TTS and risks HTTP 400). Use a clear Beirut persona + pronunciation cues in speechMetadata.style.
    style:
      'Warm, calm, welcoming host from Beirut speaking natural everyday Lebanese Arabic at a steady, even, unhurried pace throughout — soft glottal stop for ق, Beiruti vowels and cadence, never Modern Standard Arabic (Fusha) and never rushing. Pronounce English names like Family Cookbook and Safari naturally.',
  },
};

export interface SubtitleChunk {
  /** Relative fraction of the scene's spoken audio when this chunk starts (0..1). */
  startFrac: number;
  /** Relative fraction of the scene's spoken audio when this chunk ends (0..1). */
  endFrac: number;
  /** Max 2 lines, rendered at >= 52 px on 1080x1920. */
  lines: string[];
}

export interface VideoScene {
  id:
    | 'home'
    | 'filters_recipe'
    | 'languages'
    | 'photo_import'
    | 'other_imports'
    | 'install_android'
    | 'install_ios'
    | 'outro';
  /** Approximate target duration (seconds) when running without live TTS; real TTS overrides this. */
  targetSec: number;
  /** Minimum visual hold (seconds) so UI actions never feel rushed even if VO is short. */
  minSec: number;
  /** Short breathing pause before speech starts inside the scene. */
  leadSec: number;
  /** Short breathing pause after speech ends inside the scene. */
  tailSec: number;
  vo: Record<VideoLang, string>;
  subs: Record<VideoLang, SubtitleChunk[]>;
}

export const SCENES: VideoScene[] = [
  {
    id: 'home',
    targetSec: 6,
    minSec: 5.5,
    leadSec: 0.4,
    tailSec: 0.6,
    vo: {
      en: "This is our Family Cookbook — all the family's recipes in one place.",
      ar: 'هيدا كتاب طبخ العيلة – كل وصفات العيلة بمحل واحد.',
    },
    subs: {
      en: [
        {
          startFrac: 0,
          endFrac: 1,
          lines: ['This is our Family Cookbook —', "all the family's recipes in one place."],
        },
      ],
      ar: [
        {
          startFrac: 0,
          endFrac: 1,
          lines: ['هيدا كتاب طبخ العيلة –', 'كل وصفات العيلة بمحل واحد.'],
        },
      ],
    },
  },
  {
    id: 'filters_recipe',
    targetSec: 15,
    minSec: 13.0,
    leadSec: 0.3,
    tailSec: 0.8,
    vo: {
      en: 'Every recipe is sorted automatically with labels — like vegetarian or quick — so you find the right one in seconds. Open it, change the servings — the amounts adjust automatically.',
      ar: 'كل وصفة بتتصنّف أوتوماتيكياً بتصنيفات – متل نباتي أو سريعة – وهيك بتلاقي اللي بدّك ياه بثواني. افتحها، وغيّر عدد الحصص – والكميات بتتعدّل لحالها.',
    },
    subs: {
      en: [
        {
          startFrac: 0,
          endFrac: 0.36,
          lines: ['Every recipe is sorted automatically', 'with labels — like vegetarian or quick —'],
        },
        {
          startFrac: 0.36,
          endFrac: 0.62,
          lines: ['so you find the right one in seconds.'],
        },
        {
          startFrac: 0.62,
          endFrac: 1,
          lines: ['Open it, change the servings —', 'the amounts adjust automatically.'],
        },
      ],
      ar: [
        {
          startFrac: 0,
          endFrac: 0.38,
          lines: ['كل وصفة بتتصنّف أوتوماتيكياً بتصنيفات –', 'متل نباتي أو سريعة –'],
        },
        {
          startFrac: 0.38,
          endFrac: 0.64,
          lines: ['وهيك بتلاقي اللي بدّك ياه بثواني.'],
        },
        {
          startFrac: 0.64,
          endFrac: 1,
          lines: ['افتحها، وغيّر عدد الحصص –', 'والكميات بتتعدّل لحالها.'],
        },
      ],
    },
  },
  {
    id: 'languages',
    targetSec: 7.5,
    minSec: 7.0,
    leadSec: 0.3,
    tailSec: 0.6,
    vo: {
      en: 'Every recipe comes in English, German and Arabic — and the original is always there too.',
      ar: 'كل وصفة موجودة بالعربي والإنكليزي والألماني – والأصل دايماً معها.',
    },
    subs: {
      en: [
        {
          startFrac: 0,
          endFrac: 0.55,
          lines: ['Every recipe comes in English,', 'German and Arabic —'],
        },
        {
          startFrac: 0.55,
          endFrac: 1,
          lines: ['and the original is always there too.'],
        },
      ],
      ar: [
        {
          startFrac: 0,
          endFrac: 0.58,
          lines: ['كل وصفة موجودة بالعربي', 'والإنكليزي والألماني –'],
        },
        {
          startFrac: 0.58,
          endFrac: 1,
          lines: ['والأصل دايماً معها.'],
        },
      ],
    },
  },
  {
    id: 'photo_import',
    targetSec: 9.5,
    minSec: 8.8,
    leadSec: 0.3,
    tailSec: 0.8,
    vo: {
      en: 'New recipe? Just take a photo of the page from a book or notebook — the AI reads the rest.',
      ar: 'عندك وصفة جديدة؟ صوّر الصفحة من الكتاب أو الدفتر – والباقي بيقراه الذكاء الاصطناعي.',
    },
    subs: {
      en: [
        {
          startFrac: 0,
          endFrac: 0.55,
          lines: ['New recipe? Just take a photo', 'from a book or notebook —'],
        },
        {
          startFrac: 0.55,
          endFrac: 1,
          lines: ['the AI reads the rest.'],
        },
      ],
      ar: [
        {
          startFrac: 0,
          endFrac: 0.52,
          lines: ['عندك وصفة جديدة؟ صوّر الصفحة', 'من الكتاب أو الدفتر –'],
        },
        {
          startFrac: 0.52,
          endFrac: 1,
          lines: ['والباقي بيقراه الذكاء الاصطناعي.'],
        },
      ],
    },
  },
  {
    id: 'other_imports',
    targetSec: 6,
    minSec: 5.2,
    leadSec: 0.3,
    tailSec: 0.6,
    vo: {
      en: 'Or share a link — or simply say the recipe out loud.',
      ar: 'أو شارك رابط – أو احكي الوصفة بصوتك وبس.',
    },
    subs: {
      en: [
        {
          startFrac: 0,
          endFrac: 1,
          lines: ['Or share a link —', 'or simply say the recipe out loud.'],
        },
      ],
      ar: [
        {
          startFrac: 0,
          endFrac: 1,
          lines: ['أو شارك رابط –', 'أو احكي الوصفة بصوتك وبس.'],
        },
      ],
    },
  },
  {
    id: 'install_android',
    targetSec: 9.5,
    minSec: 9.0,
    leadSec: 0.3,
    tailSec: 0.6,
    vo: {
      en: "To use it like an app on Android, tap 'Install app' and follow the quick menu steps. After that, you can share recipes here from any app.",
      ar: 'لتستعمله متل أي تطبيق عالأندرويد، اكبس «تثبيت التطبيق» واتّبع الخطوات السريعة. وبعدها فيك تشارك وصفات لهون من أي تطبيق.',
    },
    subs: {
      en: [
        {
          startFrac: 0,
          endFrac: 0.52,
          lines: ['On Android, tap “Install app”', 'and follow the quick menu steps.'],
        },
        {
          startFrac: 0.52,
          endFrac: 1,
          lines: ['Then you can share recipes here', 'from any app.'],
        },
      ],
      ar: [
        {
          startFrac: 0,
          endFrac: 0.54,
          lines: ['عالأندرويد، اكبس «تثبيت التطبيق»', 'واتّبع الخطوات السريعة.'],
        },
        {
          startFrac: 0.54,
          endFrac: 1,
          lines: ['وبعدها فيك تشارك وصفات لهون', 'من أي تطبيق.'],
        },
      ],
    },
  },
  {
    id: 'install_ios',
    targetSec: 8.5,
    minSec: 7.2,
    leadSec: 0.3,
    tailSec: 0.6,
    vo: {
      en: "On iPhone, open the page in Safari, tap the Share button, then 'Add to Home Screen'.",
      ar: 'عالآيفون، افتح الصفحة بـ Safari، اكبس على زر المشاركة، وبعدين «إضافة إلى الشاشة الرئيسية».',
    },
    subs: {
      en: [
        {
          startFrac: 0,
          endFrac: 0.5,
          lines: ['On iPhone, open the page in Safari,'],
        },
        {
          startFrac: 0.5,
          endFrac: 1,
          lines: ['tap Share, then “Add to Home Screen”.'],
        },
      ],
      ar: [
        {
          startFrac: 0,
          endFrac: 0.48,
          lines: ['عالآيفون، افتح الصفحة بـ Safari،'],
        },
        {
          startFrac: 0.48,
          endFrac: 1,
          lines: ['اكبس زر المشاركة، وبعدين', '«إضافة إلى الشاشة الرئيسية».'],
        },
      ],
    },
  },
  {
    id: 'outro',
    targetSec: 4.5,
    minSec: 4.2,
    leadSec: 0.35,
    tailSec: 1.0,
    vo: {
      en: 'And off you go — enjoy your meal!',
      ar: 'ويلّا – صحتين وعافية!',
    },
    subs: {
      en: [
        {
          startFrac: 0,
          endFrac: 1,
          lines: ['And off you go — enjoy your meal!'],
        },
      ],
      ar: [
        {
          startFrac: 0,
          endFrac: 1,
          lines: ['ويلّا – صحتين وعافية!'],
        },
      ],
    },
  },
];

/** Exact on-screen labels from web/src/i18n/en.ts & ar.ts used by Playwright selectors. */
export const UI_LABELS: Record<
  VideoLang,
  {
    filters: string;
    vegetarian: string;
    quick: string;
    searchHummus: string;
    hummusTitle: string;
    showOriginal: string;
    originalPhotos: string;
    addRecipe: string;
    tabPhotos: string;
    tabLink: string;
    tabVoice: string;
    saveRecipe: string;
    installButton: string;
    submitPhotos: string;
    homeTitle: string;
    endSub: string;
  }
> = {
  en: {
    filters: 'Filters',
    vegetarian: 'Vegetarian',
    quick: 'Quick',
    searchHummus: 'Hummus',
    hummusTitle: 'Hummus with tahini',
    showOriginal: 'Original',
    originalPhotos: 'Original pages',
    addRecipe: 'Add a recipe',
    tabPhotos: 'Photos',
    tabLink: 'Link or text',
    tabVoice: 'Speak it',
    saveRecipe: 'Save recipe',
    installButton: 'Install app',
    submitPhotos: 'Read recipe',
    homeTitle: 'Family Cookbook',
    endSub: 'All your family recipes in one place',
  },
  ar: {
    filters: 'الفلاتر',
    vegetarian: 'نباتي',
    quick: 'سريعة',
    searchHummus: 'حمّص',
    hummusTitle: 'حمّص بطحينة',
    showOriginal: 'الأصل',
    originalPhotos: 'الصفحات الأصلية',
    addRecipe: 'إضافة وصفة',
    tabPhotos: 'صور',
    tabLink: 'رابط أو نص',
    tabVoice: 'احكي الوصفة',
    saveRecipe: 'احفظ الوصفة',
    installButton: 'تثبيت التطبيق',
    submitPhotos: 'اقرا الوصفة',
    homeTitle: 'كتاب طبخ العيلة',
    endSub: 'كل وصفات العيلة بمحل واحد',
  },
};
