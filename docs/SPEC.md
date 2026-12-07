# Familienkochbuch – Product Spec (v1)

Mirror of the product spec agreed with Elias (owner). Decisions in **bold** are final.
Technical contracts: docs/ARCHITECTURE.md and shared/types.ts.

## Goal
A shared family cookbook where adding a recipe is effortless: **"Share with…" → parsed → quick edit → saved**. If sharing is a hassle, nobody uses it.

## Users & platform
- Family members, whitelisted, Google sign-in. Family speaks German, English and Lebanese Arabic.
- **Android (majority)**: installable PWA registered as Web Share Target (links, text, images).
- **iPhone (some)**: Apple Shortcut "Ins Familienkochbuch" in the share sheet → `POST /api/import` with a personal, revocable import token → draft lands in the Drafts inbox. Fallbacks: paste-link import, in-app photo import. No native app.

## Access
- Roles: **several admins** possible; members.
- Admins: whitelist, approve/decline access requests, promote/demote, remove members, edit/delete any recipe, decide suggestions, manage labels, remove comments/photos.
- Only whitelisted emails see anything; **enforced in security rules**.
- **Members can't invite directly**: "Invite someone" → access request → email to all admins → approve (whitelist + invite email) / decline (referrer informed). Non-members who sign in see "Request access" (also goes to admins).

## Adding recipes
- Sources: shared links/text (Instagram, TikTok, YouTube, Chefkoch, any site), photos (book pages, printed sheets, **handwritten notebooks**; **several photos per recipe**), manual entry.
- Parsing: schema.org Recipe JSON-LD first, AI fallback; AI for captions/photos/handwriting.
- If a social link yields no caption: warn and suggest sharing a screenshot or pasting the text.
- Edit screen before saving, original photo/text side by side. **Uncertain words are flagged**, never guessed silently.
- **Duplicate warning** on import (same URL / similar title).
- Optional **recipe name** at import (also `name` in the iPhone Shortcut) and an optional note ("only the recipe on the left page").
- **Several recipes on one photo/page** are found separately; the user picks which to save (each saved on its own, all keep the source photos).
- **Private recipes ("Nur für mich – erst ausprobieren")**: visible only to the author (not even admins) until "Share with the family" (optionally with a photo/comment).
- Amounts accept decimals, German commas, fractions and ranges (1,5 · 1 1/2 · ½ · 2-3); count units like Würfel, Packung, Dose, Bund, Zehe, Prise, Msp., Becher.

## Editing & suggestions
- Author and admins edit directly. **Anyone else's edit becomes a suggestion** (diff old vs new) that the author or an admin accepts/rejects; suggester notified. **Version history** kept, changes undoable.
- Deleting = **trash bin, purged after 30 days**.

## Smart labels
- **Mostly automatic** at import, from a shared label list grouped by category (type, cuisine, method/appliance, diet, occasion/season, effort). Examples: sweets, Austrian cuisine, airfryer, Lebanese, vegetarian, Christmas, Ramadan, kids' favourite, quick.
- Labels stored by id, shown in de/en/ar.
- Manual add/remove; **a manually removed label is never re-added automatically**.
- AI may propose new labels → admin approves → backfill over existing recipes.
- Label chips open the set; filters combine (Austrian + sweets + airfryer).

## Languages
- Inputs: Arabic script, **Arabizi (Lebanese Arabic in Latin letters, e.g. "3" = ع, "7" = ح, "2" = ء)**, English, German. **Default dialect Lebanese.**
- Each recipe stored as original + German + English (+ Arabic when the original isn't Arabic). Reader picks a language; **original always one tap away**; Arabic RTL.
- Units converted to g/ml with original amount kept (cups, spoons, "kase"/كاسة).
- Ingredients without equivalent keep the original name + short explanation: "Freekeh (grüner geräucherter Weizen)".
- **App UI in German, English and Arabic (RTL).**

## Author & source
- Every recipe shows **who added it** and **where it comes from** (Oma's notebook, a cookbook, Instagram account, URL).
- **Original photos kept permanently** in full quality; display photos compressed.

## Comments & cooking photos
- Comment thread per recipe; **comments can include photos** ("I cooked this").
- "Family cooked it" gallery per recipe; cards show how often a dish was cooked.
- Author/admin can choose a cooking photo as the main image.
- **@mentions with autocomplete; email only when tagged** (no other comment emails, not even to the recipe author).
- **Comments auto-translated** to the reader's language, original available.
- Commenters edit/delete their own; admins remove any.

## Favorites & personal cookbooks
- ❤️ favorites per user.
- Personal cookbooks = named collections **linking** to family recipes (not copies); private per-user notes; optional sharing with chosen members.
- **Export to PDF / Print:** Save a single recipe (respecting chosen language and scaled servings) or an entire cookbook/collection (cover, table of contents, and chapters with optional photos) via browser Print / Save as PDF in German, English, and Arabic (RTL).

## Browsing
- Search title/ingredients in all languages, combinable label filters, filter by author/source; servings scaling.
- Optional **nutrition per serving** (kcal, protein, carbs/sugar, fat/saturates, fibre, salt), estimated by AI from the ingredients or typed in; collapsed by default.
- **Offline: recently opened recipes work without internet.**

## Ops
- **Weekly automatic backup** (all data; photos already in Storage).
- Costs near €0 Firebase + a few cents per AI import.

## Later (not v1)
Shopping list, cooking mode, import by forwarding email/WhatsApp.
