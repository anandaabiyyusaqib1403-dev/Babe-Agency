"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { saveOwnAvatarAction } from "@/app/actions/settings-actions";
import { createClient } from "@/lib/supabase/client";
import { MemberAvatar } from "@/components/member-avatar";

const MAX_FILE_SIZE = 5 * 1024 * 1024;

export function ProfilePhotoEditor({ userId, name, hasAvatar }: { userId: string; name: string; hasAvatar: boolean }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const [preview, setPreview] = useState("");
  const [zoom, setZoom] = useState(1);
  const [horizontal, setHorizontal] = useState(50);
  const [vertical, setVertical] = useState(50);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  function clearPreview() {
    if (preview.startsWith("blob:")) URL.revokeObjectURL(preview);
    setPreview("");
  }

  function chooseFile(file?: File) {
    setError(""); setMessage(""); clearPreview();
    if (!file) return;
    if (!file.type.startsWith("image/")) { setError("Pilih file gambar JPG, PNG, atau WebP."); return; }
    if (file.size > MAX_FILE_SIZE) { setError("Ukuran foto maksimal 5 MB."); return; }
    setPreview(URL.createObjectURL(file));
    setZoom(1); setHorizontal(50); setVertical(50);
  }

  async function cropImage(): Promise<Blob> {
    const image = new Image();
    image.src = preview;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = 512; canvas.height = 512;
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Browser ini tidak dapat memproses foto.");
    const scale = Math.max(512 / image.naturalWidth, 512 / image.naturalHeight) * zoom;
    const sourceWidth = 512 / scale;
    const sourceHeight = 512 / scale;
    const sourceX = Math.max(0, (image.naturalWidth - sourceWidth) * horizontal / 100);
    const sourceY = Math.max(0, (image.naturalHeight - sourceHeight) * vertical / 100);
    context.drawImage(image, sourceX, sourceY, sourceWidth, sourceHeight, 0, 0, 512, 512);
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, "image/jpeg", 0.88));
    if (!blob) throw new Error("Foto gagal diproses.");
    return blob;
  }

  async function savePhoto() {
    setBusy(true); setError(""); setMessage("");
    let uploadedPath = "";
    try {
      const supabase = createClient();
      const { data: oldMember, error: lookupError } = await supabase.from("agency_members").select("avatar_path").eq("id", userId).maybeSingle();
      if (lookupError) throw new Error("Foto profil saat ini tidak dapat diperiksa.");
      const path = `${userId}/avatar-${crypto.randomUUID()}.jpg`;
      const { error: uploadError } = await supabase.storage.from("profile-photos").upload(path, await cropImage(), { contentType: "image/jpeg", cacheControl: "3600", upsert: false });
      if (uploadError) throw new Error("Foto tidak dapat diunggah. Pastikan pembaruan penyimpanan sudah diterapkan.");
      uploadedPath = path;
      const saved = await saveOwnAvatarAction(path);
      if (saved.status !== "success") throw new Error(saved.message || "Foto profil tidak dapat disimpan.");
      setMessage(saved.message);
      clearPreview();
      if (oldMember?.avatar_path) await supabase.storage.from("profile-photos").remove([oldMember.avatar_path]);
      window.dispatchEvent(new Event("babe-avatar-change"));
      router.refresh();
      if (inputRef.current) inputRef.current.value = "";
    } catch (caught) {
      if (uploadedPath) await createClient().storage.from("profile-photos").remove([uploadedPath]);
      setError(caught instanceof Error ? caught.message : "Foto profil tidak dapat diperbarui.");
    } finally { setBusy(false); }
  }

  async function removePhoto() {
    setBusy(true); setError(""); setMessage("");
    try {
      const supabase = createClient();
      const { data: member, error: lookupError } = await supabase.from("agency_members").select("avatar_path").eq("id", userId).maybeSingle();
      if (lookupError) throw new Error("Foto profil saat ini tidak dapat diperiksa.");
      const saved = await saveOwnAvatarAction("");
      if (saved.status !== "success") throw new Error(saved.message || "Foto profil tidak dapat dihapus.");
      if (member?.avatar_path) await supabase.storage.from("profile-photos").remove([member.avatar_path]);
      setMessage(saved.message);
      window.dispatchEvent(new Event("babe-avatar-change"));
      router.refresh();
    } catch (caught) { setError(caught instanceof Error ? caught.message : "Foto profil tidak dapat dihapus."); }
    finally { setBusy(false); }
  }

  return <section className="settings-photo-editor" aria-labelledby="profile-photo-heading">
    <div className="settings-photo-preview">
      {preview
        ? <img src={preview} alt="Pratinjau foto profil" style={{ objectPosition: `${horizontal}% ${vertical}%`, transform: `scale(${zoom})` }} />
        : <MemberAvatar name={name} className="settings-avatar" />}
    </div>
    <div className="settings-photo-controls">
      <div><h3 id="profile-photo-heading">Foto profil</h3><p>Gunakan JPG, PNG, atau WebP hingga 5 MB. Foto disimpan secara privat dan hanya tersedia bagi anggota workspace aktif.</p></div>
      <input ref={inputRef} className="settings-photo-input" type="file" accept="image/jpeg,image/png,image/webp" onChange={event => chooseFile(event.currentTarget.files?.[0])} disabled={busy} />
      {preview && <div className="settings-photo-crop">
        <label>Perbesar <input type="range" min="1" max="2.5" step="0.05" value={zoom} onChange={event => setZoom(Number(event.target.value))} /></label>
        <label>Geser mendatar <input type="range" min="0" max="100" value={horizontal} onChange={event => setHorizontal(Number(event.target.value))} /></label>
        <label>Geser vertikal <input type="range" min="0" max="100" value={vertical} onChange={event => setVertical(Number(event.target.value))} /></label>
      </div>}
      <div className="settings-photo-actions">
        {preview ? <><button className="ui-button" type="button" disabled={busy} onClick={() => { clearPreview(); if (inputRef.current) inputRef.current.value = ""; }}>Batal</button><button className="ui-button ui-button-primary" type="button" disabled={busy} aria-busy={busy || undefined} onClick={savePhoto}>{busy ? "Mengunggah..." : "Simpan foto"}</button></>
          : <button className="ui-button" type="button" disabled={busy} onClick={() => inputRef.current?.click()}>Pilih foto</button>}
        {!preview && hasAvatar && <button className="ui-button ui-button-quiet" type="button" disabled={busy} onClick={removePhoto}>Hapus foto</button>}
      </div>
      {message && <p className="settings-notice settings-success" role="status">{message}</p>}
      {error && <p className="settings-notice settings-error" role="alert">{error}</p>}
    </div>
  </section>;
}
