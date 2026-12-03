export function announcementImageType(bytes: Uint8Array): { extension: "jpg" | "png" | "webp"; mime: string } | null;
export function safeAnnouncementImagePath(value: unknown): string | null;
export function canDeleteAnnouncementImagePath(value: unknown, memberId: string, isSuperAdmin: boolean): boolean;
export function safeAnnouncementDestination(value: unknown): string | null;
