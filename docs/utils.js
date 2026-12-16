// Utilidades generales: IDs, normalización de datos, progreso, HTML seguro y avisos.

export function newId() {
  if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
  return "av-" + Date.now() + "-" + Math.random().toString(36).slice(2, 8);
}
const HTML_ESCAPE_MAP = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;"
};

export function escapeHtml(str) {
  if (!str) return "";
  return String(str).replace(/[&<>"']/g, (ch) => HTML_ESCAPE_MAP[ch]);
}
export function normalizeNotes(m) {
  let notes = [];
  if (Array.isArray(m.notes)) {
    notes = m.notes.map((n) => ({
      id: n.id || newId(),
      text: n.text || "",
      x: typeof n.x === "number" ? n.x : 0.5,
      y: typeof n.y === "number" ? n.y : 0.5
    })).filter((n) => n.text !== void 0);
  }
  if (notes.length === 0 && m.note && String(m.note).trim()) {
    notes = [{ id: newId(), text: String(m.note), x: 0.5, y: 0.5 }];
  }
  return notes;
}
export function normalizeMedia(media) {
  if (!Array.isArray(media)) return [];
  return media.map((m) => ({
    type: m.type === "video" ? "video" : "image",
    url: m.url || m.src || "",
    notes: normalizeNotes(m),
    strokes: Array.isArray(m.strokes) ? m.strokes : []
  })).filter((m) => m.url);
}
export function normalizeItem(raw) {
  return {
    id: raw.id || newId(),
    title: raw.title || "",
    description: raw.description || "",
    progress: Number(raw.progress) || 0,
    media: normalizeMedia(raw.media),
    // Imagen (URL) de la función principal a la que está ligada la subfunción; null = suelta.
    parentMediaUrl: typeof raw.parentMediaUrl === "string" && raw.parentMediaUrl ? raw.parentMediaUrl : null,
    subfunctions: Array.isArray(raw.subfunctions) ? raw.subfunctions.map(normalizeItem) : []
  };
}
export function computeProgress(item) {
  if (Array.isArray(item.subfunctions) && item.subfunctions.length > 0) {
    const total = item.subfunctions.reduce((sum, s) => sum + computeProgress(s), 0);
    return Math.round(total / item.subfunctions.length);
  }
  return Math.max(0, Math.min(100, Number(item.progress) || 0));
}
export function getProgressTier(pct) {
  const p = Math.max(0, Math.min(100, Number(pct) || 0));
  if (p >= 85) return { cls: "high", color: "#10b981", is100: p >= 100 };
  if (p >= 50) return { cls: "mid", color: "#f59e0b", is100: false };
  return { cls: "low", color: "#ea580c", is100: false };
}
export function mediaDisplayName(media, index) {
  if (!media || !media.url) return `Archivo ${index + 1}`;
  try {
    const clean = media.url.split("?")[0].split("#")[0];
    const seg = clean.split("/").pop();
    return decodeURIComponent(seg || `Archivo ${index + 1}`);
  } catch {
    return `Archivo ${index + 1}`;
  }
}
export function toast(msg, kind = "", icon = "") {
  const wrap = document.getElementById("toast-wrap");
  if (!wrap) return;
  const el = document.createElement("div");
  el.className = "toast" + (kind ? " " + kind : "");
  const iconCls = icon || (kind === "err" ? "fa-circle-exclamation" : kind === "warn" ? "fa-triangle-exclamation" : "fa-circle-check");
  const iconColor = kind === "err" ? "#fca5a5" : kind === "warn" ? "#fde047" : "#fb923c";
  el.innerHTML = `<i class="fa-solid ${iconCls}" style="color: ${iconColor};"></i><span>${escapeHtml(msg)}</span>`;
  wrap.appendChild(el);
  setTimeout(() => {
    el.style.opacity = "0";
    el.style.transform = "translateY(8px)";
  }, 3400);
  setTimeout(() => el.remove(), 3800);
}
