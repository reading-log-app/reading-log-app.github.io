// Service worker di Reading Log: solo la notifica di fine sessione (il Worker manda una push senza testo).
self.addEventListener("push", e => {
  e.waitUntil(self.registration.showNotification("Time's up", {
    body: "Your reading session is over. Tap to log it.",
    icon: "/icon-v2-192.png?v=3",
    tag: "reading-log",
  }));
});

self.addEventListener("notificationclick", e => {
  e.notification.close();
  e.waitUntil(clients.matchAll({ type: "window", includeUncontrolled: true })
    .then(ws => ws.length ? ws[0].focus() : clients.openWindow("/")));
});
