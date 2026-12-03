import Link from "next/link";
import { EmptyState, Table } from "@/components/ui";
import { SetupNotice } from "@/components/setup-notice";
import { WorkspaceShell } from "@/components/workspace-shell";
import { InvoiceManagementTabs } from "@/components/invoice-management-tabs";
import { getAuthorizedFinancePageContext } from "@/lib/finance";

type ClientRelation = { brand_name: string } | { brand_name: string }[] | null;

export default async function InvoiceManagementOverview() {
  const ctx = await getAuthorizedFinancePageContext("finance.read");
  if (!ctx) return <SetupNotice />;

  const today = jakartaDate(new Date());
  const dueThrough = jakartaDate(new Date(new Date(`${today}T00:00:00+07:00`).getTime() + 30 * 24 * 60 * 60 * 1000));
  const issuedInvoices = ctx.supabase.from("invoices").select("id", { count: "exact", head: true }).not("status", "in", "(draft,cancelled)");
  const draftInvoices = ctx.supabase.from("invoices").select("id", { count: "exact", head: true }).eq("status", "draft");
  const partialInvoices = ctx.supabase.from("invoices").select("id", { count: "exact", head: true }).eq("status", "partially_paid");
  const paidInvoices = ctx.supabase.from("invoices").select("id", { count: "exact", head: true }).eq("status", "paid");
  const overdueInvoices = ctx.supabase.from("invoices").select("id", { count: "exact", head: true })
    .in("status", ["issued", "partially_paid", "overdue"]).lt("due_date", today).gt("remaining_amount", 0);
  const [{ count: issuedCount, error: issuedError }, { count: draftCount, error: draftError },
    { count: partialCount, error: partialError }, { count: paidCount, error: paidError },
    { count: overdueCount, error: overdueError }] = await Promise.all([
    issuedInvoices, draftInvoices, partialInvoices, paidInvoices, overdueInvoices,
  ]);

  let receivableCents = "0";
  let balanceError = false;
  let from = 0;
  while (!balanceError) {
    const { data, error } = await ctx.supabase.from("invoices").select("remaining_amount")
      .not("status", "in", "(draft,cancelled)").range(from, from + 499);
    if (error) { balanceError = true; break; }
    for (const invoice of data ?? []) {
      const cents = numericCents(invoice.remaining_amount);
      if (cents !== "0") receivableCents = addIntegerStrings(receivableCents, cents);
    }
    if (!data || data.length < 500) break;
    from += 500;
  }

  const [{ data: upcoming, error: upcomingError }, { data: events, error: eventsError }] = await Promise.all([
    ctx.supabase.from("invoices").select("id,invoice_number,due_date,remaining_amount,clients(brand_name)")
      .not("status", "in", "(draft,cancelled)").gt("remaining_amount", 0).gte("due_date", today)
      .lte("due_date", dueThrough).order("due_date").limit(8),
    ctx.supabase.from("invoice_activity_events").select("id,invoice_id,event_type,created_at")
      .order("created_at", { ascending: false }).limit(8),
  ]);
  const invoiceIds = [...new Set((events ?? []).map(event => event.invoice_id))];
  const { data: eventInvoices } = invoiceIds.length
    ? await ctx.supabase.from("invoices").select("id,invoice_number").in("id", invoiceIds)
    : { data: [] as { id: string; invoice_number: string }[] };
  const invoiceNumbers = new Map((eventInvoices ?? []).map(invoice => [invoice.id, invoice.invoice_number]));

  return <WorkspaceShell title="Invoice Management" section="Invoice Management / Overview" memberName={ctx.member.full_name} memberEmail={ctx.member.email}>
    <div className="workspace-page invoice-management-page">
      <header className="workspace-page-intro invoice-management-heading">
        <div><p>Invoice client, pembayaran, dan tagihan yang perlu ditindaklanjuti.</p></div>
        {ctx.permissions.includes("finance.transaction.write") && <Link className="ui-button ui-button-primary" href="/documents/invoices/new">Buat Invoice</Link>}
      </header>
      <InvoiceManagementTabs active="overview" />

      <section aria-label="Posisi invoice keluar">
        <dl className="invoice-overview-metrics">
          <Metric label="Total diterbitkan" value={issuedError ? null : countLabel(issuedCount)} note="Termasuk lunas dan belum lunas" />
          <Metric label="Piutang berjalan" value={balanceError ? null : formatCents(receivableCents)} note="Sisa pada invoice yang diterbitkan" />
          <Metric label="Draft" value={draftError ? null : countLabel(draftCount)} />
          <Metric label="Dibayar sebagian" value={partialError ? null : countLabel(partialCount)} />
          <Metric label="Lunas" value={paidError ? null : countLabel(paidCount)} />
          <Metric label="Terlambat" value={overdueError ? null : countLabel(overdueCount)} note="Lewat jatuh tempo dan masih bersaldo" />
        </dl>
      </section>
      {(issuedError || draftError || partialError || paidError || overdueError || balanceError) &&
        <p className="workspace-inline-error" role="alert">Sebagian ringkasan invoice gagal dimuat. Muat ulang halaman untuk mencoba kembali.</p>}

      <div className="invoice-overview-worklists">
        <section className="workspace-panel">
          <div className="workspace-panel-header"><div><h2>Jatuh tempo berikutnya</h2><p>Invoice belum lunas dengan jatuh tempo dalam 30 hari.</p></div><Link href="/documents/invoices?sort=due_date&amp;direction=asc">Semua invoice</Link></div>
          {upcomingError ? <p className="workspace-inline-error" role="alert">Daftar jatuh tempo gagal dimuat.</p> : upcoming?.length ?
            <Table label="Invoice dengan jatuh tempo terdekat"><thead><tr><th>Invoice</th><th>Client</th><th>Jatuh tempo</th><th>Sisa tagihan</th></tr></thead><tbody>
              {upcoming.map(invoice => <tr key={invoice.id}><td><Link className="workspace-primary-link" href={`/documents/invoices/${invoice.id}`}>{invoice.invoice_number}</Link></td><td>{clientName(invoice.clients)}</td><td>{dateLabel(invoice.due_date)}</td><td>{formatCents(numericCents(invoice.remaining_amount))}</td></tr>)}
            </tbody></Table> : <EmptyState title="Tidak ada jatuh tempo dalam 30 hari">Invoice yang masih memiliki saldo akan muncul di daftar ini.</EmptyState>}
        </section>

        <section className="workspace-panel">
          <div className="workspace-panel-header"><div><h2>Aktivitas invoice terbaru</h2><p>Penerbitan, pembayaran, dan revisi yang tercatat.</p></div><Link href="/documents/invoices">Invoice Keluar</Link></div>
          {eventsError ? <p className="workspace-inline-error" role="alert">Aktivitas invoice gagal dimuat.</p> : events?.length ?
            <Table label="Aktivitas invoice terbaru"><thead><tr><th>Aktivitas</th><th>Invoice</th><th>Waktu</th></tr></thead><tbody>
              {events.map(event => <tr key={event.id}><td>{eventLabel(event.event_type)}</td><td><Link href={`/documents/invoices/${event.invoice_id}`}>{invoiceNumbers.get(event.invoice_id) ?? "Invoice"}</Link></td><td>{dateTimeLabel(event.created_at)}</td></tr>)}
            </tbody></Table> : <EmptyState title="Belum ada aktivitas invoice">Aktivitas akan muncul setelah draft disimpan, invoice diterbitkan, atau pembayaran dicatat.</EmptyState>}
        </section>
      </div>
    </div>
  </WorkspaceShell>;
}

function Metric({ label, value, note }: { label: string; value: string | null; note?: string }) {
  return <div><dt>{label}</dt><dd>{value ?? "-"}</dd>{note && <small>{note}</small>}</div>;
}
function numericCents(value: unknown) {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(String(value ?? ""));
  if (!match) return "0";
  return normalizeInteger(`${match[1]}${(match[2] ?? "").padEnd(2, "0")}`);
}
function addIntegerStrings(first: string, second: string) {
  let carry = 0;
  let result = "";
  let left = first.length - 1;
  let right = second.length - 1;
  while (left >= 0 || right >= 0 || carry) {
    const sum = Number(first[left--] ?? 0) + Number(second[right--] ?? 0) + carry;
    result = String(sum % 10) + result;
    carry = Math.floor(sum / 10);
  }
  return normalizeInteger(result);
}
function normalizeInteger(value: string) { return value.replace(/^0+(?=\d)/, ""); }
function formatCents(cents: string) {
  const padded = cents.padStart(3, "0");
  const whole = padded.slice(0, -2).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const fraction = padded.slice(-2);
  const trimmedFraction = fraction.endsWith("00") ? "" : `,${fraction}`;
  return `Rp ${whole}${trimmedFraction}`;
}
function countLabel(value: number | null) { return value === null ? null : new Intl.NumberFormat("id-ID").format(value); }
function jakartaDate(value: Date) { return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit" }).format(value); }
function dateLabel(value: string) { return new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeZone: "Asia/Jakarta" }).format(new Date(`${value}T00:00:00+07:00`)); }
function dateTimeLabel(value: string) { return new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" }).format(new Date(value)); }
function money(value: number) { return new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 2 }).format(value); }
function clientName(value: ClientRelation) { return Array.isArray(value) ? value[0]?.brand_name ?? "-" : value?.brand_name ?? "-"; }
function eventLabel(value: string) { return ({ created: "Draft dibuat", issued: "Invoice diterbitkan", payment_recorded: "Pembayaran dicatat", cancelled: "Invoice dibatalkan", revision_created: "Revisi dibuat" } as Record<string, string>)[value] ?? "Aktivitas invoice"; }
