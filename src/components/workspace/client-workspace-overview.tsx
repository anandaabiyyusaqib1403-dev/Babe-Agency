import Link from "next/link";
import { EmptyState } from "@/components/ui";
import { getActiveWorkspaceContext } from "@/lib/workspace-access";
import {
  contentLabel,
  dateKey,
  displayDate,
  displayTime,
} from "@/lib/creative-workflow";
import {
  formatIdr,
  statusLabel as detailStatusLabel,
  stripFixtureMetadata,
} from "@/lib/client-detail-presentation";

type Supabase = NonNullable<
  Awaited<ReturnType<typeof getActiveWorkspaceContext>>
>["supabase"];

type Client = {
  id: string;
  client_name: string | null;
  brand_name: string;
  contact_person: string | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  industry: string | null;
  notes: string | null;
  status: string;
};

export type ActiveClientPackage = {
  id: string;
  package_name_snapshot: string;
  package_description_snapshot: string;
  package_price_snapshot: number;
  start_date: string;
  end_date: string | null;
  status: string;
};

type Activity = {
  id: string;
  title: string;
  type: string;
  at: string;
  status: string;
  href: string;
  dateOnly?: boolean;
  submitted?: boolean;
};

type RelatedContent = {
  title: string;
  workflow_status: string;
};

function relatedContent(
  value: RelatedContent | RelatedContent[] | null,
): RelatedContent | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value;
}

export async function ClientWorkspaceOverview({
  supabase,
  client,
  activePackage,
  packageError,
}: {
  supabase: Supabase;
  client: Client;
  activePackage: ActiveClientPackage | null;
  packageError: boolean;
}) {
  const clientId = client.id;
  const now = new Date().toISOString();

  const productionStatuses = [
    "pre_production",
    "in_production",
    "production",
    "post_production",
    "revision",
  ];

  const [
    total,
    inProduction,
    published,
    pending,
    recent,
    tasks,
    reviews,
    upcoming,
    quotas,
  ] = await Promise.all([
    supabase
      .from("contents")
      .select("id", { count: "exact", head: true })
      .eq("client_id", clientId)
      .is("deleted_at", null),

    supabase
      .from("contents")
      .select("id", { count: "exact", head: true })
      .eq("client_id", clientId)
      .is("deleted_at", null)
      .in("workflow_status", productionStatuses),

    supabase
      .from("contents")
      .select("id", { count: "exact", head: true })
      .eq("client_id", clientId)
      .is("deleted_at", null)
      .eq("workflow_status", "published"),

    supabase
      .from("contents")
      .select("id,content_approvals!inner(id)", {
        count: "exact",
        head: true,
      })
      .eq("client_id", clientId)
      .is("deleted_at", null)
      .eq("content_approvals.approval_status", "pending"),

    supabase
      .from("contents")
      .select(
        "id,title,content_type,pillar_id,workflow_status,updated_at",
      )
      .eq("client_id", clientId)
      .is("deleted_at", null)
      .order("updated_at", { ascending: false })
      .order("id")
      .limit(5),

    supabase
      .from("tasks")
      .select("id,title,status,due_date,content_id")
      .eq("client_id", clientId)
      .is("archived_at", null)
      .not("status", "in", "(done,cancelled)")
      .gte("due_date", dateKey())
      .order("due_date")
      .limit(6),

    supabase
      .from("content_approvals")
      .select(
        "id,content_id,submitted_at,approval_status,contents!inner(title,client_id,workflow_status)",
      )
      .eq("contents.client_id", clientId)
      .is("contents.deleted_at", null)
      .eq("approval_status", "pending")
      .order("submitted_at")
      .limit(6),

    supabase
      .from("content_schedules")
      .select(
        "id,content_id,platform,scheduled_at,publication_status,contents!inner(title)",
      )
      .eq("client_id", clientId)
      .is("contents.deleted_at", null)
      .in("publication_status", [
        "scheduled",
        "ready_to_publish",
        "rescheduled",
      ])
      .gte("scheduled_at", now)
      .order("scheduled_at")
      .limit(6),

    activePackage
      ? supabase
          .from("client_package_quota_usage")
          .select("client_package_id,content_type,quota,used")
          .eq("client_package_id", activePackage.id)
          .order("content_type")
          .limit(100)
      : Promise.resolve({ data: [], error: null }),
  ]);

  const recentContentIds = (recent.data ?? []).map((item) => item.id);
  const pillarIds = [
    ...new Set(
      (recent.data ?? [])
        .map((item) => item.pillar_id)
        .filter((id): id is string => Boolean(id)),
    ),
  ];

  const [schedules, pillars] = await Promise.all([
    recentContentIds.length
      ? supabase
          .from("content_schedules")
          .select(
            "id,content_id,platform,scheduled_at,publication_status",
          )
          .in("content_id", recentContentIds)
          .neq("publication_status", "cancelled")
          .order("scheduled_at", { nullsFirst: false })
          .limit(100)
      : Promise.resolve({ data: [], error: null }),

    pillarIds.length
      ? supabase
          .from("content_pillars")
          .select("id,pillar_name")
          .in("id", pillarIds)
      : Promise.resolve({ data: [], error: null }),
  ]);

  const metrics = [
    {
      name: "Total konten",
      result: total,
      href: `/content?client_id=${clientId}`,
      hint: "Konten yang masih aktif",
    },
    {
      name: "Dalam produksi",
      result: inProduction,
      href: `/content?client_id=${clientId}`,
      hint: "Persiapan, produksi, dan revisi",
    },
    {
      name: "Sudah terbit",
      result: published,
      href: `/content?client_id=${clientId}&status=published`,
      hint: "Konten yang sudah dipublikasikan",
    },
    {
      name: "Menunggu persetujuan",
      result: pending,
      href: `/approval?client_id=${clientId}&approval_status=pending`,
      hint: "Konten menunggu peninjauan",
    },
  ];

  const activity: Activity[] = [
    ...(tasks.data ?? []).map((task) => ({
      id: `task-${task.id}`,
      title: task.title,
      type: task.content_id ? "Tenggat produksi" : "Tugas client",
      at: `${task.due_date?.slice(0, 10)}T00:00:00+07:00`,
      status: task.status,
      href: `/tasks/${task.id}`,
      dateOnly: true,
    })),

    ...(reviews.data ?? []).map((review) => {
      const content = relatedContent(
        review.contents as RelatedContent | RelatedContent[] | null,
      );

      return {
        id: `review-${review.id}`,
        title: content?.title ?? "Peninjauan konten",
        type:
          content?.workflow_status === "client_review"
            ? "Persetujuan client"
            : "Peninjauan internal",
        at: review.submitted_at,
        status: review.approval_status,
        href: `/approval/${review.id}`,
        submitted: true,
      };
    }),

    ...(upcoming.data ?? [])
      .filter((schedule) => Boolean(schedule.scheduled_at))
      .map((schedule) => {
        const content = relatedContent(
          schedule.contents as RelatedContent | RelatedContent[] | null,
        );

        return {
          id: `schedule-${schedule.id}`,
          title: `${content?.title ?? "Konten"} · ${schedule.platform}`,
          type: "Jadwal publikasi",
          at: schedule.scheduled_at as string,
          status: schedule.publication_status,
          href: `/content/${schedule.content_id}?tab=schedules`,
        };
      }),
  ]
    .sort(
      (a: Activity, b: Activity) =>
        Number(Boolean(b.submitted)) - Number(Boolean(a.submitted)) ||
        a.at.localeCompare(b.at),
    )
    .slice(0, 8);

  const information: [
    string,
    string | null,
    "email" | "phone" | "text",
  ][] = [
    ["Nama client", stripFixtureMetadata(client.client_name), "text"],
    ["Nama brand", stripFixtureMetadata(client.brand_name), "text"],
    ["Kontak", client.contact_person, "text"],
    ["Email", client.email, "email"],
    ["Telepon", client.phone, "phone"],
    ["Alamat", client.address, "text"],
    ["Industri", client.industry, "text"],
    ["Status client", detailStatusLabel(client.status), "text"],
    ["Catatan", stripFixtureMetadata(client.notes), "text"],
  ];

  const visibleInformation = information.filter(([, value]) =>
    Boolean(value?.trim()),
  );

  const hasActivityError =
    tasks.error || reviews.error || upcoming.error;
  const hasRecentContentError =
    recent.error || schedules.error || pillars.error;

  return (
    <>
      <section
        className="client-workspace-metrics"
        aria-label="Alur konten client"
      >
        {metrics
          .filter(
            (metric) =>
              !metric.result.error && metric.result.count !== null,
          )
          .map((metric) => (
            <Link
              className="client-workspace-metric"
              key={metric.name}
              href={metric.href}
            >
              <span>{metric.name}</span>
              <strong>
                {new Intl.NumberFormat("id-ID").format(
                  metric.result.count ?? 0,
                )}
              </strong>
              <small>
                {metric.result.count === 0
                  ? "Belum ada konten pada kategori ini"
                  : metric.hint}
              </small>
            </Link>
          ))}
      </section>

      {metrics.some((metric) => metric.result.error) && (
        <p role="status" className="client-workspace-note">
          Sebagian metrik belum tersedia. Muat ulang untuk mencoba kembali.
        </p>
      )}

      <div className="client-workspace-overview">
        <section className="workspace-panel client-workspace-information">
          <header className="client-workspace-section-header">
            <div>
              <h2>Informasi client</h2>
              <p>Identitas dan kontak utama client.</p>
            </div>
            <Link href={`/clients/${clientId}/edit`}>Ubah data client</Link>
          </header>

          {visibleInformation.length ? (
            <dl className="client-workspace-info-grid">
              {visibleInformation.map(([name, value, kind]) => (
                <div key={name}>
                  <dt>{name}</dt>
                  <dd
                    className={
                      name === "Catatan"
                        ? "client-workspace-notes"
                        : undefined
                    }
                  >
                    {kind === "email" ? (
                      <a href={`mailto:${value}`}>{value}</a>
                    ) : kind === "phone" ? (
                      <a
                        href={`tel:${value?.replace(/[^+0-9]/g, "")}`}
                      >
                        {value}
                      </a>
                    ) : (
                      value
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          ) : (
            <p className="client-workspace-note">
              Informasi client belum tersedia.
            </p>
          )}
        </section>

        <section className="workspace-panel client-workspace-services">
          <header className="client-workspace-section-header">
            <div>
              <h2>Layanan aktif</h2>
              <p>Hubungan layanan yang sedang berjalan.</p>
            </div>
            <Link href={`/clients/${clientId}?tab=packages`}>
              Kelola paket
            </Link>
          </header>

          {packageError ? (
            <p role="alert">
              Paket aktif tidak dapat dimuat. Coba muat ulang halaman.
            </p>
          ) : activePackage ? (
            <>
              <div className="client-workspace-service-title">
                <h3>
                  {stripFixtureMetadata(
                    activePackage.package_name_snapshot,
                  )}
                </h3>
                <span
                  className={`workspace-status-badge workspace-status-${activePackage.status}`}
                >
                  {packageStatus(activePackage.status)}
                </span>
              </div>

              <dl className="client-workspace-service-details">
                <div>
                  <dt>Harga layanan</dt>
                  <dd>{currency(activePackage.package_price_snapshot)}</dd>
                </div>
                <div>
                  <dt>Ruang lingkup layanan</dt>
                  <dd>
                    {stripFixtureMetadata(
                      activePackage.package_description_snapshot,
                    ) || "Ruang lingkup layanan belum dicatat."}
                  </dd>
                </div>
                <div>
                  <dt>Periode paket</dt>
                  <dd>
                    {displayDate(activePackage.start_date)} sampai{" "}
                    {activePackage.end_date
                      ? displayDate(activePackage.end_date)
                      : "Berjalan"}
                  </dd>
                </div>
              </dl>

              <h3 className="client-workspace-quota-heading">
                Kuota konten
              </h3>

              {quotas.error ? (
                <p role="alert">Kuota tidak dapat dimuat.</p>
              ) : quotas.data?.length ? (
                <ul className="client-workspace-quota-list">
                  {quotas.data.map((quota) => {
                    const totalQuota = Number(quota.quota);
                    const usedQuota = Number(quota.used);

                    return (
                      <li key={quota.content_type}>
                        <span>{quota.content_type}</span>
                        <strong>
                          {totalQuota} total · {usedQuota} terpakai ·{" "}
                          {Math.max(0, totalQuota - usedQuota)} tersisa
                        </strong>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="client-workspace-note">
                  Kuota konten belum diatur untuk paket ini.
                </p>
              )}
            </>
          ) : (
            <EmptyState
              title="Belum ada paket layanan aktif"
              action={
                <Link
                  className="ui-button"
                  href={`/clients/${clientId}?tab=packages`}
                >
                  Atur paket
                </Link>
              }
            >
              Tambahkan paket layanan untuk mencatat ruang lingkup, kuota
              konten, dan periode layanan.
            </EmptyState>
          )}
        </section>

        <section className="workspace-panel client-workspace-recent">
          <header className="client-workspace-section-header">
            <div>
              <h2>Konten terbaru</h2>
              <p>Pembaruan terbaru untuk konten client ini.</p>
            </div>
            <Link href={`/clients/${clientId}?tab=content`}>
              Lihat semua konten
            </Link>
          </header>

          {hasRecentContentError ? (
            <p role="alert">Konten terbaru tidak dapat dimuat.</p>
          ) : recent.data?.length ? (
            <ul className="client-workspace-content-list">
              {recent.data.map((content) => {
                const contentSchedules = (schedules.data ?? []).filter(
                  (schedule) => schedule.content_id === content.id,
                );

                const schedule =
                  contentSchedules.find(
                    (item) =>
                      item.scheduled_at &&
                      item.scheduled_at >= now,
                  ) ?? contentSchedules[contentSchedules.length - 1];

                const pillarName = content.pillar_id
                  ? pillars.data?.find(
                      (pillar) => pillar.id === content.pillar_id,
                    )?.pillar_name ?? "Pilar tidak tersedia"
                  : "Belum ada pilar";

                return (
                  <li key={content.id}>
                    <div>
                      <small title={content.id}>
                        {contentLabel(content.id)}
                      </small>
                      <h3>
                        <Link href={`/content/${content.id}`}>
                          {content.title}
                        </Link>
                      </h3>
                      <p>
                        {content.content_type} · {pillarName}
                      </p>
                      {schedule?.scheduled_at && (
                        <p className="client-workspace-schedule">
                          {schedule.platform} ·{" "}
                          {displayDate(schedule.scheduled_at)} ·{" "}
                          {displayTime(schedule.scheduled_at)} WIB
                        </p>
                      )}
                    </div>
                    <span className="workspace-status-badge">
                      {detailStatusLabel(content.workflow_status)}
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <EmptyState
              title="Belum ada konten terencana"
              action={
                <Link
                  className="ui-button ui-button-primary"
                  href={`/content?client_id=${clientId}`}
                >
                  Rencanakan konten
                </Link>
              }
            >
              Rencanakan konten pertama client ini untuk memulai alur
              produksi.
            </EmptyState>
          )}
        </section>

        <section className="workspace-panel client-workspace-upcoming">
          <header className="client-workspace-section-header">
            <div>
              <h2>Aktivitas mendatang</h2>
              <p>Review terbuka, tenggat, dan publikasi terjadwal.</p>
            </div>
            <Link href={`/clients/${clientId}?tab=activity`}>
              Lihat aktivitas
            </Link>
          </header>

          {hasActivityError && (
            <p role="alert">
              Sebagian aktivitas belum dapat dimuat.
            </p>
          )}

          {activity.length ? (
            <ol className="client-workspace-activities">
              {activity.map((item) => (
                <li key={item.id}>
                  <div className="client-workspace-activity-type">
                    {item.type}
                  </div>
                  <Link href={item.href}>{item.title}</Link>
                  <div>
                    <time dateTime={item.at}>
                      {item.submitted ? "Diajukan " : ""}
                      {displayDate(item.at)}
                      {!item.dateOnly &&
                        ` · ${displayTime(item.at)} WIB`}
                    </time>
                    <span>{detailStatusLabel(item.status)}</span>
                  </div>
                </li>
              ))}
            </ol>
          ) : (
            !hasActivityError && (
              <EmptyState title="Belum ada aktivitas mendatang">
                Tenggat produksi, review yang menunggu, dan jadwal publikasi
                akan tampil setelah dicatat.
              </EmptyState>
            )
          )}
        </section>
      </div>
    </>
  );
}

function packageStatus(status: string) {
  return detailStatusLabel(status);
}

function currency(value: number) {
  return formatIdr(value);
}