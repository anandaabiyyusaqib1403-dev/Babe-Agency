"use client";

import {
  AtSign,
  BriefcaseBusiness,
  CirclePlay,
  Globe,
  Link2,
  Music2,
  Plus,
  Trash2,
  Users,
  type LucideIcon,
} from "lucide-react";
import {
  brandSocialPlatforms,
  type ClientBrandProfileData,
} from "@/lib/client-brand-profile";

type SocialAccount = ClientBrandProfileData["profile"]["socialAccounts"][number];
type Props = {
  accounts: SocialAccount[];
  onChange: (accounts: SocialAccount[]) => void;
};

const icons = {
  Instagram: AtSign,
  TikTok: Music2,
  Facebook: Users,
  YouTube: CirclePlay,
  LinkedIn: BriefcaseBusiness,
  Website: Globe,
  Other: Link2,
} satisfies Record<SocialAccount["platform"], LucideIcon>;

export default function BrandSocialAccountsEditor({ accounts, onChange }: Props) {
  function update<K extends keyof SocialAccount>(id: string, field: K, value: SocialAccount[K]) {
    onChange(accounts.map(account => account.id === id ? { ...account, [field]: value } : account));
  }

  function add() {
    if (accounts.length >= 60) return;
    onChange([...accounts, {
      id: crypto.randomUUID(),
      platform: "Instagram",
      otherPlatform: "",
      username: "",
      url: "",
      followers: null,
      notes: "",
      isActive: true,
    }]);
  }

  return (
    <section className="brand-section" aria-labelledby="brand-social-title">
      <div className="brand-section-header">
        <span className="brand-section-icon"><Globe size={18} aria-hidden="true" /></span>
        <div>
          <span className="brand-section-number">DIGITAL PRESENCE</span>
          <h3 id="brand-social-title">Media sosial dan akun digital</h3>
          <p>Kelola tautan dan informasi akun resmi brand client.</p>
        </div>
      </div>

      <div className="brand-social-list">
        {accounts.map((account, index) => {
          const Icon = icons[account.platform] ?? Globe;
          const invalidFollowers = account.followers !== null
            && (!Number.isSafeInteger(account.followers) || account.followers < 0 || account.followers > 100_000_000);

          return (
            <article className="brand-social-card" key={account.id}>
              <span className="brand-social-icon"><Icon size={18} aria-hidden="true" /></span>
              <div className="brand-social-fields">
                <div className="brand-field">
                  <label htmlFor={`social-platform-${index}`}>Platform</label>
                  <select
                    id={`social-platform-${index}`}
                    className="brand-input"
                    value={account.platform}
                    onChange={event => {
                      const platform = brandSocialPlatforms.find(value => value === event.target.value);
                      if (platform) update(account.id, "platform", platform);
                    }}
                  >
                    {brandSocialPlatforms.map(platform => <option key={platform}>{platform}</option>)}
                  </select>
                </div>
                {account.platform === "Other" && (
                  <div className="brand-field">
                    <label htmlFor={`social-other-${index}`}>Nama platform</label>
                    <input
                      id={`social-other-${index}`}
                      className="brand-input"
                      maxLength={80}
                      required
                      value={account.otherPlatform}
                      onChange={event => update(account.id, "otherPlatform", event.target.value)}
                      placeholder="Nama platform"
                    />
                  </div>
                )}
                <div className="brand-field">
                  <label htmlFor={`social-username-${index}`}>Username / nama akun</label>
                  <input
                    id={`social-username-${index}`}
                    className="brand-input"
                    maxLength={120}
                    value={account.username}
                    onChange={event => update(account.id, "username", event.target.value)}
                    placeholder="@namabrand"
                  />
                </div>
                <div className="brand-field">
                  <label htmlFor={`social-url-${index}`}>URL akun</label>
                  <input
                    id={`social-url-${index}`}
                    className="brand-input"
                    type="url"
                    maxLength={2048}
                    value={account.url}
                    onChange={event => update(account.id, "url", event.target.value)}
                    placeholder="https://..."
                  />
                </div>
                <div className="brand-field">
                  <label htmlFor={`social-followers-${index}`}>Followers</label>
                  <input
                    id={`social-followers-${index}`}
                    className="brand-input"
                    type="number"
                    min={0}
                    max={100_000_000}
                    step={1}
                    aria-invalid={invalidFollowers}
                    value={account.followers ?? ""}
                    onChange={event => update(
                      account.id,
                      "followers",
                      event.target.value === "" ? null : Number(event.target.value),
                    )}
                    placeholder="Opsional"
                  />
                  {invalidFollowers && <small className="brand-color-error">Masukkan jumlah bilangan bulat hingga 100 juta.</small>}
                </div>
                <label className="brand-social-active">
                  <input
                    type="checkbox"
                    checked={account.isActive}
                    onChange={event => update(account.id, "isActive", event.target.checked)}
                  />
                  Akun aktif
                </label>
                <div className="brand-field brand-social-notes">
                  <label htmlFor={`social-notes-${index}`}>Catatan</label>
                  <textarea
                    id={`social-notes-${index}`}
                    className="brand-textarea"
                    rows={2}
                    maxLength={500}
                    value={account.notes}
                    onChange={event => update(account.id, "notes", event.target.value)}
                    placeholder="Catatan akun, audiens, atau penggunaan..."
                  />
                </div>
              </div>
              <button
                type="button"
                className="brand-icon-button danger"
                onClick={() => onChange(accounts.filter(item => item.id !== account.id))}
                aria-label={`Hapus akun sosial ${account.username || account.platform}`}
              >
                <Trash2 size={16} aria-hidden="true" />
              </button>
            </article>
          );
        })}
        {!accounts.length && (
          <div className="brand-empty">
            <Globe size={22} aria-hidden="true" />
            <strong>Belum ada akun digital</strong>
            <span>Tambahkan akun resmi brand untuk melengkapi digital presence.</span>
          </div>
        )}
      </div>
      <button type="button" className="brand-add-button" onClick={add} disabled={accounts.length >= 60}>
        <Plus size={15} aria-hidden="true" />Tambah akun digital
      </button>
      {accounts.length >= 60 && <small className="brand-helper">Maksimal 60 akun.</small>}
    </section>
  );
}
