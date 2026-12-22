import { en, type TextKey } from './en.ts';

export type { TextKey };
const text: Record<TextKey, string> = en;

export function t(key: TextKey, vars: Record<string, string | number> = {}): string {
  return text[key].replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? ''));
}
/** For keys built from data, such as audit actions. */
export const tMaybe = (key: string, fallback: string) => (key in text ? text[key as TextKey] : fallback);
