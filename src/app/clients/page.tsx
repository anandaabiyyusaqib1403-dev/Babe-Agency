import { connection } from "next/server";
import Link from "next/link";
import { Table } from "@/components/ui";
import { WorkspaceShell } from "@/components/workspace-shell";
import { getActiveWorkspaceContext } from "@/lib/workspace-access";
import { SetupNotice } from "@/components/setup-notice";
import { createWorkspaceClient } from "@/app/actions/workspace-actions";
import {
  ClientPortfolioGrid,
  BrandMark,
  ClientActions,
} from "@/components/workspace/client-portfolio-grid";
import {
  AddClientButton,
  ClientDirectoryController,
  ClientDirectoryFilters,
} from "@/components/workspace/client-directory-controls";
import {
  buildPortfolioHref,
  resolvePortfolioView,
  sanitizePortfolioSearch,
} from "@/lib/client-portfolio.mjs";
import "./directory.css";

type Params = Record<string, string | string[] | undefined>;

const states = ["lead", "active", "inactive", "archived"] as const;
const pageSize = 20;

const value = (params: Params, key: string) =>
  typeof params[key] === "string" ? String(params[key]).slice(0, 120) : "";

export default async function ClientsPage({
  searchParams,
}: {
  searchParams: Promise<Params>;
}) {
  await connection();

  const ctx = await getActiveWorkspaceContext();
  if (!ctx) return <SetupNotice />;

  const params = await searchParams;
  const q = value(params, "q");
  const status = value(params, "status");
  const industry = value(params, "industry");

  const requestedSort = value(params, "sort");
  const sortKey = ["brand_name", "status", "created_at", "last_activity"].includes(
    requestedSort,
  )
    ? requestedSort
    : "brand_name";

  const direction = value(params, "direction") === "desc" ? "desc" : "asc";
  const page = Math.max(
    1,
    Math.min(10000, Math.floor(Number(value(params, "page")) || 1)),
  );
  const view = resolvePortfolioView(value(params, "view"));
  const searchSafe = sanitizePortfolioSearch(q);

  let query = ctx.supabase
    .from("client_portfolio_directory")
    .select(
      "id,client_name,brand_name,contact_person,email,phone,industry,status,created_at,description,cover_document_id,logo_document_id,published_count,last_activity",
      { count: "exact" },
    )
    .is("deleted_at", null)
    .order(sortKey, { ascending: direction === "asc" })
    .order("id")
    .range((page - 1) * pageSize, page * pageSize - 1);

  if (states.includes(status as (typeof states)[number])) {
    query = query.eq("status", status);
  }
  if (industry) query = query.eq("industry", industry);
  if (searchSafe) {
    query = query.or(
      `brand_name.ilike.%${searchSafe}%,client_name.ilike.%${searchSafe}%,contact_person.ilike.%${searchSafe}%,email.ilike.%${searchSafe}%,phone.ilike.%${searchSafe}%`,
    );
  }

  let [{ data: clients, count, error }, summaries, industryResult] =
    await Promise.all([
      query,
      Promise.all(
        states.map((currentStatus) =>
          ctx.supabase
            .from("clients")
            .select("id", { count: "exact", head: true })
            .is("deleted_at", null)
            .eq("status", currentStatus),
        ),
      ),
      ctx.supabase
        .from("clients")
        .select("industry")
        .is("deleted_at", null)
        .not("industry", "is", null)
        .order("industry")
        .limit(200),
    ]);

  const migrationPending = Boolean(
    error && ["42P01", "PGRST205"].includes(error.code),
  );

  if (migrationPending) {
    let fallback = ctx.supabase
      .from("clients")
      .select(
        "id,client_name,brand_name,contact_person,email,phone,industry,status,created_at,updated_at",
        { count: "exact" },
      )
      .is("deleted_at", null)
      .order(sortKey === "last_activity" ? "updated_at" : sortKey, {
        ascending: direction === "asc",
      })
      .order("id")
      .range((page - 1) * pageSize, page * pageSize - 1);

    if (states.includes(status as (typeof states)[number])) {
      fallback = fallback.eq("status", status);
    }
    if (industry) fallback = fallback.eq("industry", industry);
    if (searchSafe) {
      fallback = fallback.or(
        `brand_name.ilike.%${searchSafe}%,client_name.ilike.%${searchSafe}%,contact_person.ilike.%${searchSafe}%,email.ilike.%${searchSafe}%,phone.ilike.%${searchSafe}%`,
      );
    }

    const result = await fallback;
    clients =
      result.data?.map((client) => ({
        ...client,
        description: "",
        cover_document_id: null,
        logo_document_id: null,
        published_count: null,
        last_activity: client.updated_at,
      })) ?? null;
    count = result.count;
    error = result.error;
  }

  const ids = (clients ?? []).map((client) => client.id);

  const [packageResult, contentResult] = ids.length
    ? await Promise.all([
        ctx.supabase
          .from("client_packages")
          .select(
            "id,client_id,package_name_snapshot,start_date,end_date,status",
          )
          .in("client_id", ids)
          .eq("status", "active")
          .order("start_date", { ascending: false })
          .limit(pageSize * 3),
        ctx.supabase
          .from("contents")
          .select("id,client_id,title,workflow_status,updated_at")
          .in("client_id", ids)
          .is("deleted_at", null)
          .order("updated_at", { ascending: false })
          .limit(pageSize * 10),
      ])
    : [
        { data: [], error: null },
        { data: [], error: null },
      ];

  const currentPackage = new Map<
    string,
    NonNullable<typeof packageResult.data>[number]
  >();
  for (const row of packageResult.data ?? []) {
    if (!currentPackage.has(row.client_id)) {
      currentPackage.set(row.client_id, row);
    }
  }

  const latestContent = new Map<
    string,
    NonNullable<typeof contentResult.data>[number]
  >();
  for (const row of contentResult.data ?? []) {
    if (!latestContent.has(row.client_id)) {
      latestContent.set(row.client_id, row);
    }
  }

  const industries = [
    ...new Set(
      (industryResult.data ?? [])
        .map((row) => row.industry)
        .filter((item): item is string => Boolean(item)),
    ),
  ];

  const pages = Math.max(1, Math.ceil((count ?? 0) / pageSize));
  const filters = { q, status, industry, sort: sortKey, direction, view };

  const href = (nextPage: number) => buildPortfolioHref(filters, nextPage);
  const viewHref = (nextView: string) =>
    buildPortfolioHref(
      { ...filters, view: resolvePortfolioView(nextView) },
    );

  const formatDate = (dateValue: string) =>
    new Intl.DateTimeFormat("id-ID", {
      dateStyle: "medium",
      timeZone: "Asia/Jakarta",
    }).format(new Date(dateValue));

  const portfolioClients = (clients ?? []).map((client) => ({
    id: client.id,
    brand_name: client.brand_name,
    client_name: client.client_name,
    industry: client.industry,
    status: client.status,
    description: client.description,
    cover_document_id: client.cover_document_id,
    logo_document_id: client.logo_document_id,
    contact_person: client.contact_person,
    published_count:
      client.published_count === null ? null : Number(client.published_count),
    package_name:
      currentPackage.get(client.id)?.package_name_snapshot ?? null,
    recent_content: latestContent.get(client.id)?.title ?? null,
    last_activity: client.last_activity
      ? formatDate(client.last_activity)
      : null,
    activity_label: migrationPending
      ? "Client diperbarui"
      : "Aktivitas terakhir",
  }));

  const totalAvailable = summaries.every(
    (summary) => !summary.error && summary.count !== null,
  );
  const total = totalAvailable
    ? summaries.reduce((sum, summary) => sum + (summary.count ?? 0), 0)
    : null;

  const hasFilters = Boolean(q || status || industry);

  const metrics = [
    { label: "Semua client", status: "", count: total },
    ...(["active", "inactive", "archived"] as const).map((currentStatus) => {
      const result = summaries[states.indexOf(currentStatus)];
      const label =
        currentStatus === "active"
          ? "Client aktif"
          : currentStatus === "inactive"
            ? "Client nonaktif"
            : "Client diarsipkan";

      return {
        label,
        status: currentStatus,
        count: result.error ? null : result.count,
      };
    }),
  ];

  const serverError = value(params, "error");

  return (
    <ClientDirectoryController action={createWorkspaceClient} error={serverError}>
      <WorkspaceShell
        title="Client"
        section="Studio / Client"
        memberName={ctx.member.full_name}
        memberEmail={ctx.member.email}
        hidePageHeading
      >
        <div className="client-directory">
          <header className="client-directory-header">
            <div>
              <p className="client-directory-eyebrow">STUDIO · CLIENT</p>
              <h1>Client</h1>
              <p>Daftar client, kontak, dan status kerja sama.</p>
            </div>
            <AddClientButton>+ Client baru</AddClientButton>
          </header>

          <section
            className="client-directory-metrics"
            aria-label="Ringkasan client"
          >
            {metrics.map((metric) => {
              const selected = status === metric.status;

              return (
                <Link
                  key={metric.label}
                  className={`client-kpi${selected ? " is-selected" : ""}`}
                  href={buildPortfolioHref(
                    { ...filters, status: metric.status },
                    1,
                  )}
                  aria-current={selected ? "page" : undefined}
                >
                  <span>{metric.label}</span>
                  <strong>
                    {metric.count === null ? (
                      <span className="client-kpi-unavailable">-</span>
                    ) : (
                      number(metric.count)
                    )}
                  </strong>
                  <span className="client-kpi-hint">
                    {selected ? "Dipilih" : "Lihat daftar"}
                  </span>
                </Link>
              );
            })}
          </section>

          {migrationPending && (
            <p role="status" className="client-directory-message">
              Foto brand dan jumlah pekerjaan terbit belum tersedia. Kamu tetap
              bisa mengelola client seperti biasa.
            </p>
          )}

          {!totalAvailable && (
            <p
              role="status"
              className="client-directory-message is-warning"
            >
              Sebagian jumlah client belum bisa ditampilkan.
            </p>
          )}

          {Boolean(params.saved) && (
            <p
              role="status"
              className="client-directory-message is-success"
            >
              Perubahan client berhasil disimpan.
            </p>
          )}

          <section
            className="client-directory-content"
            aria-labelledby="client-list-heading"
          >
            <div className="client-directory-section-header">
              <div>
                <h2 id="client-list-heading">Semua client</h2>
                <p>
                  {error || count === null
                    ? "Jumlah client belum tersedia"
                    : `${number(count)} client${
                        hasFilters
                          ? " sesuai pencarian dan filter"
                          : " di workspace"
                      }`}
                </p>
              </div>

              <nav
                className="client-directory-view"
                aria-label="Tampilan daftar client"
              >
                <Link
                  href={viewHref("grid")}
                  aria-current={view === "grid" ? "page" : undefined}
                >
                  <svg aria-hidden="true" viewBox="0 0 16 16">
                    <path d="M2 2h4v4H2zM10 2h4v4h-4zM2 10h4v4H2zM10 10h4v4h-4z" />
                  </svg>
                  Kartu
                </Link>
                <Link
                  href={viewHref("list")}
                  aria-current={view === "list" ? "page" : undefined}
                >
                  <svg aria-hidden="true" viewBox="0 0 16 16">
                    <path d="M3 3h10M3 8h10M3 13h10" />
                  </svg>
                  Daftar
                </Link>
              </nav>
            </div>

            <ClientDirectoryFilters
              key={JSON.stringify(filters)}
              filters={filters}
              industries={industries}
              industryUnavailable={Boolean(industryResult.error)}
            />

            {packageResult.error || contentResult.error ? (
              <p
                className="client-directory-message is-warning"
                role="status"
              >
                Info layanan atau konten terbaru belum bisa dimuat. Daftar
                client tetap bisa dibuka.
              </p>
            ) : null}

            {error ? (
              <div className="client-directory-empty is-error" role="alert">
                <h3>Daftar client belum bisa dibuka</h3>
                <p>
                  Ada gangguan saat memuat data. Catatan client tetap aman;
                  coba lagi sebentar.
                </p>
                <Link className="ui-button" href={href(page)}>
                  Coba lagi
                </Link>
              </div>
            ) : clients?.length ? (
              view === "grid" ? (
                <ClientPortfolioGrid clients={portfolioClients} />
              ) : (
                <div className="client-directory-table">
                  <Table label="Daftar client">
                    <thead>
                      <tr>
                        <th>Client / brand</th>
                        <th>Industri</th>
                        <th>Kontak</th>
                        <th>Status</th>
                        <th>
                          {migrationPending
                            ? "Diperbarui"
                            : "Aktivitas terakhir"}
                        </th>
                        <th>
                          <span className="visually-hidden">Aksi</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {portfolioClients.map((client) => (
                        <tr key={client.id}>
                          <th scope="row">
                            <div className="client-table-brand">
                              <BrandMark
                                name={client.brand_name}
                                documentId={client.logo_document_id}
                                compact
                              />
                              <div>
                                {/* Konsisten dengan tampilan kartu: nama membuka ruang kerja client. */}
                                <Link href={`/clients/${client.id}`}>
                                  {client.brand_name}
                                </Link>
                                {client.client_name &&
                                  client.client_name !== client.brand_name && (
                                    <small>{client.client_name}</small>
                                  )}
                              </div>
                            </div>
                          </th>
                          <td data-label="Industri">
                            {client.industry || "Belum diisi"}
                          </td>
                          <td data-label="Kontak">
                            {client.contact_person || "Belum ditambahkan"}
                          </td>
                          <td data-label="Status">
                            <span
                              className={`client-directory-status status-${client.status}`}
                            >
                              {statusLabel(client.status)}
                            </span>
                          </td>
                          <td data-label={client.activity_label}>
                            {client.last_activity || "Belum ada aktivitas"}
                          </td>
                          <td className="client-table-actions">
                            <ClientActions client={client} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </Table>
                </div>
              )
            ) : hasFilters ? (
              <div className="client-directory-empty">
                <span className="client-empty-mark" aria-hidden="true">
                  /
                </span>
                <h3>Belum ada client yang cocok</h3>
                <p>
                  Coba kata kunci lain atau hapus filter untuk melihat daftar
                  yang lebih luas.
                </p>
                <Link className="ui-button" href={`/clients?view=${view}`}>
                  Hapus filter
                </Link>
              </div>
            ) : total === 0 ? (
              <div className="client-directory-empty">
                <span className="client-empty-mark" aria-hidden="true">
                  B.
                </span>
                <h3>Belum ada client</h3>
                <p>Tambahkan client untuk mulai mencatat pekerjaan.</p>
                <AddClientButton>+ Client baru</AddClientButton>
              </div>
            ) : (
              <div className="client-directory-empty">
                <h3>
                  {page > 1
                    ? "Belum ada client di halaman ini"
                    : "Data client belum tersedia"}
                </h3>
                <p>
                  {page > 1
                    ? "Kembali ke halaman pertama untuk melihat daftar client."
                    : "Coba muat ulang halaman."}
                </p>
                <Link className="ui-button" href={href(1)}>
                  {page > 1 ? "Ke halaman pertama" : "Coba lagi"}
                </Link>
              </div>
            )}

            {!error && Boolean(clients?.length) && (
              <nav
                className="client-directory-pagination"
                aria-label="Navigasi halaman client"
              >
                <span>
                  Menampilkan {number((page - 1) * pageSize + 1)}–
                  {number(Math.min(page * pageSize, count ?? 0))} dari{" "}
                  {number(count)} client
                </span>
                <div>
                  {page > 1 ? (
                    <Link className="ui-button" href={href(page - 1)}>
                      Sebelumnya
                    </Link>
                  ) : (
                    <button className="ui-button" disabled>
                      Sebelumnya
                    </button>
                  )}
                  <span>
                    Halaman {page} dari {pages}
                  </span>
                  {page < pages ? (
                    <Link className="ui-button" href={href(page + 1)}>
                      Berikutnya
                    </Link>
                  ) : (
                    <button className="ui-button" disabled>
                      Berikutnya
                    </button>
                  )}
                </div>
              </nav>
            )}
          </section>
        </div>
      </WorkspaceShell>
    </ClientDirectoryController>
  );
}

function number(value: number | null | undefined) {
  return new Intl.NumberFormat("id-ID").format(value ?? 0);
}

function statusLabel(value: string) {
  return (
    {
      lead: "Prospek",
      active: "Aktif",
      inactive: "Nonaktif",
      archived: "Diarsipkan",
    } as Record<string, string>
  )[value] ?? value;
}