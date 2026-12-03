// Email templates (de/en/ar). Pure — unit-tested.
import type { Lang } from '@shared/types';
import { escapeHtml } from '../lib/util';

export interface RenderedMail {
  subject: string;
  text: string;
  html: string;
}

export type MailData =
  | { kind: 'mention'; authorName: string; recipeTitle: string; commentText: string; link: string; photoCid?: string }
  | { kind: 'accessRequest'; email: string; name?: string; note?: string; referredByName?: string; link: string }
  | { kind: 'accessApproved'; link: string }
  | { kind: 'accessDeclined'; email: string }
  | { kind: 'suggestionNew'; suggestedByName: string; recipeTitle: string; message?: string; link: string }
  | { kind: 'suggestionDecided'; recipeTitle: string; accepted: boolean; link: string };

type Copy = { subject: string; lines: string[]; button?: string };

const APP = { de: 'Family Cookbook', en: 'Family Cookbook', ar: 'Family Cookbook' } as const;

function copy(lang: Lang, d: MailData): Copy {
  switch (d.kind) {
    case 'mention':
      return {
        de: { subject: `${d.authorName} hat dich bei „${d.recipeTitle}“ erwähnt`, lines: [`${d.authorName} hat dich in einem Kommentar zu „${d.recipeTitle}“ erwähnt:`], button: 'Kommentar ansehen' },
        en: { subject: `${d.authorName} mentioned you on “${d.recipeTitle}”`, lines: [`${d.authorName} mentioned you in a comment on “${d.recipeTitle}”:`], button: 'View comment' },
        ar: { subject: `${d.authorName} ذكرك بـ «${d.recipeTitle}»`, lines: [`${d.authorName} ذكرك بتعليق على «${d.recipeTitle}»:`], button: 'شوف التعليق' },
      }[lang];
    case 'accessRequest': {
      const who = d.name ? `${d.name} <${d.email}>` : d.email;
      return {
        de: { subject: `Zugangsanfrage: ${d.email}`, lines: [d.referredByName ? `${d.referredByName} möchte ${who} ins Familienkochbuch einladen.` : `${who} bittet um Zugang zum Familienkochbuch.`], button: 'Anfrage prüfen' },
        en: { subject: `Access request: ${d.email}`, lines: [d.referredByName ? `${d.referredByName} would like to invite ${who} to the family cookbook.` : `${who} is asking for access to the family cookbook.`], button: 'Review request' },
        ar: { subject: `طلب دخول: ${d.email}`, lines: [d.referredByName ? `${d.referredByName} بدّو يدعي ${who} على كتاب طبخ العيلة.` : `${who} عم يطلب يفوت على كتاب طبخ العيلة.`], button: 'شوف الطلب' },
      }[lang];
    }
    case 'accessApproved':
      return {
        de: { subject: 'Willkommen im Familienkochbuch', lines: ['Du hast jetzt Zugang zum Familienkochbuch. Melde dich einfach mit dieser E-Mail-Adresse an – per E-Mail-Link oder mit deinem Google-Konto.'], button: 'Kochbuch öffnen' },
        en: { subject: 'Welcome to the family cookbook', lines: ['You now have access to the family cookbook. Sign in with this email address — via an email sign-in link or your Google account.'], button: 'Open cookbook' },
        ar: { subject: 'أهلا وسهلا بكتاب طبخ العيلة', lines: ['هلّق فيك تفوت على كتاب طبخ العيلة. سجّل الدخول بهالإيميل – عبر رابط بالإيميل أو بحساب Google.'], button: 'افتح كتاب الطبخ' },
      }[lang];
    case 'accessDeclined':
      return {
        de: { subject: `Einladung für ${d.email} abgelehnt`, lines: [`Deine Einladung für ${d.email} wurde von einem Admin abgelehnt.`] },
        en: { subject: `Invitation for ${d.email} declined`, lines: [`Your invitation for ${d.email} was declined by an admin.`] },
        ar: { subject: `ما انقبلت دعوة ${d.email}`, lines: [`واحد من المسؤولين ما قبل دعوتك لـ ${d.email}.`] },
      }[lang];
    case 'suggestionNew':
      return {
        de: { subject: `Änderungsvorschlag für „${d.recipeTitle}“`, lines: [`${d.suggestedByName} schlägt eine Änderung an „${d.recipeTitle}“ vor.`], button: 'Vorschlag ansehen' },
        en: { subject: `Suggested edit for “${d.recipeTitle}”`, lines: [`${d.suggestedByName} suggested an edit to “${d.recipeTitle}”.`], button: 'View suggestion' },
        ar: { subject: `اقتراح تعديل على «${d.recipeTitle}»`, lines: [`${d.suggestedByName} اقترح تعديل على «${d.recipeTitle}».`], button: 'شوف الاقتراح' },
      }[lang];
    case 'suggestionDecided':
      return d.accepted
        ? {
            de: { subject: `Vorschlag übernommen: „${d.recipeTitle}“`, lines: [`Dein Änderungsvorschlag für „${d.recipeTitle}“ wurde übernommen. Danke!`], button: 'Rezept ansehen' },
            en: { subject: `Suggestion accepted: “${d.recipeTitle}”`, lines: [`Your suggested edit to “${d.recipeTitle}” was accepted. Thanks!`], button: 'View recipe' },
            ar: { subject: `انقبل اقتراحك: «${d.recipeTitle}»`, lines: [`انقبل تعديلك على «${d.recipeTitle}». يسلمو!`], button: 'شوف الوصفة' },
          }[lang]
        : {
            de: { subject: `Vorschlag nicht übernommen: „${d.recipeTitle}“`, lines: [`Dein Änderungsvorschlag für „${d.recipeTitle}“ wurde nicht übernommen.`], button: 'Rezept ansehen' },
            en: { subject: `Suggestion not accepted: “${d.recipeTitle}”`, lines: [`Your suggested edit to “${d.recipeTitle}” was not accepted.`], button: 'View recipe' },
            ar: { subject: `ما انقبل اقتراحك: «${d.recipeTitle}»`, lines: [`تعديلك على «${d.recipeTitle}» ما انقبل.`], button: 'شوف الوصفة' },
          }[lang];
  }
}

/** Extra quoted block (comment text, note, message) shown below the main line. */
function quote(d: MailData): string | undefined {
  if (d.kind === 'mention') return d.commentText;
  if (d.kind === 'accessRequest') return d.note;
  if (d.kind === 'suggestionNew') return d.message;
  return undefined;
}

function link(d: MailData): string | undefined {
  return 'link' in d ? d.link : undefined;
}

const FOOTER: Record<Lang, string> = {
  de: 'Diese E-Mail wurde automatisch vom Familienkochbuch gesendet.',
  en: 'This email was sent automatically by the family cookbook.',
  ar: 'هالإيميل انبعت أوتوماتيكياً من كتاب طبخ العيلة.',
};

export function renderMail(lang: Lang, d: MailData): RenderedMail {
  const c = copy(lang, d);
  const q = quote(d)?.trim();
  const href = link(d);
  const rtl = lang === 'ar';
  const dir = rtl ? 'rtl' : 'ltr';
  const align = rtl ? 'right' : 'left';
  const border = rtl ? 'border-right' : 'border-left';

  const text = [
    ...c.lines,
    q ? `\n> ${q.replace(/\n/g, '\n> ')}` : '',
    href ? `\n${c.button ?? ''}: ${href}` : '',
    `\n--\n${FOOTER[lang]}`,
  ]
    .filter(Boolean)
    .join('\n');

  const photo = d.kind === 'mention' && d.photoCid
    ? `<p><img src="cid:${escapeHtml(d.photoCid)}" alt="" style="max-width:280px;border-radius:8px"></p>`
    : '';
  const html = `<!doctype html>
<html lang="${lang}" dir="${dir}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escapeHtml(c.subject)}</title></head>
<body style="margin:0;padding:24px;background:#faf7f2;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#2b2b2b">
<div dir="${dir}" style="max-width:560px;margin:0 auto;background:#fff;border-radius:12px;padding:24px;text-align:${align}">
<p style="margin:0 0 16px;font-size:13px;color:#8a6d3b;font-weight:600">${APP[lang]}</p>
${c.lines.map((l) => `<p style="margin:0 0 12px;font-size:16px;line-height:1.5">${escapeHtml(l)}</p>`).join('\n')}
${q ? `<blockquote style="margin:0 0 16px;padding:8px 12px;${border}:3px solid #e0c9a6;color:#555;white-space:pre-wrap">${escapeHtml(q)}</blockquote>` : ''}
${photo}
${href ? `<p style="margin:20px 0"><a href="${escapeHtml(href)}" style="display:inline-block;background:#b5651d;color:#fff;text-decoration:none;padding:10px 18px;border-radius:8px;font-weight:600">${escapeHtml(c.button ?? href)}</a></p>` : ''}
<p style="margin:24px 0 0;font-size:12px;color:#999">${FOOTER[lang]}</p>
</div></body></html>`;

  return { subject: c.subject, text, html };
}
