import Link from "next/link";
import { notFound } from "next/navigation";
import { reviewContentAction } from "@/app/actions/approval-actions";
import { ApprovalDecisionButton } from "@/components/approval-decision-button";
import { Textarea } from "@/components/ui";
import { WorkspaceShell } from "@/components/workspace-shell";
import { SetupNotice } from "@/components/setup-notice";
import { getActiveWorkspaceContext } from "@/lib/workspace-access";
import { addReviewFeedback } from "@/app/actions/creative-workflow-actions";
import { WorkflowSubmit } from "@/components/workspace/workflow-controls";
import { label } from "@/lib/creative-workflow";
import { CheckCircle2 } from "lucide-react";
import styles from "./approval-detail.module.css";

const date = (value: string | null) => value ? new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" }).format(new Date(value)) : "-";
const title = label;

export default async function ApprovalDetailPage({ params, searchParams }: { params: Promise<{ approvalId: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const ctx = await getActiveWorkspaceContext();
  if (!ctx) return <SetupNotice />;
  const { approvalId } = await params;
  const query = await searchParams;
  const { data: approval, error } = await ctx.supabase.from("content_approvals").select("*").eq("id", approvalId).maybeSingle();
  if (error || !approval) notFound();
  const [{ data: content }, { data: history }, { data: revisions }, { data: schedule }] = await Promise.all([
    ctx.supabase.from("contents").select("id,title,client_id,content_type,platform,workflow_status,objective,brief,caption,notes,created_at,updated_at").eq("id", approval.content_id).maybeSingle(),
    ctx.supabase.from("content_approval_history").select("id,actor_id,old_status,new_status,old_feedback,new_feedback,created_at").eq("approval_id", approval.id).order("created_at", { ascending: true }).limit(100),
    ctx.supabase.from("content_revisions").select("id,revision_number,revision_notes,revised_by,created_at").eq("content_id", approval.content_id).order("revision_number", { ascending: true }).limit(100),
    ctx.supabase.from("content_schedules").select("id,platform,scheduled_at,publication_status").eq("content_id", approval.content_id).order("scheduled_at", { ascending: true }).limit(20),
  ]);
  if (!content) notFound();
  const [{ data: brief }, { data: storyboards }, { data: people }, { data: client }] = await Promise.all([
    ctx.supabase.from("content_creative_briefs").select("concept,creative_direction,key_message,visual_reference,production_notes").eq("content_id", content.id).maybeSingle(),
    ctx.supabase.from("content_storyboards").select("id,title,description").eq("content_id", content.id).order("created_at", { ascending: true }).limit(10),
    ctx.supabase.from("agency_members").select("id,full_name").eq("is_active", true).limit(300),
    ctx.supabase.from("clients").select("brand_name").eq("id", content.client_id).maybeSingle(),
  ]);
  const storyboardIds = (storyboards ?? []).map(row => row.id);
  const { data: storyboardRows } = storyboardIds.length ? await ctx.supabase.from("content_storyboard_rows").select("storyboard_id,sequence_no,scene,visual_description,shot_type,camera_movement,audio,dialogue,duration_seconds,notes").in("storyboard_id", storyboardIds).order("sequence_no") : { data: [] };
  const memberNames = new Map((people ?? []).map(row => [row.id, row.full_name]));
  const action = reviewContentAction.bind(null, approval.id);
  const isAssignedReviewer = approval.reviewer_id === ctx.user.id;
  const editable = approval.approval_status === "pending" && isAssignedReviewer;
  const message = typeof query.error === "string" ? query.error : "";
  const comments = await ctx.supabase.from("content_review_feedback").select("id,body,created_by,created_at").eq("approval_id", approval.id).order("created_at").limit(100);
  const rounds = await ctx.supabase.from("content_approvals").select("id,review_stage,approval_status,submitted_at,feedback").eq("content_id", content.id).order("submitted_at", { ascending: false }).limit(100);
  const briefDetails = [
    { label: "Tujuan", value: content.objective },
    { label: "Brief", value: content.brief },
    { label: "Konsep", value: brief?.concept },
    { label: "Arah kreatif", value: brief?.creative_direction },
    { label: "Pesan utama", value: brief?.key_message },
    { label: "Referensi visual", value: brief?.visual_reference },
    { label: "Caption", value: content.caption },
    { label: "Catatan produksi", value: brief?.production_notes || content.notes },
  ].filter(({ value }) => typeof value === "string" && value.trim().length > 0);

  return (
    <WorkspaceShell title="Content review" section="Management / Approval / Review" memberName={ctx.member.full_name} memberEmail={ctx.member.email}>
      <div className={`workspace-page management-page ${styles.page}`}>
        <header className="workspace-page-intro review-intro">
          <div>
            <p><Link href="/approval">Antrean review</Link> / Review konten</p>
            <h2>{content.title}</h2>
            <span className={`workspace-status-badge workspace-status-${approval.approval_status}`}>{title(approval.approval_status)}</span>
          </div>
          <Link className="ui-button ui-button-secondary" href={`/content/${content.id}`}>Buka konten</Link>
        </header>

        {query.saved === "1" && <p className="workspace-inline-success" role="status">Keputusan review disimpan.</p>}
        {message && <p className="workspace-inline-error" role="alert">{message}</p>}

        <section className={`workspace-panel ${styles.decisionPanel}`} aria-labelledby="review-decision-title">
          <header className={styles.decisionHeader}>
            <span className={styles.decisionIcon}><CheckCircle2 size={21} aria-hidden="true" /></span>
            <div>
              <p className={styles.decisionEyebrow}>TINDAKAN REVIEW</p>
              <h2 id="review-decision-title">Keputusan review</h2>
              <p className={styles.decisionReviewer}>
                <span>Reviewer</span>
                <strong>{memberNames.get(approval.reviewer_id) ?? "Anggota tim"}</strong>
              </p>
            </div>
          </header>

          {approval.feedback && <blockquote className="review-feedback">{approval.feedback}</blockquote>}

          {editable ? (
            <form action={action} className={`review-decision-form ${styles.decisionForm}`}>
              <div className={styles.feedbackField}>
                <label htmlFor="review-feedback">
                  Feedback
                  <span id="review-feedback-help">Wajib untuk revisi atau penolakan; opsional untuk persetujuan.</span>
                </label>
                <Textarea
                  id="review-feedback"
                  name="feedback"
                  rows={4}
                  maxLength={4000}
                  aria-describedby="review-feedback-help"
                  placeholder="Tulis bagian yang perlu diperbaiki."
                />
              </div>
              <div className={`review-actions ${styles.decisionActions}`}>
                <ApprovalDecisionButton className="ui-button ui-button-primary" decision="approved" confirmation="Setujui konten ini? Keputusan akan masuk ke riwayat review.">Setujui</ApprovalDecisionButton>
                <ApprovalDecisionButton className="ui-button ui-button-secondary" decision="revision_requested" confirmation="Minta revisi? Feedback akan disimpan di riwayat revisi.">Minta revisi</ApprovalDecisionButton>
                <ApprovalDecisionButton className="ui-button ui-button-danger" decision="rejected" confirmation="Tolak konten ini? Keputusan dan feedback akan tersimpan di riwayat.">Tolak</ApprovalDecisionButton>
              </div>
            </form>
          ) : (
            <p className="workspace-note">
              {approval.approval_status === "pending"
                ? "Hanya reviewer yang ditugaskan yang bisa memberi keputusan."
                : "Review selesai. Riwayatnya ada di bawah."}
            </p>
          )}
        </section>

        <div className={`review-layout ${styles.reviewLayout}`}>
          <div className="review-main">
            <section className="workspace-panel">
              <div className="workspace-panel-header">
                <div><h2>Info konten</h2></div>
              </div>
              <dl className="client-info-grid">
                <div><dt>Client</dt><dd>{client?.brand_name ?? "-"}</dd></div>
                <div><dt>ID konten</dt><dd><code className={styles.contentId} title={content.id}>{content.id}</code></dd></div>
                <div><dt>Jenis konten</dt><dd>{content.content_type}</dd></div>
                <div><dt>Platform</dt><dd>{content.platform ?? "Belum ditentukan"}</dd></div>
                <div><dt>Diajukan</dt><dd>{date(approval.submitted_at)}</dd></div>
                <div><dt>Direview</dt><dd>{approval.reviewed_at ? date(approval.reviewed_at) : "Belum direview"}</dd></div>
              </dl>
              <div className="review-copy">
                <h3>Brief kreatif</h3>
                {briefDetails.length ? (
                  briefDetails.map(({ label: fieldLabel, value }) => (
                    <p key={fieldLabel}><strong>{fieldLabel}:</strong> {value}</p>
                  ))
                ) : (
                  <p className="workspace-note">Brief kreatif belum diisi.</p>
                )}
              </div>
              <div className="review-copy">
                <h3>Storyboard</h3>
                {storyboards?.length ? (
                  storyboards.map(board => (
                    <div key={board.id}>
                      <h4>{board.title}</h4>
                      <p>{board.description}</p>
                      <ol className="review-storyboard">
                        {(storyboardRows ?? []).filter(row => row.storyboard_id === board.id).map(row => (
                          <li key={`${board.id}-${row.sequence_no}`}>
                            <strong>{row.sequence_no + 1}. {row.scene || "Adegan"}</strong>
                            <p>{row.visual_description || row.dialogue || row.notes || "-"}</p>
                            <small>{[row.shot_type, row.camera_movement, row.audio, row.duration_seconds ? `${row.duration_seconds} detik` : ""].filter(Boolean).join(" · ")}</small>
                          </li>
                        ))}
                      </ol>
                    </div>
                  ))
                ) : (
                  <p className="workspace-note">Belum ada storyboard untuk konten ini.</p>
                )}
              </div>
            </section>

            <section className="workspace-panel">
              <div className="workspace-panel-header"><div><h2>Jadwal tayang</h2></div></div>
              {schedule?.length ? (
                <ul className="workspace-compact-list">
                  {schedule.map(item => <li key={item.id}><span>{item.platform} · {title(item.publication_status)}</span><span>{date(item.scheduled_at)}</span></li>)}
                </ul>
              ) : (
                <p className="workspace-note">Jadwal tayang belum dibuat untuk konten ini.</p>
              )}
            </section>

            <section className="workspace-panel">
              <div className="workspace-panel-header">
                <div>
                  <h2>Riwayat review</h2>
                  <p>Tahap: {title(approval.review_stage ?? "internal")}</p>
                </div>
              </div>
              {rounds.error ? (
                <p role="alert">Riwayat review gagal dimuat.</p>
              ) : (
                <ul className="workspace-compact-list">
                  {rounds.data?.map(round => (
                    <li key={round.id}>
                      <Link href={`/approval/${round.id}`}>{title(round.review_stage)} · {title(round.approval_status)} · {date(round.submitted_at)}</Link>
                      <span>{round.feedback}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            <section className="workspace-panel">
              <div className="workspace-panel-header"><div><h2>Diskusi feedback</h2></div></div>
              {comments.error ? (
                <p role="alert">Feedback gagal dimuat. Periksa migration Creative Workflow.</p>
              ) : comments.data?.length ? (
                <ol className="management-timeline">
                  {comments.data.map(comment => (
                    <li key={comment.id}>
                      <strong>{memberNames.get(comment.created_by) ?? "Anggota tim"}</strong>
                      <time>{date(comment.created_at)}</time>
                      <p>{comment.body}</p>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="workspace-note">Belum ada diskusi. Tambahkan feedback untuk memulai.</p>
              )}
              <form action={addReviewFeedback.bind(null, approval.id)} className="workspace-form">
                <label>Tambah feedback<Textarea name="body" required maxLength={4000} rows={3} /></label>
                <div className="form-actions"><WorkflowSubmit>Kirim feedback</WorkflowSubmit></div>
              </form>
            </section>
          </div>

          <aside className="review-side">
            <section className="workspace-panel">
              <div className="workspace-panel-header"><div><h2>Riwayat revisi</h2></div></div>
              {revisions?.length ? (
                <ol className="management-timeline">
                  {revisions.map(row => (
                    <li key={row.id}>
                      <div><strong>Revisi {row.revision_number}</strong><time>{date(row.created_at)}</time></div>
                      <p>{row.revision_notes}</p>
                      <small>{memberNames.get(row.revised_by) ?? "Anggota tim"}</small>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="workspace-note">Belum ada revisi.</p>
              )}
            </section>
            <section className="workspace-panel">
              <div className="workspace-panel-header"><div><h2>Riwayat keputusan</h2></div></div>
              {history?.length ? (
                <ol className="management-timeline">
                  {history.map(row => (
                    <li key={row.id}>
                      <div><strong>{title(row.old_status)} → {title(row.new_status)}</strong><time>{date(row.created_at)}</time></div>
                      <p>{row.new_feedback || "Tidak ada feedback."}</p>
                      <small>{memberNames.get(row.actor_id ?? "") ?? "Anggota tim"}</small>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="workspace-note">Belum ada keputusan sebelumnya.</p>
              )}
            </section>
          </aside>
        </div>
      </div>
    </WorkspaceShell>
  );
}
