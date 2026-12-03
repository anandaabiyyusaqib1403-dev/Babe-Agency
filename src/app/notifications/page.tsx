import { SetupNotice } from "@/components/setup-notice";
import { WorkspaceShell } from "@/components/workspace-shell";
import { getActiveWorkspaceContext } from "@/lib/workspace-access";
import { mergeNotificationHistory } from "@/lib/notification-history";
import { NotificationHistoryList } from "./notification-history-list";
import "./notifications.css";

export default async function NotificationHistoryPage() {
  const context = await getActiveWorkspaceContext();
  if (!context) return <SetupNotice />;

  const [generalResult, workTaskResult] = await Promise.all([
    context.supabase
      .from("notifications")
      .select("id,notification_type,title,message,is_read,created_at")
      .eq("recipient_user_id", context.user.id)
      .order("created_at", { ascending: false })
      .limit(100)
      .abortSignal(AbortSignal.timeout(10_000)),
    context.supabase
      .from("work_task_notifications")
      .select("id,notification_type,title,message,is_read,created_at")
      .eq("recipient_id", context.member.id)
      .order("created_at", { ascending: false })
      .limit(100)
      .abortSignal(AbortSignal.timeout(10_000)),
  ]);
  const queryError = generalResult.error ?? workTaskResult.error;

  if (queryError) {
    console.error("Could not load notification history", {
      generalNotifications: generalResult.error,
      workTaskNotifications: workTaskResult.error,
    });
  }

  const history = queryError
    ? []
    : mergeNotificationHistory(
      (generalResult.data ?? []).map(notification => ({
        id: notification.id,
        source: "general" as const,
        notificationType: notification.notification_type,
        title: notification.title,
        message: notification.message,
        isRead: notification.is_read,
        createdAt: notification.created_at,
      })),
      (workTaskResult.data ?? []).map(notification => ({
        id: notification.id,
        source: "work_task" as const,
        notificationType: notification.notification_type,
        title: notification.title,
        message: notification.message,
        isRead: notification.is_read,
        createdAt: notification.created_at,
      })),
    );
  return (
    <WorkspaceShell
      title="Riwayat notifikasi"
      section="Notifications"
      description="Notifikasi tugas, persetujuan, invoice, dan aktivitas workspace untuk akun ini."
      memberName={context.member.full_name}
      memberEmail={context.member.email}
    >
      <div className="notification-history">
        {queryError ? (
          <section className="notification-history-error" role="alert">
            <h2>Riwayat notifikasi gagal dimuat</h2>
            <p>Periksa koneksi, lalu muat ulang halaman untuk mencoba kembali.</p>
          </section>
        ) : <NotificationHistoryList history={history} />}
      </div>
    </WorkspaceShell>
  );
}
