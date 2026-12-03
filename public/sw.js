const APP_ICON = "/icon.svg";

self.addEventListener("push", event => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; } catch { payload = { body: event.data?.text() ?? "" }; }
  const title = typeof payload.title === "string" ? payload.title.slice(0, 120) : "BABE AGENCY";
  const body = typeof payload.body === "string" ? payload.body.slice(0, 240) : "Kamu memiliki pembaruan.";
  const url = typeof payload.url === "string" && payload.url.startsWith("/") && !payload.url.startsWith("//") ? payload.url : "/dashboard";
  let image;
  try { const parsedImage = new URL(payload.image); if (parsedImage.protocol === "https:") image = parsedImage.href; } catch { image = undefined; }
  event.waitUntil(self.registration.showNotification(title, {
    body,
    icon: typeof payload.icon === "string" && payload.icon.startsWith("/") ? payload.icon : APP_ICON,
    ...(image ? { image } : {}),
    badge: APP_ICON,
    timestamp: Number.isFinite(payload.timestamp) ? payload.timestamp : Date.now(),
    tag: typeof payload.id === "string" ? payload.id : undefined,
    data: { url },
    actions: [{ action: "open", title: "Buka" }],
  }));
});

self.addEventListener("notificationclick", event => {
  event.notification.close();
  const rawUrl = event.notification.data?.url;
  const target = new URL(typeof rawUrl === "string" && rawUrl.startsWith("/") && !rawUrl.startsWith("//") ? rawUrl : "/dashboard", self.location.origin).href;
  event.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(clients => {
    const existing = clients.find(client => client.url.startsWith(self.location.origin));
    if (existing) return existing.navigate(target).then(() => existing.focus());
    return self.clients.openWindow(target);
  }));
});
