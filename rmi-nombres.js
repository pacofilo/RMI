/* RMI · nombres legibles de aulas y equipos.
   Lo usan la campana de la portada y el service worker (avisos push al móvil).
   Para las aulas temáticas necesita tematicas-data.js cargado antes. */
const RMI_AULAS_NOMBRES = {
  "infortec-estado-v2":    {nombre: "Aula INFORTEC",          file: "aula-infortec.html"},
  "multimedia-estado-v2":  {nombre: "Aula Multimedia",        file: "aula-multimedia.html"},
  "profesorado-estado-v1": {nombre: "Sala del Profesorado",   file: "sala-profesorado.html"},
  "edit-estado-v1":        {nombre: "Aula EDIT",              file: "aula-edit.html"},
  "ciclo1-estado-v1":      {nombre: "Ciclo I",                file: "ciclo-i.html"},
  "ciclo2-estado-v1":      {nombre: "Ciclo II",               file: "ciclo-ii.html"},
};
const RMI_EQUIPOS = {P: "Puesto del profesor", PROY: "Proyector Optoma", PROF: "Ordenador del profesorado", SMART: "Pizarra digital SMART",
  HP: "Impresora HP LaserJet", RICOH: "Fotocopiadora Ricoh", ARMARIO: "Armario de portátiles",
  LASER: "Grabadora láser xTool", PLANCHA: "Plancha de sublimación HSX", WF: "Impresora Epson WorkForce WF-7840",
  EP1: "Impresora Epson ET-2860 (1)", EP2: "Impresora Epson ET-2860 (2)", "3D1": "Impresora 3D Colido (1)", "3D2": "Impresora 3D Colido (2)"};
const RMI_EQUIPOS_AULA = {"edit-estado-v1": {PC4: "Ordenador del profesorado"}};
const RMI_SUBNOMBRE = {subs: "Portátil ", mics: "Micrófono "};

function rmiPad(n){ return String(n).padStart(2, "0"); }
function rmiEquipo(key, id){
  id = String(id);
  if (RMI_EQUIPOS_AULA[key] && RMI_EQUIPOS_AULA[key][id]) return RMI_EQUIPOS_AULA[key][id];
  if (RMI_EQUIPOS[id]) return RMI_EQUIPOS[id];
  let m;
  if (/^\d+$/.test(id)) return "Ordenador " + rmiPad(id);
  if ((m = /^PC(\d+)$/.exec(id))) return "Ordenador " + rmiPad(m[1]);
  if ((m = /^PT(\d+)$/.exec(id))) return "Portátil " + m[1];
  if ((m = /^L(\d+)$/.exec(id))) return "Portátil " + rmiPad(m[1]);
  return id;
}
/* Aula, equipo y página de una ficha: {aula, equipo, href} */
function rmiDonde(key, id){
  id = String(id);
  if (key === "tematicas-estado-v1" && typeof TEM_AULAS !== "undefined") {
    const i = id.lastIndexOf("-"), cod = id.slice(0, i), eq = id.slice(i + 1);
    const a = TEM_AULAS.find(x => x.cod === cod), e = TEM_EQUIPOS.find(x => x.id === eq);
    return {aula: a ? a.nombre : cod, equipo: e ? e.nombre : rmiEquipo(key, eq), href: "aula-tematica.html?a=" + encodeURIComponent(cod)};
  }
  if (key === "prueba") return {aula: "RMI", equipo: "Prueba de avisos", href: "index.html"};
  const a = RMI_AULAS_NOMBRES[key];
  return {aula: a ? a.nombre : key, equipo: rmiEquipo(key, id), href: a ? a.file : "index.html"};
}
/* Portátiles o micrófonos concretos con problemas dentro de una ficha */
function rmiSubsMal(r){
  const out = [];
  ["subs", "mics"].forEach(sk => {
    if (r && r[sk] && typeof r[sk] === "object") Object.entries(r[sk]).forEach(([n, s]) => { if (s === "bad" || s === "warn") out.push({nombre: RMI_SUBNOMBRE[sk] + rmiPad(n), st: s}); });
  });
  return out;
}
