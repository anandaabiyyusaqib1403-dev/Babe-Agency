import "server-only";
import { getGoogleDriveAccessToken } from "@/lib/google-drive";

const driveIdPattern = /^[a-zA-Z0-9_-]{1,200}$/;
const logoFolderName = "LOGO BABE AGENCY";
const folderMimeType = "application/vnd.google-apps.folder";
const supportedImageTypes = new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]);

export type AgencyLogoAsset = {
  id: string;
  name: string;
  mimeType: string;
  size: number;
};

type DriveFile = {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  parents?: string[];
  trashed?: boolean;
};

function getRootFolderId() {
  const root = process.env.GOOGLE_DRIVE_ROOT_FOLDER_ID;
  if (!root || !driveIdPattern.test(root)) throw new Error("Google Drive workspace folder is not configured.");
  return root;
}

async function findLogoFolder(token: string) {
  const root = getRootFolderId();
  const query = `name = '${logoFolderName}' and mimeType = '${folderMimeType}' and '${root}' in parents and trashed = false`;
  const params = new URLSearchParams({
    q: query,
    fields: "files(id,name,mimeType)",
    pageSize: "10",
    supportsAllDrives: "true",
    includeItemsFromAllDrives: "true",
  });
  const response = await fetch(`https://www.googleapis.com/drive/v3/files?${params}`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error("Google Drive logo folder could not be loaded.");
  const result = await response.json() as { files?: Array<{ id: string }> };
  if ((result.files?.length ?? 0) > 1) throw new Error("More than one BABE logo folder was found in the Drive workspace.");
  return result.files?.[0]?.id ?? null;
}

export async function listAgencyLogoAssets(): Promise<AgencyLogoAsset[]> {
  const token = await getGoogleDriveAccessToken();
  const folderId = await findLogoFolder(token);
  if (!folderId) return [];

  const assets: AgencyLogoAsset[] = [];
  let pageToken = "";
  do {
    const params = new URLSearchParams({
      q: `'${folderId}' in parents and trashed = false`,
      fields: "nextPageToken,files(id,name,mimeType,size)",
      pageSize: "100",
      orderBy: "name",
      supportsAllDrives: "true",
      includeItemsFromAllDrives: "true",
    });
    if (pageToken) params.set("pageToken", pageToken);
    const response = await fetch(`https://www.googleapis.com/drive/v3/files?${params}`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error("BABE logo files could not be loaded from Google Drive.");
    const result = await response.json() as { files?: DriveFile[]; nextPageToken?: string };
    for (const file of result.files ?? []) {
      if (supportedImageTypes.has(file.mimeType)) {
        assets.push({ id: file.id, name: file.name, mimeType: file.mimeType, size: Number(file.size ?? 0) });
      }
    }
    pageToken = result.nextPageToken ?? "";
  } while (pageToken);

  return assets;
}

export async function getAgencyLogoAssetContent(fileId: string) {
  if (!driveIdPattern.test(fileId)) return null;
  const token = await getGoogleDriveAccessToken();
  const folderId = await findLogoFolder(token);
  if (!folderId) return null;

  const metadataResponse = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?fields=id,name,mimeType,size,parents,trashed&supportsAllDrives=true`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
    signal: AbortSignal.timeout(15_000),
  });
  if (metadataResponse.status === 404) return null;
  if (!metadataResponse.ok) throw new Error("Google Drive could not verify the logo file.");
  const file = await metadataResponse.json() as DriveFile;
  if (file.trashed || !file.parents?.includes(folderId) || !supportedImageTypes.has(file.mimeType)) return null;

  const response = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok || !response.body) throw new Error("Google Drive could not return the logo file.");
  return { body: response.body, name: file.name, mimeType: file.mimeType };
}
