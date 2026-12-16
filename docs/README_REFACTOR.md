# Refactorización: `refactor/separar-componentes`

Este documento resume la separación del proyecto en módulos independientes (anteriormente un único archivo de más de 6,000 líneas) y los últimos commits realizados sobre esta rama.

## Cómo ejecutar el proyecto localmente

Al usar módulos ES (`type="module"`), el navegador bloquea las importaciones si se abre el archivo directamente desde el explorador (`file://`). Es necesario servir la carpeta `docs/` mediante un servidor HTTP local (cualquier servidor estático funciona, por ejemplo **Live Server** en VS Code, `npx serve`, o **Python** como se muestra a continuación):

```bash
# 1. Ubicarse dentro de la carpeta docs
cd docs

# 2. Ejemplo: iniciar un servidor local con Python (puedes usar otro puerto si 8000 está ocupado)
python -m http.server 8000
```

Luego abre en tu navegador: `http://localhost:8000/index.html` (o `http://localhost:8000/funciones.html`).
Para detener el servidor en la terminal, presiona `Ctrl + C`.

---

## Estructura de archivos (`docs/`)

- **`index.html`**: Punto de entrada e inicio de sesión de la aplicación.
- **`funciones.html`**: Estructura HTML principal de la vista de funciones, modales, editor y visor de detalles.
- **`funciones.css`**: Estilos de la interfaz (variables de marca, tarjetas, modales, visor y diseño responsivo).
- **`config.js`**: Inicialización del cliente de Supabase (`sb`) y constantes de configuración (`CLOUDINARY`, `TABLE`, `OBS_TABLE`, `NOTE_REFERENCE_WIDTH`).
- **`utils.js`**: Utilidades generales: generación de IDs (`newId`), sanitización HTML (`escapeHtml`), normalización de datos, cálculo de progreso y avisos (`toast`).
- **`cloudinary.js`**: Utilidades de Cloudinary para optimizar URLs, comprimir y subir archivos (`window.MTCloudinary`).
- **`strokes.js`**: Dibujo de trazos (lápiz, rectángulo, flecha y texto) sobre `<canvas>` con coordenadas normalizadas de `0` a `1`.
- **`activity-tracker.js`**: Rastreador de actividad del equipo (presencia, bitácora y cierre de sesión forzado) mediante `initActivityTracker(sb)`.
- **`funciones.js`**: Lógica principal de la aplicación: carga y persistencia con Supabase, respaldo local (`localStorage`), renderizado de tarjetas/diagrama, editor, observaciones y eventos de UI.

---

## Últimos commits en la rama

1. **`f9b9e58` — `fix(seguridad): escapar comillas en escapeHtml para evitar inyección en atributos`**
   - **Archivo:** `docs/utils.js`
   - **Detalle:** Se reemplazó la implementación basada en `div.textContent` / `div.innerHTML` por un mapa de reemplazo directo que también escapa comillas dobles (`"` → `&quot;`) y simples (`'` → `&#39;`), evitando inyección o ruptura de atributos HTML (`data-id`, `src`, `title`, etc.).

2. **`cc48034` — `fix(persistencia): asegurar respaldo local en persistAll al guardar cambios`**
   - **Archivo:** `docs/funciones.js`
   - **Detalle:** Se agregó `saveLocalBackup()` al inicio de `persistAll()` para que las llamadas directas desde el editor y el borrado de funciones actualicen `localStorage` antes de intentar guardar en Supabase, haciendo coherente el aviso de respaldo local si falla el servidor.

3. **`4c5ba68` — `fix(persistencia): bloquear edición y guardado si falla la carga inicial del servidor`**
   - **Archivo:** `docs/funciones.js`
   - **Detalle:** Se limpia `lastLoadError = null` cuando `loadData()` carga correctamente desde Supabase, y se bloquean `toggleEditMode()`, `saveData()`, `persistAll()`, `schedulePersistOne()` y `persistOne()` mientras `lastLoadError` esté activo. Así se evita que una copia local desactualizada sobrescriba datos más recientes en el servidor.
