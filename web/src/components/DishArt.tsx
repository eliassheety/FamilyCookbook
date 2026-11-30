import { useEffect, useId, useMemo, useState } from 'react';
import type { Dish, DishTone } from '../lib/dish';

// The drawings live in their own chunk: the first card paints its tinted backdrop at once and
// the dish appears as soon as the (small, shared) module has arrived.
type ArtModule = typeof import('./dishArt');
let art: ArtModule | null = null;
let loading: Promise<ArtModule> | null = null;
const loadArt = () => (loading ??= import('./dishArt').then((m) => (art = m)));

/** A painted dish on a tinted linen backdrop; purely decorative (the title names the recipe). */
export function DishArt({ dish, tone, className = '' }: { dish: Dish; tone: DishTone; className?: string }) {
  const [mod, setMod] = useState(art);
  useEffect(() => {
    if (!mod) void loadArt().then(setMod);
  }, [mod]);
  const prefix = 'd' + useId().replace(/[^\w-]/g, '');
  const html = useMemo(() => (mod ? (mod.DEFS + mod.DISH_ART[dish]).replaceAll('§', prefix) : ''), [mod, dish, prefix]);
  return (
    <span className={`dish-art tone-${tone} ${className}`} aria-hidden="true" data-dish={dish}>
      {html && <svg viewBox="0 0 240 180" preserveAspectRatio="xMidYMid slice" focusable="false" dangerouslySetInnerHTML={{ __html: html }} />}
    </span>
  );
}
