// Нужен только чтобы Android предлагал «Установить приложение». Ничего не кэширует: сайт всегда грузится свежим.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", e => e.waitUntil(self.clients.claim()));
self.addEventListener("fetch", () => {});
// Уведомления «TB Офис» (17.12): напоминания по заявкам и заказам; нажатие открывает нужное место в Офисе
self.addEventListener("push", e => {
  let d = {}; try { d = e.data ? e.data.json() : {}; } catch (x) { d = { title: "Trend Büro", body: e.data ? e.data.text() : "" }; }
  const show = self.registration.showNotification(d.title || "Trend Büro", { body: d.body || "", icon: "/icons/office-192.png", badge: "/icons/office-192.png", tag: d.tag || undefined, renotify: !!d.tag, data: { url: d.url || "/beta.html?go=office" } });
  const badge = d.badge && self.navigator && self.navigator.setAppBadge ? self.navigator.setAppBadge(d.badge).catch(() => {}) : Promise.resolve();
  e.waitUntil(Promise.all([show, badge]));
});
self.addEventListener("notificationclick", e => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || "/beta.html?go=office", self.location.origin).href;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(list => {
    const w = list.find(c => c.url.startsWith(self.location.origin));
    if (w) return w.navigate(url).then(c => (c || w).focus()).catch(() => w.focus());
    return self.clients.openWindow(url);
  }));
});
