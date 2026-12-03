export function quietNow(now: Date, timeZone: string, start: string, end: string, days: readonly number[]): boolean;
export function shouldDeferForQuietHours(priority: "high" | "normal" | "low", allowHighPriority: boolean, isQuiet: boolean): boolean;
export function nextQuietEnd(now: Date, timeZone: string, end: string): string;
