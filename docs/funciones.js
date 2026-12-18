import "./cloudinary.js";
import { sb, CLOUDINARY, TABLE, OBS_TABLE, NOTE_REFERENCE_WIDTH } from "./config.js";
import { initActivityTracker } from "./activity-tracker.js";
import { drawStrokesOn } from "./strokes.js";
import {
  newId, escapeHtml, normalizeItem, computeProgress,
  getProgressTier, mediaDisplayName, toast
} from "./utils.js";

initActivityTracker(sb);

// ------------- Datos iniciales -------------
const DEFAULT_OBJECTIVES = [
  {
    id: "11111111-1111-4111-8111-111111111101",
    title: "Online payment",
    description: "Integración de pasarela de pagos con Stripe Connect para pedidos y reservas.",
    progress: 95,
    media: [{ type: "video", url: "./assets/misAvances/img/onlinepayment.mp4", notes: [], strokes: [] }]
  },
  {
    id: "11111111-1111-4111-8111-111111111102",
    title: "Menu creation",
    description: "Constructor visual de categorías y platillos en tiempo real.",
    progress: 100,
    media: [{ type: "video", url: "./assets/misAvances/img/menucreation.mp4", notes: [], strokes: [] }]
  },
  {
    id: "11111111-1111-4111-8111-111111111103",
    title: "Generador de menu con MenutechIA",
    description: "Lectura de fotos de menú físico e importación automática con IA.",
    progress: 85,
    media: [{ type: "video", url: "./assets/misAvances/img/menutechia.mp4", notes: [], strokes: [] }]
  },
  {
    id: "11111111-1111-4111-8111-111111111104",
    title: "App Android Flutter",
    description: "Aplicación nativa para restaurantes con alertas sonoras y comanderas.",
    progress: 90,
    media: [{ type: "video", url: "./assets/misAvances/img/appflutter.mp4", notes: [], strokes: [] }]
  },
  {
    id: "11111111-1111-4111-8111-111111111105",
    title: "Google play store",
    description: "Preparación de bundle AAB y publicación en Google Play Console.",
    progress: 60,
    media: [{ type: "video", url: "./assets/misAvances/img/playstore.mp4", notes: [], strokes: [] }]
  }
];

// ------------- Estado -------------
let objectives = [];
let isUserAdmin = false;
let currentUserRole = null;
let canManageObservations = false;
let isEditingActive = false;
let editingId = null;
let collapsedIds = new Set();
let observationsMap = new Map();

// Estado del panel lateral de Observaciones
let activeObsFeatureId = null;

// Estado del Modal de Detalle (reemplaza al visor anterior)
const detailState = {
  isOpen: false,
  featureId: null,
  subfunctionId: null,
  fileIndex: 0,
  activeTab: "structure",
  mainFileIndex: 0,
  flowKey: null,
  zoom: 1,
  pan: { x: 0, y: 0 }
};
let detailStageMediaEl = null;
let detailZoomLabelEl = null;
let detailPanning = false;
let detailPanStart = null;

// Estado del Editor Canvas
let editorMode = "edit"; // 'create' | 'edit' | 'sub'
let editorParentId = null;
let editorItem = null;
let activeMediaIndex = -1;
let drawColor = "#ef4444";
let drawSize = 6;
let drawTool = "pen";
let observationMode = false;
let isDrawing = false;
let currentStroke = null;
let editorCanvasEl = null;
let editorSetupCanvasFn = null;
let editorZoom = 1;
let editorPan = { x: 0, y: 0 };
let editorZoomLabelEl = null;
let isPanning = false;
let panStart = null;
let isSpacePressed = false;
let activeNoteId = null;
let imgElRef = null;
let editorOriginalMediaUrls = [];
let editorZoomLayerEl = null;
let editorNotesMediaEl = null;
let editorActiveMedia = null;
let editorPublicNotesLayer = null;
let editorObsNotesLayer = null;

// ------------- Inicialización -------------
async function init() {
  setupEvents();
  await Promise.all([loadData(), window.verifyAdminAuth()]);
  renderList();
}

// ------------- Utilidades -------------





function findItem(id, list) {
  const arr = list || objectives;
  for (const o of arr) {
    if (o.id === id) return o;
    const found = findItem(id, o.subfunctions || []);
    if (found) return found;
  }
  return null;
}

function findTopLevel(id) {
  for (const o of objectives) {
    if (o.id === id) return o;
    if (containsId(o.subfunctions || [], id)) return o;
  }
  return null;
}

function containsId(list, id) {
  for (const o of list) {
    if (o.id === id) return true;
    if (containsId(o.subfunctions || [], id)) return true;
  }
  return false;
}




function buildThumbMediaHtml(media, size = 400) {
  if (!media || !media.url) {
    return `<div class="media-empty-thumb"><i class="fa-regular fa-image" style="font-size: 1.2rem;"></i><span>Sin archivos</span></div>`;
  }
  if (media.type === "video") {
    const poster = window.cloudinaryVideoPoster(media.url, { width: size });
    return poster
      ? `<img src="${escapeHtml(poster)}" alt="" loading="lazy" decoding="async">`
      : `<video src="${escapeHtml(media.url)}" preload="metadata" muted></video>`;
  }
  return `<img src="${escapeHtml(window.optimizeCloudinaryUrl(media.url, { width: size, height: Math.round(size * 0.72), crop: "fill" }))}" alt="" loading="lazy" decoding="async">`;
}

// ------------- Avisos y Confirmaciones -------------

function openConfirm(title, message, onConfirm) {
  const backdrop = document.getElementById("confirmBackdrop");
  document.getElementById("confirmTitle").textContent = title;
  document.getElementById("confirmMessage").textContent = message;
  backdrop.classList.add("active");

  const acceptBtn = document.getElementById("confirmAcceptBtn");
  const cancelBtn = document.getElementById("confirmCancelBtn");
  const cleanup = () => {
    backdrop.classList.remove("active");
    acceptBtn.onclick = null;
    cancelBtn.onclick = null;
  };
  acceptBtn.onclick = () => { cleanup(); onConfirm(); };
  cancelBtn.onclick = cleanup;
}

// ------------- Observaciones (Supabase) -------------
function obsKey(itemId, mediaUrl) { return `${itemId}::${mediaUrl}`; }

function normalizeObservationList(list) {
  if (!Array.isArray(list)) return [];
  return list.map((n) => ({
    id: n.id || newId(),
    text: n.text || "",
    x: typeof n.x === "number" ? n.x : 0.5,
    y: typeof n.y === "number" ? n.y : 0.5
  }));
}

function getObservationEntry(itemId, mediaUrl) {
  return observationsMap.get(obsKey(itemId, mediaUrl)) || { observations: [], strokes: [] };
}

const loadedObsStrokeItems = new Set();

async function loadObservations() {
  loadedObsStrokeItems.clear();
  try {
    const { data, error } = await sb.from(OBS_TABLE).select("item_id, media_url, observations");
    if (error) throw error;
    observationsMap = new Map();
    (data || []).forEach((row) => {
      observationsMap.set(obsKey(row.item_id, row.media_url), {
        observations: normalizeObservationList(row.observations),
        strokes: []
      });
    });
  } catch (e) {
    console.warn("No se pudieron cargar las Observaciones:", e);
    observationsMap = new Map();
  }
}

async function ensureObservationStrokes(itemId) {
  if (!itemId || loadedObsStrokeItems.has(itemId)) return false;
  loadedObsStrokeItems.add(itemId);
  try {
    const { data, error } = await sb.from(OBS_TABLE).select("media_url, strokes").eq("item_id", itemId);
    if (error) throw error;
    (data || []).forEach((row) => {
      const key = obsKey(itemId, row.media_url);
      const existing = observationsMap.get(key) || { observations: [], strokes: [] };
      existing.strokes = Array.isArray(row.strokes) ? row.strokes : [];
      observationsMap.set(key, existing);
    });
    return true;
  } catch (e) {
    loadedObsStrokeItems.delete(itemId);
    console.warn("No se pudieron cargar los trazos de observaciones:", e);
    return false;
  }
}

function countObservations(item) {
  let total = 0;
  (item.media || []).forEach((m) => {
    total += getObservationEntry(item.id, m.url).observations.length;
  });
  (item.subfunctions || []).forEach((sub) => {
    total += countObservations(sub);
  });
  return total;
}

function getAllFeatureMedia(item) {
  const list = [];
  (item.media || []).forEach((m, idx) => {
    list.push({ item, media: m, mediaIndex: idx, ownerTitle: item.title || "Principal", subId: null });
  });
  (item.subfunctions || []).forEach((sub) => {
    (sub.media || []).forEach((m, idx) => {
      list.push({ item: sub, media: m, mediaIndex: idx, ownerTitle: sub.title || "Subfunción", subId: sub.id });
    });
  });
  return list;
}

function findMediaByUrl(itemId, mediaUrl) {
  const item = findItem(itemId);
  if (!item) return null;
  return (item.media || []).find((m) => m.url === mediaUrl) || null;
}

async function saveObservationEntry(itemId, media, entry) {
  if (!canManageObservations || !media) return false;
  const observations = (entry.observations || []).filter((n) => (n.text || "").trim() !== "");
  const strokes = Array.isArray(entry.strokes) ? entry.strokes : [];
  const key = obsKey(itemId, media.url);
  if (observations.length === 0 && strokes.length === 0) {
    observationsMap.delete(key);
    const { error: delErr } = await sb.from(OBS_TABLE).delete().eq("item_id", itemId).eq("media_url", media.url);
    if (delErr && !/does not exist|schema cache|relation/i.test(delErr.message || "")) {
      console.warn("Error borrando observaciones:", delErr);
      return false;
    }
    return true;
  }
  observationsMap.set(key, { observations, strokes });
  const payload = {
    item_id: itemId,
    media_url: media.url,
    media_type: media.type || "image",
    observations,
    strokes,
    updated_at: (new Date()).toISOString()
  };
  let { error } = await sb.from(OBS_TABLE).upsert(payload, { onConflict: "item_id,media_url" });
  if (error && /no unique|on conflict|constraint/i.test(error.message || "")) {
    const { data: existing } = await sb.from(OBS_TABLE).select("id").eq("item_id", itemId).eq("media_url", media.url).limit(1);
    if (existing && existing.length) {
      ({ error } = await sb.from(OBS_TABLE).update(payload).eq("id", existing[0].id));
    } else {
      ({ error } = await sb.from(OBS_TABLE).insert(payload));
    }
  }
  if (error) {
    console.error("Error guardando observaciones:", error);
    toast("No se pudieron guardar las Observaciones: " + (error.message || "error desconocido"), "err");
    return false;
  }
  return true;
}

async function persistMediaObservations(itemId, media) {
  if (!canManageObservations || !media) return true;
  return saveObservationEntry(itemId, media, {
    observations: media.observations || [],
    strokes: media.observationStrokes || []
  });
}

async function deleteObservationsForMedia(itemId, mediaUrl) {
  if (!canManageObservations) return;
  observationsMap.delete(obsKey(itemId, mediaUrl));
  const { error } = await sb.from(OBS_TABLE).delete().eq("item_id", itemId).eq("media_url", mediaUrl);
  if (error && !/does not exist|schema cache|relation/i.test(error.message || "")) {
    console.warn("Error borrando observaciones del medio:", error);
  }
}

async function deleteObservationsForItem(item) {
  if (!canManageObservations || !item) return;
  for (const m of item.media || []) await deleteObservationsForMedia(item.id, m.url);
  for (const sub of item.subfunctions || []) await deleteObservationsForItem(sub);
}

function updateObservationUI() {
  const btn = document.getElementById("btn-observation");
  if (btn) {
    btn.classList.toggle("visible", canManageObservations);
    btn.classList.toggle("active", canManageObservations && observationMode);
  }
}

// ------------- Datos & Respaldo -------------
const LOCAL_KEY = "mt_avances_backup";
let saveTimer = null;
let lastSaveError = null;
let lastLoadError = null;
const persistTimers = new Map();

function saveLocalBackup() {
  try { localStorage.setItem(LOCAL_KEY, JSON.stringify(objectives)); } catch {}
}

function loadLocalBackup() {
  try {
    const raw = localStorage.getItem(LOCAL_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

async function loadData() {
  try {
    const { data, error } = await sb.from(TABLE).select("*").order("sort_order", { ascending: true }).order("created_at", { ascending: true });
    if (error) throw error;
    lastLoadError = null;
    if (data && data.length > 0) {
      objectives = data.map((row) => normalizeItem({
        id: row.id,
        title: row.title || "",
        description: row.description || "",
        progress: Number(row.progress) || 0,
        media: row.media,
        subfunctions: row.subfunctions
      }));
      saveLocalBackup();
    } else {
      const backup = loadLocalBackup();
      objectives = backup && backup.length ? backup.map(normalizeItem) : JSON.parse(JSON.stringify(DEFAULT_OBJECTIVES));
    }
  } catch (e) {
    console.error("Error cargando avances:", e);
    lastLoadError = e;
    const backup = loadLocalBackup();
    objectives = backup && backup.length ? backup.map(normalizeItem) : JSON.parse(JSON.stringify(DEFAULT_OBJECTIVES));
  }
}

function saveData() {
  if (!isUserAdmin || lastLoadError) return;
  saveLocalBackup();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(persistAll, 250);
}

function saveErrorMessage(err) {
  const msg = err && err.message || "error desconocido";
  if (/row-level security|violates row-level/i.test(msg)) {
    return "No tienes permisos para guardar en 'avances' (RLS). Los cambios quedan guardados en este navegador.";
  }
  return "No se pudo guardar en el servidor: " + msg + ". Los cambios quedan guardados en este navegador.";
}

async function persistAll() {
  if (!isUserAdmin) return true;
  if (lastLoadError) return false;
  saveLocalBackup();
  if (objectives.length === 0) {
    lastSaveError = null;
    return true;
  }
  const now = (new Date()).toISOString();
  const rows = objectives.map((o, i) => ({
    id: o.id,
    title: o.title || "",
    description: o.description || "",
    progress: computeProgress(o),
    media: o.media || [],
    subfunctions: o.subfunctions || [],
    sort_order: i,
    updated_at: now
  }));
  const { error } = await sb.from(TABLE).upsert(rows);
  if (error) {
    lastSaveError = error;
    console.error("Error guardando avances:", error);
    toast(saveErrorMessage(error), "err");
    return false;
  }
  lastSaveError = null;
  return true;
}

function schedulePersistOne(item) {
  if (!isUserAdmin || lastLoadError || !item) return;
  saveLocalBackup();
  clearTimeout(persistTimers.get(item.id));
  persistTimers.set(item.id, setTimeout(() => persistProgress(item), 250));
}

async function persistProgress(item) {
  if (!isUserAdmin || lastLoadError || !item) return;
  saveLocalBackup();
  const { error } = await sb.from(TABLE).update({
    progress: computeProgress(item),
    subfunctions: item.subfunctions || [],
    updated_at: (new Date()).toISOString()
  }).eq("id", item.id);
  if (error) {
    lastSaveError = error;
    console.error("Error guardando avance:", error);
    toast(saveErrorMessage(error), "err");
  } else {
    lastSaveError = null;
  }
}

async function persistOne(item) {
  if (!isUserAdmin || lastLoadError) return;
  saveLocalBackup();
  const index = objectives.findIndex((o) => o.id === item.id);
  const { error } = await sb.from(TABLE).upsert({
    id: item.id,
    title: item.title || "",
    description: item.description || "",
    progress: computeProgress(item),
    media: item.media || [],
    subfunctions: item.subfunctions || [],
    sort_order: index < 0 ? 0 : index,
    updated_at: (new Date()).toISOString()
  });
  if (error) {
    console.error("Error guardando avance:", error);
    toast(saveErrorMessage(error), "err");
  }
}

async function deleteRowFromDb(id) {
  if (!isUserAdmin) return;
  const { error } = await sb.from(TABLE).delete().eq("id", id);
  if (error && !/does not exist|schema cache/i.test(error.message || "")) {
    console.warn("Error borrando registro:", error);
  }
}

// ------------- Autenticación -------------
function redirectToIndex() { window.location.replace("index.html"); }

window.verifyAdminAuth = async function verifyAdminAuthentication() {
  try {
    let userId = null;
    if (sb && sb.auth) {
      const { data: data2 } = await sb.auth.getSession();
      if (data2 && data2.session && data2.session.user) userId = data2.session.user.id;
    }
    if (!userId) { redirectToIndex(); return; }
    const { data, error } = await sb.from("profiles").select("role").eq("id", userId);
    const profile = data && data.length > 0 ? data[0] : null;
    if (error || !profile) { redirectToIndex(); return; }
    const role = (profile.role || "").trim().toUpperCase();
    if (role === "OWNER") { redirectToIndex(); return; }

    document.body.classList.remove("auth-pending");
    currentUserRole = role;
    canManageObservations = ["ADMIN", "SUPERADMIN", "DEVELOPER"].includes(role);
    if (canManageObservations) await loadObservations();

    const privilegedRoles = ["ADMIN", "DEVELOPER", "CS", "ADMINCS", "SUPERADMIN"];
    if (privilegedRoles.includes(role)) enableAdminUI();
    else disableAdminUI();
  } catch (err) {
    console.error("Error en verificación de administrador:", err);
    redirectToIndex();
  }
};

function enableAdminUI() {
  isUserAdmin = true;
  document.body.classList.add("is-admin-user");
  updateObservationUI();
  if (lastLoadError) {
    const msg = lastLoadError.message || "";
    toast("Aviso: no se pudo leer la tabla 'avances'. " + msg, "err");
  }
  renderList();
}

function disableAdminUI() {
  isUserAdmin = false;
  currentUserRole = null;
  canManageObservations = false;
  observationMode = false;
  isEditingActive = false;
  editingId = null;
  document.body.classList.remove("is-admin-user", "is-admin-editing");
  updateObservationUI();
  renderList();
}

function toggleEditMode(forceState) {
  if (!isUserAdmin) return;
  const nextState = typeof forceState === "boolean" ? forceState : !isEditingActive;
  if (nextState && lastLoadError) {
    toast("Modo solo lectura: falló la carga del servidor. Recarga la página para reintentar.", "err");
    return;
  }
  isEditingActive = nextState;
  const btnToggle = document.getElementById("btn-toggle-admin");
  const icon = document.getElementById("icon-admin-status");
  const text = document.getElementById("text-admin-status");
  if (isEditingActive) {
    document.body.classList.add("is-admin-editing");
    btnToggle.classList.add("active");
    icon.className = "fa-solid fa-lock-open";
    text.textContent = "Salir de edición";
  } else {
    document.body.classList.remove("is-admin-editing");
    btnToggle.classList.remove("active");
    icon.className = "fa-solid fa-lock";
    text.textContent = "Modo edición";
    editingId = null;
  }
  renderList();
}

// ------------- Renderizado de tarjetas (Interfaz Gemini) -------------
function renderList() {
  const container = document.getElementById("objectives-list");
  container.innerHTML = "";
  const countLabel = document.getElementById("featuresCountLabel");
  if (countLabel) countLabel.textContent = `${objectives.length} ${objectives.length === 1 ? "función" : "funciones"}`;

  if (objectives.length === 0) {
    container.innerHTML = `
      <div class="empty-state">
        <div style="font-size: 2.2rem; color: #94a3b8; margin-bottom: 0.75rem;"><i class="fa-regular fa-folder-open"></i></div>
        <h3 class="font-display" style="font-size: 1.2rem; margin-bottom: 0.35rem;">No hay funciones registradas</h3>
        <p style="color: var(--text-muted); font-size: 0.9rem; margin-bottom: 1.25rem;">Comienza agregando la primera funcionalidad del producto Menutech.</p>
        ${isUserAdmin && isEditingActive ? `<button type="button" class="btn-primary" id="empty-add-btn"><i class="fa-solid fa-plus"></i> Agregar Función</button>` : ""}
      </div>
    `;
    const emptyAddBtn = document.getElementById("empty-add-btn");
    if (emptyAddBtn) emptyAddBtn.addEventListener("click", () => window.openNewFeatureEditor());
    return;
  }

  objectives.forEach((feat, index) => {
    const pct = computeProgress(feat);
    const tier = getProgressTier(pct);
    const subs = Array.isArray(feat.subfunctions) ? feat.subfunctions : [];
    const hasSubs = subs.length > 0;
    const isOpen = collapsedIds.has(feat.id); // collapsedIds = ids con subfunciones desplegadas (por defecto todas cerradas)
    const mediaList = Array.isArray(feat.media) ? feat.media : [];
    const primary = mediaList[0] || null;
    const obsCount = canManageObservations ? countObservations(feat) : 0;
    const subWord = subs.length === 1 ? "subfunción" : "subfunciones";

    const card = document.createElement("article");
    card.className = "feature-card";
    card.style.animationDelay = `${Math.min(index, 10) * 35}ms`;
    card.dataset.id = feat.id;
    card.setAttribute("tabindex", "0");
    card.setAttribute("role", "button");
    card.setAttribute("aria-label", `Abrir detalle de ${feat.title}`);

    card.innerHTML = `
      <div class="feature-main">
        <div class="drag-handle" data-drag-handle="feature" title="Arrastra para reordenar">
          <i class="fa-solid fa-grip-vertical"></i>
        </div>

        <div class="media-thumb ${tier.is100 ? "is-100" : ""}" title="Ver detalle y archivos">
          ${primary ? `
            ${buildThumbMediaHtml(primary, 400)}
            <div class="media-thumb-overlay">
              <div class="media-play-badge">
                <i class="fa-solid ${primary.type === "video" ? "fa-play" : "fa-expand"}"></i>
              </div>
            </div>
            ${mediaList.length > 1 ? `<span class="media-count-pill"><i class="fa-regular fa-images"></i> ${mediaList.length}</span>` : ""}
          ` : buildThumbMediaHtml(null)}
        </div>

        <div class="feature-info">
          <div class="feature-title-row">
            <h2 class="feature-title">${escapeHtml(feat.title)}</h2>
          </div>
          <p class="feature-desc">${escapeHtml(feat.description || "Sin descripción detallada.")}</p>

          <div class="feature-meta-actions">
            ${hasSubs ? `
              <button type="button" class="btn-sub-toggle ${isOpen ? "expanded" : ""}" data-action="toggle-subs" data-id="${escapeHtml(feat.id)}">
                <i class="fa-solid fa-chevron-down chevron"></i>
                <span>${subs.length} ${subWord}</span>
              </button>
            ` : ""}

            ${mediaList.length > 0 ? `
              <span class="pill-flow"><i class="fa-regular fa-images"></i> ${mediaList.length} ${mediaList.length === 1 ? "pantalla" : "pantallas"} en flujo</span>
            ` : ""}

            ${canManageObservations ? `
              <button type="button" class="btn-obs" data-action="open-obs" data-id="${escapeHtml(feat.id)}">
                <i class="fa-solid fa-comments"></i>
                <span>Observaciones</span>
                <span class="obs-badge-count" id="obs-badge-${escapeHtml(feat.id)}">${obsCount}</span>
              </button>
            ` : ""}
          </div>
        </div>

        <div class="feature-right">
          <div class="progress-header">
            ${hasSubs ? `<span class="avg-label">Promedio de ${subs.length} ${subWord}</span>` : ""}
            <span class="progress-pill ${tier.cls}" id="pill-${escapeHtml(feat.id)}">${pct}%</span>
          </div>

          <div class="progress-track">
            <div class="progress-fill" id="bar-${escapeHtml(feat.id)}" style="width: ${pct}%; background-color: ${tier.color};"></div>
          </div>

          ${!hasSubs ? `
            <input type="range" min="0" max="100" value="${pct}" class="progress-slider"
              aria-label="Porcentaje de avance de ${escapeHtml(feat.title)}"
              data-action="slide-progress" data-id="${escapeHtml(feat.id)}">
          ` : ""}

          <div class="card-edit-actions">
            <button type="button" class="btn-icon-sm accent" data-action="add-sub" data-id="${escapeHtml(feat.id)}">
              <i class="fa-solid fa-plus"></i> Subfunción
            </button>
            <button type="button" class="btn-icon-sm" data-action="edit-feat" data-id="${escapeHtml(feat.id)}" title="Editar función">
              <i class="fa-solid fa-pen"></i>
            </button>
            <button type="button" class="btn-icon-sm danger" data-action="delete-feat" data-id="${escapeHtml(feat.id)}" title="Eliminar función">
              <i class="fa-solid fa-trash"></i>
            </button>
          </div>
        </div>
      </div>

      ${hasSubs ? `
        <div class="subfunctions-drawer ${isOpen ? "open" : ""}" data-parent-id="${escapeHtml(feat.id)}">
          <div class="subfunctions-list" data-parent-id="${escapeHtml(feat.id)}">
            ${subs.map((sub) => {
              const subPct = computeProgress(sub);
              const subTier = getProgressTier(subPct);
              const subPrimary = (sub.media && sub.media[0]) || null;
              return `
                <div class="subfunction-item" data-id="${escapeHtml(sub.id)}" data-action="open-sub-detail" data-parent="${escapeHtml(feat.id)}" data-sub="${escapeHtml(sub.id)}">
                  <div class="subfunction-left">
                    <div class="drag-handle" data-drag-handle="sub" title="Arrastra para reordenar subfunción">
                      <i class="fa-solid fa-grip-vertical"></i>
                    </div>
                    <div class="sub-thumb-mini" title="Abrir detalle de subfunción">
                      ${subPrimary
                        ? buildThumbMediaHtml(subPrimary, 200)
                        : `<div style="color:#64748b;font-size:0.75rem;"><i class="fa-regular fa-image"></i></div>`
                      }
                    </div>
                    <div style="min-width: 0; flex: 1;">
                      <div style="font-weight: 600; font-size: 0.92rem; color: var(--navy-900);">${escapeHtml(sub.title)}</div>
                      <div style="font-size: 0.8rem; color: var(--text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 420px;">${escapeHtml(sub.description || "Sin descripción.")}</div>
                    </div>
                  </div>

                  <div class="subfunction-right">
                    <input type="range" min="0" max="100" value="${subPct}" class="progress-slider" style="width: 115px;"
                      aria-label="Porcentaje de ${escapeHtml(sub.title)}"
                      data-action="slide-sub" data-parent="${escapeHtml(feat.id)}" data-sub="${escapeHtml(sub.id)}">
                    <span class="progress-pill ${subTier.cls}" id="pill-${escapeHtml(sub.id)}" style="font-size: 0.82rem; padding: 0.18rem 0.6rem;">${subPct}%</span>
                    <div class="sub-edit-controls">
                      <button type="button" class="btn-icon-sm" data-action="edit-sub" data-parent="${escapeHtml(feat.id)}" data-sub="${escapeHtml(sub.id)}" title="Editar subfunción">
                        <i class="fa-solid fa-pen"></i>
                      </button>
                      <button type="button" class="btn-icon-sm danger" data-action="delete-sub" data-parent="${escapeHtml(feat.id)}" data-sub="${escapeHtml(sub.id)}" title="Eliminar subfunción">
                        <i class="fa-solid fa-trash"></i>
                      </button>
                    </div>
                  </div>
                </div>
              `;
            }).join("")}
          </div>
        </div>
      ` : ""}
    `;

    container.appendChild(card);
  });

  attachDragHandlers();
}

function updateProgressVisuals(item) {
  const pct = computeProgress(item);
  const tier = getProgressTier(pct);
  const pill = document.getElementById(`pill-${item.id}`);
  const bar = document.getElementById(`bar-${item.id}`);
  if (pill) {
    pill.textContent = `${pct}%`;
    pill.className = `progress-pill ${tier.cls}`;
    if (pill.closest(".subfunction-item")) {
      pill.style.fontSize = "0.82rem";
      pill.style.padding = "0.18rem 0.6rem";
    }
  }
  if (bar) {
    bar.style.width = `${pct}%`;
    bar.style.backgroundColor = tier.color;
  }
}

function refreshCardObsBadge(topId) {
  const top = findItem(topId);
  if (!top) return;
  const badge = document.getElementById(`obs-badge-${top.id}`);
  if (badge) badge.textContent = countObservations(top);
}

// ------------- Reordenar (Drag & Drop funciones y subfunciones) -------------
function attachDragHandlers() {
  setupSortableGroup(
    document.getElementById("objectives-list"),
    ":scope > .feature-card",
    '[data-drag-handle="feature"]',
    () => objectives
  );
  document.querySelectorAll(".subfunctions-list").forEach((listEl) => {
    const parentId = listEl.dataset.parentId;
    setupSortableGroup(
      listEl,
      ":scope > .subfunction-item",
      '[data-drag-handle="sub"]',
      () => {
        const p = findItem(parentId);
        return p ? p.subfunctions : null;
      }
    );
  });
}

function setupSortableGroup(container, itemSelector, handleSelector, getArray) {
  if (!container) return;
  let draggingEl = null;
  const items = Array.from(container.querySelectorAll(itemSelector));

  items.forEach((row) => {
    const handle = row.querySelector(handleSelector);
    if (!handle) return;

    handle.addEventListener("mousedown", () => {
      if (isUserAdmin && isEditingActive) row.setAttribute("draggable", "true");
    });
    handle.addEventListener("mouseup", () => {
      row.removeAttribute("draggable");
    });

    row.addEventListener("dragstart", (e) => {
      if (!isUserAdmin || !isEditingActive || row.getAttribute("draggable") !== "true") {
        e.preventDefault();
        return;
      }
      e.stopPropagation();
      draggingEl = row;
      row.classList.add("dragging");
      e.dataTransfer.effectAllowed = "move";
      try { e.dataTransfer.setData("text/plain", row.dataset.id); } catch {}
    });

    row.addEventListener("dragend", (e) => {
      e.stopPropagation();
      row.removeAttribute("draggable");
      row.classList.remove("dragging");
      items.forEach((r) => r.classList.remove("drop-target"));
      if (draggingEl) {
        commitOrder();
        draggingEl = null;
      }
    });

    row.addEventListener("dragover", (e) => {
      if (!draggingEl || draggingEl === row || draggingEl.parentElement !== container) return;
      e.preventDefault();
      e.stopPropagation();
      const rect = row.getBoundingClientRect();
      const after = e.clientY - rect.top > rect.height / 2;
      items.forEach((r) => r.classList.remove("drop-target"));
      row.classList.add("drop-target");
      if (after) container.insertBefore(draggingEl, row.nextSibling);
      else container.insertBefore(draggingEl, row);
    });

    row.addEventListener("drop", (e) => {
      if (!draggingEl || draggingEl.parentElement !== container) return;
      e.preventDefault();
      e.stopPropagation();
      items.forEach((r) => r.classList.remove("drop-target"));
      commitOrder();
      draggingEl = null;
    });
  });

  function commitOrder() {
    const arr = getArray();
    if (!arr) return;
    const ids = Array.from(container.querySelectorAll(itemSelector)).map((r) => r.dataset.id);
    const reordered = ids.map((id) => arr.find((o) => o.id === id)).filter(Boolean);
    if (reordered.length === arr.length) {
      arr.splice(0, arr.length, ...reordered);
      saveData();
      toast("Orden actualizado", "", "fa-arrows-up-down");
    }
  }
}

// ------------- Panel lateral de Observaciones -------------
const obsBackdrop = document.getElementById("obsBackdrop");
const obsListBody = document.getElementById("obsListBody");
const obsFooter = document.getElementById("obsFooter");
const newObsFileSelect = document.getElementById("newObsFileSelect");

function openObservationsPanel(featureId, specificMediaUrl = null) {
  if (!canManageObservations) return;
  const feat = findItem(featureId);
  if (!feat) return;

  activeObsFeatureId = featureId;
  const allFiles = getAllFeatureMedia(feat);

  document.getElementById("obsPanelTitle").textContent = `Observaciones · ${feat.title}`;
  obsFooter.classList.toggle("hidden", allFiles.length === 0);

  newObsFileSelect.innerHTML = allFiles.map((entry) => {
    const val = `${entry.item.id}::${entry.media.url}`;
    const isSel = specificMediaUrl ? entry.media.url === specificMediaUrl : false;
    return `<option value="${escapeHtml(val)}" ${isSel ? "selected" : ""}>${escapeHtml(mediaDisplayName(entry.media, entry.mediaIndex))} (${escapeHtml(entry.ownerTitle)})</option>`;
  }).join("");

  renderObservationsPanelList(feat, allFiles);
  obsBackdrop.classList.remove("hidden");
  ensureObservationStrokes(featureId).then((loaded) => {
    if (loaded && activeObsFeatureId === featureId) {
      renderObservationsPanelList(feat, getAllFeatureMedia(feat));
    }
  });
}

function closeObservationsPanel() {
  activeObsFeatureId = null;
  obsBackdrop.classList.add("hidden");
}

function renderObservationsPanelList(feat, allFiles) {
  const collected = [];
  allFiles.forEach((entry) => {
    const obsEntry = getObservationEntry(entry.item.id, entry.media.url);
    (obsEntry.observations || []).forEach((obs) => {
      collected.push({ obs, entry });
    });
  });

  document.getElementById("obsPanelSubtitle").textContent = `${collected.length} ${collected.length === 1 ? "observación" : "observaciones"} registradas`;

  if (collected.length === 0) {
    obsListBody.innerHTML = `
      <div style="text-align:center; padding: 3rem 1rem; color: var(--text-muted);">
        <i class="fa-regular fa-comment-dots" style="font-size: 2rem; color: var(--obs-wine); opacity: 0.45; margin-bottom: 0.5rem;"></i>
        <p style="font-weight: 600;">Sin observaciones todavía</p>
        <p style="font-size: 0.84rem;">${allFiles.length ? "Añade una observación vinculada a un archivo desde la parte inferior." : "Agrega imágenes o videos a esta función para vincular observaciones."}</p>
      </div>
    `;
    return;
  }

  obsListBody.innerHTML = collected.map(({ obs, entry }) => `
    <article class="obs-item" data-obs-id="${escapeHtml(obs.id)}" data-item-id="${escapeHtml(entry.item.id)}" data-media-url="${escapeHtml(entry.media.url)}">
      <div class="obs-item-top">
        <div class="obs-item-thumb" title="Abrir archivo en el detalle" data-jump-item="${escapeHtml(entry.item.id)}" data-jump-sub="${escapeHtml(entry.subId || "")}" data-jump-idx="${entry.mediaIndex}">
          ${buildThumbMediaHtml(entry.media, 200)}
        </div>
        <div class="obs-item-meta">
          <div class="obs-file-tag">
            <i class="fa-regular fa-file-image"></i>
            <span>${escapeHtml(mediaDisplayName(entry.media, entry.mediaIndex))} · ${escapeHtml(entry.ownerTitle)}</span>
          </div>
          <textarea class="obs-textarea-edit" rows="2" data-edit-obs="${escapeHtml(obs.id)}">${escapeHtml(obs.text)}</textarea>
        </div>
        <button type="button" class="btn-icon-sm danger" style="border:none; padding: 0.35rem;" title="Eliminar observación" data-del-obs="${escapeHtml(obs.id)}">
          <i class="fa-solid fa-trash"></i>
        </button>
      </div>
    </article>
  `).join("");

  obsListBody.querySelectorAll("[data-edit-obs]").forEach((textarea) => {
    textarea.addEventListener("change", async () => {
      const article = textarea.closest(".obs-item");
      const itemId = article.dataset.itemId;
      const mediaUrl = article.dataset.mediaUrl;
      const obsId = textarea.dataset.editObs;
      const media = findMediaByUrl(itemId, mediaUrl);
      if (!media) return;
      const entry = getObservationEntry(itemId, mediaUrl);
      const target = entry.observations.find((o) => o.id === obsId);
      const nextText = textarea.value.trim();
      if (!target || !nextText || target.text === nextText) return;
      target.text = nextText;
      if (await saveObservationEntry(itemId, media, entry)) {
        toast("Observación actualizada", "ok");
        if (detailState.isOpen) renderDetailModal();
      }
    });
  });

  obsListBody.querySelectorAll("[data-del-obs]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const article = btn.closest(".obs-item");
      const itemId = article.dataset.itemId;
      const mediaUrl = article.dataset.mediaUrl;
      const obsId = btn.dataset.delObs;
      const media = findMediaByUrl(itemId, mediaUrl);
      if (!media) return;
      openConfirm("Eliminar observación", "¿Seguro que deseas eliminar esta observación?", async () => {
        const entry = getObservationEntry(itemId, mediaUrl);
        entry.observations = entry.observations.filter((o) => o.id !== obsId);
        if (await saveObservationEntry(itemId, media, entry)) {
          const currentFeat = findItem(activeObsFeatureId);
          if (currentFeat) renderObservationsPanelList(currentFeat, getAllFeatureMedia(currentFeat));
          refreshCardObsBadge(activeObsFeatureId);
          if (detailState.isOpen) renderDetailModal();
          toast("Observación eliminada", "", "fa-trash");
        }
      });
    });
  });

  obsListBody.querySelectorAll("[data-jump-item]").forEach((thumb) => {
    thumb.addEventListener("click", () => {
      const featId = activeObsFeatureId;
      const subId = thumb.dataset.jumpSub || null;
      const idx = Number(thumb.dataset.jumpIdx) || 0;
      closeObservationsPanel();
      if (featId) openDetailModal(featId, subId, idx, "observations");
    });
  });
}

// ------------- Modal de Detalle (Visor unificado + Trazos + Notas/Observaciones flotantes) -------------
const detailBackdrop = document.getElementById("detailBackdrop");
const detailModalBox = document.getElementById("detailModalBox");

function openDetailModal(featureId, subfunctionId = null, fileIndex = 0, initialTab = "structure") {
  const feat = findItem(featureId);
  if (!feat) return;
  const safeTab = initialTab === "observations" && !canManageObservations ? "structure" : initialTab;
  detailState.isOpen = true;
  detailState.featureId = featureId;
  detailState.subfunctionId = subfunctionId;
  detailState.fileIndex = fileIndex;
  detailState.mainFileIndex = 0;
  detailState.flowKey = null;
  detailState.activeTab = safeTab;
  detailState.zoom = 1;
  detailState.pan = { x: 0, y: 0 };

  detailBackdrop.classList.remove("hidden", "closing");
  renderDetailModal();
  const targetObsId = subfunctionId || featureId;
  ensureObservationStrokes(targetObsId).then((loaded) => {
    if (loaded && detailState.isOpen && detailState.featureId === featureId) {
      renderDetailModal();
    }
  });
}

function resetDetailTransform() {
  detailState.zoom = 1;
  detailState.pan = { x: 0, y: 0 };
}

function applyDetailZoom() {
  if (detailStageMediaEl) {
    detailStageMediaEl.style.transform = `translate(${detailState.pan.x}px, ${detailState.pan.y}px) scale(${detailState.zoom})`;
  }
  if (detailZoomLabelEl) {
    detailZoomLabelEl.textContent = Math.round(detailState.zoom * 100) + "%";
  }
}

function setDetailZoom(nextZoom) {
  detailState.zoom = Math.max(0.4, Math.min(4, +Number(nextZoom).toFixed(2)));
  applyDetailZoom();
}

function closeDetailModal() {
  if (!detailState.isOpen) return;
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  detailModalBox.querySelectorAll("video").forEach((v) => v.pause());
  detailPanning = false;
  detailBackdrop.classList.add("closing");
  setTimeout(() => {
    detailState.isOpen = false;
    detailStageMediaEl = null;
    detailZoomLabelEl = null;
    detailBackdrop.classList.add("hidden");
    detailBackdrop.classList.remove("closing");
  }, 170);
}

function getViewerMediaBox(mediaEl) {
  return {
    left: mediaEl.offsetLeft,
    top: mediaEl.offsetTop,
    width: mediaEl.offsetWidth,
    height: mediaEl.offsetHeight
  };
}

function layoutViewerNoteLayer(mediaEl, layer, notes) {
  const box = getViewerMediaBox(mediaEl);
  if (!box.width || !box.height) return false;
  layer.style.left = box.left + "px";
  layer.style.top = box.top + "px";
  layer.style.width = box.width + "px";
  layer.style.height = box.height + "px";
  layer.style.setProperty("--note-scale", box.width / NOTE_REFERENCE_WIDTH);
  notes.forEach((n, i) => {
    const el = layer.querySelector(`[data-note="${i}"]`);
    if (!el) return;
    el.style.left = n.x * box.width + "px";
    el.style.top = n.y * box.height + "px";
  });
  return true;
}

function positionViewerNotes(mediaEl, layer, notes) {
  let tries = 0;
  const place = () => {
    if (!layoutViewerNoteLayer(mediaEl, layer, notes)) {
      if (++tries <= 120) requestAnimationFrame(place);
      return;
    }
    notes.forEach((n, i) => {
      let box = layer.querySelector(`[data-note="${i}"]`);
      if (!box) {
        box = document.createElement("div");
        box.className = "viewer-note-box";
        box.dataset.note = i;
        box.innerHTML = `<div class="viewer-note-bar"><span class="viewer-note-grip" title="Nota">⠿</span></div><div class="viewer-note-text"></div>`;
        layer.appendChild(box);
      }
      box.querySelector(".viewer-note-text").textContent = n.text || "";
    });
    layoutViewerNoteLayer(mediaEl, layer, notes);
  };
  if (mediaEl.tagName === "VIDEO") {
    if (mediaEl.readyState >= 1) place();
    mediaEl.addEventListener("loadedmetadata", place);
  } else {
    if (mediaEl.complete) place();
  }
  mediaEl.addEventListener("load", place);
}

function sizeViewerCanvas(canvas, mediaEl, strokes) {
  const box = getViewerMediaBox(mediaEl);
  if (!box.width || !box.height) return false;
  canvas.style.left = box.left + "px";
  canvas.style.top = box.top + "px";
  canvas.style.width = box.width + "px";
  canvas.style.height = box.height + "px";
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(box.width * dpr);
  canvas.height = Math.round(box.height * dpr);
  drawStrokesOn(canvas, strokes);
  return true;
}

function attachViewerStrokes(img, canvas, strokes) {
  let tries = 0;
  const draw = () => {
    if (!sizeViewerCanvas(canvas, img, strokes) && tries < 120) {
      tries++;
      requestAnimationFrame(draw);
    }
  };
  if (img.complete) draw();
  else img.addEventListener("load", draw);
}

function layoutDetailOverlays() {
  const wrap = document.querySelector("#detailStage .detail-stage-media");
  if (!wrap) return;
  const mediaEl = wrap.querySelector("img, video");
  if (!mediaEl) return;
  const feat = findItem(detailState.featureId);
  if (!feat) return;
  const activeSub = detailState.subfunctionId ? (feat.subfunctions || []).find((s) => s.id === detailState.subfunctionId) : null;
  const currentEntity = activeSub || feat;
  const m = (currentEntity.media || [])[detailState.fileIndex];
  if (!m) return;

  const obsEntry = canManageObservations ? getObservationEntry(currentEntity.id, m.url) : { observations: [], strokes: [] };
  wrap.querySelectorAll(".viewer-notes-layer").forEach((layer) => {
    const notes = layer.dataset.noteKind === "obs" ? obsEntry.observations : (m.notes || []);
    layoutViewerNoteLayer(mediaEl, layer, notes);
  });
  const canvas = wrap.querySelector("canvas");
  if (canvas) {
    const allStrokes = (m.strokes || []).concat(canManageObservations ? (obsEntry.strokes || []) : []);
    if (allStrokes.length) sizeViewerCanvas(canvas, mediaEl, allStrokes);
  }
}

// ------------- Diagrama de flujo del modal de detalle -------------
// Cada archivo (imagen/video) de la función es un paso de la línea vertical principal.
// Las subfunciones se muestran como carpetas a los lados; al entrar, el diagrama pasa a
// mostrar los archivos de esa subfunción. No se guarda ni inventa ningún dato nuevo.
function flowNodeTitle(m, idx) {
  const note = (m.notes || []).find((n) => (n.text || "").trim());
  if (note) {
    const t = note.text.trim().replace(/\s+/g, " ");
    return t.length > 60 ? t.slice(0, 59) + "…" : t;
  }
  return `${m.type === "video" ? "Video" : "Pantalla"} ${idx + 1}`;
}

// Subfunción ligada al archivo activo (la primera que apunte a esa imagen).
function getContextualDetailSub(feat, fileIndex) {
  const file = (feat.media || [])[fileIndex];
  if (!file) return null;
  return (feat.subfunctions || []).find((s) => s.parentMediaUrl === file.url) || null;
}

function mediaCountLabel(files) {
  const n = files.length;
  if (n === 0) return "Sin archivos";
  const allImg = files.every((m) => m.type !== "video");
  return `${n} ${allImg ? (n === 1 ? "imagen" : "imágenes") : (n === 1 ? "archivo" : "archivos")}`;
}

function treeRootHtml(feat, isActive) {
  const files = feat.media || [];
  return `
    <button type="button" class="flow-node tree-root-node${isActive ? " is-active" : ""}"
      data-select-principal="1" data-active-node="${isActive ? "true" : "false"}"
      ${isActive ? 'aria-current="true"' : ""} title="Ver imágenes de ${escapeHtml(feat.title || "la función")}">
      <span class="flow-node-tag">Función principal</span>
      <div class="flow-node-thumb">${buildThumbMediaHtml(files[0] || null, 300)}</div>
      <p class="flow-node-title">${escapeHtml(feat.title || "Sin título")}</p>
      <p class="tree-meta"><span>${mediaCountLabel(files)}</span><span class="tree-pct">${computeProgress(feat)}%</span></p>
    </button>`;
}

function treeSubHtml(sub, order, isActive) {
  const files = sub.media || [];
  return `
      <button type="button" class="flow-folder${isActive ? " is-active" : ""}" data-select-sub="${escapeHtml(sub.id)}"
        data-active-node="${isActive ? "true" : "false"}" ${isActive ? 'aria-current="true"' : ""}
        title="Ver imágenes de ${escapeHtml(sub.title || "la subfunción")}">
        <span class="flow-folder-tag"><i class="fa-solid fa-folder"></i> Sub ${order + 1}</span>
        <div class="flow-node-thumb">${buildThumbMediaHtml(files[0] || null, 200)}</div>
        <p class="flow-folder-title">${escapeHtml(sub.title || "Sin título")}</p>
        <p class="flow-folder-meta">
          <span>${mediaCountLabel(files)}</span>
          <span class="flow-folder-pct">${computeProgress(sub)}%</span>
        </p>
      </button>`;
}

// Secuencia vertical: función principal arriba y, hacia abajo, una subfunción tras otra en una sola línea.
function buildTreeHtml(feat, activeSubId) {
  const subs = feat.subfunctions || [];
  let html = `<div class="tree-root">${treeRootHtml(feat, !activeSubId)}</div>`;
  if (subs.length === 0) return html + `<p class="tree-empty">Esta función no tiene subfunciones.</p>`;
  subs.forEach((sub, i) => {
    html += `<div class="tree-stem" aria-hidden="true"><div class="flow-link-line"></div></div>`;
    html += `<div class="tree-seq-item">${treeSubHtml(sub, i, sub.id === activeSubId)}</div>`;
  });
  return html;
}

function centerActiveFlowNode() {
  requestAnimationFrame(() => {
    const scrollEl = document.getElementById("detailStructurePane");
    const flowEl = document.getElementById("detailFlow");
    if (!scrollEl || !flowEl || !scrollEl.clientHeight) return;
    const active = flowEl.querySelector('[data-active-node="true"]');
    if (!active) return;
    const cRect = scrollEl.getBoundingClientRect();
    const aRect = active.getBoundingClientRect();
    const centerY = aRect.top - cRect.top + scrollEl.scrollTop + aRect.height / 2;
    const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    scrollEl.scrollTo({ top: Math.max(0, centerY - scrollEl.clientHeight / 2), behavior: reduce ? "auto" : "smooth" });
  });
}

function renderDetailFlow(feat, activeSub, files) {
  const scrollEl = document.getElementById("detailStructurePane");
  const flowEl = document.getElementById("detailFlow");
  const key = `${feat.id}|${activeSub ? activeSub.id : "main"}`;
  const sameKey = detailState.flowKey === key;
  const keepScroll = sameKey ? scrollEl.scrollTop : 0;

  const subs = feat.subfunctions || [];
  document.getElementById("detailDiagramTitle").textContent = "Mapa de la función";
  document.getElementById("detailDiagramSubtitle").textContent = activeSub
    ? `Viendo: ${activeSub.title || "Subfunción"}`
    : "Función principal · Subfunciones";
  document.getElementById("detailDiagramDot").classList.toggle("is-sub", !!activeSub);
  document.getElementById("detailDiagramBackBtn").classList.add("hidden");
  document.getElementById("detailDiagramStats").textContent = `${subs.length} ${subs.length === 1 ? "subfunción" : "subfunciones"}`;
  flowEl.innerHTML = `<div class="tree">${buildTreeHtml(feat, activeSub ? activeSub.id : null)}</div>`;

  scrollEl.scrollTop = keepScroll;
  detailState.flowKey = key;
  if (!sameKey) centerActiveFlowNode();
}

function detailBackToMain() {
  detailState.subfunctionId = null;
  detailState.fileIndex = 0;
  resetDetailTransform();
  renderDetailModal();
}

function renderDetailModal() {
  const feat = findItem(detailState.featureId);
  if (!feat) return;
  if (!canManageObservations && detailState.activeTab === "observations") detailState.activeTab = "structure";

  const activeSub = detailState.subfunctionId
    ? (feat.subfunctions || []).find((s) => s.id === detailState.subfunctionId)
    : null;
  const currentEntity = activeSub || feat;
  const files = currentEntity.media || [];
  if (detailState.fileIndex >= files.length) detailState.fileIndex = 0;
  const currentFile = files[detailState.fileIndex] || null;

  // Tarjeta superior: título, tipo, descripción, avance y acciones
  document.getElementById("detailModalTitle").textContent = currentEntity.title || "Sin título";
  document.getElementById("detailModalDesc").textContent = currentEntity.description || "Sin descripción detallada.";
  const kindPill = document.getElementById("detailKindPill");
  kindPill.textContent = activeSub ? `Subfunción de ${feat.title || "la función"}` : "Función principal";
  kindPill.classList.toggle("is-sub", !!activeSub);

  const pct = computeProgress(currentEntity);
  const tier = getProgressTier(pct);
  const bar = document.getElementById("detailProgressBar");
  const pill = document.getElementById("detailProgressPill");
  const avgLabel = document.getElementById("detailAvgLabel");
  bar.style.width = `${pct}%`;
  bar.style.backgroundColor = tier.color;
  pill.textContent = `${pct}%`;
  pill.className = `progress-pill ${tier.cls}`;

  if (!activeSub && feat.subfunctions && feat.subfunctions.length > 0) {
    const sw = feat.subfunctions.length === 1 ? "subfunción" : "subfunciones";
    avgLabel.textContent = `Promedio de ${feat.subfunctions.length} ${sw}`;
    avgLabel.classList.remove("hidden");
  } else {
    avgLabel.classList.add("hidden");
  }

  document.getElementById("detailStepCounter").textContent = files.length === 0
    ? "Sin archivos"
    : activeSub
      ? `${activeSub.title || "Subfunción"} · Imagen ${detailState.fileIndex + 1} de ${files.length}`
      : `Imagen ${detailState.fileIndex + 1} de ${files.length}`;

  // Anterior / Siguiente paso: recorren la secuencia función principal -> subfunción 1 -> 2 -> ...
  const seqSubs = feat.subfunctions || [];
  const seqPos = activeSub ? seqSubs.findIndex((x) => x.id === activeSub.id) + 1 : 0;
  document.getElementById("detailPrevBtn").classList.toggle("hidden", seqSubs.length === 0 || seqPos === 0);
  document.getElementById("detailNextBtn").classList.toggle("hidden", seqSubs.length === 0 || seqPos >= seqSubs.length);

  const toggleSubBtn = document.getElementById("detailToggleSubBtn");
  toggleSubBtn.classList.toggle("hidden", !activeSub);
  document.getElementById("detailToggleSubLabel").textContent = "Volver a función principal";

  // Pestañas (Observaciones solo para los roles con permiso)
  const tabsBar = document.getElementById("detailTabsBar");
  const tabStructureBtn = document.getElementById("tabStructureBtn");
  const tabObsBtn = document.getElementById("tabObsBtn");
  const structurePane = document.getElementById("detailStructurePane");
  const obsPane = document.getElementById("detailObsPane");

  tabsBar.classList.toggle("hidden", !canManageObservations);
  tabObsBtn.classList.toggle("hidden", !canManageObservations);

  const obsEntry = currentFile && canManageObservations
    ? getObservationEntry(currentEntity.id, currentFile.url)
    : { observations: [], strokes: [] };
  document.getElementById("detailTabObsCount").textContent = obsEntry.observations.length;

  const isObsTab = detailState.activeTab === "observations" && canManageObservations;
  tabStructureBtn.classList.toggle("active", !isObsTab);
  tabObsBtn.classList.toggle("active", isObsTab);
  structurePane.classList.toggle("hidden", isObsTab);
  obsPane.classList.toggle("hidden", !isObsTab);

  // Columna derecha: diagrama de flujo
  renderDetailFlow(feat, activeSub, files);

  renderDetailInlineObservations(currentEntity, currentFile, obsEntry);

  // Carrusel: tira de miniaturas con todas las imágenes de la función / subfunción activa
  const strip = document.getElementById("detailThumbsStrip");
  strip.classList.toggle("hidden", files.length <= 1);
  strip.innerHTML = files.length <= 1 ? "" : files.map((m, i) => `
    <button type="button" class="detail-thumb${i === detailState.fileIndex ? " is-active" : ""}" data-thumb-idx="${i}" title="${escapeHtml(flowNodeTitle(m, i))}">
      ${buildThumbMediaHtml(m, 160)}<span class="detail-thumb-n">${i + 1}</span>
    </button>`).join("");
  const activeThumb = strip.querySelector(".is-active");
  if (activeThumb) strip.scrollLeft = activeThumb.offsetLeft - strip.clientWidth / 2 + activeThumb.offsetWidth / 2;

  // Visor central
  const stage = document.getElementById("detailStage");
  const metaStrip = document.getElementById("detailMetaStrip");
  stage.innerHTML = "";
  stage.classList.remove("is-empty", "is-panning");
  detailStageMediaEl = null;
  detailZoomLabelEl = null;

  if (!currentFile) {
    stage.classList.add("is-empty");
    stage.innerHTML = `
      <div style="text-align:center; padding: 3rem 1.5rem; color: #94a3b8;">
        <i class="fa-regular fa-images" style="font-size: 2.5rem; margin-bottom: 0.65rem; opacity: 0.6;"></i>
        <p style="font-weight: 600; color: #e2e8f0;">Sin archivos multimedia</p>
        <p style="font-size: 0.84rem;">Esta sección aún no tiene capturas o videos cargados.</p>
      </div>
    `;
    metaStrip.classList.add("hidden");
    return;
  }

  metaStrip.classList.remove("hidden");

  const titleBadge = document.createElement("span");
  titleBadge.className = "detail-title-badge";
  titleBadge.textContent = flowNodeTitle(currentFile, detailState.fileIndex);
  stage.appendChild(titleBadge);

  const counter = document.createElement("span");
  counter.className = "detail-counter-badge";
  counter.textContent = `${detailState.fileIndex + 1}/${files.length}`;
  stage.appendChild(counter);

  if (files.length > 1) {
    stage.insertAdjacentHTML("beforeend", `
      <button type="button" class="detail-nav-btn prev" data-nav="prev" title="Anterior"><i class="fa-solid fa-chevron-left"></i></button>
      <button type="button" class="detail-nav-btn next" data-nav="next" title="Siguiente"><i class="fa-solid fa-chevron-right"></i></button>`);
  }

  const zoomBar = document.createElement("div");
  zoomBar.className = "detail-zoom-bar";
  zoomBar.innerHTML = `
    <button type="button" class="detail-zoom-btn" id="detailZoomOutBtn" title="Alejar"><i class="fa-solid fa-magnifying-glass-minus"></i></button>
    <button type="button" class="detail-zoom-label" id="detailZoomLabel" title="Restablecer vista (100%)">100%</button>
    <button type="button" class="detail-zoom-btn" id="detailZoomInBtn" title="Acercar"><i class="fa-solid fa-magnifying-glass-plus"></i></button>
  `;
  stage.appendChild(zoomBar);
  detailZoomLabelEl = zoomBar.querySelector("#detailZoomLabel");
  zoomBar.querySelector("#detailZoomOutBtn").addEventListener("click", (e) => {
    e.stopPropagation();
    setDetailZoom(detailState.zoom - 0.25);
  });
  zoomBar.querySelector("#detailZoomInBtn").addEventListener("click", (e) => {
    e.stopPropagation();
    setDetailZoom(detailState.zoom + 0.25);
  });
  detailZoomLabelEl.addEventListener("click", (e) => {
    e.stopPropagation();
    resetDetailTransform();
    applyDetailZoom();
  });

  const mediaWrap = document.createElement("div");
  mediaWrap.className = "detail-stage-media";
  detailStageMediaEl = mediaWrap;
  applyDetailZoom();

  let mediaEl;
  if (currentFile.type === "video") {
    mediaEl = document.createElement("video");
    mediaEl.src = window.optimizeCloudinaryUrl(currentFile.url, { width: 1280, quality: "auto" });
    mediaEl.controls = true;
    mediaEl.playsInline = true;
    mediaEl.preload = "metadata";
    const poster = window.cloudinaryVideoPoster(currentFile.url, { width: 1200 });
    if (poster) mediaEl.poster = poster;
    mediaWrap.appendChild(mediaEl);
  } else {
    mediaEl = document.createElement("img");
    mediaEl.src = window.optimizeCloudinaryUrl(currentFile.url, { width: 1600, quality: "auto:good" });
    mediaEl.alt = currentEntity.title || "";
    mediaEl.draggable = false;
    mediaEl.decoding = "async";
    mediaWrap.appendChild(mediaEl);

    const allStrokes = (Array.isArray(currentFile.strokes) ? currentFile.strokes : []).concat(
      canManageObservations ? (obsEntry.strokes || []) : []
    );
    if (allStrokes.length > 0) {
      const canvas = document.createElement("canvas");
      mediaWrap.appendChild(canvas);
      attachViewerStrokes(mediaEl, canvas, allStrokes);
    }
  }

  const publicNotes = Array.isArray(currentFile.notes) ? currentFile.notes : [];
  if (publicNotes.length > 0) {
    const layer = document.createElement("div");
    layer.className = "viewer-notes-layer";
    layer.dataset.noteKind = "public";
    mediaWrap.appendChild(layer);
    positionViewerNotes(mediaEl, layer, publicNotes);
  }
  if (canManageObservations && obsEntry.observations.length > 0) {
    const obsLayer = document.createElement("div");
    obsLayer.className = "viewer-notes-layer viewer-observations-layer";
    obsLayer.dataset.noteKind = "obs";
    mediaWrap.appendChild(obsLayer);
    positionViewerNotes(mediaEl, obsLayer, obsEntry.observations);
  }

  stage.appendChild(mediaWrap);

  // Franja de notas públicas del archivo activo
  const firstNote = publicNotes.find((n) => (n.text || "").trim());
  document.getElementById("detailNoteText").textContent = firstNote
    ? (publicNotes.length > 1 ? `${firstNote.text} (+${publicNotes.length - 1} más)` : firstNote.text)
    : "Sin notas públicas en este archivo.";

  const fileObsBtn = document.getElementById("detailFileObsBtn");
  fileObsBtn.classList.toggle("hidden", !canManageObservations);
  document.getElementById("detailFileObsCount").textContent = obsEntry.observations.length;
}

function renderDetailInlineObservations(currentEntity, currentFile, obsEntry) {
  const fileHeader = document.getElementById("detailObsFileHeader");
  const fileNameEl = document.getElementById("detailObsFileName");
  const commentsList = document.getElementById("detailCommentsList");
  const inlineForm = document.getElementById("detailInlineObsForm");

  if (!currentFile) {
    fileHeader.classList.add("hidden");
    inlineForm.classList.add("hidden");
    commentsList.innerHTML = `
      <div style="text-align:center; padding: 2rem 0.75rem; color: var(--text-muted); font-size: 0.82rem;">
        No hay archivo seleccionado para comentar.
      </div>
    `;
    return;
  }

  fileHeader.classList.remove("hidden");
  fileNameEl.textContent = mediaDisplayName(currentFile, detailState.fileIndex);
  inlineForm.classList.toggle("hidden", !canManageObservations);

  const obsItems = obsEntry.observations || [];
  if (obsItems.length === 0) {
    commentsList.innerHTML = `
      <div style="text-align:center; padding: 1.75rem 0.75rem; color: var(--text-muted);">
        <i class="fa-regular fa-comment-dots" style="font-size: 1.5rem; color: var(--obs-wine); opacity: 0.4; margin-bottom: 0.35rem;"></i>
        <p style="font-size: 0.82rem; font-weight: 600;">Sin observaciones aún</p>
        <p style="font-size: 0.75rem;">Deja un comentario vinculado a este archivo.</p>
      </div>
    `;
    return;
  }

  commentsList.innerHTML = obsItems.map((obs) => `
    <div class="detail-comment-card">
      <div style="display: flex; align-items: flex-start; gap: 0.35rem;">
        <textarea class="obs-textarea-edit" style="font-size: 0.82rem; padding: 0.15rem 0.25rem;" rows="2" ${canManageObservations ? "" : "readonly"} data-inline-obs-edit="${escapeHtml(obs.id)}">${escapeHtml(obs.text)}</textarea>
        ${canManageObservations ? `
          <button type="button" class="btn-icon-sm danger" style="border:none; padding: 0.25rem 0.4rem;" title="Eliminar" data-inline-obs-del="${escapeHtml(obs.id)}">
            <i class="fa-solid fa-trash"></i>
          </button>
        ` : ""}
      </div>
    </div>
  `).join("");

  commentsList.querySelectorAll("[data-inline-obs-edit]").forEach((ta) => {
    ta.addEventListener("change", async () => {
      const targetObs = obsEntry.observations.find((o) => o.id === ta.dataset.inlineObsEdit);
      const nextText = ta.value.trim();
      if (!targetObs || !nextText || targetObs.text === nextText) return;
      targetObs.text = nextText;
      if (await saveObservationEntry(currentEntity.id, currentFile, obsEntry)) {
        renderDetailModal();
        toast("Observación actualizada", "ok");
      }
    });
  });

  commentsList.querySelectorAll("[data-inline-obs-del]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const obsId = btn.dataset.inlineObsDel;
      openConfirm("Eliminar observación", "¿Deseas borrar esta observación del archivo?", async () => {
        obsEntry.observations = obsEntry.observations.filter((o) => o.id !== obsId);
        if (await saveObservationEntry(currentEntity.id, currentFile, obsEntry)) {
          renderDetailModal();
          refreshCardObsBadge(detailState.featureId);
          toast("Observación eliminada", "", "fa-trash");
        }
      });
    });
  });
}

// ------------- Trazos Canvas (compartido Visor y Editor) -------------


// ------------- Editor Canvas (Diseño original con notas y observaciones arrastrables) -------------
function prepareEditorState(mode, parentId, itemObj) {
  editorMode = mode;
  editorParentId = parentId;
  editingId = itemObj.id;
  editorItem = JSON.parse(JSON.stringify(itemObj));
  if (!Array.isArray(editorItem.media)) editorItem.media = [];
  editorItem.media.forEach((m) => {
    if (!Array.isArray(m.strokes)) m.strokes = [];
    if (!Array.isArray(m.notes)) m.notes = [];
    const obs = getObservationEntry(editorItem.id, m.url);
    m.observations = JSON.parse(JSON.stringify(obs.observations || []));
    m.observationStrokes = JSON.parse(JSON.stringify(obs.strokes || []));
  });
  if (!Array.isArray(editorItem.subfunctions)) editorItem.subfunctions = [];
  editorItem.parentMediaUrl = mode === "sub" ? (editorItem.parentMediaUrl || null) : null;
  editorOriginalMediaUrls = editorItem.media.map((m) => m.url);

  document.getElementById("ed-title").value = editorItem.title || "";
  document.getElementById("ed-desc").value = editorItem.description || "";

  activeMediaIndex = editorItem.media.findIndex((m) => m.type === "image");
  if (activeMediaIndex < 0 && editorItem.media.length > 0) activeMediaIndex = 0;

  editorZoom = 1;
  editorPan = { x: 0, y: 0 };
  drawTool = "pen";
  activeNoteId = null;
  observationMode = canManageObservations && editorItem.media.some(
    (m) => (Array.isArray(m.observations) && m.observations.length > 0) || (Array.isArray(m.observationStrokes) && m.observationStrokes.length > 0)
  );
  updateObservationUI();
  renderLinkPicker();
  renderMediaList();
  renderEditorStage();
  document.getElementById("editor-modal").classList.add("active");
}

window.openEditor = function(id) {
  if (!isUserAdmin) return;
  const item = findItem(id);
  if (!item) return;
  const top = findTopLevel(id);
  const isSub = top && top.id !== id;
  document.getElementById("editor-modal-title").textContent = isSub
    ? `Editar Subfunción · ${top.title}`
    : "Editar Función";
  prepareEditorState(isSub ? "sub" : "edit", isSub ? top.id : null, item);
};

window.openNewFeatureEditor = function() {
  if (!isUserAdmin) return;
  document.getElementById("editor-modal-title").textContent = "Nueva Función";
  prepareEditorState("create", null, {
    id: newId(),
    title: "",
    description: "",
    progress: 10,
    media: [],
    subfunctions: []
  });
  setTimeout(() => document.getElementById("ed-title").focus(), 60);
};

window.openNewSubfunctionEditor = function(parentId) {
  if (!isUserAdmin) return;
  const parent = findItem(parentId);
  if (!parent) return;
  document.getElementById("editor-modal-title").textContent = `Nueva Subfunción · ${parent.title}`;
  prepareEditorState("sub", parentId, {
    id: newId(),
    title: "",
    description: "",
    progress: 10,
    media: [],
    subfunctions: []
  });
  setTimeout(() => document.getElementById("ed-title").focus(), 60);
};

function closeEditor() {
  document.getElementById("editor-modal").classList.remove("active");
  editorItem = null;
  activeMediaIndex = -1;
  isDrawing = false;
  isPanning = false;
  panStart = null;
  currentStroke = null;
  activeNoteId = null;
  editorZoom = 1;
  editorPan = { x: 0, y: 0 };
  observationMode = false;
  editorOriginalMediaUrls = [];
  isSpacePressed = false;
  editorZoomLayerEl = null;
  editorNotesMediaEl = null;
  editorActiveMedia = null;
  editorPublicNotesLayer = null;
  editorObsNotesLayer = null;
  editorZoomLabelEl = null;
  updateObservationUI();
}

function mediaInfoText(m) {
  const nCount = Array.isArray(m.notes) ? m.notes.length : 0;
  const sCount = Array.isArray(m.strokes) ? m.strokes.length : 0;
  const oCount = canManageObservations && Array.isArray(m.observations) ? m.observations.length : 0;
  const parts = [];
  if (nCount > 0) parts.push(`${nCount} nota${nCount === 1 ? "" : "s"}`);
  if (sCount > 0) parts.push(`${sCount} trazo${sCount === 1 ? "" : "s"}`);
  if (oCount > 0) parts.push(`${oCount} observación${oCount === 1 ? "" : "es"}`);
  if (m.type === "video") parts.unshift("Video");
  return parts.length ? parts.join(" · ") : "Sin anotaciones";
}

function updateMediaListInfo() {
  if (!editorItem) return;
  document.querySelectorAll("#media-list .media-item").forEach((el, idx) => {
    const m = editorItem.media[idx];
    const span = el.querySelector(".media-item-body span");
    if (m && span) span.textContent = mediaInfoText(m);
  });
}

// Selector: a qué imagen de la función principal está ligada la subfunción que se edita.
function renderLinkPicker() {
  const section = document.getElementById("ed-link-section");
  const list = document.getElementById("ed-link-list");
  const help = document.getElementById("ed-link-help");
  list.innerHTML = "";
  const parent = null; // El diagrama ya no liga subfunciones a imágenes: la sección se mantiene oculta.
  if (!parent) { section.classList.add("hidden"); return; }
  section.classList.remove("hidden");

  const media = parent.media || [];
  const current = media.some((m) => m.url === editorItem.parentMediaUrl) ? editorItem.parentMediaUrl : null;
  help.textContent = media.length
    ? "Elige la imagen de la función principal a la que pertenece. Sin vincular, queda suelta en el diagrama."
    : "La función principal aún no tiene imágenes, así que esta subfunción quedará suelta.";

  const options = [{ url: null, label: "Sin vincular", thumb: '<i class="fa-solid fa-link-slash"></i>' }].concat(
    media.map((m, i) => ({ url: m.url, label: `Paso ${i + 1}`, thumb: buildThumbMediaHtml(m, 160) }))
  );
  options.forEach((opt) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "ed-link-opt" + (opt.url === current ? " active" : "");
    btn.setAttribute("aria-pressed", opt.url === current ? "true" : "false");
    btn.innerHTML = `<span class="ed-link-thumb">${opt.thumb}</span><span class="ed-link-label">${opt.label}</span>`;
    btn.addEventListener("click", () => {
      editorItem.parentMediaUrl = opt.url;
      renderLinkPicker();
    });
    list.appendChild(btn);
  });
}

// Reordenar imágenes arrastrando el asa (mouse y táctil). Durante el gesto solo se marca el destino;
// el orden se aplica al soltar y se guarda con "Guardar".
function setupMediaReorder(wrap) {
  wrap.querySelectorAll(".media-item").forEach((row) => {
    const grip = row.querySelector('[data-role="grip"]');
    if (!grip) return;
    grip.addEventListener("pointerdown", (e) => {
      if (e.button !== undefined && e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      const rows = Array.from(wrap.querySelectorAll(".media-item"));
      const fromIdx = rows.indexOf(row);
      const others = rows.filter((r) => r !== row);
      let toIdx = fromIdx;
      row.classList.add("dragging");
      try { grip.setPointerCapture(e.pointerId); } catch {}

      const clearMarks = () => rows.forEach((r) => r.classList.remove("drop-before", "drop-after"));
      const onMove = (ev) => {
        toIdx = others.filter((r) => {
          const rect = r.getBoundingClientRect();
          return ev.clientY > rect.top + rect.height / 2;
        }).length;
        clearMarks();
        if (toIdx < others.length) others[toIdx].classList.add("drop-before");
        else if (others.length) others[others.length - 1].classList.add("drop-after");
      };
      const onEnd = () => {
        grip.removeEventListener("pointermove", onMove);
        grip.removeEventListener("pointerup", onEnd);
        grip.removeEventListener("pointercancel", onEnd);
        clearMarks();
        row.classList.remove("dragging");
        if (editorItem && toIdx !== fromIdx) {
          const activeObj = editorItem.media[activeMediaIndex];
          const moved = editorItem.media.splice(fromIdx, 1)[0];
          editorItem.media.splice(toIdx, 0, moved);
          activeMediaIndex = Math.max(0, editorItem.media.indexOf(activeObj));
          toast("Orden de imágenes actualizado", "", "fa-arrows-up-down");
        }
        renderMediaList();
      };
      grip.addEventListener("pointermove", onMove);
      grip.addEventListener("pointerup", onEnd);
      grip.addEventListener("pointercancel", onEnd);
    });
  });
}

function renderMediaList() {
  const wrap = document.getElementById("media-list");
  wrap.innerHTML = "";
  if (!editorItem || editorItem.media.length === 0) return;
  editorItem.media.forEach((m, idx) => {
    const el = document.createElement("div");
    el.className = "media-item" + (idx === activeMediaIndex ? " active" : "");
    el.dataset.idx = String(idx);
    el.innerHTML = `
      <span class="media-grip" data-role="grip" title="Arrastra para cambiar el orden" aria-label="Arrastrar para reordenar"><i class="fa-solid fa-grip-vertical"></i></span>
      <div class="media-item-thumb">${buildThumbMediaHtml(m, 200)}</div>
      <div class="media-item-body">
        <div style="font-size:12px;font-weight:600;color:var(--navy-900);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(mediaDisplayName(m, idx))}</div>
        <span style="font-size:11px;color:var(--text-muted);">${escapeHtml(mediaInfoText(m))}</span>
      </div>
      <button type="button" class="media-remove" data-role="remove" title="Quitar">&times;</button>
    `;
    const selectMedia = () => {
      activeMediaIndex = idx;
      activeNoteId = null;
      editorZoom = 1;
      editorPan = { x: 0, y: 0 };
      renderMediaList();
      renderEditorStage();
    };
    el.querySelector(".media-item-thumb").addEventListener("click", selectMedia);
    el.querySelector(".media-item-body").addEventListener("click", selectMedia);
    el.querySelector('[data-role="remove"]').addEventListener("click", () => {
      if (editorMode === "edit") {
        const removed = editorItem.media[idx];
        const live = findItem(editorItem.id);
      }
      editorItem.media.splice(idx, 1);
      if (activeMediaIndex >= editorItem.media.length) activeMediaIndex = editorItem.media.length - 1;
      renderMediaList();
      renderEditorStage();
    });
    wrap.appendChild(el);
  });
  setupMediaReorder(wrap);
}

function layoutEditorMediaLayer(layer, mediaEl) {
  const width = mediaEl.offsetWidth, height = mediaEl.offsetHeight;
  if (!width || !height) return false;
  layer.style.left = mediaEl.offsetLeft + "px";
  layer.style.top = mediaEl.offsetTop + "px";
  layer.style.width = width + "px";
  layer.style.height = height + "px";
  layer.style.setProperty("--note-scale", width / NOTE_REFERENCE_WIDTH);
  return true;
}

function layoutEditorCanvas(canvas, mediaEl) {
  const width = mediaEl.offsetWidth, height = mediaEl.offsetHeight;
  if (!width || !height) return false;
  canvas.style.left = mediaEl.offsetLeft + "px";
  canvas.style.top = mediaEl.offsetTop + "px";
  canvas.style.width = width + "px";
  canvas.style.height = height + "px";
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.max(1, Math.round(width * dpr));
  canvas.height = Math.max(1, Math.round(height * dpr));
  return true;
}

function shouldShowObservations(m) {
  if (!canManageObservations) return false;
  if (observationMode) return true;
  return (Array.isArray(m && m.observations) && m.observations.length > 0) || (Array.isArray(m && m.observationStrokes) && m.observationStrokes.length > 0);
}

function editorVisibleStrokes(m) {
  const pub = Array.isArray(m && m.strokes) ? m.strokes : [];
  const obs = Array.isArray(m && m.observationStrokes) ? m.observationStrokes : [];
  return shouldShowObservations(m) ? pub.concat(obs) : pub;
}

function refreshEditorNotes() {
  if (!editorActiveMedia || !editorNotesMediaEl || !editorPublicNotesLayer || !editorZoomLayerEl) {
    renderEditorStage();
    return;
  }
  const m = editorActiveMedia;
  if (shouldShowObservations(m) && !editorObsNotesLayer) {
    editorObsNotesLayer = document.createElement("div");
    editorObsNotesLayer.className = "editor-notes-layer";
    editorZoomLayerEl.appendChild(editorObsNotesLayer);
  } else if (!shouldShowObservations(m) && editorObsNotesLayer) {
    editorObsNotesLayer.remove();
    editorObsNotesLayer = null;
  }
  if (!layoutEditorMediaLayer(editorPublicNotesLayer, editorNotesMediaEl)) return;
  if (editorObsNotesLayer) layoutEditorMediaLayer(editorObsNotesLayer, editorNotesMediaEl);
  renderEditorNotes(editorPublicNotesLayer, editorNotesMediaEl, m, m.notes, false, false);
  if (editorObsNotesLayer) renderEditorNotes(editorObsNotesLayer, editorNotesMediaEl, m, m.observations, true, false);
  if (editorCanvasEl) drawStrokesOn(editorCanvasEl, editorVisibleStrokes(m));
}

function applyEditorZoom() {
  if (editorZoomLayerEl) {
    editorZoomLayerEl.style.transform = `translate(${editorPan.x}px, ${editorPan.y}px) scale(${editorZoom})`;
  }
  if (editorZoomLabelEl) {
    editorZoomLabelEl.textContent = Math.round(editorZoom * 100) + "%";
  }
}

function setEditorZoom(nextZoom) {
  editorZoom = Math.max(0.4, Math.min(4, +Number(nextZoom).toFixed(2)));
  applyEditorZoom();
}

function attachStagePanHandlers(stage) {
  isPanning = false;
  panStart = null;
  stage.onmousedown = (ev) => {
    if (ev.target.closest(".editor-note, .editor-text-input")) return;
    const canPanNow = drawTool === "pan" || ev.button === 1 || isSpacePressed || ev.target === stage;
    if (!canPanNow) return;
    if (ev.target.tagName === "VIDEO" && drawTool !== "pan" && ev.button !== 1 && !isSpacePressed) return;
    ev.preventDefault();
    isPanning = true;
    stage.classList.add("is-panning");
    panStart = { x: ev.clientX - editorPan.x, y: ev.clientY - editorPan.y };
  };
  stage.onmousemove = (ev) => {
    if (!isPanning) return;
    editorPan = { x: ev.clientX - panStart.x, y: ev.clientY - panStart.y };
    applyEditorZoom();
  };
  stage.ontouchstart = (ev) => {
    if (ev.touches.length !== 1) return;
    if (ev.target.closest(".editor-note, .editor-text-input")) return;
    const canPanNow = drawTool === "pan" || ev.target === stage;
    if (!canPanNow) return;
    isPanning = true;
    stage.classList.add("is-panning");
    panStart = { x: ev.touches[0].clientX - editorPan.x, y: ev.touches[0].clientY - editorPan.y };
  };
  stage.ontouchmove = (ev) => {
    if (!isPanning || ev.touches.length !== 1) return;
    ev.preventDefault();
    editorPan = { x: ev.touches[0].clientX - panStart.x, y: ev.touches[0].clientY - panStart.y };
    applyEditorZoom();
  };
  stage.onwheel = (ev) => {
    ev.preventDefault();
    const delta = ev.deltaY < 0 ? 0.15 : -0.15;
    setEditorZoom(editorZoom + delta);
  };
}

function renderEditorStage() {
  const stage = document.getElementById("editor-stage");
  const toolbar = document.getElementById("draw-toolbar");
  stage.innerHTML = "";
  toolbar.innerHTML = "";
  stage.className = "editor-stage";
  stage.onmousedown = null;
  stage.onmousemove = null;
  stage.ontouchstart = null;
  stage.ontouchmove = null;
  stage.onwheel = null;
  editorZoomLayerEl = null;
  editorNotesMediaEl = null;
  editorActiveMedia = null;
  editorPublicNotesLayer = null;
  editorObsNotesLayer = null;
  editorZoomLabelEl = null;

  const m = editorItem && activeMediaIndex >= 0 ? editorItem.media[activeMediaIndex] : null;
  if (!m) {
    stage.innerHTML = `
      <div class="editor-empty">
        <i class="fa-regular fa-images" style="font-size: 2.2rem; opacity: 0.6;"></i>
        <span>Agrega una imagen o video desde el panel lateral para dibujar o colocar notas arrastrables.</span>
      </div>
    `;
    editorCanvasEl = null;
    editorSetupCanvasFn = null;
    imgElRef = null;
    return;
  }

  if (!Array.isArray(m.notes)) m.notes = [];
  if (!Array.isArray(m.strokes)) m.strokes = [];
  if (!Array.isArray(m.observations)) m.observations = [];
  if (!Array.isArray(m.observationStrokes)) m.observationStrokes = [];
  const activeStrokes = observationMode ? m.observationStrokes : m.strokes;

  if (m.type === "video") {
    const vidLayer = document.createElement("div");
    vidLayer.className = "editor-zoom-layer";
    const videoPoster = window.cloudinaryVideoPoster(m.url, { width: 1200 });
    vidLayer.innerHTML = `<video src="${escapeHtml(window.optimizeCloudinaryUrl(m.url, { width: 1280, quality: "auto" }))}"${videoPoster ? ` poster="${escapeHtml(videoPoster)}"` : ""} preload="metadata" controls playsinline></video>`;
    stage.appendChild(vidLayer);
    const videoEl = vidLayer.querySelector("video");
    imgElRef = videoEl;
    editorZoomLayerEl = vidLayer;
    editorNotesMediaEl = videoEl;
    editorActiveMedia = m;

    editorPublicNotesLayer = document.createElement("div");
    editorPublicNotesLayer.className = "editor-notes-layer";
    vidLayer.appendChild(editorPublicNotesLayer);

    if (shouldShowObservations(m)) {
      editorObsNotesLayer = document.createElement("div");
      editorObsNotesLayer.className = "editor-notes-layer";
      vidLayer.appendChild(editorObsNotesLayer);
    }
    editorCanvasEl = null;
    editorSetupCanvasFn = null;
    applyEditorZoom();
    const rerender = () => {
      if (!layoutEditorMediaLayer(editorPublicNotesLayer, videoEl)) return false;
      renderEditorNotes(editorPublicNotesLayer, videoEl, m, m.notes, false, false);
      if (editorObsNotesLayer) {
        layoutEditorMediaLayer(editorObsNotesLayer, videoEl);
        renderEditorNotes(editorObsNotesLayer, videoEl, m, m.observations, true, false);
      }
      return true;
    };
    rerender();
    videoEl.addEventListener("loadedmetadata", rerender);
    videoEl.addEventListener("loadeddata", rerender);
    if (drawTool === "pan") stage.classList.add("tool-pan");
    toolbar.appendChild(buildToolbar(true));
    attachStagePanHandlers(stage);
    return;
  }

  const zoomLayer = document.createElement("div");
  zoomLayer.className = "editor-zoom-layer";
  zoomLayer.innerHTML = `<img src="${escapeHtml(window.optimizeCloudinaryUrl(m.url, { width: 1600, quality: "auto:good" }))}" alt="" draggable="false" loading="lazy" decoding="async"><canvas></canvas>`;
  stage.appendChild(zoomLayer);
  const imgEl = zoomLayer.querySelector("img");
  imgElRef = imgEl;
  const canvas = zoomLayer.querySelector("canvas");
  editorZoomLayerEl = zoomLayer;
  editorNotesMediaEl = imgEl;
  editorActiveMedia = m;

  editorPublicNotesLayer = document.createElement("div");
  editorPublicNotesLayer.className = "editor-notes-layer";
  zoomLayer.appendChild(editorPublicNotesLayer);

  if (shouldShowObservations(m)) {
    editorObsNotesLayer = document.createElement("div");
    editorObsNotesLayer.className = "editor-notes-layer";
    zoomLayer.appendChild(editorObsNotesLayer);
  }

  applyEditorZoom();

  const setupCanvas = () => {
    if (!layoutEditorCanvas(canvas, imgEl)) return;
    if (!layoutEditorMediaLayer(editorPublicNotesLayer, imgEl)) return;
    if (editorObsNotesLayer && !layoutEditorMediaLayer(editorObsNotesLayer, imgEl)) return;
    drawStrokesOn(canvas, editorVisibleStrokes(m));
    renderEditorNotes(editorPublicNotesLayer, imgEl, m, m.notes, false, false);
    if (editorObsNotesLayer) renderEditorNotes(editorObsNotesLayer, imgEl, m, m.observations, true, false);
  };
  editorCanvasEl = canvas;
  editorSetupCanvasFn = setupCanvas;
  if (imgEl.complete) setupCanvas();
  imgEl.addEventListener("load", setupCanvas);

  toolbar.appendChild(buildToolbar(false));
  if (drawTool === "pen" || drawTool === "rect" || drawTool === "arrow" || drawTool === "text") {
    stage.classList.add("drawing");
  }
  stage.classList.add("tool-" + drawTool);

  const getPos = (ev) => {
    const r = canvas.getBoundingClientRect();
    const cx = (ev.touches ? ev.touches[0].clientX : ev.clientX) - r.left;
    const cy = (ev.touches ? ev.touches[0].clientY : ev.clientY) - r.top;
    return { x: cx / r.width, y: cy / r.height };
  };
  const isShapeTool = () => drawTool === "pen" || drawTool === "rect" || drawTool === "arrow";

  const start = (ev) => {
    if (!isShapeTool() || ev.button === 1 || isSpacePressed) return;
    ev.preventDefault();
    isDrawing = true;
    const baseW = Math.max(1, imgEl.offsetWidth || canvas.getBoundingClientRect().width / Math.max(0.1, editorZoom));
    const stroke = { tool: drawTool, color: drawColor, w: drawSize / baseW, pts: [getPos(ev)] };
    if (drawTool === "rect" || drawTool === "arrow") stroke.pts.push(getPos(ev));
    currentStroke = stroke;
  };
  const move = (ev) => {
    if (!isDrawing || !currentStroke) return;
    ev.preventDefault();
    const p = getPos(ev);
    if (drawTool === "pen") currentStroke.pts.push(p);
    else currentStroke.pts[1] = p;
    drawStrokesOn(canvas, editorVisibleStrokes(m).concat([currentStroke]));
  };
  canvas.addEventListener("mousedown", start);
  canvas.addEventListener("mousemove", move);
  canvas.addEventListener("touchstart", start, { passive: false });
  canvas.addEventListener("touchmove", move, { passive: false });
  canvas.addEventListener("click", (ev) => {
    if (isSpacePressed) return;
    if (drawTool === "text") openTextInput(zoomLayer, canvas, m, getPos(ev), activeStrokes);
    else if (drawTool === "note") addNoteAt(getPos(ev));
  });

  attachStagePanHandlers(stage);
}

function openTextInput(container, canvas, m, p, strokes) {
  const existing = container.querySelector(".editor-text-input");
  if (existing) existing.remove();
  const inp = document.createElement("input");
  inp.type = "text";
  inp.className = "editor-text-input";
  inp.placeholder = "Escribe y pulsa Enter";
  inp.style.left = p.x * 100 + "%";
  inp.style.top = p.y * 100 + "%";
  container.appendChild(inp);
  inp.focus();
  let done = false;
  const commit = () => {
    if (done) return;
    done = true;
    const text = inp.value;
    inp.remove();
    if (text && text.trim() !== "") {
      const target = strokes || m.strokes;
      target.push({ tool: "text", color: drawColor, size: 12, text, pts: [{ x: p.x, y: p.y }] });
      drawStrokesOn(canvas, editorVisibleStrokes(m));
      updateMediaListInfo();
    }
  };
  inp.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter") { e.preventDefault(); commit(); }
    else if (e.key === "Escape") { done = true; inp.remove(); }
  });
  inp.addEventListener("blur", commit);
  inp.addEventListener("mousedown", (e) => e.stopPropagation());
  inp.addEventListener("click", (e) => e.stopPropagation());
}

function createEditorNoteBox(n, layer, imgEl, m, notes, isObs, animate = true) {
  const box = document.createElement("div");
  box.className = "editor-note" + (n.id === activeNoteId ? " active" : "") + (isObs ? " is-observation" : "");
  box.dataset.id = n.id;
  box.style.left = n.x * 100 + "%";
  box.style.top = n.y * 100 + "%";
  if (!animate) box.style.animation = "none";
  box.innerHTML = `<div class="note-bar"><span class="note-grip" title="Arrastrar">⠿</span><button type="button" class="note-del" title="Eliminar nota">&times;</button></div><div class="note-input" contenteditable="true" data-ph="${isObs ? "Escribe la observación…" : "Escribe la nota…"}"></div>`;
  const input = box.querySelector(".note-input");
  input.textContent = n.text || "";
  input.addEventListener("input", () => { n.text = input.textContent; });
  input.addEventListener("mousedown", (e) => e.stopPropagation());
  input.addEventListener("touchstart", (e) => e.stopPropagation(), { passive: true });
  box.querySelector(".note-del").addEventListener("click", (e) => {
    e.stopPropagation();
    const idx = (notes || []).findIndex((x) => x.id === n.id);
    if (idx >= 0) notes.splice(idx, 1);
    if (activeNoteId === n.id) activeNoteId = null;
    renderEditorNotes(layer, imgEl, m, notes, isObs, false);
    updateMediaListInfo();
  });
  const bar = box.querySelector(".note-bar");
  bar.addEventListener("mousedown", (e) => startNoteDrag(e, box, n, imgEl, layer));
  bar.addEventListener("touchstart", (e) => startNoteDrag(e, box, n, imgEl, layer), { passive: false });
  return box;
}

function renderEditorNotes(layer, imgEl, m, notes, isObs, animate = true) {
  layer.innerHTML = "";
  (notes || []).forEach((n) => {
    layer.appendChild(createEditorNoteBox(n, layer, imgEl, m, notes, isObs, animate));
  });
}

function addEditorNoteToStage(note, m, notes, isObs) {
  if (!editorItem || !editorNotesMediaEl || !editorPublicNotesLayer || !editorZoomLayerEl || editorActiveMedia !== m) {
    renderEditorStage();
    return;
  }
  let layer = isObs ? editorObsNotesLayer : editorPublicNotesLayer;
  if (!layer) {
    layer = document.createElement("div");
    layer.className = "editor-notes-layer";
    editorZoomLayerEl.appendChild(layer);
    if (isObs) editorObsNotesLayer = layer;
    else editorPublicNotesLayer = layer;
    layoutEditorMediaLayer(layer, editorNotesMediaEl);
  }
  editorZoomLayerEl.querySelectorAll(".editor-note.active").forEach((el) => el.classList.remove("active"));
  layer.appendChild(createEditorNoteBox(note, layer, editorNotesMediaEl, m, notes, isObs));
  if (editorCanvasEl) drawStrokesOn(editorCanvasEl, editorVisibleStrokes(m));
}

function focusNoteInput() {
  const input = document.querySelector(".editor-note.active .note-input");
  if (!input) return;
  input.focus({ preventScroll: true });
  const range = document.createRange();
  range.selectNodeContents(input);
  range.collapse(false);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(range);
}

function addNoteAt(p) {
  const m = editorItem && activeMediaIndex >= 0 ? editorItem.media[activeMediaIndex] : null;
  if (!m || m.type !== "image") return;
  if (observationMode) {
    if (!Array.isArray(m.observations)) m.observations = [];
  } else if (!Array.isArray(m.notes)) {
    m.notes = [];
  }
  const notes = observationMode ? m.observations : m.notes;
  const note = { id: newId(), text: "", x: p.x, y: p.y };
  notes.push(note);
  activeNoteId = note.id;
  addEditorNoteToStage(note, m, notes, observationMode);
  updateMediaListInfo();
  requestAnimationFrame(focusNoteInput);
}

function addNoteFromButton(mode) {
  if (mode === "observation" && !canManageObservations) return;
  if (!editorItem || editorItem.media.length === 0) {
    toast("Primero agrega una imagen o un video.", "warn");
    return;
  }
  if (mode) observationMode = mode === "observation";
  if (activeMediaIndex < 0) {
    activeMediaIndex = editorItem.media.findIndex((x) => x.type === "image");
    if (activeMediaIndex < 0) activeMediaIndex = 0;
  }
  const m = editorItem.media[activeMediaIndex];
  if (observationMode) {
    if (!Array.isArray(m.observations)) m.observations = [];
  } else if (!Array.isArray(m.notes)) {
    m.notes = [];
  }
  const notes = observationMode ? m.observations : m.notes;
  const k = notes.length % 6;
  const note = {
    id: newId(),
    text: "",
    x: 0.5 + (k - 2.5) * 0.05,
    y: (observationMode ? 0.78 : 0.5) + (k - 2.5) * 0.06
  };
  notes.push(note);
  activeNoteId = note.id;
  if (m.type === "image") drawTool = "note";
  updateObservationUI();
  addEditorNoteToStage(note, m, notes, observationMode);
  updateMediaListInfo();
  requestAnimationFrame(focusNoteInput);
}

function startNoteDrag(ev, box, note, imgEl, layer) {
  if (ev.target.classList.contains("note-del")) return;
  ev.stopPropagation();
  ev.preventDefault();
  activeNoteId = note.id;
  if (editorZoomLayerEl) {
    editorZoomLayerEl.querySelectorAll(".editor-note").forEach((b) => b.classList.toggle("active", b.dataset.id === note.id));
  } else {
    layer.querySelectorAll(".editor-note").forEach((b) => b.classList.toggle("active", b.dataset.id === note.id));
  }
  const rect = imgEl.getBoundingClientRect();
  const move = (e) => {
    const cx = e.touches ? e.touches[0].clientX : e.clientX;
    const cy = e.touches ? e.touches[0].clientY : e.clientY;
    note.x = (cx - rect.left) / Math.max(1, rect.width);
    note.y = (cy - rect.top) / Math.max(1, rect.height);
    box.style.left = note.x * 100 + "%";
    box.style.top = note.y * 100 + "%";
  };
  const up = () => {
    window.removeEventListener("mousemove", move);
    window.removeEventListener("touchmove", move);
    window.removeEventListener("mouseup", up);
    window.removeEventListener("touchend", up);
  };
  window.addEventListener("mousemove", move);
  window.addEventListener("touchmove", move, { passive: false });
  window.addEventListener("mouseup", up);
  window.addEventListener("touchend", up);
}

function endStroke() {
  if (!isDrawing || !currentStroke) return;
  const m = editorItem && activeMediaIndex >= 0 ? editorItem.media[activeMediaIndex] : null;
  isDrawing = false;
  if (m && m.type === "image") {
    if (observationMode) {
      if (!Array.isArray(m.observationStrokes)) m.observationStrokes = [];
    } else if (!Array.isArray(m.strokes)) {
      m.strokes = [];
    }
    const strokes = observationMode ? m.observationStrokes : m.strokes;
    strokes.push(currentStroke);
    if (editorCanvasEl) drawStrokesOn(editorCanvasEl, editorVisibleStrokes(m));
    updateMediaListInfo();
  }
  currentStroke = null;
}

function buildToolbar(isVideo) {
  const wrap = document.createElement("div");
  wrap.style.cssText = "display:flex;align-items:center;gap:8px;flex-wrap:wrap;justify-content:center;";

  if (canManageObservations) {
    const modeBtn = document.createElement("button");
    modeBtn.type = "button";
    modeBtn.className = "mode-pill" + (observationMode ? " obs" : "");
    modeBtn.title = "Cambiar capa activa entre Notas públicas y Observaciones";
    modeBtn.innerHTML = observationMode
      ? `<i class="fa-solid fa-comments"></i> Capa: Observaciones`
      : `<i class="fa-solid fa-note-sticky"></i> Capa: Notas`;
    modeBtn.addEventListener("click", () => {
      observationMode = !observationMode;
      updateObservationUI();
      renderEditorStage();
    });
    wrap.appendChild(modeBtn);
  }

  const appendZoomControls = () => {
    const btnOut = document.createElement("button");
    btnOut.type = "button";
    btnOut.className = "tool-btn";
    btnOut.title = "Alejar";
    btnOut.innerHTML = `<i class="fa-solid fa-magnifying-glass-minus"></i>`;
    btnOut.addEventListener("click", () => setEditorZoom(editorZoom - 0.25));
    wrap.appendChild(btnOut);

    const zoomLabel = document.createElement("button");
    zoomLabel.type = "button";
    zoomLabel.className = "zoom-reset-btn";
    zoomLabel.title = "Restablecer zoom y posición (100%)";
    zoomLabel.textContent = Math.round(editorZoom * 100) + "%";
    zoomLabel.addEventListener("click", () => {
      editorZoom = 1;
      editorPan = { x: 0, y: 0 };
      applyEditorZoom();
    });
    editorZoomLabelEl = zoomLabel;
    wrap.appendChild(zoomLabel);

    const btnIn = document.createElement("button");
    btnIn.type = "button";
    btnIn.className = "tool-btn";
    btnIn.title = "Acercar";
    btnIn.innerHTML = `<i class="fa-solid fa-magnifying-glass-plus"></i>`;
    btnIn.addEventListener("click", () => setEditorZoom(editorZoom + 0.25));
    wrap.appendChild(btnIn);
  };

  if (isVideo) {
    const panBtn = document.createElement("button");
    panBtn.type = "button";
    panBtn.className = "tool-btn" + (drawTool === "pan" ? " active" : "");
    panBtn.title = "Mover lienzo (arrastrar)";
    panBtn.innerHTML = `<i class="fa-solid fa-hand"></i>`;
    panBtn.addEventListener("click", () => {
      drawTool = drawTool === "pan" ? "pen" : "pan";
      renderEditorStage();
    });
    wrap.appendChild(panBtn);
    appendZoomControls();
    const hint = document.createElement("span");
    hint.style.cssText = "font-size:12px;color:var(--text-muted);font-weight:500;";
    hint.textContent = "Arrastra fuera del video o usa zoom para ver notas alrededor.";
    wrap.appendChild(hint);
    return wrap;
  }

  const tools = [
    { id: "pen", icon: "fa-pencil", title: "Lápiz" },
    { id: "rect", icon: "fa-regular fa-square", title: "Rectángulo" },
    { id: "arrow", icon: "fa-solid fa-arrow-right", title: "Flecha" },
    { id: "text", icon: "fa-solid fa-font", title: "Texto (Arial 12)" },
    { id: "note", icon: "fa-solid fa-note-sticky", title: "Colocar nota arrastrable" },
    { id: "pan", icon: "fa-solid fa-hand", title: "Mover lienzo (arrastrar)" }
  ];
  tools.forEach((t) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "tool-btn" + (drawTool === t.id ? " active" : "");
    b.title = t.title;
    b.innerHTML = `<i class="${t.icon.includes(" ") ? t.icon : "fa-solid " + t.icon}"></i>`;
    b.addEventListener("click", () => {
      drawTool = t.id;
      renderEditorStage();
    });
    wrap.appendChild(b);
  });

  const sep = document.createElement("span");
  sep.style.cssText = "width:1px;height:22px;background:#cbd5e1;margin:0 2px;";
  wrap.appendChild(sep);

  const colors = ["#ea580c", "#7f1d3a", "#ef4444", "#eab308", "#22c55e", "#3b82f6", "#0f172a", "#ffffff"];
  colors.forEach((c) => {
    const sw = document.createElement("div");
    sw.className = "swatch" + (c === drawColor ? " active" : "");
    sw.style.background = c;
    sw.title = "Color";
    sw.addEventListener("click", () => {
      drawColor = c;
      renderEditorStage();
    });
    wrap.appendChild(sw);
  });

  [3, 6, 12].forEach((sz) => {
    const b = document.createElement("div");
    b.className = "size-dot" + (sz === drawSize ? " active" : "");
    b.innerHTML = `<span style="width:${sz + 2}px;height:${sz + 2}px;"></span>`;
    b.title = "Grosor";
    b.addEventListener("click", () => {
      drawSize = sz;
      renderEditorStage();
    });
    wrap.appendChild(b);
  });

  const sep2 = document.createElement("span");
  sep2.style.cssText = "width:1px;height:22px;background:#cbd5e1;margin:0 2px;";
  wrap.appendChild(sep2);

  appendZoomControls();

  const sep3 = document.createElement("span");
  sep3.style.cssText = "width:1px;height:22px;background:#cbd5e1;margin:0 2px;";
  wrap.appendChild(sep3);

  const undo = document.createElement("button");
  undo.type = "button";
  undo.className = "tool-btn";
  undo.title = "Deshacer trazo";
  undo.innerHTML = `<i class="fa-solid fa-rotate-left"></i>`;
  undo.addEventListener("click", () => {
    const m = editorItem.media[activeMediaIndex];
    const strokes = m && (observationMode ? m.observationStrokes : m.strokes);
    if (strokes && strokes.length > 0) {
      strokes.pop();
      refreshEditorNotes();
      updateMediaListInfo();
    }
  });
  wrap.appendChild(undo);

  const clear = document.createElement("button");
  clear.type = "button";
  clear.className = "tool-btn";
  clear.title = "Limpiar trazos de la capa activa";
  clear.innerHTML = `<i class="fa-solid fa-eraser"></i>`;
  clear.addEventListener("click", () => {
    const m = editorItem.media[activeMediaIndex];
    if (m) {
      if (observationMode) m.observationStrokes = [];
      else m.strokes = [];
      refreshEditorNotes();
      updateMediaListInfo();
      toast("Trazos limpiados");
    }
  });
  wrap.appendChild(clear);

  return wrap;
}

// ------------- Carga a Cloudinary -------------
async function uploadToCloudinary(file) {
  const isVideo = file.type.startsWith("video/");
  const data = await window.MTCloudinary.upload(file, {
    cloudName: CLOUDINARY.CLOUD_NAME,
    uploadPreset: CLOUDINARY.UPLOAD_PRESET,
    endpoint: isVideo ? "video/upload" : "image/upload",
    maxDimension: 1920,
    quality: 0.82
  });
  return { type: isVideo ? "video" : "image", url: data.secure_url, notes: [], strokes: [] };
}

async function handleFiles(fileList) {
  if (!editorItem) return;
  const files = Array.from(fileList || []).filter((f) => f.type.startsWith("image/") || f.type.startsWith("video/"));
  if (files.length === 0) return;
  const dz = document.getElementById("dropzone");
  dz.classList.add("uploading");
  dz.innerHTML = `<i class="fa-solid fa-spinner fa-spin" style="font-size:1.2rem;color:var(--brand-orange);"></i><span>Subiendo archivos…</span>`;
  try {
    for (const file of files) {
      const media = await uploadToCloudinary(file);
      editorItem.media.push(media);
    }
    const lastImg = editorItem.media.map((m) => m.type).lastIndexOf("image");
    activeMediaIndex = lastImg >= 0 ? lastImg : editorItem.media.length - 1;
    toast("Archivo(s) subidos correctamente", "ok");
  } catch (e) {
    console.error(e);
    toast("Error al subir el archivo. Intenta de nuevo.", "err");
  } finally {
    dz.classList.remove("uploading");
    dz.innerHTML = `<i class="fa-solid fa-cloud-arrow-up" style="font-size: 1.2rem; color: var(--brand-orange);"></i><span>Arrastra imágenes o videos aquí o haz clic</span>`;
    renderMediaList();
    renderEditorStage();
  }
}

// URL de imagen de la función principal elegida para la subfunción (null si ya no existe).
function resolveEditorParentMediaUrl() {
  if (editorMode !== "sub") return null;
  const parent = findItem(editorParentId);
  if (!parent || !editorItem.parentMediaUrl) return null;
  return (parent.media || []).some((m) => m.url === editorItem.parentMediaUrl) ? editorItem.parentMediaUrl : null;
}

// Si se elimina una imagen, las subfunciones que estaban ligadas a ella quedan sueltas.
function unlinkSubfunctionsFromMissingMedia(feat) {
  const urls = new Set((feat.media || []).map((m) => m.url));
  (feat.subfunctions || []).forEach((s) => {
    if (s.parentMediaUrl && !urls.has(s.parentMediaUrl)) s.parentMediaUrl = null;
  });
}

async function saveEditor() {
  if (!isUserAdmin || !editorItem) return;
  const titleInput = document.getElementById("ed-title");
  const titleVal = titleInput.value.trim();
  if (!titleVal) {
    titleInput.focus();
    toast("El nombre de la función es obligatorio.", "warn");
    return;
  }

  const cleanedMedia = editorItem.media.map((m) => ({
    type: m.type,
    url: m.url,
    notes: (m.notes || []).filter((n) => (n.text || "").trim() !== "").map((n) => ({ id: n.id, text: (n.text || "").trim(), x: n.x, y: n.y })),
    strokes: m.strokes || []
  }));

  let targetItem = null;
  if (editorMode === "create") {
    targetItem = {
      id: editorItem.id,
      title: titleVal,
      description: document.getElementById("ed-desc").value.trim(),
      progress: editorItem.progress || 10,
      media: cleanedMedia,
      subfunctions: []
    };
    objectives.unshift(targetItem);
  } else if (editorMode === "sub" && !findItem(editorItem.id)) {
    const parent = findItem(editorParentId);
    if (!parent) return;
    if (!Array.isArray(parent.subfunctions)) parent.subfunctions = [];
    targetItem = {
      id: editorItem.id,
      title: titleVal,
      description: document.getElementById("ed-desc").value.trim(),
      progress: editorItem.progress || 10,
      media: cleanedMedia,
      parentMediaUrl: resolveEditorParentMediaUrl(),
      subfunctions: []
    };
    parent.subfunctions.push(targetItem);
    collapsedIds.add(parent.id);
  } else {
    targetItem = findItem(editorItem.id);
    if (!targetItem) return;
    targetItem.title = titleVal;
    targetItem.description = document.getElementById("ed-desc").value.trim();
    targetItem.media = cleanedMedia;
    if (!Array.isArray(targetItem.subfunctions)) targetItem.subfunctions = [];
    if (editorMode === "sub") targetItem.parentMediaUrl = resolveEditorParentMediaUrl();
    else unlinkSubfunctionsFromMissingMedia(targetItem);
  }

  const itemToPersist = editorMode === "sub" ? findItem(editorParentId) : targetItem;

  if (canManageObservations) {
    let observationsSaved = true;
    for (const m of editorItem.media) {
      m.observations = (m.observations || []).filter((n) => (n.text || "").trim() !== "");
      if (!(await persistMediaObservations(editorItem.id, m))) observationsSaved = false;
    }
    if (!observationsSaved) {
      if (itemToPersist) await persistOne(itemToPersist);
      toast("Las Observaciones no se guardaron. Revisa permisos y vuelve a intentar.", "err");
      return;
    }
    const currentUrls = new Set(editorItem.media.map((m) => m.url));
    for (const url of editorOriginalMediaUrls) {
      if (!currentUrls.has(url)) await deleteObservationsForMedia(editorItem.id, url);
    }
  }

  closeEditor();
  renderList();
  if (detailState.isOpen) renderDetailModal();
  if (itemToPersist) await persistOne(itemToPersist);
  toast("Cambios guardados", "ok");
}

// ------------- Eventos -------------
function setupEvents() {
  document.getElementById("btn-toggle-admin").addEventListener("click", () => toggleEditMode());
  document.getElementById("exit-edit-banner-btn").addEventListener("click", () => toggleEditMode(false));
  document.getElementById("btn-add-inline").addEventListener("click", () => window.openNewFeatureEditor());

  // Delegación en la lista de tarjetas
  const listEl = document.getElementById("objectives-list");
  listEl.addEventListener("click", (e) => {
    if (e.target.closest("input, [data-drag-handle]")) return;
    const btn = e.target.closest("button[data-action]");
    if (btn) {
      e.stopPropagation();
      const action = btn.dataset.action;
      const id = btn.dataset.id;
      const parentId = btn.dataset.parent;
      const subId = btn.dataset.sub;

      if (action === "toggle-subs") {
        const willOpen = !collapsedIds.has(id);
        if (willOpen) collapsedIds.add(id);
        else collapsedIds.delete(id);
        btn.classList.toggle("expanded", willOpen);
        const drawer = btn.closest(".feature-card")?.querySelector(".subfunctions-drawer");
        if (drawer) drawer.classList.toggle("open", willOpen);
      } else if (action === "open-obs") {
        openObservationsPanel(id, null);
      } else if (action === "add-sub") {
        window.openNewSubfunctionEditor(id);
      } else if (action === "edit-feat") {
        window.openEditor(id);
      } else if (action === "edit-sub") {
        window.openEditor(subId);
      } else if (action === "delete-feat") {
        const feat = findItem(id);
        if (!feat) return;
        openConfirm("Eliminar función", `¿Seguro que deseas eliminar "${feat.title}" y todas sus subfunciones?`, async () => {
          await deleteObservationsForItem(feat);
          objectives = objectives.filter((o) => o.id !== id);
          if (editingId === id) editingId = null;
          renderList();
          await deleteRowFromDb(id);
          await persistAll();
          toast("Función eliminada", "", "fa-trash");
        });
      } else if (action === "delete-sub") {
        const parent = findItem(parentId);
        const sub = parent && (parent.subfunctions || []).find((s) => s.id === subId);
        if (!parent || !sub) return;
        openConfirm("Eliminar subfunción", `¿Eliminar la subfunción "${sub.title}"?`, async () => {
          await deleteObservationsForItem(sub);
          parent.subfunctions = parent.subfunctions.filter((s) => s.id !== subId);
          renderList();
          await persistOne(parent);
          toast("Subfunción eliminada", "", "fa-trash");
        });
      }
      return;
    }

    const subRow = e.target.closest('[data-action="open-sub-detail"]');
    if (subRow) {
      openDetailModal(subRow.dataset.parent, subRow.dataset.sub, 0, "structure");
      return;
    }

    const card = e.target.closest(".feature-card");
    if (card) {
      openDetailModal(card.dataset.id, null, 0, "structure");
    }
  });

  listEl.addEventListener("keydown", (e) => {
    if (e.target.closest("button, input, [data-drag-handle]")) return;
    if (e.key === "Enter" || e.key === " ") {
      const card = e.target.closest(".feature-card");
      if (card && document.activeElement === card) {
        e.preventDefault();
        openDetailModal(card.dataset.id, null, 0, "structure");
      }
    }
  });

  listEl.addEventListener("input", (e) => {
    const target = e.target;
    const action = target.dataset.action;
    if (!action || !isUserAdmin) return;

    if (action === "slide-progress") {
      const feat = findItem(target.dataset.id);
      if (!feat || (feat.subfunctions && feat.subfunctions.length > 0)) return;
      feat.progress = Math.max(0, Math.min(100, parseInt(target.value, 10) || 0));
      updateProgressVisuals(feat);
      schedulePersistOne(feat);
    } else if (action === "slide-sub") {
      const parent = findItem(target.dataset.parent);
      const sub = parent && (parent.subfunctions || []).find((s) => s.id === target.dataset.sub);
      if (!sub) return;
      sub.progress = Math.max(0, Math.min(100, parseInt(target.value, 10) || 0));
      updateProgressVisuals(sub);
      updateProgressVisuals(parent);
      schedulePersistOne(parent);
    }
  });

  // Panel lateral de Observaciones
  document.getElementById("closeObsBtn").addEventListener("click", closeObservationsPanel);
  obsBackdrop.addEventListener("click", (e) => {
    if (e.target === obsBackdrop) closeObservationsPanel();
  });

  document.getElementById("newObsForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!activeObsFeatureId || !canManageObservations) return;
    const input = document.getElementById("newObsText");
    const text = input.value.trim();
    if (!text) return;

    const sepIdx = newObsFileSelect.value.indexOf("::");
    if (sepIdx < 0) return;
    const itemId = newObsFileSelect.value.slice(0, sepIdx);
    const mediaUrl = newObsFileSelect.value.slice(sepIdx + 2);
    const media = findMediaByUrl(itemId, mediaUrl);
    if (!media) return;

    const entry = getObservationEntry(itemId, mediaUrl);
    const k = entry.observations.length % 6;
    const obsId = newId();
    entry.observations.push({
      id: obsId,
      text,
      x: 0.5 + (k - 2.5) * 0.05,
      y: 0.5 + (k - 2.5) * 0.06
    });

    if (!(await saveObservationEntry(itemId, media, entry))) {
      entry.observations = entry.observations.filter((o) => o.id !== obsId);
      return;
    }

    input.value = "";
    const feat = findItem(activeObsFeatureId);
    if (feat) renderObservationsPanelList(feat, getAllFeatureMedia(feat));
    refreshCardObsBadge(activeObsFeatureId);
    if (detailState.isOpen) renderDetailModal();
    toast("Observación enviada", "ok");
  });

  // Modal de Detalle
  document.getElementById("closeDetailBtn").addEventListener("click", closeDetailModal);
  detailBackdrop.addEventListener("click", (e) => {
    if (e.target === detailBackdrop) closeDetailModal();
  });
  document.getElementById("detailToggleSubBtn").addEventListener("click", () => {
    const feat = findItem(detailState.featureId);
    if (!feat) return;
    if (detailState.subfunctionId) detailBackToMain();
  });
  document.getElementById("detailDiagramBackBtn").addEventListener("click", detailBackToMain);
  document.getElementById("detailFullscreenBtn").addEventListener("click", () => {
    if (!document.fullscreenElement) {
      detailModalBox.requestFullscreen().catch(() => toast("Pantalla completa no disponible en este navegador.", "warn"));
    } else {
      document.exitFullscreen().catch(() => {});
    }
  });
  document.getElementById("detailFileObsBtn").addEventListener("click", () => {
    if (!canManageObservations) return;
    detailState.activeTab = "observations";
    renderDetailModal();
  });

  detailModalBox.addEventListener("click", (e) => {
    const tabBtn = e.target.closest("[data-detail-tab]");
    const stepPrev = e.target.closest("#detailPrevBtn");
    const stepNext = e.target.closest("#detailNextBtn");
    const prevBtn = e.target.closest("[data-nav='prev']");
    const nextBtn = e.target.closest("[data-nav='next']");
    const thumbBtn = e.target.closest("[data-thumb-idx]");
    const principalCard = e.target.closest("[data-select-principal]");
    const subCard = e.target.closest("[data-select-sub]");

    const feat = findItem(detailState.featureId);
    if (!feat) return;
    const activeSub = detailState.subfunctionId ? (feat.subfunctions || []).find((s) => s.id === detailState.subfunctionId) : null;
    const files = (activeSub || feat).media || [];

    if (tabBtn) {
      detailState.activeTab = tabBtn.dataset.detailTab;
      renderDetailModal();
    } else if (stepPrev || stepNext) {
      const seq = [null, ...(feat.subfunctions || []).map((x) => x.id)];
      const cur = Math.max(0, seq.indexOf(detailState.subfunctionId || null));
      const ni = cur + (stepNext ? 1 : -1);
      if (ni < 0 || ni >= seq.length) return;
      detailState.subfunctionId = seq[ni];
      detailState.fileIndex = 0;
      resetDetailTransform();
      renderDetailModal();
    } else if (prevBtn && files.length > 1) {
      detailState.fileIndex = (detailState.fileIndex - 1 + files.length) % files.length;
      resetDetailTransform();
      renderDetailModal();
    } else if (nextBtn && files.length > 1) {
      detailState.fileIndex = (detailState.fileIndex + 1) % files.length;
      resetDetailTransform();
      renderDetailModal();
    } else if (thumbBtn) {
      detailState.fileIndex = Number(thumbBtn.dataset.thumbIdx);
      resetDetailTransform();
      renderDetailModal();
    } else if (principalCard) {
      detailBackToMain();
    } else if (subCard) {
      detailState.subfunctionId = subCard.dataset.selectSub;
      detailState.fileIndex = 0;
      resetDetailTransform();
      renderDetailModal();
    }
  });

  document.getElementById("detailInlineObsForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!canManageObservations || !detailState.isOpen) return;
    const input = document.getElementById("detailInlineObsInput");
    const text = input.value.trim();
    if (!text) return;

    const feat = findItem(detailState.featureId);
    if (!feat) return;
    const activeSub = detailState.subfunctionId ? (feat.subfunctions || []).find((s) => s.id === detailState.subfunctionId) : null;
    const entity = activeSub || feat;
    const currentFile = (entity.media || [])[detailState.fileIndex];
    if (!currentFile) return;

    const entry = getObservationEntry(entity.id, currentFile.url);
    const k = entry.observations.length % 6;
    const obsId = newId();
    entry.observations.push({
      id: obsId,
      text,
      x: 0.5 + (k - 2.5) * 0.05,
      y: 0.5 + (k - 2.5) * 0.06
    });

    if (!(await saveObservationEntry(entity.id, currentFile, entry))) {
      entry.observations = entry.observations.filter((o) => o.id !== obsId);
      return;
    }

    input.value = "";
    renderDetailModal();
    refreshCardObsBadge(feat.id);
    toast("Observación agregada", "ok");
  });

  // Zoom y arrastre (pan) en Detail Stage para inspeccionar imagen y notas alrededor
  const detailStage = document.getElementById("detailStage");
  detailStage.addEventListener("wheel", (e) => {
    if (!detailStageMediaEl) return;
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.15 : -0.15;
    setDetailZoom(detailState.zoom + delta);
  }, { passive: false });

  detailStage.addEventListener("mousedown", (e) => {
    if (!detailStageMediaEl || e.button !== 0) return;
    if (e.target.closest("button, .detail-zoom-bar, .detail-nav-btn, video")) return;
    e.preventDefault();
    detailPanning = true;
    detailStage.classList.add("is-panning");
    detailPanStart = { x: e.clientX - detailState.pan.x, y: e.clientY - detailState.pan.y };
  });
  window.addEventListener("mousemove", (e) => {
    if (!detailPanning) return;
    detailState.pan = { x: e.clientX - detailPanStart.x, y: e.clientY - detailPanStart.y };
    applyDetailZoom();
  });

  detailStage.addEventListener("touchstart", (e) => {
    if (!detailStageMediaEl || e.touches.length !== 1) return;
    if (e.target.closest("button, .detail-zoom-bar, .detail-nav-btn, video")) return;
    detailPanning = true;
    detailStage.classList.add("is-panning");
    detailPanStart = { x: e.touches[0].clientX - detailState.pan.x, y: e.touches[0].clientY - detailState.pan.y };
  }, { passive: true });
  window.addEventListener("touchmove", (e) => {
    if (!detailPanning || e.touches.length !== 1) return;
    detailState.pan = { x: e.touches[0].clientX - detailPanStart.x, y: e.touches[0].clientY - detailPanStart.y };
    applyDetailZoom();
  }, { passive: true });

  // Editor Modal
  document.getElementById("btn-close-editor").addEventListener("click", closeEditor);
  document.getElementById("btn-cancel-editor").addEventListener("click", closeEditor);
  document.getElementById("btn-save-editor").addEventListener("click", saveEditor);
  document.getElementById("btn-note-icon").addEventListener("click", () => addNoteFromButton("note"));
  document.getElementById("btn-observation").addEventListener("click", () => addNoteFromButton("observation"));
  document.getElementById("editor-modal").addEventListener("click", (e) => {
    if (e.target.id === "editor-modal") closeEditor();
  });

  document.getElementById("ed-title").addEventListener("input", (e) => {
    if (editorItem) editorItem.title = e.target.value;
  });
  document.getElementById("ed-desc").addEventListener("input", (e) => {
    if (editorItem) editorItem.description = e.target.value;
  });

  // Dropzone Cloudinary
  const dz = document.getElementById("dropzone");
  const fileInput = document.createElement("input");
  fileInput.type = "file";
  fileInput.accept = "image/*,video/*";
  fileInput.multiple = true;
  fileInput.style.display = "none";
  document.body.appendChild(fileInput);
  dz.addEventListener("click", () => fileInput.click());
  fileInput.addEventListener("change", () => {
    handleFiles(fileInput.files);
    fileInput.value = "";
  });
  dz.addEventListener("dragover", (e) => { e.preventDefault(); dz.classList.add("dragover"); });
  dz.addEventListener("dragleave", () => dz.classList.remove("dragover"));
  dz.addEventListener("drop", (e) => {
    e.preventDefault();
    dz.classList.remove("dragover");
    handleFiles(e.dataTransfer.files);
  });

  // Atajos de teclado
  window.addEventListener("keydown", (e) => {
    const t = e.target;
    const typing = t && (t.isContentEditable || t.tagName === "INPUT" || t.tagName === "TEXTAREA" || (t.classList && t.classList.contains("editor-text-input")));
    if (typing) {
      if (e.key === "Escape" && t.blur) t.blur();
      return;
    }
    if (e.code === "Space" && document.getElementById("editor-modal").classList.contains("active")) {
      e.preventDefault();
      isSpacePressed = true;
      document.getElementById("editor-stage")?.classList.add("tool-pan");
    }
    if (e.key === "Escape") {
      const confirmBackdrop = document.getElementById("confirmBackdrop");
      if (confirmBackdrop.classList.contains("active")) {
        confirmBackdrop.classList.remove("active");
        return;
      }
      if (document.getElementById("editor-modal").classList.contains("active")) {
        closeEditor();
        return;
      }
      if (activeObsFeatureId) {
        closeObservationsPanel();
        return;
      }
      if (detailState.isOpen) {
        closeDetailModal();
      }
    }
    if (detailState.isOpen && !activeObsFeatureId && !document.getElementById("editor-modal").classList.contains("active")) {
      if (e.key === "ArrowRight") document.querySelector("#detailStage .detail-nav-btn.next")?.click();
      if (e.key === "ArrowLeft") document.querySelector("#detailStage .detail-nav-btn.prev")?.click();
    }
  });

  window.addEventListener("keyup", (e) => {
    if (e.code === "Space") {
      isSpacePressed = false;
      if (drawTool !== "pan") document.getElementById("editor-stage")?.classList.remove("tool-pan");
    }
  });

  const stopAllPointer = () => {
    isPanning = false;
    detailPanning = false;
    document.getElementById("editor-stage")?.classList.remove("is-panning");
    document.getElementById("detailStage")?.classList.remove("is-panning");
    endStroke();
  };
  window.addEventListener("mouseup", stopAllPointer);
  window.addEventListener("touchend", stopAllPointer);
  window.addEventListener("resize", () => {
    if (document.getElementById("editor-modal").classList.contains("active") && editorSetupCanvasFn) {
      editorSetupCanvasFn();
    }
    if (detailState.isOpen) layoutDetailOverlays();
  });
  document.addEventListener("fullscreenchange", () => {
    if (detailState.isOpen) setTimeout(layoutDetailOverlays, 60);
  });

  if (sb && sb.auth && sb.auth.onAuthStateChange) {
    sb.auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") redirectToIndex();
    });
  }
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", init);
} else {
  init();
}
