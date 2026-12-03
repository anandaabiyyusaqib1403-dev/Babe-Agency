type ClientBrandMark =
  | { type: "image"; src: string; alt: string }
  | { type: "initials"; text: string; label: string };

export function getClientBrandMark(name: string, documentId: string | null | undefined, imageFailed: boolean): ClientBrandMark {
  const displayName = name.trim();
  const normalizedDocumentId = documentId?.trim();
  if (normalizedDocumentId && !imageFailed) {
    return {
      type: "image",
      src: `/api/documents/${encodeURIComponent(normalizedDocumentId)}`,
      alt: `${displayName} logo`,
    };
  }

  const initials = displayName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map(part => part[0] ?? "")
    .join("")
    .toUpperCase();

  return {
    type: "initials",
    text: initials,
    label: `${displayName} initials`,
  };
}
