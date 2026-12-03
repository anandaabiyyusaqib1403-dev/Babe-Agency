"use client";

import { Building2, MapPin } from "lucide-react";
import type { ClientBrandProfileData } from "@/lib/client-brand-profile";

type Props = {
  client: ClientBrandProfileData["client"];
  profile: ClientBrandProfileData["profile"];
  onClientChange: (field: keyof ClientBrandProfileData["client"], value: string) => void;
  onProfileChange: (
    field: Exclude<keyof ClientBrandProfileData["profile"], "services" | "colors" | "socialAccounts">,
    value: string,
  ) => void;
};

const industries = [
  "Food & Beverage",
  "Fashion & Lifestyle",
  "Beauty & Personal Care",
  "Technology",
  "Education",
  "Retail & Commerce",
  "Hospitality",
  "Professional Services",
  "Other",
];

export default function ClientBrandIdentityFields({
  client,
  profile,
  onClientChange,
  onProfileChange,
}: Props) {
  return (
    <>
      <section className="brand-section" aria-labelledby="brand-identity-title">
        <div className="brand-section-header">
          <span className="brand-section-icon"><Building2 size={18} aria-hidden="true" /></span>
          <div>
            <span className="brand-section-number">01 / IDENTITAS BRAND</span>
            <h3 id="brand-identity-title">Informasi utama brand</h3>
            <p>Identitas bisnis yang menjadi referensi seluruh pekerjaan client.</p>
          </div>
        </div>
        <div className="brand-fields">
          <div className="brand-field">
            <label htmlFor="brand-name">Nama brand *</label>
            <input
              id="brand-name"
              className="brand-input"
              required
              maxLength={160}
              value={client.brandName}
              onChange={event => onClientChange("brandName", event.target.value)}
              placeholder="Contoh: Rempah Azmi"
            />
          </div>
          <div className="brand-field">
            <label htmlFor="brand-industry">Industri / kategori bisnis</label>
            <select
              id="brand-industry"
              className="brand-input"
              value={client.industry}
              onChange={event => onClientChange("industry", event.target.value)}
            >
              <option value="">Pilih industri</option>
              {industries.map(industry => <option key={industry}>{industry}</option>)}
            </select>
          </div>
          <div className="brand-field">
            <label htmlFor="brand-tagline">Tagline</label>
            <input
              id="brand-tagline"
              className="brand-input"
              maxLength={240}
              value={profile.tagline}
              onChange={event => onProfileChange("tagline", event.target.value)}
              placeholder="Tagline brand"
            />
          </div>
          <div className="brand-field">
            <label htmlFor="brand-website">Website resmi</label>
            <input
              id="brand-website"
              className="brand-input"
              type="url"
              maxLength={2048}
              value={profile.website}
              onChange={event => onProfileChange("website", event.target.value)}
              placeholder="https://website.com"
            />
          </div>
          <div className="brand-field full">
            <div className="brand-label-row">
              <label htmlFor="brand-description">Deskripsi brand</label>
              <span className="brand-counter">{profile.description.length}/4000</span>
            </div>
            <textarea
              id="brand-description"
              className="brand-textarea"
              rows={4}
              maxLength={4000}
              value={profile.description}
              onChange={event => onProfileChange("description", event.target.value)}
              placeholder="Ceritakan bisnis, produk utama, karakter, dan nilai yang ingin disampaikan..."
            />
          </div>
        </div>
      </section>

      <section className="brand-section" aria-labelledby="brand-contact-title">
        <div className="brand-section-header">
          <span className="brand-section-icon"><MapPin size={18} aria-hidden="true" /></span>
          <div>
            <span className="brand-section-number">02 / KONTAK BISNIS</span>
            <h3 id="brand-contact-title">Kontak dan lokasi</h3>
            <p>Informasi komunikasi dan lokasi resmi brand.</p>
          </div>
        </div>
        <div className="brand-fields">
          <div className="brand-field">
            <label htmlFor="brand-email">Email bisnis</label>
            <input
              id="brand-email"
              className="brand-input"
              type="email"
              maxLength={254}
              value={client.email}
              onChange={event => onClientChange("email", event.target.value)}
              placeholder="hello@brand.com"
            />
          </div>
          <div className="brand-field">
            <label htmlFor="brand-contact-person">Nama contact person</label>
            <input
              id="brand-contact-person"
              className="brand-input"
              maxLength={160}
              value={client.contactPerson}
              onChange={event => onClientChange("contactPerson", event.target.value)}
              placeholder="Nama contact person"
            />
          </div>
          <div className="brand-field">
            <label htmlFor="brand-phone">Nomor telepon</label>
            <input
              id="brand-phone"
              className="brand-input"
              type="tel"
              maxLength={80}
              value={client.phone}
              onChange={event => onClientChange("phone", event.target.value)}
              placeholder="+62 812..."
            />
          </div>
          <div className="brand-field">
            <label htmlFor="brand-whatsapp">WhatsApp bisnis</label>
            <input
              id="brand-whatsapp"
              className="brand-input"
              type="tel"
              maxLength={80}
              value={profile.whatsapp}
              onChange={event => onProfileChange("whatsapp", event.target.value)}
              placeholder="+62 812..."
            />
          </div>
          <div className="brand-field">
            <label htmlFor="brand-city">Kota</label>
            <input
              id="brand-city"
              className="brand-input"
              maxLength={120}
              value={profile.city}
              onChange={event => onProfileChange("city", event.target.value)}
              placeholder="Jakarta"
            />
          </div>
          <div className="brand-field">
            <label htmlFor="brand-province">Provinsi</label>
            <input
              id="brand-province"
              className="brand-input"
              maxLength={120}
              value={profile.province}
              onChange={event => onProfileChange("province", event.target.value)}
              placeholder="DKI Jakarta"
            />
          </div>
          <div className="brand-field">
            <label htmlFor="brand-country">Negara</label>
            <input
              id="brand-country"
              className="brand-input"
              maxLength={120}
              value={profile.country}
              onChange={event => onProfileChange("country", event.target.value)}
            />
          </div>
          <div className="brand-field full">
            <label htmlFor="brand-address">Alamat bisnis</label>
            <textarea
              id="brand-address"
              className="brand-textarea"
              rows={2}
              maxLength={500}
              value={client.address}
              onChange={event => onClientChange("address", event.target.value)}
              placeholder="Alamat lengkap bisnis..."
            />
          </div>
        </div>
      </section>
    </>
  );
}
