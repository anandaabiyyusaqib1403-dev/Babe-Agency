import Link from "next/link";
import { EmptyState, Input, Select } from "@/components/ui";
import { getEngagementRateByReach, getInteractions } from "@/lib/performance";

export type PerformanceRecord = {
  id: string;
  scheduleId: string;
  contentId: string;
  title: string;
  contentType: string;
  clientId: string;
  clientName: string;
  platform: string;
  publishedAt: string;
  measuredAt: string;
  measurementLabel: string;
  reach: number | null;
  impressions: number | null;
  views: number | null;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  saves: number | null;
};

type Props = {
  records: PerformanceRecord[];
  clients: Array<{ id: string; brand_name: string }>;
  contentTypes: string[];
  summary: {
    snapshot_count?: number;
    publication_count?: number;
    content_count?: number;
    reach?: number | null;
    impressions?: number | null;
    views?: number | null;
    interactions?: number | null;
    engagement_rate_by_reach?: number | null;
  } | null;
  summaryError: boolean;
  recordsError: boolean;
  page: number;
  sort: string;
  clientId: string;
  platform: string;
  contentType: string;
  search: string;
  start: string;
  end: string;
};

const number = (value: number | null | undefined) => value == null ? "-" : new Intl.NumberFormat("en").format(value);
const date = (value: string) => new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeZone: "Asia/Jakarta" }).format(new Date(value));
const measurementDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit" });

function pageHref(page: number, filters: Props) {
  const query = new URLSearchParams({ tab: "performance", page: String(page) });
  if (filters.clientId) query.set("client_id", filters.clientId);
  if (filters.platform) query.set("platform", filters.platform);
  if (filters.contentType) query.set("content_type", filters.contentType);
  if (filters.start) query.set("period_start", filters.start);
  if (filters.end) query.set("period_end", filters.end);
  if (filters.search) query.set("q", filters.search);
  if (filters.sort) query.set("sort", filters.sort);
  return `/performance?${query}`;
}

function latestByPublication(records: PerformanceRecord[]) {
  const latest = new Map<string, PerformanceRecord>();
  for (const record of records) {
    const saved = latest.get(record.scheduleId);
    if (!saved || saved.measuredAt < record.measuredAt) latest.set(record.scheduleId, record);
  }
  return [...latest.values()];
}

function trendPoints(records: PerformanceRecord[], metric: "reach" | "impressions" | "engagement") {
  const daily = new Map<string, { value: number; hasValue: boolean }>();
  const latestByPublicationDay = new Map<string, PerformanceRecord>();
  for (const record of records) {
    const day = measurementDay.format(new Date(record.measuredAt));
    const key = `${record.scheduleId}:${day}`;
    const saved = latestByPublicationDay.get(key);
    if (!saved || saved.measuredAt < record.measuredAt) latestByPublicationDay.set(key, record);
  }
  for (const record of latestByPublicationDay.values()) {
    const key = measurementDay.format(new Date(record.measuredAt));
    const point = daily.get(key) ?? { value: 0, hasValue: false };
    const value = metric === "engagement"
      ? [record.likes, record.comments, record.shares, record.saves].some(item => item !== null) ? getInteractions(record) : null
      : record[metric];
    if (value !== null) {
      point.value += value;
      point.hasValue = true;
    }
    daily.set(key, point);
  }
  return [...daily.entries()].filter(([, point]) => point.hasValue).sort(([a], [b]) => a.localeCompare(b)).map(([day, point]) => ({ date: day, value: point.value }));
}

function TrendChart({ points, label }: { points: Array<{ date: string; value: number }>; label: string }) {
  const width = 720, height = 220, left = 60, right = 18, top = 14, bottom = 36;
  const max = Math.max(1, ...points.map(point => point.value));
  const plotHeight = height - top - bottom, plotWidth = width - left - right;
  const coords = points.map((point, index) => `${left + index / (points.length - 1) * plotWidth},${top + plotHeight - point.value / max * plotHeight}`);
  const axisValue = (ratio: number) => new Intl.NumberFormat("en", { notation: max > 100000 ? "compact" : "standard", maximumFractionDigits: 1 }).format(max * ratio);
  return <figure className="trend-chart">
    <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`${label} by publication date`}>
      {[0, 0.33, 0.66, 1].map(ratio => { const y = top + plotHeight * (1 - ratio); return <g key={ratio}><line className="trend-gridline" x1={left} y1={y} x2={width - right} y2={y} /><text className="trend-axis-label" x={left - 10} y={y + 4} textAnchor="end">{axisValue(ratio)}</text></g>; })}
      <polyline points={coords.join(" ")} />
      {points.map((point, index) => { const [x, y] = coords[index].split(","); return <circle key={point.date} cx={x} cy={y} r="4"><title>{point.date}: {number(point.value)}</title></circle>; })}
      <text className="trend-axis-label" x={left} y={height - 8}>{points[0]?.date}</text>
      <text className="trend-axis-label" x={width - right} y={height - 8} textAnchor="end">{points.at(-1)?.date}</text>
    </svg>
    <figcaption>Latest saved measurement per publication · {points.length} publication dates</figcaption>
  </figure>;
}

export function PerformanceAnalyticsWorkspace(props: Props) {
  const latest = latestByPublication(props.records);
  const rankings = [
    { title: "Best Reach", key: "reach", value: (record: PerformanceRecord) => record.reach },
    { title: "Best Impressions", key: "impressions", value: (record: PerformanceRecord) => record.impressions },
    { title: "Best Engagement", key: "engagement", value: (record: PerformanceRecord) => [record.likes, record.comments, record.shares, record.saves].some(value => value !== null) ? getInteractions(record) : null },
    { title: "Best Engagement Rate", key: "rate", value: (record: PerformanceRecord) => getEngagementRateByReach(record) },
  ].map(category => ({ ...category, records: latest.filter(record => category.value(record) !== null).sort((a, b) => Number(category.value(b)) - Number(category.value(a))).slice(0, 3) }));
  const sorted = [...props.records].sort((a, b) => {
    if (props.sort === "measured_asc") return a.measuredAt.localeCompare(b.measuredAt);
    if (props.sort === "reach") return (b.reach ?? -1) - (a.reach ?? -1);
    if (props.sort === "impressions") return (b.impressions ?? -1) - (a.impressions ?? -1);
    if (props.sort === "engagement") return getInteractions(b) - getInteractions(a);
    return b.measuredAt.localeCompare(a.measuredAt);
  });
  const total = props.records.length;
  const visible = sorted.slice((props.page - 1) * 20, props.page * 20);
  const series = [
    { label: "Reach", points: trendPoints(props.records, "reach") },
    { label: "Impressions", points: trendPoints(props.records, "impressions") },
    { label: "Engagement", points: trendPoints(props.records, "engagement") },
  ];

  return <>
    <form className="workspace-panel performance-filters" action="/performance" method="get" role="search">
      <input type="hidden" name="tab" value="performance" />
      <details className="performance-filter-drawer">
        <summary>Filters and date range</summary>
        <div className="performance-filter-grid">
          <label className="performance-search-field">Search Content<Input type="search" name="q" defaultValue={props.search} placeholder="Content title" /></label>
          <label>Client<Select name="client_id" defaultValue={props.clientId}><option value="">All clients</option>{props.clients.map(client => <option key={client.id} value={client.id}>{client.brand_name}</option>)}</Select></label>
          <label>Platform<Select name="platform" defaultValue={props.platform}><option value="">All platforms</option>{[...new Set(props.records.map(record => record.platform))].map(item => <option key={item}>{item}</option>)}</Select></label>
          <label>Content Type<Select name="content_type" defaultValue={props.contentType}><option value="">All types</option>{props.contentTypes.map(type => <option key={type}>{type}</option>)}</Select></label>
          <label>From Date<Input type="date" name="period_start" defaultValue={props.start} /></label>
          <label>To Date<Input type="date" name="period_end" defaultValue={props.end} /></label>
          <label>Sort By<Select name="sort" defaultValue={props.sort}><option value="measured_desc">Latest measurement</option><option value="measured_asc">Oldest measurement</option><option value="reach">Reach: high to low</option><option value="impressions">Impressions: high to low</option><option value="engagement">Engagement: high to low</option></Select></label>
        </div>
      </details>
      <footer className="performance-filter-actions"><button className="ui-button ui-button-primary" type="submit">Apply Filters</button><Link href="/performance?tab=performance">Reset Filters</Link><span className="performance-period">Reporting period: {props.start || "Any date"} – {props.end || "Today"}</span></footer>
    </form>

    {props.summaryError && <section className="performance-error" role="alert"><strong>Performance totals could not be loaded.</strong><span>Check your access and connection, then retry.</span><Link className="ui-button" href={pageHref(props.page, props)}>Retry</Link></section>}
    {!props.summaryError && <section className="performance-kpis" aria-label="Performance overview">
      {[
        { label: "Total Reach", value: number(props.summary?.reach), note: "Estimated audience reached" },
        { label: "Total Impressions", value: number(props.summary?.impressions), note: "Times content was displayed" },
        { label: "Total Views", value: number(props.summary?.views), note: "Recorded video and content views" },
        { label: "Total Engagement", value: number(props.summary?.interactions), note: "Likes, comments, shares and saves" },
        { label: "Engagement Rate by Reach", value: props.summary?.engagement_rate_by_reach == null ? "N/A" : `${props.summary.engagement_rate_by_reach}%`, note: "Weighted across latest publication snapshots", featured: true },
        { label: "Unique Contents", value: number(props.summary?.content_count), note: "Distinct master content items" },
        { label: "Total Publications", value: number(props.summary?.publication_count), note: "Published schedules with measurements" },
      ].map(metric => <article className={`performance-kpi${metric.featured ? " performance-kpi-featured" : ""}`} key={metric.label}><span>{metric.label}</span><strong>{metric.value}</strong><small>{metric.note}</small></article>)}
    </section>}

    <section className="performance-section" aria-labelledby="performance-trends-title">
      <header className="performance-section-heading"><div><p className="performance-eyebrow">MEASURE OVER TIME</p><h2 id="performance-trends-title">Performance Trends</h2><p>Latest snapshot per publication for each measurement date, grouped by measurement date.</p></div><span className="performance-period-chip">{props.start || "All dates"} – {props.end || "Today"}</span></header>
      {props.recordsError ? <div className="performance-error" role="alert"><strong>Trend data could not be loaded.</strong><span>Check your access and connection, then retry.</span><Link className="ui-button" href={pageHref(props.page, props)}>Retry</Link></div> : <div className="performance-trends-grid">
        {series.map(item => <section className="workspace-panel performance-trend-card" key={item.label}><div><h3>{item.label} Trend</h3><span>By publication date</span></div>{item.points.length < 2 ? <p className="performance-trend-empty">Additional dated measurements across publication dates are needed to display a trend.</p> : <TrendChart points={item.points} label={item.label} />}</section>)}
      </div>}
    </section>

    <section className="performance-section" aria-labelledby="top-performing-title">
      <header className="performance-section-heading"><div><p className="performance-eyebrow">EDITOR’S PICKS</p><h2 id="top-performing-title">Top Performing Content</h2><p>Ranked from each publication’s latest valid saved measurement.</p></div></header>
      {props.recordsError ? <p className="performance-inline-error" role="alert">Top performing content could not be calculated from the available performance records.</p> : <div className="performance-rankings">{rankings.map(category => <section className="workspace-panel performance-ranking" key={category.key}><h3>{category.title}</h3>{category.records.length ? <ol>{category.records.map((record, index) => {
        const value = category.value(record);
        return <li key={record.id}><span className="performance-rank-number">{String(index + 1).padStart(2, "0")}</span><div><Link href={`/content/${record.contentId}`}>{record.title}</Link><small>{record.contentId} · {record.clientName} · {record.platform} · {record.publishedAt ? date(record.publishedAt) : "Publication date unavailable"}</small></div><strong>{category.key === "rate" ? `${value}%` : number(value)}</strong></li>;
      })}</ol> : <p className="performance-trend-empty">No publications have a valid {category.title.toLowerCase()} measurement yet.</p>}</section>)}</div>}
    </section>

    <section className="workspace-panel performance-records" aria-labelledby="performance-records-title">
      <header className="performance-section-heading"><div><p className="performance-eyebrow">HISTORY PRESERVED</p><h2 id="performance-records-title">Content Performance Records</h2><p>{total} measurement snapshots · earlier records are preserved.</p></div></header>
      {props.recordsError ? <div className="performance-error" role="alert"><strong>Performance records could not be loaded.</strong><span>Check your access and connection, then retry.</span><Link className="ui-button" href={pageHref(props.page, props)}>Retry</Link></div> : !total ? <EmptyState title={props.search || props.clientId || props.platform || props.contentType || props.start || props.end ? "No matching performance records" : "No performance records yet"}>{props.search || props.clientId || props.platform || props.contentType || props.start || props.end ? "Try adjusting the selected filters." : "Record measurements from published content to start analyzing performance."}</EmptyState> : <>
        <div className="workspace-table-wrap performance-table-wrap"><table className="workspace-table performance-table"><thead><tr><th>Content</th><th>Content ID</th><th>Client</th><th>Platform / Type</th><th>Publication Date</th><th>Measurement Date</th><th>Reach</th><th>Impressions</th><th>Views</th><th>Engagement</th><th>Engagement Rate</th><th>Detail</th></tr></thead><tbody>
          {visible.map(record => { const rate = getEngagementRateByReach(record); const hasEngagement = [record.likes, record.comments, record.shares, record.saves].some(value => value !== null); return <tr key={record.id}>
            <td><Link className="workspace-primary-link" href={`/content/${record.contentId}`}>{record.title}</Link></td><td>{record.contentId}</td><td>{record.clientName}</td><td>{record.platform} · {record.contentType}</td><td>{record.publishedAt ? date(record.publishedAt) : "N/A"}</td><td>{date(record.measuredAt)}<small className="task-secondary">{record.measurementLabel}</small></td><td>{number(record.reach)}</td><td>{number(record.impressions)}</td><td>{number(record.views)}</td><td>{hasEngagement ? number(getInteractions(record)) : "N/A"}</td><td>{rate == null ? "N/A" : `${rate}%`}</td><td><Link href={`/performance/${record.id}`}>View</Link></td>
          </tr>; })}
        </tbody></table></div>
        <div className="performance-mobile-records">{visible.map(record => { const rate = getEngagementRateByReach(record); return <article className="performance-mobile-record" key={record.id}><header><div><Link href={`/content/${record.contentId}`}>{record.title}</Link><small>{record.contentId} · {record.clientName}</small></div><Link href={`/performance/${record.id}`}>Details</Link></header><p>{record.platform} · {record.contentType} · Published {record.publishedAt ? date(record.publishedAt) : "N/A"}</p><dl><div><dt>Measured</dt><dd>{date(record.measuredAt)}</dd></div><div><dt>Reach</dt><dd>{number(record.reach)}</dd></div><div><dt>Impressions</dt><dd>{number(record.impressions)}</dd></div><div><dt>Views</dt><dd>{number(record.views)}</dd></div><div><dt>Engagement</dt><dd>{[record.likes, record.comments, record.shares, record.saves].some(value => value !== null) ? number(getInteractions(record)) : "N/A"}</dd></div><div><dt>ER by reach</dt><dd>{rate === null ? "N/A" : `${rate}%`}</dd></div></dl></article>; })}</div>
        {total > 20 && <nav className="workspace-pagination" aria-label="Performance record pages"><span>Page {props.page} of {Math.ceil(total / 20)}</span>{props.page > 1 && <Link className="button" href={pageHref(props.page - 1, props)}>Previous</Link>}{props.page * 20 < total && <Link className="button" href={pageHref(props.page + 1, props)}>Next</Link>}</nav>}
      </>}
    </section>
  </>;
}
