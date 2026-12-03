"use client";

import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { useFormStatus } from "react-dom";
import { grantFinanceCapability, revokeFinanceCapability } from "@/app/actions/finance-actions";
import { financeCapabilityDetails } from "@/lib/finance-capabilities";
import { invalidateFinancePermissionCache, useFinancePermissions } from "@/components/finance/finance-permission-provider";

export type FinanceAccessMember = {
  id: string;
  full_name: string;
  email: string | null;
  status: "Aktif";
  capabilities: string[];
};

export type FinanceAccessGrant = {
  id: string;
  member_id: string;
  capability: string;
  granted_by: string;
  granted_at: string;
  revoked_at: string | null;
  revoked_by: string | null;
  member_name: string;
  member_email: string | null;
  granted_by_name: string;
  revoked_by_name: string | null;
};

export function RefreshFinancePermissionsOnSave({
  saved,
  memberId,
  capability,
}: {
  saved: boolean;
  memberId: string;
  capability: string;
}) {
  const { snapshot, refreshFinancePermissions } = useFinancePermissions();

  useEffect(() => {
    if (!saved || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(memberId) || !capability.startsWith("finance.")) return;
    invalidateFinancePermissionCache(memberId, capability);
    if (snapshot.userId === memberId) void refreshFinancePermissions();
  }, [saved, memberId, capability, snapshot.userId, refreshFinancePermissions]);

  return null;
}

function capabilityLabel(capability: string): string {
  return financeCapabilityDetails.find((item) => item.capability === capability)?.label ?? capability;
}

function timestamp(value: string): string {
  return new Intl.DateTimeFormat("id-ID", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Jakarta",
  }).format(new Date(value));
}

function CapabilityIcon({ type }: { type: (typeof financeCapabilityDetails)[number]["icon"] }) {
  const paths: Record<typeof type, ReactNode> = {
    overview: <><path d="M4 13h5V4H4zM12 20h8v-7h-8zM12 10h8V4h-8zM4 20h5v-4H4z" /></>,
    account: <><rect x="3.5" y="5" width="17" height="14" rx="2" /><path d="M3.5 9h17M7 14h4" /></>,
    transaction: <><path d="M5 7h14M5 12h10M5 17h7" /><path d="m16 15 3 2-3 2" /></>,
    report: <><path d="M5 19V9M10 19V5M15 19v-7M20 19V3" /></>,
  };
  return <svg className="finance-access-capability-icon" viewBox="0 0 24 24" aria-hidden="true">{paths[type]}</svg>;
}

function GrantSubmitButton({ disabled }: { disabled: boolean }) {
  const { pending } = useFormStatus();
  return <button className="finance-access-primary" type="submit" disabled={disabled || pending} aria-busy={pending || undefined}>
    {pending ? "Menyimpan akses…" : "Berikan Akses"}
  </button>;
}

export function FinanceAccessHeader() {
  return <header className="finance-access-header">
    <p className="finance-access-eyebrow"><span /> STUDIO FINANCE <span className="finance-access-eyebrow-divider">/</span> ACCESS CONTROL</p>
    <h1>Akses Keuangan</h1>
    <p className="finance-access-subtitle">Kelola hak akses anggota terhadap data dan operasional keuangan BABE AGENCY.</p>
    <div className="finance-access-header-note">
      <span className="finance-access-lock" aria-hidden="true">⌑</span>
      <p>Hak akses diberikan secara eksplisit kepada anggota aktif dan dapat dicabut kapan saja.</p>
    </div>
  </header>;
}

export function AccessOverviewCards({
  activeGrants,
  activeCapabilities,
  revokedGrants,
}: {
  activeGrants: number;
  activeCapabilities: number;
  revokedGrants: number;
}) {
  return <section className="finance-access-overview" aria-label="Ringkasan akses keuangan">
    <Link href="/settings/workspace/financial-access?status=active" className="finance-access-metric">
      <span className="finance-access-metric-icon finance-access-metric-icon-active" aria-hidden="true">✓</span>
      <span className="finance-access-metric-label">Grant aktif</span>
      <strong>{activeGrants.toLocaleString("id-ID")}</strong>
      <small>Kapabilitas yang sedang berlaku</small>
    </Link>
    <div className="finance-access-metric">
      <span className="finance-access-metric-icon" aria-hidden="true">◇</span>
      <span className="finance-access-metric-label">Kapabilitas aktif</span>
      <strong>{activeCapabilities.toLocaleString("id-ID")}</strong>
      <small>Jenis izin dengan grant aktif</small>
    </div>
    <Link href="/settings/workspace/financial-access?status=revoked" className="finance-access-metric">
      <span className="finance-access-metric-icon finance-access-metric-icon-revoked" aria-hidden="true">↗</span>
      <span className="finance-access-metric-label">Akses dicabut</span>
      <strong>{revokedGrants.toLocaleString("id-ID")}</strong>
      <small>Rekam historis yang dipertahankan</small>
    </Link>
  </section>;
}

function MemberSelector({ members, hasCompleteSummaries }: { members: FinanceAccessMember[]; hasCompleteSummaries: boolean }) {
  const [search, setSearch] = useState("");
  const [memberId, setMemberId] = useState("");
  const normalizedSearch = search.trim().toLocaleLowerCase("id-ID");
  const filteredMembers = members.filter((member) =>
    `${member.full_name} ${member.email ?? ""}`.toLocaleLowerCase("id-ID").includes(normalizedSearch));
  const selectedMember = members.find((member) => member.id === memberId);
  const activeAccess = selectedMember?.capabilities.map(capabilityLabel) ?? [];

  return <div className="finance-access-member-selector">
    <label htmlFor="finance-member-search">Anggota aktif</label>
    <input
      id="finance-member-search"
      type="search"
      value={search}
      onChange={(event) => {
        setSearch(event.currentTarget.value);
        setMemberId("");
      }}
      placeholder="Cari nama atau email anggota"
      autoComplete="off"
    />
    <select name="member_id" aria-label="Pilih anggota aktif" required value={memberId} onChange={(event) => setMemberId(event.currentTarget.value)}>
      <option value="" disabled>{members.length ? "Pilih anggota" : "Tidak ada anggota aktif"}</option>
      {filteredMembers.map((member) => <option key={member.id} value={member.id}>{member.full_name}{member.email ? ` · ${member.email}` : ""}</option>)}
    </select>
    {selectedMember
      ? <div className="finance-access-member-summary">
        <span className="finance-access-status finance-access-status-active">Aktif</span>
        <span>{!hasCompleteSummaries
          ? "Ringkasan akses belum lengkap; server akan memeriksa sebelum pemberian."
          : activeAccess.length ? `Akses aktif: ${activeAccess.join(", ")}` : "Belum memiliki akses keuangan aktif."}</span>
      </div>
      : <small className="finance-access-help">{filteredMembers.length} anggota aktif tersedia. Anggota nonaktif tidak dapat dipilih.</small>}
  </div>;
}

function CapabilitySelector({
  selected,
  onSelect,
}: {
  selected: string;
  onSelect: (capability: string) => void;
}) {
  return <fieldset className="finance-access-capability-selector">
    <legend>Kapabilitas keuangan</legend>
    <div className="finance-access-capability-grid">
      {financeCapabilityDetails.map((item) => <button
        className={`finance-access-capability${selected === item.capability ? " is-selected" : ""}`}
        type="button"
        key={item.capability}
        aria-pressed={selected === item.capability}
        onClick={() => onSelect(item.capability)}
      >
        <span className="finance-access-capability-top">
          <CapabilityIcon type={item.icon} />
          <span className="finance-access-radio" aria-hidden="true">{selected === item.capability ? "✓" : ""}</span>
        </span>
        <strong>{item.label}</strong>
        <small>{item.description}</small>
      </button>)}
    </div>
    <input type="hidden" name="capability" value={selected} />
  </fieldset>;
}

function PermissionPreview({ member, capability }: { member?: FinanceAccessMember; capability: string }) {
  const selectedCapability = financeCapabilityDetails.find((item) => item.capability === capability);
  const alreadyGranted = Boolean(member && member.capabilities.includes(capability));
  return <aside className={`finance-access-preview${alreadyGranted ? " finance-access-preview-warning" : ""}`} aria-live="polite">
    <div className="finance-access-preview-mark" aria-hidden="true">✓</div>
    <div>
      <span className="finance-access-kicker">RINGKASAN IZIN</span>
      <h3>{member && selectedCapability ? `${member.full_name} akan dapat` : "Pilih anggota dan kapabilitas"}</h3>
      <p>{selectedCapability?.description ?? "Ringkasan izin akan tampil setelah pilihan dibuat."}</p>
      <small>{alreadyGranted
        ? "Kapabilitas ini sudah aktif untuk anggota tersebut."
        : "Hanya kapabilitas yang dipilih yang diberikan. Peran global tidak menambahkan izin keuangan."}</small>
    </div>
  </aside>;
}

export function GrantAccessForm({
  members,
  hasCompleteSummaries,
}: {
  members: FinanceAccessMember[];
  hasCompleteSummaries: boolean;
}) {
  const [selectedCapability, setSelectedCapability] = useState("");
  const [memberId, setMemberId] = useState("");
  const selectedMember = members.find((member) => member.id === memberId);
  const duplicate = Boolean(selectedMember && selectedCapability && selectedMember.capabilities.includes(selectedCapability));

  return <section className="finance-access-grant" aria-labelledby="grant-access-title">
    <div className="finance-access-grant-heading">
      <div>
        <span className="finance-access-kicker">AKSES EKSPLISIT</span>
        <h2 id="grant-access-title">Berikan akses</h2>
        <p>Berikan satu kapabilitas spesifik kepada anggota aktif.</p>
      </div>
      <span className="finance-access-owner-mark"><span aria-hidden="true">♙</span> Pengelola workspace</span>
    </div>
    {!members.length
      ? <div className="finance-access-empty">Belum ada anggota aktif yang dapat diberikan akses keuangan.</div>
      : <form action={grantFinanceCapability} className="finance-access-grant-form" onChange={(event) => {
        const formData = new FormData(event.currentTarget);
        setMemberId(String(formData.get("member_id") ?? ""));
      }}>
        <MemberSelector members={members} hasCompleteSummaries={hasCompleteSummaries} />
        <CapabilitySelector selected={selectedCapability} onSelect={setSelectedCapability} />
        {!hasCompleteSummaries && <p className="finance-access-help">Ringkasan izin anggota tidak lengkap. Akses akan diverifikasi kembali sebelum disimpan.</p>}
        <PermissionPreview member={selectedMember} capability={selectedCapability} />
        <div className="finance-access-grant-footer">
          <span>{duplicate ? "Anggota ini sudah memiliki kapabilitas aktif tersebut." : "Akses baru berlaku setelah dikonfirmasi server."}</span>
          <GrantSubmitButton disabled={!memberId || !selectedCapability || duplicate} />
        </div>
      </form>}
  </section>;
}

export function AccessFilterToolbar({
  search,
  capability,
  status,
  dateFrom,
  dateTo,
  hasFilters,
}: {
  search: string;
  capability: string;
  status: string;
  dateFrom: string;
  dateTo: string;
  hasFilters: boolean;
}) {
  return <form className="finance-access-filters" method="get" action="/settings/workspace/financial-access">
    <label>
      <span>Anggota atau kapabilitas</span>
      <input type="search" name="q" defaultValue={search} placeholder="Nama, email, kapabilitas" />
    </label>
    <label>
      <span>Kapabilitas</span>
      <select name="capability" defaultValue={capability}>
        <option value="">Semua kapabilitas</option>
        {financeCapabilityDetails.map((item) => <option key={item.capability} value={item.capability}>{item.label}</option>)}
      </select>
    </label>
    <label>
      <span>Status</span>
      <select name="status" defaultValue={status}>
        <option value="">Semua status</option>
        <option value="active">Aktif</option>
        <option value="revoked">Dicabut</option>
      </select>
    </label>
    <label>
      <span>Diberikan sejak</span>
      <input type="date" name="from" defaultValue={dateFrom} />
    </label>
    <label>
      <span>Sampai</span>
      <input type="date" name="to" defaultValue={dateTo} />
    </label>
    <div className="finance-access-filter-actions">
      <button className="finance-access-filter-submit" type="submit">Terapkan</button>
      {hasFilters && <Link href="/settings/workspace/financial-access">Reset</Link>}
    </div>
  </form>;
}

function AccessStatusBadge({ revoked }: { revoked: boolean }) {
  return <span className={`finance-access-status ${revoked ? "finance-access-status-revoked" : "finance-access-status-active"}`}>
    <span aria-hidden="true" />{revoked ? "Dicabut" : "Aktif"}
  </span>;
}

function AccessHistoryTimeline({ grant }: { grant: FinanceAccessGrant }) {
  return <ol className="finance-access-timeline">
    <li>
      <span className="finance-access-timeline-dot" aria-hidden="true" />
      <div><strong>Akses diberikan</strong><p>Oleh {grant.granted_by_name} · {timestamp(grant.granted_at)}</p></div>
    </li>
    {grant.revoked_at && <li className="is-revoked">
      <span className="finance-access-timeline-dot" aria-hidden="true" />
      <div><strong>Akses dicabut</strong><p>Oleh {grant.revoked_by_name ?? "Identitas tidak tersedia"} · {timestamp(grant.revoked_at)}</p></div>
    </li>}
    {!grant.revoked_at && <li className="finance-access-timeline-pending">
      <span className="finance-access-timeline-dot" aria-hidden="true" />
      <div><strong>Status saat ini</strong><p>Kapabilitas ini masih aktif.</p></div>
    </li>}
  </ol>;
}

function RevokeSubmitButton() {
  const { pending } = useFormStatus();
  return <button className="finance-access-danger-button" type="submit" disabled={pending} aria-busy={pending || undefined}>
    {pending ? "Mencabut…" : "Ya, Cabut Akses"}
  </button>;
}

export function AccessHistoryTable({ grants, hasFilters }: { grants: FinanceAccessGrant[]; hasFilters: boolean }) {
  const [detailGrant, setDetailGrant] = useState<FinanceAccessGrant | null>(null);
  const [revokeGrant, setRevokeGrant] = useState<FinanceAccessGrant | null>(null);
  useEffect(() => {
    if (!detailGrant && !revokeGrant) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setDetailGrant(null);
        setRevokeGrant(null);
      }
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [detailGrant, revokeGrant]);

  if (!grants.length) return <div className="finance-access-empty">
    {hasFilters ? "Tidak ada riwayat akses yang cocok dengan filter." : "Belum ada riwayat pemberian akses keuangan."}
  </div>;

  return <>
    <div className="finance-access-table-wrap">
      <table className="finance-access-table">
        <thead><tr>
          <th>Anggota</th><th>Kapabilitas</th><th>Diberikan oleh</th><th>Tanggal diberikan</th><th>Status</th><th>Aksi</th>
        </tr></thead>
        <tbody>{grants.map((grant) => <tr key={grant.id}>
          <td><strong className="finance-access-member-name">{grant.member_name}</strong>{grant.member_email && <small>{grant.member_email}</small>}</td>
          <td><strong>{capabilityLabel(grant.capability)}</strong><small>{financeCapabilityDetails.find((item) => item.capability === grant.capability)?.description}</small></td>
          <td>{grant.granted_by_name}</td>
          <td>{timestamp(grant.granted_at)}</td>
          <td><AccessStatusBadge revoked={Boolean(grant.revoked_at)} /></td>
          <td><div className="finance-access-row-actions">
            {!grant.revoked_at && <button className="finance-access-revoke-link" type="button" onClick={() => setRevokeGrant(grant)}>Cabut akses</button>}
            <button className="finance-access-detail-button" type="button" onClick={() => setDetailGrant(grant)}>Riwayat</button>
          </div></td>
        </tr>)}</tbody>
      </table>
    </div>
    <div className="finance-access-mobile-list">
      {grants.map((grant) => <article className="finance-access-mobile-card" key={grant.id}>
        <header><AccessStatusBadge revoked={Boolean(grant.revoked_at)} /><strong>{grant.member_name}</strong></header>
        {grant.member_email && <small>{grant.member_email}</small>}
        <h3>{capabilityLabel(grant.capability)}</h3>
        <p>Diberikan oleh {grant.granted_by_name}</p>
        <time dateTime={grant.granted_at}>{timestamp(grant.granted_at)}</time>
        <div className="finance-access-row-actions">
          {!grant.revoked_at && <button className="finance-access-revoke-link" type="button" onClick={() => setRevokeGrant(grant)}>Cabut akses</button>}
          <button className="finance-access-detail-button" type="button" onClick={() => setDetailGrant(grant)}>Riwayat</button>
        </div>
      </article>)}
    </div>

    {detailGrant && <div className="finance-access-modal-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget) setDetailGrant(null);
    }}>
      <section className="finance-access-dialog" role="dialog" aria-modal="true" aria-labelledby="access-detail-title">
        <button className="finance-access-dialog-close" type="button" aria-label="Tutup riwayat akses" onClick={() => setDetailGrant(null)}>×</button>
        <span className="finance-access-kicker">REKAM AUDIT</span>
        <h2 id="access-detail-title">Detail akses</h2>
        <dl className="finance-access-detail-list">
          <div><dt>Anggota</dt><dd>{detailGrant.member_name}{detailGrant.member_email ? ` · ${detailGrant.member_email}` : ""}</dd></div>
          <div><dt>Kapabilitas</dt><dd>{capabilityLabel(detailGrant.capability)}</dd></div>
          <div><dt>Status</dt><dd><AccessStatusBadge revoked={Boolean(detailGrant.revoked_at)} /></dd></div>
        </dl>
        <AccessHistoryTimeline grant={detailGrant} />
        <button className="finance-access-dialog-back" type="button" onClick={() => setDetailGrant(null)}>Tutup</button>
      </section>
    </div>}

    {revokeGrant && <div className="finance-access-modal-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget) setRevokeGrant(null);
    }}>
      <section className="finance-access-dialog finance-access-revoke-dialog" role="alertdialog" aria-modal="true" aria-labelledby="revoke-access-title">
        <button className="finance-access-dialog-close" type="button" aria-label="Tutup konfirmasi" onClick={() => setRevokeGrant(null)}>×</button>
        <span className="finance-access-dialog-warning" aria-hidden="true">!</span>
        <span className="finance-access-kicker">TINDAKAN KEAMANAN</span>
        <h2 id="revoke-access-title">Cabut akses keuangan?</h2>
        <p>Anggota ini tidak akan lagi memiliki kapabilitas keuangan yang dipilih. Riwayat akses tetap disimpan.</p>
        <dl className="finance-access-detail-list">
          <div><dt>Anggota</dt><dd>{revokeGrant.member_name}</dd></div>
          <div><dt>Kapabilitas</dt><dd>{capabilityLabel(revokeGrant.capability)}</dd></div>
          <div><dt>Status saat ini</dt><dd><AccessStatusBadge revoked={false} /></dd></div>
        </dl>
        <div className="finance-access-dialog-actions">
          <button className="finance-access-dialog-back" type="button" onClick={() => setRevokeGrant(null)}>Kembali</button>
          <form action={revokeFinanceCapability}>
            <input type="hidden" name="id" value={revokeGrant.id} />
            <RevokeSubmitButton />
          </form>
        </div>
      </section>
    </div>}
  </>;
}
