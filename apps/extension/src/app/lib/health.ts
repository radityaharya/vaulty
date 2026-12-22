import type { HealthItem } from '@/lib/messages';

/** zxcvbn 0-1 is weak; matches the "Weak" step of the strength meter. */
export const isWeak = (i: HealthItem) => i.strength <= 1;
export const isReused = (i: HealthItem) => i.reuse > 1;
export const isExposed = (i: HealthItem) => !!i.exposed;
export const hasIssue = (i: HealthItem) => isExposed(i) || isWeak(i) || isReused(i);
export const healthIssues = (items: HealthItem[]) => items.filter(hasIssue).length;

export const meterValue = (zxcvbn: number) => Math.max(1, zxcvbn) as 1 | 2 | 3 | 4;
