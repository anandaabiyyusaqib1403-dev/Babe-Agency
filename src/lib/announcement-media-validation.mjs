export function announcementImageType(bytes) {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return { extension: "jpg", mime: "image/jpeg" };
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) return { extension: "png", mime: "image/png" };
  if (bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP") return { extension: "webp", mime: "image/webp" };
  return null;
}

export function safeAnnouncementImagePath(value) {
  return typeof value === "string" && /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(?:jpg|png|webp)$/i.test(value) ? value : null;
}

export function canDeleteAnnouncementImagePath(value, memberId, isSuperAdmin) {
  const path = safeAnnouncementImagePath(value);
  return Boolean(path && (path.slice(0, 36) === memberId || isSuperAdmin));
}

export function safeAnnouncementDestination(value) {
  if (typeof value !== "string" || value.length > 1000 || /[\u0000-\u001f\u007f]/.test(value)) return null;
  if (value.startsWith("/") && !value.startsWith("//")) {
    try { return new URL(value, "https://babe.invalid").origin === "https://babe.invalid" ? value : null; }
    catch { return null; }
  }
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.toString() : null;
  } catch {
    return null;
  }
}
