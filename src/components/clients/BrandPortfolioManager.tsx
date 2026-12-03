"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  AlertCircle,
  Building2,
  Check,
  Eye,
  Info,
  Layers3,
  LoaderCircle,
  Palette,
  Plus,
  RotateCcw,
  Save,
  Trash2,
} from "lucide-react";
import {
  isValidBrandHex,
  normalizeBrandHex,
} from "@/lib/brand-portfolio";
import {
  clientBrandProfileSchema,
  getInitialClientBrandProfileData,
  isClientBrandProfileDataEqual,
  normalizeClientBrandProfileData,
  type ClientBrandProfileData,
  type ClientBrandAsset,
} from "@/lib/client-brand-profile";
import ClientBrandIdentityFields from "./ClientBrandIdentityFields";
import ClientBrandGuidelinesFields from "./ClientBrandGuidelinesFields";
import BrandSocialAccountsEditor from "./BrandSocialAccountsEditor";
import BrandAssetsManager from "./BrandAssetsManager";

export type { ClientBrandProfileData } from "@/lib/client-brand-profile";

type SaveResult = { ok: true } | { ok: false; message: string };
type ProfileTextField = Exclude<keyof ClientBrandProfileData["profile"], "services" | "colors" | "socialAccounts">;
type BriefTextField = Exclude<keyof ClientBrandProfileData["brief"], "competitors">;

type Props = {
  clientId: string;
  clientName: string;
  category: string;
  initialData: ClientBrandProfileData;
  assets: ClientBrandAsset[];
  legacyLogo: { id: string; name: string } | null;
  legacyCover: { id: string; name: string } | null;
  onSave: (data: ClientBrandProfileData) => Promise<SaveResult>;
};

const MAX_SERVICES = 30;
const MAX_COLORS = 12;

export default function BrandPortfolioManager({
  clientId,
  clientName,
  category,
  initialData,
  assets,
  legacyLogo,
  legacyCover,
  onSave,
}: Props) {
  const [form, setForm] = useState(() => getInitialClientBrandProfileData(initialData));
  const [original, setOriginal] = useState(() => getInitialClientBrandProfileData(initialData));
  const sourceData = useRef(getInitialClientBrandProfileData(initialData));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [newService, setNewService] = useState("");

  useEffect(() => {
    const next = getInitialClientBrandProfileData(initialData);
    if (isClientBrandProfileDataEqual(sourceData.current, next)) return;
    sourceData.current = next;
    setForm(next);
    setOriginal(next);
    setError("");
    setSuccess("");
  }, [initialData]);

  const isDirty = useMemo(
    () => !isClientBrandProfileDataEqual(form, original),
    [form, original],
  );
  const validColors = form.profile.colors.every(isValidBrandHex);

  function updateClient<K extends keyof ClientBrandProfileData["client"]>(
    key: K,
    value: ClientBrandProfileData["client"][K],
  ) {
    setForm(previous => ({ ...previous, client: { ...previous.client, [key]: value } }));
    setError("");
    setSuccess("");
  }

  function updateProfile<K extends keyof ClientBrandProfileData["profile"]>(
    key: K,
    value: ClientBrandProfileData["profile"][K],
  ) {
    setForm(previous => ({ ...previous, profile: { ...previous.profile, [key]: value } }));
    setError("");
    setSuccess("");
  }

  function updateProfileText(key: ProfileTextField, value: string) {
    updateProfile(key, value);
  }

  function updateBrief<K extends keyof ClientBrandProfileData["brief"]>(
    key: K,
    value: ClientBrandProfileData["brief"][K],
  ) {
    setForm(previous => ({ ...previous, brief: { ...previous.brief, [key]: value } }));
    setError("");
    setSuccess("");
  }

  function updateBriefText(key: BriefTextField, value: string) {
    updateBrief(key, value);
  }

  function addService() {
    const value = newService.trim();
    if (!value) return;
    if (form.profile.services.length >= MAX_SERVICES) {
      setError(`Maksimal ${MAX_SERVICES} layanan.`);
      return;
    }
    if (form.profile.services.some(service => service.toLowerCase() === value.toLowerCase())) {
      setError("Layanan tersebut sudah ada.");
      return;
    }

    updateProfile("services", [...form.profile.services, value]);
    setNewService("");
  }

  function updateService(index: number, value: string) {
    updateProfile("services", form.profile.services.map((service, itemIndex) => itemIndex === index ? value : service));
  }

  function removeService(index: number) {
    updateProfile("services", form.profile.services.filter((_, itemIndex) => itemIndex !== index));
  }

  function addColor() {
    if (form.profile.colors.length >= MAX_COLORS) {
      setError(`Maksimal ${MAX_COLORS} warna brand.`);
      return;
    }
    updateProfile("colors", [...form.profile.colors, "#174F3B"]);
  }

  function updateColor(index: number, value: string) {
    updateProfile("colors", form.profile.colors.map((color, itemIndex) => itemIndex === index ? value : color));
  }

  function removeColor(index: number) {
    updateProfile("colors", form.profile.colors.filter((_, itemIndex) => itemIndex !== index));
  }

  function resetChanges() {
    setForm(getInitialClientBrandProfileData(original));
    setError("");
    setSuccess("");
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!isDirty || saving) return;

    const payload = normalizeClientBrandProfileData(form);
    const validation = clientBrandProfileSchema.safeParse(payload);
    if (!validation.success) {
      setError(validation.error.issues[0]?.message ?? "Periksa kembali informasi profil brand.");
      return;
    }

    try {
      setSaving(true);
      setError("");
      setSuccess("");
      const result = await onSave(validation.data);
      if (result.ok === false) {
        setError(result.message);
        return;
      }

      const saved = getInitialClientBrandProfileData(validation.data);
      sourceData.current = saved;
      setForm(saved);
      setOriginal(saved);
      setSuccess("Identitas brand berhasil disimpan.");
    } catch {
      setError("Perubahan brand gagal disimpan. Coba lagi.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="brand-manager">
      <header className="brand-manager-intro">
        <div>
          <div className="brand-eyebrow">
            <Building2 size={14} aria-hidden="true" />
            PROFIL CLIENT
          </div>
          <h2>Kelola identitas brand</h2>
          <p>
            Simpan informasi penting client dan panduan brand di satu tempat.
            Data ini akan menjadi acuan tim saat mengerjakan konten, desain,
            dan campaign.
          </p>
        </div>
        <div className="brand-client-chip">
          <span className="brand-client-avatar" aria-hidden="true">
            {form.client.brandName.slice(0, 1).toUpperCase()}
          </span>
          <span>
            <strong>{form.client.brandName || clientName}</strong>
            <small>{form.client.industry || category || "Industri belum diisi"}</small>
          </span>
        </div>
      </header>

      <div className="brand-manager-content">
        <section className="brand-section" aria-labelledby="brand-identity-heading">
          <div className="brand-section-header">
            <span className="brand-section-icon"><Building2 size={18} aria-hidden="true" /></span>
            <div>
              <span className="brand-section-number">01 / INFORMASI CLIENT</span>
              <h3 id="brand-identity-heading">Identitas dan kontak</h3>
              <p>Informasi dasar untuk mengenali dan menghubungi client.</p>
            </div>
          </div>
          <ClientBrandIdentityFields
            client={form.client}
            profile={form.profile}
            onClientChange={updateClient}
            onProfileChange={updateProfileText}
          />
        </section>

        <section className="brand-section" aria-labelledby="brand-assets-heading">
          <div className="brand-section-header">
            <span className="brand-section-icon"><Eye size={18} aria-hidden="true" /></span>
            <div>
              <span className="brand-section-number">02 / FILE BRAND</span>
              <h3 id="brand-assets-heading">Logo dan aset visual</h3>
              <p>Kelola file identitas visual yang digunakan tim.</p>
            </div>
          </div>
          <BrandAssetsManager
            clientId={clientId}
            assets={assets}
            legacyLogo={legacyLogo}
            legacyCover={legacyCover}
          />
        </section>

        <section className="brand-section" aria-labelledby="brand-social-heading">
          <div className="brand-section-header">
            <span className="brand-section-icon"><Building2 size={18} aria-hidden="true" /></span>
            <div>
              <span className="brand-section-number">03 / KANAL DIGITAL</span>
              <h3 id="brand-social-heading">Website dan media sosial</h3>
              <p>Catat akun resmi agar tim mudah menemukan kanal brand.</p>
            </div>
          </div>
          <BrandSocialAccountsEditor
            accounts={form.profile.socialAccounts}
            onChange={accounts => updateProfile("socialAccounts", accounts)}
          />
        </section>

        <section className="brand-section" aria-labelledby="brand-services-title">
          <div className="brand-section-header">
            <span className="brand-section-icon"><Layers3 size={18} aria-hidden="true" /></span>
            <div>
              <span className="brand-section-number">04 / LAYANAN</span>
              <h3 id="brand-services-title">Layanan dan cakupan pekerjaan</h3>
              <p>Daftar layanan yang dikerjakan atau tersedia untuk client ini.</p>
            </div>
          </div>

          <div className="brand-service-list">
            {form.profile.services.length === 0 && (
              <div className="brand-empty">
                <Layers3 size={23} aria-hidden="true" />
                <strong>Belum ada layanan</strong>
                <span>Tambahkan layanan pertama, misalnya desain grafis atau fotografi produk.</span>
              </div>
            )}
            {form.profile.services.map((service, index) => (
              <div className="brand-service-row" key={index}>
                <span className="brand-service-index">{String(index + 1).padStart(2, "0")}</span>
                <input
                  className="brand-input"
                  aria-label={`Nama layanan ${index + 1}`}
                  maxLength={120}
                  value={service}
                  onChange={event => updateService(index, event.target.value)}
                  placeholder="Nama layanan"
                />
                <button
                  type="button"
                  className="brand-icon-button danger"
                  onClick={() => removeService(index)}
                  aria-label={`Hapus layanan ${service || index + 1}`}
                >
                  <Trash2 size={16} aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>

          <div className="brand-add-service">
            <input
              className="brand-input"
              value={newService}
              maxLength={120}
              onChange={event => setNewService(event.target.value)}
              onKeyDown={event => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  addService();
                }
              }}
              placeholder="Contoh: Fotografi produk"
              aria-label="Layanan baru"
            />
            <button
              type="button"
              className="brand-add-button"
              onClick={addService}
              disabled={!newService.trim() || form.profile.services.length >= MAX_SERVICES}
            >
              <Plus size={16} aria-hidden="true" /> Tambah layanan
            </button>
          </div>
          <small className="brand-field-note">
            {form.profile.services.length} dari {MAX_SERVICES} layanan. Nama layanan yang sama tidak dapat ditambahkan dua kali.
          </small>
        </section>

        <section className="brand-section" aria-labelledby="brand-colors-title">
          <div className="brand-section-header">
            <span className="brand-section-icon"><Palette size={18} aria-hidden="true" /></span>
            <div>
              <span className="brand-section-number">05 / IDENTITAS VISUAL</span>
              <h3 id="brand-colors-title">Warna brand</h3>
              <p>Atur palet warna utama yang menjadi acuan materi visual.</p>
            </div>
          </div>

          <div className="brand-color-grid">
            {form.profile.colors.map((color, index) => {
              const previewColor = isValidBrandHex(color) ? normalizeBrandHex(color) : "#FFFFFF";
              return (
                <div className="brand-color-item" key={index}>
                  <div className="brand-color-top">
                    <label htmlFor={`brand-color-hex-${index}`}>Warna {String(index + 1).padStart(2, "0")}</label>
                    <button
                      type="button"
                      className="brand-icon-button danger"
                      onClick={() => removeColor(index)}
                      aria-label={`Hapus warna ${index + 1}`}
                    >
                      <Trash2 size={14} aria-hidden="true" />
                    </button>
                  </div>
                  <div className="brand-color-control">
                    <div className="brand-color-preview" style={{ backgroundColor: previewColor }}>
                      <input
                        type="color"
                        aria-label={`Pilih warna ${index + 1}`}
                        value={previewColor}
                        onChange={event => updateColor(index, event.target.value.toUpperCase())}
                      />
                    </div>
                    <input
                      id={`brand-color-hex-${index}`}
                      className="brand-input brand-hex-input"
                      value={color}
                      onChange={event => updateColor(index, event.target.value.toUpperCase())}
                      onBlur={() => {
                        if (isValidBrandHex(color)) updateColor(index, normalizeBrandHex(color));
                      }}
                      placeholder="#173E31"
                      maxLength={7}
                      aria-label={`Kode HEX warna ${index + 1}`}
                      aria-invalid={!isValidBrandHex(color)}
                    />
                  </div>
                  {!isValidBrandHex(color) && <small className="brand-color-error">Format kode warna belum valid. Gunakan format #RRGGBB.</small>}
                </div>
              );
            })}
          </div>

          <button
            type="button"
            className="brand-add-color"
            onClick={addColor}
            disabled={form.profile.colors.length >= MAX_COLORS}
          >
            <Plus size={16} aria-hidden="true" /> Tambah warna
          </button>
          <small className="brand-field-note">
            {form.profile.colors.length} dari {MAX_COLORS} warna. Pilih warna melalui kotak warna atau masukkan kode HEX.
          </small>

          <div className="brand-palette-preview" aria-live="polite">
            <div className="brand-palette-heading">
              <span><strong>Pratinjau palet warna</strong><small>Lihat kombinasi warna yang sudah dipilih.</small></span>
              <Eye size={17} aria-hidden="true" />
            </div>
            <div className="brand-palette-swatches">
              {form.profile.colors.map((color, index) => (
                <span
                  key={`${index}-${color}`}
                  className="brand-palette-swatch"
                  style={{ backgroundColor: isValidBrandHex(color) ? normalizeBrandHex(color) : "#E9EDEA" }}
                  title={color}
                />
              ))}
            </div>
            <div className="brand-preview-identity">
              <span
                className="brand-preview-monogram"
                style={{ backgroundColor: form.profile.colors[0] && isValidBrandHex(form.profile.colors[0]) ? normalizeBrandHex(form.profile.colors[0]) : "#174F3B" }}
                aria-hidden="true"
              >
                {form.client.brandName.slice(0, 1).toUpperCase()}
              </span>
              <span><strong>{form.client.brandName || clientName}</strong><small>{form.client.industry || category || "Industri belum diisi"}</small></span>
            </div>
          </div>
        </section>

        <section className="brand-section" aria-labelledby="brand-guidelines-heading">
          <div className="brand-section-header">
            <span className="brand-section-icon"><Info size={18} aria-hidden="true" /></span>
            <div>
              <span className="brand-section-number">06 / STRATEGI DAN PANDUAN</span>
              <h3 id="brand-guidelines-heading">Panduan brand</h3>
              <p>Catat karakter, target, dan arahan komunikasi brand sebagai pegangan tim.</p>
            </div>
          </div>
          <ClientBrandGuidelinesFields
            profile={form.profile}
            brief={form.brief}
            onProfileChange={updateProfileText}
            onBriefTextChange={updateBriefText}
            onCompetitorsChange={competitors => updateBrief("competitors", competitors)}
          />
        </section>
      </div>

      <div className="brand-guidance">
        <Info size={17} aria-hidden="true" />
        <div>
          <strong>Untuk tim kreatif</strong>
          <p>
            Informasi di halaman ini menjadi referensi saat mengerjakan konten,
            desain, campaign, dan materi komunikasi client. Pastikan data sesuai
            dengan informasi yang telah disepakati bersama client.
          </p>
        </div>
      </div>

      {error && <div className="brand-feedback error" role="alert"><AlertCircle size={16} aria-hidden="true" />{error}</div>}
      {success && <div className="brand-feedback success" role="status"><Check size={16} aria-hidden="true" />{success}</div>}

      <footer className="brand-save-bar">
        <div className="brand-save-status" role="status" aria-live="polite">
          <span className={`brand-save-dot${isDirty ? " dirty" : ""}`} />
          <span>
            <strong>{isDirty ? "Ada perubahan yang belum disimpan" : "Semua perubahan tersimpan"}</strong>
            <small>{isDirty ? "Simpan perubahan agar informasi terbaru digunakan tim." : "Data brand sudah sesuai dengan data tersimpan."}</small>
          </span>
        </div>
        <div className="brand-save-actions">
          <button type="button" className="brand-reset-button" onClick={resetChanges} disabled={!isDirty || saving}>
            <RotateCcw size={15} aria-hidden="true" /> Reset perubahan
          </button>
          <button type="submit" className="brand-save-button" disabled={!isDirty || saving || !validColors}>
            {saving ? <LoaderCircle size={16} className="brand-spin" aria-hidden="true" /> : <Save size={16} aria-hidden="true" />}
            {saving ? "Menyimpan..." : "Simpan perubahan"}
          </button>
        </div>
      </footer>
    </form>
  );
}