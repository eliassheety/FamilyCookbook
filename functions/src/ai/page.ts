// HTML page → structured info for the model (meta tags, social caption, visible text, JSON-LD).
import * as cheerio from 'cheerio';
import { isGoodJsonLd, parseRecipeJsonLd, type JsonLdRecipe } from './jsonld';
import { platformOf, type Platform } from './url';

export interface PageInfo {
  url: string;
  platform: Platform;
  title?: string;
  description?: string;
  image?: string;
  siteName?: string;
  /** Account / channel name if detectable (e.g. Instagram handle). */
  author?: string;
  /** Social caption (from og:description etc.). */
  caption?: string;
  /** Visible main text (non-social pages), truncated. */
  text?: string;
  jsonLd?: JsonLdRecipe;
  hasGoodJsonLd: boolean;
}

export const MAX_PAGE_TEXT = 15_000;

const clean = (s: string | undefined) => (s ?? '').replace(/\s+/g, ' ').trim() || undefined;

function absolutize(src: string | undefined, base: string): string | undefined {
  if (!src) return undefined;
  try {
    return new URL(src, base).toString();
  } catch {
    return undefined;
  }
}

/**
 * Instagram og:description looks like
 *   `1,234 likes, 56 comments - someuser on March 3, 2025: "caption…"`
 * og:title like `Some Name on Instagram: "caption…"`.
 */
export function parseInstagramMeta(desc?: string, title?: string): { author?: string; caption?: string } {
  const d = desc?.trim() ?? '';
  const m = /^[\d.,\sKkMm]+likes?,\s*[\d.,\sKkMm]+comments?\s*[-–]\s*([\w.]+)\s+(?:on|am)\s+[^:]{3,40}:\s*["“]?([\s\S]*?)["”]?\s*\.?$/i.exec(d);
  if (m) return { author: '@' + m[1], caption: m[2].trim() };
  const t = /^(.*?)\s+(?:on|auf)\s+Instagram:\s*["“]?([\s\S]*?)["”]?$/i.exec(title?.trim() ?? '');
  if (t) return { author: t[1].trim(), caption: t[2].trim() || d || undefined };
  return { caption: d || undefined };
}

function visibleText($: cheerio.CheerioAPI): string {
  $('script, style, noscript, svg, iframe, nav, header, footer, aside, form, button, template, [aria-hidden="true"]').remove();
  $('.comments, #comments, .cookie, .cookies, .newsletter, .advert, .ad, .ads, .related').remove();
  const root =
    $('[itemtype*="schema.org/Recipe"]').first().length ? $('[itemtype*="schema.org/Recipe"]').first()
    : $('article').first().length ? $('article').first()
    : $('main').first().length ? $('main').first()
    : $('body');
  root.find('br').replaceWith('\n');
  root.find('p, li, h1, h2, h3, h4, h5, h6, tr, div, section, dd, dt').each((_, el) => {
    $(el).append('\n');
  });
  root.find('li').each((_, el) => {
    $(el).prepend('• ');
  });
  return root
    .text()
    .replace(/[ \t ]+/g, ' ')
    .replace(/ *\n[ \n]*/g, '\n')
    .trim()
    .slice(0, MAX_PAGE_TEXT);
}

export function parsePage(html: string, url: string): PageInfo {
  const platform = platformOf(url);
  const jsonLds = parseRecipeJsonLd(html);
  const jsonLd = jsonLds[0];
  const $ = cheerio.load(html);
  const meta = (...names: string[]) => {
    for (const n of names) {
      const v = $(`meta[property="${n}"]`).attr('content') ?? $(`meta[name="${n}"]`).attr('content');
      if (v && v.trim()) return v.trim();
    }
    return undefined;
  };
  const title = clean(meta('og:title', 'twitter:title') ?? $('title').first().text());
  const description = meta('og:description', 'twitter:description', 'description');
  const image = absolutize(jsonLd?.image ?? meta('og:image', 'og:image:url', 'twitter:image'), url);
  const siteName = clean(meta('og:site_name', 'application-name'));

  const info: PageInfo = { url, platform, title, description: clean(description), image, siteName, jsonLd, hasGoodJsonLd: isGoodJsonLd(jsonLd) };

  if (platform === 'web') {
    info.author = jsonLd?.author ?? clean(meta('author', 'article:author'));
    if (!info.hasGoodJsonLd) info.text = visibleText($);
  } else {
    // Social pages: the body is mostly app shell; the caption lives in meta tags.
    if (platform === 'instagram') {
      const ig = parseInstagramMeta(description, title);
      info.author = ig.author;
      info.caption = ig.caption;
    } else {
      info.caption = description?.trim() || undefined;
      info.author =
        clean(meta('og:video:director', 'author')) ??
        clean($('link[itemprop="name"]').attr('content')) ??
        (platform === 'tiktok' ? /@[\w.]+/.exec(url)?.[0] : undefined);
    }
    // YouTube/TikTok sometimes embed the full description in JSON; grab a longer one if present.
    if (platform === 'youtube') {
      const m = /"shortDescription":"((?:[^"\\]|\\.){20,})"/.exec(html);
      if (m) {
        try {
          info.caption = JSON.parse(`"${m[1]}"`) as string;
        } catch {
          /* keep og:description */
        }
      }
    }
    if (platform === 'tiktok') {
      const m = /"desc":"((?:[^"\\]|\\.){20,})"/.exec(html);
      if (m && (!info.caption || m[1].length > info.caption.length)) {
        try {
          info.caption = JSON.parse(`"${m[1]}"`) as string;
        } catch {
          /* ignore */
        }
      }
    }
  }
  return info;
}

/** Generic login-wall / boilerplate captions that carry no recipe. */
const JUNK_CAPTION = /^(log ?in|sign ?up|create an account|see instagram photos and videos|watch .* on tiktok|tiktok - make your day|enjoy the videos and music you love)/i;

/** Is there anything worth sending to the model? */
export function hasUsableContent(p: PageInfo): boolean {
  if (p.hasGoodJsonLd) return true;
  if (p.jsonLd && (p.jsonLd.ingredients.length || p.jsonLd.instructions.length)) return true;
  if (p.platform !== 'web') {
    const c = p.caption ?? '';
    return c.length >= 40 && !JUNK_CAPTION.test(c);
  }
  return (p.text?.length ?? 0) >= 200;
}
