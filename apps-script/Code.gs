/**
 * RMI · Recursos informáticos IES Alquipir — almacén compartido de anotaciones.
 * Pega este código en Extensiones > Apps Script de una hoja de cálculo de Google
 * e impleméntalo como «Aplicación web» (Ejecutar como: yo · Acceso: cualquier usuario).
 * Cada fila de la pestaña «datos» es un equipo con anotaciones (o un mensaje del tablón).
 * Las fotos y vídeos del tablón se guardan en la carpeta «RMI · Tablón» de Google Drive.
 * Avisos al móvil: cuando alguien marca un equipo «Con incidencias» o «No funciona», se envía
 * una notificación push (con sonido) a cada dispositivo que haya pulsado «Activar avisos» en la web.
 * Esos dispositivos se guardan en la pestaña «avisos».
 */
const CARPETA = "RMI · Tablón";
const HOJA = "datos";
const CABECERA = ["aula", "puesto", "estado", "anotaciones", "anotado por", "fecha", "json"];
const HOJA_AVISOS = "avisos";
/* Claves VAPID de los avisos push. La privada NO se sube a GitHub: va solo en el Apps Script
   (aquí o en Configuración del proyecto > Propiedades del script, con el nombre VAPID_PRIVADA). */
const VAPID_PUBLICA = "BIEEto3zfFPp27TE4BT-pQEsLmNePwDyx2GsIkSb6Ohes-FnUPj5HZ4Gzvp2rGnJLiE1oLGNNwAimkajWiyCGEU";
const VAPID_PRIVADA = "" || PropertiesService.getScriptProperties().getProperty("VAPID_PRIVADA");
/* Código que hay que escribir en la web para activar los avisos en un dispositivo (solo el responsable lo sabe).
   Como la privada, NO se sube a GitHub: va aquí en el Apps Script o en Propiedades del script (AVISOS_CLAVE). */
const AVISOS_CLAVE = "" || PropertiesService.getScriptProperties().getProperty("AVISOS_CLAVE");
const ESTADOS = {ok: "Funciona bien", warn: "Con incidencias", bad: "No funciona", "": "Sin revisar"};

function hoja_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let s = ss.getSheetByName(HOJA);
  if (!s) {
    s = ss.insertSheet(HOJA);
    s.appendRow(CABECERA);
    s.setFrozenRows(1);
    s.getRange("B:B").setNumberFormat("@");
  }
  return s;
}

function leerTodo_() {
  const v = hoja_().getDataRange().getValues();
  const out = {};
  for (let i = 1; i < v.length; i++) {
    const aula = String(v[i][0]), id = String(v[i][1]);
    if (!aula) continue;
    try { (out[aula] = out[aula] || {})[id] = JSON.parse(v[i][6]); } catch (e) {}
  }
  return out;
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  const p = (e && e.parameter) || {};
  if (p.avisos) return json_({ok: true, avisos: JSON.parse(PropertiesService.getScriptProperties().getProperty("ULTIMOS_AVISOS") || "[]")});
  const todo = leerTodo_();
  return json_(p.key ? {ok: true, data: todo[p.key] || {}} : {ok: true, all: todo});
}

function carpeta_() {
  const it = DriveApp.getFoldersByName(CARPETA);
  return it.hasNext() ? it.next() : DriveApp.createFolder(CARPETA);
}

/* Sube una foto o un vídeo del tablón a Drive y devuelve su id */
function subir_(b) {
  const blob = Utilities.newBlob(Utilities.base64Decode(b.data), b.mime || "application/octet-stream", b.name || "archivo");
  const f = carpeta_().createFile(blob);
  try { f.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); } catch (err) {}
  return json_({ok: true, id: f.getId()});
}

function doPost(e) {
  let b;
  try { b = JSON.parse(e.postData.contents); } catch (err) { return json_({ok: false, error: "Petición no válida"}); }
  try {
    if (b.action === "subir") return subir_(b);
    if (b.action === "suscribir") return (AVISOS_CLAVE && String(b.clave || "") === String(AVISOS_CLAVE)) ? suscribir_(b.sub, true) : json_({ok: false, error: "Código incorrecto"});
    if (b.action === "desuscribir") return suscribir_(b.sub, false);
    if (b.action === "borrar") {
      (b.ids || []).forEach(id => { try { DriveApp.getFileById(id).setTrashed(true); } catch (err) {} });
      return json_({ok: true});
    }
  } catch (err) {
    return json_({ok: false, error: String(err)});
  }
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    if (b.action !== "batch" || !b.key || !Array.isArray(b.ops)) return json_({ok: false, error: "Petición no válida"});
    const s = hoja_();
    const v = s.getDataRange().getValues();
    const fila = {};
    for (let i = 1; i < v.length; i++) fila[String(v[i][0]) + "|" + String(v[i][1])] = i + 1;
    const borrar = [], nuevos = [];
    b.ops.forEach(op => {
      const id = String(op.id), r = fila[b.key + "|" + id];
      if (op.rec) {
        const x = op.rec;
        let antes = null;
        if (r) { try { antes = JSON.parse(v[r - 1][6]); } catch (err) {} }
        if (String(b.key).indexOf("tablon") !== 0 && esNuevaIncidencia_(antes, x)) nuevos.push({key: b.key, id, st: x.st, note: x.note || "", who: x.who || "", date: x.date || "", subs: x.subs || null, mics: x.mics || null, ts: Date.now()});
        const estado = String(b.key).indexOf("tablon") === 0 ? "" : (ESTADOS[x.st || ""] || "");
        const datos = [b.key, id, estado, x.note || "", x.who || "", x.date || "", JSON.stringify(x)];
        if (r) s.getRange(r, 1, 1, datos.length).setValues([datos]);
        else { s.appendRow(datos); fila[b.key + "|" + id] = s.getLastRow(); }
      } else if (r) borrar.push(r);
    });
    borrar.sort((a, c) => c - a).forEach(r => s.deleteRow(r));
    if (nuevos.length) {
      const pr = PropertiesService.getScriptProperties();
      const lista = nuevos.concat(JSON.parse(pr.getProperty("ULTIMOS_AVISOS") || "[]")).slice(0, 20);
      pr.setProperty("ULTIMOS_AVISOS", JSON.stringify(lista));
    }
    lock.releaseLock();
    if (nuevos.length) { try { enviarAvisos_(); } catch (err) {} }
    return json_({ok: true});
  } catch (err) {
    return json_({ok: false, error: String(err)});
  } finally {
    try { lock.releaseLock(); } catch (err) {}
  }
}

/* ¿Hay que avisar? Si el equipo pasa a tener problemas, cambia de estado o cambia la nota de la incidencia */
function malos_(o){ return Object.keys((o && (o.subs || o.mics)) || {}).filter(k => ["warn", "bad"].indexOf((o.subs || o.mics)[k]) >= 0).sort().join(); }
function esNuevaIncidencia_(antes, x){
  const mal = x.st === "warn" || x.st === "bad" || malos_(x) !== "";
  if (!mal) return false;
  if (!antes) return true;
  return antes.st !== x.st || (antes.note || "") !== (x.note || "") || malos_(antes) !== malos_(x);
}

/* ---------- Avisos push al móvil ---------- */
function hojaAvisos_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let s = ss.getSheetByName(HOJA_AVISOS);
  if (!s) { s = ss.insertSheet(HOJA_AVISOS); s.appendRow(["endpoint", "suscripción", "fecha"]); s.setFrozenRows(1); }
  return s;
}
function suscribir_(sub, alta) {
  if (!sub || !sub.endpoint || !/^https:\/\//.test(sub.endpoint)) return json_({ok: false, error: "Suscripción no válida"});
  const lock = LockService.getScriptLock(); lock.waitLock(20000);
  try {
    const s = hojaAvisos_(), v = s.getDataRange().getValues();
    let r = 0;
    for (let i = 1; i < v.length; i++) if (v[i][0] === sub.endpoint) { r = i + 1; break; }
    if (alta) {
      const fila = [sub.endpoint, JSON.stringify(sub), new Date()];
      if (r) s.getRange(r, 1, 1, 3).setValues([fila]); else s.appendRow(fila);
    } else if (r) s.deleteRow(r);
    return json_({ok: true});
  } finally { lock.releaseLock(); }
}
/* Manda un aviso (sin contenido: el móvil pide luego los detalles con ?avisos=1) a cada dispositivo suscrito */
function enviarAvisos_() {
  if (!VAPID_PRIVADA) return;
  const s = hojaAvisos_(), v = s.getDataRange().getValues().slice(1).filter(f => f[0]);
  if (!v.length) return;
  const res = UrlFetchApp.fetchAll(v.map(f => ({
    url: f[0], method: "post", payload: "", muteHttpExceptions: true,
    headers: {Authorization: vapid_(f[0]), TTL: "86400", Urgency: "high"}
  })));
  const caducadas = [];
  res.forEach((x, i) => { const c = x.getResponseCode(); if (c === 404 || c === 410) caducadas.push(v[i][0]); });
  if (caducadas.length) {
    const all = s.getDataRange().getValues();
    for (let i = all.length - 1; i >= 1; i--) if (caducadas.indexOf(all[i][0]) >= 0) s.deleteRow(i + 1);
  }
}
/* Prueba desde el editor: ejecuta esta función y debería llegar un aviso a los dispositivos suscritos */
function probarAviso() {
  const pr = PropertiesService.getScriptProperties();
  const lista = [{key: "prueba", id: "PRUEBA", st: "warn", note: "Aviso de prueba de RMI: si lo ves y suena, todo funciona.", who: "", date: "", ts: Date.now()}]
    .concat(JSON.parse(pr.getProperty("ULTIMOS_AVISOS") || "[]")).slice(0, 20);
  pr.setProperty("ULTIMOS_AVISOS", JSON.stringify(lista));
  enviarAvisos_();
}
/* ---------- Firma ES256 (ECDSA P-256 + SHA-256, nonce determinista RFC 6979) para las claves VAPID ---------- */
const N0_ = BigInt(0), N1_ = BigInt(1), N2_ = BigInt(2), N3_ = BigInt(3);
const P256_ = {
  p: BigInt("0xffffffff00000001000000000000000000000000ffffffffffffffffffffffff"),
  n: BigInt("0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551"),
  Gx: BigInt("0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296"),
  Gy: BigInt("0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5")
};
function mod_(a, m){ const r = a % m; return r < N0_ ? r + m : r; }
function inv_(a, m){ let [o, r] = [mod_(a, m), m], [x0, x1] = [N1_, N0_]; while (r) { const q = o / r; [o, r] = [r, o - q * r]; [x0, x1] = [x1, x0 - q * x1]; } return mod_(x0, m); }
function add_(P, Q){
  if (!P) return Q; if (!Q) return P;
  const p = P256_.p;
  if (P[0] === Q[0]) { if (mod_(P[1] + Q[1], p) === N0_) return null; return dbl_(P); }
  const l = mod_((Q[1] - P[1]) * inv_(Q[0] - P[0], p), p);
  const x = mod_(l * l - P[0] - Q[0], p);
  return [x, mod_(l * (P[0] - x) - P[1], p)];
}
function dbl_(P){
  const p = P256_.p;
  const l = mod_((N3_ * P[0] * P[0] - N3_) * inv_(N2_ * P[1], p), p);
  const x = mod_(l * l - N2_ * P[0], p);
  return [x, mod_(l * (P[0] - x) - P[1], p)];
}
function mul_(k, P){ let R = null; for (let i = BigInt(k.toString(2).length - 1); i >= N0_; i--) { R = R && dbl_(R); if ((k >> i) & N1_) R = add_(R, P); } return R; }
function u8_(b){ return b.map(x => x & 255); }                 // bytes de Apps Script (con signo) → 0..255
function s8_(b){ return b.map(x => x > 127 ? x - 256 : x); }    // 0..255 → bytes de Apps Script
function big_(b){ return BigInt("0x" + (u8_(b).map(x => x.toString(16).padStart(2, "0")).join("") || "0")); }
function oct_(v){ const h = v.toString(16).padStart(64, "0"); const o = []; for (let i = 0; i < 64; i += 2) o.push(parseInt(h.substr(i, 2), 16)); return o; }
function sha_(b){ return u8_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s8_(b))); }
function hmac_(key, msg){ return u8_(Utilities.computeHmacSignature(Utilities.MacAlgorithm.HMAC_SHA_256, s8_(msg), s8_(key))); }
function b64u_(b){ return Utilities.base64EncodeWebSafe(s8_(b)).replace(/=+$/, ""); }
function unb64u_(s){ return u8_(Utilities.base64DecodeWebSafe(s + "===".slice((s.length + 3) % 4))); }

function es256_(msgBytes, dB64){
  const n = P256_.n, d = big_(unb64u_(dB64)), h1 = sha_(msgBytes), e = mod_(big_(h1), n);
  const x = oct_(d), hb = oct_(e);
  let V = new Array(32).fill(1), K = new Array(32).fill(0);
  K = hmac_(K, [...V, 0, ...x, ...hb]); V = hmac_(K, V);
  K = hmac_(K, [...V, 1, ...x, ...hb]); V = hmac_(K, V);
  while (true) {
    V = hmac_(K, V);
    const k = big_(V);
    if (k > N0_ && k < n) {
      const R = mul_(k, [P256_.Gx, P256_.Gy]), r = mod_(R[0], n);
      const s = mod_(inv_(k, n) * (e + r * d), n);
      if (r !== N0_ && s !== N0_) return [...oct_(r), ...oct_(s)];
    }
    K = hmac_(K, [...V, 0]); V = hmac_(K, V);
  }
}
function utf8_(s){ return u8_(Utilities.newBlob(s).getBytes()); }
/* Cabecera Authorization VAPID para el servicio push de un endpoint */
function vapid_(endpoint){
  const aud = endpoint.match(/^https:\/\/[^/]+/)[0];
  const head = b64u_(utf8_(JSON.stringify({typ: "JWT", alg: "ES256"})));
  const body = b64u_(utf8_(JSON.stringify({aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: "https://pacofilo.github.io/RMI/"})));
  const sig = b64u_(es256_(utf8_(head + "." + body), VAPID_PRIVADA));
  return "vapid t=" + head + "." + body + "." + sig + ", k=" + VAPID_PUBLICA;
}

