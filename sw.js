/* RMI · service worker: permite abrir la app sin conexión.
   Primero intenta la red (así siempre ves la última versión) y, si no hay conexión, usa la copia guardada.
   Los vídeos no se guardan, porque ocupan mucho.
   También recibe los avisos push: cuando un compañero anota una incidencia, muestra la notificación (con sonido)
   aunque la web o la app estén cerradas. */
importScripts("rmi-sync.js", "tematicas-data.js", "rmi-nombres.js");
const CACHE = "rmi-v15";
const PAGES = ["./", "./index.html", "./aula-infortec.html", "./aula-multimedia.html", "./sala-profesorado.html",
               "./aula-edit.html", "./ciclo-i.html", "./ciclo-ii.html",
               "./aulas-tematicas.html", "./aula-tematica.html", "./tematicas-data.js",
               "./img/pc-profesorado.png", "./img/pizarra-smart.png", "./img/proyector-optoma.png", "./manifest.json", "./rmi-sync.js", "./rmi-nombres.js",
               "./icons/icon-192.png", "./icons/icon-512.png",
               "./img/aula-infortec.jpg", "./img/aula-multimedia.jpg", "./img/sala-profesorado.jpg",
               "./img/aula-edit.jpg", "./img/ciclo-i.jpg", "./img/ciclo-ii.jpg",
               "./img/aula-plastica.jpg", "./img/aula-musica.jpg", "./img/aula-marketing.jpg",
               "./img/altavoz.png", "./img/portatil-hp.svg", "./img/1795775270665_image.png"];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => Promise.all(PAGES.map(u => c.add(u).catch(() => {})))));
  self.skipWaiting();
});

self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))));
  self.clients.claim();
});

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET" || req.url.includes(".mp4") || req.headers.has("range")) return;
  e.respondWith(
    fetch(req).then(res => {
      if (res.ok && new URL(req.url).origin === location.origin) {
        const copy = res.clone();
        caches.open(CACHE).then(c => c.put(req, copy));
      }
      return res;
    }).catch(() => caches.match(req, {ignoreSearch: true}))
  );
});

/* ---------- Avisos push ---------- */
const K_ULT = "https://rmi.local/ultimo-aviso";          // marca del último aviso mostrado (en Cache Storage)
async function ultimoMostrado(){ try { const r = await (await caches.open("rmi-avisos")).match(K_ULT); return r ? +(await r.text()) : 0; } catch (e) { return 0; } }
async function guardarUltimo(ts){ try { await (await caches.open("rmi-avisos")).put(K_ULT, new Response(String(ts))); } catch (e) {} }

function textoAviso(a){
  const d = rmiDonde(a.key, a.id), subs = rmiSubsMal(a);
  const estado = a.st === "bad" ? "No funciona" : a.st === "warn" ? "Con incidencias" : (subs.some(s => s.st === "bad") ? "No funciona" : "Con incidencias");
  return {
    title: "⚠ " + d.aula + " · " + d.equipo + (subs.length ? " (" + subs.map(s => s.nombre).join(", ") + ")" : ""),
    body: estado + (a.note ? ": " + a.note : "") + (a.who ? "\n— " + a.who : ""),
    url: d.href
  };
}

self.addEventListener("push", e => {
  e.waitUntil((async () => {
    let lista = [];
    try {
      const r = await fetch(RMI_SYNC_URL + "?avisos=1&_=" + Date.now(), {cache: "no-store"});
      lista = (await r.json()).avisos || [];
    } catch (err) {}
    const ult = await ultimoMostrado();
    let nuevos = lista.filter(a => a.ts > ult).slice(0, 4);
    if (!nuevos.length && lista.length) nuevos = [lista[0]];     // siempre hay que enseñar algo al recibir un push
    if (lista.length) await guardarUltimo(Math.max(ult, ...lista.map(a => a.ts || 0)));
    if (!nuevos.length) {
      return self.registration.showNotification("RMI · Nueva incidencia", {body: "Un compañero ha anotado una incidencia. Pulsa para verla.",
        icon: "icons/icon-192.png", badge: "icons/icon-192.png", tag: "rmi-aviso", renotify: true, vibrate: [250, 120, 250], data: {url: "index.html"}});
    }
    await Promise.all(nuevos.reverse().map(a => {
      const t = textoAviso(a);
      return self.registration.showNotification(t.title, {body: t.body, icon: "icons/icon-192.png", badge: "icons/icon-192.png",
        tag: "rmi-" + a.key + "-" + a.id, renotify: true, vibrate: [250, 120, 250], timestamp: a.ts, data: {url: t.url}});
    }));
  })());
});

self.addEventListener("notificationclick", e => {
  e.notification.close();
  const url = new URL((e.notification.data && e.notification.data.url) || "index.html", self.registration.scope).href;
  e.waitUntil(clients.matchAll({type: "window", includeUncontrolled: true}).then(ws => {
    const w = ws.find(c => c.url.startsWith(self.registration.scope));
    if (w) return w.navigate(url).then(c => (c || w).focus()).catch(() => clients.openWindow(url));
    return clients.openWindow(url);
  }));
});
