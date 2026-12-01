// Layout assertions that run inside the page (passed to page.evaluate — must not reference outer scope).
// Each violation names the element (tag.class#id "text") so a failing test says exactly what to fix.

export interface LayoutOptions {
  expectDir: 'ltr' | 'rtl';
  /** Minimum tap target size in CSS px. */
  minTarget: number;
  /** Check that the fixed bottom nav does not cover the last content (page must be scrolled to the bottom first). */
  checkBottomNav: boolean;
}

export interface Violation {
  check: 'overflow' | 'h-scroll' | 'clipped-text' | 'clipped-placeholder' | 'clipped-value' | 'tap-target' | 'bottom-nav' | 'dir';
  element: string;
  detail: string;
}

export function runLayoutChecks(opts: LayoutOptions): Violation[] {
  const out: Violation[] = [];
  const vw = window.innerWidth;
  const TOL = 1;

  const describe = (el: Element): string => {
    const tag = el.tagName.toLowerCase();
    const id = el.id ? `#${el.id}` : '';
    const cls = typeof el.className === 'string' && el.className.trim() ? '.' + el.className.trim().split(/\s+/).slice(0, 3).join('.') : '';
    const label = (el.getAttribute('aria-label') || (el as HTMLElement).innerText || el.getAttribute('placeholder') || '').trim().replace(/\s+/g, ' ').slice(0, 40);
    // Nearest ancestor with a class, to locate the element on the page.
    let ctx = '';
    for (let p = el.parentElement, i = 0; p && i < 4; p = p.parentElement, i++) {
      if (typeof p.className === 'string' && p.className.trim()) {
        ctx = ` in .${p.className.trim().split(/\s+/)[0]}`;
        break;
      }
    }
    return `${tag}${id}${cls}${label ? ` "${label}"` : ''}${ctx}`;
  };

  const isVisible = (el: Element): boolean => {
    const s = getComputedStyle(el);
    if (s.display === 'none' || s.visibility === 'hidden' || s.visibility === 'collapse' || Number(s.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    // Visually hidden (.sr-only, clip-path inset 50%) elements are for screen readers only.
    if (s.clip === 'rect(0px, 0px, 0px, 0px)' || s.clipPath === 'inset(50%)') return false;
    if (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false;
    return true;
  };

  const inCarousel = (el: Element) => !!el.closest('[data-carousel]');
  const allowSmall = (el: Element) => !!el.closest('[data-allow-small]');
  const clips = (s: CSSStyleDeclaration) => s.overflowX !== 'visible';
  /** True if an ancestor that clips horizontally keeps this element's overflow inside the viewport. */
  const clippedByAncestor = (el: Element): boolean => {
    for (let p = el.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) {
      const s = getComputedStyle(p);
      if (clips(s)) {
        const r = p.getBoundingClientRect();
        if (r.left >= -TOL && r.right <= vw + TOL) return true;
      }
    }
    return false;
  };

  // 1. dir
  const dir = document.documentElement.getAttribute('dir') || 'ltr';
  if (dir !== opts.expectDir) out.push({ check: 'dir', element: 'html', detail: `dir="${dir}", expected "${opts.expectDir}"` });

  // 2. page-level horizontal overflow
  const sw = document.documentElement.scrollWidth;
  if (sw > vw + TOL) out.push({ check: 'overflow', element: 'html', detail: `document scrollWidth ${sw}px > viewport ${vw}px` });

  const all = Array.from(document.body.querySelectorAll('*'));
  const visible = all.filter(isVisible);

  // 3. elements poking out of the viewport (except inside carousels or a clipping ancestor that stays on screen)
  const reported = new Set<Element>();
  for (const el of visible) {
    if (inCarousel(el)) continue;
    const r = el.getBoundingClientRect();
    if (r.left >= -TOL && r.right <= vw + TOL) continue;
    const s = getComputedStyle(el);
    if (s.position === 'fixed' && (r.right <= 0 || r.left >= vw)) continue; // parked off-screen on purpose (toasts, drawers)
    if (clippedByAncestor(el)) continue;
    // Report only the outermost offender of a subtree.
    let p = el.parentElement;
    let parentReported = false;
    while (p) {
      if (reported.has(p)) parentReported = true;
      p = p.parentElement;
    }
    if (parentReported) continue;
    reported.add(el);
    out.push({ check: 'overflow', element: describe(el), detail: `box ${Math.round(r.left)}…${Math.round(r.right)}px exceeds viewport 0…${vw}px` });
  }

  // 4. horizontal scrollers that are not declared carousels (menus/tabs/chips must wrap instead)
  for (const el of visible) {
    const s = getComputedStyle(el);
    if (!(s.overflowX === 'auto' || s.overflowX === 'scroll')) continue;
    if (el.scrollWidth <= el.clientWidth + TOL) continue;
    if (el.hasAttribute('data-carousel')) continue;
    if (el.tagName === 'TEXTAREA' || el.tagName === 'INPUT' || el.tagName === 'PRE') continue;
    out.push({ check: 'h-scroll', element: describe(el), detail: `scrolls sideways (${el.scrollWidth}px content in ${el.clientWidth}px) but is not marked data-carousel` });
  }

  // 4b. declared carousels that scroll must visibly peek the next item (otherwise nobody knows there is more)
  for (const el of visible.filter((e) => e.hasAttribute('data-carousel'))) {
    if (el.scrollWidth <= el.clientWidth + TOL) continue;
    const box = el.getBoundingClientRect();
    const left = Math.max(box.left, 0);
    const right = Math.min(box.right, vw);
    const items = Array.from(el.children).filter(isVisible);
    const peeks = items.some((c) => {
      const r = c.getBoundingClientRect();
      const shown = Math.min(r.right, right) - Math.max(r.left, left);
      return shown >= 16 && shown < r.width - 1;
    });
    if (!peeks) out.push({ check: 'h-scroll', element: describe(el), detail: 'carousel has more items but none is partially visible (no peek of the next item)' });
  }

  // 5. clipped labels on controls
  const TEXT_SEL = '[role=tab], nav a, .btn, .chip, .seg button, .choice, .section-card, .nav-label, .lang-switch button';
  for (const el of visible.filter((e) => e.matches(TEXT_SEL)) as HTMLElement[]) {
    const s = getComputedStyle(el);
    const candidates: HTMLElement[] = [el, ...(Array.from(el.querySelectorAll('span, strong, small')) as HTMLElement[]).filter(isVisible)];
    for (const c of candidates) {
      const cs = c === el ? s : getComputedStyle(c);
      if (!c.innerText.trim()) continue;
      const hClip = c.scrollWidth > c.clientWidth + TOL && (cs.overflowX !== 'visible' || cs.textOverflow === 'ellipsis' || c === el);
      const vClip = cs.overflowY !== 'visible' && c.scrollHeight > c.clientHeight + TOL && cs.webkitLineClamp === 'none';
      const clamped = cs.webkitLineClamp !== 'none' && c.scrollHeight > c.clientHeight + TOL;
      if (hClip || vClip || clamped) {
        out.push({
          check: 'clipped-text',
          element: describe(c),
          detail: hClip ? `text needs ${c.scrollWidth}px but has ${c.clientWidth}px${cs.textOverflow === 'ellipsis' ? ' (ellipsis)' : ''}` : `text needs ${c.scrollHeight}px height but has ${c.clientHeight}px`,
        });
        break;
      }
    }
  }

  // 6. cut placeholders in empty inputs
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  // Use getBoundingClientRect() minus border and padding: in Chromium 159+, HTMLInputElement.clientWidth
  // excludes padding (unlike DIV), so `clientWidth - padding` would subtract padding twice.
  const inputContentWidth = (el: HTMLElement, s: CSSStyleDeclaration) =>
    el.getBoundingClientRect().width -
    parseFloat(s.borderLeftWidth) -
    parseFloat(s.borderRightWidth) -
    parseFloat(s.paddingLeft) -
    parseFloat(s.paddingRight);
  for (const el of visible.filter((e) => e.matches('input[placeholder]:not([type=checkbox]):not([type=radio]), textarea[placeholder]')) as HTMLInputElement[]) {
    if (el.value || el.tagName === 'TEXTAREA') continue;
    const s = getComputedStyle(el);
    ctx.font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
    const need = ctx.measureText(el.placeholder).width;
    const avail = inputContentWidth(el, s);
    if (need > avail + 1) out.push({ check: 'clipped-placeholder', element: describe(el), detail: `placeholder "${el.placeholder}" needs ${Math.ceil(need)}px, field has ${Math.floor(avail)}px` });
  }

  // 6b. short fields that must show their whole content (data-fit: ingredient amount + unit, e.g. "1 ½–2", "Würfel"):
  // the placeholder (label) AND the current value must fit — "Amou" for "Amount" is a bug.
  for (const el of visible.filter((e) => e.matches('input[data-fit]')) as HTMLInputElement[]) {
    const s = getComputedStyle(el);
    ctx.font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
    const avail = inputContentWidth(el, s);
    for (const [what, text] of [['placeholder', el.placeholder], ['value', el.value]] as const) {
      if (!text) continue;
      // An unreadable entry the user is still fixing is marked (aria-invalid + message) – it may scroll.
      if (what === 'value' && el.getAttribute('aria-invalid') === 'true') continue;
      const need = ctx.measureText(text).width;
      if (need > avail + 1) out.push({ check: what === 'value' ? 'clipped-value' : 'clipped-placeholder', element: describe(el), detail: `${what} "${text}" needs ${Math.ceil(need)}px, field has ${Math.floor(avail)}px` });
    }
  }

  // 7. tap targets
  const TARGET_SEL = 'a[href], button, input:not([type=hidden]), select, textarea, summary, [role=button], [role=tab], [role=switch], [tabindex]:not([tabindex="-1"])';
  for (const el of visible.filter((e) => e.matches(TARGET_SEL)) as HTMLElement[]) {
    if (allowSmall(el)) continue;
    if ((el as HTMLButtonElement).disabled) continue;
    const s = getComputedStyle(el);
    // Inline links inside running text are exempt (WCAG 2.5.8 "inline" exception).
    if (el.tagName === 'A' && s.display === 'inline') continue;
    let box = el.getBoundingClientRect();
    // Checkboxes/radios/files: the wrapping <label> is the real target.
    if (el.tagName === 'INPUT' && ['checkbox', 'radio', 'file', 'range'].includes((el as HTMLInputElement).type)) {
      const label = el.closest('label');
      if (label) box = label.getBoundingClientRect();
    }
    // Hidden file inputs behind a styled label.
    if (el.tagName === 'INPUT' && (el as HTMLInputElement).type === 'file' && Number(s.opacity) < 0.05) continue;
    if (box.width + 0.5 < opts.minTarget || box.height + 0.5 < opts.minTarget) {
      out.push({ check: 'tap-target', element: describe(el), detail: `${Math.round(box.width)}×${Math.round(box.height)}px < ${opts.minTarget}×${opts.minTarget}px (add size or data-allow-small with a reason)` });
    }
  }

  // 8. bottom nav must not cover the end of the content
  if (opts.checkBottomNav) {
    const nav = document.querySelector('.bottom-nav');
    const main = document.querySelector('main');
    if (nav && main && isVisible(nav) && getComputedStyle(nav).position === 'fixed') {
      const navTop = nav.getBoundingClientRect().top;
      let lowest: Element | null = null;
      let bottom = -Infinity;
      for (const el of Array.from(main.querySelectorAll('*'))) {
        if (!isVisible(el)) continue;
        if (el.closest('dialog')) continue;
        const st = getComputedStyle(el);
        if (st.position === 'fixed' || st.position === 'sticky') continue;
        if (!el.children.length || el.matches('button, a, input, img, h1, h2, h3, p, li')) {
          const r = el.getBoundingClientRect();
          if (r.bottom > bottom) {
            bottom = r.bottom;
            lowest = el;
          }
        }
      }
      if (lowest && bottom > navTop + TOL) out.push({ check: 'bottom-nav', element: describe(lowest), detail: `last content ends at ${Math.round(bottom)}px, below the bottom nav top ${Math.round(navTop)}px` });
    }
  }

  return out;
}
