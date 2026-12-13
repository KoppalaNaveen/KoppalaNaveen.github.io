(function (global) {
  const SUPPORTED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);
  const MAX_RAW_BYTES = 25 * 1024 * 1024;
  const MAX_OUTPUT_EDGE = 1920;
  const MIN_CROP_PX = 28;

  const ASPECT_PRESETS = [
    { key: 'original', label: 'Original' },
    { key: 'free', label: 'Freeform' },
    { key: '1:1', label: '1:1' },
    { key: '4:3', label: '4:3' },
    { key: '3:2', label: '3:2' },
    { key: '16:9', label: '16:9' },
    { key: '3:4', label: '3:4' },
    { key: '4:5', label: '4:5' },
    { key: '9:16', label: '9:16' }
  ];

  let dialogEl = null;
  let activeSession = null;
  let uiBound = false;

  function resolveAspectValue(presetKey, srcW, srcH) {
    switch (presetKey) {
      case 'original': return srcH > 0 ? srcW / srcH : 1;
      case 'free': return null;
      case '1:1': return 1;
      case '4:3': return 4 / 3;
      case '3:2': return 3 / 2;
      case '16:9': return 16 / 9;
      case '3:4': return 3 / 4;
      case '4:5': return 4 / 5;
      case '9:16': return 9 / 16;
      default: return srcH > 0 ? srcW / srcH : 1;
    }
  }

  function validateRawImageFile(file) {
    if (!file) throw new Error('Choose an image file first.');
    const validType = SUPPORTED_MIME.has(file.type);
    const validExt = /\.(jpe?g|png|webp)$/i.test(file.name || '');
    if (!validType && !validExt) {
      throw new Error('Unsupported file format. Please choose a JPG, JPEG, PNG, or WebP image.');
    }
    if (file.size > MAX_RAW_BYTES) {
      throw new Error('Image file is too large. Please choose an image up to 25 MB.');
    }
  }

  async function decodeImageWithOrientation(file) {
    if (typeof global.createImageBitmap === 'function') {
      try {
        return await global.createImageBitmap(file, { imageOrientation: 'from-image' });
      } catch {
        try {
          return await global.createImageBitmap(file);
        } catch {
          // Fall through to HTMLImageElement loader
        }
      }
    }
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('This image could not be decoded. Choose a valid JPG, PNG, or WebP file.'));
        el.src = url;
      });
      return img;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  function closeBitmapOrImage(source) {
    if (source && typeof source.close === 'function') {
      try { source.close(); } catch {}
    }
  }

  function buildRotatedCanvas(source, rotationDeg) {
    const rawW = source.naturalWidth || source.width;
    const rawH = source.naturalHeight || source.height;
    const normalized = ((rotationDeg % 360) + 360) % 360;
    const swap = normalized === 90 || normalized === 270;
    const canvas = document.createElement('canvas');
    canvas.width = swap ? rawH : rawW;
    canvas.height = swap ? rawW : rawH;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas image processing is unavailable in this browser.');
    ctx.save();
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((normalized * Math.PI) / 180);
    ctx.drawImage(source, -rawW / 2, -rawH / 2, rawW, rawH);
    ctx.restore();
    return canvas;
  }

  function ensureDialog() {
    if (dialogEl) return dialogEl;
    dialogEl = document.createElement('dialog');
    dialogEl.id = 'imageCropperDialog';
    dialogEl.className = 'image-cropper-dialog';
    dialogEl.setAttribute('aria-labelledby', 'imageCropperTitle');
    dialogEl.innerHTML = `
      <div class="image-cropper-shell">
        <header class="image-cropper-header">
          <div class="image-cropper-heading">
            <p class="image-cropper-kicker" id="imageCropperKicker">IMAGE CROP EDITOR</p>
            <h2 class="image-cropper-title" id="imageCropperTitle">Adjust &amp; Crop Image</h2>
          </div>
          <button type="button" class="image-cropper-close" id="imageCropperCloseBtn" aria-label="Cancel crop">×</button>
        </header>
        <div class="image-cropper-body">
          <div class="image-cropper-workspace">
            <div class="cropper-stage" id="cropperStage">
              <canvas class="cropper-image-canvas" id="cropperStageCanvas"></canvas>
              <div class="cropper-box" id="cropperBox" role="application" aria-label="Crop selection area">
                <div class="cropper-grid-lines"></div>
                <span class="cropper-handle" data-handle="nw"></span>
                <span class="cropper-handle" data-handle="n"></span>
                <span class="cropper-handle" data-handle="ne"></span>
                <span class="cropper-handle" data-handle="e"></span>
                <span class="cropper-handle" data-handle="se"></span>
                <span class="cropper-handle" data-handle="s"></span>
                <span class="cropper-handle" data-handle="sw"></span>
                <span class="cropper-handle" data-handle="w"></span>
              </div>
            </div>
            <p class="cropper-stage-hint">Drag inside frame to move · Drag handles to resize · Scroll or slider to zoom</p>
          </div>
          <aside class="image-cropper-sidebar">
            <div class="cropper-control-group">
              <p class="cropper-group-label">Cropped Preview</p>
              <div class="cropper-preview-frame">
                <canvas class="cropper-live-preview" id="cropperLivePreview"></canvas>
              </div>
              <div class="cropper-dimensions-grid">
                <div class="cropper-dim-pill"><span>Original</span><strong id="cropperOrigDims">—</strong></div>
                <div class="cropper-dim-pill"><span>Output</span><strong id="cropperOutDims">—</strong></div>
              </div>
            </div>
            <div class="cropper-control-group">
              <p class="cropper-group-label">Aspect Ratio</p>
              <div class="cropper-aspect-grid" id="cropperAspectGrid"></div>
            </div>
            <div class="cropper-control-group">
              <p class="cropper-group-label">Zoom (<span id="cropperZoomValue">100%</span>)</p>
              <div class="cropper-zoom-row">
                <button type="button" class="cropper-mini-btn" id="cropperZoomOut" aria-label="Zoom out">−</button>
                <input type="range" class="cropper-zoom-slider" id="cropperZoomSlider" min="1" max="3" step="0.02" value="1" aria-label="Zoom level" />
                <button type="button" class="cropper-mini-btn" id="cropperZoomIn" aria-label="Zoom in">+</button>
              </div>
            </div>
            <div class="cropper-control-group">
              <p class="cropper-group-label">Transform</p>
              <div class="cropper-rotate-row">
                <button type="button" class="cropper-action-btn" id="cropperRotateLeft">↺ Left</button>
                <button type="button" class="cropper-action-btn" id="cropperRotateRight">↻ Right</button>
                <button type="button" class="cropper-action-btn" id="cropperResetBtn">Reset</button>
              </div>
            </div>
            <p class="cropper-error" id="cropperErrorMsg" role="alert" hidden></p>
          </aside>
        </div>
        <footer class="image-cropper-footer">
          <p class="cropper-output-note" id="cropperOutputNote"></p>
          <div class="image-cropper-footer-actions">
            <button type="button" class="cropper-btn cropper-btn-secondary" id="cropperCancelBtn">Cancel</button>
            <button type="button" class="cropper-btn cropper-btn-primary" id="cropperConfirmBtn">Confirm Crop</button>
          </div>
        </footer>
      </div>
    `;
    document.body.append(dialogEl);

    const aspectGrid = dialogEl.querySelector('#cropperAspectGrid');
    ASPECT_PRESETS.forEach((preset) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'cropper-aspect-btn';
      btn.dataset.aspect = preset.key;
      btn.textContent = preset.label;
      aspectGrid.append(btn);
    });

    bindDialogEvents();
    return dialogEl;
  }

  function bindDialogEvents() {
    if (uiBound || !dialogEl) return;
    uiBound = true;

    const stage = dialogEl.querySelector('#cropperStage');
    const box = dialogEl.querySelector('#cropperBox');
    const zoomSlider = dialogEl.querySelector('#cropperZoomSlider');

    const cancelActive = () => {
      if (!activeSession) return;
      const resolve = activeSession.resolve;
      cleanupSession();
      if (dialogEl.open) dialogEl.close();
      resolve(null);
    };

    dialogEl.querySelector('#imageCropperCloseBtn').addEventListener('click', cancelActive);
    dialogEl.querySelector('#cropperCancelBtn').addEventListener('click', cancelActive);
    dialogEl.addEventListener('cancel', (event) => {
      event.preventDefault();
      event.stopPropagation();
      cancelActive();
    });
    dialogEl.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        cancelActive();
      }
    });

    dialogEl.querySelector('#cropperAspectGrid').addEventListener('click', (event) => {
      const btn = event.target.closest('[data-aspect]');
      if (!btn || !activeSession) return;
      activeSession.aspectKey = btn.dataset.aspect;
      syncAspectButtons();
      fitCropBoxToAspect();
      renderStageAndPreview();
    });

    const setZoom = (nextZoom) => {
      if (!activeSession) return;
      const clamped = Math.min(3, Math.max(1, Number(nextZoom) || 1));
      const oldZoom = activeSession.zoom;
      if (Math.abs(clamped - oldZoom) < 0.001) return;
      const cx = activeSession.crop.x + activeSession.crop.w / 2;
      const cy = activeSession.crop.y + activeSession.crop.h / 2;
      const relX = (cx - activeSession.imgRect.x) / activeSession.imgRect.w;
      const relY = (cy - activeSession.imgRect.y) / activeSession.imgRect.h;
      activeSession.zoom = clamped;
      computeImageRect();
      activeSession.imgRect.x = cx - relX * activeSession.imgRect.w;
      activeSession.imgRect.y = cy - relY * activeSession.imgRect.h;
      clampImageAndCrop();
      renderStageAndPreview();
    };

    zoomSlider.addEventListener('input', () => setZoom(zoomSlider.value));
    dialogEl.querySelector('#cropperZoomIn').addEventListener('click', () => {
      if (activeSession) setZoom(activeSession.zoom + 0.15);
    });
    dialogEl.querySelector('#cropperZoomOut').addEventListener('click', () => {
      if (activeSession) setZoom(activeSession.zoom - 0.15);
    });
    stage.addEventListener('wheel', (event) => {
      if (!activeSession) return;
      event.preventDefault();
      const delta = event.deltaY < 0 ? 0.1 : -0.1;
      setZoom(activeSession.zoom + delta);
    }, { passive: false });

    const rotateBy = (delta) => {
      if (!activeSession) return;
      activeSession.rotation = (((activeSession.rotation + delta) % 360) + 360) % 360;
      activeSession.rotatedCanvas = buildRotatedCanvas(activeSession.source, activeSession.rotation);
      activeSession.zoom = 1;
      computeImageRect(true);
      fitCropBoxToAspect();
      renderStageAndPreview();
    };

    dialogEl.querySelector('#cropperRotateLeft').addEventListener('click', () => rotateBy(-90));
    dialogEl.querySelector('#cropperRotateRight').addEventListener('click', () => rotateBy(90));
    dialogEl.querySelector('#cropperResetBtn').addEventListener('click', () => {
      if (!activeSession) return;
      activeSession.rotation = 0;
      activeSession.zoom = 1;
      activeSession.aspectKey = activeSession.defaultAspectKey;
      activeSession.rotatedCanvas = buildRotatedCanvas(activeSession.source, 0);
      syncAspectButtons();
      computeImageRect(true);
      fitCropBoxToAspect();
      renderStageAndPreview();
    });

    // Pointer Drag / Resize on Crop Box & Stage Pan when zoomed
    let dragState = null;
    stage.addEventListener('pointerdown', (event) => {
      if (!activeSession || event.target.closest('#cropperBox')) return;
      event.preventDefault();
      dragState = {
        mode: 'pan-image',
        startX: event.clientX,
        startY: event.clientY,
        startImg: { ...activeSession.imgRect }
      };
      stage.setPointerCapture(event.pointerId);
    });

    stage.addEventListener('pointermove', (event) => {
      if (!dragState || dragState.mode !== 'pan-image' || !activeSession) return;
      const dx = event.clientX - dragState.startX;
      const dy = event.clientY - dragState.startY;
      activeSession.imgRect.x = dragState.startImg.x + dx;
      activeSession.imgRect.y = dragState.startImg.y + dy;
      clampImageAndCrop();
      renderStageAndPreview();
    });

    const endStageDrag = () => {
      if (dragState && dragState.mode === 'pan-image') dragState = null;
    };
    stage.addEventListener('pointerup', endStageDrag);
    stage.addEventListener('pointercancel', endStageDrag);

    box.addEventListener('pointerdown', (event) => {
      if (!activeSession) return;
      event.preventDefault();
      const handleEl = event.target.closest('[data-handle]');
      const mode = handleEl ? handleEl.dataset.handle : 'move';
      dragState = {
        mode,
        startX: event.clientX,
        startY: event.clientY,
        startCrop: { ...activeSession.crop }
      };
      box.setPointerCapture(event.pointerId);
    });

    box.addEventListener('pointermove', (event) => {
      if (!dragState || dragState.mode === 'pan-image' || !activeSession) return;
      const dx = event.clientX - dragState.startX;
      const dy = event.clientY - dragState.startY;
      const img = activeSession.imgRect;
      const stageRect = {
        minX: Math.max(10, img.x),
        minY: Math.max(10, img.y),
        maxX: Math.min(stage.clientWidth - 10, img.x + img.w),
        maxY: Math.min(stage.clientHeight - 10, img.y + img.h)
      };
      const sc = dragState.startCrop;
      const ratio = resolveAspectValue(activeSession.aspectKey, activeSession.rotatedCanvas.width, activeSession.rotatedCanvas.height);

      if (dragState.mode === 'move') {
        activeSession.crop.x = Math.min(Math.max(stageRect.minX, sc.x + dx), stageRect.maxX - sc.w);
        activeSession.crop.y = Math.min(Math.max(stageRect.minY, sc.y + dy), stageRect.maxY - sc.h);
        renderStageAndPreview();
        return;
      }

      let left = sc.x;
      let top = sc.y;
      let right = sc.x + sc.w;
      let bottom = sc.y + sc.h;
      const m = dragState.mode;

      if (m.includes('w')) left = Math.min(right - MIN_CROP_PX, Math.max(stageRect.minX, sc.x + dx));
      if (m.includes('e')) right = Math.max(left + MIN_CROP_PX, Math.min(stageRect.maxX, sc.x + sc.w + dx));
      if (m.includes('n')) top = Math.min(bottom - MIN_CROP_PX, Math.max(stageRect.minY, sc.y + dy));
      if (m.includes('s')) bottom = Math.max(top + MIN_CROP_PX, Math.min(stageRect.maxY, sc.y + sc.h + dy));

      let w = right - left;
      let h = bottom - top;

      if (ratio) {
        if (m === 'n' || m === 's') {
          w = h * ratio;
          const cx = (sc.x + sc.x + sc.w) / 2;
          left = cx - w / 2;
          right = cx + w / 2;
          if (left < stageRect.minX) { left = stageRect.minX; right = left + w; }
          if (right > stageRect.maxX) { right = stageRect.maxX; left = right - w; }
          if (left < stageRect.minX || right > stageRect.maxX) {
            w = Math.min(w, stageRect.maxX - stageRect.minX);
            h = w / ratio;
            left = stageRect.minX;
            if (m === 'n') top = bottom - h;
            else bottom = top + h;
          }
        } else {
          h = w / ratio;
          if (m.includes('n')) {
            top = bottom - h;
            if (top < stageRect.minY) {
              top = stageRect.minY;
              h = bottom - top;
              w = h * ratio;
              if (m.includes('w')) left = right - w;
            }
          } else {
            bottom = top + h;
            if (bottom > stageRect.maxY) {
              bottom = stageRect.maxY;
              h = bottom - top;
              w = h * ratio;
              if (m.includes('w')) left = right - w;
            }
          }
        }
        if (left < stageRect.minX) {
          left = stageRect.minX;
          w = Math.min(w, right - left);
          h = w / ratio;
        }
        if (left + w > stageRect.maxX) {
          w = stageRect.maxX - left;
          h = w / ratio;
        }
        if (top < stageRect.minY) {
          top = stageRect.minY;
          h = Math.min(h, bottom - top);
          w = h * ratio;
        }
        if (top + h > stageRect.maxY) {
          h = stageRect.maxY - top;
          w = h * ratio;
        }
      }

      if (w >= MIN_CROP_PX && h >= MIN_CROP_PX) {
        activeSession.crop = { x: left, y: top, w, h };
        renderStageAndPreview();
      }
    });

    const endDrag = () => { dragState = null; };
    box.addEventListener('pointerup', endDrag);
    box.addEventListener('pointercancel', endDrag);

    dialogEl.querySelector('#cropperConfirmBtn').addEventListener('click', async () => {
      if (!activeSession) return;
      const confirmBtn = dialogEl.querySelector('#cropperConfirmBtn');
      const errorEl = dialogEl.querySelector('#cropperErrorMsg');
      errorEl.hidden = true;
      confirmBtn.disabled = true;
      confirmBtn.textContent = 'Processing…';
      try {
        const result = await exportCroppedImage(activeSession);
        const resolve = activeSession.resolve;
        cleanupSession();
        if (dialogEl.open) dialogEl.close();
        resolve(result);
      } catch (err) {
        errorEl.textContent = err.message || 'Could not crop this image.';
        errorEl.hidden = false;
      } finally {
        confirmBtn.disabled = false;
        confirmBtn.textContent = 'Confirm Crop';
      }
    });

    global.addEventListener('resize', () => {
      if (activeSession && dialogEl.open) {
        computeImageRect(true);
        fitCropBoxToAspect();
        renderStageAndPreview();
      }
    });
  }

  function syncAspectButtons() {
    if (!dialogEl || !activeSession) return;
    dialogEl.querySelectorAll('.cropper-aspect-btn').forEach((btn) => {
      btn.classList.toggle('is-active', btn.dataset.aspect === activeSession.aspectKey);
    });
  }

  function computeImageRect(center) {
    if (!dialogEl || !activeSession) return;
    const stage = dialogEl.querySelector('#cropperStage');
    const stageW = Math.max(240, stage.clientWidth - 20);
    const stageH = Math.max(220, stage.clientHeight - 20);
    const srcW = activeSession.rotatedCanvas.width;
    const srcH = activeSession.rotatedCanvas.height;
    const baseScale = Math.min(stageW / srcW, stageH / srcH);
    const w = srcW * baseScale * activeSession.zoom;
    const h = srcH * baseScale * activeSession.zoom;
    if (center || !activeSession.imgRect) {
      activeSession.imgRect = {
        x: (stage.clientWidth - w) / 2,
        y: (stage.clientHeight - h) / 2,
        w,
        h
      };
    } else {
      activeSession.imgRect.w = w;
      activeSession.imgRect.h = h;
    }
  }

  function clampImageAndCrop() {
    if (!dialogEl || !activeSession) return;
    const stage = dialogEl.querySelector('#cropperStage');
    const img = activeSession.imgRect;
    const crop = activeSession.crop;
    if (img.w <= stage.clientWidth) {
      img.x = (stage.clientWidth - img.w) / 2;
    } else {
      img.x = Math.min(10, Math.max(stage.clientWidth - 10 - img.w, img.x));
    }
    if (img.h <= stage.clientHeight) {
      img.y = (stage.clientHeight - img.h) / 2;
    } else {
      img.y = Math.min(10, Math.max(stage.clientHeight - 10 - img.h, img.y));
    }
    crop.w = Math.min(crop.w, img.w);
    crop.h = Math.min(crop.h, img.h);
    crop.x = Math.min(Math.max(img.x, crop.x), img.x + img.w - crop.w);
    crop.y = Math.min(Math.max(img.y, crop.y), img.y + img.h - crop.h);
  }

  function fitCropBoxToAspect() {
    if (!activeSession || !dialogEl) return;
    const stage = dialogEl.querySelector('#cropperStage');
    const img = activeSession.imgRect;
    const visW = Math.min(img.w, Math.max(MIN_CROP_PX, stage.clientWidth - 20));
    const visH = Math.min(img.h, Math.max(MIN_CROP_PX, stage.clientHeight - 20));
    const ratio = resolveAspectValue(activeSession.aspectKey, activeSession.rotatedCanvas.width, activeSession.rotatedCanvas.height);
    let w = visW * 0.88;
    let h = visH * 0.88;
    if (ratio) {
      if (w / h > ratio) w = h * ratio;
      else h = w / ratio;
      if (w > visW) { w = visW; h = w / ratio; }
      if (h > visH) { h = visH; w = h * ratio; }
    }
    const minX = Math.max(10, img.x);
    const minY = Math.max(10, img.y);
    const maxX = Math.min(stage.clientWidth - 10, img.x + img.w);
    const maxY = Math.min(stage.clientHeight - 10, img.y + img.h);
    activeSession.crop = {
      x: minX + (maxX - minX - w) / 2,
      y: minY + (maxY - minY - h) / 2,
      w: Math.max(MIN_CROP_PX, w),
      h: Math.max(MIN_CROP_PX, h)
    };
  }

  function computeSourceCropRect(session) {
    const img = session.imgRect;
    const crop = session.crop;
    const srcW = session.rotatedCanvas.width;
    const srcH = session.rotatedCanvas.height;
    const sx = Math.max(0, ((crop.x - img.x) / img.w) * srcW);
    const sy = Math.max(0, ((crop.y - img.y) / img.h) * srcH);
    const sw = Math.min(srcW - sx, Math.max(1, (crop.w / img.w) * srcW));
    const sh = Math.min(srcH - sy, Math.max(1, (crop.h / img.h) * srcH));
    return { sx, sy, sw, sh };
  }

  function computeOutputDimensions(sw, sh, maxOutputEdge) {
    const cap = Number.isFinite(maxOutputEdge) && maxOutputEdge > 0 ? maxOutputEdge : MAX_OUTPUT_EDGE;
    const maxEdge = Math.max(sw, sh);
    const scale = maxEdge > cap ? cap / maxEdge : 1;
    return {
      outW: Math.max(1, Math.round(sw * scale)),
      outH: Math.max(1, Math.round(sh * scale))
    };
  }

  function renderStageAndPreview() {
    if (!dialogEl || !activeSession) return;
    const stageCanvas = dialogEl.querySelector('#cropperStageCanvas');
    const box = dialogEl.querySelector('#cropperBox');
    const previewCanvas = dialogEl.querySelector('#cropperLivePreview');
    const img = activeSession.imgRect;
    const crop = activeSession.crop;

    stageCanvas.width = Math.max(1, Math.round(img.w));
    stageCanvas.height = Math.max(1, Math.round(img.h));
    stageCanvas.style.left = `${img.x}px`;
    stageCanvas.style.top = `${img.y}px`;
    stageCanvas.style.width = `${img.w}px`;
    stageCanvas.style.height = `${img.h}px`;
    const sCtx = stageCanvas.getContext('2d');
    sCtx.clearRect(0, 0, stageCanvas.width, stageCanvas.height);
    sCtx.drawImage(activeSession.rotatedCanvas, 0, 0, stageCanvas.width, stageCanvas.height);

    box.style.left = `${crop.x}px`;
    box.style.top = `${crop.y}px`;
    box.style.width = `${crop.w}px`;
    box.style.height = `${crop.h}px`;

    const { sx, sy, sw, sh } = computeSourceCropRect(activeSession);
    const { outW, outH } = computeOutputDimensions(sw, sh, activeSession.maxOutputEdge);

    const previewScale = Math.min(240 / outW, 136 / outH, 1);
    previewCanvas.width = Math.max(1, Math.round(outW * previewScale));
    previewCanvas.height = Math.max(1, Math.round(outH * previewScale));
    const pCtx = previewCanvas.getContext('2d');
    pCtx.clearRect(0, 0, previewCanvas.width, previewCanvas.height);
    pCtx.drawImage(
      activeSession.rotatedCanvas,
      sx, sy, sw, sh,
      0, 0, previewCanvas.width, previewCanvas.height
    );

    dialogEl.querySelector('#cropperZoomSlider').value = String(activeSession.zoom);
    dialogEl.querySelector('#cropperZoomValue').textContent = `${Math.round(activeSession.zoom * 100)}%`;
    dialogEl.querySelector('#cropperOrigDims').textContent = `${activeSession.originalWidth} × ${activeSession.originalHeight}`;
    dialogEl.querySelector('#cropperOutDims').textContent = `${outW} × ${outH}`;
    dialogEl.querySelector('#cropperOutputNote').textContent = `${activeSession.outputMime.replace('image/', '').toUpperCase()} · ${outW}×${outH}px`;
  }

  function determineOutputFormat(file, options = {}) {
    if (options.preferWebp) {
      const q = Number.isFinite(options.quality) ? options.quality : 0.88;
      return { mime: 'image/webp', quality: q, ext: 'webp' };
    }
    const type = String(file.type || '').toLowerCase();
    if (type === 'image/png' || /\.png$/i.test(file.name)) {
      return { mime: 'image/png', quality: undefined, ext: 'png' };
    }
    if (type === 'image/webp' || /\.webp$/i.test(file.name)) {
      return { mime: 'image/webp', quality: 0.92, ext: 'webp' };
    }
    return { mime: 'image/jpeg', quality: 0.92, ext: 'jpg' };
  }

  async function exportCroppedImage(session) {
    const { sx, sy, sw, sh } = computeSourceCropRect(session);
    const { outW, outH } = computeOutputDimensions(sw, sh, session.maxOutputEdge);
    const outCanvas = document.createElement('canvas');
    outCanvas.width = outW;
    outCanvas.height = outH;
    const ctx = outCanvas.getContext('2d');
    if (!ctx) throw new Error('Canvas export is unavailable in this browser.');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(session.rotatedCanvas, sx, sy, sw, sh, 0, 0, outW, outH);

    const blob = await new Promise((resolve) => {
      if (session.outputQuality !== undefined) {
        outCanvas.toBlob(resolve, session.outputMime, session.outputQuality);
      } else {
        outCanvas.toBlob(resolve, session.outputMime);
      }
    });
    if (!blob) throw new Error('Failed to generate cropped image.');

    const baseName = (session.file.name || 'image').replace(/\.[^.]+$/, '');
    const fileName = `${baseName}.${session.outputExt}`;
    const file = new File([blob], fileName, { type: blob.type || session.outputMime });

    return {
      file,
      blob: file,
      width: outW,
      height: outH,
      name: fileName,
      originalWidth: session.originalWidth,
      originalHeight: session.originalHeight,
      aspectRatioLabel: session.aspectKey
    };
  }

  function cleanupSession() {
    if (!activeSession) return;
    closeBitmapOrImage(activeSession.source);
    activeSession = null;
  }

  async function openCropper(file, options = {}) {
    validateRawImageFile(file);
    const modal = ensureDialog();
    cleanupSession();

    const source = await decodeImageWithOrientation(file);
    const origW = source.naturalWidth || source.width;
    const origH = source.naturalHeight || source.height;
    const format = determineOutputFormat(file, options);
    const maxOutputEdge = Number.isFinite(options.maxOutputEdge) && options.maxOutputEdge > 0
      ? options.maxOutputEdge
      : MAX_OUTPUT_EDGE;
    const defaultAspect = ASPECT_PRESETS.some((p) => p.key === options.defaultAspect)
      ? options.defaultAspect
      : 'original';

    dialogEl.querySelector('#imageCropperKicker').textContent = options.kicker || 'IMAGE CROP EDITOR';
    dialogEl.querySelector('#imageCropperTitle').textContent = options.title || file.name || 'Adjust & Crop Image';
    dialogEl.querySelector('#cropperErrorMsg').hidden = true;

    return new Promise((resolve) => {
      activeSession = {
        file,
        source,
        originalWidth: origW,
        originalHeight: origH,
        rotation: 0,
        zoom: 1,
        defaultAspectKey: defaultAspect,
        aspectKey: defaultAspect,
        rotatedCanvas: buildRotatedCanvas(source, 0),
        maxOutputEdge,
        outputMime: format.mime,
        outputQuality: format.quality,
        outputExt: format.ext,
        imgRect: null,
        crop: null,
        resolve
      };

      if (!modal.open) modal.showModal();
      syncAspectButtons();
      window.requestAnimationFrame(() => {
        if (!activeSession) return;
        computeImageRect(true);
        fitCropBoxToAspect();
        renderStageAndPreview();
      });
    });
  }

  function attachInput(target, options = {}) {
    const input = typeof target === 'string' ? document.querySelector(target) : target;
    if (!input || input.dataset.cropperAttached === 'true') return;
    input.dataset.cropperAttached = 'true';
    input.addEventListener('change', async (event) => {
      const files = [...(input.files || [])];
      if (!files.length) return;
      if (typeof options.onFilesSelected === 'function') {
        await options.onFilesSelected(files, input, event);
      }
    });
  }

  global.PortfolioImageCropper = Object.freeze({
    openCropper,
    attachInput,
    validateRawImageFile,
    ASPECT_PRESETS
  });
})(window);
