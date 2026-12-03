"use client";

import { Palette, Type } from "lucide-react";
import type { ClientBrandProfileData } from "@/lib/client-brand-profile";

type Props = {
  profile: ClientBrandProfileData["profile"];
  brief: ClientBrandProfileData["brief"];
  onProfileChange: (
    field: Exclude<keyof ClientBrandProfileData["profile"], "services" | "colors" | "socialAccounts">,
    value: string,
  ) => void;
  onBriefTextChange: (
    field: Exclude<keyof ClientBrandProfileData["brief"], "competitors">,
    value: string,
  ) => void;
  onCompetitorsChange: (competitors: string[]) => void;
};

export default function ClientBrandGuidelinesFields({
  profile,
  brief,
  onProfileChange,
  onBriefTextChange,
  onCompetitorsChange,
}: Props) {
  return (
    <>
      <section className="brand-section" aria-labelledby="brand-guidelines-title">
        <div className="brand-section-header">
          <span className="brand-section-icon"><Palette size={18} aria-hidden="true" /></span>
          <div>
            <span className="brand-section-number">PANDUAN VISUAL</span>
            <h3 id="brand-guidelines-title">Tipografi dan warna</h3>
            <p>Dokumentasikan aturan visual yang digunakan tim kreatif.</p>
          </div>
        </div>
        <div className="brand-fields">
          <div className="brand-field">
            <label htmlFor="brand-heading-font">Heading font</label>
            <input
              id="brand-heading-font"
              className="brand-input"
              maxLength={120}
              value={profile.headingFont}
              onChange={event => onProfileChange("headingFont", event.target.value)}
              placeholder="Contoh: TT Norms"
            />
          </div>
          <div className="brand-field">
            <label htmlFor="brand-body-font">Body font</label>
            <input
              id="brand-body-font"
              className="brand-input"
              maxLength={120}
              value={profile.bodyFont}
              onChange={event => onProfileChange("bodyFont", event.target.value)}
              placeholder="Contoh: Inter"
            />
          </div>
          <div className="brand-field full">
            <label htmlFor="brand-typography-notes">Catatan tipografi</label>
            <textarea
              id="brand-typography-notes"
              className="brand-textarea"
              rows={3}
              maxLength={2000}
              value={profile.typographyNotes}
              onChange={event => onProfileChange("typographyNotes", event.target.value)}
              placeholder="Panduan penggunaan heading, body text, dan hierarki tipografi..."
            />
          </div>
        </div>
      </section>

      <section className="brand-section" aria-labelledby="brand-strategy-title">
        <div className="brand-section-header">
          <span className="brand-section-icon"><Type size={18} aria-hidden="true" /></span>
          <div>
            <span className="brand-section-number">STRATEGI & KOMUNIKASI</span>
            <h3 id="brand-strategy-title">Positioning dan arahan brand</h3>
            <p>Informasi strategi menjadi dasar brief konten dan komunikasi.</p>
          </div>
        </div>
        <div className="brand-fields">
          <div className="brand-field">
            <label htmlFor="brand-positioning">Brand positioning</label>
            <textarea
              id="brand-positioning"
              className="brand-textarea"
              rows={3}
              maxLength={4000}
              value={brief.positioning}
              onChange={event => onBriefTextChange("positioning", event.target.value)}
              placeholder="Bagaimana brand ingin dikenal oleh audiens?"
            />
          </div>
          <div className="brand-field">
            <label htmlFor="brand-target-audience">Target audiens</label>
            <textarea
              id="brand-target-audience"
              className="brand-textarea"
              rows={3}
              maxLength={4000}
              value={brief.targetAudience}
              onChange={event => onBriefTextChange("targetAudience", event.target.value)}
              placeholder="Usia, demografi, kebutuhan, dan karakter target..."
            />
          </div>
          <div className="brand-field">
            <label htmlFor="brand-tone-of-voice">Tone of voice</label>
            <textarea
              id="brand-tone-of-voice"
              className="brand-textarea"
              rows={3}
              maxLength={1000}
              value={brief.toneOfVoice}
              onChange={event => onBriefTextChange("toneOfVoice", event.target.value)}
              placeholder="Friendly, profesional, playful..."
            />
          </div>
          <div className="brand-field">
            <label htmlFor="brand-usp">Unique Selling Proposition (USP)</label>
            <textarea
              id="brand-usp"
              className="brand-textarea"
              rows={3}
              maxLength={4000}
              value={brief.usp}
              onChange={event => onBriefTextChange("usp", event.target.value)}
              placeholder="Keunggulan utama brand dibanding alternatif lain..."
            />
          </div>
          <div className="brand-field full">
            <label htmlFor="brand-visual-direction">Arahan visual</label>
            <textarea
              id="brand-visual-direction"
              className="brand-textarea"
              rows={3}
              maxLength={4000}
              value={brief.visualDirection}
              onChange={event => onBriefTextChange("visualDirection", event.target.value)}
              placeholder="Photography style, mood, composition, dan referensi visual..."
            />
          </div>
          <div className="brand-field full">
            <label htmlFor="brand-competitors">Kompetitor / referensi pasar</label>
            <textarea
              id="brand-competitors"
              className="brand-textarea"
              rows={3}
              maxLength={9090}
              value={brief.competitors.join("\n")}
              onChange={event => onCompetitorsChange(event.target.value.split(/\r?\n/))}
              placeholder={"Satu nama per baris\nContoh: Brand Nusantara"}
            />
            <small className="brand-helper">Maksimal 30 nama, masing-masing hingga 300 karakter.</small>
          </div>
        </div>
      </section>
    </>
  );
}
