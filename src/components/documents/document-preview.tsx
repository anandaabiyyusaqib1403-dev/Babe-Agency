"use client";

import Image from "next/image";
import { useCallback, useEffect, useRef, useState } from "react";

export function DocumentPreview({ documentId, name, mimeType, storageProvider = "google_drive" }: { documentId: string; name: string; mimeType: string; storageProvider?: string }) {
  const [loading, setLoading] = useState(true);
  const [sourceReady, setSourceReady] = useState(false);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [fullscreen, setFullscreen] = useState(false);
  const previewRef = useRef<HTMLElement>(null);
  const source = `/api/documents/${documentId}`;
  const previewable = storageProvider === "google_drive" && (mimeType === "application/pdf" || mimeType.startsWith("image/") || mimeType.startsWith("video/"));

  const checkAvailability = useCallback(async (signal: AbortSignal) => {
    setLoading(true);
    setSourceReady(false);
    setError("");
    try {
      const response = await fetch(`${source}?check=1`, { cache: "no-store", signal });
      if (!response.ok) {
        const message = await response.text();
        throw new Error(message || `Preview could not be loaded (HTTP ${response.status}).`);
      }
      setSourceReady(true);
    } catch (reason) {
      if (signal.aborted) return;
      setError(reason instanceof Error ? reason.message : "The Google Drive preview could not be loaded.");
      setLoading(false);
    }
  }, [source]);

  useEffect(() => {
    const controller = new AbortController();
    void checkAvailability(controller.signal);
    return () => controller.abort();
  }, [attempt, checkAvailability]);

  useEffect(() => {
    function updateFullscreen() {
      setFullscreen(document.fullscreenElement === previewRef.current);
    }
    document.addEventListener("fullscreenchange", updateFullscreen);
    return () => document.removeEventListener("fullscreenchange", updateFullscreen);
  }, []);

  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement === previewRef.current) await document.exitFullscreen();
      else await previewRef.current?.requestFullscreen();
    } catch {
      setError("Fullscreen preview is not available in this browser.");
    }
  }

  if (!previewable) {
    return <div className="document-preview-empty">
      <h3>Preview unavailable</h3>
      <p>{storageProvider === "google_drive" ? "This file type can be opened in Google Drive or downloaded for local viewing." : "A preview or download route is not available for this storage provider."}</p>
    </div>;
  }

  return <section ref={previewRef} className={`document-preview-viewport${fullscreen ? " is-fullscreen" : ""}`} aria-label="Document preview">
    <div className="document-preview-toolbar">
      <p>{mimeType === "application/pdf" ? "PDF preview · Google Drive" : mimeType.startsWith("video/") ? "Video preview · Google Drive" : "Image preview · Google Drive"}</p>
      <button className="document-preview-fullscreen" type="button" onClick={toggleFullscreen} disabled={!sourceReady} aria-label={fullscreen ? "Exit full screen" : "View full screen"}>
        {fullscreen ? "Exit full screen" : "Full screen"}
      </button>
    </div>
    <div className="document-preview-content">
      {sourceReady && mimeType === "application/pdf" && <iframe
        key={`${source}-${attempt}`}
        className="document-preview-frame"
        src={source}
        title={`PDF preview for ${name}`}
        onLoad={() => setLoading(false)}
        onError={() => { setError("The PDF preview could not be rendered. Download the file or open it in Google Drive."); setLoading(false); }}
      />}
      {sourceReady && mimeType.startsWith("image/") && <Image
        key={`${source}-${attempt}`}
        unoptimized
        width={1600}
        height={1200}
        className="document-image-preview"
        src={source}
        alt={name}
        onLoad={() => setLoading(false)}
        onError={() => { setError("The image preview could not be rendered. Download the file or open it in Google Drive."); setLoading(false); }}
      />}
      {sourceReady && mimeType.startsWith("video/") && <video
        key={`${source}-${attempt}`}
        className="document-video-preview"
        src={source}
        controls
        preload="metadata"
        onLoadedMetadata={() => setLoading(false)}
        onError={() => { setError("The video preview could not be rendered. Download the file or open it in Google Drive."); setLoading(false); }}
      />}
      {loading && !error && <div className="document-preview-state" role="status" aria-live="polite">
        <span className="ui-loading-indicator" aria-hidden="true" />
        <strong>Loading preview</strong>
        <span>Connecting securely to Google Drive…</span>
      </div>}
      {error && <div className="document-preview-state document-preview-error" role="alert">
        <strong>Preview unavailable</strong>
        <span>{error}</span>
        <button type="button" onClick={() => setAttempt(value => value + 1)}>Try again</button>
      </div>}
    </div>
  </section>;
}
