import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { safeAnnouncementDestination } from "@/lib/announcement-media-validation.mjs";
import "../../announcement-detail.css";

export const metadata: Metadata = { title: "Pengumuman BABE AGENCY" };

function categoryLabel(value: string) {
  return ({ general: "Umum", important: "Informasi penting", meeting: "Rapat", deadline: "Tenggat", project_update: "Pembaruan proyek", policy: "Kebijakan", emergency: "Darurat" } as Record<string, string>)[value] ?? "Pengumuman";
}

export default async function AnnouncementDetailPage({ params }: { params: Promise<{ announcementId: string }> }) {
  const { announcementId } = await params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(announcementId)) notFound();
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect(`/login?next=${encodeURIComponent(`/announcements/${announcementId}`)}`);
  const { data: item, error } = await supabase.from("announcements")
    .select("id,title,content,category,priority,publication_status,published_at,image_path,destination_url,cta_label")
    .eq("id", announcementId).maybeSingle();
  if (error || !item || !["published", "expired", "archived"].includes(item.publication_status)) notFound();

  let imageUrl: string | null = null;
  if (item.image_path) {
    try {
      const signed = await createAdminClient().storage.from("announcement-media").createSignedUrl(item.image_path, 60 * 60);
      imageUrl = signed.error ? null : signed.data?.signedUrl ?? null;
    } catch { imageUrl = null; }
  }
  const destination = safeAnnouncementDestination(item.destination_url);
  const date = item.published_at ? new Intl.DateTimeFormat("id-ID", { dateStyle: "long", timeZone: "Asia/Jakarta" }).format(new Date(item.published_at)) : null;
  return <main className="announcement-reader">
    <header><Link href="/dashboard" className="announcement-reader-brand">BABE AGENCY</Link></header>
    <article>
      <div className="announcement-reader-meta"><span>{categoryLabel(item.category)}</span><span className={`is-${item.priority}`}>{item.priority === "urgent" ? "Mendesak" : item.priority === "high" ? "Tinggi" : "Normal"}</span>{date && <time>{date}</time>}</div>
      <h1>{item.title}</h1>
      {imageUrl && <img className="announcement-reader-image" src={imageUrl} alt={item.title} />}
      <div className="announcement-reader-content">{item.content}</div>
      {destination && item.cta_label && <a className="announcement-reader-cta" href={destination} target={destination.startsWith("https://") ? "_blank" : undefined} rel={destination.startsWith("https://") ? "noopener noreferrer" : undefined}>{item.cta_label}</a>}
    </article>
  </main>;
}
