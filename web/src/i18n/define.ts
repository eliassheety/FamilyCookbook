import type { Messages } from './en';

type Shape<T> = T extends string ? string : T extends readonly string[] ? readonly string[] : { [K in keyof T]: Shape<T[K]> };

/** Ensures a locale has every key of the English one (extra plural forms are allowed). */
export function defineLocale<T extends Shape<Messages>>(m: T): T {
  return m;
}
