import { normalizeYaw, clamp, slugify } from './utils.js';

const ACCEPTED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/avif']);
const DB_NAME = 'panoforge-projects';
const DB_STORE = 'projects';
const PROJECT_KEY = 'current';

const state = {
  scenes: [],
  floorPlans: [],
  selectedSceneId: null,
  selectedTool: 'navigate',
  yaw: 0,
  pitch: 0,
  fov: 82,
  publish: {
    provider: 'static-hosting',
    endpoint: '',
    token: '',
    lastPackage: null,
  },
};

const app = document.querySelector('#app');
app.innerHTML = `
  <header class="topbar">
    <div class="brand">
      <span class="brand-mark">PF</span>
      <div>
        <strong>PanoForge</strong>
        <small>Lossless 360° tour creator</small>
      </div>
    </div>
    <nav class="top-actions" aria-label="Primary actions">
      <button id="importButton" class="button primary">Import 360s</button>
      <button id="saveButton" class="button">Save Project</button>
      <button id="exportButton" class="button success">Export Offline HTML</button>
      <button id="publishButton" class="button ghost">Cloud Publish</button>
    </nav>
  </header>

  <main class="workspace">
    <aside class="panel scenes-panel" aria-label="Scenes">
      <section class="dropzone" id="dropzone" tabindex="0" role="button" aria-label="Drop 360 images or select files">
        <input id="fileInput" type="file" accept="image/jpeg,image/png,image/webp,image/avif" multiple hidden />
        <div class="drop-icon">◎</div>
        <h2>Drop panoramic images</h2>
        <p>Imports original bytes as-is. No resizing, no recompression.</p>
        <span>JPG · PNG · WebP · AVIF</span>
      </section>
      <div class="panel-heading">
        <h2>Scenes</h2>
        <button id="addFolderButton" class="icon-button" title="Create scene group">＋</button>
      </div>
      <ol id="sceneList" class="scene-list"></ol>
    </aside>

    <section class="stage-shell">
      <div class="stage-toolbar" role="toolbar" aria-label="Editor tools">
        <button class="tool active" data-tool="navigate">Navigate</button>
        <button class="tool" data-tool="link">Scene link</button>
        <button class="tool" data-tool="media">Media hotspot</button>
        <button class="tool" data-tool="audio">Narration</button>
        <button class="tool" data-tool="info">Info card</button>
        <button class="tool" data-tool="floorplan">Floor plan pin</button>
        <button class="tool" data-tool="map">Map pin</button>
        <button class="tool" data-tool="action">Action</button>
      </div>
      <div id="viewer" class="viewer" aria-label="360 panorama viewer">
        <canvas id="panoCanvas"></canvas>
        <div id="hotspotLayer" class="hotspot-layer"></div>
        <div id="emptyState" class="empty-state">
          <h1>Create immersive virtual tours in minutes</h1>
          <p>Drag in high-resolution equirectangular panoramas, add hotspots on the sphere, then export a self-contained offline tour that preserves every original pixel.</p>
          <button class="button primary" id="emptyImportButton">Import your first panorama</button>
        </div>
        <div class="viewer-hud">
          <button id="vrButton" class="hud-button">Enter VR</button>
          <button id="resetViewButton" class="hud-button">Reset view</button>
          <span id="qualityBadge">Original quality</span>
        </div>
      </div>
      <div class="timeline" aria-label="Tour flow">
        <div>
          <strong>Tour flow</strong>
          <span>Drag scenes to reorder. Link hotspots create smooth cross-fades.</span>
        </div>
        <div id="flowRail" class="flow-rail"></div>
      </div>
    </section>

    <aside class="panel inspector" aria-label="Inspector">
      <div class="panel-heading"><h2>Inspector</h2></div>
      <div id="inspectorContent"></div>
      <div class="panel-heading"><h2>Floor plans & maps</h2></div>
      <label class="upload-card">
        <input id="floorPlanInput" type="file" accept="image/*" hidden />
        <span>＋ Add floor plan / map overlay</span>
        <small>Attach pins to scenes for lobby maps, GPS maps, or multi-level plans.</small>
      </label>
      <div id="floorPlanList" class="floor-plan-list"></div>
      <div class="panel-heading"><h2>Cloud publishing</h2></div>
      <div class="publish-card">
        <label>Provider
          <select id="providerSelect">
            <option value="static-hosting">Static hosting</option>
            <option value="s3-compatible">S3-compatible bucket</option>
            <option value="webdav">WebDAV</option>
            <option value="ftp">FTP/SFTP handoff</option>
          </select>
        </label>
        <label>Endpoint
          <input id="endpointInput" placeholder="https://uploads.example.com/tours" />
        </label>
        <label>Publish token
          <input id="tokenInput" type="password" placeholder="Optional API token" />
        </label>
        <p id="publishStatus">Export first, then upload the generated offline package to your cloud target.</p>
      </div>
    </aside>
  </main>

  <template id="hotspotTemplate">
    <button class="hotspot" type="button"><span></span></button>
  </template>
`;

const els = {
  fileInput: document.querySelector('#fileInput'),
  importButton: document.querySelector('#importButton'),
  emptyImportButton: document.querySelector('#emptyImportButton'),
  dropzone: document.querySelector('#dropzone'),
  sceneList: document.querySelector('#sceneList'),
  viewer: document.querySelector('#viewer'),
  canvas: document.querySelector('#panoCanvas'),
  hotspotLayer: document.querySelector('#hotspotLayer'),
  emptyState: document.querySelector('#emptyState'),
  flowRail: document.querySelector('#flowRail'),
  inspector: document.querySelector('#inspectorContent'),
  qualityBadge: document.querySelector('#qualityBadge'),
  floorPlanInput: document.querySelector('#floorPlanInput'),
  floorPlanList: document.querySelector('#floorPlanList'),
  providerSelect: document.querySelector('#providerSelect'),
  endpointInput: document.querySelector('#endpointInput'),
  tokenInput: document.querySelector('#tokenInput'),
  publishStatus: document.querySelector('#publishStatus'),
};

const renderer = createPanoramaRenderer(els.canvas);
const debouncedPersist = debounce(() => persistProject().catch(console.error), 700);

wireEvents();
restoreProject().then(render).catch(() => render());

function wireEvents() {
  els.importButton.addEventListener('click', () => els.fileInput.click());
  els.emptyImportButton.addEventListener('click', () => els.fileInput.click());
  els.dropzone.addEventListener('click', () => els.fileInput.click());
  els.dropzone.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') els.fileInput.click();
  });
  els.fileInput.addEventListener('change', (event) => importFiles([...event.target.files]));

  for (const name of ['dragenter', 'dragover']) {
    window.addEventListener(name, (event) => {
      event.preventDefault();
      els.dropzone.classList.add('dragging');
    });
  }
  for (const name of ['dragleave', 'drop']) {
    window.addEventListener(name, (event) => {
      event.preventDefault();
      if (name === 'drop') importFiles([...event.dataTransfer.files]);
      els.dropzone.classList.remove('dragging');
    });
  }

  document.querySelectorAll('.tool').forEach((tool) => {
    tool.addEventListener('click', () => {
      state.selectedTool = tool.dataset.tool;
      document.querySelectorAll('.tool').forEach((node) => node.classList.toggle('active', node === tool));
    });
  });

  els.viewer.addEventListener('click', (event) => {
    if (event.target.closest('.hotspot') || !state.selectedSceneId || state.selectedTool === 'navigate') return;
    const rect = els.viewer.getBoundingClientRect();
    const yaw = ((event.clientX - rect.left) / rect.width - 0.5) * 360 + state.yaw;
    const pitch = (0.5 - (event.clientY - rect.top) / rect.height) * 120 + state.pitch;
    addHotspot({ yaw: normalizeYaw(yaw), pitch: clamp(pitch, -85, 85), type: state.selectedTool });
  });

  document.querySelector('#resetViewButton').addEventListener('click', () => {
    state.yaw = 0;
    state.pitch = 0;
    state.fov = 82;
    renderer.setView(state);
    renderHotspots();
  });
  document.querySelector('#vrButton').addEventListener('click', enterVrMode);
  document.querySelector('#saveButton').addEventListener('click', () => persistProject(true));
  document.querySelector('#exportButton').addEventListener('click', exportOfflineTour);
  document.querySelector('#publishButton').addEventListener('click', publishTour);
  els.floorPlanInput.addEventListener('change', (event) => importFloorPlan(event.target.files[0]));
  els.providerSelect.addEventListener('change', syncPublishSettings);
  els.endpointInput.addEventListener('input', syncPublishSettings);
  els.tokenInput.addEventListener('input', syncPublishSettings);
}

async function importFiles(files) {
  const images = files.filter((file) => ACCEPTED_IMAGE_TYPES.has(file.type));
  const created = await Promise.all(images.map(createSceneFromFile));
  state.scenes.push(...created);
  if (!state.selectedSceneId && created[0]) state.selectedSceneId = created[0].id;
  render();
  await persistProject();
}

async function createSceneFromFile(file) {
  const dimensions = await imageDimensions(file);
  return {
    id: crypto.randomUUID(),
    name: file.name.replace(/\.[^.]+$/, ''),
    fileName: file.name,
    mimeType: file.type || 'application/octet-stream',
    size: file.size,
    width: dimensions.width,
    height: dimensions.height,
    image: file,
    objectUrl: URL.createObjectURL(file),
    hotspots: [],
    audio: null,
    transition: 'crossfade',
  };
}

function render() {
  const selected = currentScene();
  els.emptyState.hidden = Boolean(selected);
  els.viewer.classList.toggle('has-scene', Boolean(selected));
  if (selected) renderer.load(selected.objectUrl, state);
  renderSceneList();
  renderFlow();
  renderHotspots();
  renderInspector();
  renderFloorPlans();
  els.providerSelect.value = state.publish.provider;
  els.endpointInput.value = state.publish.endpoint;
  els.tokenInput.value = state.publish.token;
}

function renderSceneList() {
  els.sceneList.innerHTML = '';
  state.scenes.forEach((scene, index) => {
    const item = document.createElement('li');
    item.className = `scene-card ${scene.id === state.selectedSceneId ? 'active' : ''}`;
    item.draggable = true;
    item.innerHTML = `
      <img src="${scene.objectUrl}" alt="" />
      <div><strong>${escapeHtml(scene.name)}</strong><span>${scene.width}×${scene.height} · ${formatBytes(scene.size)}</span></div>
      <button class="icon-button" title="Delete scene">×</button>
    `;
    item.addEventListener('click', () => selectScene(scene.id));
    item.querySelector('button').addEventListener('click', (event) => {
      event.stopPropagation();
      removeScene(scene.id);
    });
    item.addEventListener('dragstart', (event) => event.dataTransfer.setData('text/plain', String(index)));
    item.addEventListener('dragover', (event) => event.preventDefault());
    item.addEventListener('drop', (event) => {
      event.preventDefault();
      const from = Number(event.dataTransfer.getData('text/plain'));
      reorderScene(from, index);
    });
    els.sceneList.append(item);
  });
}

function renderFlow() {
  els.flowRail.innerHTML = '';
  state.scenes.forEach((scene, index) => {
    const chip = document.createElement('button');
    chip.className = `flow-chip ${scene.id === state.selectedSceneId ? 'active' : ''}`;
    chip.textContent = `${index + 1}. ${scene.name}`;
    chip.addEventListener('click', () => selectScene(scene.id));
    els.flowRail.append(chip);
  });
}

function renderHotspots() {
  els.hotspotLayer.innerHTML = '';
  const scene = currentScene();
  if (!scene) return;
  scene.hotspots.forEach((hotspot) => {
    const position = projectHotspot(hotspot, state);
    if (!position.visible) return;
    const button = document.createElement('button');
    button.className = `hotspot hotspot-${hotspot.type}`;
    button.type = 'button';
    button.style.left = `${position.x}%`;
    button.style.top = `${position.y}%`;
    button.innerHTML = `<span>${hotspotIcon(hotspot.type)}</span><strong>${escapeHtml(hotspot.label)}</strong>`;
    button.addEventListener('click', () => activateHotspot(hotspot));
    els.hotspotLayer.append(button);
  });
}

function renderInspector() {
  const scene = currentScene();
  if (!scene) {
    els.inspector.innerHTML = `<p class="muted">Import a panorama to edit scene details, transitions, hotspots, narration, actions, and quality settings.</p>`;
    return;
  }
  els.inspector.innerHTML = `
    <label>Scene title<input id="sceneNameInput" value="${escapeAttribute(scene.name)}" /></label>
    <div class="metric-grid">
      <div><strong>${scene.width}×${scene.height}</strong><span>Resolution</span></div>
      <div><strong>${formatBytes(scene.size)}</strong><span>Original file</span></div>
      <div><strong>${scene.hotspots.length}</strong><span>Hotspots</span></div>
      <div><strong>${scene.transition}</strong><span>Transition</span></div>
    </div>
    <label>Transition
      <select id="transitionSelect">
        <option value="crossfade">Smooth cross-fade</option>
        <option value="zoom">Zoom through</option>
        <option value="instant">Instant</option>
      </select>
    </label>
    <label>Narration / ambient audio
      <input id="audioInput" type="file" accept="audio/*" />
    </label>
    <div class="hotspot-list">
      <h3>Interactive hotspots</h3>
      ${scene.hotspots.length ? scene.hotspots.map((hotspot) => hotspotEditor(hotspot)).join('') : '<p class="muted">Choose a tool and click the panorama to add one.</p>'}
    </div>
  `;
  els.inspector.querySelector('#sceneNameInput').addEventListener('input', (event) => {
    scene.name = event.target.value;
    renderSceneList();
    renderFlow();
    debouncedPersist();
  });
  const transitionSelect = els.inspector.querySelector('#transitionSelect');
  transitionSelect.value = scene.transition;
  transitionSelect.addEventListener('change', (event) => {
    scene.transition = event.target.value;
    debouncedPersist();
  });
  els.inspector.querySelector('#audioInput').addEventListener('change', async (event) => {
    const file = event.target.files[0];
    if (!file) return;
    scene.audio = {
      name: file.name,
      mimeType: file.type,
      size: file.size,
      blob: file,
    };
    renderInspector();
    await persistProject();
  });
  els.inspector.querySelectorAll('[data-hotspot-id]').forEach((node) => {
    const hotspot = scene.hotspots.find((item) => item.id === node.dataset.hotspotId);
    node.querySelector('[name="label"]').addEventListener('input', (event) => {
      hotspot.label = event.target.value;
      renderHotspots();
      debouncedPersist();
    });
    node.querySelector('[name="target"]').addEventListener('change', (event) => {
      hotspot.targetSceneId = event.target.value;
      debouncedPersist();
    });
    node.querySelector('[name="payload"]').addEventListener('input', (event) => {
      hotspot.payload = event.target.value;
      debouncedPersist();
    });
    node.querySelector('button').addEventListener('click', () => {
      scene.hotspots = scene.hotspots.filter((item) => item.id !== hotspot.id);
      render();
      debouncedPersist();
    });
  });
}

function hotspotEditor(hotspot) {
  const targetOptions = ['<option value="">None</option>', ...state.scenes.map((scene) => `<option value="${scene.id}" ${scene.id === hotspot.targetSceneId ? 'selected' : ''}>${escapeHtml(scene.name)}</option>`)].join('');
  return `
    <article class="hotspot-editor" data-hotspot-id="${hotspot.id}">
      <div><strong>${hotspotIcon(hotspot.type)} ${escapeHtml(hotspot.type)}</strong><button class="icon-button">×</button></div>
      <label>Label<input name="label" value="${escapeAttribute(hotspot.label)}" /></label>
      <label>Target scene<select name="target">${targetOptions}</select></label>
      <label>Action / media URL / note<textarea name="payload">${escapeHtml(hotspot.payload || '')}</textarea></label>
    </article>
  `;
}

function addHotspot(base) {
  const scene = currentScene();
  const defaultTarget = state.scenes.find((candidate) => candidate.id !== scene.id)?.id || '';
  scene.hotspots.push({
    id: crypto.randomUUID(),
    label: defaultLabel(base.type),
    targetSceneId: base.type === 'link' ? defaultTarget : '',
    payload: '',
    ...base,
  });
  render();
  debouncedPersist();
}

function activateHotspot(hotspot) {
  if (hotspot.type === 'link' && hotspot.targetSceneId) {
    const scene = currentScene();
    els.viewer.dataset.transition = scene?.transition || 'crossfade';
    window.setTimeout(() => delete els.viewer.dataset.transition, 420);
    selectScene(hotspot.targetSceneId);
    return;
  }
  if (hotspot.payload && /^https?:\/\//i.test(hotspot.payload)) window.open(hotspot.payload, '_blank', 'noopener,noreferrer');
  else alert(`${hotspot.label}${hotspot.payload ? `\n\n${hotspot.payload}` : ''}`);
}

function selectScene(id) {
  state.selectedSceneId = id;
  state.yaw = 0;
  state.pitch = 0;
  render();
  debouncedPersist();
}

function removeScene(id) {
  const scene = state.scenes.find((item) => item.id === id);
  if (scene?.objectUrl) URL.revokeObjectURL(scene.objectUrl);
  state.scenes = state.scenes.filter((item) => item.id !== id);
  state.scenes.forEach((item) => item.hotspots = item.hotspots.filter((hotspot) => hotspot.targetSceneId !== id));
  if (state.selectedSceneId === id) state.selectedSceneId = state.scenes[0]?.id || null;
  render();
  debouncedPersist();
}

function reorderScene(from, to) {
  if (from === to || from < 0 || to < 0) return;
  const [scene] = state.scenes.splice(from, 1);
  state.scenes.splice(to, 0, scene);
  render();
  debouncedPersist();
}

async function importFloorPlan(file) {
  if (!file) return;
  state.floorPlans.push({ id: crypto.randomUUID(), name: file.name, blob: file, objectUrl: URL.createObjectURL(file), pins: [] });
  renderFloorPlans();
  await persistProject();
}

function renderFloorPlans() {
  els.floorPlanList.innerHTML = state.floorPlans.map((plan) => `
    <article class="floor-plan-card">
      <img src="${plan.objectUrl}" alt="${escapeAttribute(plan.name)}" />
      <strong>${escapeHtml(plan.name)}</strong>
      <small>${plan.pins.length} scene pins</small>
    </article>
  `).join('');
}

function syncPublishSettings() {
  state.publish.provider = els.providerSelect.value;
  state.publish.endpoint = els.endpointInput.value;
  state.publish.token = els.tokenInput.value;
  debouncedPersist();
}

async function exportOfflineTour() {
  if (!state.scenes.length) return alert('Import at least one panorama before exporting.');
  els.qualityBadge.textContent = 'Packaging originals…';
  const payload = await buildTourPayload();
  const html = renderExportHtml(payload);
  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
  state.publish.lastPackage = blob;
  downloadBlob(blob, `${slugify(payload.title)}-offline-tour.html`);
  els.qualityBadge.textContent = 'Lossless offline export ready';
  els.publishStatus.textContent = 'Offline HTML package generated. It can be opened without internet and uploaded to any static host.';
}

async function publishTour() {
  if (!state.publish.lastPackage) await exportOfflineTour();
  const provider = state.publish.provider.replace('-', ' ');
  els.publishStatus.textContent = `Ready for ${provider}: upload the generated offline HTML to ${state.publish.endpoint || 'your cloud destination'}.`;
}

async function buildTourPayload() {
  const scenes = await Promise.all(state.scenes.map(async (scene) => ({
    id: scene.id,
    name: scene.name,
    fileName: scene.fileName,
    mimeType: scene.mimeType,
    width: scene.width,
    height: scene.height,
    imageDataUrl: await blobToDataUrl(scene.image),
    hotspots: scene.hotspots,
    audio: scene.audio ? { name: scene.audio.name, mimeType: scene.audio.mimeType, dataUrl: await blobToDataUrl(scene.audio.blob) } : null,
    transition: scene.transition,
  })));
  const floorPlans = await Promise.all(state.floorPlans.map(async (plan) => ({
    id: plan.id,
    name: plan.name,
    imageDataUrl: await blobToDataUrl(plan.blob),
    pins: plan.pins,
  })));
  return { title: scenes[0]?.name || 'Virtual Tour', scenes, floorPlans, createdAt: new Date().toISOString() };
}

function renderExportHtml(payload) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(payload.title)} — Virtual Tour</title><style>${exportCss()}</style></head><body><div id="tour"></div><script type="application/json" id="tour-data">${escapeHtml(JSON.stringify(payload))}</script><script>${exportRuntime()}</script></body></html>`;
}

async function persistProject(showToast = false) {
  const db = await openDb();
  const record = await buildTourPayload();
  await dbPut(db, { id: PROJECT_KEY, record, publish: state.publish, selectedSceneId: state.selectedSceneId });
  if (showToast) els.qualityBadge.textContent = 'Project saved locally';
}

async function restoreProject() {
  const db = await openDb();
  const saved = await dbGet(db, PROJECT_KEY);
  if (!saved?.record?.scenes) return;
  state.publish = { ...state.publish, ...saved.publish };
  state.selectedSceneId = saved.selectedSceneId || saved.record.scenes[0]?.id || null;
  state.scenes = await Promise.all(saved.record.scenes.map(async (scene) => {
    const image = dataUrlToBlob(scene.imageDataUrl, scene.fileName);
    return { ...scene, image, objectUrl: URL.createObjectURL(image), audio: scene.audio ? { ...scene.audio, blob: dataUrlToBlob(scene.audio.dataUrl, scene.audio.name) } : null };
  }));
  state.floorPlans = await Promise.all((saved.record.floorPlans || []).map(async (plan) => {
    const blob = dataUrlToBlob(plan.imageDataUrl, plan.name);
    return { ...plan, blob, objectUrl: URL.createObjectURL(blob) };
  }));
}

function createPanoramaRenderer(canvas) {
  const ctx = canvas.getContext('2d', { alpha: false });
  const image = new Image();
  image.decoding = 'async';
  let dragging = false;
  let last = { x: 0, y: 0 };

  image.addEventListener('load', draw);
  canvas.addEventListener('pointerdown', (event) => {
    dragging = true;
    canvas.setPointerCapture(event.pointerId);
    last = { x: event.clientX, y: event.clientY };
  });
  canvas.addEventListener('pointermove', (event) => {
    if (!dragging) return;
    state.yaw = normalizeYaw(state.yaw - (event.clientX - last.x) * 0.14);
    state.pitch = clamp(state.pitch + (event.clientY - last.y) * 0.11, -75, 75);
    last = { x: event.clientX, y: event.clientY };
    draw();
    renderHotspots();
  });
  canvas.addEventListener('pointerup', () => dragging = false);
  canvas.addEventListener('wheel', (event) => {
    event.preventDefault();
    state.fov = clamp(state.fov + Math.sign(event.deltaY) * 4, 35, 110);
    draw();
    renderHotspots();
  }, { passive: false });
  window.addEventListener('resize', draw);

  function load(src, view) {
    Object.assign(state, { yaw: view.yaw, pitch: view.pitch, fov: view.fov });
    if (image.src !== src) image.src = src;
    else draw();
  }

  function setView(view) {
    Object.assign(state, view);
    draw();
  }

  function draw() {
    const rect = canvas.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.round(rect.width * dpr));
    canvas.height = Math.max(1, Math.round(rect.height * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#07111f';
    ctx.fillRect(0, 0, rect.width, rect.height);
    if (!image.complete || !image.naturalWidth) return;
    const visibleWidth = image.naturalWidth * (state.fov / 360);
    const sx = ((state.yaw / 360 + 0.5) * image.naturalWidth - visibleWidth / 2 + image.naturalWidth) % image.naturalWidth;
    const sy = clamp((0.5 - state.pitch / 180) * image.naturalHeight - image.naturalHeight * 0.32, 0, image.naturalHeight * 0.36);
    const sw = visibleWidth;
    const sh = image.naturalHeight * 0.64;
    if (sx + sw <= image.naturalWidth) {
      ctx.drawImage(image, sx, sy, sw, sh, 0, 0, rect.width, rect.height);
    } else {
      const first = image.naturalWidth - sx;
      const firstRatio = first / sw;
      ctx.drawImage(image, sx, sy, first, sh, 0, 0, rect.width * firstRatio, rect.height);
      ctx.drawImage(image, 0, sy, sw - first, sh, rect.width * firstRatio, 0, rect.width * (1 - firstRatio), rect.height);
    }
  }

  return { load, setView };
}

function projectHotspot(hotspot, view) {
  let deltaYaw = normalizeYaw(hotspot.yaw - view.yaw);
  if (deltaYaw > 180) deltaYaw -= 360;
  const x = 50 + (deltaYaw / view.fov) * 100;
  const y = 50 - ((hotspot.pitch - view.pitch) / 120) * 100;
  return { x, y, visible: x > -8 && x < 108 && y > -10 && y < 110 };
}

async function enterVrMode() {
  if (!navigator.xr) {
    alert('WebXR is not available in this browser. Exported tours still include a mobile-friendly stereo VR fallback.');
    return;
  }
  try {
    const supported = await navigator.xr.isSessionSupported('immersive-vr');
    if (!supported) throw new Error('VR session is not supported on this device.');
    await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor', 'bounded-floor'] });
    els.qualityBadge.textContent = 'WebXR session started';
  } catch (error) {
    alert(error.message);
  }
}

function exportRuntime() {
  return `${normalizeYaw.toString()};${clamp.toString()};${escapeHtml.toString()};${projectHotspot.toString()};(${offlineTourApp.toString()})();`;
}

function offlineTourApp() {
  const payload = JSON.parse(document.querySelector('#tour-data').textContent);
  let scene = payload.scenes[0];
  let yaw = 0;
  let pitch = 0;
  let fov = 82;
  document.querySelector('#tour').innerHTML = '<canvas id="c"></canvas><div id="h"></div><aside id="drawer"></aside><button id="vr">VR</button>';
  const canvas = document.querySelector('#c');
  const ctx = canvas.getContext('2d', { alpha: false });
  const image = new Image();
  const hotspots = document.querySelector('#h');
  const drawer = document.querySelector('#drawer');
  let dragging = false;
  let last = { x: 0, y: 0 };
  image.onload = draw;
  function load(next) { scene = next; image.src = scene.imageDataUrl; renderDrawer(); renderHotspots(); if (scene.audio) new Audio(scene.audio.dataUrl).play().catch(() => {}); }
  function draw() {
    canvas.width = innerWidth * devicePixelRatio; canvas.height = innerHeight * devicePixelRatio; ctx.setTransform(devicePixelRatio,0,0,devicePixelRatio,0,0); ctx.fillStyle = '#050b14'; ctx.fillRect(0,0,innerWidth,innerHeight);
    if (!image.naturalWidth) return;
    const sw = image.naturalWidth * (fov / 360); const sx = ((yaw / 360 + 0.5) * image.naturalWidth - sw / 2 + image.naturalWidth) % image.naturalWidth; const sy = Math.max(0, Math.min((0.5 - pitch / 180) * image.naturalHeight - image.naturalHeight * 0.32, image.naturalHeight * 0.36)); const sh = image.naturalHeight * 0.64;
    if (sx + sw <= image.naturalWidth) ctx.drawImage(image, sx, sy, sw, sh, 0, 0, innerWidth, innerHeight); else { const first = image.naturalWidth - sx; const ratio = first / sw; ctx.drawImage(image, sx, sy, first, sh, 0, 0, innerWidth * ratio, innerHeight); ctx.drawImage(image, 0, sy, sw - first, sh, innerWidth * ratio, 0, innerWidth * (1 - ratio), innerHeight); }
  }
  function renderDrawer() { drawer.innerHTML = '<h1>' + escapeHtml(payload.title) + '</h1>' + payload.scenes.map((s) => '<button>' + escapeHtml(s.name) + '</button>').join(''); [...drawer.querySelectorAll('button')].forEach((b, i) => b.onclick = () => load(payload.scenes[i])); }
  function renderHotspots() { hotspots.innerHTML = ''; scene.hotspots.forEach((spot) => { const p = projectHotspot(spot, { yaw, pitch, fov }); if (!p.visible) return; const b = document.createElement('button'); b.className = 'spot'; b.style.left = p.x + '%'; b.style.top = p.y + '%'; b.textContent = spot.label; b.onclick = () => { const target = payload.scenes.find((s) => s.id === spot.targetSceneId); if (target) load(target); else if (spot.payload && /^https?:/.test(spot.payload)) open(spot.payload, '_blank'); else alert((spot.label || '') + (spot.payload ? '\n\n' + spot.payload : '')); }; hotspots.append(b); }); }
  canvas.onpointerdown = (e) => { dragging = true; last = { x: e.clientX, y: e.clientY }; };
  canvas.onpointermove = (e) => { if (!dragging) return; yaw = normalizeYaw(yaw - (e.clientX - last.x) * .14); pitch = clamp(pitch + (e.clientY - last.y) * .11, -75, 75); last = { x: e.clientX, y: e.clientY }; draw(); renderHotspots(); };
  canvas.onpointerup = () => dragging = false;
  canvas.onwheel = (e) => { e.preventDefault(); fov = clamp(fov + Math.sign(e.deltaY) * 4, 35, 110); draw(); renderHotspots(); };
  addEventListener('resize', () => { draw(); renderHotspots(); });
  document.querySelector('#vr').onclick = async () => { if (navigator.xr) await navigator.xr.requestSession('immersive-vr', { optionalFeatures: ['local-floor'] }).catch((error) => alert(error.message)); else document.body.classList.toggle('stereo'); };
  load(scene);
}

function exportCss() {
  return `html,body,#tour{height:100%;margin:0;background:#050b14;color:white;font-family:Inter,system-ui,sans-serif;overflow:hidden}canvas{width:100%;height:100%;touch-action:none}.spot{position:absolute;transform:translate(-50%,-50%);border:0;border-radius:999px;background:#20d3ff;color:#00101a;padding:.7rem 1rem;font-weight:800;box-shadow:0 12px 40px #0008}#h{position:absolute;inset:0;pointer-events:none}#h>*{pointer-events:auto}#drawer{position:absolute;left:1rem;top:1rem;max-width:18rem;padding:1rem;border:1px solid #ffffff24;border-radius:1.2rem;background:#07111fcc;backdrop-filter:blur(18px)}#drawer button{display:block;width:100%;margin:.4rem 0;padding:.7rem;border:0;border-radius:.8rem;background:#ffffff18;color:white;text-align:left}#vr{position:absolute;right:1rem;bottom:1rem;border:0;border-radius:999px;padding:.9rem 1.2rem;background:#7c3cff;color:white;font-weight:900}.stereo canvas{clip-path:inset(0 50% 0 0)}.stereo:after{content:'';position:absolute;inset:0 0 0 50%;background:inherit}`;
}

function currentScene() { return state.scenes.find((scene) => scene.id === state.selectedSceneId) || null; }
function defaultLabel(type) { return ({ link: 'Go to scene', media: 'Open media', audio: 'Play narration', info: 'More info', floorplan: 'Floor plan', map: 'Map point', action: 'Action' })[type] || 'Hotspot'; }
function hotspotIcon(type) { return ({ link: '↗', media: '▶', audio: '♪', info: 'i', floorplan: '⌂', map: '⌖', action: '⚡' })[type] || '•'; }
function debounce(fn, wait) { let handle; return (...args) => { clearTimeout(handle); handle = setTimeout(() => fn(...args), wait); }; }
function escapeHtml(value = '') { return String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;' })[char]); }
function escapeAttribute(value = '') { return escapeHtml(value).replace(/`/g, '&#096;'); }
function formatBytes(bytes) { const units = ['B', 'KB', 'MB', 'GB']; let value = bytes; let unit = 0; while (value > 1024 && unit < units.length - 1) { value /= 1024; unit++; } return `${value.toFixed(unit ? 1 : 0)} ${units[unit]}`; }
function blobToDataUrl(blob) { return new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = reject; reader.readAsDataURL(blob); }); }
function dataUrlToBlob(dataUrl, name = 'asset') { const [header, data] = dataUrl.split(','); const mime = header.match(/data:([^;]+)/)?.[1] || 'application/octet-stream'; const bytes = Uint8Array.from(atob(data), (char) => char.charCodeAt(0)); return new File([bytes], name, { type: mime }); }
function imageDimensions(file) { return new Promise((resolve) => { const url = URL.createObjectURL(file); const img = new Image(); img.onload = () => { resolve({ width: img.naturalWidth, height: img.naturalHeight }); URL.revokeObjectURL(url); }; img.onerror = () => resolve({ width: 0, height: 0 }); img.src = url; }); }
function downloadBlob(blob, name) { const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = name; link.click(); setTimeout(() => URL.revokeObjectURL(link.href), 5000); }
function openDb() { return new Promise((resolve, reject) => { const request = indexedDB.open(DB_NAME, 1); request.onupgradeneeded = () => request.result.createObjectStore(DB_STORE, { keyPath: 'id' }); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); }); }
function dbPut(db, value) { return new Promise((resolve, reject) => { const tx = db.transaction(DB_STORE, 'readwrite'); tx.objectStore(DB_STORE).put(value); tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); }); }
function dbGet(db, id) { return new Promise((resolve, reject) => { const tx = db.transaction(DB_STORE, 'readonly'); const request = tx.objectStore(DB_STORE).get(id); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); }); }

export { exportCss };
