"use client";

import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { useRouter } from "next/navigation";

type AssetCategory = { id: string; label: string };
type Client = { id: string; brand_name: string };
type ContentOption = { id: string; title: string; client_id: string };
type DriveFolder = { id: string; name: string };
type DriveAsset = { id: string; name: string; mimeType: string; size?: string };
type UploadFile = { file: File; progress: number; error: string; warning: string; complete: boolean };

const maxFileBytes = 4 * 1024 * 1024;
const allowedExtensions = /\.(pdf|docx?|xlsx?|pptx?|jpe?g|png|mp4|webm)$/i;

export function AssetUploadDialog({ assetCategories, clients, contents }: { assetCategories: AssetCategory[]; clients: Client[]; contents: ContentOption[] }) {
  const router = useRouter();
  const uploadDialog = useRef<HTMLDialogElement>(null);
  const folderDialog = useRef<HTMLDialogElement>(null);
  const [files, setFiles] = useState<UploadFile[]>([]);
  const [folders, setFolders] = useState<DriveFolder[]>([]);
  const [driveFiles, setDriveFiles] = useState<DriveAsset[]>([]);
  const [nextDrivePage, setNextDrivePage] = useState("");
  const [folderId, setFolderId] = useState("");
  const [folderLabel, setFolderLabel] = useState("");
  const [rootFolderId, setRootFolderId] = useState("");
  const [currentFolderId, setCurrentFolderId] = useState("");
  const [currentFolderName, setCurrentFolderName] = useState("");
  const [folderPath, setFolderPath] = useState<DriveFolder[]>([]);
  const [folderName, setFolderName] = useState("");
  const [clientId, setClientId] = useState("");
  const [assetName, setAssetName] = useState("");
  const [assetCategoryId, setAssetCategoryId] = useState(assetCategories[0]?.id ?? "other_files");
  const [contentId, setContentId] = useState("");
  const [description, setDescription] = useState("");
  const [tags, setTags] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [registeringFileId, setRegisteringFileId] = useState("");
  const [busy, setBusy] = useState(false);

  async function loadFolders(parentFolderId = "", path = folderPath) {
    try {
      const url = new URL("/api/assets/folders", window.location.origin);
      if (parentFolderId) url.searchParams.set("parent", parentFolderId);
      const response = await fetch(url, { cache: "no-store" });
      const result = await response.json() as { rootFolderId?: string; folderId?: string; currentFolderName?: string; folders?: DriveFolder[]; files?: DriveAsset[]; nextPageToken?: string; error?: string };
      if (!response.ok) throw new Error(result.error ?? "Google Drive folders could not be loaded.");
      const root = result.rootFolderId ?? "";
      const current = result.folderId ?? root;
      const currentName = result.currentFolderName ?? "Google Drive folder";
      setRootFolderId(root);
      setFolders(result.folders ?? []);
      setDriveFiles(result.files ?? []);
      setNextDrivePage(result.nextPageToken ?? "");
      setCurrentFolderId(current);
      setCurrentFolderName(currentName);
      setFolderPath(path);
      setFolderId(selected => selected || root);
      setFolderLabel(selected => selected || "BABE Agency - Drive root");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Google Drive folders could not be loaded.");
    }
  }

  function browseFolder(folder: DriveFolder) {
    void loadFolders(folder.id, [...folderPath, { id: currentFolderId, name: currentFolderName }]);
  }

  function browseParentFolder() {
    const parent = folderPath[folderPath.length - 1];
    if (!parent || parent.id === rootFolderId) {
      void loadFolders(rootFolderId, []);
      return;
    }
    void loadFolders(parent.id, folderPath.slice(0, -1));
  }

  function selectUploadFolder(id: string, label: string) {
    setFolderId(id);
    setFolderLabel(label);
  }

  async function loadMoreDriveFiles() {
    if (!nextDrivePage) return;
    try {
      const url = new URL("/api/assets/folders", window.location.origin);
      url.searchParams.set("parent", currentFolderId);
      url.searchParams.set("page_token", nextDrivePage);
      const response = await fetch(url, { cache: "no-store" });
      const result = await response.json() as { files?: DriveAsset[]; folders?: DriveFolder[]; nextPageToken?: string; error?: string };
      if (!response.ok) throw new Error(result.error ?? "Google Drive files could not be loaded.");
      setDriveFiles(current => [...current, ...(result.files ?? [])]);
      setFolders(current => [...current, ...(result.folders ?? [])]);
      setNextDrivePage(result.nextPageToken ?? "");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Google Drive files could not be loaded.");
    }
  }

  async function addDriveFile(file: DriveAsset) {
    if (registeringFileId) return;
    setRegisteringFileId(file.id);
    setError("");
    setNotice("");
    try {
      const response = await fetch("/api/assets/folders", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "register_file",
          fileId: file.id,
          folderId: currentFolderId,
          clientId,
          assetCategory: assetCategoryId,
          description,
          tags: Array.from(new Set(tags.split(",").map(tag => tag.trim()).filter(Boolean))),
          contentId,
        }),
      });
      const result = await response.json() as { ok?: boolean; alreadyLinked?: boolean; warning?: string; error?: string };
      if (!response.ok || !result.ok) throw new Error(result.error ?? "The Drive file could not be added.");
      setNotice(result.warning ?? (result.alreadyLinked ? "This file was already in the asset library; no duplicate record was created." : "Drive file added to the asset library."));
      router.refresh();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "The Drive file could not be added.");
    } finally {
      setRegisteringFileId("");
    }
  }

  useEffect(() => { void loadFolders(); }, []);

  function addFiles(candidates: FileList | File[]) {
    const accepted: UploadFile[] = [];
    const rejected: string[] = [];
    for (const file of Array.from(candidates)) {
      if (file.size < 1 || file.size > maxFileBytes) {
        rejected.push(`${file.name}: the maximum file size is 4 MB.`);
      } else if (!allowedExtensions.test(file.name)) {
        rejected.push(`${file.name}: this file type is not supported.`);
      } else {
        accepted.push({ file, progress: 0, error: "", warning: "", complete: false });
      }
    }
    setError(rejected.join(" "));
    if (accepted.length) {
      setFiles(current => [...current, ...accepted]);
    }
  }

  function uploadOne(index: number): Promise<boolean> {
    const item = files[index];
    if (!item) return Promise.resolve(false);
    return new Promise(resolve => {
      const form = new FormData();
      form.set("file", item.file);
      form.set("document_name", files.length === 1 ? assetName.trim() : item.file.name);
      form.set("category_id", clientId ? "clients" : "operations");
      form.set("asset_category", assetCategoryId);
      form.set("client_id", clientId);
      form.set("description", description);
      form.set("tags", tags);
      form.set("drive_folder_id", folderId);
      form.set("related_content_id", contentId);

      const request = new XMLHttpRequest();
      request.open("POST", "/api/documents/upload");
      request.setRequestHeader("Accept", "application/json");
      request.upload.addEventListener("progress", event => {
        if (event.lengthComputable) {
          setFiles(current => current.map((entry, currentIndex) =>
            currentIndex === index ? { ...entry, progress: Math.round(event.loaded / event.total * 100) } : entry,
          ));
        }
      });
      request.addEventListener("load", () => {
        let result: { ok?: boolean; error?: string; warning?: string } = {};
        try { result = JSON.parse(request.responseText) as typeof result; }
        catch { result.error = "The server returned an invalid response."; }
        const complete = request.status >= 200 && request.status < 300 && result.ok === true;
        setFiles(current => current.map((entry, currentIndex) =>
          currentIndex === index ? {
            ...entry,
            progress: complete ? 100 : entry.progress,
            complete,
            error: complete ? "" : result.error ?? "Upload failed. Please retry.",
            warning: complete ? result.warning ?? "" : "",
          } : entry,
        ));
        resolve(complete);
      });
      request.addEventListener("error", () => {
        setFiles(current => current.map((entry, currentIndex) =>
          currentIndex === index ? { ...entry, error: "Connection lost before the upload finished." } : entry,
        ));
        resolve(false);
      });
      request.send(form);
    });
  }

  async function uploadAll(onlyFailed = false) {
    if (busy || !files.length) return;
    setBusy(true);
    setError("");
    let uploaded = 0;
    for (let index = 0; index < files.length; index += 1) {
      const item = files[index];
      if (!item || item.complete || (onlyFailed && !item.error)) continue;
      if (await uploadOne(index)) uploaded += 1;
    }
    setBusy(false);
    if (uploaded) router.refresh();
  }

  async function createFolder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    try {
      const response = await fetch("/api/assets/folders", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "create_folder", name: folderName, ...(currentFolderId ? { parentFolderId: currentFolderId } : {}) }),
      });
      const result = await response.json() as { folder?: DriveFolder; error?: string };
      if (!response.ok || !result.folder) throw new Error(result.error ?? "Folder could not be created.");
      await loadFolders(currentFolderId);
      selectUploadFolder(result.folder.id, [...folderPath.map(folder => folder.name), currentFolderName, result.folder.name].join(" / "));
      setFolderName("");
      folderDialog.current?.close();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Folder could not be created.");
    }
  }

  const hasFailed = files.some(file => Boolean(file.error));
  const availableContents = contents.filter(content => content.client_id === clientId);

  return <>
    <button className="ui-button ui-button-primary" type="button" onClick={() => uploadDialog.current?.showModal()}>Upload Assets</button>
    <button className="ui-button" type="button" onClick={() => folderDialog.current?.showModal()}>Create Folder</button>

    <dialog className="asset-dialog" ref={uploadDialog} aria-labelledby="asset-upload-title">
      <form method="dialog" className="asset-dialog-close"><button type="submit" aria-label="Close upload dialog">×</button></form>
      <div className="asset-dialog-header"><p>ASSET LIBRARY</p><h2 id="asset-upload-title">Upload assets</h2><span>Files are saved to the connected BABE Agency Google Drive.</span></div>
      {error && <p className="workspace-inline-error" role="alert">{error}</p>}
      {notice && <p className="workspace-inline-success" role="status">{notice}</p>}
      {files.length > 0 && files.every(file => file.complete) && <p className="workspace-inline-success" role="status">All selected assets have been confirmed by Google Drive.</p>}
      <div className="asset-upload-fields">
        <label className="asset-upload-wide">Asset name<input maxLength={255} value={assetName} onChange={event => setAssetName(event.target.value)} placeholder={files.length === 1 ? files[0]?.file.name : "Original file names are used for multiple files"} disabled={files.length > 1} /></label>
        <label>Client or studio<select value={clientId} onChange={event => { setClientId(event.target.value); setContentId(""); }}><option value="">BABE Agency - Studio</option>{clients.map(client => <option key={client.id} value={client.id}>{client.brand_name}</option>)}</select></label>
        <label>Asset category<select value={assetCategoryId} onChange={event => setAssetCategoryId(event.target.value)}>{assetCategories.map(category => <option key={category.id} value={category.id}>{category.label}</option>)}</select></label>
        <label>Related content<select value={contentId} onChange={event => setContentId(event.target.value)} disabled={!clientId}><option value="">No related content</option>{availableContents.map(content => <option key={content.id} value={content.id}>{content.title}</option>)}</select></label>
        <div className="asset-upload-wide asset-folder-browser">
          <div className="asset-folder-browser-heading">
            <div><strong>Google Drive folder</strong><span>{[...folderPath.map(folder => folder.name), currentFolderName].join(" / ")}</span></div>
            <div>
              {folderPath.length > 0 && <button className="workspace-text-button" type="button" onClick={browseParentFolder}>Up one level</button>}
              <button className="ui-button" type="button" onClick={() => selectUploadFolder(currentFolderId, [...folderPath.map(folder => folder.name), currentFolderName].join(" / "))}>Use this folder</button>
            </div>
          </div>
          <ul className="asset-folder-list">{folders.map(folder => <li key={folder.id}>
            <button type="button" onClick={() => browseFolder(folder)}>{folder.name}</button>
            <button type="button" onClick={() => selectUploadFolder(folder.id, [...folderPath.map(parent => parent.name), currentFolderName, folder.name].join(" / "))}>Use folder</button>
          </li>)}</ul>
          <small>Upload destination: {folderLabel || "BABE Agency - Drive root"}</small>
          <div className="asset-drive-files-heading"><strong>Existing files in this folder</strong><span>Select to add a Drive reference without copying the file.</span></div>
          {driveFiles.length > 0
            ? <ul className="asset-drive-file-list">{driveFiles.map(file => <li key={file.id}>
              <span><strong>{file.name}</strong><small>{file.mimeType.split("/").pop()?.toUpperCase() ?? "FILE"}{file.size ? ` · ${(Number(file.size) / 1024 / 1024).toFixed(2)} MB` : ""}</small></span>
              <button type="button" disabled={Boolean(registeringFileId)} onClick={() => void addDriveFile(file)}>{registeringFileId === file.id ? "Adding…" : "Add to library"}</button>
            </li>)}</ul>
            : <p className="asset-drive-files-empty">No files in this folder.</p>}
          {nextDrivePage && <button className="workspace-text-button" type="button" onClick={() => void loadMoreDriveFiles()}>Load more Drive items</button>}
        </div>
        <label className="asset-upload-wide">Description<textarea maxLength={2000} rows={2} value={description} onChange={event => setDescription(event.target.value)} /></label>
        <label className="asset-upload-wide">Tags <small>Separate tags with commas (up to 20).</small><input maxLength={1000} value={tags} onChange={event => setTags(event.target.value)} placeholder="brand, campaign, reference" /></label>
      </div>
      <label className="asset-dropzone" onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); addFiles(event.dataTransfer.files); }}>
        <strong>Drop files here or browse</strong><span>Multiple files · up to 4 MB each · PDF, Office, JPG, PNG, MP4, WebM</span>
        <input type="file" multiple accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.jpg,.jpeg,.png,.mp4,.webm" disabled={busy} onChange={event => { if (event.currentTarget.files) addFiles(event.currentTarget.files); event.currentTarget.value = ""; }} />
      </label>
      {files.length > 0 && <ul className="asset-upload-queue">{files.map((entry, index) => <li key={`${entry.file.name}-${entry.file.lastModified}-${index}`}>
        <div><strong>{entry.file.name}</strong><span>{(entry.file.size / 1024 / 1024).toFixed(2)} MB · {entry.complete ? "Uploaded" : entry.error || `${entry.progress}%`}</span></div>
        {!entry.complete && <progress max="100" value={entry.progress} />}
        {entry.error && <p className="workspace-inline-error" role="alert">{entry.error}</p>}
        {entry.warning && <p className="asset-upload-warning" role="status">{entry.warning}</p>}
      </li>)}</ul>}
      <div className="asset-dialog-actions">
        {hasFailed && <button className="ui-button" type="button" disabled={busy} onClick={() => void uploadAll(true)}>Retry failed</button>}
        <button className="ui-button ui-button-primary" type="button" disabled={busy || !files.some(file => !file.complete)} aria-busy={busy || undefined} onClick={() => void uploadAll()}>{busy ? "Uploading…" : "Upload selected"}</button>
      </div>
    </dialog>

    <dialog className="asset-dialog asset-folder-dialog" ref={folderDialog} aria-labelledby="asset-folder-title">
      <form method="dialog" className="asset-dialog-close"><button type="submit" aria-label="Close folder dialog">×</button></form>
      <div className="asset-dialog-header"><p>GOOGLE DRIVE</p><h2 id="asset-folder-title">Create a folder</h2><span>The folder will be created in the connected agency Drive root.</span></div>
      <form className="asset-folder-form" onSubmit={createFolder}>
        {error && <p className="workspace-inline-error" role="alert">{error}</p>}
        <label>Folder name<input required minLength={1} maxLength={100} value={folderName} onChange={event => setFolderName(event.target.value)} /></label>
        <button className="ui-button ui-button-primary" type="submit">Create folder</button>
      </form>
    </dialog>
  </>;
}
