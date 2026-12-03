"use client";
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import type { Media } from '@/lib/portfolio';

export function PortfolioPreview({ media, cover = false, linked = true }: { media?: Media; cover?: boolean; linked?: boolean }) {
  const [failed,setFailed] = useState(false);
  if (!media || failed) return <div className="portfolio-preview portfolio-no-preview"><span>{failed ? 'Preview tidak tersedia. Buka file original.' : 'Belum ada media'}</span></div>;
  return <div className={`portfolio-preview${cover ? ' portfolio-brand-cover' : ''}`}>{media.mime_type.startsWith('video/') ? <><video controls={!linked} preload="metadata" width={960} height={640} onError={()=>setFailed(true)} src={`/api/documents/${media.id}`} aria-label={media.name} />{linked && <span className="portfolio-video-label">Video</span>}</> : <img src={`/api/documents/${media.id}`} alt={media.name} width={960} height={640} loading={cover ? 'eager' : 'lazy'} fetchPriority={cover ? 'high' : 'auto'} onError={()=>setFailed(true)} />}</div>;
}
export function PortfolioPlayablePreview(props: {media?:Media;cover?:boolean}) {
  return <PortfolioPreview {...props} linked={false} />;
}
export function PortfolioMediaLibrary({ clientId, media }: { clientId: string; media: Media[] }) {
  const router = useRouter();
  const [query,setQuery] = useState('');
  const [message,setMessage] = useState('');
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  const [files,setFiles] = useState<{id:string;name:string;mimeType:string}[]>([]);
  const [folder,setFolder] = useState('');
  const [nextPage,setNextPage] = useState('');
  const [trail,setTrail] = useState<{id:string;name:string}[]>([]);
  async function browse(id='', nextTrail: typeof trail = [], pageToken='') {
    setBusy(true); setError('');
    try {
      const response = await fetch(`/api/portfolio/drive?client_id=${clientId}&folder=${encodeURIComponent(id)}&page_token=${encodeURIComponent(pageToken)}`);
      const result = await response.json();
      if (!response.ok) throw new Error(result.error);
      setFiles(previous=>pageToken ? [...previous,...(result.files ?? [])] : result.files ?? []); setFolder(id); setTrail(nextTrail); setNextPage(result.nextPageToken ?? '');
      if (!result.files?.length) setMessage('Folder ini belum berisi gambar, video, atau subfolder.');
    } catch(e) { setError(e instanceof Error ? e.message : 'Drive gagal dimuat.'); }
    finally { setBusy(false); }
  }
  async function importFile(id:string) {
    setBusy(true); setError('');setMessage('');
    try {
      const response = await fetch('/api/portfolio/drive',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({client_id:clientId,file_id:id,folder})});
      const result = await response.json(); if (!response.ok) throw new Error(result.error);
      setMessage('File Drive terhubung. Pilih file pada form portfolio.'); router.refresh();
    } catch(e) { setError(e instanceof Error ? e.message : 'File gagal dihubungkan.'); } finally {setBusy(false);}
  }
  async function upload(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();const form=event.currentTarget;
    setBusy(true);setError('');setMessage('');
    try {
      const response=await fetch('/api/documents/upload',{method:'POST',headers:{Accept:'application/json'},body:new FormData(form)});
      const result=await response.json();if (!response.ok || !result.ok) throw new Error(result.error || 'Upload gagal.');
      setMessage('Media tersimpan di Google Drive. Pilih file pada form portfolio.');form.reset();router.refresh();
    } catch(e){setError(e instanceof Error ? e.message : 'Upload gagal.');} finally {setBusy(false);}
  }
  const filtered=media.filter(m=>m.name.toLowerCase().includes(query.toLowerCase()));
  return <div className="portfolio-library">
    <p>File tetap disimpan di Google Drive BABE. Arsip media portfolio dilakukan dengan menghapus pilihan file dari item; file original tetap tersedia.</p>
    <form onSubmit={upload} className="workspace-form portfolio-form"><input type="hidden" name="client_id" value={clientId} /><input type="hidden" name="category_id" value="clients" /><label>Unggah foto / video<input name="file" type="file" accept="image/jpeg,image/png,video/mp4,video/webm" required disabled={busy} /><small>JPG, PNG, MP4, WebM. Maksimum 4 MB sesuai batas upload workspace. File lebih besar: pilih dari Drive.</small></label><div className="form-actions"><button className="ui-button" disabled={busy} type="submit" aria-busy={busy || undefined}>{busy ? 'Memproses…' : 'Unggah ke Drive'}</button></div></form>
    <button className="ui-button" disabled={busy} onClick={()=>browse()}>Jelajahi Google Drive</button>
    {trail.length>0 && <nav aria-label="Folder Google Drive"><button className="ui-button" disabled={busy} onClick={()=>browse()}>Folder utama</button>{trail.map((t,i)=><button className="ui-button" key={t.id} disabled={busy} onClick={()=>browse(t.id,trail.slice(0,i+1))}>{t.name}</button>)}</nav>}
    {files.length>0 && <ul className="portfolio-drive-list">{files.map(f=><li key={f.id}><span>{f.name}</span><button className="ui-button" disabled={busy || media.some(m=>m.drive_file_id===f.id)} onClick={()=>f.mimeType==='application/vnd.google-apps.folder' ? browse(f.id,[...trail,{id:f.id,name:f.name}]) : importFile(f.id)}>{f.mimeType==='application/vnd.google-apps.folder' ? 'Buka folder' : media.some(m=>m.drive_file_id===f.id) ? 'Terhubung' : 'Pilih file'}</button></li>)}</ul>}
    {nextPage && <button className="ui-button" disabled={busy} onClick={()=>browse(folder,trail,nextPage)}>Muat file Drive lainnya</button>}
    {busy && <p className="portfolio-drive-loading" role="status" aria-busy="true"><span className="ui-loading-indicator" aria-hidden="true" />Menghubungkan Google Drive…</p>}{message && <p role="status">{message}</p>}{error && <p className="workspace-inline-error" role="alert">{error}</p>}
    <label className="portfolio-library-search">Cari media terhubung<input type="search" className="ui-input" value={query} onChange={e=>setQuery(e.target.value)} /></label>
    <div className="portfolio-work-grid">{filtered.map(m=><article className="portfolio-work" key={m.id}><PortfolioPlayablePreview media={m} /><h3>{m.name}</h3><div className="portfolio-links"><a href={`https://drive.google.com/file/d/${encodeURIComponent(m.drive_file_id ?? '')}/view`} target="_blank" rel="noreferrer">Buka file original</a><a href={`/api/documents/${m.id}?download`}>Unduh</a></div></article>)}</div>
    {!filtered.length && <p>Belum ada media yang cocok. Upload atau pilih file dari Drive.</p>}
  </div>;
}
