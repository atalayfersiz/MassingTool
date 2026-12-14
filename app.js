/* Application Controller, State Management, Dock, Sidebar, Persistence & Export for GROUNDWORK Studio */
(function () {
  const STORAGE_KEY = 'groundwork_studio_v1';

  const prog = window.GROUNDWORK_PROGRAM;
  const eng = window.GROUNDWORK_ENGINE;
  const siteTools = window.GROUNDWORK_SITE_TOOLS;
  const site = window.GROUNDWORK_SITE;
  const catalog = prog.createCatalogSpaces();
  const catalogById = new Map(catalog.map(s => [s.id, s]));

  function cloneKeywords() {
    return prog.KEYWORDS.map(k => ({ ...k }));
  }

  function createDefaultPlane() {
    return {
      id: 'sec-A',
      name: 'A',
      kind: 'straight',
      cx: -2,
      cy: -22,
      angleDeg: 22,
      flipped: false,
      enabled: true,
      projDepth: 18,
      breaks: [],
      offsets: [0],
      points: null
    };
  }

  function normalizePlane(raw) {
    const def = createDefaultPlane();
    const kind = (raw && (raw.kind === 'offset' || raw.kind === 'aligned')) ? raw.kind : 'straight';
    const cx = raw && Number.isFinite(Number(raw.cx)) ? Math.round(Number(raw.cx) * 100) / 100 : def.cx;
    const cy = raw && Number.isFinite(Number(raw.cy)) ? Math.round(Number(raw.cy) * 100) / 100 : def.cy;
    const angleDeg = raw && Number.isFinite(Number(raw.angleDeg)) ? Math.round(Number(raw.angleDeg) * 10) / 10 : def.angleDeg;
    let breaks = [];
    let offsets = [0];
    if (kind === 'offset') {
      breaks = Array.isArray(raw && raw.breaks) && raw.breaks.length
        ? raw.breaks.map(Number).filter(Number.isFinite).map(v => Math.round(v * 100) / 100).sort((a, b) => a - b)
        : [0];
      offsets = [];
      for (let i = 0; i < breaks.length + 1; i++) {
        const val = Array.isArray(raw && raw.offsets) && Number.isFinite(Number(raw.offsets[i]))
          ? Math.round(Number(raw.offsets[i]) * 100) / 100
          : (i * 12);
        offsets.push(val);
      }
    }
    let points = null;
    if (kind === 'aligned' && Array.isArray(raw && raw.points) && raw.points.length >= 3) {
      points = raw.points.map(p => ({
        x: Math.round((Number(p && p.x) || 0) * 100) / 100,
        y: Math.round((Number(p && p.y) || 0) * 100) / 100
      }));
    }
    return {
      id: (raw && raw.id) ? String(raw.id) : ('sec-' + Date.now() + '-' + Math.random().toString(36).slice(2, 4)),
      name: (raw && raw.name) ? String(raw.name) : 'A',
      kind: (kind === 'aligned' && (!points || points.length < 3)) ? 'straight' : kind,
      cx,
      cy,
      angleDeg,
      flipped: !!(raw && raw.flipped),
      enabled: raw && raw.enabled !== undefined ? !!raw.enabled : true,
      projDepth: raw && Number.isFinite(Number(raw.projDepth)) ? Math.max(2, Math.min(80, Number(raw.projDepth))) : 18,
      breaks,
      offsets,
      points
    };
  }

  function createDefaultState() {
    return {
      theme: 'light',
      layout: 'split',
      tool: 'select',
      renderMode: 'performance',
      liveSync: true,
      climateSubTab: 'water',
      dockSort: 'program',
      useGross: false,
      sidebarTab: 'selected',
      sidebarOpen: true,
      dockOpen: true,
      keywords: cloneKeywords(),
      volumes: [],
      customSpaces: [],
      selectedIds: [],
      selectedItem: null,
      multiSelected: { volumes: [], terrain: [], circulation: [], slab: [], canopy: [], tree: [], waterway: [], waternode: [], annotation: [], dim: [] },
      planes: [createDefaultPlane()],
      activePlaneId: 'sec-A',
      planRotationDeg: 0,
      dimensions: [],
      annotations: [],
      terrainMods: [],
      circulations: [],
      slabs: [],
      canopies: [],
      placedTrees: [],
      waterways: [],
      waterNodes: [],
      terrainDrawShape: 'rect',
      sectionDrawMode: 'straight',
      treeDrawKind: 'canopy',
      treeDrawRadius: 3.4,
      waterDrawMode: 'line',
      waterLineKind: 'swale',
      waterNodeKind: 'cistern',
      rainConfig: { intensityMmHr: 50, durationHr: 1.0, annualMm: 1600 },
      sunConfig: { dayOfYear: 355, hour: 10.5, preset: 'winter' },
      googleEarthOpacity: 0.65,
      objectOpacity: 0.72,
      inputMode: 'auto',
      view3dProjection: 'perspective',
      view3dDisplayMode: 'shaded',
      refImages: [],
      refImagesVisible: true,
      refImagesToolbarOpen: false,
      selectedRefImageId: null,
      dimStyle: {
        tick: 'slash',
        lineStyle: 'solid',
        textPos: 'above',
        fontSize: 11,
        color: 'ink',
        precision: 2,
        extLines: true
      },
      savedViews: { plan: [], view3d: [], section: [] },
      layerColors: {},
      layers: {
        googleEarth: true,
        siteBoundary: true,
        contours: true,
        roads: true,
        waterways: true,
        buildings: true,
        plotBuildings: false,
        trees: true,
        slabs: true,
        canopies: true,
        cutFill: true,
        sectionCutFill: true,
        sectionCutFillStyle: 'both',      // 'both' | 'color' | 'hatch'
        sectionCutFillBadges: true,
        sectionOrigGround: true,
        sectionEarthHatch: true,
        translucentTerrain: false,
        rectDims: true,
        annotations: true,
        planKeywords: true,
        clipFillCap: true,
        transparentBubbles: true,
        labels3d: true,
        snap: true,
        rainwater: false,
        waterSystem: true,
        sun: false
      },
      iterations: [],
      nextGroupNum: 1,
      nextZOrder: 1,
      nextCustomNum: 1
    };
  }

  const DEFAULT_LAYER_COLORS_LIGHT = {
    siteBoundary: '#24221f',
    contours: '#857d6e',
    roads: '#b9b09d',
    waterways: '#7395ab',
    buildings: '#9c9587',
    trees: '#6a8262',
    terrain: '#d6d0c2',
    cut: '#b85d43',
    fill: '#c9a252',
    padWall: '#575249',
    sectionLine: '#22201d',
    rainwater: '#2c76a8'
  };
  const DEFAULT_LAYER_COLORS_DARK = {
    siteBoundary: '#dfd9cc',
    contours: '#a49c8d',
    roads: '#787166',
    waterways: '#6187a0',
    buildings: '#7d776c',
    trees: '#7e9478',
    terrain: '#4b4842',
    cut: '#d47a61',
    fill: '#d8b463',
    padWall: '#9a9284',
    sectionLine: '#ece8df',
    rainwater: '#69b3e7'
  };

  function getDefaultLayerColors(theme) {
    return theme === 'dark' ? DEFAULT_LAYER_COLORS_DARK : DEFAULT_LAYER_COLORS_LIGHT;
  }

  function getLayerColor(key) {
    const custom = state && state.layerColors && state.layerColors[key];
    if (custom && /^#[0-9a-f]{6}$/i.test(custom)) return custom;
    const defs = getDefaultLayerColors(state ? state.theme : 'light');
    return defs[key] || '#6d685f';
  }

  let state = loadInitialState();
  let undoStack = [];
  let redoStack = [];
  let kwSearch = '';
  let _persistTimer = null;
  let _persistDirty = false;
  let _viewsDirty = false;
  let _lastDockSig = '';
  let _lastSecHudSig = '';
  let _sunAnimTimer = null;

  function normalizeVolume(v) {
    const locked = prog.isAreaLocked(v);
    const roof = eng.getRoofSpec(v);
    const wr = (v && v.waterRoute && typeof v.waterRoute === 'object')
      ? { mode: ['auto', 'manual', 'none'].includes(v.waterRoute.mode) ? v.waterRoute.mode : 'auto', targetId: v.waterRoute.targetId || null }
      : { mode: 'auto', targetId: null };
    return {
      ...v,
      areaLocked: locked,
      freeResize: !locked,
      floors: Math.max(1, v.floors || 1),
      floorHeight: v.floorHeight || prog.DEFAULT_FLOOR_HEIGHT,
      roofType: roof.type,
      roofAngle: roof.angle,
      roofDir: roof.dir,
      roofOverhang: roof.overhang,
      foundationMode: v && v.foundationMode === 'posts' ? 'posts' : 'fill',
      postSpacing: v && Number.isFinite(Number(v.postSpacing)) ? Math.max(1.8, Math.min(8, Number(v.postSpacing))) : 3.5,
      waterRoute: wr,
      splitRootId: v && v.splitRootId ? String(v.splitRootId) : null,
      splitIndex: v && Number.isFinite(Number(v.splitIndex)) ? Number(v.splitIndex) : null,
      baseRef: v && v.baseRef ? String(v.baseRef) : null,
      baseName: v && v.baseName ? String(v.baseName) : null,
      baseShort: v && v.baseShort ? String(v.baseShort) : null,
      mergedParts: Array.isArray(v && v.mergedParts) && v.mergedParts.length >= 2
        ? v.mergedParts.map(p => ({ ...p }))
        : null
    };
  }

  function _mergeSharedIterations(localList) {
    const shared = Array.isArray(window.GROUNDWORK_SHARED_ITERATIONS) ? window.GROUNDWORK_SHARED_ITERATIONS : [];
    const byId = new Map();
    const out = [];
    for (const sItem of shared) {
      if (!sItem || !sItem.id) continue;
      const copy = { ...sItem, shared: true };
      byId.set(copy.id, copy);
      out.push(copy);
    }
    for (const lItem of (Array.isArray(localList) ? localList : [])) {
      if (!lItem || !lItem.id) continue;
      if (!byId.has(lItem.id)) {
        out.push(lItem);
      }
    }
    return out;
  }

  function loadInitialState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.volumes) && Array.isArray(parsed.planes)) {
          return normalizeState(parsed);
        }
      }
    } catch (_) {}
    const def = createDefaultState();
    def.iterations = _mergeSharedIterations([]);
    return def;
  }

  function emptyMultiSelected() {
    return { volumes: [], terrain: [], circulation: [], slab: [], canopy: [], tree: [], waterway: [], waternode: [], annotation: [], dim: [] };
  }

  function normalizeState(s) {
    const def = createDefaultState();
    const layersMerged = { ...def.layers, ...(s.layers || {}) };
    if (s && s.layers && s.layers.sectionCutFill === undefined && s.layers.cutFill === false) {
      layersMerged.sectionCutFill = false;
    }
    if (!['both', 'color', 'hatch'].includes(layersMerged.sectionCutFillStyle)) {
      layersMerged.sectionCutFillStyle = 'both';
    }
    const rawOp = s && Number.isFinite(Number(s.objectOpacity))
      ? Math.max(0.15, Math.min(1, Number(s.objectOpacity)))
      : (layersMerged.transparentBubbles === false ? 1.0 : def.objectOpacity);
    layersMerged.transparentBubbles = rawOp < 0.995;
    return {
      ...def,
      ...s,
      renderMode: s.renderMode === 'presentation' ? 'presentation' : 'performance',
      liveSync: s.liveSync !== false,
      climateSubTab: s.climateSubTab === 'sun' ? 'sun' : 'water',
      planRotationDeg: Number.isFinite(Number(s.planRotationDeg)) ? Number(s.planRotationDeg) : 0,
      googleEarthOpacity: Number.isFinite(Number(s.googleEarthOpacity)) ? Math.max(0.05, Math.min(1, Number(s.googleEarthOpacity))) : 0.65,
      objectOpacity: Math.round(rawOp * 100) / 100,
      inputMode: ['auto', 'trackpad', 'mouse'].includes(s.inputMode) ? s.inputMode : 'auto',
      view3dProjection: s.view3dProjection === 'parallel' ? 'parallel' : 'perspective',
      view3dDisplayMode: s.view3dDisplayMode === 'arctic' ? 'arctic' : 'shaded',
      refImages: Array.isArray(s.refImages) ? s.refImages.map(normalizeRefImage) : [],
      refImagesVisible: s.refImagesVisible !== false,
      refImagesToolbarOpen: !!s.refImagesToolbarOpen,
      selectedRefImageId: s.selectedRefImageId || null,
      savedViews: {
        plan: Array.isArray(s.savedViews && s.savedViews.plan) ? s.savedViews.plan : [],
        view3d: Array.isArray(s.savedViews && s.savedViews.view3d) ? s.savedViews.view3d : [],
        section: Array.isArray(s.savedViews && s.savedViews.section) ? s.savedViews.section : []
      },
      layers: layersMerged,
      layerColors: (s.layerColors && typeof s.layerColors === 'object') ? { ...s.layerColors } : {},
      keywords: Array.isArray(s.keywords) && s.keywords.length ? s.keywords : def.keywords,
      planes: Array.isArray(s.planes) && s.planes.length ? s.planes.map(normalizePlane) : def.planes,
      volumes: Array.isArray(s.volumes) ? s.volumes.map(normalizeVolume) : [],
      customSpaces: Array.isArray(s.customSpaces) ? s.customSpaces.map(normalizeVolume) : [],
      selectedIds: Array.isArray(s.selectedIds) ? s.selectedIds : [],
      selectedItem: s.selectedItem && s.selectedItem.kind ? s.selectedItem : null,
      multiSelected: { ...emptyMultiSelected(), ...(s.multiSelected || {}) },
      dimensions: Array.isArray(s.dimensions) ? s.dimensions.map(normalizeDimension) : [],
      dimStyle: normalizeDimStyle(s.dimStyle),
      annotations: Array.isArray(s.annotations) ? s.annotations : [],
      terrainMods: Array.isArray(s.terrainMods) ? s.terrainMods.map(m => siteTools.normalizeTerrainMod(m)) : [],
      circulations: Array.isArray(s.circulations) ? s.circulations.map(c => siteTools.normalizeCirculation(c)) : [],
      slabs: Array.isArray(s.slabs) ? s.slabs.map(sl => siteTools.normalizeSlab(sl)) : [],
      canopies: Array.isArray(s.canopies) ? s.canopies.map(cn => siteTools.normalizeCanopy(cn)) : [],
      placedTrees: Array.isArray(s.placedTrees) ? s.placedTrees.map(t => siteTools.normalizePlacedTree(t)) : [],
      waterways: Array.isArray(s.waterways) ? s.waterways.map(w => siteTools.normalizeWaterway(w)) : [],
      waterNodes: Array.isArray(s.waterNodes) ? s.waterNodes.map(n => siteTools.normalizeWaterNode(n)) : [],
      terrainDrawShape: s.terrainDrawShape === 'poly' ? 'poly' : 'rect',
      sectionDrawMode: ['offset', 'aligned'].includes(s.sectionDrawMode) ? s.sectionDrawMode : 'straight',
      treeDrawKind: ['canopy', 'conifer', 'palm', 'shrub'].includes(s.treeDrawKind) ? s.treeDrawKind : 'canopy',
      treeDrawRadius: Number.isFinite(Number(s.treeDrawRadius)) ? Math.max(0.5, Math.min(12, Number(s.treeDrawRadius))) : 3.4,
      waterDrawMode: s.waterDrawMode === 'node' ? 'node' : 'line',
      waterLineKind: ['swale', 'interceptor', 'channel', 'pipe', 'greywater'].includes(s.waterLineKind) ? s.waterLineKind : 'swale',
      waterNodeKind: ['first-flush', 'check-soak', 'cistern', 'reed-bed', 'outfall'].includes(s.waterNodeKind) ? s.waterNodeKind : 'cistern',
      rainConfig: { ...def.rainConfig, ...(s.rainConfig || {}) },
      sunConfig: { ...def.sunConfig, ...(s.sunConfig || {}) },
      iterations: _mergeSharedIterations(s.iterations),
      nextCustomNum: Number.isFinite(s.nextCustomNum) ? s.nextCustomNum : 1
    };
  }

  function normalizeDimStyle(raw) {
    const validTicks = ['slash', 'arrow', 'dot', 'pipe'];
    const validPos = ['above', 'center'];
    return {
      tick: (raw && validTicks.includes(raw.tick)) ? raw.tick : 'slash',
      lineStyle: (raw && raw.lineStyle === 'dashed') ? 'dashed' : 'solid',
      textPos: (raw && validPos.includes(raw.textPos)) ? raw.textPos : 'above',
      fontSize: (raw && Number.isFinite(Number(raw.fontSize))) ? Math.max(8, Math.min(20, Math.round(Number(raw.fontSize)))) : 11,
      color: (raw && typeof raw.color === 'string' && raw.color) ? raw.color : 'ink',
      precision: (raw && [0, 1, 2].includes(Number(raw.precision))) ? Number(raw.precision) : 2,
      extLines: raw && raw.extLines !== undefined ? !!raw.extLines : true
    };
  }

  function normalizeDimension(raw) {
    if (!raw) return raw;
    const st = normalizeDimStyle(raw.style || raw);
    return {
      ...raw,
      style: st
    };
  }

  function normalizeRefImage(raw) {
    const view = raw && raw.view === 'section' ? 'section' : 'plan';
    const natW = Math.max(1, Number(raw && raw.naturalW) || 1000);
    const natH = Math.max(1, Number(raw && raw.naturalH) || 700);
    const aspect = natW / natH;
    const widthM = Math.max(0.5, Math.min(800, Number(raw && raw.widthM) || 40));
    const heightM = Number.isFinite(Number(raw && raw.heightM)) && Number(raw.heightM) > 0.2
      ? Number(raw.heightM)
      : Math.round((widthM / aspect) * 100) / 100;
    const rawCL = raw && Number.isFinite(Number(raw.cropL)) ? Math.max(0, Math.min(0.96, Number(raw.cropL))) : 0;
    const rawCT = raw && Number.isFinite(Number(raw.cropT)) ? Math.max(0, Math.min(0.96, Number(raw.cropT))) : 0;
    const rawCR = raw && Number.isFinite(Number(raw.cropR)) ? Math.max(rawCL + 0.04, Math.min(1, Number(raw.cropR))) : 1;
    const rawCB = raw && Number.isFinite(Number(raw.cropB)) ? Math.max(rawCT + 0.04, Math.min(1, Number(raw.cropB))) : 1;
    return {
      id: (raw && raw.id) || ('img-' + Date.now() + '-' + Math.random().toString(36).slice(2, 5)),
      name: (raw && raw.name) || (view === 'section' ? 'Section Case Study' : 'Plan Case Study'),
      view,
      planeId: (raw && raw.planeId) || null,
      src: (raw && (raw.src || raw.dataUrl)) || '',
      naturalW: natW,
      naturalH: natH,
      x: Number.isFinite(Number(raw && raw.x)) ? Number(raw.x) : 0,
      y: Number.isFinite(Number(raw && raw.y)) ? Number(raw.y) : -15,
      s: Number.isFinite(Number(raw && raw.s)) ? Number(raw.s) : 0,
      z: Number.isFinite(Number(raw && raw.z)) ? Number(raw.z) : 1978,
      widthM: Math.round(widthM * 100) / 100,
      heightM: Math.round(heightM * 100) / 100,
      rotDeg: Number.isFinite(Number(raw && raw.rotDeg)) ? Number(raw.rotDeg) : 0,
      opacity: Number.isFinite(Number(raw && raw.opacity)) ? Math.max(0, Math.min(1, Number(raw.opacity))) : 0.72,
      visible: raw && raw.visible !== undefined ? !!raw.visible : true,
      locked: !!(raw && raw.locked),
      front: !!(raw && raw.front),
      zOrder: Number.isFinite(Number(raw && raw.zOrder)) ? Number(raw.zOrder) : 0,
      cropL: Math.round(rawCL * 1000) / 1000,
      cropT: Math.round(rawCT * 1000) / 1000,
      cropR: Math.round(rawCR * 1000) / 1000,
      cropB: Math.round(rawCB * 1000) / 1000,
      scaleNote: (raw && raw.scaleNote) || ''
    };
  }

  function persistAutoNow() {
    clearTimeout(_persistTimer);
    _persistTimer = null;
    _persistDirty = false;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (_) {
      try {
        const slim = { ...state, refImages: (state.refImages || []).map(im => ({ ...im, src: im.src && im.src.length < 180000 ? im.src : '' })) };
        localStorage.setItem(STORAGE_KEY, JSON.stringify(slim));
      } catch (_2) {}
    }
  }

  function schedulePersistAuto() {
    _persistDirty = true;
    clearTimeout(_persistTimer);
    _persistTimer = setTimeout(() => {
      persistAutoNow();
    }, 350);
  }

  window.addEventListener('beforeunload', () => {
    if (_persistDirty) persistAutoNow();
  });

  function snapshotForUndo() {
    return JSON.stringify({
      volumes: state.volumes,
      customSpaces: state.customSpaces,
      planes: state.planes,
      activePlaneId: state.activePlaneId,
      dimensions: state.dimensions,
      annotations: state.annotations,
      terrainMods: state.terrainMods,
      circulations: state.circulations,
      slabs: state.slabs,
      canopies: state.canopies,
      placedTrees: state.placedTrees,
      waterways: state.waterways,
      waterNodes: state.waterNodes,
      refImages: state.refImages,
      layerColors: state.layerColors,
      keywords: state.keywords,
      selectedIds: state.selectedIds,
      selectedItem: state.selectedItem,
      multiSelected: state.multiSelected,
      nextGroupNum: state.nextGroupNum,
      nextZOrder: state.nextZOrder,
      nextCustomNum: state.nextCustomNum
    });
  }

  function pushUndo() {
    undoStack.push(snapshotForUndo());
    if (undoStack.length > 50) undoStack.shift();
    redoStack = [];
  }

  function applySnapshot(jsonStr) {
    const snap = JSON.parse(jsonStr);
    Object.assign(state, snap);
    refreshAll({ forceSidebar: true });
  }

  function undo() {
    if (!undoStack.length) return;
    redoStack.push(snapshotForUndo());
    applySnapshot(undoStack.pop());
    toast('Undid last change');
  }

  function redo() {
    if (!redoStack.length) return;
    undoStack.push(snapshotForUndo());
    applySnapshot(redoStack.pop());
    toast('Redid change');
  }

  function getActiveKeywordSet() {
    const set = new Set();
    for (const k of state.keywords) {
      if (k.enabled) set.add(k.id);
    }
    return set;
  }

  function getKeywordLabel(id) {
    const found = state.keywords.find(k => k.id === id);
    return found ? found.label : id;
  }

  function getVolume(id) {
    return state.volumes.find(v => v.id === id) || null;
  }

  function getActivePlane() {
    return state.planes.find(p => p.id === state.activePlaneId) || state.planes[0] || null;
  }

  function getGroupMembers(gid) {
    if (!gid) return { volumes: [], terrain: [], circulation: [], slab: [], canopy: [] };
    return {
      volumes: (state.volumes || []).filter(v => v.groupId === gid),
      terrain: (state.terrainMods || []).filter(m => m.groupId === gid),
      circulation: (state.circulations || []).filter(c => c.groupId === gid),
      slab: (state.slabs || []).filter(s => s.groupId === gid),
      canopy: (state.canopies || []).filter(c => c.groupId === gid)
    };
  }

  function getGroupMemberCount(gid) {
    const gm = getGroupMembers(gid);
    return gm.volumes.length + gm.terrain.length + gm.circulation.length + gm.slab.length + gm.canopy.length;
  }

  function selectGroup(gid, leadVolId = null) {
    if (!gid) return;
    const gm = getGroupMembers(gid);
    const vIds = gm.volumes.map(v => v.id);
    if (leadVolId && vIds.includes(leadVolId)) {
      vIds.splice(vIds.indexOf(leadVolId), 1);
      vIds.unshift(leadVolId);
    }
    const next = emptyMultiSelected();
    next.volumes = vIds;
    next.terrain = gm.terrain.map(m => m.id);
    next.circulation = gm.circulation.map(c => c.id);
    next.slab = gm.slab.map(s => s.id);
    next.canopy = gm.canopy.map(c => c.id);
    state.multiSelected = next;
    state.selectedIds = vIds.slice();
    state.selectedItem = null;
    state.sidebarTab = 'selected';
    refreshAll({ forceSidebar: true });
  }

  function selectVolume(id, expandGroup = true) {
    const vol = getVolume(id);
    if (!vol) return;
    if (expandGroup && vol.groupId && getGroupMemberCount(vol.groupId) > 1) {
      selectGroup(vol.groupId, id);
      return;
    }
    state.selectedItem = null;
    state.selectedIds = [id];
    state.multiSelected = { ...emptyMultiSelected(), volumes: [id] };
    refreshAll({ forceSidebar: true });
  }

  function toggleSelect(id) {
    state.selectedItem = null;
    const idx = state.selectedIds.indexOf(id);
    if (idx >= 0) state.selectedIds.splice(idx, 1);
    else state.selectedIds.push(id);
    state.multiSelected = { ...emptyMultiSelected(), ...(state.multiSelected || {}), volumes: state.selectedIds.slice() };
    refreshAll({ forceSidebar: true });
  }

  function toggleSelectItem(kind, id) {
    if (!kind || !id) return;
    const mapKey = kind === 'line' || kind === 'text' ? 'annotation' : (kind === 'volume' ? 'volumes' : kind);
    const cur = { ...emptyMultiSelected(), ...(state.multiSelected || {}) };
    if (!Array.isArray(cur[mapKey])) return;
    const arr = cur[mapKey].slice();
    const idx = arr.indexOf(id);
    if (idx >= 0) arr.splice(idx, 1);
    else arr.push(id);
    cur[mapKey] = arr;
    setMultiSelection(cur, false);
  }

  function setSelection(ids) {
    state.selectedItem = null;
    state.selectedIds = ids.slice();
    state.multiSelected = { ...emptyMultiSelected(), volumes: state.selectedIds.slice() };
    refreshAll({ forceSidebar: true });
  }

  function selectItem(kind, id, expandGroup = true) {
    if (expandGroup && id) {
      let gid = null;
      if (kind === 'terrain') gid = ((state.terrainMods || []).find(m => m.id === id) || {}).groupId;
      else if (kind === 'circulation') gid = ((state.circulations || []).find(c => c.id === id) || {}).groupId;
      else if (kind === 'slab') gid = ((state.slabs || []).find(s => s.id === id) || {}).groupId;
      else if (kind === 'canopy') gid = ((state.canopies || []).find(c => c.id === id) || {}).groupId;
      if (gid && getGroupMemberCount(gid) > 1) {
        selectGroup(gid);
        return;
      }
    }
    state.selectedIds = [];
    state.selectedItem = kind && id ? { kind, id } : null;
    const m = emptyMultiSelected();
    const mapKey = kind === 'line' || kind === 'text' ? 'annotation' : kind;
    if (mapKey && m[mapKey] && id) m[mapKey] = [id];
    state.multiSelected = m;
    refreshAll({ forceSidebar: true });
  }

  function getMultiSelectCount(ms = state.multiSelected) {
    if (!ms) return 0;
    return Object.values(ms).reduce((s, arr) => s + (Array.isArray(arr) ? arr.length : 0), 0);
  }

  function isItemMultiSelected(kind, id) {
    const ms = state.multiSelected;
    if (!ms) return false;
    const mapKey = (kind === 'line' || kind === 'text') ? 'annotation' : (kind === 'volume' ? 'volumes' : kind);
    return Array.isArray(ms[mapKey]) && ms[mapKey].includes(id);
  }

  function setMultiSelection(selMap, additive = false) {
    const prev = additive ? (state.multiSelected || emptyMultiSelected()) : emptyMultiSelected();
    const next = emptyMultiSelected();
    const keys = Object.keys(next);
    for (const k of keys) {
      const a = Array.isArray(prev[k]) ? prev[k] : [];
      const b = Array.isArray(selMap && selMap[k]) ? selMap[k] : [];
      next[k] = [...new Set([...a, ...b])];
    }
    state.multiSelected = next;
    state.selectedIds = next.volumes.slice();
    const nonVolSingle = [];
    for (const k of keys) {
      if (k === 'volumes') continue;
      for (const id of next[k]) nonVolSingle.push({ kind: k, id });
    }
    if (next.volumes.length === 0 && nonVolSingle.length === 1) {
      let k = nonVolSingle[0].kind;
      if (k === 'annotation') {
        const ann = (state.annotations || []).find(a => a.id === nonVolSingle[0].id);
        k = ann ? ann.type : 'line';
      }
      state.selectedItem = { kind: k, id: nonVolSingle[0].id };
    } else {
      state.selectedItem = null;
    }
    state.sidebarTab = 'selected';
    refreshAll({ forceSidebar: true });
  }

  function filterMultiSelection(allowedKeys) {
    const allow = new Set(allowedKeys || []);
    const cur = state.multiSelected || emptyMultiSelected();
    const next = emptyMultiSelected();
    for (const k of Object.keys(next)) {
      next[k] = allow.has(k) && Array.isArray(cur[k]) ? cur[k].slice() : [];
    }
    setMultiSelection(next, false);
  }

  function deleteMultiSelection() {
    const ms = state.multiSelected || emptyMultiSelected();
    if (getMultiSelectCount(ms) === 0) return false;
    pushUndo();
    const dropV = new Set(ms.volumes || []);
    const dropT = new Set(ms.terrain || []);
    const dropC = new Set(ms.circulation || []);
    const dropSl = new Set(ms.slab || []);
    const dropCn = new Set(ms.canopy || []);
    const dropTr = new Set(ms.tree || []);
    const dropWw = new Set(ms.waterway || []);
    const dropWn = new Set(ms.waternode || []);
    const dropAnn = new Set(ms.annotation || []);
    const dropDim = new Set(ms.dim || []);
    state.volumes = state.volumes.filter(v => !dropV.has(v.id));
    state.terrainMods = (state.terrainMods || []).filter(m => !dropT.has(m.id));
    state.circulations = (state.circulations || []).filter(c => !dropC.has(c.id));
    state.slabs = (state.slabs || []).filter(s => !dropSl.has(s.id));
    state.canopies = (state.canopies || []).filter(c => !dropCn.has(c.id));
    state.placedTrees = (state.placedTrees || []).filter(t => !dropTr.has(t.id));
    state.waterways = (state.waterways || []).filter(w => !dropWw.has(w.id));
    state.waterNodes = (state.waterNodes || []).filter(n => !dropWn.has(n.id));
    state.annotations = (state.annotations || []).filter(a => !dropAnn.has(a.id));
    state.dimensions = (state.dimensions || []).filter(d => !dropDim.has(d.id));
    state.selectedIds = [];
    state.selectedItem = null;
    state.multiSelected = emptyMultiSelected();
    refreshAll({ forceSidebar: true });
    toast('Deleted filtered selection');
    return true;
  }

  function clearSelection() {
    if (state.selectedIds.length === 0 && !state.selectedItem && getMultiSelectCount() === 0) return;
    state.selectedIds = [];
    state.selectedItem = null;
    state.multiSelected = emptyMultiSelected();
    refreshAll({ forceSidebar: true });
  }

  function getSpaceTemplate(spaceId) {
    return catalogById.get(spaceId) || state.customSpaces.find(s => s.id === spaceId) || null;
  }

  function createVolumeFromSpace(space, x, y) {
    const floors = Math.max(1, space.floors || 1);
    const fpArea = space.area / floors;
    const w = Math.round(Math.sqrt(fpArea * (space.aspect || 1.4)) * 100) / 100;
    const d = fpArea / w;
    const gz = eng.getGroundZ(x, y);
    const locked = prog.isAreaLocked(space);
    const roof = eng.getRoofSpec(space);
    return {
      id: space.id,
      ref: space.ref,
      name: space.name,
      short: space.short,
      cat: space.cat || 'CUSTOM',
      customColor: space.customColor || null,
      isCustom: !!space.isCustom,
      area: space.area,
      areaLocked: locked,
      freeResize: !locked,
      excludeFromNetTotal: !!space.excludeFromNetTotal,
      w,
      d,
      floors,
      floorHeight: space.floorHeight || prog.DEFAULT_FLOOR_HEIGHT,
      roofType: roof.type,
      roofAngle: roof.angle,
      roofDir: roof.dir,
      roofOverhang: roof.overhang,
      rot: -((state.planRotationDeg || 0) * Math.PI) / 180,
      x,
      y,
      zBase: Math.round(gz * 100) / 100,
      groupId: null,
      zOrder: state.nextZOrder++,
      keywords: (space.keywords || []).slice(),
      links: (space.links || []).slice(),
      separations: (space.separations || []).slice(),
      note: space.note || ''
    };
  }

  function getSplitFamily(volOrRootId) {
    if (!volOrRootId) return [];
    let rootId = null;
    if (typeof volOrRootId === 'string') {
      const v = getVolume(volOrRootId);
      rootId = v ? (v.splitRootId || v.id) : volOrRootId;
    } else {
      rootId = volOrRootId.splitRootId || volOrRootId.id;
    }
    if (!rootId) return [];
    return state.volumes
      .filter(v => v.id === rootId || v.splitRootId === rootId)
      .sort((a, b) => (a.splitIndex || 0) - (b.splitIndex || 0));
  }

  function createTerraceForD1(x, y, rot = 0.35, area = 200) {
    const aspect = 2.0;
    const w = Math.sqrt(Math.max(10, area) * aspect);
    const d = Math.max(10, area) / w;
    const hw = w * 0.5, hd = d * 0.5;
    const c = Math.cos(rot), s = Math.sin(rot);
    const pts = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([lx, ly]) => ({
      x: Math.round((x + lx * c - ly * s) * 100) / 100,
      y: Math.round((y + lx * s + ly * c) * 100) / 100
    }));
    return siteTools.normalizeTerrainMod({
      name: 'D1 Vegetable terraces',
      shape: 'rect',
      pts,
      rotDeg: Math.round((rot * 180 / Math.PI) * 10) / 10,
      mode: 'terrace',
      programRef: 'D1',
      terraceMode: 'auto-riser',
      maxRiserH: 0.85,
      stepDir: 'auto',
      riserStyle: 'vegetated',
      zOffset: 0,
      planted: true,
      plantStyle: 'terrace',
      retainingWalls: false,
      batterSlope: 1.8
    });
  }

  function placeSpaceAt(spaceId, x, y) {
    if (spaceId === 'D1') {
      const existingD1 = (state.terrainMods || []).filter(m => m.programRef === 'D1');
      if (existingD1.length > 0) {
        if (existingD1.length === 1) {
          pushUndo();
          const cur = existingD1[0];
          const st1 = siteTools.getPolygonStats(cur.pts);
          const dx = x - st1.cx, dy = y - st1.cy;
          cur.pts = cur.pts.map(p => ({ x: p.x + dx, y: p.y + dy }));
          state.terrainMods[state.terrainMods.findIndex(m => m.id === cur.id)] = siteTools.normalizeTerrainMod(cur);
          state.selectedIds = [];
          state.selectedItem = { kind: 'terrain', id: cur.id };
          state.multiSelected = { ...emptyMultiSelected(), terrain: [cur.id] };
          refreshAll({ forceSidebar: true });
        } else {
          state.selectedIds = [];
          state.selectedItem = { kind: 'terrain', id: existingD1[0].id };
          state.multiSelected = { ...emptyMultiSelected(), terrain: existingD1.map(m => m.id) };
          refreshAll({ forceSidebar: true });
          toast(`D1 Terraces placed as ${existingD1.length} stepped pockets`);
        }
        return;
      }
      pushUndo();
      const rot = -((state.planRotationDeg || 0) * Math.PI) / 180;
      const tMod = createTerraceForD1(x, y, rot, 200);
      state.terrainMods.push(tMod);
      state.selectedIds = [];
      state.selectedItem = { kind: 'terrain', id: tMod.id };
      state.multiSelected = { ...emptyMultiSelected(), terrain: [tMod.id] };
      state.sidebarTab = 'selected';
      refreshAll({ forceSidebar: true });
      toast('Placed D1 Vegetable terraces (200 m² stepped contour benches)');
      return;
    }
    const mergedOwner = findMergedOwnerOfSpace(spaceId);
    if (mergedOwner) {
      selectVolume(mergedOwner.id, false);
      toast(`${spaceId} is merged inside ${mergedOwner.ref} — Unmerge in Inspector to separate`);
      return;
    }
    const family = state.volumes.filter(v => v.id === spaceId || v.splitRootId === spaceId);
    if (family.length > 1 || (family.length === 1 && family[0].splitRootId)) {
      state.selectedIds = family.map(v => v.id);
      state.selectedItem = null;
      state.multiSelected = { ...emptyMultiSelected(), volumes: state.selectedIds.slice() };
      refreshAll({ forceSidebar: true });
      toast(`${family[0].baseShort || family[0].short} is placed as ${family.length} split parts — drag parts or Merge in Inspector`);
      return;
    }
    const existing = getVolume(spaceId);
    if (existing) {
      pushUndo();
      const oldGZ = eng.getGroundZ(existing.x, existing.y);
      const newGZ = eng.getGroundZ(x, y);
      existing.x = x;
      existing.y = y;
      existing.zBase = Math.round((newGZ + (existing.zBase - oldGZ)) * 100) / 100;
      selectVolume(existing.id, false);
      return;
    }
    const space = getSpaceTemplate(spaceId);
    if (!space) return;
    pushUndo();
    const vol = createVolumeFromSpace(space, x, y);
    state.volumes.push(vol);
    state.selectedIds = [vol.id];
    state.selectedItem = null;
    refreshAll({ forceSidebar: true });
  }

  function smartPlaceFromDock(spaceId) {
    if (spaceId === 'D1') {
      const existingD1 = (state.terrainMods || []).filter(m => m.programRef === 'D1');
      if (existingD1.length > 0) {
        state.selectedIds = [];
        state.selectedItem = { kind: 'terrain', id: existingD1[0].id };
        state.multiSelected = { ...emptyMultiSelected(), terrain: existingD1.map(m => m.id) };
        state.sidebarTab = 'selected';
        refreshAll({ forceSidebar: true });
        const st1 = siteTools.getPolygonStats(existingD1[0].pts);
        if (planView && typeof planView.focusPoint === 'function') planView.focusPoint(st1.cx, st1.cy);
        toast(existingD1.length > 1 ? `Selected ${existingD1.length} D1 Stepped Terraces` : 'Selected D1 Vegetable terraces');
        return;
      }
      placeSpaceAt('D1', 27, 8);
      return;
    }
    const mergedOwner = findMergedOwnerOfSpace(spaceId);
    if (mergedOwner) {
      selectVolume(mergedOwner.id, true);
      toast(`${spaceId} is merged inside ${mergedOwner.ref} — Unmerge in Inspector to separate`);
      return;
    }
    const family = state.volumes.filter(v => v.id === spaceId || v.splitRootId === spaceId);
    if (family.length > 1 || (family.length === 1 && family[0].splitRootId)) {
      state.selectedIds = family.map(v => v.id);
      state.selectedItem = null;
      state.multiSelected = { ...emptyMultiSelected(), volumes: state.selectedIds.slice() };
      refreshAll({ forceSidebar: true });
      if (planView && typeof planView.focusPoint === 'function') planView.focusPoint(family[0].x, family[0].y);
      if (view3D && typeof view3D.focusVolume === 'function') view3D.focusVolume(family[0]);
      toast(`Selected ${family.length} split parts of ${family[0].baseShort || family[0].short}`);
      return;
    }
    const existing = getVolume(spaceId);
    if (existing) {
      selectVolume(existing.id, true);
      return;
    }
    const n = state.volumes.length;
    const cols = 4;
    const col = n % cols;
    const row = Math.floor(n / cols);
    const sx = -22 + col * 14;
    const sy = 10 - row * 15;
    placeSpaceAt(spaceId, sx, sy);
  }

  function syncCustomTemplateFromVolume(vol) {
    if (!vol || !vol.isCustom) return;
    const tplId = vol.splitRootId || vol.id;
    const tpl = state.customSpaces.find(s => s.id === tplId);
    if (!tpl) return;
    if (vol.splitRootId) {
      const fam = getSplitFamily(tplId);
      if (fam.length) {
        tpl.area = Math.round(fam.reduce((s, p) => s + (Number(p.area) || 0), 0) * 10) / 10;
      }
      tpl.customColor = vol.customColor;
      return;
    }
    tpl.name = vol.name;
    tpl.short = vol.short;
    tpl.ref = vol.ref;
    tpl.note = vol.note;
    tpl.customColor = vol.customColor;
    tpl.area = vol.area;
    tpl.areaLocked = vol.areaLocked;
    tpl.freeResize = vol.freeResize;
    tpl.floors = vol.floors;
    tpl.floorHeight = vol.floorHeight;
    tpl.roofType = vol.roofType;
    tpl.roofAngle = vol.roofAngle;
    tpl.roofDir = vol.roofDir;
    tpl.roofOverhang = vol.roofOverhang;
    tpl.keywords = (vol.keywords || []).slice();
  }

  function createCustomBubble({ name, ref, note, customColor, area, areaLocked, floors, floorHeight, roofType }) {
    pushUndo();
    const num = state.nextCustomNum++;
    const cleanName = (name || '').trim() || `Custom Space ${num}`;
    const cleanRef = (ref || '').trim() || `U${num}`;
    const cleanShort = cleanName.length > 14 ? cleanName.slice(0, 13).trim() + '…' : cleanName;
    const cleanArea = Math.max(1, parseFloat(area) || 40);
    const cleanFloors = Math.max(1, Math.min(6, Math.round(parseFloat(floors) || 1)));
    const cleanFH = Math.max(1.5, Math.min(14, parseFloat(floorHeight) || prog.DEFAULT_FLOOR_HEIGHT));
    const locked = areaLocked !== false;
    const cleanRoof = ['flat', 'skillion', 'gable', 'hip'].includes(roofType) ? roofType : 'flat';
    const id = 'custom-' + Date.now() + '-' + num;

    const tpl = {
      id,
      ref: cleanRef,
      name: cleanName,
      short: cleanShort,
      cat: 'CUSTOM',
      customColor: customColor || '#8b7285',
      isCustom: true,
      area: cleanArea,
      aspect: 1.4,
      areaLocked: locked,
      freeResize: !locked,
      floors: cleanFloors,
      floorHeight: cleanFH,
      roofType: cleanRoof,
      roofAngle: 22,
      roofDir: 0,
      roofOverhang: cleanRoof === 'flat' ? 0 : 0.5,
      excludeFromNetTotal: false,
      keywords: [],
      links: [],
      separations: [],
      note: (note || '').trim()
    };
    state.customSpaces.push(tpl);

    let px = planView.cam.cx;
    let py = planView.cam.cy;
    while (state.volumes.some(v => Math.hypot(v.x - px, v.y - py) < 2.2)) {
      px += 3.5;
      py -= 2.5;
    }
    const vol = createVolumeFromSpace(tpl, px, py);
    state.volumes.push(vol);
    state.selectedIds = [vol.id];
    state.selectedItem = null;
    refreshAll({ forceSidebar: true });
    toast(`Created custom space "${cleanName}" (${cleanArea.toFixed(0)} m²)`);
    return vol;
  }

  function deleteCustomSpace(id) {
    pushUndo();
    const targetVol = getVolume(id);
    const tplId = targetVol ? (targetVol.splitRootId || targetVol.id) : id;
    state.volumes = state.volumes.filter(v => v.id !== id);
    const remaining = state.volumes.some(v => v.id === tplId || v.splitRootId === tplId);
    if (!remaining) {
      state.customSpaces = state.customSpaces.filter(s => s.id !== tplId);
    }
    state.selectedIds = state.selectedIds.filter(x => x !== id);
    refreshAll({ forceSidebar: true });
    toast(remaining ? 'Deleted split custom mass part' : 'Deleted custom mass');
  }

  function splitVolume(volId, partsSpec, opts = {}) {
    const vol = getVolume(volId);
    if (!vol || !Array.isArray(partsSpec) || partsSpec.length < 2 || partsSpec.length > 10) return null;
    const cleanParts = partsSpec.map(p => ({
      area: Math.max(1, Math.round((parseFloat(p && p.area) || 1) * 10) / 10),
      label: String((p && p.label) || '').trim()
    }));

    pushUndo();

    const rootId = vol.splitRootId || vol.id;
    const baseRef = vol.baseRef || String(vol.ref || vol.id).split('.')[0];
    const baseName = vol.baseName || vol.name || baseRef;
    const baseShort = vol.baseShort || vol.short || baseRef;

    const usedIndices = new Set();
    const existingIds = new Set(state.volumes.map(v => v.id));
    existingIds.delete(vol.id);

    for (const v of state.volumes) {
      if (v.id !== vol.id && v.splitRootId === rootId) {
        if (Number.isFinite(Number(v.splitIndex))) usedIndices.add(Number(v.splitIndex));
      }
    }
    const nextFreeIdx = () => {
      let idx = 1;
      while (usedIndices.has(idx)) idx++;
      usedIndices.add(idx);
      return idx;
    };

    const partIndices = [];
    if (vol.splitRootId && Number.isFinite(Number(vol.splitIndex)) && !usedIndices.has(Number(vol.splitIndex))) {
      usedIndices.add(Number(vol.splitIndex));
      partIndices.push(Number(vol.splitIndex));
    } else {
      partIndices.push(nextFreeIdx());
    }
    for (let i = 1; i < cleanParts.length; i++) {
      partIndices.push(nextFreeIdx());
    }

    const floors = Math.max(1, vol.floors || 1);
    const oldGZ = eng.getGroundZ(vol.x, vol.y);
    const rot = vol.rot || 0;
    const cos = Math.cos(rot), sin = Math.sin(rot);
    const gap = Number.isFinite(Number(opts.gap)) ? Number(opts.gap) : 1.2;

    let dir = ['auto', 'w', 'd', 'compact'].includes(opts.dir) ? opts.dir : 'auto';
    const fpAreas = cleanParts.map(p => p.area / floors);
    if (dir === 'auto') {
      const pref = vol.w >= vol.d ? 'w' : 'd';
      const fitsPref = cleanParts.length <= 3 && fpAreas.every(fp => {
        const w = pref === 'w' ? fp / Math.max(0.5, vol.d) : vol.w;
        const d = pref === 'w' ? vol.d : fp / Math.max(0.5, vol.w);
        return Math.min(w, d) >= 1.8 && (Math.max(w, d) / Math.max(0.1, Math.min(w, d))) <= 4.5;
      });
      dir = fitsPref ? pref : 'compact';
    }

    const pieceDims = [];
    if (dir === 'w') {
      for (const fp of fpAreas) {
        const d = Math.max(0.8, vol.d);
        const w = Math.max(0.8, fp / d);
        pieceDims.push({ w, d });
      }
    } else if (dir === 'd') {
      for (const fp of fpAreas) {
        const w = Math.max(0.8, vol.w);
        const d = Math.max(0.8, fp / w);
        pieceDims.push({ w, d });
      }
    } else {
      const asp = Math.max(0.75, Math.min(1.55, vol.w / Math.max(0.5, vol.d)));
      for (const fp of fpAreas) {
        const w = Math.max(0.8, Math.sqrt(fp * asp));
        const d = Math.max(0.8, fp / w);
        pieceDims.push({ w, d });
      }
    }

    const localOffsets = [];
    if (dir === 'w') {
      const totalSpan = pieceDims.reduce((s, p) => s + p.w, 0) + gap * (pieceDims.length - 1);
      let cursor = -totalSpan * 0.5;
      for (const p of pieceDims) {
        localOffsets.push({ du: cursor + p.w * 0.5, dv: 0 });
        cursor += p.w + gap;
      }
    } else if (dir === 'd') {
      const totalSpan = pieceDims.reduce((s, p) => s + p.d, 0) + gap * (pieceDims.length - 1);
      let cursor = -totalSpan * 0.5;
      for (const p of pieceDims) {
        localOffsets.push({ du: 0, dv: cursor + p.d * 0.5 });
        cursor += p.d + gap;
      }
    } else {
      const cols = Math.min(3, Math.max(2, Math.ceil(Math.sqrt(pieceDims.length))));
      const rows = Math.ceil(pieceDims.length / cols);
      const colWidths = Array(cols).fill(0);
      const rowDepths = Array(rows).fill(0);
      pieceDims.forEach((p, idx) => {
        const r = Math.floor(idx / cols);
        const c = idx % cols;
        if (p.w > colWidths[c]) colWidths[c] = p.w;
        if (p.d > rowDepths[r]) rowDepths[r] = p.d;
      });
      const totalW = colWidths.reduce((s, v) => s + v, 0) + gap * (cols - 1);
      const totalD = rowDepths.reduce((s, v) => s + v, 0) + gap * (rows - 1);
      const colCenters = [];
      let cx = -totalW * 0.5;
      for (let c = 0; c < cols; c++) {
        colCenters.push(cx + colWidths[c] * 0.5);
        cx += colWidths[c] + gap;
      }
      const rowCenters = [];
      let cy = totalD * 0.5;
      for (let r = 0; r < rows; r++) {
        rowCenters.push(cy - rowDepths[r] * 0.5);
        cy -= rowDepths[r] + gap;
      }
      pieceDims.forEach((_, idx) => {
        const r = Math.floor(idx / cols);
        const c = idx % cols;
        localOffsets.push({ du: colCenters[c], dv: rowCenters[r] });
      });
    }

    const created = [];
    for (let i = 0; i < cleanParts.length; i++) {
      const idxNum = partIndices[i];
      let newId = `${rootId}__p${idxNum}`;
      while (existingIds.has(newId)) {
        newId = `${rootId}__p${idxNum}_${Math.random().toString(36).slice(2, 5)}`;
      }
      existingIds.add(newId);

      const { du, dv } = localOffsets[i];
      const nx = Math.round((vol.x + du * cos - dv * sin) * 100) / 100;
      const ny = Math.round((vol.y + du * sin + dv * cos) * 100) / 100;
      const newGZ = eng.getGroundZ(nx, ny);
      const nz = Math.round((vol.zBase + (newGZ - oldGZ)) * 100) / 100;

      const lbl = cleanParts[i].label;
      const partShort = lbl || `${baseShort} ${idxNum}`;
      const partName = lbl || `${baseName} (${idxNum})`;

      const nv = normalizeVolume({
        ...vol,
        id: newId,
        ref: `${baseRef}.${idxNum}`,
        name: partName,
        short: partShort,
        area: cleanParts[i].area,
        w: Math.round(pieceDims[i].w * 100) / 100,
        d: Math.round(pieceDims[i].d * 100) / 100,
        x: nx,
        y: ny,
        zBase: nz,
        groupId: null,
        zOrder: state.nextZOrder++,
        splitRootId: rootId,
        splitIndex: idxNum,
        baseRef,
        baseName,
        baseShort,
        keywords: (vol.keywords || []).slice(),
        links: (vol.links || []).slice(),
        separations: (vol.separations || []).slice()
      });
      created.push(nv);
    }

    const volPos = state.volumes.findIndex(v => v.id === vol.id);
    if (volPos >= 0) {
      state.volumes.splice(volPos, 1, ...created);
    } else {
      state.volumes.push(...created);
    }

    state.selectedIds = [created[0].id];
    state.selectedItem = null;
    state.multiSelected = { ...emptyMultiSelected(), volumes: [created[0].id] };
    refreshAll({ silentUndo: true, forceSidebar: true });

    const summary = created.map(p => `${p.ref} ${p.area.toFixed(0)}m²`).join(' + ');
    toast(`Split ${baseRef} ${baseShort} → ${summary}`);
    return created;
  }

  function mergeSplitVolumes(idsOrRootId) {
    let targets = [];
    let rootId = null;
    if (typeof idsOrRootId === 'string') {
      rootId = idsOrRootId;
      targets = state.volumes.filter(v => v.splitRootId === rootId || v.id === rootId);
    } else if (Array.isArray(idsOrRootId)) {
      const raw = idsOrRootId.map(getVolume).filter(Boolean);
      const counts = new Map();
      for (const v of raw) {
        if (!v.splitRootId) continue;
        counts.set(v.splitRootId, (counts.get(v.splitRootId) || 0) + 1);
      }
      for (const [rid, cnt] of counts.entries()) {
        if (cnt >= 2) { rootId = rid; break; }
      }
      if (rootId) targets = raw.filter(v => v.splitRootId === rootId);
    }
    if (!rootId || targets.length < 2) return null;

    targets.sort((a, b) => (a.splitIndex || 0) - (b.splitIndex || 0));
    pushUndo();

    const primary = targets[0];
    const dropIds = new Set(targets.map(v => v.id));
    const remainingSiblings = state.volumes.filter(v => !dropIds.has(v.id) && (v.splitRootId === rootId || v.id === rootId));

    const sumArea = Math.max(1, Math.round(targets.reduce((s, v) => s + (Number(v.area) || 0), 0) * 10) / 10);
    const floors = Math.max(1, primary.floors || 1);
    const fpArea = sumArea / floors;
    const aspect = primary.d > 0.01 ? Math.max(0.4, Math.min(2.8, primary.w / primary.d)) : 1.4;
    const nw = Math.round(Math.sqrt(fpArea * aspect) * 100) / 100;
    const nd = Math.round((fpArea / nw) * 100) / 100;

    const baseRef = primary.baseRef || String(primary.ref || rootId).split('.')[0];
    const baseName = primary.baseName || primary.name;
    const baseShort = primary.baseShort || primary.short;

    let merged;
    if (remainingSiblings.length === 0 && !state.volumes.some(v => !dropIds.has(v.id) && v.id === rootId)) {
      merged = normalizeVolume({
        ...primary,
        id: rootId,
        ref: baseRef,
        name: baseName,
        short: baseShort,
        area: sumArea,
        w: nw,
        d: nd,
        groupId: null,
        zOrder: state.nextZOrder++,
        splitRootId: null,
        splitIndex: null,
        baseRef: null,
        baseName: null,
        baseShort: null,
        keywords: (primary.keywords || []).slice(),
        links: (primary.links || []).slice(),
        separations: (primary.separations || []).slice()
      });
    } else {
      merged = normalizeVolume({
        ...primary,
        area: sumArea,
        w: nw,
        d: nd,
        groupId: null,
        zOrder: state.nextZOrder++,
        keywords: (primary.keywords || []).slice(),
        links: (primary.links || []).slice(),
        separations: (primary.separations || []).slice()
      });
    }

    const firstPos = state.volumes.findIndex(v => v.id === primary.id);
    const nextVols = [];
    let inserted = false;
    state.volumes.forEach((v, i) => {
      if (i === firstPos) {
        nextVols.push(merged);
        inserted = true;
      }
      if (!dropIds.has(v.id)) nextVols.push(v);
    });
    if (!inserted) nextVols.push(merged);
    state.volumes = nextVols;

    state.selectedIds = [merged.id];
    state.selectedItem = null;
    state.multiSelected = { ...emptyMultiSelected(), volumes: [merged.id] };
    refreshAll({ silentUndo: true, forceSidebar: true });
    toast(`Merged ${targets.length} parts → ${merged.ref} (${sumArea.toFixed(0)} m²)`);
    return merged;
  }

  function findMergedOwnerOfSpace(spaceId) {
    if (!spaceId) return null;
    for (const v of (state.volumes || [])) {
      if (!Array.isArray(v.mergedParts)) continue;
      if (v.mergedParts.some(p => p && (p.id === spaceId || p.splitRootId === spaceId))) {
        return v;
      }
    }
    return null;
  }

  function mergeVolumes(ids) {
    const seen = new Set();
    const targets = (Array.isArray(ids) ? ids : state.selectedIds)
      .map(getVolume)
      .filter(v => {
        if (!v || seen.has(v.id)) return false;
        seen.add(v.id);
        return true;
      });
    if (targets.length < 2) {
      toast('Select 2 or more masses to merge');
      return null;
    }

    // If all selected targets are split parts of the exact same parent space, use mergeSplitVolumes cleanly
    const firstRoot = targets[0].splitRootId;
    if (firstRoot && targets.every(v => v.splitRootId === firstRoot)) {
      return mergeSplitVolumes(targets.map(v => v.id));
    }

    pushUndo();

    const parts = [];
    for (const v of targets) {
      if (Array.isArray(v.mergedParts) && v.mergedParts.length >= 2) {
        const prevSum = v.mergedParts.reduce((s, p) => s + (Number(p.area) || 0), 0);
        const scaleA = prevSum > 0.01 ? ((Number(v.area) || 0) / prevSum) : 1;
        for (const mp of v.mergedParts) {
          const scaledArea = Math.max(1, Math.round((Number(mp.area) || 1) * scaleA * 10) / 10);
          parts.push({ ...mp, area: scaledArea });
        }
      } else {
        parts.push({
          id: v.id,
          ref: v.ref || v.id,
          name: v.name || v.short || v.ref || v.id,
          short: v.short || v.name || v.ref || v.id,
          cat: v.cat || 'CUSTOM',
          customColor: v.customColor || null,
          isCustom: !!v.isCustom,
          area: Math.round((Number(v.area) || 1) * 10) / 10,
          aspect: v.d > 0.01 ? Math.max(0.35, Math.min(3.0, v.w / v.d)) : 1.4,
          areaLocked: prog.isAreaLocked(v),
          excludeFromNetTotal: !!v.excludeFromNetTotal,
          floors: Math.max(1, v.floors || 1),
          floorHeight: v.floorHeight || prog.DEFAULT_FLOOR_HEIGHT,
          roofType: v.roofType || 'flat',
          roofAngle: Number.isFinite(Number(v.roofAngle)) ? Number(v.roofAngle) : 22,
          roofDir: Number.isFinite(Number(v.roofDir)) ? Number(v.roofDir) : 0,
          roofOverhang: Number.isFinite(Number(v.roofOverhang)) ? Number(v.roofOverhang) : 0,
          foundationMode: v.foundationMode === 'posts' ? 'posts' : 'fill',
          postSpacing: Number.isFinite(Number(v.postSpacing)) ? Number(v.postSpacing) : 3.5,
          splitRootId: v.splitRootId || null,
          splitIndex: Number.isFinite(Number(v.splitIndex)) ? Number(v.splitIndex) : null,
          baseRef: v.baseRef || null,
          baseName: v.baseName || null,
          baseShort: v.baseShort || null,
          note: v.note || '',
          keywords: (v.keywords || []).slice(),
          links: (v.links || []).slice(),
          separations: (v.separations || []).slice()
        });
      }
    }

    // Primary mass by largest area (tie broken by selection order)
    let primary = targets[0];
    for (let i = 1; i < targets.length; i++) {
      if ((Number(targets[i].area) || 0) > (Number(primary.area) || 0)) {
        primary = targets[i];
      }
    }

    const sumArea = Math.max(1, Math.round(targets.reduce((s, v) => s + (Number(v.area) || 0), 0) * 10) / 10);
    const floors = Math.max(1, primary.floors || 1);
    const floorHeight = primary.floorHeight || prog.DEFAULT_FLOOR_HEIGHT;
    const rot = primary.rot || 0;
    const cos = Math.cos(rot), sin = Math.sin(rot);

    // Area-weighted centroid
    let totalW = 0, sumX = 0, sumY = 0;
    for (const v of targets) {
      const a = Math.max(1, Number(v.area) || 1);
      totalW += a;
      sumX += v.x * a;
      sumY += v.y * a;
    }
    const cx = totalW > 0 ? sumX / totalW : primary.x;
    const cy = totalW > 0 ? sumY / totalW : primary.y;

    // Oriented bounding aspect in primary's frame
    let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
    for (const v of targets) {
      const hw = Math.max(0.4, (v.w || 4) * 0.5);
      const hd = Math.max(0.4, (v.d || 4) * 0.5);
      const vr = v.rot || 0;
      const cv = Math.cos(vr), sv = Math.sin(vr);
      for (const [lx, ly] of [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]]) {
        const wx = v.x + lx * cv - ly * sv;
        const wy = v.y + lx * sv + ly * cv;
        const dx = wx - cx, dy = wy - cy;
        const lu = dx * cos + dy * sin;
        const lv = -dx * sin + dy * cos;
        if (lu < minU) minU = lu;
        if (lu > maxU) maxU = lu;
        if (lv < minV) minV = lv;
        if (lv > maxV) maxV = lv;
      }
    }
    const extU = Math.max(1, maxU - minU);
    const extV = Math.max(1, maxV - minV);
    const aspect = Math.max(0.45, Math.min(2.6, extU / Math.max(0.5, extV)));
    const fpArea = sumArea / floors;
    const nw = Math.round(Math.sqrt(fpArea * aspect) * 100) / 100;
    const nd = Math.round((fpArea / nw) * 100) / 100;

    const primGZ = eng.getGroundZ(primary.x, primary.y);
    const newGZ = eng.getGroundZ(cx, cy);
    const newZBase = Math.round((newGZ + (primary.zBase - primGZ)) * 100) / 100;

    const refs = parts.map(p => p.ref || p.id);
    const shorts = parts.map(p => p.short || p.name || p.ref);
    const combinedRef = refs.length <= 3 ? refs.join('+') : `${refs[0]}+${refs[1]}+…(${refs.length})`;
    const combinedShort = shorts.length <= 2 ? shorts.join(' + ') : `${shorts[0]} + ${shorts[1]} + …`;
    const combinedName = parts.map(p => p.name || p.short || p.ref).join(' + ');

    const internalRefs = new Set();
    for (const p of parts) {
      internalRefs.add(String(p.ref || p.id).split('.')[0]);
      if (p.baseRef) internalRefs.add(String(p.baseRef));
    }
    const kwSet = new Set();
    const linkSet = new Set();
    const sepSet = new Set();
    for (const p of parts) {
      for (const k of (p.keywords || [])) kwSet.add(k);
      for (const l of (p.links || [])) if (!internalRefs.has(l)) linkSet.add(l);
      for (const sp of (p.separations || [])) if (!internalRefs.has(sp)) sepSet.add(sp);
    }

    const excludeFromNetTotal = targets.every(v => !!v.excludeFromNetTotal);
    const areaLocked = targets.every(v => prog.isAreaLocked(v));
    const mergedId = 'merged-' + Date.now() + '-' + Math.random().toString(36).slice(2, 5);
    const merged = normalizeVolume({
      ...primary,
      id: mergedId,
      ref: combinedRef,
      name: combinedName,
      short: combinedShort,
      cat: primary.cat || 'CUSTOM',
      customColor: primary.customColor || null,
      isCustom: targets.every(v => !!v.isCustom),
      area: sumArea,
      w: nw,
      d: nd,
      x: Math.round(cx * 100) / 100,
      y: Math.round(cy * 100) / 100,
      zBase: newZBase,
      rot,
      floors,
      floorHeight,
      areaLocked,
      freeResize: !areaLocked,
      excludeFromNetTotal,
      groupId: null,
      zOrder: state.nextZOrder++,
      splitRootId: null,
      splitIndex: null,
      baseRef: null,
      baseName: null,
      baseShort: null,
      mergedParts: parts,
      note: `Merged mass: ${combinedName} (${sumArea.toFixed(0)} m²)`,
      keywords: [...kwSet],
      links: [...linkSet],
      separations: [...sepSet]
    });

    const dropIds = new Set(targets.map(v => v.id));
    const firstIdx = state.volumes.findIndex(v => dropIds.has(v.id));
    const nextVols = [];
    let inserted = false;
    state.volumes.forEach((v, i) => {
      if (i === firstIdx) {
        nextVols.push(merged);
        inserted = true;
      }
      if (!dropIds.has(v.id)) nextVols.push(v);
    });
    if (!inserted) nextVols.push(merged);
    state.volumes = nextVols;

    state.selectedIds = [merged.id];
    state.selectedItem = null;
    state.multiSelected = { ...emptyMultiSelected(), volumes: [merged.id] };
    refreshAll({ silentUndo: true, forceSidebar: true });
    toast(`Merged ${parts.length} masses → ${combinedRef} (${sumArea.toFixed(0)} m²)`);
    return merged;
  }

  function unmergeVolume(volId) {
    const vol = getVolume(volId);
    if (!vol || !Array.isArray(vol.mergedParts) || vol.mergedParts.length < 2) return null;

    pushUndo();

    const parts = vol.mergedParts;
    const origSum = parts.reduce((s, p) => s + (Number(p.area) || 1), 0);
    const areaScale = origSum > 0.01 ? ((Number(vol.area) || origSum) / origSum) : 1;
    const rot = vol.rot || 0;
    const cos = Math.cos(rot), sin = Math.sin(rot);
    const baseGZ = eng.getGroundZ(vol.x, vol.y);
    const zOff = vol.zBase - baseGZ;
    const gap = 1.0;

    const dimsList = parts.map(p => {
      const partArea = Math.max(1, Math.round((Number(p.area) || 1) * areaScale * 10) / 10);
      const fl = Math.max(1, p.floors || 1);
      const fp = partArea / fl;
      const asp = Math.max(0.4, Math.min(2.6, Number(p.aspect) || 1.4));
      const pw = Math.round(Math.sqrt(fp * asp) * 100) / 100;
      const pd = Math.round((fp / pw) * 100) / 100;
      return { part: p, area: partArea, w: pw, d: pd };
    });

    const offsets = [];
    if (dimsList.length <= 3) {
      const totalU = dimsList.reduce((s, d) => s + d.w, 0) + gap * (dimsList.length - 1);
      let cursor = -totalU * 0.5;
      for (const d of dimsList) {
        offsets.push({ du: cursor + d.w * 0.5, dv: 0 });
        cursor += d.w + gap;
      }
    } else {
      const cols = 2;
      const rows = Math.ceil(dimsList.length / cols);
      const colWidths = Array(cols).fill(0);
      const rowDepths = Array(rows).fill(0);
      dimsList.forEach((d, idx) => {
        const r = Math.floor(idx / cols), c = idx % cols;
        if (d.w > colWidths[c]) colWidths[c] = d.w;
        if (d.d > rowDepths[r]) rowDepths[r] = d.d;
      });
      const totalW = colWidths.reduce((s, x) => s + x, 0) + gap * (cols - 1);
      const totalD = rowDepths.reduce((s, x) => s + x, 0) + gap * (rows - 1);
      const colC = [];
      let cx = -totalW * 0.5;
      for (let c = 0; c < cols; c++) { colC.push(cx + colWidths[c] * 0.5); cx += colWidths[c] + gap; }
      const rowC = [];
      let cy = totalD * 0.5;
      for (let r = 0; r < rows; r++) { rowC.push(cy - rowDepths[r] * 0.5); cy -= rowDepths[r] + gap; }
      dimsList.forEach((_, idx) => {
        offsets.push({ du: colC[idx % cols], dv: rowC[Math.floor(idx / cols)] });
      });
    }

    const existingIds = new Set(state.volumes.filter(v => v.id !== vol.id).map(v => v.id));
    const restored = dimsList.map((item, idx) => {
      const p = item.part;
      let pid = p.id || `unmerged-${Date.now()}-${idx}`;
      while (existingIds.has(pid)) pid = `${pid}_${Math.random().toString(36).slice(2, 5)}`;
      existingIds.add(pid);
      const { du, dv } = offsets[idx];
      const nx = Math.round((vol.x + du * cos - dv * sin) * 100) / 100;
      const ny = Math.round((vol.y + du * sin + dv * cos) * 100) / 100;
      const newGZ = eng.getGroundZ(nx, ny);
      const nz = Math.round((newGZ + zOff) * 100) / 100;
      const locked = typeof p.areaLocked === 'boolean' ? p.areaLocked : prog.isAreaLocked(p);
      return normalizeVolume({
        id: pid,
        ref: p.ref || pid,
        name: p.name || p.short || pid,
        short: p.short || p.name || p.ref || pid,
        cat: p.cat || 'CUSTOM',
        customColor: p.customColor || null,
        isCustom: !!p.isCustom,
        area: item.area,
        w: item.w,
        d: item.d,
        x: nx,
        y: ny,
        zBase: nz,
        rot,
        floors: Math.max(1, p.floors || 1),
        floorHeight: p.floorHeight || prog.DEFAULT_FLOOR_HEIGHT,
        roofType: p.roofType || 'flat',
        roofAngle: Number.isFinite(Number(p.roofAngle)) ? Number(p.roofAngle) : 22,
        roofDir: Number.isFinite(Number(p.roofDir)) ? Number(p.roofDir) : 0,
        roofOverhang: Number.isFinite(Number(p.roofOverhang)) ? Number(p.roofOverhang) : 0,
        foundationMode: p.foundationMode === 'posts' ? 'posts' : 'fill',
        postSpacing: Number.isFinite(Number(p.postSpacing)) ? Number(p.postSpacing) : 3.5,
        areaLocked: locked,
        freeResize: !locked,
        excludeFromNetTotal: !!p.excludeFromNetTotal,
        groupId: null,
        zOrder: state.nextZOrder++,
        splitRootId: p.splitRootId || null,
        splitIndex: p.splitIndex !== undefined ? p.splitIndex : null,
        baseRef: p.baseRef || null,
        baseName: p.baseName || null,
        baseShort: p.baseShort || null,
        mergedParts: null,
        note: p.note || '',
        keywords: (p.keywords || []).slice(),
        links: (p.links || []).slice(),
        separations: (p.separations || []).slice()
      });
    });

    const pos = state.volumes.findIndex(v => v.id === vol.id);
    if (pos >= 0) state.volumes.splice(pos, 1, ...restored);
    else state.volumes.push(...restored);

    state.selectedIds = restored.map(r => r.id);
    state.selectedItem = null;
    state.multiSelected = { ...emptyMultiSelected(), volumes: state.selectedIds.slice() };
    refreshAll({ silentUndo: true, forceSidebar: true });
    toast(`Unmerged ${vol.ref} into ${restored.length} masses`);
    return restored;
  }

  // Rhino-style Alt+Drag copy: clones predefined catalog masses as editable Custom Masses + duplicates pads/slabs/canopies/stairs/ramps/trees/groups
  function _cloneVolumeAsCustom(srcVol, groupIdOverride = undefined) {
    if (!srcVol) return null;
    const num = state.nextCustomNum++;
    const baseStyle = prog.getSpaceStyle(srcVol);
    const id = 'custom-' + Date.now() + '-' + num + '-' + Math.random().toString(36).slice(2, 4);
    const ref = `U${num}`;
    const baseName = String(srcVol.name || srcVol.short || 'Space').replace(/\s*\(Copy(?:\s*\d+)?\)$/i, '').trim();
    const copyName = `${baseName} (Copy)`;
    const baseShort = String(srcVol.short || baseName).replace(/\s*\*$/, '').trim();
    const copyShort = (baseShort.length > 11 ? baseShort.slice(0, 10).trim() : baseShort) + ' Copy';
    const customCol = srcVol.customColor || (baseStyle && baseStyle.color) || '#8b7285';
    const locked = prog.isAreaLocked(srcVol);
    const tpl = {
      id,
      ref,
      name: copyName,
      short: copyShort,
      cat: 'CUSTOM',
      customColor: customCol,
      isCustom: true,
      area: srcVol.area,
      aspect: srcVol.d > 0.01 ? srcVol.w / srcVol.d : 1.4,
      areaLocked: locked,
      freeResize: !locked,
      floors: Math.max(1, srcVol.floors || 1),
      floorHeight: srcVol.floorHeight || prog.DEFAULT_FLOOR_HEIGHT,
      roofType: srcVol.roofType || 'flat',
      roofAngle: Number.isFinite(Number(srcVol.roofAngle)) ? Number(srcVol.roofAngle) : 22,
      roofDir: Number.isFinite(Number(srcVol.roofDir)) ? Number(srcVol.roofDir) : 0,
      roofOverhang: Number.isFinite(Number(srcVol.roofOverhang)) ? Number(srcVol.roofOverhang) : 0,
      excludeFromNetTotal: !!srcVol.excludeFromNetTotal,
      keywords: (srcVol.keywords || []).slice(),
      links: (srcVol.links || []).slice(),
      separations: (srcVol.separations || []).slice(),
      note: srcVol.note || ''
    };
    state.customSpaces.push(tpl);
    const vol = normalizeVolume({
      ...srcVol,
      id,
      ref,
      name: copyName,
      short: copyShort,
      cat: 'CUSTOM',
      customColor: customCol,
      isCustom: true,
      groupId: groupIdOverride !== undefined ? groupIdOverride : null,
      zOrder: state.nextZOrder++,
      splitRootId: null,
      splitIndex: null,
      baseRef: null,
      baseName: null,
      baseShort: null,
      keywords: (srcVol.keywords || []).slice(),
      links: (srcVol.links || []).slice(),
      separations: (srcVol.separations || []).slice()
    });
    state.volumes.push(vol);
    return vol;
  }

  function duplicateForAltCopy(req = {}) {
    if (!req.skipUndo) pushUndo();
    const kind = req.kind || 'volume';
    const uid = (pfx) => pfx + '-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6);

    if (kind === 'group') {
      const sel = _getSelectedArchItems();
      const total = sel.volumes.length + sel.terrain.length + sel.circulation.length + sel.slab.length + sel.canopy.length;
      if (!total) return null;
      const hadGroup = [...sel.volumes, ...sel.terrain, ...sel.circulation, ...sel.slab, ...sel.canopy].some(it => !!it.groupId);
      const newGid = hadGroup ? ('G' + state.nextGroupNum++) : null;
      const newVolIds = [], newPadIds = [], newSlabIds = [], newCanopyIds = [], newCircIds = [];
      let convertedPredefined = false;

      for (const v of sel.volumes) {
        if (!v.isCustom) convertedPredefined = true;
        const nv = _cloneVolumeAsCustom(v, newGid);
        if (nv) newVolIds.push(nv.id);
      }
      for (const m of sel.terrain) {
        const nm = siteTools.normalizeTerrainMod({ ...m, id: uid('pad'), name: `${m.name || 'Pad'} Copy`, pts: m.pts.map(p => ({ x: p.x, y: p.y })), groupId: newGid });
        state.terrainMods.push(nm);
        newPadIds.push(nm.id);
      }
      for (const sl of sel.slab) {
        const nsl = siteTools.normalizeSlab({ ...sl, id: uid('slab'), name: `${sl.name || 'Slab'} Copy`, pts: sl.pts.map(p => ({ x: p.x, y: p.y })), groupId: newGid });
        state.slabs.push(nsl);
        newSlabIds.push(nsl.id);
      }
      for (const cn of sel.canopy) {
        const ncn = siteTools.normalizeCanopy({ ...cn, id: uid('canopy'), name: `${cn.name || 'Canopy'} Copy`, pts: cn.pts.map(p => ({ x: p.x, y: p.y })), groupId: newGid });
        state.canopies.push(ncn);
        newCanopyIds.push(ncn.id);
      }
      for (const c of sel.circulation) {
        const nc = siteTools.normalizeCirculation({ ...c, id: uid('circ'), name: `${c.name || c.kind} Copy`, groupId: newGid });
        state.circulations.push(nc);
        newCircIds.push(nc.id);
      }

      state.selectedIds = newVolIds.slice();
      state.selectedItem = newVolIds.length
        ? null
        : (newPadIds[0] ? { kind: 'terrain', id: newPadIds[0] }
          : (newSlabIds[0] ? { kind: 'slab', id: newSlabIds[0] }
            : (newCanopyIds[0] ? { kind: 'canopy', id: newCanopyIds[0] }
              : (newCircIds[0] ? { kind: 'circulation', id: newCircIds[0] } : null))));
      state.multiSelected = {
        ...emptyMultiSelected(),
        volumes: newVolIds,
        terrain: newPadIds,
        slab: newSlabIds,
        canopy: newCanopyIds,
        circulation: newCircIds
      };
      const groupOrigin = captureGroupTransformOrigin();
      refreshAll({ silentUndo: true, forceSidebar: true });
      toast(convertedPredefined ? `Alt-Copied ${total} items (predefined masses → Custom)` : `Alt-Copied ${total} items`);
      return { kind: 'group', groupOrigin, newVolIds, newPadIds, newSlabIds, newCanopyIds, newCircIds };
    }

    if (kind === 'volume') {
      const srcIds = Array.isArray(req.ids) && req.ids.length ? req.ids : (req.id ? [req.id] : state.selectedIds.slice());
      const srcVols = srcIds.map(getVolume).filter(Boolean);
      if (!srcVols.length) return null;
      const hadPredefined = srcVols.some(v => !v.isCustom);
      const newVols = [];
      for (const v of srcVols) {
        const nv = _cloneVolumeAsCustom(v, null);
        if (nv) newVols.push(nv);
      }
      const newIds = newVols.map(v => v.id);
      state.selectedIds = newIds.slice();
      state.selectedItem = null;
      state.multiSelected = { ...emptyMultiSelected(), volumes: newIds.slice() };
      refreshAll({ silentUndo: true, forceSidebar: true });
      toast(hadPredefined ? `Alt-Copied as Custom Mass (${newVols[0].ref} ${newVols[0].short})` : `Alt-Copied ${newVols.length} mass${newVols.length > 1 ? 'es' : ''}`);
      return { kind: 'volume', primaryId: newIds[0], ids: newIds, volumes: newVols };
    }

    if (kind === 'terrain') {
      const src = (state.terrainMods || []).find(m => m.id === req.id);
      if (!src) return null;
      const copy = siteTools.normalizeTerrainMod({ ...src, id: uid('pad'), name: `${src.name || 'Pad'} Copy`, pts: src.pts.map(p => ({ x: p.x, y: p.y })), groupId: null });
      state.terrainMods.push(copy);
      state.selectedIds = [];
      state.selectedItem = { kind: 'terrain', id: copy.id };
      state.multiSelected = { ...emptyMultiSelected(), terrain: [copy.id] };
      refreshAll({ silentUndo: true, forceSidebar: true });
      toast(`Alt-Copied ${copy.name}`);
      return { kind: 'terrain', id: copy.id, item: copy };
    }

    if (kind === 'slab') {
      const src = (state.slabs || []).find(s => s.id === req.id);
      if (!src) return null;
      const copy = siteTools.normalizeSlab({ ...src, id: uid('slab'), name: `${src.name || 'Slab'} Copy`, pts: src.pts.map(p => ({ x: p.x, y: p.y })), groupId: null });
      state.slabs.push(copy);
      state.selectedIds = [];
      state.selectedItem = { kind: 'slab', id: copy.id };
      state.multiSelected = { ...emptyMultiSelected(), slab: [copy.id] };
      refreshAll({ silentUndo: true, forceSidebar: true });
      toast(`Alt-Copied ${copy.name}`);
      return { kind: 'slab', id: copy.id, item: copy };
    }

    if (kind === 'canopy') {
      const src = (state.canopies || []).find(c => c.id === req.id);
      if (!src) return null;
      const copy = siteTools.normalizeCanopy({ ...src, id: uid('canopy'), name: `${src.name || 'Canopy'} Copy`, pts: src.pts.map(p => ({ x: p.x, y: p.y })), groupId: null });
      state.canopies.push(copy);
      state.selectedIds = [];
      state.selectedItem = { kind: 'canopy', id: copy.id };
      state.multiSelected = { ...emptyMultiSelected(), canopy: [copy.id] };
      refreshAll({ silentUndo: true, forceSidebar: true });
      toast(`Alt-Copied ${copy.name}`);
      return { kind: 'canopy', id: copy.id, item: copy };
    }

    if (kind === 'circulation') {
      const src = (state.circulations || []).find(c => c.id === req.id);
      if (!src) return null;
      const copy = siteTools.normalizeCirculation({ ...src, id: uid('circ'), name: `${src.name || src.kind} Copy`, groupId: null });
      state.circulations.push(copy);
      state.selectedIds = [];
      state.selectedItem = { kind: 'circulation', id: copy.id };
      state.multiSelected = { ...emptyMultiSelected(), circulation: [copy.id] };
      refreshAll({ silentUndo: true, forceSidebar: true });
      toast(`Alt-Copied ${copy.name}`);
      return { kind: 'circulation', id: copy.id, item: copy };
    }

    if (kind === 'tree') {
      const src = (state.placedTrees || []).find(t => t.id === req.id);
      if (!src) return null;
      const copy = siteTools.normalizePlacedTree({ ...src, id: uid('tree') });
      state.placedTrees.push(copy);
      state.selectedIds = [];
      state.selectedItem = { kind: 'tree', id: copy.id };
      state.multiSelected = { ...emptyMultiSelected(), tree: [copy.id] };
      refreshAll({ silentUndo: true, forceSidebar: true });
      toast('Alt-Copied Tree');
      return { kind: 'tree', id: copy.id, item: copy };
    }

    if (kind === 'text' || kind === 'line' || kind === 'annotation') {
      const srcIds = Array.isArray(req.ids) && req.ids.length ? req.ids : (req.id ? [req.id] : ((state.multiSelected && state.multiSelected.annotation) || []));
      const srcList = srcIds.map(id => (state.annotations || []).find(a => a.id === id)).filter(Boolean);
      if (!srcList.length) return null;
      const copies = srcList.map(src => {
        const c = JSON.parse(JSON.stringify(src));
        c.id = uid('ann');
        state.annotations.push(c);
        return c;
      });
      const newIds = copies.map(c => c.id);
      state.selectedIds = [];
      state.selectedItem = copies.length === 1 ? { kind: copies[0].type, id: copies[0].id } : null;
      state.multiSelected = { ...emptyMultiSelected(), annotation: newIds };
      refreshAll({ silentUndo: true, forceSidebar: true });
      toast(copies.length > 1 ? `Alt-Copied ${copies.length} annotations` : `Alt-Copied ${copies[0].type === 'text' ? 'Text' : 'Line'}`);
      return { kind: copies.length === 1 ? copies[0].type : 'annotation', id: copies[0].id, ids: newIds, item: copies[0], items: copies };
    }

    if (kind === 'dim') {
      const srcIds = Array.isArray(req.ids) && req.ids.length ? req.ids : (req.id ? [req.id] : ((state.multiSelected && state.multiSelected.dim) || []));
      const srcList = srcIds.map(id => (state.dimensions || []).find(d => d.id === id)).filter(Boolean);
      if (!srcList.length) return null;
      const copies = srcList.map(src => {
        const c = normalizeDimension(JSON.parse(JSON.stringify(src)));
        c.id = uid('dim');
        state.dimensions.push(c);
        return c;
      });
      const newIds = copies.map(c => c.id);
      state.selectedIds = [];
      state.selectedItem = copies.length === 1 ? { kind: 'dim', id: copies[0].id } : null;
      state.multiSelected = { ...emptyMultiSelected(), dim: newIds };
      refreshAll({ silentUndo: true, forceSidebar: true });
      toast(copies.length > 1 ? `Alt-Copied ${copies.length} dimensions` : 'Alt-Copied Dimension');
      return { kind: 'dim', id: copies[0].id, ids: newIds, item: copies[0], items: copies };
    }

    if (kind === 'section') {
      const src = (req.id ? state.planes.find(p => p.id === req.id) : null) || getActivePlane();
      if (!src) return null;
      const usedNames = new Set(state.planes.map(p => String(p.name || '').toUpperCase()));
      let code = 'B';
      for (let i = 0; i < 26; i++) {
        const ch = String.fromCharCode(65 + i);
        if (!usedNames.has(ch)) { code = ch; break; }
      }
      if (usedNames.has(code)) code = `S${state.planes.length + 1}`;
      const copy = {
        ...JSON.parse(JSON.stringify(src)),
        id: uid('sec'),
        name: code
      };
      state.planes.push(copy);
      state.activePlaneId = copy.id;
      state.selectedIds = [];
      state.selectedItem = { kind: 'section', id: copy.id };
      state.multiSelected = emptyMultiSelected();
      refreshAll({ silentUndo: true, forceSidebar: true });
      toast(`Alt-Copied Section ${copy.name}–${copy.name}'`);
      return { kind: 'section', id: copy.id, item: copy };
    }

    if (kind === 'waternode') {
      const src = (state.waterNodes || []).find(n => n.id === req.id);
      if (!src) return null;
      const copy = siteTools.normalizeWaterNode({ ...src, id: uid('wn'), name: `${src.name || src.kind} Copy` });
      state.waterNodes.push(copy);
      state.selectedIds = [];
      state.selectedItem = { kind: 'waternode', id: copy.id };
      state.multiSelected = { ...emptyMultiSelected(), waternode: [copy.id] };
      refreshAll({ silentUndo: true, forceSidebar: true });
      toast(`Alt-Copied ${copy.name}`);
      return { kind: 'waternode', id: copy.id, item: copy };
    }

    if (kind === 'waterway') {
      const src = (state.waterways || []).find(w => w.id === req.id);
      if (!src) return null;
      const copy = siteTools.normalizeWaterway({
        ...src,
        id: uid('ww'),
        name: `${src.name || src.kind} Copy`,
        pts: (src.pts || []).map(p => ({ x: p.x, y: p.y }))
      });
      state.waterways.push(copy);
      state.selectedIds = [];
      state.selectedItem = { kind: 'waterway', id: copy.id };
      state.multiSelected = { ...emptyMultiSelected(), waterway: [copy.id] };
      refreshAll({ silentUndo: true, forceSidebar: true });
      toast(`Alt-Copied ${copy.name}`);
      return { kind: 'waterway', id: copy.id, item: copy };
    }

    if (kind === 'refimage') {
      const src = (state.refImages || []).find(im => im.id === req.id);
      if (!src) return null;
      const copy = normalizeRefImage({
        ...src,
        id: uid('img'),
        name: `${src.name || 'Image'} Copy`,
        zOrder: (state.refImages || []).reduce((m, x) => Math.max(m, x.zOrder || 0), 0) + 1
      });
      state.refImages.push(copy);
      state.selectedRefImageId = copy.id;
      state.selectedIds = [];
      state.selectedItem = { kind: 'refimage', id: copy.id };
      refreshAll({ silentUndo: true, forceSidebar: true });
      toast(`Alt-Copied Image "${copy.name}"`);
      return { kind: 'refimage', id: copy.id, item: copy };
    }
    return null;
  }

  function updateVolume(id, patch, opts = {}) {
    const vol = getVolume(id);
    if (!vol) return;
    if (!opts.silentUndo) pushUndo();
    Object.assign(vol, patch);
    if (typeof patch.areaLocked === 'boolean') {
      vol.freeResize = !patch.areaLocked;
    } else if (typeof patch.freeResize === 'boolean') {
      vol.areaLocked = !patch.freeResize;
    }
    syncCustomTemplateFromVolume(vol);
    refreshAll(opts);
  }

  function updateVolumesBatch(updates, opts = {}) {
    if (!opts.silentUndo) pushUndo();
    for (const u of updates) {
      const vol = getVolume(u.id);
      if (vol) {
        const { id, ...rest } = u;
        Object.assign(vol, rest);
        syncCustomTemplateFromVolume(vol);
      }
    }
    refreshAll(opts);
  }

  function removeVolumes(ids) {
    if (!ids.length) return;
    pushUndo();
    const drop = new Set(ids);
    state.volumes = state.volumes.filter(v => !drop.has(v.id));
    state.selectedIds = state.selectedIds.filter(id => !drop.has(id));
    refreshAll({ forceSidebar: true });
  }

  function _getSelectedArchItems() {
    const ms = state.multiSelected || emptyMultiSelected();
    const vIds = new Set([...(state.selectedIds || []), ...(ms.volumes || [])]);
    const tIds = new Set(ms.terrain || []);
    const cIds = new Set(ms.circulation || []);
    const slIds = new Set(ms.slab || []);
    const cnIds = new Set(ms.canopy || []);
    if (state.selectedItem && state.selectedItem.id) {
      if (state.selectedItem.kind === 'terrain') tIds.add(state.selectedItem.id);
      else if (state.selectedItem.kind === 'circulation') cIds.add(state.selectedItem.id);
      else if (state.selectedItem.kind === 'slab') slIds.add(state.selectedItem.id);
      else if (state.selectedItem.kind === 'canopy') cnIds.add(state.selectedItem.id);
    }
    return {
      volumes: (state.volumes || []).filter(v => vIds.has(v.id)),
      terrain: (state.terrainMods || []).filter(m => tIds.has(m.id)),
      circulation: (state.circulations || []).filter(c => cIds.has(c.id)),
      slab: (state.slabs || []).filter(s => slIds.has(s.id)),
      canopy: (state.canopies || []).filter(c => cnIds.has(c.id))
    };
  }

  function groupSelected() {
    const sel = _getSelectedArchItems();
    const total = sel.volumes.length + sel.terrain.length + sel.circulation.length + sel.slab.length + sel.canopy.length;
    if (total < 2) {
      toast('Select 2+ objects (masses, pads, ramps, stairs, slabs, canopies) via Box Select or Shift+click to group');
      return;
    }
    pushUndo();
    const gid = 'G' + state.nextGroupNum++;
    for (const v of sel.volumes) v.groupId = gid;
    for (const m of sel.terrain) m.groupId = gid;
    for (const c of sel.circulation) c.groupId = gid;
    for (const s of sel.slab) s.groupId = gid;
    for (const cn of sel.canopy) cn.groupId = gid;
    selectGroup(gid, sel.volumes[0] ? sel.volumes[0].id : null);
    toast(`Grouped ${total} objects (${gid})`);
  }

  function ungroupSelected() {
    const sel = _getSelectedArchItems();
    const gids = new Set();
    const allSel = [...sel.volumes, ...sel.terrain, ...sel.circulation, ...sel.slab, ...sel.canopy];
    if (!allSel.length) return;
    pushUndo();
    for (const item of allSel) {
      if (item.groupId) gids.add(item.groupId);
      item.groupId = null;
    }
    for (const arr of [state.volumes, state.terrainMods, state.circulations, state.slabs, state.canopies]) {
      for (const item of (arr || [])) {
        if (item.groupId && gids.has(item.groupId)) item.groupId = null;
      }
    }
    refreshAll({ forceSidebar: true });
    toast('Ungrouped selection');
  }

  function captureGroupTransformOrigin(extraInclude = null) {
    const sel = _getSelectedArchItems();
    if (extraInclude && extraInclude.kind && extraInclude.id) {
      const k = extraInclude.kind === 'volume' ? 'volumes' : extraInclude.kind;
      const arrMap = {
        volumes: state.volumes || [],
        terrain: state.terrainMods || [],
        circulation: state.circulations || [],
        slab: state.slabs || [],
        canopy: state.canopies || []
      };
      if (arrMap[k] && !sel[k].some(x => x.id === extraInclude.id)) {
        const found = arrMap[k].find(x => x.id === extraInclude.id);
        if (found) sel[k].push(found);
      }
    }
    const ptsForCenter = [];
    for (const v of sel.volumes) ptsForCenter.push({ x: v.x, y: v.y });
    for (const m of sel.terrain) {
      const st = siteTools.getPolygonStats(m.pts);
      ptsForCenter.push({ x: st.cx, y: st.cy });
    }
    for (const c of sel.circulation) ptsForCenter.push({ x: c.x, y: c.y });
    for (const s of sel.slab) {
      const st = siteTools.getPolygonStats(s.pts);
      ptsForCenter.push({ x: st.cx, y: st.cy });
    }
    for (const cn of sel.canopy) {
      const st = siteTools.getPolygonStats(cn.pts);
      ptsForCenter.push({ x: st.cx, y: st.cy });
    }
    if (!ptsForCenter.length) return null;
    let ax = 0, ay = 0;
    for (const p of ptsForCenter) { ax += p.x; ay += p.y; }
    ax /= ptsForCenter.length;
    ay /= ptsForCenter.length;
    const origAnchorGroundZ = eng.getOriginalGroundZ(ax, ay);

    const allSelItems = [...sel.volumes, ...sel.terrain, ...sel.circulation, ...sel.slab, ...sel.canopy];
    const firstGid = allSelItems.length >= 2 ? (allSelItems[0].groupId || null) : null;
    const isGrouped = !!(firstGid && allSelItems.every(it => it.groupId === firstGid));

    return {
      anchorX: ax,
      anchorY: ay,
      origAnchorGroundZ,
      isGrouped,
      groupId: isGrouped ? firstGid : null,
      totalCount: allSelItems.length,
      volumes: sel.volumes.map(v => ({
        id: v.id, x: v.x, y: v.y, zBase: v.zBase, rot: v.rot || 0,
        origGradedZ: eng.getGroundZ(v.x, v.y)
      })),
      terrain: sel.terrain.map(m => {
        const st = siteTools.getPolygonStats(m.pts);
        return {
          id: m.id,
          pts: m.pts.map(p => ({ x: p.x, y: p.y })),
          rotDeg: m.rotDeg || 0,
          mode: m.mode,
          targetZ: m.targetZ,
          deltaZ: m.deltaZ || 0,
          zOffset: m.zOffset || 0,
          origCx: st.cx,
          origCy: st.cy,
          origAvgOrigZ: st.avgOrigZ
        };
      }),
      circulation: sel.circulation.map(c => ({
        id: c.id, x: c.x, y: c.y, rot: c.rot || 0,
        autoTerrainZ: c.autoTerrainZ !== false,
        zStart: c.zStart, zEnd: c.zEnd,
        startLift: c.startLift || 0, endLift: c.endLift || 0
      })),
      slab: sel.slab.map(s => {
        const st = siteTools.getPolygonStats(s.pts);
        return {
          id: s.id,
          pts: s.pts.map(p => ({ x: p.x, y: p.y })),
          rotDeg: s.rotDeg || 0,
          origCx: st.cx,
          origCy: st.cy,
          zTop: s.zTop
        };
      }),
      canopy: sel.canopy.map(cn => {
        const st = siteTools.getPolygonStats(cn.pts);
        return {
          id: cn.id,
          pts: cn.pts.map(p => ({ x: p.x, y: p.y })),
          rotDeg: cn.rotDeg || 0,
          origCx: st.cx,
          origCy: st.cy,
          autoHeight: cn.autoHeight !== false,
          zEave: cn.zEave,
          clearHeight: cn.clearHeight || 3.2
        };
      })
    };
  }

  function applyGroupTransform(origin, dx = 0, dy = 0, dRot = 0, extraDz = 0, opts = {}) {
    if (!origin) return;
    if (!opts.silentUndo) pushUndo();
    const newAx = origin.anchorX + dx;
    const newAy = origin.anchorY + dy;
    const c = Math.cos(dRot);
    const s = Math.sin(dRot);
    const rotateIndividual = (opts.individualRotate !== undefined) ? !!opts.individualRotate : !origin.isGrouped;
    const rotPt = (px, py) => {
      const ux = px - origin.anchorX;
      const uy = py - origin.anchorY;
      return {
        x: Math.round((newAx + ux * c - uy * s) * 100) / 100,
        y: Math.round((newAy + ux * s + uy * c) * 100) / 100
      };
    };
    const rotPtAround = (px, py, cx0, cy0) => {
      const ux = px - cx0;
      const uy = py - cy0;
      return {
        x: Math.round((cx0 + dx + ux * c - uy * s) * 100) / 100,
        y: Math.round((cy0 + dy + ux * s + uy * c) * 100) / 100
      };
    };

    // Adapt assembly elevation to Kotagiri hill slope when moving across terrain (in-place rotation keeps Z steady)
    let dzHill = 0;
    if (opts.adaptToHill !== false && (Math.abs(dx) > 1e-4 || Math.abs(dy) > 1e-4)) {
      if (origin.terrain.length > 0) {
        // Use primary pad's hill elevation change so masses snapped onto pads remain strictly flush
        const p0 = origin.terrain[0];
        const newPts0 = p0.pts.map(pt => rotateIndividual ? rotPtAround(pt.x, pt.y, p0.origCx, p0.origCy) : rotPt(pt.x, pt.y));
        const newStats0 = siteTools.getPolygonStats(newPts0);
        dzHill = newStats0.avgOrigZ - p0.origAvgOrigZ;
      } else {
        dzHill = eng.getOriginalGroundZ(newAx, newAy) - origin.origAnchorGroundZ;
      }
    }
    const dzTotal = dzHill + (extraDz || 0);
    const dDeg = (dRot * 180) / Math.PI;

    // 1. Update Pads first (so heightfield adapts before circulation re-evaluates)
    for (const om of origin.terrain) {
      const idx = (state.terrainMods || []).findIndex(m => m.id === om.id);
      if (idx < 0) continue;
      const newPts = om.pts.map(pt => rotateIndividual ? rotPtAround(pt.x, pt.y, om.origCx, om.origCy) : rotPt(pt.x, pt.y));
      const patch = { pts: newPts, rotDeg: om.rotDeg + dDeg };
      if (om.mode === 'terrace') {
        if (Math.abs(extraDz || 0) > 1e-4) {
          patch.zOffset = Math.round(((om.zOffset || 0) + extraDz) * 100) / 100;
        }
      } else if (om.mode !== 'offset') {
        patch.targetZ = Math.round((om.targetZ + dzTotal) * 100) / 100;
      } else if (Math.abs(extraDz || 0) > 1e-4) {
        patch.deltaZ = Math.round((om.deltaZ + extraDz) * 100) / 100;
      }
      state.terrainMods[idx] = siteTools.normalizeTerrainMod({ ...state.terrainMods[idx], ...patch, id: om.id });
    }

    // 2. Update Cantilever / Lifted Slabs
    for (const os of origin.slab) {
      const idx = (state.slabs || []).findIndex(sl => sl.id === os.id);
      if (idx < 0) continue;
      const newPts = os.pts.map(pt => rotateIndividual ? rotPtAround(pt.x, pt.y, os.origCx, os.origCy) : rotPt(pt.x, pt.y));
      state.slabs[idx] = siteTools.normalizeSlab({
        ...state.slabs[idx],
        pts: newPts,
        rotDeg: os.rotDeg + dDeg,
        zTop: Math.round((os.zTop + dzTotal) * 100) / 100,
        id: os.id
      });
    }

    // 3. Update Volumes (Masses) — individual in-place spin when ungrouped, rigid orbital rotation when grouped
    for (const ov of origin.volumes) {
      const v = getVolume(ov.id);
      if (!v) continue;
      const np = rotateIndividual
        ? { x: Math.round((ov.x + dx) * 100) / 100, y: Math.round((ov.y + dy) * 100) / 100 }
        : rotPt(ov.x, ov.y);
      v.x = np.x;
      v.y = np.y;
      v.rot = ov.rot + dRot;
      v.zBase = Math.round((ov.zBase + dzTotal) * 100) / 100;
      syncCustomTemplateFromVolume(v);
    }

    // 4. Update Shade Canopies
    for (const ocn of origin.canopy) {
      const idx = (state.canopies || []).findIndex(cn => cn.id === ocn.id);
      if (idx < 0) continue;
      const newPts = ocn.pts.map(pt => rotateIndividual ? rotPtAround(pt.x, pt.y, ocn.origCx, ocn.origCy) : rotPt(pt.x, pt.y));
      const patch = { pts: newPts, rotDeg: ocn.rotDeg + dDeg };
      if (!ocn.autoHeight) {
        patch.zEave = Math.round((ocn.zEave + dzTotal) * 100) / 100;
      }
      state.canopies[idx] = siteTools.normalizeCanopy({ ...state.canopies[idx], ...patch, id: ocn.id });
    }

    // 5. Update Ramps & Stairs (autoTerrainZ automatically adapts to newly moved hill/pads/slabs/masses!)
    for (const oc of origin.circulation) {
      const idx = (state.circulations || []).findIndex(c => c.id === oc.id);
      if (idx < 0) continue;
      const np = rotateIndividual
        ? { x: Math.round((oc.x + dx) * 100) / 100, y: Math.round((oc.y + dy) * 100) / 100 }
        : rotPt(oc.x, oc.y);
      const patch = { x: np.x, y: np.y, rot: oc.rot + dRot };
      if (!oc.autoTerrainZ) {
        patch.zStart = Math.round((oc.zStart + dzTotal) * 100) / 100;
        patch.zEnd = Math.round((oc.zEnd + dzTotal) * 100) / 100;
      }
      state.circulations[idx] = siteTools.normalizeCirculation({ ...state.circulations[idx], ...patch, id: oc.id });
    }

    refreshAll(opts);
  }

  function rotateSelectedGroup(deltaDeg) {
    const origin = captureGroupTransformOrigin();
    if (!origin) return;
    applyGroupTransform(origin, 0, 0, (deltaDeg * Math.PI) / 180, 0, { forceSidebar: true });
  }

  function findNearestOtherVolume(vol) {
    let best = null;
    let bestDist = Infinity;
    for (const other of state.volumes) {
      if (other.id === vol.id) continue;
      const d = eng.minEdgeDistanceRects(vol, other, state.useGross);
      if (d < bestDist) {
        bestDist = d;
        best = other;
      }
    }
    return best;
  }

  function snapVolumeToNearest(volId, opts = {}) {
    const vol = getVolume(volId);
    if (!vol) return false;
    const B = findNearestOtherVolume(vol);
    if (!B) {
      toast('No nearby mass to snap to');
      return false;
    }
    const rotB = B.rot || 0;
    const matchAngle = opts.matchAngle !== false;
    const newRot = matchAngle
      ? rotB + Math.round(((vol.rot || 0) - rotB) / (Math.PI * 0.5)) * (Math.PI * 0.5)
      : (vol.rot || 0);

    const cB = Math.cos(rotB), sB = Math.sin(rotB);
    const dx = vol.x - B.x, dy = vol.y - B.y;
    const rx = dx * cB + dy * sB;
    const ry = -dx * sB + dy * cB;

    const dimsA = eng.getEffectiveDims({ ...vol, rot: newRot }, state.useGross);
    const dimsB = eng.getEffectiveDims(B, state.useGross);
    const dRot = newRot - rotB;
    const ca = Math.abs(Math.cos(dRot)), sa = Math.abs(Math.sin(dRot));
    const halfAx = (dimsA.w * ca + dimsA.d * sa) * 0.5;
    const halfAy = (dimsA.w * sa + dimsA.d * ca) * 0.5;
    const halfBx = dimsB.w * 0.5;
    const halfBy = dimsB.d * 0.5;
    const abutX = halfBx + halfAx;
    const abutY = halfBy + halfAy;

    let targetRx = rx;
    let targetRy = ry;
    if (Math.abs(rx) / Math.max(1, abutX) >= Math.abs(ry) / Math.max(1, abutY)) {
      targetRx = (rx >= 0 ? 1 : -1) * abutX;
      let bestY = ry, bestDY = 3.0;
      for (const cy of [0, halfBy - halfAy, -(halfBy - halfAy)]) {
        const dist = Math.abs(ry - cy);
        if (dist < bestDY) { bestDY = dist; bestY = cy; }
      }
      targetRy = bestY;
    } else {
      targetRy = (ry >= 0 ? 1 : -1) * abutY;
      let bestX = rx, bestDX = 3.0;
      for (const cx of [0, halfBx - halfAx, -(halfBx - halfAx)]) {
        const dist = Math.abs(rx - cx);
        if (dist < bestDX) { bestDX = dist; bestX = cx; }
      }
      targetRx = bestX;
    }

    const nx = B.x + targetRx * cB - targetRy * sB;
    const ny = B.y + targetRx * sB + targetRy * cB;
    const zOffset = vol.zBase - eng.getGroundZ(vol.x, vol.y);
    const zBase = Math.round((eng.getGroundZ(nx, ny) + zOffset) * 100) / 100;
    updateVolume(vol.id, { x: nx, y: ny, rot: newRot, zBase }, { forceSidebar: true });
    toast(`Snapped ${vol.ref || vol.id} to ${B.ref || B.id}`);
    return true;
  }

  function matchNearestAngle(volId) {
    const vol = getVolume(volId);
    if (!vol) return false;
    const B = findNearestOtherVolume(vol);
    if (!B) {
      toast('No nearby bubble to match angle');
      return false;
    }
    updateVolume(vol.id, { rot: B.rot || 0 }, { forceSidebar: true });
    toast(`Matched angle to ${B.ref || B.id}`);
    return true;
  }

  function alignSelectedVolumes(mode) {
    const selVols = state.selectedIds.map(getVolume).filter(Boolean);
    if (selVols.length < 2) {
      toast('Select 2 or more bubbles to align');
      return false;
    }
    const anchor = selVols[0];
    const theta = anchor.rot || 0;
    const c = Math.cos(theta), s = Math.sin(theta);

    const items = selVols.map((v) => {
      const dx = v.x - anchor.x;
      const dy = v.y - anchor.y;
      const u = dx * c + dy * s;
      const vCoord = -dx * s + dy * c;
      const dims = eng.getEffectiveDims(v, state.useGross);
      const dRot = (v.rot || 0) - theta;
      const ca = Math.abs(Math.cos(dRot)), sa = Math.abs(Math.sin(dRot));
      const hu = (dims.w * ca + dims.d * sa) * 0.5;
      const hv = (dims.w * sa + dims.d * ca) * 0.5;
      return {
        vol: v,
        dims,
        u,
        v: vCoord,
        hu,
        hv,
        targetU: u,
        targetV: vCoord,
        targetRot: v.rot || 0,
        targetZBase: v.zBase
      };
    });

    const a0 = items[0];
    if (mode === 'left') {
      items.forEach(it => { it.targetU = -a0.hu + it.hu; });
    } else if (mode === 'center-u') {
      items.forEach(it => { it.targetU = 0; });
    } else if (mode === 'right') {
      items.forEach(it => { it.targetU = a0.hu - it.hu; });
    } else if (mode === 'top') {
      items.forEach(it => { it.targetV = a0.hv - it.hv; });
    } else if (mode === 'center-v') {
      items.forEach(it => { it.targetV = 0; });
    } else if (mode === 'bottom') {
      items.forEach(it => { it.targetV = -a0.hv + it.hv; });
    } else if (mode === 'abut-row') {
      const sorted = items.slice().sort((a, b) => a.u - b.u);
      let curU = sorted[0].u - sorted[0].dims.w * 0.5;
      for (const it of sorted) {
        it.targetRot = theta;
        it.targetV = 0;
        it.targetU = curU + it.dims.w * 0.5;
        curU += it.dims.w;
      }
    } else if (mode === 'abut-col') {
      const sorted = items.slice().sort((a, b) => b.v - a.v);
      let curV = sorted[0].v + sorted[0].dims.d * 0.5;
      for (const it of sorted) {
        it.targetRot = theta;
        it.targetU = 0;
        it.targetV = curV - it.dims.d * 0.5;
        curV -= it.dims.d;
      }
    } else if (mode === 'dist-u') {
      const sorted = items.slice().sort((a, b) => a.u - b.u);
      const u0 = sorted[0].u;
      const span = sorted[sorted.length - 1].u - u0;
      sorted.forEach((it, idx) => { it.targetU = u0 + (span * idx) / (sorted.length - 1); });
    } else if (mode === 'dist-v') {
      const sorted = items.slice().sort((a, b) => a.v - b.v);
      const v0 = sorted[0].v;
      const span = sorted[sorted.length - 1].v - v0;
      sorted.forEach((it, idx) => { it.targetV = v0 + (span * idx) / (sorted.length - 1); });
    } else if (mode === 'match-angle') {
      items.forEach(it => { it.targetRot = theta; });
    } else if (mode === 'match-z') {
      items.forEach(it => { it.targetZBase = Math.round(anchor.zBase * 100) / 100; });
    }

    const updates = items.map((it) => {
      if (mode === 'match-angle') return { id: it.vol.id, rot: it.targetRot };
      if (mode === 'match-z') return { id: it.vol.id, zBase: it.targetZBase };
      const nx = anchor.x + it.targetU * c - it.targetV * s;
      const ny = anchor.y + it.targetU * s + it.targetV * c;
      const zOffset = it.vol.zBase - eng.getGroundZ(it.vol.x, it.vol.y);
      const zBase = Math.round((eng.getGroundZ(nx, ny) + zOffset) * 100) / 100;
      return { id: it.vol.id, x: nx, y: ny, rot: it.targetRot, zBase };
    });

    updateVolumesBatch(updates, { forceSidebar: true });
    toast(`Aligned ${selVols.length} masses (${mode})`);
    return true;
  }

  function addSectionPlane(raw = {}) {
    pushUndo();
    const used = new Set((state.planes || []).map(p => String(p.name || '').toUpperCase()));
    let code = 'A';
    for (let i = 0; i < 26; i++) {
      const ch = String.fromCharCode(65 + i);
      if (!used.has(ch)) { code = ch; break; }
    }
    if (used.has(code)) code = 'S' + (state.planes.length + 1);
    const id = 'sec-' + Date.now() + '-' + Math.random().toString(36).slice(2, 4);
    const plane = normalizePlane({
      ...raw,
      id,
      name: (raw && raw.name) || code
    });
    state.planes.push(plane);
    state.activePlaneId = plane.id;
    state.selectedIds = [];
    state.selectedItem = { kind: 'section', id: plane.id };
    state.multiSelected = emptyMultiSelected();
    refreshAll({ forceSidebar: true });
    sectionView.fitSection();
    const kindLbl = plane.kind === 'offset' ? ' (Offset)' : (plane.kind === 'aligned' ? ' (Aligned)' : '');
    toast(`Created Section ${plane.name}–${plane.name}'${kindLbl}`);
    return plane;
  }

  function convertActivePlaneKind(newKind) {
    const p = getActivePlane();
    if (!p || !['straight', 'offset', 'aligned'].includes(newKind)) return null;
    if ((p.kind || 'straight') === newKind) return p;
    pushUndo();
    const rad0 = (p.angleDeg || 0) * Math.PI / 180;
    const tx0 = Math.cos(rad0), ty0 = Math.sin(rad0);
    const vx0 = -ty0, vy0 = tx0;

    if (newKind === 'straight') {
      p.kind = 'straight';
      p.breaks = [];
      p.offsets = [0];
      p.points = null;
    } else if (newKind === 'offset') {
      p.kind = 'offset';
      if (!Array.isArray(p.breaks) || !p.breaks.length) {
        p.breaks = [0];
        p.offsets = [0, 12];
      }
      p.points = null;
    } else if (newKind === 'aligned') {
      const info = eng.getPlaneSegments(p);
      let pts = [];
      if (info.kind === 'offset' && info.polylineWorld.length >= 4) {
        pts = info.polylineWorld.map(q => ({ x: Math.round(q.x * 100) / 100, y: Math.round(q.y * 100) / 100 }));
        if (p.flipped) pts.reverse();
      } else {
        const half = 45;
        pts = [
          { x: Math.round((p.cx - half * tx0) * 100) / 100, y: Math.round((p.cy - half * ty0) * 100) / 100 },
          { x: Math.round((p.cx + 10 * vx0) * 100) / 100, y: Math.round((p.cy + 10 * vy0) * 100) / 100 },
          { x: Math.round((p.cx + half * tx0) * 100) / 100, y: Math.round((p.cy + half * ty0) * 100) / 100 }
        ];
      }
      p.kind = 'aligned';
      p.points = pts;
      p.breaks = [];
      p.offsets = [0];
    }
    refreshAll({ forceSidebar: true });
    sectionView.fitSection();
    toast(`Section ${p.name}–${p.name}' switched to ${newKind}`);
    return p;
  }

  function addOffsetJogToActivePlane() {
    const p = getActivePlane();
    if (!p) return null;
    if (p.kind !== 'offset') {
      return convertActivePlaneKind('offset');
    }
    pushUndo();
    const breaks = (Array.isArray(p.breaks) ? p.breaks.slice() : [0]).sort((a, b) => a - b);
    const offsets = Array.isArray(p.offsets) ? p.offsets.slice() : [0, 12];
    const lastB = breaks.length ? breaks[breaks.length - 1] : 0;
    const newB = Math.round((lastB + 15) * 10) / 10;
    const lastOff = offsets.length ? offsets[offsets.length - 1] : 0;
    breaks.push(newB);
    offsets.push(Math.round((lastOff + 10) * 10) / 10);
    p.breaks = breaks;
    p.offsets = offsets;
    refreshAll({ forceSidebar: true });
    toast(`Added offset jog at s = ${newB} m`);
    return p;
  }

  function removeOffsetJogFromActivePlane(breakIdx) {
    const p = getActivePlane();
    if (!p || p.kind !== 'offset') return null;
    pushUndo();
    const breaks = (Array.isArray(p.breaks) ? p.breaks.slice() : []);
    const offsets = (Array.isArray(p.offsets) ? p.offsets.slice() : []);
    const idx = Math.max(0, Math.min(breaks.length - 1, Number(breakIdx) || 0));
    breaks.splice(idx, 1);
    offsets.splice(idx + 1, 1);
    if (breaks.length === 0) {
      p.kind = 'straight';
      p.breaks = [];
      p.offsets = [0];
    } else {
      p.breaks = breaks;
      p.offsets = offsets;
    }
    refreshAll({ forceSidebar: true });
    return p;
  }

  function addAlignedVertexToActivePlane(pt = null, insertIdx = null) {
    let p = getActivePlane();
    if (!p) return null;
    if (p.kind !== 'aligned' || !Array.isArray(p.points) || p.points.length < 3) {
      p = convertActivePlaneKind('aligned');
      if (!pt) return p;
    }
    pushUndo();
    const pts = p.points.map(q => ({ ...q }));
    if (pt && Number.isFinite(Number(pt.x)) && Number.isFinite(Number(pt.y))) {
      const idx = (Number.isInteger(insertIdx) && insertIdx >= 1 && insertIdx <= pts.length) ? insertIdx : (pts.length - 1);
      pts.splice(idx, 0, { x: Math.round(pt.x * 100) / 100, y: Math.round(pt.y * 100) / 100 });
    } else {
      let bestIdx = 0, bestLen = -1;
      for (let i = 0; i < pts.length - 1; i++) {
        const l = Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
        if (l > bestLen) { bestLen = l; bestIdx = i; }
      }
      const a = pts[bestIdx], b = pts[bestIdx + 1];
      pts.splice(bestIdx + 1, 0, {
        x: Math.round(((a.x + b.x) * 0.5) * 100) / 100,
        y: Math.round(((a.y + b.y) * 0.5) * 100) / 100
      });
    }
    p.points = pts;
    const sum = pts.reduce((acc, q) => ({ x: acc.x + q.x, y: acc.y + q.y }), { x: 0, y: 0 });
    p.cx = Math.round((sum.x / pts.length) * 100) / 100;
    p.cy = Math.round((sum.y / pts.length) * 100) / 100;
    refreshAll({ forceSidebar: true });
    toast(`Added bend vertex (${pts.length} points)`);
    return p;
  }

  function removeAlignedVertexFromActivePlane(idx) {
    const p = getActivePlane();
    if (!p || p.kind !== 'aligned' || !Array.isArray(p.points)) return null;
    if (p.points.length <= 2) return null;
    pushUndo();
    const pts = p.points.map(q => ({ ...q }));
    const rmIdx = Math.max(0, Math.min(pts.length - 1, Number(idx) || 0));
    pts.splice(rmIdx, 1);
    if (pts.length < 3) {
      const a = pts[0], b = pts[1] || a;
      p.kind = 'straight';
      p.cx = Math.round(((a.x + b.x) * 0.5) * 100) / 100;
      p.cy = Math.round(((a.y + b.y) * 0.5) * 100) / 100;
      p.angleDeg = Math.round(Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI * 10) / 10;
      p.points = null;
    } else {
      p.points = pts;
      const sum = pts.reduce((acc, q) => ({ x: acc.x + q.x, y: acc.y + q.y }), { x: 0, y: 0 });
      p.cx = Math.round((sum.x / pts.length) * 100) / 100;
      p.cy = Math.round((sum.y / pts.length) * 100) / 100;
    }
    refreshAll({ forceSidebar: true });
    return p;
  }

  function updateActivePlane(patch, opts = {}) {
    const p = getActivePlane();
    if (!p) return;
    if (p.kind === 'aligned' && Array.isArray(p.points) && !patch.points) {
      const nextCx = patch.cx !== undefined ? Number(patch.cx) : p.cx;
      const nextCy = patch.cy !== undefined ? Number(patch.cy) : p.cy;
      let pts = p.points.map(q => ({ x: q.x, y: q.y }));
      if (patch.cx !== undefined || patch.cy !== undefined) {
        const dx = nextCx - p.cx, dy = nextCy - p.cy;
        pts = pts.map(q => ({ x: Math.round((q.x + dx) * 100) / 100, y: Math.round((q.y + dy) * 100) / 100 }));
      }
      if (patch.angleDeg !== undefined && Number.isFinite(Number(patch.angleDeg))) {
        const dRad = (Number(patch.angleDeg) - (p.angleDeg || 0)) * Math.PI / 180;
        const c = Math.cos(dRad), s = Math.sin(dRad);
        pts = pts.map(q => {
          const rx = q.x - nextCx, ry = q.y - nextCy;
          return {
            x: Math.round((nextCx + rx * c - ry * s) * 100) / 100,
            y: Math.round((nextCy + rx * s + ry * c) * 100) / 100
          };
        });
      }
      p.points = pts;
    }
    Object.assign(p, patch);
    if (Array.isArray(p.breaks)) {
      // Keep breaks paired cleanly with offsets when updating offsets or breaks
      const lenB = p.breaks.length;
      if (!Array.isArray(p.offsets) || p.offsets.length !== lenB + 1) {
        const nextOff = [];
        for (let i = 0; i < lenB + 1; i++) {
          nextOff.push(Array.isArray(p.offsets) && Number.isFinite(Number(p.offsets[i])) ? Number(p.offsets[i]) : i * 12);
        }
        p.offsets = nextOff;
      }
    }
    refreshAll(opts);
  }

  function setActivePlane(planeId, fit = false) {
    if (!planeId) return;
    const found = state.planes.find(p => p.id === planeId);
    if (!found) return;
    state.activePlaneId = found.id;
    refreshAll({ forceSidebar: true });
    if (fit) sectionView.fitSection();
  }

  function addDimension(view, p1, p2) {
    pushUndo();
    const dim = normalizeDimension({
      id: 'dim-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
      view,
      p1,
      p2,
      style: { ...normalizeDimStyle(state.dimStyle) }
    });
    state.dimensions.push(dim);
    refreshAll();
    return dim;
  }

  function addSectionDimension(planeId, s1, z1, s2, z2) {
    pushUndo();
    const dim = normalizeDimension({
      id: 'dim-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
      view: 'section',
      planeId,
      s1,
      z1,
      s2,
      z2,
      style: { ...normalizeDimStyle(state.dimStyle) }
    });
    state.dimensions.push(dim);
    refreshAll();
    return dim;
  }

  function updateDimension(id, patch, opts = {}) {
    const dim = state.dimensions.find(d => d.id === id);
    if (!dim) return;
    if (!opts.silentUndo) pushUndo();
    if (patch && patch.style) {
      dim.style = normalizeDimStyle({ ...(dim.style || {}), ...patch.style });
      const { style: _s, ...rest } = patch;
      Object.assign(dim, rest);
    } else {
      Object.assign(dim, patch);
    }
    refreshAll(opts);
  }

  function updateDimensionsBatch(ids, patch, opts = {}) {
    const idSet = new Set(ids || []);
    if (!idSet.size) return;
    if (!opts.silentUndo) pushUndo();
    for (const dim of state.dimensions) {
      if (!idSet.has(dim.id)) continue;
      if (patch && patch.style) {
        dim.style = normalizeDimStyle({ ...(dim.style || {}), ...patch.style });
        const { style: _s, ...rest } = patch;
        Object.assign(dim, rest);
      } else {
        Object.assign(dim, patch);
      }
    }
    refreshAll(opts);
  }

  function updateAnnotationsBatch(ids, patch, opts = {}) {
    const idSet = new Set(ids || []);
    if (!idSet.size) return;
    if (!opts.silentUndo) pushUndo();
    for (const ann of (state.annotations || [])) {
      if (!idSet.has(ann.id)) continue;
      Object.assign(ann, patch);
    }
    refreshAll(opts);
  }

  function updateTerrainModsBatch(ids, patch, opts = {}) {
    const idSet = new Set(ids || []);
    if (!idSet.size) return;
    if (!opts.silentUndo) pushUndo();
    for (let i = 0; i < (state.terrainMods || []).length; i++) {
      const m = state.terrainMods[i];
      if (!idSet.has(m.id)) continue;
      const p = typeof patch === 'function' ? patch(m) : patch;
      state.terrainMods[i] = siteTools.normalizeTerrainMod({ ...m, ...p, id: m.id });
    }
    refreshAll(opts);
  }

  function updateSlabsBatch(ids, patch, opts = {}) {
    const idSet = new Set(ids || []);
    if (!idSet.size) return;
    if (!opts.silentUndo) pushUndo();
    for (let i = 0; i < (state.slabs || []).length; i++) {
      const s = state.slabs[i];
      if (!idSet.has(s.id)) continue;
      const p = typeof patch === 'function' ? patch(s) : patch;
      state.slabs[i] = siteTools.normalizeSlab({ ...s, ...p, id: s.id });
    }
    refreshAll(opts);
  }

  function updateCanopiesBatch(ids, patch, opts = {}) {
    const idSet = new Set(ids || []);
    if (!idSet.size) return;
    if (!opts.silentUndo) pushUndo();
    for (let i = 0; i < (state.canopies || []).length; i++) {
      const c = state.canopies[i];
      if (!idSet.has(c.id)) continue;
      const p = typeof patch === 'function' ? patch(c) : patch;
      state.canopies[i] = siteTools.normalizeCanopy({ ...c, ...p, id: c.id });
    }
    refreshAll(opts);
  }

  function updateCirculationsBatch(ids, patch, opts = {}) {
    const idSet = new Set(ids || []);
    if (!idSet.size) return;
    if (!opts.silentUndo) pushUndo();
    for (let i = 0; i < (state.circulations || []).length; i++) {
      const c = state.circulations[i];
      if (!idSet.has(c.id)) continue;
      const p = typeof patch === 'function' ? patch(c) : patch;
      state.circulations[i] = siteTools.normalizeCirculation({ ...c, ...p, id: c.id });
    }
    refreshAll(opts);
  }

  function updatePlacedTreesBatch(ids, patch, opts = {}) {
    const idSet = new Set(ids || []);
    if (!idSet.size) return;
    if (!opts.silentUndo) pushUndo();
    for (let i = 0; i < (state.placedTrees || []).length; i++) {
      const t = state.placedTrees[i];
      if (!idSet.has(t.id)) continue;
      const p = typeof patch === 'function' ? patch(t) : patch;
      state.placedTrees[i] = siteTools.normalizePlacedTree({ ...t, ...p, id: t.id });
    }
    refreshAll(opts);
  }

  function updateWaterwaysBatch(ids, patch, opts = {}) {
    const idSet = new Set(ids || []);
    if (!idSet.size) return;
    if (!opts.silentUndo) pushUndo();
    for (let i = 0; i < (state.waterways || []).length; i++) {
      const w = state.waterways[i];
      if (!idSet.has(w.id)) continue;
      state.waterways[i] = siteTools.normalizeWaterway({ ...w, ...patch, id: w.id });
    }
    refreshAll(opts);
  }

  function updateWaterNodesBatch(ids, patch, opts = {}) {
    const idSet = new Set(ids || []);
    if (!idSet.size) return;
    if (!opts.silentUndo) pushUndo();
    for (let i = 0; i < (state.waterNodes || []).length; i++) {
      const n = state.waterNodes[i];
      if (!idSet.has(n.id)) continue;
      state.waterNodes[i] = siteTools.normalizeWaterNode({ ...n, ...patch, id: n.id });
    }
    refreshAll(opts);
  }

  function deleteDimension(id) {
    pushUndo();
    state.dimensions = state.dimensions.filter(d => d.id !== id);
    if (state.selectedItem && state.selectedItem.kind === 'dim' && state.selectedItem.id === id) {
      state.selectedItem = null;
    }
    refreshAll({ forceSidebar: true });
  }

  function addTerrainMod(raw) {
    pushUndo();
    const isTerr = raw && raw.mode === 'terrace';
    const defIdx = state.terrainMods.filter(m => isTerr ? m.mode === 'terrace' : m.mode !== 'terrace').length + 1;
    const mod = siteTools.normalizeTerrainMod({
      ...raw,
      name: raw && raw.name ? raw.name : (isTerr ? `Stepped Terrace ${defIdx}` : `Pad ${defIdx}`)
    });
    state.terrainMods.push(mod);
    state.selectedIds = [];
    state.selectedItem = { kind: 'terrain', id: mod.id };
    state.sidebarTab = 'selected';
    refreshAll({ forceSidebar: true });
    return mod;
  }

  function updateTerrainMod(id, patch, opts = {}) {
    const idx = state.terrainMods.findIndex(m => m.id === id);
    if (idx < 0) return;
    if (!opts.silentUndo) pushUndo();
    const next = siteTools.normalizeTerrainMod({ ...state.terrainMods[idx], ...patch, id });
    state.terrainMods[idx] = next;
    refreshAll(opts);
  }

  function deleteTerrainMod(id) {
    pushUndo();
    state.terrainMods = state.terrainMods.filter(m => m.id !== id);
    if (state.selectedItem && state.selectedItem.kind === 'terrain' && state.selectedItem.id === id) {
      state.selectedItem = null;
    }
    refreshAll({ forceSidebar: true });
    toast('Deleted terrain pad');
  }

  function addCirculation(raw) {
    pushUndo();
    const count = state.circulations.length + 1;
    const defaultName = raw && raw.kind === 'stair' ? `Stair ${count}` : `Ramp ${count}`;
    const circ = siteTools.normalizeCirculation({
      ...raw,
      name: raw && raw.name ? raw.name : defaultName
    });
    state.circulations.push(circ);
    state.selectedIds = [];
    state.selectedItem = { kind: 'circulation', id: circ.id };
    state.sidebarTab = 'selected';
    refreshAll({ forceSidebar: true });
    return circ;
  }

  function updateCirculation(id, patch, opts = {}) {
    const idx = state.circulations.findIndex(c => c.id === id);
    if (idx < 0) return;
    if (!opts.silentUndo) pushUndo();
    const next = siteTools.normalizeCirculation({ ...state.circulations[idx], ...patch, id });
    state.circulations[idx] = next;
    refreshAll(opts);
  }

  function deleteCirculation(id) {
    pushUndo();
    state.circulations = state.circulations.filter(c => c.id !== id);
    if (state.selectedItem && state.selectedItem.kind === 'circulation' && state.selectedItem.id === id) {
      state.selectedItem = null;
    }
    refreshAll({ forceSidebar: true });
    toast(`Deleted ramp/stair`);
  }

  function addWaterway(raw) {
    pushUndo();
    const ww = siteTools.normalizeWaterway({
      ...raw,
      name: raw && raw.name ? raw.name : undefined
    });
    state.waterways.push(ww);
    state.layers.waterSystem = true;
    state.selectedIds = [];
    state.selectedItem = { kind: 'waterway', id: ww.id };
    state.sidebarTab = 'selected';
    refreshAll({ forceSidebar: true });
    toast(`Added ${ww.name}`);
    return ww;
  }

  function updateWaterway(id, patch, opts = {}) {
    const idx = state.waterways.findIndex(w => w.id === id);
    if (idx < 0) return;
    if (!opts.silentUndo) pushUndo();
    const next = siteTools.normalizeWaterway({ ...state.waterways[idx], ...patch, id });
    state.waterways[idx] = next;
    refreshAll(opts);
  }

  function deleteWaterway(id) {
    pushUndo();
    state.waterways = state.waterways.filter(w => w.id !== id);
    if (state.selectedItem && state.selectedItem.kind === 'waterway' && state.selectedItem.id === id) {
      state.selectedItem = null;
    }
    refreshAll({ forceSidebar: true });
    toast('Deleted waterway');
  }

  function addWaterNode(raw) {
    pushUndo();
    const nd = siteTools.normalizeWaterNode(raw);
    state.waterNodes.push(nd);
    state.layers.waterSystem = true;
    state.selectedIds = [];
    state.selectedItem = { kind: 'waternode', id: nd.id };
    state.sidebarTab = 'selected';
    refreshAll({ forceSidebar: true });
    toast(`Placed ${nd.name}`);
    return nd;
  }

  function updateWaterNode(id, patch, opts = {}) {
    const idx = state.waterNodes.findIndex(n => n.id === id);
    if (idx < 0) return;
    if (!opts.silentUndo) pushUndo();
    const next = siteTools.normalizeWaterNode({ ...state.waterNodes[idx], ...patch, id });
    state.waterNodes[idx] = next;
    refreshAll(opts);
  }

  function deleteWaterNode(id) {
    pushUndo();
    state.waterNodes = state.waterNodes.filter(n => n.id !== id);
    if (state.selectedItem && state.selectedItem.kind === 'waternode' && state.selectedItem.id === id) {
      state.selectedItem = null;
    }
    refreshAll({ forceSidebar: true });
    toast('Deleted water node');
  }

  function addPlacedTree(raw) {
    pushUndo();
    const tr = siteTools.normalizePlacedTree(raw);
    state.placedTrees.push(tr);
    state.layers.trees = true;
    state.selectedIds = [];
    state.selectedItem = { kind: 'tree', id: tr.id };
    state.multiSelected = { ...emptyMultiSelected(), tree: [tr.id] };
    state.sidebarTab = 'selected';
    refreshAll({ forceSidebar: true });
    toast(`Placed ${tr.name}`);
    return tr;
  }

  function updatePlacedTree(id, patch, opts = {}) {
    const idx = (state.placedTrees || []).findIndex(t => t.id === id);
    if (idx < 0) return;
    if (!opts.silentUndo) pushUndo();
    const next = siteTools.normalizePlacedTree({ ...state.placedTrees[idx], ...patch, id });
    state.placedTrees[idx] = next;
    refreshAll(opts);
  }

  function deletePlacedTree(id) {
    pushUndo();
    state.placedTrees = (state.placedTrees || []).filter(t => t.id !== id);
    if (state.selectedItem && state.selectedItem.kind === 'tree' && state.selectedItem.id === id) {
      state.selectedItem = null;
    }
    if (state.multiSelected && state.multiSelected.tree) {
      state.multiSelected.tree = state.multiSelected.tree.filter(x => x !== id);
    }
    refreshAll({ forceSidebar: true });
    toast('Deleted tree');
  }

  function addSlab(raw) {
    pushUndo();
    const sl = siteTools.normalizeSlab({
      ...raw,
      name: raw && raw.name ? raw.name : `Slab ${(state.slabs || []).length + 1}`
    });
    if (!state.slabs) state.slabs = [];
    state.slabs.push(sl);
    state.layers.slabs = true;
    state.selectedIds = [];
    state.selectedItem = { kind: 'slab', id: sl.id };
    state.multiSelected = { ...emptyMultiSelected(), slab: [sl.id] };
    state.sidebarTab = 'selected';
    refreshAll({ forceSidebar: true });
    toast(`Created ${sl.name}`);
    return sl;
  }

  function updateSlab(id, patch, opts = {}) {
    const idx = (state.slabs || []).findIndex(s => s.id === id);
    if (idx < 0) return;
    if (!opts.silentUndo) pushUndo();
    const next = siteTools.normalizeSlab({ ...state.slabs[idx], ...patch, id });
    state.slabs[idx] = next;
    refreshAll(opts);
  }

  function deleteSlab(id) {
    pushUndo();
    state.slabs = (state.slabs || []).filter(s => s.id !== id);
    if (state.selectedItem && state.selectedItem.kind === 'slab' && state.selectedItem.id === id) {
      state.selectedItem = null;
    }
    if (state.multiSelected && state.multiSelected.slab) {
      state.multiSelected.slab = state.multiSelected.slab.filter(x => x !== id);
    }
    refreshAll({ forceSidebar: true });
    toast('Deleted slab terrace');
  }

  function addCanopy(raw) {
    pushUndo();
    const cn = siteTools.normalizeCanopy({
      ...raw,
      name: raw && raw.name ? raw.name : `Canopy ${(state.canopies || []).length + 1}`
    });
    if (!state.canopies) state.canopies = [];
    state.canopies.push(cn);
    state.layers.canopies = true;
    state.selectedIds = [];
    state.selectedItem = { kind: 'canopy', id: cn.id };
    state.multiSelected = { ...emptyMultiSelected(), canopy: [cn.id] };
    state.sidebarTab = 'selected';
    refreshAll({ forceSidebar: true });
    toast(`Created ${cn.name}`);
    return cn;
  }

  function updateCanopy(id, patch, opts = {}) {
    const idx = (state.canopies || []).findIndex(c => c.id === id);
    if (idx < 0) return;
    if (!opts.silentUndo) pushUndo();
    const next = siteTools.normalizeCanopy({ ...state.canopies[idx], ...patch, id });
    state.canopies[idx] = next;
    refreshAll(opts);
  }

  function deleteCanopy(id) {
    pushUndo();
    state.canopies = (state.canopies || []).filter(c => c.id !== id);
    if (state.selectedItem && state.selectedItem.kind === 'canopy' && state.selectedItem.id === id) {
      state.selectedItem = null;
    }
    if (state.multiSelected && state.multiSelected.canopy) {
      state.multiSelected.canopy = state.multiSelected.canopy.filter(x => x !== id);
    }
    refreshAll({ forceSidebar: true });
    toast('Deleted shade canopy');
  }

  function setObjectOpacity(val, opts = {}) {
    const clamped = Math.round(Math.max(0.15, Math.min(1.0, Number(val) || 0.72)) * 100) / 100;
    state.objectOpacity = clamped;
    state.layers.transparentBubbles = clamped < 0.995;
    const rng = document.getElementById('rngObjectOpacity');
    const lbl = document.getElementById('lblObjectOpacity');
    const rngS = document.getElementById('rngSideObjectOpacity');
    const lblS = document.getElementById('lblSideObjectOpacity');
    const pct = `${Math.round(clamped * 100)}%`;
    if (rng) rng.value = clamped.toFixed(2);
    if (lbl) lbl.textContent = pct;
    if (rngS) rngS.value = clamped.toFixed(2);
    if (lblS) lblS.textContent = pct;
    refreshAll(opts);
  }

  function setInputMode(mode) {
    state.inputMode = ['auto', 'trackpad', 'mouse'].includes(mode) ? mode : 'auto';
    refreshAll({ forceSidebar: true });
    toast(`Input Mode: ${state.inputMode === 'trackpad' ? 'Trackpad' : (state.inputMode === 'mouse' ? 'Mouse' : 'Auto')}`);
  }

  function setPlanRotation(deg) {
    let d = Number(deg) || 0;
    while (d > 180) d -= 360;
    while (d < -180) d += 360;
    state.planRotationDeg = Math.round(d * 10) / 10;
    const rng = document.getElementById('rngPlanRotate');
    const inDeg = document.getElementById('inPlanRotateDeg');
    if (rng && document.activeElement !== rng) rng.value = state.planRotationDeg;
    if (inDeg && document.activeElement !== inDeg) inDeg.value = state.planRotationDeg;
    planView.render();
    schedulePersistAuto();
  }

  function set3DProjection(mode) {
    const next = mode === 'parallel' ? 'parallel' : 'perspective';
    state.view3dProjection = next;
    if (view3D && view3D.setProjectionMode) view3D.setProjectionMode(next);
    updateTopBarMetrics();
    schedulePersistAuto();
    toast(next === 'parallel' ? '3D Parallel (Orthographic) View' : '3D Perspective View');
  }

  function set3DDisplayMode(mode) {
    const next = mode === 'arctic' ? 'arctic' : 'shaded';
    state.view3dDisplayMode = next;
    refreshAll();
    toast(next === 'arctic' ? 'Arctic Clay 3D Mode' : 'Shaded 3D Mode');
  }

  // ==================== CASE-STUDY REFERENCE IMAGES ====================
  let _pendingImportImgView = 'plan';

  function _detectAutoScaleForImage(name, imgEl, naturalW, naturalH, view) {
    const cleanName = String(name || '');
    // 1. Check explicit real width in filename (e.g. "house_35m.png", "plan-28.5m.jpg")
    const mSpan = cleanName.match(/(?:^|[\s_\-(])(\d+(?:\.\d+)?)\s*m(?:eters?|tr)?(?:$|[\s_\-).])/i);
    if (mSpan) {
      const wM = Math.max(2, Math.min(400, parseFloat(mSpan[1])));
      return { widthM: wM, scaleNote: `Auto (${wM}m from filename)` };
    }
    // 2. Check architectural ratio in filename (e.g. "1-100", "1_200", "1-50", "scale500")
    const mRatio = cleanName.match(/(?:1\s*[:_\-]\s*|scale[\s_\-]*)(20|25|50|75|100|150|200|250|300|500|1000)(?:\b|_|-|\.)/i);
    if (mRatio) {
      const denom = parseInt(mRatio[1], 10);
      // Assume standard architectural export ~150 DPI
      const wM = Math.max(4, Math.min(400, Math.round(((naturalW / 150) * 0.0254 * denom) * 10) / 10));
      return { widthM: wM, scaleNote: `Auto (1:${denom} from name)` };
    }
    // 3. Scan bottom band of image for a crisp horizontal scale bar (high-contrast dark bar 5%–32% of width)
    if (imgEl && naturalW >= 80 && naturalH >= 60) {
      try {
        const sw = Math.min(400, naturalW);
        const sh = Math.max(30, Math.round(sw * (naturalH / naturalW)));
        const cvs = document.createElement('canvas');
        cvs.width = sw;
        cvs.height = sh;
        const c2 = cvs.getContext('2d');
        c2.drawImage(imgEl, 0, 0, sw, sh);
        const y0 = Math.floor(sh * 0.80);
        const bandH = sh - y0;
        const data = c2.getImageData(0, y0, sw, bandH).data;
        let bestBarPx = 0;
        let bestScore = 0;
        for (let r = 0; r < bandH; r++) {
          let run = 0;
          for (let x = 0; x < sw; x++) {
            const idx = (r * sw + x) * 4;
            const lum = (data[idx] * 0.299 + data[idx + 1] * 0.587 + data[idx + 2] * 0.114);
            const isDark = data[idx + 3] > 140 && lum < 75;
            if (isDark) {
              run++;
            } else {
              if (run >= sw * 0.06 && run <= sw * 0.34) {
                const score = run;
                if (score > bestScore) { bestScore = score; bestBarPx = run; }
              }
              run = 0;
            }
          }
        }
        if (bestBarPx > 0) {
          const assumedBarM = view === 'section' ? 5 : 10;
          const wM = Math.max(6, Math.min(260, Math.round((sw / bestBarPx) * assumedBarM * 10) / 10));
          return { widthM: wM, scaleNote: `Auto (Scale bar ≈ ${assumedBarM}m)` };
        }
      } catch (_) {}
    }
    // 4. Clean site-proportional fallback
    const defW = view === 'section' ? 36 : 44;
    return { widthM: defW, scaleNote: `Auto (Site fit ${defW}m)` };
  }

  function addRefImage(raw) {
    pushUndo();
    const activePlane = getActivePlane();
    const maxZ = (state.refImages || []).reduce((m, x) => Math.max(m, Number(x.zOrder) || 0), 0);
    const base = {
      x: planView ? planView.cam.cx : 0,
      y: planView ? planView.cam.cy : -15,
      s: sectionView ? sectionView.cam.cs : 0,
      z: sectionView ? sectionView.cam.cz : 1978,
      rotDeg: -(state.planRotationDeg || 0),
      planeId: activePlane ? activePlane.id : null,
      zOrder: maxZ + 1,
      ...raw
    };
    const img = normalizeRefImage(base);
    state.refImages = state.refImages || [];
    state.refImages.push(img);
    state.refImagesVisible = true;
    state.refImagesToolbarOpen = true;
    state.selectedRefImageId = img.id;
    refreshAll({ forceSidebar: true });
    toast(`Imported ${img.view === 'section' ? 'Section' : 'Plan'} image "${img.name}" (${img.scaleNote || img.widthM + 'm'})`);
    return img;
  }

  function importRefImageFile(file, view = 'plan', dropPos = null) {
    if (!file) return Promise.resolve(null);
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = () => {
        const src = String(reader.result || '');
        const imgEl = new Image();
        imgEl.onload = () => {
          const nw = imgEl.naturalWidth || 1000;
          const nh = imgEl.naturalHeight || 700;
          const auto = _detectAutoScaleForImage(file.name, imgEl, nw, nh, view);
          const cleanName = String(file.name || 'Image').replace(/\.[^.]+$/, '');
          const raw = {
            name: cleanName,
            view: view === 'section' ? 'section' : 'plan',
            src,
            naturalW: nw,
            naturalH: nh,
            widthM: auto.widthM,
            scaleNote: auto.scaleNote
          };
          if (dropPos) {
            if (view === 'section') {
              if (Number.isFinite(dropPos.s)) raw.s = Math.round(dropPos.s * 100) / 100;
              if (Number.isFinite(dropPos.z)) raw.z = Math.round(dropPos.z * 100) / 100;
            } else {
              if (Number.isFinite(dropPos.x)) raw.x = Math.round(dropPos.x * 100) / 100;
              if (Number.isFinite(dropPos.y)) raw.y = Math.round(dropPos.y * 100) / 100;
            }
          }
          const created = addRefImage(raw);
          resolve(created);
        };
        imgEl.onerror = () => resolve(null);
        imgEl.src = src;
      };
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(file);
    });
  }

  function bringRefImageFront(id) {
    const list = state.refImages || [];
    const idx = list.findIndex(x => x.id === id);
    if (idx < 0) return false;
    pushUndo();
    const maxZ = list.reduce((m, x) => Math.max(m, Number(x.zOrder) || 0), 0);
    const [im] = list.splice(idx, 1);
    im.front = true;
    im.zOrder = maxZ + 1;
    list.push(im);
    state.selectedRefImageId = im.id;
    refreshAll({ forceSidebar: true });
    toast(`Brought "${im.name}" to front`);
    return true;
  }

  function sendRefImageBack(id) {
    const list = state.refImages || [];
    const idx = list.findIndex(x => x.id === id);
    if (idx < 0) return false;
    pushUndo();
    const minZ = list.reduce((m, x) => Math.min(m, Number(x.zOrder) || 0), 0);
    const [im] = list.splice(idx, 1);
    im.front = false;
    im.zOrder = minZ - 1;
    list.unshift(im);
    state.selectedRefImageId = im.id;
    refreshAll({ forceSidebar: true });
    toast(`Sent "${im.name}" to back`);
    return true;
  }

  function updateRefImage(id, patch, opts = {}) {
    const idx = (state.refImages || []).findIndex(im => im.id === id);
    if (idx < 0) return;
    if (!opts.silentUndo) pushUndo();
    const prev = state.refImages[idx];
    const nextPatch = { ...patch };
    if (Number.isFinite(Number(nextPatch.widthM)) && !Number.isFinite(Number(nextPatch.heightM))) {
      const aspect = (prev.naturalW || 1000) / Math.max(1, prev.naturalH || 700);
      nextPatch.heightM = Math.round((Number(nextPatch.widthM) / aspect) * 100) / 100;
    }
    state.refImages[idx] = normalizeRefImage({ ...prev, ...nextPatch, id });
    refreshAll(opts);
  }

  function deleteRefImage(id) {
    pushUndo();
    state.refImages = (state.refImages || []).filter(im => im.id !== id);
    if (state.selectedRefImageId === id) {
      state.selectedRefImageId = state.refImages[0] ? state.refImages[0].id : null;
    }
    if (planView && planView.imgCalibrate && planView.imgCalibrate.imgId === id) planView.imgCalibrate = null;
    if (sectionView && sectionView.imgCalibrate && sectionView.imgCalibrate.imgId === id) sectionView.imgCalibrate = null;
    refreshAll({ forceSidebar: true });
    toast('Removed reference image');
  }

  function autoScaleRefImage(id, preset = 'auto') {
    const im = (state.refImages || []).find(x => x.id === id);
    if (!im) return null;
    const aspect = (im.naturalW || 1000) / Math.max(1, im.naturalH || 700);
    let widthM = im.widthM;
    let scaleNote = '';
    if (preset === 'auto') {
      const imgEl = (planView && planView._refImgCache && planView._refImgCache.get(im.id)) ||
        (sectionView && sectionView._refImgCache && sectionView._refImgCache.get(im.id)) || null;
      const det = _detectAutoScaleForImage(im.name, imgEl, im.naturalW, im.naturalH, im.view);
      widthM = det.widthM;
      scaleNote = det.scaleNote;
    } else if (/^1:\d+$/.test(preset)) {
      const denom = parseInt(preset.split(':')[1], 10);
      widthM = Math.max(3, Math.min(500, Math.round(((im.naturalW / 150) * 0.0254 * denom) * 10) / 10));
      scaleNote = `Scale ${preset} (150dpi)`;
    } else if (preset === 'fit-site') {
      widthM = 60;
      scaleNote = 'Fit Site (60m)';
    } else if (preset === 'match-mass') {
      const v = state.selectedIds[0] ? getVolume(state.selectedIds[0]) : state.volumes[0];
      const dims = v ? eng.getEffectiveDims(v, state.useGross) : null;
      widthM = dims ? Math.round(Math.max(4, dims.w) * 10) / 10 : 20;
      scaleNote = dims ? `Matched ${v.ref} (${widthM}m)` : 'Matched 20m';
    }
    const heightM = Math.round((widthM / aspect) * 100) / 100;
    updateRefImage(im.id, { widthM, heightM, scaleNote }, { forceSidebar: true });
    toast(`Scaled "${im.name}" → ${widthM}m × ${heightM}m (${scaleNote})`);
    return { widthM, heightM, scaleNote };
  }

  function applyRefImageCalibration(id, measuredWorldDist, realMeters) {
    const im = (state.refImages || []).find(x => x.id === id);
    if (!im || !(measuredWorldDist > 0.05) || !(realMeters > 0.05)) return false;
    const factor = realMeters / measuredWorldDist;
    const newW = Math.max(0.5, Math.min(800, Math.round(im.widthM * factor * 100) / 100));
    const newH = Math.max(0.5, Math.min(800, Math.round(im.heightM * factor * 100) / 100));
    updateRefImage(im.id, { widthM: newW, heightM: newH, scaleNote: `Manual 2-Pt (${realMeters}m)` }, { forceSidebar: true });
    toast(`Calibrated "${im.name}" to true scale (${newW.toFixed(1)}m × ${newH.toFixed(1)}m)`);
    return true;
  }

  function startCalibrateRefImage(id) {
    const im = (state.refImages || []).find(x => x.id === id);
    if (!im) return;
    if (im.view === 'section') {
      if (sectionView) {
        sectionView.imgCalibrate = { imgId: im.id, p1: null, p2: null };
        sectionView.render();
      }
      toast('Manual 2-Pt Scale (Section): Click 1st reference point on image, then 2nd point');
    } else {
      if (planView) {
        planView.imgCalibrate = { imgId: im.id, p1: null, p2: null };
        planView.render();
      }
      toast('Manual 2-Pt Scale (Plan): Click 1st reference point on image, then 2nd point');
    }
    renderImageToolbar();
  }

  function toggleImageToolbar(forceOpen = null) {
    if (forceOpen === true || state.sidebarTab !== 'images') {
      state.sidebarTab = 'images';
      state.sidebarOpen = true;
      const sb = document.getElementById('sidebar');
      if (sb) sb.classList.remove('collapsed');
    }
    state.refImagesToolbarOpen = true;
    renderImageToolbar();
    renderSidebar();
    setTimeout(handleResize, 20);
    schedulePersistAuto();
  }

  function renderImageToolbar(opts = {}) {
    const list = state.refImages || [];
    const tabBtn = document.getElementById('tabBtnImages');
    if (tabBtn) {
      tabBtn.textContent = list.length > 0 ? `Imgs(${list.length})` : 'Imgs';
    }
    const ae = document.activeElement;
    const draggingSidebarRange = !!(ae && ae.tagName === 'INPUT' && ae.type === 'range' && ae.closest && ae.closest('#sidebarBody'));
    if (state.sidebarTab === 'images' && !draggingSidebarRange && (!opts.silentUndo || opts.forceSidebar)) {
      renderSidebar();
    }
  }

  function toggleRefImageCrop(id) {
    if (id) state.selectedRefImageId = id;
    const im = (state.refImages || []).find(x => x.id === state.selectedRefImageId);
    if (!im) { state.refImageCropMode = false; return; }
    state.refImageCropMode = !state.refImageCropMode;
    if (state.refImageCropMode && im.locked) {
      updateRefImage(im.id, { locked: false }, { silentUndo: true });
    }
    toast(state.refImageCropMode ? 'Crop Mode ON: drag orange edge/corner handles on image' : 'Crop Mode OFF');
    refreshAll({ forceSidebar: true });
  }

  function resetRefImageCrop(id) {
    const im = (state.refImages || []).find(x => x.id === (id || state.selectedRefImageId));
    if (!im) return;
    const cL = Number.isFinite(im.cropL) ? im.cropL : 0;
    const cT = Number.isFinite(im.cropT) ? im.cropT : 0;
    const cR = Number.isFinite(im.cropR) ? im.cropR : 1;
    const cB = Number.isFinite(im.cropB) ? im.cropB : 1;
    const spanU = Math.max(0.04, cR - cL);
    const spanV = Math.max(0.04, cB - cT);
    const fullW = Math.max(1, Math.min(800, im.widthM / spanU));
    const fullH = Math.max(1, Math.min(800, im.heightM / spanV));
    const midUShift = (0.5 - (cL + cR) * 0.5) * fullW;
    const midVShift = (0.5 - (cT + cB) * 0.5) * fullH;
    const patch = {
      cropL: 0, cropT: 0, cropR: 1, cropB: 1,
      widthM: Math.round(fullW * 100) / 100,
      heightM: Math.round(fullH * 100) / 100
    };
    if (im.view === 'section') {
      patch.s = Math.round((im.s + midUShift) * 100) / 100;
      patch.z = Math.round((im.z - midVShift) * 100) / 100;
    } else {
      const rad = ((im.rotDeg || 0) * Math.PI) / 180;
      const c = Math.cos(rad), s = Math.sin(rad);
      const vW = -midVShift;
      patch.x = Math.round((im.x + midUShift * c - vW * s) * 100) / 100;
      patch.y = Math.round((im.y + midUShift * s + vW * c) * 100) / 100;
    }
    updateRefImage(im.id, patch, { forceSidebar: true });
    toast('Image crop reset to full frame');
  }

  // ==================== SAVED VIEWS (PLAN, 3D & SECTION) ====================
  function saveViewportView(kind, customName = '') {
    if (!state.savedViews) state.savedViews = { plan: [], view3d: [], section: [] };
    if (!Array.isArray(state.savedViews[kind])) state.savedViews[kind] = [];
    const list = state.savedViews[kind];
    const id = `sv-${kind}-${Date.now()}-${Math.random().toString(36).slice(2, 4)}`;
    let entry = null;

    if (kind === 'plan') {
      const rot = Math.round((state.planRotationDeg || 0) * 10) / 10;
      const name = (customName || '').trim() || `Plan ${rot === 0 ? 'North' : rot + '°'} #${list.length + 1}`;
      entry = {
        id,
        name,
        cx: Math.round(planView.cam.cx * 100) / 100,
        cy: Math.round(planView.cam.cy * 100) / 100,
        pxPerM: Math.round(planView.cam.pxPerM * 1000) / 1000,
        planRotationDeg: rot
      };
    } else if (kind === 'view3d') {
      const snap = view3D && view3D.getCameraSnapshot ? view3D.getCameraSnapshot() : null;
      if (!snap) return null;
      const proj = state.view3dProjection === 'parallel' ? 'Parallel' : 'Persp';
      const name = (customName || '').trim() || `3D ${proj} #${list.length + 1}`;
      entry = { id, name, displayMode: state.view3dDisplayMode || 'shaded', ...snap };
    } else if (kind === 'section') {
      const pl = getActivePlane();
      if (!pl) return null;
      const name = (customName || '').trim() || `Sec ${pl.name}–${pl.name}' (${Math.round(pl.angleDeg || 0)}°) #${list.length + 1}`;
      entry = {
        id,
        name,
        planeId: pl.id,
        planeName: pl.name,
        cx: pl.cx,
        cy: pl.cy,
        angleDeg: pl.angleDeg,
        flipped: !!pl.flipped,
        cs: Math.round(sectionView.cam.cs * 100) / 100,
        cz: Math.round(sectionView.cam.cz * 100) / 100,
        pxPerM: Math.round(sectionView.cam.pxPerM * 1000) / 1000
      };
    }
    if (!entry) return null;
    list.push(entry);
    persistAutoNow();
    renderViewsPopover(kind);
    toast(`Saved view "${entry.name}"`);
    return entry;
  }

  function applyViewportView(kind, viewId) {
    if (!state.savedViews || !Array.isArray(state.savedViews[kind])) return false;
    if (viewId === '__default_north__' && kind === 'plan') {
      setPlanRotation(0);
      planView.fitSite();
      toast('Switched to Site North (0°)');
      return true;
    }
    const entry = state.savedViews[kind].find(v => v.id === viewId);
    if (!entry) return false;
    if (kind === 'plan') {
      state.planRotationDeg = Number(entry.planRotationDeg) || 0;
      planView.cam.cx = Number(entry.cx) || 0;
      planView.cam.cy = Number(entry.cy) || 0;
      planView.cam.pxPerM = Math.max(1.2, Math.min(38, Number(entry.pxPerM) || 4.6));
      const rng = document.getElementById('rngPlanRotate');
      const inDeg = document.getElementById('inPlanRotateDeg');
      if (rng) rng.value = state.planRotationDeg;
      if (inDeg) inDeg.value = state.planRotationDeg;
      planView.render();
      schedulePersistAuto();
    } else if (kind === 'view3d') {
      state.view3dProjection = entry.projection === 'parallel' ? 'parallel' : 'perspective';
      if (entry.displayMode) state.view3dDisplayMode = entry.displayMode === 'arctic' ? 'arctic' : 'shaded';
      if (view3D && view3D.applyCameraSnapshot) view3D.applyCameraSnapshot(entry);
      if (view3D && view3D.syncFromState) view3D.syncFromState();
      updateTopBarMetrics();
      schedulePersistAuto();
    } else if (kind === 'section') {
      const existing = state.planes.find(p => p.id === entry.planeId);
      if (existing) {
        state.activePlaneId = existing.id;
      } else {
        const pl = getActivePlane();
        if (pl) {
          pl.cx = entry.cx;
          pl.cy = entry.cy;
          pl.angleDeg = entry.angleDeg;
          pl.flipped = !!entry.flipped;
        }
      }
      sectionView.cam.cs = Number(entry.cs) || 0;
      sectionView.cam.cz = Number(entry.cz) || 1978;
      sectionView.cam.pxPerM = Math.max(1.8, Math.min(48, Number(entry.pxPerM) || 6.5));
      refreshAll({ forceSidebar: true });
    }
    closeAllViewsPopovers();
    toast(`Switched to "${entry.name}"`);
    return true;
  }

  function deleteViewportView(kind, viewId) {
    if (!state.savedViews || !Array.isArray(state.savedViews[kind])) return;
    state.savedViews[kind] = state.savedViews[kind].filter(v => v.id !== viewId);
    persistAutoNow();
    renderViewsPopover(kind);
  }

  function renameViewportView(kind, viewId, newName) {
    if (!state.savedViews || !Array.isArray(state.savedViews[kind])) return false;
    const entry = state.savedViews[kind].find(v => v.id === viewId);
    const cleaned = String(newName || '').trim();
    if (!entry || !cleaned) return false;
    entry.name = cleaned;
    persistAutoNow();
    renderViewsPopover(kind);
    toast(`Renamed view to "${cleaned}"`);
    return true;
  }

  function closeAllViewsPopovers() {
    for (const id of ['planViewsPopover', 'view3dViewsPopover', 'secViewsPopover', 'secCutFillPopover']) {
      const el = document.getElementById(id);
      if (el) el.style.display = 'none';
    }
  }

  function renderViewsPopover(kind) {
    const map = { plan: 'planViewsPopover', view3d: 'view3dViewsPopover', section: 'secViewsPopover' };
    const titles = { plan: 'Saved Plan & Rotated Views', view3d: 'Saved 3D Views', section: 'Saved Section Views' };
    const pop = document.getElementById(map[kind]);
    if (!pop) return;
    const list = (state.savedViews && state.savedViews[kind]) || [];
    let rowsHtml = '';
    if (kind === 'plan') {
      rowsHtml += `
        <div class="view-item-row" data-apply-view="__default_north__">
          <div><strong>Site North (Default)</strong><div class="view-item-meta">0° · Fit Site</div></div>
          <span class="view-item-meta">Reset</span>
        </div>`;
    }
    if (list.length === 0) {
      rowsHtml += `<div style="font-size:10px;color:var(--ink-muted);padding:4px 2px;">No saved ${kind === 'view3d' ? '3D' : kind} views yet. Save current camera &amp; orientation below.</div>`;
    } else {
      for (const v of list) {
        const meta = kind === 'plan'
          ? `Rot ${v.planRotationDeg || 0}° · ${(v.pxPerM || 4.6).toFixed(1)} px/m`
          : (kind === 'view3d'
            ? `${v.projection === 'parallel' ? 'Parallel' : 'Perspective'}`
            : `Sec ${v.planeName || 'A'} · ${Math.round(v.angleDeg || 0)}°`);
        rowsHtml += `
          <div class="view-item-row" data-apply-view="${escapeHtml(v.id)}">
            <div style="min-width:0;flex:1;">
              <strong data-view-title="${escapeHtml(v.id)}" style="display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(v.name)}</strong>
              <div class="view-item-meta">${escapeHtml(meta)}</div>
            </div>
            <button type="button" class="btn subtle" data-rename-view="${escapeHtml(v.id)}" style="padding:1px 5px;" title="Rename saved view">✎</button>
            <button type="button" class="btn subtle danger" data-del-view="${escapeHtml(v.id)}" style="padding:1px 5px;" title="Delete view">×</button>
          </div>`;
      }
    }
    pop.innerHTML = `
      <div class="row-between">
        <strong style="font-size:10.5px;">${titles[kind]}</strong>
        <button type="button" class="btn subtle" data-close-vpop="1" style="padding:1px 5px;">×</button>
      </div>
      <div class="views-list">${rowsHtml}</div>
      <div class="view-save-row">
        <input type="text" placeholder="View name…" data-vname-input="1" />
        <button type="button" class="btn active" data-save-vbtn="1" style="padding:3px 8px;font-size:10.5px;">Save</button>
      </div>
    `;
    pop.querySelector('[data-close-vpop]').addEventListener('click', () => { pop.style.display = 'none'; });
    pop.querySelectorAll('[data-apply-view]').forEach(row => {
      row.addEventListener('click', (ev) => {
        if (ev.target && ev.target.closest && (ev.target.closest('[data-del-view]') || ev.target.closest('[data-rename-view]') || ev.target.tagName === 'INPUT')) return;
        applyViewportView(kind, row.dataset.applyView);
      });
    });
    pop.querySelectorAll('[data-rename-view]').forEach(btn => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const vid = btn.dataset.renameView;
        const entry = list.find(x => x.id === vid);
        const titleEl = pop.querySelector(`[data-view-title="${vid}"]`);
        if (!entry || !titleEl) return;
        const inp = document.createElement('input');
        inp.type = 'text';
        inp.value = entry.name;
        inp.style.cssText = 'width:100%;font-size:10.5px;padding:1px 4px;border:1px solid var(--accent);border-radius:3px;background:var(--surface);color:var(--ink);';
        titleEl.replaceWith(inp);
        inp.focus();
        inp.select();
        let done = false;
        const commit = () => {
          if (done) return;
          done = true;
          const nv = inp.value.trim();
          if (nv && nv !== entry.name) renameViewportView(kind, vid, nv);
          else renderViewsPopover(kind);
        };
        inp.addEventListener('keydown', (ke) => {
          if (ke.key === 'Enter') { ke.preventDefault(); commit(); }
          if (ke.key === 'Escape') { done = true; renderViewsPopover(kind); }
        });
        inp.addEventListener('blur', commit);
      });
    });
    pop.querySelectorAll('[data-del-view]').forEach(btn => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        deleteViewportView(kind, btn.dataset.delView);
      });
    });
    const inEl = pop.querySelector('[data-vname-input]');
    const saveFn = () => {
      saveViewportView(kind, inEl ? inEl.value : '');
    };
    pop.querySelector('[data-save-vbtn]').addEventListener('click', saveFn);
    if (inEl) {
      inEl.addEventListener('keydown', (ev) => {
        if (ev.key === 'Enter') { ev.preventDefault(); saveFn(); }
      });
    }
  }

  function toggleViewsPopover(kind) {
    const map = { plan: 'planViewsPopover', view3d: 'view3dViewsPopover', section: 'secViewsPopover' };
    const pop = document.getElementById(map[kind]);
    if (!pop) return;
    const opening = pop.style.display === 'none' || !pop.style.display;
    closeAllViewsPopovers();
    if (opening) {
      renderViewsPopover(kind);
      pop.style.display = 'flex';
    }
  }

  function renderSecCutFillPopover() {
    const pop = document.getElementById('secCutFillPopover');
    if (!pop) return;
    const showCF = state.layers.sectionCutFill !== false;
    const style = state.layers.sectionCutFillStyle || 'both';
    const showBadges = state.layers.sectionCutFillBadges !== false;
    const showOrigGround = state.layers.sectionOrigGround !== false;
    const showEarthHatch = state.layers.sectionEarthHatch !== false;
    const isSimple = !showCF && !showEarthHatch;
    const isFull = showCF && style === 'both' && showBadges && showOrigGround && showEarthHatch;

    pop.innerHTML = `
      <div class="row-between">
        <strong style="font-size:10.5px;">Section Display</strong>
        <button type="button" class="btn subtle" data-close-sec-cf="1" style="padding:1px 5px;">×</button>
      </div>
      <div class="segmented" style="display:flex;">
        <button type="button" class="seg-btn ${isSimple ? 'active' : ''}" id="btnSecPresetSimple" style="flex:1;font-size:10px;">Simple View</button>
        <button type="button" class="seg-btn ${isFull ? 'active' : ''}" id="btnSecPresetFull" style="flex:1;font-size:10px;">Full Cut/Fill</button>
      </div>
      <label class="kw-check-row" style="padding:2px 0;">
        <span class="kw-check-left"><input type="checkbox" id="chkSecCutFill" ${showCF ? 'checked' : ''} /><span>Show Cut &amp; Fill</span></span>
      </label>
      <div class="field" style="${showCF ? '' : 'opacity:0.55;'}">
        <label style="font-size:10px;">Representation Style</label>
        <div class="segmented" style="display:flex;">
          <button type="button" class="seg-btn ${style === 'both' ? 'active' : ''}" data-sec-cf-style="both" style="flex:1;font-size:9.5px;padding:3px 4px;">Color + Hatch</button>
          <button type="button" class="seg-btn ${style === 'color' ? 'active' : ''}" data-sec-cf-style="color" style="flex:1;font-size:9.5px;padding:3px 4px;">Color Only</button>
          <button type="button" class="seg-btn ${style === 'hatch' ? 'active' : ''}" data-sec-cf-style="hatch" style="flex:1;font-size:9.5px;padding:3px 4px;">Hatch Only</button>
        </div>
      </div>
      <label class="kw-check-row" style="padding:2px 0;${showCF ? '' : 'opacity:0.55;'}">
        <span class="kw-check-left"><input type="checkbox" id="chkSecCfBadges" ${showBadges ? 'checked' : ''} /><span>Cut / Fill m³ Badges &amp; Tally</span></span>
      </label>
      <label class="kw-check-row" style="padding:2px 0;${showCF ? '' : 'opacity:0.55;'}">
        <span class="kw-check-left"><input type="checkbox" id="chkSecOrigGround" ${showOrigGround ? 'checked' : ''} /><span>Dashed Original Ground Line</span></span>
      </label>
      <label class="kw-check-row" style="padding:2px 0;">
        <span class="kw-check-left"><input type="checkbox" id="chkSecEarthHatch" ${showEarthHatch ? 'checked' : ''} /><span>Earth Poché Hatch</span></span>
      </label>
      <div class="row-between" style="padding-top:4px;border-top:1px solid var(--border);font-size:10.5px;">
        <span style="color:var(--ink-muted);">Cut / Fill Colors</span>
        <div style="display:inline-flex;align-items:center;gap:6px;">
          <label style="display:inline-flex;align-items:center;gap:3px;font-size:10px;color:var(--ink-muted);">Cut<input type="color" id="inSecCutColor" class="layer-color-swatch" value="${getLayerColor('cut')}" title="Cut Soil Color" /></label>
          <label style="display:inline-flex;align-items:center;gap:3px;font-size:10px;color:var(--ink-muted);">Fill<input type="color" id="inSecFillColor" class="layer-color-swatch" value="${getLayerColor('fill')}" title="Fill Soil Color" /></label>
        </div>
      </div>
    `;

    pop.querySelector('[data-close-sec-cf]').addEventListener('click', () => { pop.style.display = 'none'; });
    pop.querySelector('#btnSecPresetSimple').addEventListener('click', () => {
      state.layers.sectionCutFill = false;
      state.layers.sectionEarthHatch = false;
      refreshAll();
      renderSecCutFillPopover();
      toast('Section: Simple Architectural View');
    });
    pop.querySelector('#btnSecPresetFull').addEventListener('click', () => {
      state.layers.sectionCutFill = true;
      state.layers.sectionCutFillStyle = 'both';
      state.layers.sectionCutFillBadges = true;
      state.layers.sectionOrigGround = true;
      state.layers.sectionEarthHatch = true;
      refreshAll();
      renderSecCutFillPopover();
      toast('Section: Full Cut/Fill View');
    });
    pop.querySelector('#chkSecCutFill').addEventListener('change', (e) => {
      state.layers.sectionCutFill = e.target.checked;
      refreshAll();
      renderSecCutFillPopover();
    });
    pop.querySelectorAll('[data-sec-cf-style]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.layers.sectionCutFillStyle = btn.dataset.secCfStyle;
        state.layers.sectionCutFill = true;
        refreshAll();
        renderSecCutFillPopover();
      });
    });
    pop.querySelector('#chkSecCfBadges').addEventListener('change', (e) => {
      state.layers.sectionCutFillBadges = e.target.checked;
      refreshAll();
      renderSecCutFillPopover();
    });
    pop.querySelector('#chkSecOrigGround').addEventListener('change', (e) => {
      state.layers.sectionOrigGround = e.target.checked;
      refreshAll();
      renderSecCutFillPopover();
    });
    pop.querySelector('#chkSecEarthHatch').addEventListener('change', (e) => {
      state.layers.sectionEarthHatch = e.target.checked;
      refreshAll();
      renderSecCutFillPopover();
    });
    const inCut = pop.querySelector('#inSecCutColor');
    const inFill = pop.querySelector('#inSecFillColor');
    if (inCut) {
      inCut.addEventListener('input', () => {
        state.layerColors.cut = inCut.value;
        refreshAll({ silentUndo: true });
      });
      inCut.addEventListener('change', () => {
        state.layerColors.cut = inCut.value;
        refreshAll({ forceSidebar: true });
      });
    }
    if (inFill) {
      inFill.addEventListener('input', () => {
        state.layerColors.fill = inFill.value;
        refreshAll({ silentUndo: true });
      });
      inFill.addEventListener('change', () => {
        state.layerColors.fill = inFill.value;
        refreshAll({ forceSidebar: true });
      });
    }
  }

  function toggleSecCutFillPopover() {
    const pop = document.getElementById('secCutFillPopover');
    if (!pop) return;
    const opening = pop.style.display === 'none' || !pop.style.display;
    closeAllViewsPopovers();
    if (opening) {
      renderSecCutFillPopover();
      pop.style.display = 'flex';
    }
  }

  function generateWaterChain() {
    pushUndo();
    const res = siteTools.generateSuggestedWaterChain(state);
    state.waterways = res.waterways;
    state.waterNodes = res.waterNodes;
    state.layers.waterSystem = true;
    state.layers.rainwater = true;
    refreshAll({ forceSidebar: true });
    toast('Generated Kotagiri rainwater & greywater routing chain');
    return res;
  }

  function setRenderMode(mode) {
    state.renderMode = mode === 'presentation' ? 'presentation' : 'performance';
    refreshAll({ forceSidebar: true, forceAllViews: true });
    toast(state.renderMode === 'presentation' ? 'Presentation (Visual) Mode' : 'Performance Mode');
  }

  function triggerManualSync() {
    _viewsDirty = false;
    refreshAll({ forceSidebar: true, forceAllViews: true });
    toast('Synced all views');
  }

  let _isLiveDragFrame = false;
  let _dragSettleTimer = null;
  let _rainCacheKey = '';
  let _rainCacheVal = null;
  function getRainwaterAnalysis() {
    if (_isLiveDragFrame && _rainCacheVal) return _rainCacheVal;
    const volSig = state.volumes.map(v => `${v.id}:${v.x.toFixed(1)},${v.y.toFixed(1)},${v.w.toFixed(1)},${v.d.toFixed(1)},${v.zBase.toFixed(1)},${(v.waterRoute && v.waterRoute.mode) || 'auto'}:${(v.waterRoute && v.waterRoute.targetId) || ''}`).join('|');
    const circSig = state.circulations.map(c => `${c.id}:${c.x.toFixed(1)},${c.y.toFixed(1)},${c.length.toFixed(1)},${c.width.toFixed(1)},${(c.startLift || 0).toFixed(2)},${(c.endLift || 0).toFixed(2)},${c.cutSoil !== false}`).join('|');
    const wwSig = (state.waterways || []).map(w => `${w.id}:${w.kind}:${(w.width || 0).toFixed(1)}:${(w.pts || []).map(p => p.x.toFixed(1) + ',' + p.y.toFixed(1)).join(';')}`).join('|');
    const wnSig = (state.waterNodes || []).map(n => `${n.id}:${n.kind}:${n.x.toFixed(1)},${n.y.toFixed(1)}:${n.capacityM3 || 0}:${n.areaM2 || 0}`).join('|');
    const cfg = state.rainConfig || {};
    const key = `${eng.getTerrainVersion()}|${state.useGross}|${cfg.intensityMmHr}|${cfg.durationHr}|${cfg.annualMm}|${volSig}|${circSig}|${wwSig}|${wnSig}`;
    if (_rainCacheVal && _rainCacheKey === key) return _rainCacheVal;
    _rainCacheKey = key;
    _rainCacheVal = siteTools.computeRainwaterAnalysis(state);
    return _rainCacheVal;
  }

  let _sunCacheKey = '';
  let _sunCacheSolarKey = '';
  let _sunCacheVal = null;
  function getSunAnalysis() {
    const sc = state.sunConfig || {};
    const solarKey = `${sc.dayOfYear}|${Number(sc.hour || 10.5).toFixed(2)}`;
    if (_isLiveDragFrame && _sunCacheVal && _sunCacheSolarKey === solarKey) return _sunCacheVal;
    const volSig = state.volumes.map(v => `${v.id}:${v.x.toFixed(1)},${v.y.toFixed(1)},${v.w.toFixed(1)},${v.d.toFixed(1)},${v.zBase.toFixed(1)},${(v.rot || 0).toFixed(2)},${v.floors || 1},${v.floorHeight || 3}`).join('|');
    const key = `${eng.getTerrainVersion()}|${state.useGross}|${solarKey}|${volSig}`;
    if (_sunCacheVal && _sunCacheKey === key) return _sunCacheVal;
    _sunCacheKey = key;
    _sunCacheSolarKey = solarKey;
    _sunCacheVal = siteTools.computeSunAnalysis(state);
    return _sunCacheVal;
  }

  function addAnnotation(ann) {
    pushUndo();
    state.layers.annotations = true;
    const item = {
      id: 'ann-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
      front: ann.front !== false,
      zOrder: Number.isFinite(Number(ann.zOrder)) ? Number(ann.zOrder) : (state.nextZOrder++),
      ...ann
    };
    state.annotations.push(item);
    state.selectedIds = [];
    state.selectedItem = { kind: item.type, id: item.id };
    refreshAll({ forceSidebar: true });
    return item;
  }

  function bringAnnotationFront(id) {
    const list = state.annotations || [];
    const idx = list.findIndex(a => a.id === id);
    if (idx < 0) return false;
    pushUndo();
    const maxZ = list.reduce((m, a) => Math.max(m, Number(a.zOrder) || 0), 0);
    const [ann] = list.splice(idx, 1);
    ann.front = true;
    ann.zOrder = maxZ + 1;
    list.push(ann);
    state.selectedIds = [];
    state.selectedItem = { kind: ann.type, id: ann.id };
    refreshAll({ forceSidebar: true });
    toast(ann.type === 'text' ? 'Brought text to front' : 'Brought path to front');
    return true;
  }

  function sendAnnotationBack(id) {
    const list = state.annotations || [];
    const idx = list.findIndex(a => a.id === id);
    if (idx < 0) return false;
    pushUndo();
    const minZ = list.reduce((m, a) => Math.min(m, Number(a.zOrder) || 0), 0);
    const [ann] = list.splice(idx, 1);
    ann.front = false;
    ann.zOrder = minZ - 1;
    list.unshift(ann);
    state.selectedIds = [];
    state.selectedItem = { kind: ann.type, id: ann.id };
    refreshAll({ forceSidebar: true });
    toast(ann.type === 'text' ? 'Sent text to back' : 'Sent path to back');
    return true;
  }

  function updateAnnotation(id, patch, opts = {}) {
    const ann = state.annotations.find(a => a.id === id);
    if (!ann) return;
    if (!opts.silentUndo) pushUndo();
    Object.assign(ann, patch);
    refreshAll(opts);
  }

  function deleteAnnotation(id) {
    pushUndo();
    state.annotations = state.annotations.filter(a => a.id !== id);
    if (state.selectedItem && state.selectedItem.id === id) {
      state.selectedItem = null;
    }
    refreshAll({ forceSidebar: true });
  }

  let activeInlineCleanup = null;
  function closeInlineTextEditor() {
    if (activeInlineCleanup) {
      activeInlineCleanup(true);
      activeInlineCleanup = null;
    }
  }

  function openInlineTextEditor({ view, planeId, clientX, clientY, worldPos, existingId, initialText }) {
    closeInlineTextEditor();
    const el = document.getElementById('inlineTextEditor');
    if (!el) return;

    const left = Math.max(8, Math.min(window.innerWidth - 200, clientX));
    const top = Math.max(8, Math.min(window.innerHeight - 40, clientY - 14));
    el.style.left = left + 'px';
    el.style.top = top + 'px';
    el.value = initialText || '';
    el.style.display = 'block';
    setTimeout(() => {
      el.focus();
      if (initialText) el.select();
    }, 0);

    let done = false;
    const finish = (cancelled) => {
      if (done) return;
      done = true;
      el.removeEventListener('keydown', onKey);
      el.removeEventListener('blur', onBlur);
      el.style.display = 'none';
      activeInlineCleanup = null;
      const val = el.value.trim();
      if (!cancelled && val) {
        if (existingId) {
          updateAnnotation(existingId, { text: val }, { forceSidebar: true });
        } else if (view === 'section') {
          addAnnotation({
            type: 'text',
            view: 'section',
            planeId: planeId || (getActivePlane() ? getActivePlane().id : 'sec-A'),
            s: worldPos.s,
            z: worldPos.z,
            text: val,
            fontSize: 12,
            color: 'ink',
            boxed: false
          });
        } else {
          addAnnotation({
            type: 'text',
            view: 'plan',
            x: worldPos.x,
            y: worldPos.y,
            text: val,
            fontSize: 12,
            color: 'ink',
            boxed: false
          });
        }
      }
    };
    const onKey = (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        finish(false);
      } else if (ev.key === 'Escape') {
        ev.preventDefault();
        finish(true);
      }
    };
    const onBlur = () => finish(false);
    el.addEventListener('keydown', onKey);
    el.addEventListener('blur', onBlur);
    activeInlineCleanup = finish;
  }

  function placeStarterProgram() {
    pushUndo();
    state.volumes = [];
    // Thoughtful Kotagiri slope arrangement:
    // Upper-west ridge: 5x A1 studios (grouped) + A2 Amenity
    // Upper road entry: D10 Parking, A3 Housekeeper, B1 Reception
    // Mid-slope public & knowledge core: B2 Hall, B3 Kitchen, B4 Verandah, B5 Sanitary, B6 Housekeeping, D9 Food Store, C1 Library, C2 Seedbank
    // Lower-east fertile edge: D1 Vegetable terraces, D5 Poultry, D6 Compost, D7 Water, D8 Tool store
    const gidStudios = 'G' + state.nextGroupNum++;
    const placements = [
      { id: 'A1-1', x: -34, y: 12, rot: -0.25, groupId: gidStudios },
      { id: 'A1-2', x: -31, y: 1,  rot: -0.25, groupId: gidStudios },
      { id: 'A1-3', x: -28, y: -10, rot: -0.25, groupId: gidStudios },
      { id: 'A1-4', x: -25, y: -21, rot: -0.25, groupId: gidStudios },
      { id: 'A1-5', x: -22, y: -32, rot: -0.25, groupId: gidStudios },
      { id: 'A2',   x: -17, y: -8, rot: -0.2 },

      { id: 'D10',  x: -28, y: -62, rot: 0.1 },
      { id: 'A3',   x: -14, y: -56, rot: 0.1 },
      { id: 'B1',   x: -3,  y: -52, rot: 0.1 },

      { id: 'B2',   x: 2,   y: -24, rot: 0.32 },
      { id: 'B3',   x: 19,  y: -36, rot: 0.32 },
      { id: 'D9',   x: 27,  y: -44, rot: 0.32 },
      { id: 'B4',   x: 23,  y: -20, rot: 0.32 },
      { id: 'B5',   x: 7,   y: -42, rot: 0.32 },
      { id: 'B6',   x: 16,  y: -49, rot: 0.32 },

      { id: 'C1',   x: -7,  y: 14, rot: 0.15 },
      { id: 'C2',   x: -16, y: 23, rot: 0.15 },

      { id: 'D7',   x: 12,  y: 0,  rot: 0.35 },
      { id: 'D6',   x: 34,  y: -14, rot: 0.35 },
      { id: 'D5-1', x: 39,  y: -5, rot: 0.35 },
      { id: 'D5-2', x: 43,  y: 2,  rot: 0.35 },
      { id: 'D8',   x: 22,  y: -10, rot: 0.35 }
    ];

    for (const p of placements) {
      const sp = catalogById.get(p.id);
      if (!sp) continue;
      const v = createVolumeFromSpace(sp, p.x, p.y);
      v.rot = p.rot || 0;
      v.groupId = p.groupId || null;
      if (p.id === 'B2') { v.floorHeight = 4.5; }
      state.volumes.push(v);
    }
    state.terrainMods = (state.terrainMods || []).filter(m => m.programRef !== 'D1');
    state.terrainMods.push(createTerraceForD1(27, 8, 0.35, 200));
    state.selectedIds = ['B2'];
    refreshAll();
    planView.fitSite();
    sectionView.fitSection();
    toast('Starter program placed across Kotagiri slope');
  }

  function clearBoard() {
    pushUndo();
    state.volumes = [];
    state.selectedIds = [];
    state.selectedItem = null;
    state.dimensions = [];
    state.annotations = [];
    state.terrainMods = [];
    state.circulations = [];
    state.slabs = [];
    state.canopies = [];
    state.placedTrees = [];
    state.waterways = [];
    state.waterNodes = [];
    state.multiSelected = emptyMultiSelected();
    refreshAll({ forceSidebar: true });
    toast('Board cleared');
  }

  // Instantiate Viewports
  const api = {
    getState: () => state,
    getLayerColor,
    getDefaultLayerColors,
    getVolume,
    getActivePlane,
    setActivePlane,
    getActiveKeywordSet,
    getKeywordLabel,
    pushUndo,
    placeSpaceAt,
    selectVolume,
    toggleSelect,
    toggleSelectItem,
    setSelection,
    selectItem,
    selectGroup,
    getGroupMembers,
    getGroupMemberCount,
    captureGroupTransformOrigin,
    applyGroupTransform,
    rotateSelectedGroup,
    groupSelected,
    ungroupSelected,
    setMultiSelection,
    isItemMultiSelected,
    filterMultiSelection,
    deleteMultiSelection,
    clearSelection,
    setPlanRotation,
    setObjectOpacity,
    setInputMode,
    updateVolume,
    updateVolumesBatch,
    addSectionPlane,
    updateActivePlane,
    convertActivePlaneKind,
    addOffsetJogToActivePlane,
    removeOffsetJogFromActivePlane,
    addAlignedVertexToActivePlane,
    removeAlignedVertexFromActivePlane,
    addDimension,
    addSectionDimension,
    updateDimension,
    deleteDimension,
    addAnnotation,
    updateAnnotation,
    deleteAnnotation,
    bringAnnotationFront,
    sendAnnotationBack,
    addTerrainMod,
    createTerraceForD1,
    updateTerrainMod,
    deleteTerrainMod,
    addCirculation,
    updateCirculation,
    deleteCirculation,
    addSlab,
    updateSlab,
    deleteSlab,
    addCanopy,
    updateCanopy,
    deleteCanopy,
    addPlacedTree,
    updatePlacedTree,
    deletePlacedTree,
    addWaterway,
    updateWaterway,
    deleteWaterway,
    addWaterNode,
    updateWaterNode,
    deleteWaterNode,
    generateWaterChain,
    getRainwaterAnalysis,
    getSunAnalysis,
    setRenderMode,
    triggerManualSync,
    refreshAll,
    setTool,
    duplicateForAltCopy,
    addRefImage,
    updateRefImage,
    deleteRefImage,
    bringRefImageFront,
    sendRefImageBack,
    toggleRefImageCrop,
    resetRefImageCrop,
    importRefImageFile,
    autoScaleRefImage,
    applyRefImageCalibration,
    startCalibrateRefImage,
    renderImageToolbar,
    normalizeDimStyle,
    updateDimensionsBatch,
    updateAnnotationsBatch,
    updateTerrainModsBatch,
    updateSlabsBatch,
    updateCanopiesBatch,
    updateCirculationsBatch,
    updatePlacedTreesBatch,
    updateWaterwaysBatch,
    updateWaterNodesBatch,
    set3DProjection,
    set3DDisplayMode,
    saveViewportView,
    applyViewportView,
    openInlineTextEditor,
    updateCursorReadout: (pt) => {
      const el = document.getElementById('cursorReadout');
      if (el && pt) {
        el.textContent = `X: ${pt.x.toFixed(1)} m · Y: ${pt.y.toFixed(1)} m · Z: ${pt.z.toFixed(2)} m`;
      }
    }
  };

  const planView = new window.GroundworkPlanView(document.getElementById('planCanvas'), api);
  const view3D = new window.GroundworkView3D(
    document.getElementById('view3dContainer'),
    document.getElementById('labels3dLayer'),
    api
  );
  const sectionView = new window.GroundworkSectionView(document.getElementById('sectionCanvas'), api);

  function refreshAll(opts = {}) {
    if (_dragSettleTimer) {
      clearTimeout(_dragSettleTimer);
      _dragSettleTimer = null;
    }
    const prevLiveDrag = _isLiveDragFrame;
    _isLiveDragFrame = !!opts.silentUndo;
    try {
      eng.setTerrainMods(state.terrainMods || []);
      eng.setSlabs(state.slabs || []);
      eng.setSceneVolumes(state.volumes || [], state.useGross);
      const cutouts = [];
      for (const c of (state.circulations || [])) {
        if (c.cutSoil === false) continue;
        const prof = siteTools.computeCirculationProfile(c, state.volumes, state.useGross);
        const corners = siteTools.getCirculationCorners(c);
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
        for (const pt of corners) {
          if (pt.x < minX) minX = pt.x;
          if (pt.x > maxX) maxX = pt.x;
          if (pt.y < minY) minY = pt.y;
          if (pt.y > maxY) maxY = pt.y;
        }
        cutouts.push({
          id: c.id,
          x: c.x,
          y: c.y,
          length: c.length,
          width: c.width,
          halfL: c.length * 0.5,
          halfW: c.width * 0.5,
          rot: c.rot || 0,
          cos: Math.cos(c.rot || 0),
          sin: Math.sin(c.rot || 0),
          bbox: { minX: minX - 0.1, maxX: maxX + 0.1, minY: minY - 0.1, maxY: maxY + 0.1 },
          soffitZAtU: prof.soffitZAtU,
          surfaceZAtU: prof.surfaceZAtU,
          slabThickness: c.slabThickness || 0.25
        });
      }
      eng.setCircCutouts(cutouts);
      if (opts.silentUndo) {
        schedulePersistAuto();
      } else {
        persistAutoNow();
      }
      updateTopBarMetrics();
      renderImageToolbar(opts);
      renderProgramDock();
      renderSectionHud();
      const ae = document.activeElement;
      const editingSidebarInput = !opts.forceSidebar && ae && ae.closest && ae.closest('#sidebarBody') &&
        (ae.tagName === 'TEXTAREA' || (ae.tagName === 'INPUT' && ae.type !== 'checkbox' && ae.type !== 'radio' && ae.type !== 'color'));
      if (editingSidebarInput || (opts.silentUndo && !opts.forceSidebar)) {
        updateSidebarLiveValues();
      } else {
        renderSidebar();
      }

      const manualDefer = !state.liveSync && opts.sourceView && !opts.forceAllViews;
      if (manualDefer) {
        _viewsDirty = true;
        updateSyncButtonUI();
        if (opts.sourceView === 'plan') planView.render();
        else if (opts.sourceView === '3d') view3D.syncFromState(opts);
        else if (opts.sourceView === 'section') sectionView.render();
      } else {
        _viewsDirty = false;
        updateSyncButtonUI();
        planView.render();
        view3D.syncFromState(opts);
        sectionView.render();
      }

      if (opts.silentUndo) {
        _dragSettleTimer = setTimeout(() => {
          _dragSettleTimer = null;
          if (state.liveSync !== false) refreshAll({ forceSidebar: true });
          else renderSidebar();
        }, 180);
      }
    } finally {
      _isLiveDragFrame = prevLiveDrag;
    }
  }

  function updateSyncButtonUI() {
    const syncBtn = document.getElementById('btnManualSync');
    if (syncBtn) {
      syncBtn.style.display = state.liveSync === false ? 'inline-block' : 'none';
      syncBtn.classList.toggle('sync-dirty', !!_viewsDirty);
    }
  }

  function updateTopBarMetrics() {
    let placedNet = 0;
    let totalCut = 0;
    let totalFill = 0;

    for (const v of state.volumes) {
      const dims = eng.getEffectiveDims(v, state.useGross);
      if (!v.excludeFromNetTotal) {
        placedNet += v.area;
      }
      const ew = eng.computeEarthwork(v, state.useGross, 14);
      totalCut += ew.cutVol;
      totalFill += ew.fillVol;
    }
    for (const m of (state.terrainMods || [])) {
      const ew = siteTools.computeTerrainModEarthwork(m);
      if (m.programRef === 'D1') placedNet += ew.padArea;
      totalCut += ew.cutVol;
      totalFill += ew.fillVol;
    }
    for (const c of (state.circulations || [])) {
      const prof = siteTools.computeCirculationProfile(c, state.volumes, state.useGross);
      const ew = siteTools.computeCirculationEarthwork(c, prof);
      totalCut += ew.cutVol;
      totalFill += ew.fillVol;
    }

    const netTarget = prog.NET_TOTAL_TARGET;
    const netVol = totalCut - totalFill;
    document.getElementById('mPlaced').textContent = `${placedNet.toFixed(0)}/${netTarget}m²`;
    document.getElementById('mCut').textContent = `Cut ${totalCut.toFixed(0)}m³`;
    document.getElementById('mFill').textContent = `Fill ${totalFill.toFixed(0)}m³`;
    document.getElementById('mNet').textContent = `Net ${netVol >= 0 ? '+' : ''}${netVol.toFixed(0)}m³`;

    // Button active states
    document.querySelectorAll('#layoutSwitch .seg-btn').forEach(b => {
      b.classList.toggle('active', b.dataset.layout === state.layout);
    });
    document.querySelectorAll('#toolSwitch .seg-btn').forEach(b => {
      b.classList.toggle('active', b.dataset.tool === state.tool);
    });
    document.querySelectorAll('#dockSortSwitch .seg-btn').forEach(b => {
      b.classList.toggle('active', b.dataset.sort === state.dockSort);
    });
    document.getElementById('btnGross').classList.toggle('active', state.useGross);
    document.getElementById('btnGross').textContent = state.useGross ? 'Gross +32%' : 'Net';

    const vpArea = document.getElementById('viewportsArea');
    vpArea.className = `viewports-area mode-${state.layout}`;

    document.getElementById('btnToggleSidebar').classList.toggle('active', state.sidebarOpen);
    document.getElementById('sidebar').classList.toggle('hidden', !state.sidebarOpen);
    document.getElementById('programDock').classList.toggle('collapsed', !state.dockOpen);
    document.getElementById('btnShowDock').style.display = state.dockOpen ? 'none' : 'inline-block';

    const activePlane = getActivePlane();
    document.getElementById('btn3dClipToggle').classList.toggle('active', !!(activePlane && activePlane.enabled));
    const clipCapBtn = document.getElementById('btn3dClipCapToggle');
    if (clipCapBtn) clipCapBtn.classList.toggle('active', state.layers.clipFillCap !== false);
    const objOp = Number.isFinite(Number(state.objectOpacity)) ? Number(state.objectOpacity) : (state.layers.transparentBubbles === false ? 1.0 : 0.72);
    const opaqueBtn = document.getElementById('btn3dOpaqueToggle');
    if (opaqueBtn) opaqueBtn.classList.toggle('active', objOp >= 0.995 || state.layers.transparentBubbles === false);
    const rngObjOp = document.getElementById('rngObjectOpacity');
    const lblObjOp = document.getElementById('lblObjectOpacity');
    if (rngObjOp && document.activeElement !== rngObjOp) rngObjOp.value = objOp.toFixed(2);
    if (lblObjOp) lblObjOp.textContent = `${Math.round(objOp * 100)}%`;
    const labels3dBtn = document.getElementById('btn3dLabelsToggle');
    if (labels3dBtn) labels3dBtn.classList.toggle('active', state.layers.labels3d !== false);
    const proj3dBtn = document.getElementById('btn3dProjToggle');
    if (proj3dBtn) {
      const isPar = state.view3dProjection === 'parallel';
      proj3dBtn.classList.toggle('active', isPar);
      proj3dBtn.textContent = isPar ? 'Parallel' : 'Persp';
    }
    document.getElementById('btn3dTranslucent').classList.toggle('active', !!state.layers.translucentTerrain);
    const arcticBtn = document.getElementById('btn3dArcticToggle');
    if (arcticBtn) arcticBtn.classList.toggle('active', state.view3dDisplayMode === 'arctic');

    const snapEnabled = state.layers.snap !== false;
    const snapBtn = document.getElementById('btnToggleSnap');
    if (snapBtn) snapBtn.classList.toggle('active', snapEnabled);
    const snap3dBtn = document.getElementById('btn3dSnapToggle');
    if (snap3dBtn) snap3dBtn.classList.toggle('active', snapEnabled);
    const secSnapBtn = document.getElementById('btnSecSnapToggle');
    if (secSnapBtn) secSnapBtn.classList.toggle('active', snapEnabled);
    const earthBtn = document.getElementById('btnPlanEarthToggle');
    if (earthBtn) earthBtn.classList.toggle('active', !!state.layers.googleEarth);
    const rainBtn = document.getElementById('btnPlanRainToggle');
    if (rainBtn) rainBtn.classList.toggle('active', !!state.layers.rainwater);
    const sunBtn = document.getElementById('btnPlanSunToggle');
    if (sunBtn) sunBtn.classList.toggle('active', !!state.layers.sun);
    const kwPlanBtn = document.getElementById('btnPlanKwToggle');
    if (kwPlanBtn) kwPlanBtn.classList.toggle('active', state.layers.planKeywords !== false);
    const secLinesBtn = document.getElementById('btnPlanSecLinesToggle');
    if (secLinesBtn) secLinesBtn.classList.toggle('active', state.layers.sectionLines !== false);
    const imBtn = document.getElementById('btnInputModeToggle');
    if (imBtn) {
      const isPad = state.inputMode === 'trackpad';
      imBtn.classList.toggle('active', isPad);
      imBtn.textContent = isPad ? 'Touchpad' : 'Mouse';
    }
    const box3dBtn = document.getElementById('btn3dBoxSelect');
    if (box3dBtn) box3dBtn.classList.toggle('active', !!(view3D && view3D.boxSelectMode));
    const rectDimBtn = document.getElementById('btnToggleRectDims');

    const drawBar = document.getElementById('planDrawBar');
    if (drawBar) {
      const isDraw = state.tool === 'section' || state.tool === 'terrain' || state.tool === 'terrace' || state.tool === 'slab' || state.tool === 'canopy' || state.tool === 'ramp' || state.tool === 'stair' || state.tool === 'water' || state.tool === 'tree';
      drawBar.style.display = isDraw ? 'inline-flex' : 'none';
      const secCtrl = document.getElementById('sectionDrawControls');
      if (secCtrl) {
        secCtrl.style.display = state.tool === 'section' ? 'inline-flex' : 'none';
        const secSw = document.getElementById('sectionTypeSwitch');
        if (secSw) {
          secSw.querySelectorAll('.seg-btn').forEach(b => {
            b.classList.toggle('active', b.dataset.smode === (state.sectionDrawMode || 'straight'));
          });
        }
      }
      const shapeSw = document.getElementById('terrainShapeSwitch');
      if (shapeSw) {
        shapeSw.style.display = (state.tool === 'terrain' || state.tool === 'terrace' || state.tool === 'slab' || state.tool === 'canopy') ? 'inline-flex' : 'none';
        shapeSw.querySelectorAll('.seg-btn').forEach(b => {
          b.classList.toggle('active', b.dataset.shape === state.terrainDrawShape);
        });
      }
      const treeCtrl = document.getElementById('treeDrawControls');
      if (treeCtrl) {
        treeCtrl.style.display = state.tool === 'tree' ? 'inline-flex' : 'none';
        const selTk = document.getElementById('selTreeKind');
        if (selTk) selTk.value = state.treeDrawKind || 'canopy';
        const inTr = document.getElementById('inTreeDrawRadius');
        if (inTr) inTr.value = (state.treeDrawRadius || 3.4).toFixed(1);
      }
      const waterCtrl = document.getElementById('waterDrawControls');
      if (waterCtrl) {
        waterCtrl.style.display = state.tool === 'water' ? 'inline-flex' : 'none';
        const modeSw = document.getElementById('waterModeSwitch');
        if (modeSw) {
          modeSw.querySelectorAll('.seg-btn').forEach(b => {
            b.classList.toggle('active', b.dataset.wmode === (state.waterDrawMode || 'line'));
          });
        }
        const selLine = document.getElementById('selWaterLineKind');
        const selNode = document.getElementById('selWaterNodeKind');
        if (selLine) {
          selLine.style.display = state.waterDrawMode === 'node' ? 'none' : 'inline-block';
          selLine.value = state.waterLineKind || 'swale';
        }
        if (selNode) {
          selNode.style.display = state.waterDrawMode === 'node' ? 'inline-block' : 'none';
          selNode.value = state.waterNodeKind || 'cistern';
        }
      }
      const hint = document.getElementById('planDrawHint');
      if (hint) {
        if (state.tool === 'section') {
          const sm = state.sectionDrawMode || 'straight';
          hint.textContent = sm === 'aligned'
            ? 'Click 3+ vertices along bend path · Double-click or Enter to finish'
            : (sm === 'offset'
              ? 'Drag start to end on Plan to place stepped offset section'
              : 'Drag start to end on Plan to place straight section');
        } else if (state.tool === 'terrace') {
          hint.textContent = state.terrainDrawShape === 'poly'
            ? 'Click terrace boundary corners · Double-click to step'
            : 'Drag rectangle on Plan to generate stepped contour terraces';
        } else if (state.tool === 'terrain') {
          hint.textContent = state.terrainDrawShape === 'poly'
            ? 'Click corners · Double-click or click start to close'
            : 'Drag rectangle on Plan to grade & retain';
        } else if (state.tool === 'ramp') {
          hint.textContent = 'Drag start to end on Plan to place ramp';
        } else if (state.tool === 'stair') {
          hint.textContent = 'Drag start to end on Plan to place stair';
        } else if (state.tool === 'tree') {
          hint.textContent = 'Click Plan or 3D terrain to place tree';
        } else if (state.tool === 'water') {
          hint.textContent = state.waterDrawMode === 'node'
            ? 'Click Plan to place water infrastructure node'
            : 'Click downhill points · Double-click or Enter to finish';
        }
      }
    }
    if (rectDimBtn) rectDimBtn.classList.toggle('active', !!state.layers.rectDims);
    const planAnnBtn = document.getElementById('btnPlanAnnToggle');
    if (planAnnBtn) planAnnBtn.classList.toggle('active', !!state.layers.annotations);
    const secAnnBtn = document.getElementById('btnSecAnnToggle');
    if (secAnnBtn) secAnnBtn.classList.toggle('active', !!state.layers.annotations);
    const secCfBtn = document.getElementById('btnSecCutFillToggle');
    if (secCfBtn) secCfBtn.classList.toggle('active', state.layers.sectionCutFill !== false);

    const rmBtn = document.getElementById('btnRenderMode');
    if (rmBtn) {
      const isPres = state.renderMode === 'presentation';
      rmBtn.textContent = isPres ? 'Visual' : 'Perf';
      rmBtn.classList.toggle('active', isPres);
      rmBtn.title = isPres ? 'Presentation (Visual) Mode Active — Click for Performance Mode' : 'Performance Mode Active — Click for Presentation (Visual) Mode';
    }
    updateSyncButtonUI();

    const isDark = state.theme === 'dark';
    document.body.dataset.theme = isDark ? 'dark' : 'light';
    const themeBtn = document.getElementById('btnTheme');
    if (themeBtn) {
      themeBtn.textContent = isDark ? 'Light' : 'Dark';
      themeBtn.classList.toggle('active', isDark);
    }
  }

  function renderProgramDock() {
    const container = document.getElementById('dockChips');
    const activeKws = getActiveKeywordSet();

    const focusVol = state.selectedIds.length > 0 ? getVolume(state.selectedIds[0]) : null;
    const focusSpace = focusVol || (state.selectedIds.length ? getSpaceTemplate(state.selectedIds[0]) : null);

    const kwSig = state.dockSort === 'relevance' ? [...activeKws].join(',') : '';
    const d1Mods = (state.terrainMods || []).filter(m => m.programRef === 'D1');
    const selTerrSig = (state.selectedItem && state.selectedItem.kind === 'terrain' ? state.selectedItem.id : '') + ':' + ((state.multiSelected && state.multiSelected.terrain) || []).join(',');
    const d1Sig = d1Mods.map(m => `${m.id}:${siteTools.getPolygonStats(m.pts).padArea.toFixed(1)}`).join(';');
    const placedSig = state.volumes.map(v => {
      const mIds = Array.isArray(v.mergedParts) ? v.mergedParts.map(p => `${p.id}:${p.area}`).join('+') : '';
      return `${v.id}:${v.splitRootId || ''}:${mIds}:${v.area.toFixed(1)}:${v.ref || ''}:${v.short || ''}:${v.customColor || ''}`;
    }).join(';');
    const customSig = state.customSpaces.map(c => `${c.id}:${c.area}:${c.ref}:${c.short}:${c.customColor}`).join(';');
    const dockSig = `${state.dockSort}|${state.selectedIds.join(',')}|${selTerrSig}|${kwSig}|${placedSig}|${d1Sig}|${customSig}`;
    if (_lastDockSig === dockSig) return;
    _lastDockSig = dockSig;

    const allTemplates = [...catalog, ...state.customSpaces];
    let items = allTemplates.map(sp => {
      if (sp.id === 'D1' && d1Mods.length > 0) {
        const sumArea = d1Mods.reduce((s, m) => s + siteTools.getPolygonStats(m.pts).padArea, 0);
        const current = { ...sp, area: sumArea };
        const rel = focusSpace && focusSpace.id !== sp.id && focusSpace.splitRootId !== sp.id
          ? prog.computeRelevance(focusSpace, current, activeKws)
          : { score: 0 };
        return {
          sp,
          parts: [],
          d1ModIds: d1Mods.map(m => m.id),
          mergedOwner: null,
          placedCount: d1Mods.length,
          placed: true,
          isSplit: d1Mods.length > 1,
          isMerged: false,
          current,
          relScore: rel.score
        };
      }
      const parts = state.volumes.filter(v => v.id === sp.id || v.splitRootId === sp.id);
      const mergedOwner = parts.length === 0 ? findMergedOwnerOfSpace(sp.id) : null;
      const placed = parts[0] || null;
      const sumArea = parts.length
        ? parts.reduce((s, p) => s + (Number(p.area) || 0), 0)
        : (mergedOwner ? (() => {
          const origM = mergedOwner.mergedParts.reduce((s, p) => s + (Number(p.area) || 0), 0);
          const sc = origM > 0.01 ? ((Number(mergedOwner.area) || origM) / origM) : 1;
          return mergedOwner.mergedParts
            .filter(p => p.id === sp.id || p.splitRootId === sp.id)
            .reduce((s, p) => s + (Number(p.area) || 0) * sc, 0);
        })() : sp.area);
      const current = placed
        ? { ...placed, area: sumArea, ref: sp.ref, name: sp.name, short: sp.short }
        : (mergedOwner ? { ...sp, area: sumArea } : sp);
      const rel = focusSpace && focusSpace.id !== sp.id && focusSpace.splitRootId !== sp.id
        ? prog.computeRelevance(focusSpace, current, activeKws)
        : { score: 0 };
      return {
        sp,
        parts,
        d1ModIds: null,
        mergedOwner,
        placedCount: parts.length || (mergedOwner ? 1 : 0),
        placed: parts.length > 0 || !!mergedOwner,
        isSplit: parts.length > 1 || (parts.length === 1 && !!parts[0].splitRootId),
        isMerged: !!mergedOwner,
        current,
        relScore: rel.score
      };
    });

    if (state.dockSort === 'relevance' && focusSpace) {
      items.sort((a, b) => {
        if (a.sp.id === focusSpace.id) return -1;
        if (b.sp.id === focusSpace.id) return 1;
        return b.relScore - a.relScore || a.sp.id.localeCompare(b.sp.id);
      });
    } else if (state.dockSort === 'area') {
      items.sort((a, b) => b.current.area - a.current.area);
    }

    container.innerHTML = '';
    for (const item of items) {
      const { sp, parts, d1ModIds, mergedOwner, placedCount, placed, isSplit, isMerged, current, relScore } = item;
      const style = prog.getSpaceStyle(current);
      const isSelected = state.selectedIds.includes(sp.id) || parts.some(p => state.selectedIds.includes(p.id)) ||
        !!(mergedOwner && state.selectedIds.includes(mergedOwner.id)) ||
        (d1ModIds && d1ModIds.some(mid => (state.selectedItem && state.selectedItem.kind === 'terrain' && state.selectedItem.id === mid) || isItemMultiSelected('terrain', mid)));

      const chip = document.createElement('div');
      chip.className = 'space-chip' + (placed ? ' placed' : '') + (isSelected ? ' selected' : '');
      chip.draggable = true;
      const titleNote = current.note || 'Custom space';
      chip.title = isMerged
        ? `${current.name} — Merged inside ${mergedOwner.ref} (${mergedOwner.area.toFixed(0)} m²) — Click to select`
        : (isSplit
          ? `${current.name} — Split into ${placedCount} parts (${current.area.toFixed(0)} m² total) — Click to select all`
          : `${current.name} (${current.area.toFixed(0)} m²) — ${titleNote}`);

      const splitBadge = isMerged
        ? `<span class="chip-split" title="Merged inside ${escapeHtml(mergedOwner.ref)}">M</span>`
        : (isSplit ? `<span class="chip-split">×${placedCount}</span>` : '');
      const relBadge = (focusSpace && focusSpace.id !== sp.id && focusSpace.splitRootId !== sp.id && relScore >= 0.12)
        ? `<span class="chip-rel">${Math.round(relScore * 100)}%</span>`
        : '';

      chip.innerHTML = `
        <span class="chip-dot" style="background:${style.color}"></span>
        <span class="chip-ref">${escapeHtml(current.ref || current.id)}</span>
        <span class="chip-name">${escapeHtml(current.short || sp.short)}</span>
        <span class="chip-area">${current.area.toFixed(0)}m²</span>
        ${splitBadge}
        ${relBadge}
      `;

      chip.addEventListener('click', () => smartPlaceFromDock(sp.id));
      chip.addEventListener('dragstart', (e) => {
        e.dataTransfer.setData('text/plain', sp.id);
      });
      container.appendChild(chip);
    }
  }

  function renderSectionHud() {
    const active = getActivePlane();
    const titleEl = document.getElementById('secHudTitle');
    if (active) {
      if (active.kind === 'offset') {
        const segN = Math.max(2, (active.offsets || []).length);
        titleEl.textContent = `Section ${active.name}–${active.name}' · Offset (${segN} segs)`;
      } else if (active.kind === 'aligned') {
        const bendN = Math.max(1, ((active.points || []).length - 2));
        titleEl.textContent = `Section ${active.name}–${active.name}' · Aligned (${bendN} bend${bendN === 1 ? '' : 's'})`;
      } else {
        titleEl.textContent = `Section ${active.name}–${active.name}' (${Math.round(active.angleDeg)}°)`;
      }
    }
    const secSig = `${state.activePlaneId}|${state.planes.map(p => `${p.id}:${p.name}`).join(',')}`;
    if (_lastSecHudSig === secSig) return;
    _lastSecHudSig = secSig;
    const tabsEl = document.getElementById('secQuickTabs');
    tabsEl.innerHTML = '';
    for (const pl of state.planes) {
      const btn = document.createElement('button');
      btn.className = 'vp-btn' + (pl.id === state.activePlaneId ? ' active' : '');
      btn.textContent = `${pl.name}–${pl.name}'`;
      btn.addEventListener('click', () => {
        state.activePlaneId = pl.id;
        refreshAll();
        sectionView.fitSection();
      });
      tabsEl.appendChild(btn);
    }
  }

  function renderSidebar() {
    document.querySelectorAll('#sidebarTabs .tab-btn').forEach(b => {
      b.classList.toggle('active', b.dataset.tab === state.sidebarTab);
    });
    const body = document.getElementById('sidebarBody');
    body.innerHTML = '';

    if (state.sidebarTab === 'selected') renderTabSelected(body);
    else if (state.sidebarTab === 'keywords') renderTabKeywords(body);
    else if (state.sidebarTab === 'sections') renderTabSections(body);
    else if (state.sidebarTab === 'rain') renderTabRainwater(body);
    else if (state.sidebarTab === 'images') renderTabImages(body);
    else renderTabIterations(body);
  }

  function updateSidebarLiveValues() {
    if (state.sidebarTab !== 'selected' || state.selectedIds.length !== 1) return;
    const vol = getVolume(state.selectedIds[0]);
    if (!vol) return;
    const ew = eng.computeEarthwork(vol, state.useGross, 14);
    const cutEl = document.getElementById('liveVolCut');
    const fillEl = document.getElementById('liveVolFill');
    const maxCEl = document.getElementById('liveMaxCut');
    const maxFEl = document.getElementById('liveMaxFill');
    if (cutEl) cutEl.textContent = `${ew.cutVol.toFixed(1)} m³`;
    if (fillEl) fillEl.textContent = `${ew.fillVol.toFixed(1)} m³`;
    if (maxCEl) maxCEl.textContent = `${ew.maxCutDepth.toFixed(2)} m`;
    if (maxFEl) maxFEl.textContent = `${ew.maxFillHeight.toFixed(2)} m`;
  }

  function renderSelectedDim(body, dim) {
    const isSec = dim.view === 'section';
    const dHoriz = isSec ? Math.abs(dim.s2 - dim.s1) : Math.hypot(dim.p2.x - dim.p1.x, dim.p2.y - dim.p1.y);
    const dz = isSec ? (dim.z2 - dim.z1) : (dim.p2.z - dim.p1.z);
    const totalDist = isSec ? Math.hypot(dHoriz, dz) : dHoriz;
    const slope = dHoriz > 0.1 ? (Math.abs(dz) / dHoriz) * 100 : 0;
    const st = normalizeDimStyle(dim.style || state.dimStyle);
    const swatches = prog.ANNOTATION_SWATCHES.map(c => {
      const bg = c === 'ink' ? 'var(--ink)' : c;
      return `<button type="button" class="swatch-btn ${st.color === c ? 'active' : ''}" data-dimcol="${c}" style="background:${bg};" title="${c}"></button>`;
    }).join('');

    body.innerHTML = `
      <div class="panel-section">
        <div class="panel-title">
          <span>Selected Dimension (${isSec ? 'Section' : dim.view.toUpperCase()})</span>
        </div>
        <div class="earth-box">
          <div class="earth-stat"><div class="k">${isSec ? 'Section Dist' : 'Plan Dist'}</div><div class="v">${totalDist.toFixed(st.precision)} m</div></div>
          <div class="earth-stat"><div class="k">Slope · ΔZ</div><div class="v" style="font-size:11px;">${dz >= 0 ? '+' : ''}${dz.toFixed(st.precision)}m (${slope.toFixed(0)}%)</div></div>
        </div>
        <div class="field-grid">
          <div class="field">
            <label>End Ticks</label>
            <select id="selDimTick">
              <option value="slash" ${st.tick === 'slash' ? 'selected' : ''}>Arch Slash (/)</option>
              <option value="arrow" ${st.tick === 'arrow' ? 'selected' : ''}>Arrowhead (◄►)</option>
              <option value="dot" ${st.tick === 'dot' ? 'selected' : ''}>Dot (●)</option>
              <option value="pipe" ${st.tick === 'pipe' ? 'selected' : ''}>Pipe Tick (|)</option>
            </select>
          </div>
          <div class="field">
            <label>Line Style</label>
            <select id="selDimLineStyle">
              <option value="solid" ${st.lineStyle === 'solid' ? 'selected' : ''}>Solid</option>
              <option value="dashed" ${st.lineStyle === 'dashed' ? 'selected' : ''}>Dashed</option>
            </select>
          </div>
          <div class="field">
            <label>Text Placement</label>
            <select id="selDimTextPos">
              <option value="above" ${st.textPos === 'above' ? 'selected' : ''}>Above Line (Parallel)</option>
              <option value="center" ${st.textPos === 'center' ? 'selected' : ''}>Centered (Parallel)</option>
            </select>
          </div>
          <div class="field">
            <label>Text Size (px)</label>
            <select id="selDimFontSize">
              ${[9, 10, 11, 12, 14, 16].map(sz => `<option value="${sz}" ${st.fontSize === sz ? 'selected' : ''}>${sz} px</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label>Decimals</label>
            <select id="selDimPrec">
              <option value="2" ${st.precision === 2 ? 'selected' : ''}>0.00 m</option>
              <option value="1" ${st.precision === 1 ? 'selected' : ''}>0.0 m</option>
              <option value="0" ${st.precision === 0 ? 'selected' : ''}>0 m</option>
            </select>
          </div>
          <div class="field">
            <label>&nbsp;</label>
            <label class="kw-check-row" style="border:1px solid var(--border);border-radius:4px;padding:3px 6px;background:var(--surface);">
              <span class="kw-check-left"><input type="checkbox" id="chkDimExt" ${st.extLines ? 'checked' : ''} /><span>Ext. Ticks</span></span>
            </label>
          </div>
        </div>
        <div class="field">
          <label>Color</label>
          <div class="swatch-row">${swatches}</div>
        </div>
        <div class="row-between">
          <button type="button" class="btn subtle" id="btnDimMakeDefault" style="flex:1">Use as Default Style</button>
        </div>
        <div class="note-box">
          Drag endpoint handles to adjust, drag text to move, or Alt+Drag to copy.
        </div>
        <div class="row-between">
          <button class="btn" id="btnDoneItemSel" style="flex:1">Done</button>
          <button class="btn danger" id="btnDelSelectedDim">Delete</button>
        </div>
      </div>
    `;
    const patchStyle = (p) => updateDimension(dim.id, { style: { ...st, ...p } }, { forceSidebar: true });
    document.getElementById('selDimTick').addEventListener('change', (e) => patchStyle({ tick: e.target.value }));
    document.getElementById('selDimLineStyle').addEventListener('change', (e) => patchStyle({ lineStyle: e.target.value }));
    document.getElementById('selDimTextPos').addEventListener('change', (e) => patchStyle({ textPos: e.target.value }));
    document.getElementById('selDimFontSize').addEventListener('change', (e) => patchStyle({ fontSize: parseInt(e.target.value, 10) || 11 }));
    document.getElementById('selDimPrec').addEventListener('change', (e) => patchStyle({ precision: parseInt(e.target.value, 10) }));
    document.getElementById('chkDimExt').addEventListener('change', (e) => patchStyle({ extLines: e.target.checked }));
    body.querySelectorAll('[data-dimcol]').forEach(btn => {
      btn.addEventListener('click', () => patchStyle({ color: btn.dataset.dimcol }));
    });
    document.getElementById('btnDimMakeDefault').addEventListener('click', () => {
      state.dimStyle = { ...normalizeDimStyle(dim.style) };
      persistAutoNow();
      toast('Saved as default Dimension style');
    });
    document.getElementById('btnDoneItemSel').addEventListener('click', clearSelection);
    document.getElementById('btnDelSelectedDim').addEventListener('click', () => deleteDimension(dim.id));
  }

  function renderSelectedLine(body, ann) {
    const isPen = !!(ann.anchors && ann.anchors.length >= 2);
    const activeView = ann.view === 'section' ? sectionView : planView;
    const selAnchorIdx = (activeView && activeView.selectedAnchor && activeView.selectedAnchor.annId === ann.id &&
      Number.isInteger(activeView.selectedAnchor.idx) && activeView.selectedAnchor.idx >= 0 &&
      isPen && activeView.selectedAnchor.idx < ann.anchors.length)
      ? activeView.selectedAnchor.idx
      : null;
    const caps = [
      ['none', 'None'],
      ['arrow', 'Arrow'],
      ['open-arrow', 'Open Arrow'],
      ['dot', 'Dot'],
      ['tick', 'Tick / Slash']
    ];
    const capOpts = (val) => caps.map(([k, lbl]) => `<option value="${k}" ${(val || 'none') === k ? 'selected' : ''}>${lbl}</option>`).join('');
    const currentCol = ann.color || 'ink';
    const swatches = prog.ANNOTATION_SWATCHES.map(c => {
      const bg = c === 'ink' ? 'var(--ink)' : c;
      return `<button type="button" class="swatch-btn ${currentCol === c ? 'active' : ''}" data-anncol="${c}" style="background:${bg};" title="${c}"></button>`;
    }).join('');
    const fillOp = Number.isFinite(Number(ann.fillOpacity)) ? Number(ann.fillOpacity) : 0;
    const isFront = ann.front !== false;

    body.innerHTML = `
      <div class="panel-section">
        <div class="panel-title">
          <span>${isPen ? `Pen Path (${ann.anchors.length} pts)` : 'Line / Arrow Annotation'}</span>
          <span>${ann.view === 'section' ? 'Section' : 'Plan'}</span>
        </div>
        ${isPen ? `
        <div class="row-between" style="gap:4px;">
          <label class="kw-check-left" style="cursor:pointer;"><input type="checkbox" id="chkPenClosed" ${ann.closed ? 'checked' : ''} /><span>Closed Path</span></label>
          <button type="button" class="btn subtle" id="btnPenSmoothAll" style="padding:2px 6px;">Smooth</button>
          <button type="button" class="btn subtle" id="btnPenCornerAll" style="padding:2px 6px;">Corners</button>
        </div>
        <div class="row-between" style="gap:4px;">
          <span style="font-size:10px;color:var(--ink-muted);flex:1;">${selAnchorIdx !== null ? `Vertex #${selAnchorIdx + 1}` : 'Click vertex to select'}</span>
          <button type="button" class="btn subtle" id="btnPenTogglePt" style="padding:2px 6px;" ${selAnchorIdx === null ? 'disabled' : ''}>Smooth/Corner Pt</button>
          <button type="button" class="btn subtle" id="btnPenDelPt" style="padding:2px 6px;" ${(selAnchorIdx === null || ann.anchors.length <= 2) ? 'disabled' : ''}>Del Pt</button>
        </div>
        ${ann.closed ? `
        <div class="field">
          <div class="row-between"><label>Fill Opacity</label><span id="lblAnnFillOp" style="font-size:10px;font-family:var(--mono);">${Math.round(fillOp * 100)}%</span></div>
          <input type="range" id="rngAnnFillOp" min="0" max="0.85" step="0.05" value="${fillOp.toFixed(2)}" />
        </div>` : ''}
        ` : ''}
        <div class="row-between" style="gap:4px;">
          <button type="button" class="btn ${isFront ? 'active' : ''}" id="btnAnnBringFront" style="flex:1;" title="Place path in front of masses, pads &amp; other paths">Bring Front</button>
          <button type="button" class="btn ${!isFront ? 'active' : ''}" id="btnAnnSendBack" style="flex:1;" title="Send path behind masses &amp; pads">Send Back</button>
        </div>
        <div class="field-grid">
          <div class="field">
            <label>Start Endpoint</label>
            <select id="selAnnStartCap">${capOpts(ann.startCap || 'none')}</select>
          </div>
          <div class="field">
            <label>End Endpoint</label>
            <select id="selAnnEndCap">${capOpts(ann.endCap || (isPen ? 'none' : 'arrow'))}</select>
          </div>
          <div class="field">
            <label>Line Style</label>
            <select id="selAnnStyle">
              <option value="solid" ${!ann.dashed ? 'selected' : ''}>Solid</option>
              <option value="dashed" ${ann.dashed ? 'selected' : ''}>Dashed</option>
            </select>
          </div>
          <div class="field">
            <label>Stroke Weight</label>
            <select id="selAnnWeight">
              <option value="1" ${(ann.strokeWidth || 1.5) === 1 ? 'selected' : ''}>Thin (1 px)</option>
              <option value="1.5" ${(ann.strokeWidth || 1.5) === 1.5 ? 'selected' : ''}>Medium (1.5 px)</option>
              <option value="2.5" ${(ann.strokeWidth || 1.5) === 2.5 ? 'selected' : ''}>Heavy (2.5 px)</option>
            </select>
          </div>
        </div>
        <div class="field">
          <label>Color</label>
          <div class="swatch-row">${swatches}</div>
        </div>
        <div class="note-box">${isPen ? 'Select or Pen tool: drag squares to move vertices · Alt+Drag vertex to pull curves · Alt+Click vertex for sharp corner · Click segment (Pen) or dbl-click segment (Select) to insert vertex · Click vertex (Pen) or Del to remove vertex · Alt+Drag handle breaks symmetry.' : 'Drag either endpoint handle on the canvas to move ends, or drag the line itself.'}</div>
        <div class="row-between">
          <button class="btn" id="btnSwapAnnEnds" style="flex:1">${isPen ? 'Reverse Path' : 'Swap Ends'}</button>
          <button class="btn danger" id="btnDelSelectedAnn">Delete</button>
        </div>
      </div>
    `;
    document.getElementById('btnAnnBringFront').addEventListener('click', () => bringAnnotationFront(ann.id));
    document.getElementById('btnAnnSendBack').addEventListener('click', () => sendAnnotationBack(ann.id));
    const btnTogglePt = document.getElementById('btnPenTogglePt');
    if (btnTogglePt && selAnchorIdx !== null && activeView) {
      btnTogglePt.addEventListener('click', () => {
        if (ann.view === 'section' && activeView._toggleAnchorSmoothSec) activeView._toggleAnchorSmoothSec(ann, selAnchorIdx);
        else if (activeView._toggleAnchorSmoothPlan) activeView._toggleAnchorSmoothPlan(ann, selAnchorIdx);
      });
    }
    const btnDelPt = document.getElementById('btnPenDelPt');
    if (btnDelPt && selAnchorIdx !== null && activeView && typeof activeView.deleteSelectedAnchor === 'function') {
      btnDelPt.addEventListener('click', () => activeView.deleteSelectedAnchor());
    }
    const chkClosed = document.getElementById('chkPenClosed');
    if (chkClosed) {
      chkClosed.addEventListener('change', (e) => updateAnnotation(ann.id, { closed: e.target.checked }, { forceSidebar: true }));
    }
    const rngFill = document.getElementById('rngAnnFillOp');
    if (rngFill) {
      rngFill.addEventListener('input', (e) => {
        const v = parseFloat(e.target.value) || 0;
        const lbl = document.getElementById('lblAnnFillOp');
        if (lbl) lbl.textContent = `${Math.round(v * 100)}%`;
        updateAnnotation(ann.id, { fillOpacity: v }, { silentUndo: true });
      });
      rngFill.addEventListener('change', () => persistAutoNow());
    }
    const btnSmooth = document.getElementById('btnPenSmoothAll');
    if (btnSmooth) {
      btnSmooth.addEventListener('click', () => {
        const isSec = ann.view === 'section';
        const kx = isSec ? 's' : 'x', ky = isSec ? 'z' : 'y';
        const ix = isSec ? 'inS' : 'inX', iy = isSec ? 'inZ' : 'inY';
        const ox = isSec ? 'outS' : 'outX', oy = isSec ? 'outZ' : 'outY';
        const n = ann.anchors.length;
        const next = ann.anchors.map((a, i) => {
          const prev = ann.anchors[ann.closed ? (i - 1 + n) % n : Math.max(0, i - 1)];
          const nxt = ann.anchors[ann.closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
          const tx = (nxt[kx] - prev[kx]) * 0.25;
          const ty = (nxt[ky] - prev[ky]) * 0.25;
          return { ...a, [ix]: -tx, [iy]: -ty, [ox]: tx, [oy]: ty };
        });
        updateAnnotation(ann.id, { anchors: next }, { forceSidebar: true });
      });
    }
    const btnCorner = document.getElementById('btnPenCornerAll');
    if (btnCorner) {
      btnCorner.addEventListener('click', () => {
        const next = ann.anchors.map(a => ({ ...a, inX: 0, inY: 0, outX: 0, outY: 0, inS: 0, inZ: 0, outS: 0, outZ: 0 }));
        updateAnnotation(ann.id, { anchors: next }, { forceSidebar: true });
      });
    }
    document.getElementById('selAnnStartCap').addEventListener('change', (e) => {
      updateAnnotation(ann.id, { startCap: e.target.value }, { forceSidebar: true });
    });
    document.getElementById('selAnnEndCap').addEventListener('change', (e) => {
      updateAnnotation(ann.id, { endCap: e.target.value }, { forceSidebar: true });
    });
    document.getElementById('selAnnStyle').addEventListener('change', (e) => {
      updateAnnotation(ann.id, { dashed: e.target.value === 'dashed' }, { forceSidebar: true });
    });
    document.getElementById('selAnnWeight').addEventListener('change', (e) => {
      updateAnnotation(ann.id, { strokeWidth: parseFloat(e.target.value) || 1.5 }, { forceSidebar: true });
    });
    body.querySelectorAll('[data-anncol]').forEach(btn => {
      btn.addEventListener('click', () => updateAnnotation(ann.id, { color: btn.dataset.anncol }, { forceSidebar: true }));
    });
    document.getElementById('btnSwapAnnEnds').addEventListener('click', () => {
      if (isPen) {
        const rev = [...ann.anchors].reverse().map(a => ({
          ...a,
          inX: a.outX || 0, inY: a.outY || 0, outX: a.inX || 0, outY: a.inY || 0,
          inS: a.outS || 0, inZ: a.outZ || 0, outS: a.inS || 0, outZ: a.inZ || 0
        }));
        updateAnnotation(ann.id, {
          anchors: rev,
          p1: { ...ann.p2 },
          p2: { ...ann.p1 },
          startCap: ann.endCap || 'none',
          endCap: ann.startCap || 'none'
        }, { forceSidebar: true });
      } else {
        updateAnnotation(ann.id, {
          p1: { ...ann.p2 },
          p2: { ...ann.p1 },
          startCap: ann.endCap || 'arrow',
          endCap: ann.startCap || 'none'
        }, { forceSidebar: true });
      }
    });
    document.getElementById('btnDelSelectedAnn').addEventListener('click', () => deleteAnnotation(ann.id));
  }

  function renderSelectedText(body, ann) {
    const currentCol = ann.color || 'ink';
    const swatches = prog.ANNOTATION_SWATCHES.map(c => {
      const bg = c === 'ink' ? 'var(--ink)' : c;
      return `<button type="button" class="swatch-btn ${currentCol === c ? 'active' : ''}" data-anncol="${c}" style="background:${bg};" title="${c}"></button>`;
    }).join('');
    const fs = ann.fontSize || 12;

    body.innerHTML = `
      <div class="panel-section">
        <div class="panel-title">
          <span>Text Annotation</span>
          <span>${ann.view === 'section' ? 'Section' : 'Plan'}</span>
        </div>
        <div class="field">
          <label>Label Text</label>
          <input type="text" id="inAnnText" value="${escapeHtml(ann.text || '')}" />
        </div>
        <div class="field-grid">
          <div class="field">
            <label>Size (px)</label>
            <select id="selAnnFontSize">
              ${[10, 12, 14, 16, 20].map(sz => `<option value="${sz}" ${fs === sz ? 'selected' : ''}>${sz} px</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label>&nbsp;</label>
            <label class="kw-check-row" style="border:1px solid var(--border);border-radius:4px;padding:3px 6px;background:var(--surface);">
              <span class="kw-check-left"><input type="checkbox" id="chkAnnBoxed" ${ann.boxed ? 'checked' : ''} /><span>Box Frame</span></span>
            </label>
          </div>
        </div>
        <div class="field">
          <label>Color</label>
          <div class="swatch-row">${swatches}</div>
        </div>
        <div class="note-box">Drag on canvas to move, or double-click on canvas for quick inline edit.</div>
        <div class="row-between" style="gap:4px;">
          <button type="button" class="btn ${ann.front !== false ? 'active' : ''}" id="btnAnnBringFront" style="flex:1;">Bring Front</button>
          <button type="button" class="btn ${ann.front === false ? 'active' : ''}" id="btnAnnSendBack" style="flex:1;">Send Back</button>
        </div>
        <div class="row-between">
          <button class="btn" id="btnDoneTextSel" style="flex:1">Done</button>
          <button class="btn danger" id="btnDelSelectedText">Delete</button>
        </div>
      </div>
    `;
    const inp = document.getElementById('inAnnText');
    let textUndoPushed = false;
    inp.addEventListener('input', (e) => {
      if (!textUndoPushed) { pushUndo(); textUndoPushed = true; }
      updateAnnotation(ann.id, { text: e.target.value }, { silentUndo: true });
    });
    inp.addEventListener('change', () => { refreshAll({ forceSidebar: true }); });
    document.getElementById('selAnnFontSize').addEventListener('change', (e) => {
      updateAnnotation(ann.id, { fontSize: parseInt(e.target.value, 10) || 12 }, { forceSidebar: true });
    });
    document.getElementById('chkAnnBoxed').addEventListener('change', (e) => {
      updateAnnotation(ann.id, { boxed: e.target.checked }, { forceSidebar: true });
    });
    body.querySelectorAll('[data-anncol]').forEach(btn => {
      btn.addEventListener('click', () => updateAnnotation(ann.id, { color: btn.dataset.anncol }, { forceSidebar: true }));
    });
    document.getElementById('btnAnnBringFront').addEventListener('click', () => bringAnnotationFront(ann.id));
    document.getElementById('btnAnnSendBack').addEventListener('click', () => sendAnnotationBack(ann.id));
    document.getElementById('btnDoneTextSel').addEventListener('click', clearSelection);
    document.getElementById('btnDelSelectedText').addEventListener('click', () => deleteAnnotation(ann.id));
  }

  function renderSelectedTerrainMod(body, mod) {
    const ew = siteTools.computeTerrainModEarthwork(mod);
    const isTerr = mod.mode === 'terrace';
    const isOff = mod.mode === 'offset';
    const refAvg = ew.avgOrigZ;
    const curVal = isOff ? (mod.deltaZ || 0) : mod.targetZ;
    const relOffset = isOff ? curVal : (curVal - refAvg);
    const tl = isTerr && eng.computeTerraceLayout ? eng.computeTerraceLayout(mod) : null;
    const d1TotalArea = (state.terrainMods || []).filter(m => m.programRef === 'D1').reduce((s, m) => s + siteTools.getPolygonStats(m.pts).padArea, 0);

    const commonHeadHtml = `
      <div class="panel-section">
        <div class="panel-title">
          <span>${isTerr ? `Stepped Terrace (${mod.shape === 'poly' ? 'Polygon' : 'Rectangle'})` : `Terrain Grading Pad (${mod.shape === 'poly' ? 'Polygon' : 'Rectangle'})`}</span>
          <span>${ew.padArea.toFixed(0)} m²${mod.programRef === 'D1' ? ' · D1' : ''}</span>
        </div>
        <div class="field">
          <label>Name</label>
          <input type="text" id="inPadName" value="${escapeHtml(mod.name || (isTerr ? 'Stepped Terrace' : 'Terrain Pad'))}" />
        </div>
        <div class="field">
          <label>Rotation (°)</label>
          <div class="row-between" style="gap:4px;">
            <input type="number" id="inPadRot" step="1" min="-180" max="180" value="${Math.round(mod.rotDeg || 0)}" style="flex:1;" />
            <button type="button" class="btn align-btn" data-padrot="-45">-45°</button>
            <button type="button" class="btn align-btn" data-padrot="-15">-15°</button>
            <button type="button" class="btn align-btn" data-padrot="reset">0°</button>
            <button type="button" class="btn align-btn" data-padrot="15">+15°</button>
            <button type="button" class="btn align-btn" data-padrot="45">+45°</button>
          </div>
          <div style="font-size:10px;color:var(--ink-muted);margin-top:3px;">Drag corners to reshape · Drag edges to stretch · Double-click edge to add vertex · Drag knob to rotate</div>
        </div>
        <div class="field">
          <label>Grading Operation</label>
          <div class="segmented" style="display:flex;">
            <button type="button" class="seg-btn ${mod.mode === 'flatten' ? 'active' : ''}" data-padmode="flatten" style="flex:1;">Flatten</button>
            <button type="button" class="seg-btn ${mod.mode === 'offset' ? 'active' : ''}" data-padmode="offset" style="flex:1;">Lift / Dig</button>
            <button type="button" class="seg-btn ${isTerr ? 'active' : ''}" data-padmode="terrace" style="flex:1;">Stepped Terrace</button>
          </div>
        </div>
    `;

    if (isTerr && tl) {
      const isCount = mod.terraceMode === 'count';
      const zOff = Number(mod.zOffset) || 0;
      const batter = Number(mod.batterSlope) || 0;
      const maxR = Number(mod.maxRiserH) || 0.85;
      const warnRiser = tl.maxRiserH > 1.2;
      body.innerHTML = `
        ${commonHeadHtml}
          <div class="row-between">
            <span class="compliance-pill ${warnRiser ? 'warn' : 'ok'}">${tl.stepCount} steps · ${tl.benchSpan.toFixed(1)}m tread · max ${tl.maxRiserH.toFixed(2)}m riser</span>
          </div>
          <div class="field">
            <label>Stepping Mode</label>
            <div class="segmented" style="display:flex;">
              <button type="button" class="seg-btn ${!isCount ? 'active' : ''}" data-tmode="auto-riser" style="flex:1;">Auto Riser</button>
              <button type="button" class="seg-btn ${isCount ? 'active' : ''}" data-tmode="count" style="flex:1;">Fixed Steps</button>
            </div>
          </div>
          ${!isCount ? `
          <div class="field">
            <div class="row-between"><label>Max Riser Height (m)</label><span id="lblTerrRiserVal" style="font-size:10px;font-family:var(--mono);">${maxR.toFixed(2)} m</span></div>
            <div class="row-between" style="gap:6px;">
              <input type="range" id="rngTerrRiser" min="0.3" max="1.8" step="0.05" value="${maxR.toFixed(2)}" style="flex:1;" />
              <input type="number" id="inTerrRiser" min="0.3" max="2.0" step="0.05" value="${maxR.toFixed(2)}" style="width:54px;" />
            </div>
          </div>` : `
          <div class="field">
            <div class="row-between"><label>Step Count</label><span id="lblTerrCountVal" style="font-size:10px;font-family:var(--mono);">${tl.stepCount} benches</span></div>
            <div class="row-between" style="gap:6px;">
              <input type="range" id="rngTerrCount" min="2" max="14" step="1" value="${mod.stepCount || tl.stepCount}" style="flex:1;" />
              <input type="number" id="inTerrCount" min="2" max="16" step="1" value="${mod.stepCount || tl.stepCount}" style="width:54px;" />
            </div>
          </div>`}
          <div class="field">
            <label>Step Direction</label>
            <div class="segmented" style="display:flex;">
              <button type="button" class="seg-btn ${(mod.stepDir || 'auto') === 'auto' ? 'active' : ''}" data-tdir="auto" style="flex:1;">Auto</button>
              <button type="button" class="seg-btn ${mod.stepDir === 'contour' ? 'active' : ''}" data-tdir="contour" style="flex:1;">Contour</button>
              <button type="button" class="seg-btn ${mod.stepDir === 'along-w' ? 'active' : ''}" data-tdir="along-w" style="flex:1;">Along W</button>
              <button type="button" class="seg-btn ${mod.stepDir === 'along-d' ? 'active' : ''}" data-tdir="along-d" style="flex:1;">Along D</button>
            </div>
          </div>
          <div class="field">
            <label>Riser Edge Style</label>
            <div class="segmented" style="display:flex;">
              <button type="button" class="seg-btn ${(mod.riserStyle || 'vegetated') === 'vegetated' ? 'active' : ''}" data-triser="vegetated" style="flex:1;">Vegetated Batter</button>
              <button type="button" class="seg-btn ${mod.riserStyle === 'stone' ? 'active' : ''}" data-triser="stone" style="flex:1;">Dry-Stone</button>
            </div>
          </div>
          <div class="field">
            <div class="row-between"><label>Vertical Shift ΔZ (m)</label><span id="lblTerrZOffVal" style="font-size:10px;font-family:var(--mono);">${zOff >= 0 ? '+' : ''}${zOff.toFixed(2)} m</span></div>
            <div class="row-between" style="gap:6px;">
              <input type="range" id="rngTerrZOff" min="-4" max="4" step="0.05" value="${zOff.toFixed(2)}" style="flex:1;" />
              <button type="button" class="btn subtle" id="btnTerrAutoBal" title="Adjust vertical shift for zero net cut/fill">0 Net</button>
            </div>
          </div>
          <div class="field-grid">
            <div class="field">
              <label>Outer Blend Batter (m)</label>
              <input type="number" id="inTerrBatter" step="0.2" min="0" max="8" value="${batter.toFixed(1)}" />
            </div>
            <div class="field">
              <label>Elevation Span</label>
              <input type="text" disabled value="${tl.zMin.toFixed(1)}–${tl.zMax.toFixed(1)} m" />
            </div>
          </div>
          <label class="kw-check-row">
            <span class="kw-check-left"><input type="checkbox" id="chkTerraceD1" ${mod.programRef === 'D1' ? 'checked' : ''} /><span>Count toward D1 Vegetable terraces (200 m² brief${mod.programRef === 'D1' ? ` · ${d1TotalArea.toFixed(0)} m² active` : ''})</span></span>
          </label>
        </div>
        <div class="panel-section">
          <div class="panel-title">Terrace Earthwork &amp; Benches</div>
          <div class="earth-box">
            <div class="earth-stat"><div class="k">Cut Soil</div><div class="v m-cut">${ew.cutVol.toFixed(1)} m³</div></div>
            <div class="earth-stat"><div class="k">Fill Soil</div><div class="v m-fill">${ew.fillVol.toFixed(1)} m³</div></div>
            <div class="earth-stat"><div class="k">Net Balance</div><div class="v">${ew.netVol >= 0 ? '+' : ''}${ew.netVol.toFixed(1)} m³</div></div>
            <div class="earth-stat"><div class="k">Max Riser H</div><div class="v">${tl.maxRiserH.toFixed(2)} m</div></div>
          </div>
          ${warnRiser ? '<div class="warn-line">Brief note: Riser height &gt; 1.2 m — decrease Max Riser H or increase Steps for gentler vegetated risers.</div>' : ''}
          <div class="row-between">
            <button type="button" class="btn" id="btnPadDone" style="flex:1">Done</button>
            <button type="button" class="btn danger" id="btnPadDel">Delete Terrace</button>
          </div>
        </div>
      `;
    } else {
      body.innerHTML = `
        ${commonHeadHtml}
        <div class="field">
          <label>${isOff ? `Push / Pull Offset ΔZ (${curVal >= 0 ? '+' : ''}${curVal.toFixed(2)} m)` : `Pad Elevation (m MSL · ${relOffset >= 0 ? '+' : ''}${relOffset.toFixed(1)}m vs avg)`}</label>
          <input type="range" id="rngPadVal" min="${isOff ? -10 : Math.floor(refAvg - 10)}" max="${isOff ? 10 : Math.ceil(refAvg + 10)}" step="0.1" value="${curVal.toFixed(1)}" />
          <div class="row-between" style="gap:4px;">
            <input type="number" id="inPadVal" step="0.2" value="${curVal.toFixed(2)}" style="flex:1;" />
            <button type="button" class="btn align-btn" data-nudge="-1">-1m</button>
            <button type="button" class="btn align-btn" data-nudge="-0.5">-0.5</button>
            <button type="button" class="btn align-btn" id="btnPadAvg">0/Avg</button>
            <button type="button" class="btn align-btn" data-nudge="0.5">+0.5</button>
            <button type="button" class="btn align-btn" data-nudge="1">+1m</button>
          </div>
        </div>
        <label class="kw-check-row">
          <span class="kw-check-left"><input type="checkbox" id="chkPadRetain" ${mod.retainingWalls !== false ? 'checked' : ''} /><span>Build Retaining Walls Around Border</span></span>
        </label>
        <div class="field">
          <label>Wall Placement (Plan Outlines Only)</label>
          <div class="segmented" style="display:flex;">
            <button type="button" class="seg-btn ${mod.wallAlign === 'inward' ? 'active' : ''}" data-wallalign="inward" style="flex:1;">Inward</button>
            <button type="button" class="seg-btn ${(mod.wallAlign || 'center') === 'center' ? 'active' : ''}" data-wallalign="center" style="flex:1;">Centered</button>
            <button type="button" class="seg-btn ${mod.wallAlign === 'outward' ? 'active' : ''}" data-wallalign="outward" style="flex:1;">Outward</button>
          </div>
        </div>
        <div class="field-grid">
          <div class="field">
            <label>Wall Thick (m)</label>
            <input type="number" id="inPadWallT" step="0.05" min="0.15" max="1.5" value="${(Number.isFinite(mod.wallThickness) ? mod.wallThickness : 0.35).toFixed(2)}" />
          </div>
          <div class="field">
            <label>Parapet Lip (m)</label>
            <input type="number" id="inPadParapet" step="0.05" min="0" max="2.5" value="${(Number.isFinite(mod.parapetHeight) ? mod.parapetHeight : 0.25).toFixed(2)}" />
          </div>
          <div class="field" style="grid-column:span 2;">
            <label>Slope Transition Batter (0 = vertical wall, m)</label>
            <input type="number" id="inPadBatter" step="0.5" min="0" max="12" value="${(Number.isFinite(mod.batterSlope) ? mod.batterSlope : 0).toFixed(1)}" />
          </div>
        </div>
        <div style="border-top:1px solid var(--border);padding-top:6px;margin-top:4px;">
          <label class="kw-check-row">
            <span class="kw-check-left"><input type="checkbox" id="chkPadPlanted" ${mod.planted ? 'checked' : ''} /><span>Planted / Plantation Area</span></span>
          </label>
          ${mod.planted ? `
            <div class="field" style="margin-top:4px;">
              <label>Landscape Pattern</label>
              <div class="segmented" style="display:flex;">
                <button type="button" class="seg-btn ${(mod.plantStyle || 'terrace') === 'terrace' ? 'active' : ''}" data-pstyle="terrace" style="flex:1;">Terrace</button>
                <button type="button" class="seg-btn ${mod.plantStyle === 'meadow' ? 'active' : ''}" data-pstyle="meadow" style="flex:1;">Meadow</button>
                <button type="button" class="seg-btn ${mod.plantStyle === 'orchard' ? 'active' : ''}" data-pstyle="orchard" style="flex:1;">Orchard</button>
              </div>
            </div>` : ''}
        </div>
      </div>
      <div class="panel-section">
        <div class="panel-title">Pad Earthwork &amp; Retaining Walls</div>
        <div class="earth-box">
          <div class="earth-stat"><div class="k">Cut Soil</div><div class="v m-cut">${ew.cutVol.toFixed(1)} m³</div></div>
          <div class="earth-stat"><div class="k">Fill Soil</div><div class="v m-fill">${ew.fillVol.toFixed(1)} m³</div></div>
          <div class="earth-stat"><div class="k">Max Wall H</div><div class="v">${ew.maxWallHeight.toFixed(2)} m</div></div>
          <div class="earth-stat"><div class="k">Wall Surface</div><div class="v">${ew.wallArea.toFixed(0)} m²</div></div>
        </div>
        ${ew.maxWallHeight > 2.0 ? '<div class="warn-line">Brief note: Wall height &gt; 2.0 m — consider stepping into multiple ≤ 1.5–2 m terraces &amp; adding an upslope interceptor drain (Water tool H).</div>' : ''}
        <div class="row-between">
          <button type="button" class="btn" id="btnPadDone" style="flex:1">Done</button>
          <button type="button" class="btn danger" id="btnPadDel">Delete Pad</button>
        </div>
      </div>
    `;
    }

    document.getElementById('inPadName').addEventListener('change', (e) => {
      updateTerrainMod(mod.id, { name: e.target.value }, { forceSidebar: true });
    });
    const rotatePadToDeg = (targetDeg) => {
      let norm = Number(targetDeg) || 0;
      while (norm > 180) norm -= 360;
      while (norm < -180) norm += 360;
      const dRad = (norm - (mod.rotDeg || 0)) * Math.PI / 180;
      const c = Math.cos(dRad), s = Math.sin(dRad);
      const statsNow = siteTools.getPolygonStats(mod.pts);
      const rotatedPts = mod.pts.map(p => ({
        x: statsNow.cx + (p.x - statsNow.cx) * c - (p.y - statsNow.cy) * s,
        y: statsNow.cy + (p.x - statsNow.cx) * s + (p.y - statsNow.cy) * c
      }));
      updateTerrainMod(mod.id, { pts: rotatedPts, rotDeg: Math.round(norm * 100) / 100 }, { forceSidebar: true });
    };
    document.getElementById('inPadRot').addEventListener('change', (e) => {
      rotatePadToDeg(parseFloat(e.target.value) || 0);
    });
    body.querySelectorAll('[data-padrot]').forEach(btn => {
      btn.addEventListener('click', () => {
        const val = btn.dataset.padrot;
        if (val === 'reset') rotatePadToDeg(0);
        else rotatePadToDeg((mod.rotDeg || 0) + parseFloat(val));
      });
    });
    body.querySelectorAll('[data-padmode]').forEach(btn => {
      btn.addEventListener('click', () => {
        const nextMode = btn.dataset.padmode;
        if (nextMode === 'terrace') {
          updateTerrainMod(mod.id, { mode: 'terrace', retainingWalls: false, batterSlope: 1.8, planted: true, plantStyle: 'terrace' }, { forceSidebar: true });
        } else if (nextMode === 'offset') {
          updateTerrainMod(mod.id, { mode: 'offset', deltaZ: Math.round((mod.targetZ - refAvg) * 100) / 100 }, { forceSidebar: true });
        } else {
          updateTerrainMod(mod.id, { mode: 'flatten', targetZ: Math.round((refAvg + (mod.deltaZ || 0)) * 100) / 100 }, { forceSidebar: true });
        }
      });
    });

    if (isTerr) {
      body.querySelectorAll('[data-tmode]').forEach(btn => {
        btn.addEventListener('click', () => updateTerrainMod(mod.id, { terraceMode: btn.dataset.tmode }, { forceSidebar: true }));
      });
      body.querySelectorAll('[data-tdir]').forEach(btn => {
        btn.addEventListener('click', () => updateTerrainMod(mod.id, { stepDir: btn.dataset.tdir }, { forceSidebar: true }));
      });
      body.querySelectorAll('[data-triser]').forEach(btn => {
        btn.addEventListener('click', () => updateTerrainMod(mod.id, { riserStyle: btn.dataset.triser }, { forceSidebar: true }));
      });
      const rngRiser = document.getElementById('rngTerrRiser');
      const inRiser = document.getElementById('inTerrRiser');
      if (rngRiser) {
        let riserUndo = false;
        rngRiser.addEventListener('input', (e) => {
          if (!riserUndo) { pushUndo(); riserUndo = true; }
          const v = Math.max(0.3, Math.min(2.0, parseFloat(e.target.value) || 0.85));
          const lbl = document.getElementById('lblTerrRiserVal');
          if (lbl) lbl.textContent = `${v.toFixed(2)} m`;
          if (inRiser) inRiser.value = v.toFixed(2);
          updateTerrainMod(mod.id, { maxRiserH: v }, { silentUndo: true });
        });
        rngRiser.addEventListener('change', () => { riserUndo = false; refreshAll({ forceSidebar: true }); });
      }
      if (inRiser) {
        inRiser.addEventListener('change', (e) => {
          const v = Math.max(0.3, Math.min(2.0, parseFloat(e.target.value) || 0.85));
          updateTerrainMod(mod.id, { maxRiserH: v }, { forceSidebar: true });
        });
      }
      const rngCount = document.getElementById('rngTerrCount');
      const inCount = document.getElementById('inTerrCount');
      if (rngCount) {
        let cntUndo = false;
        rngCount.addEventListener('input', (e) => {
          if (!cntUndo) { pushUndo(); cntUndo = true; }
          const v = Math.max(2, Math.min(16, Math.round(parseFloat(e.target.value) || 5)));
          const lbl = document.getElementById('lblTerrCountVal');
          if (lbl) lbl.textContent = `${v} benches`;
          if (inCount) inCount.value = String(v);
          updateTerrainMod(mod.id, { stepCount: v }, { silentUndo: true });
        });
        rngCount.addEventListener('change', () => { cntUndo = false; refreshAll({ forceSidebar: true }); });
      }
      if (inCount) {
        inCount.addEventListener('change', (e) => {
          const v = Math.max(2, Math.min(16, Math.round(parseFloat(e.target.value) || 5)));
          updateTerrainMod(mod.id, { stepCount: v }, { forceSidebar: true });
        });
      }
      const rngZOff = document.getElementById('rngTerrZOff');
      if (rngZOff) {
        let zOffUndo = false;
        rngZOff.addEventListener('input', (e) => {
          if (!zOffUndo) { pushUndo(); zOffUndo = true; }
          const v = Math.max(-6, Math.min(6, parseFloat(e.target.value) || 0));
          const lbl = document.getElementById('lblTerrZOffVal');
          if (lbl) lbl.textContent = `${v >= 0 ? '+' : ''}${v.toFixed(2)} m`;
          updateTerrainMod(mod.id, { zOffset: v }, { silentUndo: true });
        });
        rngZOff.addEventListener('change', () => { zOffUndo = false; refreshAll({ forceSidebar: true }); });
      }
      const btnAutoBal = document.getElementById('btnTerrAutoBal');
      if (btnAutoBal) {
        btnAutoBal.addEventListener('click', () => {
          const curMod = state.terrainMods.find(m => m.id === mod.id);
          if (!curMod) return;
          const ew0 = siteTools.computeTerrainModEarthwork(curMod);
          const area = Math.max(1, ew0.padArea);
          const estDelta = (ew0.fillVol - ew0.cutVol) / area;
          const nextZOff = Math.round(((curMod.zOffset || 0) - estDelta) * 100) / 100;
          updateTerrainMod(mod.id, { zOffset: nextZOff }, { forceSidebar: true });
          toast(`Balanced terrace vertical offset (${nextZOff >= 0 ? '+' : ''}${nextZOff.toFixed(2)} m)`);
        });
      }
      const inTBat = document.getElementById('inTerrBatter');
      if (inTBat) {
        inTBat.addEventListener('change', (e) => {
          const v = parseFloat(e.target.value);
          updateTerrainMod(mod.id, { batterSlope: Number.isFinite(v) ? Math.max(0, Math.min(12, v)) : 1.8 }, { forceSidebar: true });
        });
      }
      const chkD1 = document.getElementById('chkTerraceD1');
      if (chkD1) {
        chkD1.addEventListener('change', (e) => {
          updateTerrainMod(mod.id, { programRef: e.target.checked ? 'D1' : null }, { forceSidebar: true });
        });
      }
      document.getElementById('btnPadDone').addEventListener('click', clearSelection);
      document.getElementById('btnPadDel').addEventListener('click', () => deleteTerrainMod(mod.id));
      return;
    }

    let padSliderUndo = false;
    document.getElementById('rngPadVal').addEventListener('input', (e) => {
      if (!padSliderUndo) { pushUndo(); padSliderUndo = true; }
      const v = parseFloat(e.target.value) || 0;
      updateTerrainMod(mod.id, isOff ? { deltaZ: v } : { targetZ: v }, { silentUndo: true });
    });
    document.getElementById('rngPadVal').addEventListener('change', () => { padSliderUndo = false; refreshAll({ forceSidebar: true }); });
    document.getElementById('inPadVal').addEventListener('change', (e) => {
      const v = parseFloat(e.target.value) || 0;
      updateTerrainMod(mod.id, isOff ? { deltaZ: v } : { targetZ: v }, { forceSidebar: true });
    });
    body.querySelectorAll('[data-nudge]').forEach(btn => {
      btn.addEventListener('click', () => {
        const d = parseFloat(btn.dataset.nudge);
        const nv = Math.round(((isOff ? mod.deltaZ : mod.targetZ) + d) * 100) / 100;
        updateTerrainMod(mod.id, isOff ? { deltaZ: nv } : { targetZ: nv }, { forceSidebar: true });
      });
    });
    document.getElementById('btnPadAvg').addEventListener('click', () => {
      updateTerrainMod(mod.id, isOff ? { deltaZ: 0 } : { targetZ: Math.round(refAvg * 100) / 100 }, { forceSidebar: true });
    });
    document.getElementById('chkPadRetain').addEventListener('change', (e) => {
      const wallsOn = e.target.checked;
      const curBatter = Number(mod.batterSlope) || 0;
      const patch = { retainingWalls: wallsOn };
      if (wallsOn && Math.abs(curBatter - 2.4) < 0.05) patch.batterSlope = 0;
      else if (!wallsOn && curBatter < 0.05) patch.batterSlope = 2.4;
      updateTerrainMod(mod.id, patch, { forceSidebar: true });
    });
    body.querySelectorAll('[data-wallalign]').forEach(btn => {
      btn.addEventListener('click', () => {
        updateTerrainMod(mod.id, { wallAlign: btn.dataset.wallalign }, { forceSidebar: true });
      });
    });
    document.getElementById('inPadWallT').addEventListener('change', (e) => {
      const v = parseFloat(e.target.value);
      updateTerrainMod(mod.id, { wallThickness: Number.isFinite(v) ? v : 0.35 }, { forceSidebar: true });
    });
    document.getElementById('inPadParapet').addEventListener('change', (e) => {
      const v = parseFloat(e.target.value);
      updateTerrainMod(mod.id, { parapetHeight: Number.isFinite(v) ? Math.max(0, Math.min(2.5, v)) : 0 }, { forceSidebar: true });
    });
    document.getElementById('inPadBatter').addEventListener('change', (e) => {
      const v = parseFloat(e.target.value);
      updateTerrainMod(mod.id, { batterSlope: Number.isFinite(v) ? Math.max(0, v) : 0 }, { forceSidebar: true });
    });
    document.getElementById('chkPadPlanted').addEventListener('change', (e) => {
      updateTerrainMod(mod.id, { planted: e.target.checked }, { forceSidebar: true });
    });
    body.querySelectorAll('[data-pstyle]').forEach(btn => {
      btn.addEventListener('click', () => {
        updateTerrainMod(mod.id, { plantStyle: btn.dataset.pstyle, planted: true }, { forceSidebar: true });
      });
    });
    document.getElementById('btnPadDone').addEventListener('click', clearSelection);
    document.getElementById('btnPadDel').addEventListener('click', () => deleteTerrainMod(mod.id));
  }

  function renderSelectedCirculation(body, circ) {
    const prof = siteTools.computeCirculationProfile(circ, state.volumes, state.useGross);
    const ew = siteTools.computeCirculationEarthwork(circ, prof);
    const isStair = circ.kind === 'stair';
    const isOk = isStair ? prof.compliance.includes('OK') : prof.slopePct <= 8.35;

    const paramHtml = isStair ? `
      <div class="field-grid">
        <div class="field">
          <label>Target Riser (m)</label>
          <input type="number" id="inCircRiser" step="0.005" min="0.10" max="0.24" value="${(circ.riserHeight || 0.165).toFixed(3)}" />
        </div>
        <div class="field">
          <label>Pref Tread (m)</label>
          <input type="number" id="inCircTread" step="0.01" min="0.22" max="0.55" value="${(circ.treadDepth || 0.30).toFixed(2)}" />
        </div>
        <div class="field">
          <label>Landing Every (steps)</label>
          <input type="number" id="inCircLandInt" step="1" min="0" max="30" value="${circ.landingInterval || 12}" />
        </div>
        <div class="field">
          <label>Landing Len (m)</label>
          <input type="number" id="inCircLandLen" step="0.1" min="0.9" max="3.5" value="${(circ.landingLength || 1.4).toFixed(1)}" />
        </div>
      </div>
      <div class="row-between">
        <span class="compliance-pill ${isOk ? 'ok' : 'warn'}">${prof.riserCount}R × ${(prof.actualRiser * 100).toFixed(1)}cm · T ${(prof.actualTread * 100).toFixed(1)}cm · ${escapeHtml(prof.compliance)}</span>
      </div>
      <button type="button" class="btn" id="btnCircFitLen">Fit Length for Treads (${prof.recommendedLength.toFixed(1)} m)</button>
    ` : `
      <div class="field-grid">
        <div class="field">
          <label>Target Max Slope (%)</label>
          <input type="number" id="inCircTargetSlope" step="0.5" min="1" max="25" value="${(circ.targetSlopePct || 8.0).toFixed(1)}" />
        </div>
        <div class="field">
          <label>Max Run / Flight (m)</label>
          <input type="number" id="inCircMaxRun" step="0.5" min="0" max="30" value="${(circ.maxRunBeforeLanding || 9.0).toFixed(1)}" />
        </div>
        <div class="field">
          <label>Landing Len (m)</label>
          <input type="number" id="inCircLandLen" step="0.1" min="0.9" max="3.5" value="${(circ.landingLength || 1.4).toFixed(1)}" />
        </div>
        <div class="field">
          <label>Slab Thick (m)</label>
          <input type="number" id="inCircSlabT" step="0.05" min="0.12" max="0.8" value="${(circ.slabThickness || 0.25).toFixed(2)}" />
        </div>
      </div>
      <div class="row-between">
        <span class="compliance-pill ${isOk ? 'ok' : 'warn'}">Slope ${prof.slopePct.toFixed(1)}% (1:${Number.isFinite(prof.ratio) ? prof.ratio.toFixed(1) : '∞'}) · ${escapeHtml(prof.compliance)}</span>
      </div>
      <button type="button" class="btn" id="btnCircFitLen">Fit Length for ${circ.targetSlopePct.toFixed(1)}% Slope (${prof.recommendedLength.toFixed(1)} m)</button>
    `;

    body.innerHTML = `
      <div class="panel-section">
        <div class="panel-title">
          <span>Parametric ${isStair ? 'Stair' : 'Ramp'}</span>
          <span>ΔZ ${prof.dz >= 0 ? '+' : ''}${prof.dz.toFixed(2)} m</span>
        </div>
        <div class="field">
          <label>Name &amp; Type</label>
          <div class="row-between" style="gap:4px;">
            <input type="text" id="inCircName" value="${escapeHtml(circ.name)}" style="flex:1;" />
            <div class="segmented" style="display:inline-flex;">
              <button type="button" class="seg-btn ${!isStair ? 'active' : ''}" data-circkind="ramp">Ramp</button>
              <button type="button" class="seg-btn ${isStair ? 'active' : ''}" data-circkind="stair">Stair</button>
            </div>
          </div>
        </div>
        <div class="field-grid">
          <div class="field"><label>Length L (m)</label><input type="number" id="inCircLen" step="0.2" min="1.2" value="${circ.length.toFixed(2)}" /></div>
          <div class="field"><label>Width W (m)</label><input type="number" id="inCircWid" step="0.1" min="0.9" value="${circ.width.toFixed(2)}" /></div>
          <div class="field"><label>Rotation (°)</label><input type="number" id="inCircRot" step="5" min="-180" max="180" value="${Math.round((circ.rot || 0) * 180 / Math.PI)}" /></div>
          <div class="field"><label>Mid Landings</label><input type="text" disabled value="${prof.numLandings}" /></div>
        </div>
        <label class="kw-check-row">
          <span class="kw-check-left"><input type="checkbox" id="chkCircAutoZ" ${circ.autoTerrainZ ? 'checked' : ''} /><span>Auto Z from Graded Slope &amp; Bubbles</span></span>
        </label>
        <div class="field-grid">
          <div class="field">
            <label>Start Lift ΔZ (m)</label>
            <input type="number" id="inCircLift0" step="0.1" value="${prof.effectiveStartLift.toFixed(2)}" />
            <div class="row-between" style="gap:2px;margin-top:3px;">
              <button type="button" class="btn align-btn" data-lift0="-0.5">-0.5</button>
              <button type="button" class="btn align-btn" data-lift0="0">0</button>
              <button type="button" class="btn align-btn" data-lift0="0.5">+0.5</button>
              <button type="button" class="btn align-btn" data-lift0="1">+1.0</button>
            </div>
          </div>
          <div class="field">
            <label>End Lift ΔZ (m)</label>
            <input type="number" id="inCircLift1" step="0.1" value="${prof.effectiveEndLift.toFixed(2)}" />
            <div class="row-between" style="gap:2px;margin-top:3px;">
              <button type="button" class="btn align-btn" data-lift1="-0.5">-0.5</button>
              <button type="button" class="btn align-btn" data-lift1="0">0</button>
              <button type="button" class="btn align-btn" data-lift1="0.5">+0.5</button>
              <button type="button" class="btn align-btn" data-lift1="1">+1.0</button>
            </div>
          </div>
        </div>
        <div class="field-grid">
          <div class="field"><label>Start Z (m MSL)</label><input type="number" id="inCircZ0" step="0.1" value="${prof.zStart.toFixed(2)}" /></div>
          <div class="field"><label>End Z (m MSL)</label><input type="number" id="inCircZ1" step="0.1" value="${prof.zEnd.toFixed(2)}" /></div>
        </div>
        ${paramHtml}
        <label class="kw-check-row">
          <span class="kw-check-left"><input type="checkbox" id="chkCircCutSoil" ${circ.cutSoil !== false ? 'checked' : ''} /><span>Cut Soil Inside (Excavate Terrain Trench)</span></span>
        </label>
        <div class="row-between">
          <label class="kw-check-row" style="flex:1;"><span class="kw-check-left"><input type="checkbox" id="chkCircRail" ${circ.railing !== false ? 'checked' : ''} /><span>Handrails</span></span></label>
          <label class="kw-check-row" style="flex:1;"><span class="kw-check-left"><input type="checkbox" id="chkCircWalls" ${circ.sideWalls !== false ? 'checked' : ''} /><span>Side Cheek Walls</span></span></label>
        </div>
      </div>
      <div class="panel-section">
        <div class="panel-title">Earthwork Impact</div>
        <div class="earth-box">
          <div class="earth-stat"><div class="k">Cut Soil</div><div class="v m-cut">${ew.cutVol.toFixed(1)} m³</div></div>
          <div class="earth-stat"><div class="k">Fill Soil</div><div class="v m-fill">${ew.fillVol.toFixed(1)} m³</div></div>
        </div>
        <div class="row-between">
          <button type="button" class="btn" id="btnCircFlip" style="flex:1">Flip Direction</button>
          <button type="button" class="btn danger" id="btnCircDel">Delete</button>
        </div>
      </div>
    `;

    document.getElementById('inCircName').addEventListener('change', (e) => updateCirculation(circ.id, { name: e.target.value }, { forceSidebar: true }));
    body.querySelectorAll('[data-circkind]').forEach(btn => {
      btn.addEventListener('click', () => updateCirculation(circ.id, { kind: btn.dataset.circkind }, { forceSidebar: true }));
    });
    document.getElementById('inCircLen').addEventListener('change', (e) => updateCirculation(circ.id, { length: Math.max(1.2, parseFloat(e.target.value) || circ.length) }, { forceSidebar: true }));
    document.getElementById('inCircWid').addEventListener('change', (e) => updateCirculation(circ.id, { width: Math.max(0.9, parseFloat(e.target.value) || circ.width) }, { forceSidebar: true }));
    document.getElementById('inCircRot').addEventListener('change', (e) => updateCirculation(circ.id, { rot: (parseFloat(e.target.value) || 0) * Math.PI / 180 }, { forceSidebar: true }));
    document.getElementById('chkCircAutoZ').addEventListener('change', (e) => {
      if (e.target.checked) {
        updateCirculation(circ.id, {
          autoTerrainZ: true,
          startLift: Math.round((prof.zStart - prof.baseStartZ) * 100) / 100,
          endLift: Math.round((prof.zEnd - prof.baseEndZ) * 100) / 100
        }, { forceSidebar: true });
      } else {
        updateCirculation(circ.id, { autoTerrainZ: false, zStart: prof.zStart, zEnd: prof.zEnd }, { forceSidebar: true });
      }
    });
    const applyLift0 = (val) => {
      const lift = Math.round(val * 100) / 100;
      const patch = circ.autoTerrainZ
        ? { startLift: lift }
        : { startLift: lift, zStart: Math.round((prof.baseStartZ + lift) * 100) / 100 };
      updateCirculation(circ.id, patch, { forceSidebar: true });
    };
    const applyLift1 = (val) => {
      const lift = Math.round(val * 100) / 100;
      const patch = circ.autoTerrainZ
        ? { endLift: lift }
        : { endLift: lift, zEnd: Math.round((prof.baseEndZ + lift) * 100) / 100 };
      updateCirculation(circ.id, patch, { forceSidebar: true });
    };
    document.getElementById('inCircLift0').addEventListener('change', (e) => applyLift0(parseFloat(e.target.value) || 0));
    document.getElementById('inCircLift1').addEventListener('change', (e) => applyLift1(parseFloat(e.target.value) || 0));
    body.querySelectorAll('[data-lift0]').forEach(btn => {
      btn.addEventListener('click', () => applyLift0(parseFloat(btn.dataset.lift0)));
    });
    body.querySelectorAll('[data-lift1]').forEach(btn => {
      btn.addEventListener('click', () => applyLift1(parseFloat(btn.dataset.lift1)));
    });
    document.getElementById('inCircZ0').addEventListener('change', (e) => {
      const val = parseFloat(e.target.value);
      if (!Number.isFinite(val)) return;
      const lift = Math.round((val - prof.baseStartZ) * 100) / 100;
      updateCirculation(circ.id, circ.autoTerrainZ ? { startLift: lift } : { zStart: val, startLift: lift }, { forceSidebar: true });
    });
    document.getElementById('inCircZ1').addEventListener('change', (e) => {
      const val = parseFloat(e.target.value);
      if (!Number.isFinite(val)) return;
      const lift = Math.round((val - prof.baseEndZ) * 100) / 100;
      updateCirculation(circ.id, circ.autoTerrainZ ? { endLift: lift } : { zEnd: val, endLift: lift }, { forceSidebar: true });
    });
    document.getElementById('chkCircCutSoil').addEventListener('change', (e) => updateCirculation(circ.id, { cutSoil: e.target.checked }, { forceSidebar: true }));

    if (isStair) {
      document.getElementById('inCircRiser').addEventListener('change', (e) => updateCirculation(circ.id, { riserHeight: parseFloat(e.target.value) || 0.165 }, { forceSidebar: true }));
      document.getElementById('inCircTread').addEventListener('change', (e) => updateCirculation(circ.id, { treadDepth: parseFloat(e.target.value) || 0.30 }, { forceSidebar: true }));
      document.getElementById('inCircLandInt').addEventListener('change', (e) => updateCirculation(circ.id, { landingInterval: parseInt(e.target.value, 10) || 0 }, { forceSidebar: true }));
    } else {
      document.getElementById('inCircTargetSlope').addEventListener('change', (e) => updateCirculation(circ.id, { targetSlopePct: parseFloat(e.target.value) || 8 }, { forceSidebar: true }));
      document.getElementById('inCircMaxRun').addEventListener('change', (e) => updateCirculation(circ.id, { maxRunBeforeLanding: parseFloat(e.target.value) || 0 }, { forceSidebar: true }));
      document.getElementById('inCircSlabT').addEventListener('change', (e) => updateCirculation(circ.id, { slabThickness: parseFloat(e.target.value) || 0.25 }, { forceSidebar: true }));
    }
    document.getElementById('inCircLandLen').addEventListener('change', (e) => updateCirculation(circ.id, { landingLength: parseFloat(e.target.value) || 1.4 }, { forceSidebar: true }));
    document.getElementById('btnCircFitLen').addEventListener('click', () => {
      updateCirculation(circ.id, { length: Math.max(1.5, prof.recommendedLength) }, { forceSidebar: true });
    });
    document.getElementById('chkCircRail').addEventListener('change', (e) => updateCirculation(circ.id, { railing: e.target.checked }, { forceSidebar: true }));
    document.getElementById('chkCircWalls').addEventListener('change', (e) => updateCirculation(circ.id, { sideWalls: e.target.checked }, { forceSidebar: true }));
    document.getElementById('btnCircFlip').addEventListener('click', () => {
      updateCirculation(circ.id, {
        rot: (circ.rot || 0) + Math.PI,
        startLift: circ.endLift || 0,
        endLift: circ.startLift || 0,
        zStart: prof.zEnd,
        zEnd: prof.zStart
      }, { forceSidebar: true });
    });
    document.getElementById('btnCircDel').addEventListener('click', () => deleteCirculation(circ.id));
  }

  function renderSelectedWaterway(body, ww) {
    const prof = siteTools.computeWaterwayProfile(ww);
    const kindLabels = [
      ['swale', 'Contour Swale (Bio)'],
      ['interceptor', 'Interceptor Drain (Upslope)'],
      ['channel', 'Stone Channel / Overflow'],
      ['pipe', 'Roof Collector Pipe'],
      ['greywater', 'Greywater Line']
    ];
    const warnMsgs = [];
    if (prof.uphillSegs > 0 || prof.drop < -0.15) {
      warnMsgs.push(`Uphill segment detected (ΔZ ${prof.drop >= 0 ? '-' : '+'}${Math.abs(prof.drop).toFixed(2)} m) — water needs gravity fall.`);
    }
    if (prof.erosionWarn) {
      warnMsgs.push(`Steep segment slope (${prof.maxSegSlopePct.toFixed(1)}% > 8.5%) — add Check/Soak basin or flatten along contour to prevent scour.`);
    }
    if (prof.flatWarn) {
      warnMsgs.push(`Very flat grade (${prof.avgSlopePct.toFixed(1)}%) — keep ≥ 0.5–1% fall so monsoon water does not stagnate.`);
    }

    body.innerHTML = `
      <div class="panel-section">
        <div class="panel-title">
          <span>Waterway / Channel</span>
          <span>${prof.length.toFixed(1)} m</span>
        </div>
        <div class="field">
          <label>Name</label>
          <input type="text" id="inWwName" value="${escapeHtml(ww.name)}" />
        </div>
        <div class="field-grid">
          <div class="field">
            <label>Type</label>
            <select id="selWwKind">
              ${kindLabels.map(([k, lbl]) => `<option value="${k}" ${ww.kind === k ? 'selected' : ''}>${lbl}</option>`).join('')}
            </select>
          </div>
          <div class="field">
            <label>Width (m)</label>
            <input type="number" id="inWwWidth" step="0.1" min="0.15" max="4" value="${(ww.width || 0.8).toFixed(2)}" />
          </div>
        </div>
        <div class="earth-box">
          <div class="earth-stat"><div class="k">Start → End Z</div><div class="v" style="font-size:10.5px;">${prof.startZ.toFixed(1)} → ${prof.endZ.toFixed(1)}m</div></div>
          <div class="earth-stat"><div class="k">Avg Slope</div><div class="v">${prof.avgSlopePct.toFixed(1)}% (${prof.drop >= 0 ? 'Fall' : 'Rise'} ${Math.abs(prof.drop).toFixed(1)}m)</div></div>
        </div>
        ${warnMsgs.length ? `<div class="warn-line">${warnMsgs.join('<br/>')}</div>` : `<div class="note-box">Gravity flow OK (${prof.avgSlopePct.toFixed(1)}% avg fall). Drag vertices on Plan to reshape.</div>`}
        <div class="row-between">
          <button type="button" class="btn" id="btnWwReverse" style="flex:1">Reverse Flow</button>
          <button type="button" class="btn danger" id="btnWwDel">Delete</button>
        </div>
      </div>
    `;
    document.getElementById('inWwName').addEventListener('change', (e) => updateWaterway(ww.id, { name: e.target.value }, { forceSidebar: true }));
    document.getElementById('selWwKind').addEventListener('change', (e) => updateWaterway(ww.id, { kind: e.target.value }, { forceSidebar: true }));
    document.getElementById('inWwWidth').addEventListener('change', (e) => updateWaterway(ww.id, { width: parseFloat(e.target.value) || 0.8 }, { forceSidebar: true }));
    document.getElementById('btnWwReverse').addEventListener('click', () => {
      updateWaterway(ww.id, { pts: ww.pts.slice().reverse() }, { forceSidebar: true });
    });
    document.getElementById('btnWwDel').addEventListener('click', () => deleteWaterway(ww.id));
  }

  function renderSelectedWaterNode(body, wn) {
    const gz = eng.getGroundZ(wn.x, wn.y);
    const kindLabels = [
      ['first-flush', 'First-Flush Diverter'],
      ['check-soak', 'Check / Soak Basin'],
      ['cistern', 'Rainwater Cistern / Tank'],
      ['reed-bed', 'Greywater Reed-Bed'],
      ['outfall', 'Stream Outfall (Scour-Safe)']
    ];
    body.innerHTML = `
      <div class="panel-section">
        <div class="panel-title">
          <span>Water Node</span>
          <span>Z ${gz.toFixed(1)} m</span>
        </div>
        <div class="field">
          <label>Name</label>
          <input type="text" id="inWnName" value="${escapeHtml(wn.name)}" />
        </div>
        <div class="field-grid">
          <div class="field">
            <label>Node Function</label>
            <select id="selWnKind">
              ${kindLabels.map(([k, lbl]) => `<option value="${k}" ${wn.kind === k ? 'selected' : ''}>${lbl}</option>`).join('')}
            </select>
          </div>
          ${wn.kind === 'reed-bed'
            ? `<div class="field"><label>Bed Area (m²)</label><input type="number" id="inWnArea" step="1" min="2" max="500" value="${(wn.areaM2 || 16).toFixed(0)}" /></div>`
            : `<div class="field"><label>Capacity (m³)</label><input type="number" id="inWnCap" step="1" min="0" max="500" value="${(wn.capacityM3 || 0).toFixed(0)}" /></div>`}
        </div>
        <div class="note-box">Drag node on Plan to reposition. Cleanly integrates into D8 runoff &amp; Kotagiri treatment chain.</div>
        <div class="row-between">
          <button type="button" class="btn" id="btnWnDone" style="flex:1">Done</button>
          <button type="button" class="btn danger" id="btnWnDel">Delete</button>
        </div>
      </div>
    `;
    document.getElementById('inWnName').addEventListener('change', (e) => updateWaterNode(wn.id, { name: e.target.value }, { forceSidebar: true }));
    document.getElementById('selWnKind').addEventListener('change', (e) => updateWaterNode(wn.id, { kind: e.target.value }, { forceSidebar: true }));
    const capEl = document.getElementById('inWnCap');
    if (capEl) capEl.addEventListener('change', (e) => updateWaterNode(wn.id, { capacityM3: parseFloat(e.target.value) || 0 }, { forceSidebar: true }));
    const areaEl = document.getElementById('inWnArea');
    if (areaEl) areaEl.addEventListener('change', (e) => updateWaterNode(wn.id, { areaM2: parseFloat(e.target.value) || 12 }, { forceSidebar: true }));
    document.getElementById('btnWnDone').addEventListener('click', clearSelection);
    document.getElementById('btnWnDel').addEventListener('click', () => deleteWaterNode(wn.id));
  }

  function renderTabRainwater(body) {
    const subTab = state.climateSubTab === 'sun' ? 'sun' : 'water';
    const nav = document.createElement('div');
    nav.className = 'climate-subtabs';
    nav.innerHTML = `
      <button type="button" class="seg-btn ${subTab === 'water' ? 'active' : ''}" data-csub="water">Water &amp; Rain</button>
      <button type="button" class="seg-btn ${subTab === 'sun' ? 'active' : ''}" data-csub="sun">Sun &amp; Solar</button>
    `;
    body.appendChild(nav);
    nav.querySelectorAll('[data-csub]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.climateSubTab = btn.dataset.csub;
        renderSidebar();
      });
    });

    if (subTab === 'sun') {
      renderClimateSunSubtab(body);
    } else {
      renderClimateWaterSubtab(body);
    }
  }

  function renderClimateSunSubtab(body) {
    const sc = state.sunConfig || { dayOfYear: 355, hour: 10.5, preset: 'winter' };
    const sun = getSunAnalysis();
    const sol = sun.solar;
    const presets = [
      ['summer', 'Jun 21', 172],
      ['equinox', 'Mar 21', 80],
      ['monsoon', 'Nov 15', 319],
      ['winter', 'Dec 21', 355]
    ];

    const p1 = document.createElement('div');
    p1.className = 'panel-section';
    p1.innerHTML = `
      <div class="panel-title">
        <span>Kotagiri Sun Control</span>
        <button type="button" class="btn ${state.layers.sun ? 'active' : ''}" id="btnSunOverlaySide" style="padding:2px 8px;">${state.layers.sun ? 'Sun ON' : 'Show Sun'}</button>
      </div>
      <div class="note-box" style="font-family:var(--mono);font-size:10px;">
        Kotagiri, TN · ${sun.location.lat.toFixed(2)}°N, ${sun.location.lon.toFixed(2)}°E · IST (UTC+5:30)
      </div>
      <div class="segmented" style="display:flex;">
        ${presets.map(([k, lbl, doy]) => `<button type="button" class="seg-btn ${Math.round(sc.dayOfYear) === doy ? 'active' : ''}" data-sunpreset="${k}" data-sundoy="${doy}" style="flex:1;">${lbl}</button>`).join('')}
      </div>
      <div class="field">
        <div class="row-between">
          <label>Date (Day ${Math.round(sc.dayOfYear)})</label>
          <span id="lblSunDate" style="font-family:var(--mono);font-size:10.5px;">${siteTools.formatDayOfYear(sc.dayOfYear)}</span>
        </div>
        <input type="range" id="rngSunDay" min="1" max="365" step="1" value="${Math.round(sc.dayOfYear)}" />
      </div>
      <div class="field">
        <div class="row-between">
          <label>Time of Day</label>
          <div class="row-between" style="gap:4px;">
            <span id="lblSunHour" style="font-family:var(--mono);font-size:10.5px;">${siteTools.formatHourIST(sc.hour)}</span>
            <button type="button" class="btn ${_sunAnimTimer ? 'active' : ''}" id="btnSunPlay" style="padding:1px 6px;font-size:10px;">${_sunAnimTimer ? 'Pause' : 'Play'}</button>
          </div>
        </div>
        <input type="range" id="rngSunHour" min="5.5" max="18.5" step="0.25" value="${Number(sc.hour).toFixed(2)}" />
      </div>
      <div class="earth-box">
        <div class="earth-stat"><div class="k">Altitude</div><div class="v">${sol.altDeg.toFixed(1)}°</div></div>
        <div class="earth-stat"><div class="k">Azimuth (N=0°)</div><div class="v">${sol.azDeg.toFixed(1)}°</div></div>
        <div class="earth-stat"><div class="k">Sunrise / Sunset</div><div class="v" style="font-size:10.5px;">${siteTools.formatHourIST(sol.sunriseHr).replace(' IST', '')} – ${siteTools.formatHourIST(sol.sunsetHr).replace(' IST', '')}</div></div>
        <div class="earth-stat"><div class="k">Site Avg Sun</div><div class="v">${sun.avgSunHours} hrs/d</div></div>
      </div>
    `;
    body.appendChild(p1);

    const p2 = document.createElement('div');
    p2.className = 'panel-section';
    const sorted = sun.volumes.slice().sort((a, b) => (a.briefFit === 'warn' ? -1 : 1) - (b.briefFit === 'warn' ? -1 : 1) || b.sunHours - a.sunHours);
    p2.innerHTML = `<div class="panel-title"><span>Solar Exposure Analysis (${sun.volumes.length})</span><span>${sun.warnCount ? sun.warnCount + ' notes' : 'OK'}</span></div>` +
      (sorted.length === 0
        ? `<div class="note-box">Place program spaces to analyze terrain + neighbor shading across the Kotagiri slope.</div>`
        : sorted.map(v => {
          const pct = Math.min(100, Math.round((v.sunHours / 11) * 100));
          return `
            <div class="rain-basin-row" data-selvol="${v.id}" style="cursor:pointer;">
              <div style="min-width:0;flex:1;">
                <div><strong>${escapeHtml(v.ref)} ${escapeHtml(v.short)}</strong> <span style="font-size:10px;color:${v.instantLit ? '#3e7d53' : 'var(--ink-muted)'};">${v.instantLit ? '☀ Lit' : 'Shaded'}</span></div>
                <div style="font-size:10px;color:${v.briefFit === 'warn' ? 'var(--cut-color)' : 'var(--ink-muted)'};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(v.fitNote)}</div>
              </div>
              <div style="display:flex;align-items:center;gap:5px;">
                <div class="sun-bar-wrap"><div class="sun-bar-fill" style="width:${pct}%;background:${v.briefFit === 'warn' ? 'var(--cut-color)' : '#d4963a'};"></div></div>
                <span style="font-family:var(--mono);font-size:10.5px;width:34px;text-align:right;">${v.sunHours}h</span>
              </div>
            </div>
          `;
        }).join(''));
    body.appendChild(p2);

    document.getElementById('btnSunOverlaySide').addEventListener('click', () => {
      state.layers.sun = !state.layers.sun;
      refreshAll({ forceSidebar: true });
    });
    p1.querySelectorAll('[data-sunpreset]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.layers.sun = true;
        state.sunConfig = { ...sc, preset: btn.dataset.sunpreset, dayOfYear: parseInt(btn.dataset.sundoy, 10) };
        refreshAll({ forceSidebar: true });
      });
    });
    document.getElementById('rngSunDay').addEventListener('input', (e) => {
      state.layers.sun = true;
      const doy = parseInt(e.target.value, 10) || 355;
      state.sunConfig = { ...sc, dayOfYear: doy, preset: 'custom' };
      const lbl = document.getElementById('lblSunDate');
      if (lbl) lbl.textContent = siteTools.formatDayOfYear(doy);
      refreshAll({ silentUndo: true });
    });
    document.getElementById('rngSunDay').addEventListener('change', () => refreshAll({ forceSidebar: true }));
    document.getElementById('rngSunHour').addEventListener('input', (e) => {
      state.layers.sun = true;
      const hr = parseFloat(e.target.value) || 10.5;
      state.sunConfig = { ...sc, hour: hr };
      const lbl = document.getElementById('lblSunHour');
      if (lbl) lbl.textContent = siteTools.formatHourIST(hr);
      refreshAll({ silentUndo: true });
    });
    document.getElementById('rngSunHour').addEventListener('change', () => refreshAll({ forceSidebar: true }));
    document.getElementById('btnSunPlay').addEventListener('click', () => {
      if (_sunAnimTimer) {
        clearInterval(_sunAnimTimer);
        _sunAnimTimer = null;
        refreshAll({ forceSidebar: true });
      } else {
        state.layers.sun = true;
        _sunAnimTimer = setInterval(() => {
          if (state.sidebarTab !== 'rain' || state.climateSubTab !== 'sun') {
            clearInterval(_sunAnimTimer);
            _sunAnimTimer = null;
            return;
          }
          let nextHr = (Number(state.sunConfig.hour) || 6.5) + 0.25;
          if (nextHr > 18.25) nextHr = 6.0;
          state.sunConfig.hour = nextHr;
          refreshAll({ silentUndo: true });
          const rng = document.getElementById('rngSunHour');
          const lbl = document.getElementById('lblSunHour');
          if (rng) rng.value = nextHr.toFixed(2);
          if (lbl) lbl.textContent = siteTools.formatHourIST(nextHr);
        }, 90);
        renderSidebar();
      }
    });
    p2.querySelectorAll('[data-selvol]').forEach(row => {
      row.addEventListener('click', () => selectVolume(row.dataset.selvol, false));
    });
  }

  function renderClimateWaterSubtab(body) {
    const rain = getRainwaterAnalysis();
    const ws = rain.waterSystem;
    const cfg = state.rainConfig || { intensityMmHr: 50, durationHr: 1.0, annualMm: 1600 };

    const p1 = document.createElement('div');
    p1.className = 'panel-section';
    p1.innerHTML = `
      <div class="panel-title">
        <span>Rainwater &amp; Site Routing</span>
        <div class="bar-group">
          <button type="button" class="btn ${state.layers.rainwater ? 'active' : ''}" id="btnRainLayerSide" style="padding:2px 7px;">Flow</button>
          <button type="button" class="btn ${state.layers.waterSystem !== false ? 'active' : ''}" id="btnWaterSysSide" style="padding:2px 7px;">System</button>
        </div>
      </div>
      <div class="row-between">
        <button type="button" class="btn active" id="btnGenWaterChain" style="flex:1;">Auto-Generate Kotagiri Chain</button>
        <button type="button" class="btn" id="btnDrawWaterTool">Draw (H)</button>
      </div>
      <div class="field-grid">
        <div class="field"><label>Storm (mm/hr)</label><input type="number" id="inRainInt" step="5" min="5" max="250" value="${cfg.intensityMmHr}" /></div>
        <div class="field"><label>Duration (hr)</label><input type="number" id="inRainDur" step="0.25" min="0.25" max="24" value="${cfg.durationHr}" /></div>
        <div class="field" style="grid-column:span 2;"><label>Annual Kotagiri Rainfall (mm/yr)</label><input type="number" id="inRainAnnual" step="50" min="100" max="6000" value="${cfg.annualMm}" /></div>
      </div>
      <div class="earth-box">
        <div class="earth-stat"><div class="k">Roof Harvested</div><div class="v">${ws.capturedRoofStormM3}/${rain.roofStormM3} m³</div></div>
        <div class="earth-stat"><div class="k">Cistern Cap.</div><div class="v">${ws.totalCisternCapM3} m³ (${ws.cisternFillPct}%)</div></div>
        <div class="earth-stat"><div class="k">Greywater → D1</div><div class="v" style="font-size:11px;">${ws.greywaterDailyL} L/d (${ws.irrigationCoveragePct}%)</div></div>
        <div class="earth-stat"><div class="k">Annual Roof Yield</div><div class="v">${rain.roofAnnualM3} m³/yr</div></div>
      </div>
    `;
    body.appendChild(p1);

    const pChain = document.createElement('div');
    pChain.className = 'panel-section';
    pChain.innerHTML = `<div class="panel-title"><span>Kotagiri Brief Water Chain</span><span>${ws.chainSteps.filter(s => s.ok).length}/${ws.chainSteps.length}</span></div>` +
      ws.chainSteps.map(st => `
        <div class="chain-step-row">
          <div class="chain-step-top">
            <span>${escapeHtml(st.label)}</span>
            <span class="chain-badge ${st.ok ? 'ok' : 'warn'}">${st.ok ? 'OK' : 'NEED'}</span>
          </div>
          <div style="font-size:10px;color:var(--ink-muted);">${escapeHtml(st.detail)}</div>
        </div>
      `).join('') +
      ws.padDrainWarnings.map(pw => `<div class="warn-line">Pad "${escapeHtml(pw.padName)}" (${pw.maxWallH}m wall) needs an upslope interceptor drain.</div>`).join('') +
      (ws.d6LeachateNote ? `<div class="note-box">${escapeHtml(ws.d6LeachateNote)}</div>` : '');
    body.appendChild(pChain);

    const pItems = document.createElement('div');
    pItems.className = 'panel-section';
    pItems.innerHTML = `<div class="panel-title">Drawn Waterways (${state.waterways.length}) &amp; Nodes (${state.waterNodes.length})</div>` +
      (state.waterways.length === 0 && state.waterNodes.length === 0
        ? `<div class="note-box">Use Tool <strong>Water (H)</strong> on Plan to draw swales/interceptors/channels/pipes or place Cistern/Reed-Bed nodes, or click Auto-Generate above.</div>`
        : [
          ...state.waterways.map(w => {
            const prof = siteTools.computeWaterwayProfile(w);
            return `<div class="rain-basin-row" data-selww="${w.id}" style="cursor:pointer;"><div><strong>${escapeHtml(w.name)}</strong> <span style="color:var(--ink-muted);">(${w.kind})</span></div><div style="font-family:var(--mono);font-size:10px;color:${prof.uphillSegs > 0 ? 'var(--cut-color)' : 'var(--ink-muted)'};">${prof.length}m · ${prof.avgSlopePct}%</div></div>`;
          }),
          ...state.waterNodes.map(n => `<div class="rain-basin-row" data-selwn="${n.id}" style="cursor:pointer;"><div><strong>${escapeHtml(n.name)}</strong></div><div style="font-family:var(--mono);font-size:10px;color:var(--ink-muted);">${n.kind}${n.capacityM3 ? ' · ' + n.capacityM3 + 'm³' : (n.areaM2 ? ' · ' + n.areaM2 + 'm²' : '')}</div></div>`)
        ].join(''));
    body.appendChild(pItems);

    const p2 = document.createElement('div');
    p2.className = 'panel-section';
    p2.innerHTML = `<div class="panel-title">D8 Convergence &amp; Risk Flags (${rain.collections.length} / ${rain.riskVolumes.length})</div>` +
      rain.collections.map(c => `
        <div class="rain-basin-row">
          <div><strong>${c.id}</strong> · ${escapeHtml(c.kind)} <span style="color:var(--ink-muted);">(${c.z.toFixed(1)}m)</span></div>
          <div style="font-family:var(--mono);font-size:10.5px;">${c.catchmentM2} m² · ${c.peakLs} L/s</div>
        </div>
      `).join('') +
      rain.riskVolumes.map(r => `
        <div class="rain-basin-row">
          <div><strong>${escapeHtml(r.ref)} ${escapeHtml(r.short)}</strong></div>
          <div style="font-family:var(--mono);font-size:10px;color:var(--cut-color);">${escapeHtml(r.reason)} (${r.accAreaM2}m²)</div>
        </div>
      `).join('');
    body.appendChild(p2);

    document.getElementById('btnRainLayerSide').addEventListener('click', () => {
      state.layers.rainwater = !state.layers.rainwater;
      refreshAll({ forceSidebar: true });
    });
    document.getElementById('btnWaterSysSide').addEventListener('click', () => {
      state.layers.waterSystem = state.layers.waterSystem === false;
      refreshAll({ forceSidebar: true });
    });
    document.getElementById('btnGenWaterChain').addEventListener('click', generateWaterChain);
    document.getElementById('btnDrawWaterTool').addEventListener('click', () => setTool('water'));
    const updateRainCfg = (patch) => {
      state.rainConfig = { ...cfg, ...patch };
      refreshAll();
    };
    document.getElementById('inRainInt').addEventListener('change', (e) => updateRainCfg({ intensityMmHr: parseFloat(e.target.value) || 50 }));
    document.getElementById('inRainDur').addEventListener('change', (e) => updateRainCfg({ durationHr: parseFloat(e.target.value) || 1 }));
    document.getElementById('inRainAnnual').addEventListener('change', (e) => updateRainCfg({ annualMm: parseFloat(e.target.value) || 1600 }));
    pItems.querySelectorAll('[data-selww]').forEach(el => {
      el.addEventListener('click', () => selectItem('waterway', el.dataset.selww));
    });
    pItems.querySelectorAll('[data-selwn]').forEach(el => {
      el.addEventListener('click', () => selectItem('waternode', el.dataset.selwn));
    });
  }

  function _buildSectionModeInspectorHtml(plane, pfx = 'sel') {
    const kind = plane.kind || 'straight';
    let detailHtml = '';
    if (kind === 'offset') {
      const breaks = Array.isArray(plane.breaks) ? plane.breaks : [0];
      const offsets = Array.isArray(plane.offsets) ? plane.offsets : [0, 12];
      const segRows = offsets.map((off, i) => `
        <div class="row-between" style="gap:4px;margin-bottom:3px;font-size:10.5px;">
          <span style="min-width:52px;color:var(--ink-muted);">Seg ${i + 1} Off</span>
          <input type="number" class="${pfx}-sec-off" data-oidx="${i}" step="1" value="${Number(off).toFixed(1)}" style="width:62px;padding:2px 4px;font-size:10.5px;" />
          ${i < breaks.length
            ? `<span style="color:var(--ink-muted);font-size:10px;">@s</span>
               <input type="number" class="${pfx}-sec-brk" data-bidx="${i}" step="1" value="${Number(breaks[i]).toFixed(1)}" style="width:56px;padding:2px 4px;font-size:10.5px;" />
               <button type="button" class="btn subtle danger ${pfx}-sec-rmbrk" data-bidx="${i}" style="padding:1px 5px;font-size:10px;" title="Remove jog ${i + 1}">×</button>`
            : '<span style="flex:1;font-size:10px;color:var(--ink-muted);text-align:right;">end</span>'}
        </div>
      `).join('');
      detailHtml = `
        <div class="field" style="border-top:1px solid var(--border);padding-top:6px;">
          <div class="row-between" style="margin-bottom:4px;">
            <label style="margin:0;">Offset Jogs (${breaks.length})</label>
            <button type="button" class="btn" id="${pfx}AddOffsetJog" style="padding:2px 7px;font-size:10px;">+ Add Offset Jog</button>
          </div>
          ${segRows}
        </div>
      `;
    } else if (kind === 'aligned') {
      const pts = Array.isArray(plane.points) ? plane.points : [];
      const info = eng.getPlaneSegments(plane);
      const breakByVert = new Map();
      for (const br of (info.breaks || [])) {
        if (Number.isInteger(br.vertIdx)) breakByVert.set(br.vertIdx, br);
      }
      const ptRows = pts.map((pt, i) => {
        const br = breakByVert.get(i);
        return `
          <div class="row-between" style="gap:4px;margin-bottom:3px;font-size:10.5px;">
            <span style="min-width:24px;font-family:var(--mono);color:var(--ink-muted);">P${i + 1}</span>
            <input type="number" class="${pfx}-sec-px" data-vidx="${i}" step="1" value="${Number(pt.x).toFixed(1)}" style="width:58px;padding:2px 4px;font-size:10.5px;" title="X (m)" />
            <input type="number" class="${pfx}-sec-py" data-vidx="${i}" step="1" value="${Number(pt.y).toFixed(1)}" style="width:58px;padding:2px 4px;font-size:10.5px;" title="Y (m)" />
            <span style="min-width:36px;font-size:9.5px;font-family:var(--mono);color:var(--ink-muted);text-align:right;">${br ? `${Math.round(Math.abs(br.deltaDeg))}°` : ''}</span>
            ${pts.length > 2 ? `<button type="button" class="btn subtle danger ${pfx}-sec-rmv" data-vidx="${i}" style="padding:1px 5px;font-size:10px;" title="Remove vertex P${i + 1}">×</button>` : ''}
          </div>
        `;
      }).join('');
      detailHtml = `
        <div class="field" style="border-top:1px solid var(--border);padding-top:6px;">
          <div class="row-between" style="margin-bottom:4px;">
            <label style="margin:0;">Aligned Vertices (${pts.length})</label>
            <button type="button" class="btn" id="${pfx}AddAlignedVert" style="padding:2px 7px;font-size:10px;">+ Add Bend Vertex</button>
          </div>
          ${ptRows}
        </div>
      `;
    }
    return `
      <div class="field">
        <label>Section Geometry Type</label>
        <div class="segmented" style="display:flex;">
          <button type="button" class="seg-btn ${kind === 'straight' ? 'active' : ''}" data-${pfx}-skind="straight" style="flex:1;">Straight</button>
          <button type="button" class="seg-btn ${kind === 'offset' ? 'active' : ''}" data-${pfx}-skind="offset" style="flex:1;">Offset</button>
          <button type="button" class="seg-btn ${kind === 'aligned' ? 'active' : ''}" data-${pfx}-skind="aligned" style="flex:1;">Aligned</button>
        </div>
      </div>
      ${detailHtml}
    `;
  }

  function _bindSectionModeInspector(root, plane, pfx = 'sel') {
    root.querySelectorAll(`[data-${pfx}-skind]`).forEach(btn => {
      btn.addEventListener('click', () => convertActivePlaneKind(btn.dataset[`${pfx}Skind`]));
    });
    const addJogBtn = root.querySelector(`#${pfx}AddOffsetJog`);
    if (addJogBtn) addJogBtn.addEventListener('click', () => addOffsetJogToActivePlane());
    root.querySelectorAll(`.${pfx}-sec-off`).forEach(inp => {
      inp.addEventListener('change', () => {
        const idx = parseInt(inp.dataset.oidx, 10);
        const cur = Array.isArray(plane.offsets) ? plane.offsets.slice() : [0, 12];
        cur[idx] = Math.round((parseFloat(inp.value) || 0) * 100) / 100;
        pushUndo();
        updateActivePlane({ offsets: cur }, { forceSidebar: true });
      });
    });
    root.querySelectorAll(`.${pfx}-sec-brk`).forEach(inp => {
      inp.addEventListener('change', () => {
        const idx = parseInt(inp.dataset.bidx, 10);
        const brk = Array.isArray(plane.breaks) ? plane.breaks.slice() : [0];
        const curOff = Array.isArray(plane.offsets) ? plane.offsets.slice() : [0, 12];
        const tagged = brk.map((b, k) => ({ b: k === idx ? (parseFloat(inp.value) || 0) : b, idx: k }));
        tagged.sort((a, b) => a.b - b.b);
        const nextBrk = tagged.map(t => Math.round(t.b * 100) / 100);
        pushUndo();
        updateActivePlane({ breaks: nextBrk, offsets: curOff }, { forceSidebar: true });
      });
    });
    root.querySelectorAll(`.${pfx}-sec-rmbrk`).forEach(btn => {
      btn.addEventListener('click', () => removeOffsetJogFromActivePlane(parseInt(btn.dataset.bidx, 10)));
    });
    const addVertBtn = root.querySelector(`#${pfx}AddAlignedVert`);
    if (addVertBtn) addVertBtn.addEventListener('click', () => addAlignedVertexToActivePlane());
    const onVertEdit = (inp, axis) => {
      const idx = parseInt(inp.dataset.vidx, 10);
      const pts = (plane.points || []).map(q => ({ ...q }));
      if (!pts[idx]) return;
      pts[idx][axis] = Math.round((parseFloat(inp.value) || 0) * 100) / 100;
      const sum = pts.reduce((acc, q) => ({ x: acc.x + q.x, y: acc.y + q.y }), { x: 0, y: 0 });
      pushUndo();
      updateActivePlane({
        points: pts,
        cx: Math.round((sum.x / pts.length) * 100) / 100,
        cy: Math.round((sum.y / pts.length) * 100) / 100
      }, { forceSidebar: true });
    };
    root.querySelectorAll(`.${pfx}-sec-px`).forEach(inp => inp.addEventListener('change', () => onVertEdit(inp, 'x')));
    root.querySelectorAll(`.${pfx}-sec-py`).forEach(inp => inp.addEventListener('change', () => onVertEdit(inp, 'y')));
    root.querySelectorAll(`.${pfx}-sec-rmv`).forEach(btn => {
      btn.addEventListener('click', () => removeAlignedVertexFromActivePlane(parseInt(btn.dataset.vidx, 10)));
    });
  }

  function renderSelectedSectionPlane(body, plane) {
    const kind = plane.kind || 'straight';
    const noteTxt = kind === 'offset'
      ? 'Drag diamond segment handles perpendicular to offset, square jog handles along cut, or endpoints to rotate.'
      : (kind === 'aligned'
        ? 'Drag blue bend vertices on Plan, double-click a segment to insert a bend, or drag the line to move.'
        : 'Drag the center handle, endpoints, or dashed line on Plan while selected.');
    body.innerHTML = `
      <div class="panel-section">
        <div class="panel-title">
          <span>Section Plane ${escapeHtml(plane.name)}–${escapeHtml(plane.name)}'</span>
          <span>${kind === 'offset' ? 'Offset' : (kind === 'aligned' ? 'Aligned' : 'Selected')}</span>
        </div>
        ${_buildSectionModeInspectorHtml(plane, 'sel')}
        <label class="kw-check-row">
          <span class="kw-check-left"><input type="checkbox" id="selSecClipEnabled" ${plane.enabled ? 'checked' : ''} /><span>Enable 3D Clipping Plane</span></span>
        </label>
        <div class="field">
          <label>Angle: <span id="selSecAngleVal">${Math.round(plane.angleDeg)}°</span></label>
          <input type="range" id="selSecAngle" min="-180" max="180" step="1" value="${Math.round(plane.angleDeg)}" />
        </div>
        <div class="row-between">
          <button class="btn" id="selSecSlideBack" style="flex:1">Slide -2 m</button>
          <button class="btn" id="selSecSlideFwd" style="flex:1">Slide +2 m</button>
          <button class="btn" id="selSecFlip">Flip</button>
        </div>
        <div class="field-grid">
          <div class="field"><label>Center X (m)</label><input type="number" id="selSecCx" step="1" value="${plane.cx.toFixed(1)}" /></div>
          <div class="field"><label>Center Y (m)</label><input type="number" id="selSecCy" step="1" value="${plane.cy.toFixed(1)}" /></div>
        </div>
        <div class="field">
          <label>Projection Depth (m)</label>
          <input type="number" id="selSecDepth" step="2" min="2" max="80" value="${plane.projDepth || 18}" />
        </div>
        <div class="note-box">${noteTxt} Click Done (or Esc / canvas) to send behind bubbles.</div>
        <button class="btn" id="btnDoneSectionEdit">Done Editing Section</button>
      </div>
    `;
    _bindSectionModeInspector(body, plane, 'sel');
    document.getElementById('selSecClipEnabled').addEventListener('change', (e) => {
      updateActivePlane({ enabled: e.target.checked });
    });
    document.getElementById('selSecAngle').addEventListener('input', (e) => {
      const lbl = document.getElementById('selSecAngleVal');
      if (lbl) lbl.textContent = e.target.value + '°';
      updateActivePlane({ angleDeg: parseFloat(e.target.value) });
    });
    document.getElementById('selSecSlideBack').addEventListener('click', () => {
      const b = eng.getPlaneBasis(plane);
      updateActivePlane({ cx: plane.cx - b.vx * 2, cy: plane.cy - b.vy * 2 });
    });
    document.getElementById('selSecSlideFwd').addEventListener('click', () => {
      const b = eng.getPlaneBasis(plane);
      updateActivePlane({ cx: plane.cx + b.vx * 2, cy: plane.cy + b.vy * 2 });
    });
    document.getElementById('selSecFlip').addEventListener('click', () => {
      updateActivePlane({ flipped: !plane.flipped });
    });
    document.getElementById('selSecCx').addEventListener('change', (e) => {
      updateActivePlane({ cx: parseFloat(e.target.value) || 0 });
    });
    document.getElementById('selSecCy').addEventListener('change', (e) => {
      updateActivePlane({ cy: parseFloat(e.target.value) || 0 });
    });
    document.getElementById('selSecDepth').addEventListener('change', (e) => {
      updateActivePlane({ projDepth: Math.max(2, parseFloat(e.target.value) || 18) });
    });
    document.getElementById('btnDoneSectionEdit').addEventListener('click', clearSelection);
  }

  function renderSelectedTree(body, tree) {
    const treeSwatches = ['#6c8a62', '#587854', '#7a965c', '#859c6a', '#9c8a48', '#a8654c'];
    body.innerHTML = `
      <div class="panel-section">
        <div class="panel-title">
          <span>Placed Tree / Planting</span>
          <span>Z ${tree.z.toFixed(1)} m</span>
        </div>
        <div class="field">
          <label>Name</label>
          <input type="text" id="inTreeName" value="${escapeHtml(tree.name)}" />
        </div>
        <div class="field-grid">
          <div class="field">
            <label>Species / Form</label>
            <select id="selEditTreeKind">
              <option value="canopy" ${tree.kind === 'canopy' ? 'selected' : ''}>Canopy Tree</option>
              <option value="conifer" ${tree.kind === 'conifer' ? 'selected' : ''}>Conifer</option>
              <option value="palm" ${tree.kind === 'palm' ? 'selected' : ''}>Palm / Fern</option>
              <option value="shrub" ${tree.kind === 'shrub' ? 'selected' : ''}>Shrub Cluster</option>
            </select>
          </div>
          <div class="field">
            <label>Canopy Radius (m)</label>
            <input type="number" id="inTreeR" step="0.2" min="0.5" max="12" value="${tree.radius.toFixed(1)}" />
          </div>
          <div class="field">
            <label>Height (m)</label>
            <input type="number" id="inTreeH" step="0.5" min="0.8" max="28" value="${tree.height.toFixed(1)}" />
          </div>
          <div class="field">
            <label>Foliage Color</label>
            <input type="color" id="inTreeCol" value="${tree.color || '#6c8a62'}" style="width:100%;height:26px;" />
          </div>
        </div>
        <div class="swatch-row">${treeSwatches.map(c => `<button type="button" class="swatch-btn ${tree.color === c ? 'active' : ''}" data-tcol="${c}" style="background:${c};"></button>`).join('')}</div>
        <div class="row-between" style="margin-top:6px;">
          <button type="button" class="btn" id="btnTreeDone" style="flex:1">Done</button>
          <button type="button" class="btn danger" id="btnTreeDel">Delete Tree</button>
        </div>
      </div>
    `;
    document.getElementById('inTreeName').addEventListener('change', (e) => updatePlacedTree(tree.id, { name: e.target.value }, { forceSidebar: true }));
    document.getElementById('selEditTreeKind').addEventListener('change', (e) => updatePlacedTree(tree.id, { kind: e.target.value }, { forceSidebar: true }));
    document.getElementById('inTreeR').addEventListener('change', (e) => updatePlacedTree(tree.id, { radius: parseFloat(e.target.value) || 3.4 }, { forceSidebar: true }));
    document.getElementById('inTreeH').addEventListener('change', (e) => updatePlacedTree(tree.id, { height: parseFloat(e.target.value) || 8.5 }, { forceSidebar: true }));
    document.getElementById('inTreeCol').addEventListener('change', (e) => updatePlacedTree(tree.id, { color: e.target.value }, { forceSidebar: true }));
    body.querySelectorAll('[data-tcol]').forEach(b => b.addEventListener('click', () => updatePlacedTree(tree.id, { color: b.dataset.tcol }, { forceSidebar: true })));
    document.getElementById('btnTreeDone').addEventListener('click', clearSelection);
    document.getElementById('btnTreeDel').addEventListener('click', () => deletePlacedTree(tree.id));
  }

  function renderSelectedSlab(body, slab) {
    const stats = siteTools.getPolygonStats(slab.pts);
    const slabCols = ['#c4bcb0', '#b5aa99', '#9e978b', '#8c8070', '#a89f91', '#d6cfc2'];
    const p = document.createElement('div');
    p.className = 'panel-section';
    p.innerHTML = `
      <div class="panel-title">
        <span>Cantilever / Lifted Slab</span>
        <span>${stats.padArea.toFixed(0)} m²${slab.groupId ? ' · ' + slab.groupId : ''}</span>
      </div>
      <div class="field">
        <label>Name</label>
        <input type="text" id="inSlabName" value="${escapeHtml(slab.name)}" />
      </div>
      <div class="field">
        <label>Support Structure</label>
        <div class="segmented" style="display:flex;">
          <button type="button" class="seg-btn ${slab.supportMode === 'cantilever' ? 'active' : ''}" data-slmode="cantilever" style="flex:1;">Cantilever</button>
          <button type="button" class="seg-btn ${slab.supportMode === 'columns' ? 'active' : ''}" data-slmode="columns" style="flex:1;">Columns</button>
          <button type="button" class="seg-btn ${slab.supportMode === 'wall-core' ? 'active' : ''}" data-slmode="wall-core" style="flex:1;">Wall Core</button>
        </div>
      </div>
      <div class="field">
        <label>Deck Top Elevation (m MSL)</label>
        <input type="range" id="rngSlabZ" min="${(stats.minOrigZ - 2).toFixed(1)}" max="${(stats.maxOrigZ + 10).toFixed(1)}" step="0.1" value="${slab.zTop.toFixed(2)}" />
        <div class="row-between" style="margin-top:3px;">
          <input type="number" id="inSlabZ" step="0.1" value="${slab.zTop.toFixed(2)}" style="width:74px;" />
          <button type="button" class="btn subtle" id="btnSlabZDn">-0.5</button>
          <button type="button" class="btn subtle" id="btnSlabZTop">Uphill</button>
          <button type="button" class="btn subtle" id="btnSlabZUp">+0.5</button>
        </div>
      </div>
      <div class="field-grid">
        <div class="field">
          <label>Thickness (m)</label>
          <input type="number" id="inSlabThick" step="0.05" min="0.15" max="1.5" value="${slab.thickness.toFixed(2)}" />
        </div>
        <div class="field">
          <label>Rotation (°)</label>
          <input type="number" id="inSlabRot" step="5" min="-180" max="180" value="${Math.round(slab.rotDeg || 0)}" />
        </div>
      </div>
      <label class="kw-check-row" style="border:1px solid var(--border);border-radius:4px;padding:3px 6px;background:var(--surface);">
        <span class="kw-check-left">
          <input type="checkbox" id="chkSlabRailing" ${slab.railing !== false ? 'checked' : ''} />
          <span>Perimeter Guardrail on Exposed Edges</span>
        </span>
      </label>
      <div class="field">
        <label>Deck Color</label>
        <div class="row-between">
          <div class="swatch-row">
            ${slabCols.map(c => `<button type="button" class="swatch-btn ${slab.color.toLowerCase() === c ? 'active' : ''}" data-slcol="${c}" style="background:${c};"></button>`).join('')}
          </div>
          <input type="color" id="inSlabCol" value="${slab.color}" class="layer-color-swatch" />
        </div>
      </div>
      <div class="note-box">Masses (soil or lifted on posts), ramps, stairs, canopies &amp; trees placed on this slab automatically snap &amp; rest cleanly on Z=${slab.zTop.toFixed(2)} m without soil fill below.</div>
      <div class="row-between">
        <button class="btn" id="btnSlabDone" style="flex:1">Done</button>
        <button class="btn danger" id="btnSlabDel">Delete</button>
      </div>
    `;
    body.appendChild(p);
    document.getElementById('inSlabName').addEventListener('change', (e) => updateSlab(slab.id, { name: e.target.value }, { forceSidebar: true }));
    body.querySelectorAll('[data-slmode]').forEach(b => b.addEventListener('click', () => updateSlab(slab.id, { supportMode: b.dataset.slmode }, { forceSidebar: true })));
    let slUndo = false;
    document.getElementById('rngSlabZ').addEventListener('input', (e) => {
      if (!slUndo) { pushUndo(); slUndo = true; }
      const v = parseFloat(e.target.value) || slab.zTop;
      document.getElementById('inSlabZ').value = v.toFixed(2);
      updateSlab(slab.id, { zTop: v }, { silentUndo: true });
    });
    document.getElementById('rngSlabZ').addEventListener('change', () => { slUndo = false; refreshAll({ forceSidebar: true }); });
    document.getElementById('inSlabZ').addEventListener('change', (e) => updateSlab(slab.id, { zTop: parseFloat(e.target.value) || slab.zTop }, { forceSidebar: true }));
    document.getElementById('btnSlabZDn').addEventListener('click', () => updateSlab(slab.id, { zTop: Math.round((slab.zTop - 0.5) * 100) / 100 }, { forceSidebar: true }));
    document.getElementById('btnSlabZTop').addEventListener('click', () => updateSlab(slab.id, { zTop: Math.round((stats.maxOrigZ + 0.35) * 100) / 100 }, { forceSidebar: true }));
    document.getElementById('btnSlabZUp').addEventListener('click', () => updateSlab(slab.id, { zTop: Math.round((slab.zTop + 0.5) * 100) / 100 }, { forceSidebar: true }));
    document.getElementById('inSlabThick').addEventListener('change', (e) => updateSlab(slab.id, { thickness: parseFloat(e.target.value) || 0.35 }, { forceSidebar: true }));
    document.getElementById('inSlabRot').addEventListener('change', (e) => {
      const targetDeg = parseFloat(e.target.value) || 0;
      const dRad = ((targetDeg - (slab.rotDeg || 0)) * Math.PI) / 180;
      const c = Math.cos(dRad), s = Math.sin(dRad);
      const pts = slab.pts.map(pt => ({ x: stats.cx + (pt.x - stats.cx) * c - (pt.y - stats.cy) * s, y: stats.cy + (pt.x - stats.cx) * s + (pt.y - stats.cy) * c }));
      updateSlab(slab.id, { pts, rotDeg: targetDeg }, { forceSidebar: true });
    });
    document.getElementById('chkSlabRailing').addEventListener('change', (e) => updateSlab(slab.id, { railing: e.target.checked }, { forceSidebar: true }));
    document.getElementById('inSlabCol').addEventListener('change', (e) => updateSlab(slab.id, { color: e.target.value }, { forceSidebar: true }));
    body.querySelectorAll('[data-slcol]').forEach(b => b.addEventListener('click', () => updateSlab(slab.id, { color: b.dataset.slcol }, { forceSidebar: true })));
    document.getElementById('btnSlabDone').addEventListener('click', clearSelection);
    document.getElementById('btnSlabDel').addEventListener('click', () => deleteSlab(slab.id));
  }

  function renderSelectedCanopy(body, canopy) {
    const stats = siteTools.getPolygonStats(canopy.pts);
    const info = siteTools.computeCanopyElevation(canopy);
    const cnCols = ['#9b8266', '#b89f7d', '#73685c', '#5e7060', '#a86b4c', '#d4cdc0'];
    const p = document.createElement('div');
    p.className = 'panel-section';
    p.innerHTML = `
      <div class="panel-title">
        <span>Semi-Open Shade Canopy</span>
        <span>${stats.padArea.toFixed(0)} m²${canopy.groupId ? ' · ' + canopy.groupId : ''}</span>
      </div>
      <div class="field">
        <label>Name</label>
        <input type="text" id="inCanopyName" value="${escapeHtml(canopy.name)}" />
      </div>
      <div class="field">
        <label>Canopy Style</label>
        <div class="segmented" style="display:flex;">
          <button type="button" class="seg-btn ${canopy.style === 'louvre' ? 'active' : ''}" data-cnstyle="louvre" style="flex:1;">Louvre</button>
          <button type="button" class="seg-btn ${canopy.style === 'pergola' ? 'active' : ''}" data-cnstyle="pergola" style="flex:1;">Pergola</button>
          <button type="button" class="seg-btn ${canopy.style === 'solid' ? 'active' : ''}" data-cnstyle="solid" style="flex:1;">Solid Roof</button>
        </div>
      </div>
      <div class="field">
        <label>Roof Form</label>
        <div class="segmented" style="display:flex;">
          <button type="button" class="seg-btn ${canopy.roofType === 'flat' ? 'active' : ''}" data-cnroof="flat" style="flex:1;">Flat</button>
          <button type="button" class="seg-btn ${canopy.roofType === 'skillion' ? 'active' : ''}" data-cnroof="skillion" style="flex:1;">Skillion</button>
          <button type="button" class="seg-btn ${canopy.roofType === 'gable' ? 'active' : ''}" data-cnroof="gable" style="flex:1;">Gable</button>
        </div>
      </div>
      ${canopy.roofType === 'skillion' ? `
      <div class="field">
        <label>Slope Down</label>
        <div class="segmented" style="display:flex;">
          ${[[0, 'Back'], [90, 'Right'], [180, 'Front'], [270, 'Left']].map(([dVal, lbl]) =>
            `<button type="button" class="seg-btn ${((Math.round((canopy.dirDeg || 0) / 90) * 90) % 360 + 360) % 360 === dVal ? 'active' : ''}" data-cndir="${dVal}" style="flex:1;">${lbl}</button>`
          ).join('')}
        </div>
      </div>
      ` : (canopy.roofType === 'gable' ? `
      <div class="field">
        <label>Ridge Direction</label>
        <div class="segmented" style="display:flex;">
          <button type="button" class="seg-btn ${((Math.round((canopy.dirDeg || 0) / 90) * 90) % 180 === 0) ? 'active' : ''}" data-cndir="0" style="flex:1;">Along W</button>
          <button type="button" class="seg-btn ${((Math.round((canopy.dirDeg || 0) / 90) * 90) % 180 !== 0) ? 'active' : ''}" data-cndir="90" style="flex:1;">Along D</button>
        </div>
      </div>
      ` : '')}
      <div class="field-grid">
        <div class="field">
          <label>Clear Height (m)</label>
          <input type="number" id="inCnClearH" step="0.2" min="1.8" max="10" value="${(canopy.clearHeight || 3.2).toFixed(1)}" />
        </div>
        <div class="field">
          <label>Pitch (°)</label>
          <input type="number" id="inCnPitch" step="1" min="0" max="35" value="${Math.round(canopy.pitchDeg || 0)}" />
        </div>
        <div class="field">
          <label>Eave Z (m MSL)</label>
          <input type="number" id="inCnZEave" step="0.1" value="${info.zEave.toFixed(2)}" ${canopy.autoHeight ? 'disabled' : ''} />
        </div>
        <div class="field">
          <label>Rotation (°)</label>
          <input type="number" id="inCnRot" step="5" min="-180" max="180" value="${Math.round(canopy.rotDeg || 0)}" />
        </div>
      </div>
      <label class="kw-check-row" style="border:1px solid var(--border);border-radius:4px;padding:3px 6px;background:var(--surface);">
        <span class="kw-check-left">
          <input type="checkbox" id="chkCnAutoH" ${canopy.autoHeight !== false ? 'checked' : ''} />
          <span>Auto Clear Height Above Slope / Pad / Slab</span>
        </span>
      </label>
      <label class="kw-check-row" style="border:1px solid var(--border);border-radius:4px;padding:3px 6px;background:var(--surface);">
        <span class="kw-check-left">
          <input type="checkbox" id="chkCnPosts" ${canopy.hasPosts !== false ? 'checked' : ''} />
          <span>Structural Support Posts to Ground/Slab</span>
        </span>
      </label>
      <div class="field">
        <label>Canopy Color</label>
        <div class="row-between">
          <div class="swatch-row">
            ${cnCols.map(c => `<button type="button" class="swatch-btn ${canopy.color.toLowerCase() === c ? 'active' : ''}" data-cncol="${c}" style="background:${c};"></button>`).join('')}
          </div>
          <input type="color" id="inCnCol" value="${canopy.color}" class="layer-color-swatch" />
        </div>
      </div>
      <div class="row-between">
        <button class="btn" id="btnCnDone" style="flex:1">Done</button>
        <button class="btn danger" id="btnCnDel">Delete</button>
      </div>
    `;
    body.appendChild(p);
    document.getElementById('inCanopyName').addEventListener('change', (e) => updateCanopy(canopy.id, { name: e.target.value }, { forceSidebar: true }));
    body.querySelectorAll('[data-cnstyle]').forEach(b => b.addEventListener('click', () => updateCanopy(canopy.id, { style: b.dataset.cnstyle }, { forceSidebar: true })));
    body.querySelectorAll('[data-cnroof]').forEach(b => b.addEventListener('click', () => updateCanopy(canopy.id, { roofType: b.dataset.cnroof }, { forceSidebar: true })));
    body.querySelectorAll('[data-cndir]').forEach(b => b.addEventListener('click', () => updateCanopy(canopy.id, { dirDeg: parseInt(b.dataset.cndir, 10) || 0 }, { forceSidebar: true })));
    document.getElementById('inCnClearH').addEventListener('change', (e) => updateCanopy(canopy.id, { clearHeight: parseFloat(e.target.value) || 3.2 }, { forceSidebar: true }));
    document.getElementById('inCnPitch').addEventListener('change', (e) => updateCanopy(canopy.id, { pitchDeg: parseFloat(e.target.value) || 0 }, { forceSidebar: true }));
    document.getElementById('inCnZEave').addEventListener('change', (e) => updateCanopy(canopy.id, { autoHeight: false, zEave: parseFloat(e.target.value) || info.zEave }, { forceSidebar: true }));
    document.getElementById('chkCnAutoH').addEventListener('change', (e) => updateCanopy(canopy.id, { autoHeight: e.target.checked, zEave: info.zEave }, { forceSidebar: true }));
    document.getElementById('chkCnPosts').addEventListener('change', (e) => updateCanopy(canopy.id, { hasPosts: e.target.checked }, { forceSidebar: true }));
    document.getElementById('inCnRot').addEventListener('change', (e) => {
      const targetDeg = parseFloat(e.target.value) || 0;
      const dRad = ((targetDeg - (canopy.rotDeg || 0)) * Math.PI) / 180;
      const c = Math.cos(dRad), s = Math.sin(dRad);
      const pts = canopy.pts.map(pt => ({ x: stats.cx + (pt.x - stats.cx) * c - (pt.y - stats.cy) * s, y: stats.cy + (pt.x - stats.cx) * s + (pt.y - stats.cy) * c }));
      updateCanopy(canopy.id, { pts, rotDeg: targetDeg }, { forceSidebar: true });
    });
    document.getElementById('inCnCol').addEventListener('change', (e) => updateCanopy(canopy.id, { color: e.target.value }, { forceSidebar: true }));
    body.querySelectorAll('[data-cncol]').forEach(b => b.addEventListener('click', () => updateCanopy(canopy.id, { color: b.dataset.cncol }, { forceSidebar: true })));
    document.getElementById('btnCnDone').addEventListener('click', clearSelection);
    document.getElementById('btnCnDel').addEventListener('click', () => deleteCanopy(canopy.id));
  }

  function renderSelectionFilterPanel(body) {
    const ms = state.multiSelected || emptyMultiSelected();
    const defs = [
      ['volumes', 'Masses / Spaces'],
      ['terrain', 'Grading Pads'],
      ['slab', 'Cantilever Slabs'],
      ['canopy', 'Shade Canopies'],
      ['circulation', 'Ramps & Stairs'],
      ['tree', 'Placed Trees'],
      ['waterway', 'Waterways / Swales'],
      ['waternode', 'Water Nodes'],
      ['annotation', 'Annotations'],
      ['dim', 'Dimensions']
    ];
    const nonEmpty = defs.filter(([k]) => Array.isArray(ms[k]) && ms[k].length > 0);
    const total = nonEmpty.reduce((s, [k]) => s + ms[k].length, 0);
    if (total === 0) return false;
    if (total <= 1 && nonEmpty.length <= 1 && ms.volumes.length <= 1) return false;

    const archSel = _getSelectedArchItems();
    const archCount = archSel.volumes.length + archSel.terrain.length + archSel.circulation.length + archSel.slab.length + archSel.canopy.length;
    const gids = [...new Set([...archSel.volumes, ...archSel.terrain, ...archSel.circulation, ...archSel.slab, ...archSel.canopy].map(x => x.groupId).filter(Boolean))];

    const p = document.createElement('div');
    p.className = 'panel-section sel-filter-panel';
    p.innerHTML = `
      <div class="panel-title">
        <span>Selection Filter (Revit-style)</span>
        <span>${total} selected${gids.length === 1 ? ' · ' + gids[0] : ''}</span>
      </div>
      <div style="display:flex;flex-direction:column;gap:2px;">
        ${nonEmpty.map(([k, lbl]) => `
          <label class="sel-filter-row">
            <span class="kw-check-left">
              <input type="checkbox" class="chk-sel-filter" data-fkind="${k}" checked />
              <span>${lbl}</span>
            </span>
            <span class="kw-count">${ms[k].length}</span>
          </label>
        `).join('')}
      </div>
      ${archCount >= 2 ? `
        <div style="margin-top:4px;padding-top:5px;border-top:1px solid var(--border);display:flex;flex-direction:column;gap:4px;">
          <div class="row-between">
            <button type="button" class="btn" id="btnFilterGroup" style="flex:1;">Group Assembly</button>
            <button type="button" class="btn subtle" id="btnFilterUngroup" style="flex:1;">Ungroup</button>
          </div>
          <div class="row-between">
            <button type="button" class="btn subtle" id="btnFilterRotL" style="flex:1;">Rotate -15°</button>
            <button type="button" class="btn subtle" id="btnFilterRotR" style="flex:1;">Rotate +15°</button>
          </div>
        </div>
      ` : ''}
      <div class="bar-group" style="justify-content:space-between;margin-top:4px;">
        <button type="button" class="btn subtle" id="btnFilterCheckAll">All</button>
        <button type="button" class="btn subtle" id="btnFilterCheckNone">None</button>
        <button type="button" class="btn" id="btnApplySelFilter">Apply Filter</button>
        <button type="button" class="btn danger" id="btnDelMultiSel">Delete (${total})</button>
      </div>
    `;
    body.appendChild(p);
    const btnFG = p.querySelector('#btnFilterGroup');
    if (btnFG) btnFG.addEventListener('click', groupSelected);
    const btnFU = p.querySelector('#btnFilterUngroup');
    if (btnFU) btnFU.addEventListener('click', ungroupSelected);
    const btnFRL = p.querySelector('#btnFilterRotL');
    if (btnFRL) btnFRL.addEventListener('click', () => rotateSelectedGroup(-15));
    const btnFRR = p.querySelector('#btnFilterRotR');
    if (btnFRR) btnFRR.addEventListener('click', () => rotateSelectedGroup(15));
    p.querySelector('#btnFilterCheckAll').addEventListener('click', () => {
      p.querySelectorAll('.chk-sel-filter').forEach(cb => { cb.checked = true; });
    });
    p.querySelector('#btnFilterCheckNone').addEventListener('click', () => {
      p.querySelectorAll('.chk-sel-filter').forEach(cb => { cb.checked = false; });
    });
    p.querySelector('#btnApplySelFilter').addEventListener('click', () => {
      const keep = [...p.querySelectorAll('.chk-sel-filter:checked')].map(cb => cb.dataset.fkind);
      filterMultiSelection(keep);
    });
    p.querySelector('#btnDelMultiSel').addEventListener('click', deleteMultiSelection);
    return true;
  }

  function renderSelectedRefImage(body, im) {
    const p = document.createElement('div');
    p.className = 'panel-section';
    const opPct = Math.round((Number(im.opacity) || 0) * 100);
    p.innerHTML = `
      <div class="panel-title">
        <span>Case-Study Image (${im.view === 'section' ? 'Section' : 'Plan'})</span>
        <span>${im.widthM.toFixed(1)}×${im.heightM.toFixed(1)}m</span>
      </div>
      <div class="field">
        <label>Name</label>
        <input type="text" id="inSbImgName" value="${escapeHtml(im.name || 'Image')}" />
      </div>
      <div class="field">
        <div class="row-between">
          <label>Opacity / Transparency</label>
          <span id="lblSbImgOp" style="font-size:10.5px;font-family:var(--mono);color:var(--ink-muted);">${opPct}%</span>
        </div>
        <input type="range" id="rngSbImgOp" min="0" max="1" step="0.05" value="${Number(im.opacity).toFixed(2)}" />
      </div>
      <div class="field-grid">
        <div class="field">
          <label>Width (m)</label>
          <input type="number" id="inSbImgW" step="0.5" min="0.5" max="800" value="${im.widthM.toFixed(1)}" />
        </div>
        ${im.view === 'plan' ? `
          <div class="field">
            <label>Rotation (°)</label>
            <input type="number" id="inSbImgRot" step="1" min="-180" max="180" value="${Math.round(im.rotDeg || 0)}" />
          </div>` : `
          <div class="field">
            <label>Height (m)</label>
            <input type="text" disabled value="${im.heightM.toFixed(1)} m" />
          </div>`}
      </div>
      <div class="row-between">
        <button type="button" class="btn ${im.front ? 'active' : 'subtle'}" id="btnSbImgFront" style="flex:1">Bring Front</button>
        <button type="button" class="btn ${!im.front ? 'active' : 'subtle'}" id="btnSbImgBack" style="flex:1">Send Back</button>
      </div>
      <div class="row-between">
        <button type="button" class="btn" id="btnSbImgCal" style="flex:1">Manual 2-Pt Scale</button>
        <button type="button" class="btn" id="btnSbImgAuto" style="flex:1">Auto Scale</button>
      </div>
      <div class="row-between">
        <button type="button" class="btn subtle" id="btnSbImgVis" style="flex:1">${im.visible ? 'Hide' : 'Show'}</button>
        <button type="button" class="btn subtle" id="btnSbImgLock" style="flex:1">${im.locked ? 'Unlock' : 'Lock'}</button>
        <button type="button" class="btn danger" id="btnSbImgDel">Delete</button>
      </div>
    `;
    body.appendChild(p);
    p.querySelector('#inSbImgName').addEventListener('change', (e) => updateRefImage(im.id, { name: e.target.value }, { forceSidebar: true }));
    p.querySelector('#rngSbImgOp').addEventListener('input', (e) => {
      const v = parseFloat(e.target.value);
      const lbl = p.querySelector('#lblSbImgOp');
      if (lbl) lbl.textContent = `${Math.round(v * 100)}%`;
      updateRefImage(im.id, { opacity: v }, { silentUndo: true });
    });
    p.querySelector('#inSbImgW').addEventListener('change', (e) => {
      const v = parseFloat(e.target.value);
      if (Number.isFinite(v) && v >= 0.5) updateRefImage(im.id, { widthM: v, scaleNote: `Manual (${v.toFixed(1)}m)` }, { forceSidebar: true });
    });
    const rotIn = p.querySelector('#inSbImgRot');
    if (rotIn) rotIn.addEventListener('change', (e) => updateRefImage(im.id, { rotDeg: parseFloat(e.target.value) || 0 }, { forceSidebar: true }));
    p.querySelector('#btnSbImgFront').addEventListener('click', () => bringRefImageFront(im.id));
    p.querySelector('#btnSbImgBack').addEventListener('click', () => sendRefImageBack(im.id));
    p.querySelector('#btnSbImgCal').addEventListener('click', () => startCalibrateRefImage(im.id));
    p.querySelector('#btnSbImgAuto').addEventListener('click', () => autoScaleRefImage(im.id, 'auto'));
    p.querySelector('#btnSbImgVis').addEventListener('click', () => updateRefImage(im.id, { visible: !im.visible }, { forceSidebar: true }));
    p.querySelector('#btnSbImgLock').addEventListener('click', () => updateRefImage(im.id, { locked: !im.locked }, { forceSidebar: true }));
    p.querySelector('#btnSbImgDel').addEventListener('click', () => deleteRefImage(im.id));
  }

  function renderSameTypeBatchOverridePanel(body) {
    const ms = state.multiSelected || emptyMultiSelected();
    const nonEmptyKeys = Object.keys(ms).filter(k => Array.isArray(ms[k]) && ms[k].length > 0);
    if (nonEmptyKeys.length !== 1) return false;
    const onlyKey = nonEmptyKeys[0];
    const ids = ms[onlyKey];
    if (!ids || ids.length < 2 || onlyKey === 'volumes') return false;

    const p = document.createElement('div');
    p.className = 'panel-section';

    if (onlyKey === 'annotation') {
      const items = ids.map(id => (state.annotations || []).find(a => a.id === id)).filter(Boolean);
      if (items.length < 2) return false;
      const texts = items.filter(a => a.type === 'text');
      const lines = items.filter(a => a.type === 'line');
      const titleLbl = texts.length === items.length
        ? `Batch Override · ${items.length} Texts`
        : (lines.length === items.length ? `Batch Override · ${items.length} Lines` : `Batch Override · ${items.length} Annotations`);
      const swatches = prog.ANNOTATION_SWATCHES.map(c => {
        const bg = c === 'ink' ? 'var(--ink)' : c;
        return `<button type="button" class="swatch-btn" data-banncol="${c}" style="background:${bg};" title="${c}"></button>`;
      }).join('');
      const caps = [['none', 'None'], ['arrow', 'Arrow'], ['open-arrow', 'Open Arrow'], ['dot', 'Dot'], ['tick', 'Tick / Slash']];
      const capOpts = caps.map(([k, lbl]) => `<option value="${k}">${lbl}</option>`).join('');

      p.innerHTML = `
        <div class="panel-title"><span>${titleLbl}</span><span>Override All</span></div>
        <div class="field">
          <label>Color (Apply to All)</label>
          <div class="swatch-row">${swatches}</div>
        </div>
        ${texts.length > 0 ? `
          <div class="field-grid">
            <div class="field">
              <label>Text Size (px)</label>
              <select id="selBatchTxtFs">
                <option value="">Set Size…</option>
                ${[10, 12, 14, 16, 20].map(sz => `<option value="${sz}">${sz} px</option>`).join('')}
              </select>
            </div>
            <div class="field">
              <label>Box Frame</label>
              <div class="row-between" style="gap:3px;">
                <button type="button" class="btn subtle" id="btnBatchTxtBoxOn" style="flex:1;">Box On</button>
                <button type="button" class="btn subtle" id="btnBatchTxtBoxOff" style="flex:1;">Off</button>
              </div>
            </div>
          </div>` : ''}
        ${lines.length > 0 ? `
          <div class="field-grid">
            <div class="field">
              <label>Start Cap</label>
              <select id="selBatchLineS"><option value="">Keep…</option>${capOpts}</select>
            </div>
            <div class="field">
              <label>End Cap</label>
              <select id="selBatchLineE"><option value="">Keep…</option>${capOpts}</select>
            </div>
            <div class="field">
              <label>Stroke Width</label>
              <select id="selBatchLineW">
                <option value="">Keep…</option>
                ${[1, 1.5, 2.2, 3, 4].map(w => `<option value="${w}">${w} px</option>`).join('')}
              </select>
            </div>
            <div class="field">
              <label>Line Style</label>
              <div class="row-between" style="gap:3px;">
                <button type="button" class="btn subtle" id="btnBatchLineSolid" style="flex:1;">Solid</button>
                <button type="button" class="btn subtle" id="btnBatchLineDash" style="flex:1;">Dash</button>
              </div>
            </div>
          </div>` : ''}
      `;
      body.appendChild(p);
      p.querySelectorAll('[data-banncol]').forEach(btn => {
        btn.addEventListener('click', () => updateAnnotationsBatch(ids, { color: btn.dataset.banncol }, { forceSidebar: true }));
      });
      const selFs = p.querySelector('#selBatchTxtFs');
      if (selFs) selFs.addEventListener('change', (e) => {
        const v = parseInt(e.target.value, 10);
        if (v) updateAnnotationsBatch(texts.map(x => x.id), { fontSize: v }, { forceSidebar: true });
      });
      const bOn = p.querySelector('#btnBatchTxtBoxOn');
      if (bOn) bOn.addEventListener('click', () => updateAnnotationsBatch(texts.map(x => x.id), { boxed: true }, { forceSidebar: true }));
      const bOff = p.querySelector('#btnBatchTxtBoxOff');
      if (bOff) bOff.addEventListener('click', () => updateAnnotationsBatch(texts.map(x => x.id), { boxed: false }, { forceSidebar: true }));
      const selLS = p.querySelector('#selBatchLineS');
      if (selLS) selLS.addEventListener('change', (e) => { if (e.target.value) updateAnnotationsBatch(lines.map(x => x.id), { startCap: e.target.value }, { forceSidebar: true }); });
      const selLE = p.querySelector('#selBatchLineE');
      if (selLE) selLE.addEventListener('change', (e) => { if (e.target.value) updateAnnotationsBatch(lines.map(x => x.id), { endCap: e.target.value }, { forceSidebar: true }); });
      const selLW = p.querySelector('#selBatchLineW');
      if (selLW) selLW.addEventListener('change', (e) => { const v = parseFloat(e.target.value); if (v) updateAnnotationsBatch(lines.map(x => x.id), { strokeWidth: v }, { forceSidebar: true }); });
      const bSol = p.querySelector('#btnBatchLineSolid');
      if (bSol) bSol.addEventListener('click', () => updateAnnotationsBatch(lines.map(x => x.id), { dashed: false }, { forceSidebar: true }));
      const bDsh = p.querySelector('#btnBatchLineDash');
      if (bDsh) bDsh.addEventListener('click', () => updateAnnotationsBatch(lines.map(x => x.id), { dashed: true }, { forceSidebar: true }));
      return true;
    }

    if (onlyKey === 'dim') {
      const swatches = prog.ANNOTATION_SWATCHES.map(c => {
        const bg = c === 'ink' ? 'var(--ink)' : c;
        return `<button type="button" class="swatch-btn" data-bdimcol="${c}" style="background:${bg};" title="${c}"></button>`;
      }).join('');
      p.innerHTML = `
        <div class="panel-title"><span>Batch Override · ${ids.length} Dimensions</span><span>Style All</span></div>
        <div class="field-grid">
          <div class="field">
            <label>End Ticks</label>
            <select id="selBatchDimTick">
              <option value="">Keep…</option>
              <option value="slash">Arch Slash (/)</option>
              <option value="arrow">Arrowhead (◄►)</option>
              <option value="dot">Dot (●)</option>
              <option value="pipe">Pipe Tick (|)</option>
            </select>
          </div>
          <div class="field">
            <label>Line Style</label>
            <select id="selBatchDimLs">
              <option value="">Keep…</option>
              <option value="solid">Solid</option>
              <option value="dashed">Dashed</option>
            </select>
          </div>
          <div class="field">
            <label>Text Position</label>
            <select id="selBatchDimPos">
              <option value="">Keep…</option>
              <option value="above">Above (Parallel)</option>
              <option value="center">Centered (Parallel)</option>
            </select>
          </div>
          <div class="field">
            <label>Text Size (px)</label>
            <select id="selBatchDimFs">
              <option value="">Keep…</option>
              ${[9, 10, 11, 12, 14, 16].map(sz => `<option value="${sz}">${sz} px</option>`).join('')}
            </select>
          </div>
        </div>
        <div class="field">
          <label>Color (Apply to All)</label>
          <div class="swatch-row">${swatches}</div>
        </div>
      `;
      body.appendChild(p);
      p.querySelector('#selBatchDimTick').addEventListener('change', (e) => { if (e.target.value) updateDimensionsBatch(ids, { style: { tick: e.target.value } }, { forceSidebar: true }); });
      p.querySelector('#selBatchDimLs').addEventListener('change', (e) => { if (e.target.value) updateDimensionsBatch(ids, { style: { lineStyle: e.target.value } }, { forceSidebar: true }); });
      p.querySelector('#selBatchDimPos').addEventListener('change', (e) => { if (e.target.value) updateDimensionsBatch(ids, { style: { textPos: e.target.value } }, { forceSidebar: true }); });
      p.querySelector('#selBatchDimFs').addEventListener('change', (e) => { const v = parseInt(e.target.value, 10); if (v) updateDimensionsBatch(ids, { style: { fontSize: v } }, { forceSidebar: true }); });
      p.querySelectorAll('[data-bdimcol]').forEach(btn => btn.addEventListener('click', () => updateDimensionsBatch(ids, { style: { color: btn.dataset.bdimcol } }, { forceSidebar: true })));
      return true;
    }

    if (onlyKey === 'terrain') {
      const mods = ids.map(id => (state.terrainMods || []).find(m => m.id === id)).filter(Boolean);
      const avgZ = mods.reduce((s, m) => s + (m.targetZ || 1975), 0) / Math.max(1, mods.length);
      p.innerHTML = `
        <div class="panel-title"><span>Batch Override · ${mods.length} Pads</span><span>Override All</span></div>
        <div class="field">
          <label>Target Elevation for All (m MSL)</label>
          <div class="row-between">
            <input type="number" id="inBatchPadZ" step="0.2" value="${avgZ.toFixed(1)}" style="flex:1;" />
            <button type="button" class="btn" id="btnBatchPadZ">Apply</button>
          </div>
        </div>
        <div class="field">
          <label>Retaining Walls</label>
          <div class="row-between" style="gap:4px;">
            <button type="button" class="btn subtle" id="btnBatchPadWallOn" style="flex:1;">Walls ON</button>
            <button type="button" class="btn subtle" id="btnBatchPadWallOff" style="flex:1;">Walls OFF</button>
          </div>
        </div>
        <div class="field">
          <label>Wall Placement</label>
          <div class="segmented" style="display:flex;">
            <button type="button" class="seg-btn" data-bpadalign="inward" style="flex:1;">Inward</button>
            <button type="button" class="seg-btn" data-bpadalign="center" style="flex:1;">Center</button>
            <button type="button" class="seg-btn" data-bpadalign="outward" style="flex:1;">Outward</button>
          </div>
        </div>
        <div class="field-grid">
          <div class="field">
            <label>Parapet Lip (m)</label>
            <div class="row-between"><input type="number" id="inBatchPadPar" step="0.05" min="0" max="2.5" value="0.00" style="flex:1;" /><button type="button" class="btn" id="btnBatchPadPar">Set</button></div>
          </div>
          <div class="field">
            <label>Plantation</label>
            <div class="row-between" style="gap:3px;">
              <button type="button" class="btn subtle" id="btnBatchPadPlantOn" style="flex:1;">On</button>
              <button type="button" class="btn subtle" id="btnBatchPadPlantOff" style="flex:1;">Off</button>
            </div>
          </div>
        </div>
      `;
      body.appendChild(p);
      p.querySelector('#btnBatchPadZ').addEventListener('click', () => {
        const v = parseFloat(p.querySelector('#inBatchPadZ').value);
        if (Number.isFinite(v)) updateTerrainModsBatch(ids, { mode: 'flatten', targetZ: v }, { forceSidebar: true });
      });
      p.querySelector('#btnBatchPadWallOn').addEventListener('click', () => updateTerrainModsBatch(ids, { retainingWalls: true }, { forceSidebar: true }));
      p.querySelector('#btnBatchPadWallOff').addEventListener('click', () => updateTerrainModsBatch(ids, { retainingWalls: false }, { forceSidebar: true }));
      p.querySelectorAll('[data-bpadalign]').forEach(b => b.addEventListener('click', () => updateTerrainModsBatch(ids, { wallAlign: b.dataset.bpadalign }, { forceSidebar: true })));
      p.querySelector('#btnBatchPadPar').addEventListener('click', () => {
        const v = parseFloat(p.querySelector('#inBatchPadPar').value);
        if (Number.isFinite(v)) updateTerrainModsBatch(ids, { parapetHeight: Math.max(0, v) }, { forceSidebar: true });
      });
      p.querySelector('#btnBatchPadPlantOn').addEventListener('click', () => updateTerrainModsBatch(ids, { planted: true }, { forceSidebar: true }));
      p.querySelector('#btnBatchPadPlantOff').addEventListener('click', () => updateTerrainModsBatch(ids, { planted: false }, { forceSidebar: true }));
      return true;
    }

    if (onlyKey === 'slab') {
      const slabs = ids.map(id => (state.slabs || []).find(s => s.id === id)).filter(Boolean);
      const avgZ = slabs.reduce((s, x) => s + (x.zTop || 1978), 0) / Math.max(1, slabs.length);
      p.innerHTML = `
        <div class="panel-title"><span>Batch Override · ${slabs.length} Slabs</span><span>Override All</span></div>
        <div class="field-grid">
          <div class="field"><label>Top Z (m MSL)</label><div class="row-between"><input type="number" id="inBatchSlZ" step="0.2" value="${avgZ.toFixed(1)}" style="flex:1;" /><button type="button" class="btn" id="btnBatchSlZ">Set</button></div></div>
          <div class="field"><label>Thickness (m)</label><div class="row-between"><input type="number" id="inBatchSlT" step="0.05" min="0.15" max="1.5" value="0.35" style="flex:1;" /><button type="button" class="btn" id="btnBatchSlT">Set</button></div></div>
        </div>
        <div class="field">
          <label>Support System</label>
          <div class="segmented" style="display:flex;">
            <button type="button" class="seg-btn" data-bslsup="cantilever" style="flex:1;">Cantilever</button>
            <button type="button" class="seg-btn" data-bslsup="columns" style="flex:1;">Columns</button>
            <button type="button" class="seg-btn" data-bslsup="wall-core" style="flex:1;">Wall Core</button>
          </div>
        </div>
        <div class="row-between">
          <button type="button" class="btn subtle" id="btnBatchSlRailOn" style="flex:1;">Railings ON</button>
          <button type="button" class="btn subtle" id="btnBatchSlRailOff" style="flex:1;">Railings OFF</button>
          <input type="color" id="inBatchSlCol" value="#c4bcb0" title="Override Slab Color" />
        </div>
      `;
      body.appendChild(p);
      p.querySelector('#btnBatchSlZ').addEventListener('click', () => { const v = parseFloat(p.querySelector('#inBatchSlZ').value); if (Number.isFinite(v)) updateSlabsBatch(ids, { zTop: v }, { forceSidebar: true }); });
      p.querySelector('#btnBatchSlT').addEventListener('click', () => { const v = parseFloat(p.querySelector('#inBatchSlT').value); if (Number.isFinite(v)) updateSlabsBatch(ids, { thickness: v }, { forceSidebar: true }); });
      p.querySelectorAll('[data-bslsup]').forEach(b => b.addEventListener('click', () => updateSlabsBatch(ids, { supportMode: b.dataset.bslsup }, { forceSidebar: true })));
      p.querySelector('#btnBatchSlRailOn').addEventListener('click', () => updateSlabsBatch(ids, { railing: true }, { forceSidebar: true }));
      p.querySelector('#btnBatchSlRailOff').addEventListener('click', () => updateSlabsBatch(ids, { railing: false }, { forceSidebar: true }));
      p.querySelector('#inBatchSlCol').addEventListener('change', (e) => updateSlabsBatch(ids, { color: e.target.value }, { forceSidebar: true }));
      return true;
    }

    if (onlyKey === 'canopy') {
      p.innerHTML = `
        <div class="panel-title"><span>Batch Override · ${ids.length} Canopies</span><span>Override All</span></div>
        <div class="field">
          <label>Style</label>
          <div class="segmented" style="display:flex;">
            <button type="button" class="seg-btn" data-bcnst="louvre" style="flex:1;">Louvre</button>
            <button type="button" class="seg-btn" data-bcnst="pergola" style="flex:1;">Pergola</button>
            <button type="button" class="seg-btn" data-bcnst="solid" style="flex:1;">Solid</button>
          </div>
        </div>
        <div class="field">
          <label>Roof Form</label>
          <div class="segmented" style="display:flex;">
            <button type="button" class="seg-btn" data-bcnrf="flat" style="flex:1;">Flat</button>
            <button type="button" class="seg-btn" data-bcnrf="skillion" style="flex:1;">Skillion</button>
            <button type="button" class="seg-btn" data-bcnrf="gable" style="flex:1;">Gable</button>
          </div>
        </div>
        <div class="field-grid">
          <div class="field"><label>Clear H (m)</label><div class="row-between"><input type="number" id="inBatchCnH" step="0.2" min="1.8" max="10" value="3.2" style="flex:1;" /><button type="button" class="btn" id="btnBatchCnH">Set</button></div></div>
          <div class="field"><label>Color</label><input type="color" id="inBatchCnCol" value="#9b8266" style="width:100%;height:26px;" /></div>
        </div>
        <div class="row-between">
          <button type="button" class="btn subtle" id="btnBatchCnPostOn" style="flex:1;">Posts ON</button>
          <button type="button" class="btn subtle" id="btnBatchCnPostOff" style="flex:1;">Posts OFF</button>
        </div>
      `;
      body.appendChild(p);
      p.querySelectorAll('[data-bcnst]').forEach(b => b.addEventListener('click', () => updateCanopiesBatch(ids, { style: b.dataset.bcnst }, { forceSidebar: true })));
      p.querySelectorAll('[data-bcnrf]').forEach(b => b.addEventListener('click', () => updateCanopiesBatch(ids, { roofType: b.dataset.bcnrf }, { forceSidebar: true })));
      p.querySelector('#btnBatchCnH').addEventListener('click', () => { const v = parseFloat(p.querySelector('#inBatchCnH').value); if (Number.isFinite(v)) updateCanopiesBatch(ids, { clearHeight: v }, { forceSidebar: true }); });
      p.querySelector('#inBatchCnCol').addEventListener('change', (e) => updateCanopiesBatch(ids, { color: e.target.value }, { forceSidebar: true }));
      p.querySelector('#btnBatchCnPostOn').addEventListener('click', () => updateCanopiesBatch(ids, { hasPosts: true }, { forceSidebar: true }));
      p.querySelector('#btnBatchCnPostOff').addEventListener('click', () => updateCanopiesBatch(ids, { hasPosts: false }, { forceSidebar: true }));
      return true;
    }

    if (onlyKey === 'circulation') {
      p.innerHTML = `
        <div class="panel-title"><span>Batch Override · ${ids.length} Ramps/Stairs</span><span>Override All</span></div>
        <div class="field">
          <label>Width for All (m)</label>
          <div class="row-between"><input type="number" id="inBatchCircW" step="0.1" min="0.9" max="10" value="2.2" style="flex:1;" /><button type="button" class="btn" id="btnBatchCircW">Apply</button></div>
        </div>
        <div class="row-between">
          <button type="button" class="btn subtle" id="btnBatchCircRailOn" style="flex:1;">Rails ON</button>
          <button type="button" class="btn subtle" id="btnBatchCircRailOff" style="flex:1;">Rails OFF</button>
        </div>
        <div class="row-between">
          <button type="button" class="btn subtle" id="btnBatchCircCutOn" style="flex:1;">Cut Soil ON</button>
          <button type="button" class="btn subtle" id="btnBatchCircCutOff" style="flex:1;">Cut Soil OFF</button>
        </div>
      `;
      body.appendChild(p);
      p.querySelector('#btnBatchCircW').addEventListener('click', () => { const v = parseFloat(p.querySelector('#inBatchCircW').value); if (Number.isFinite(v)) updateCirculationsBatch(ids, { width: Math.max(0.9, v) }, { forceSidebar: true }); });
      p.querySelector('#btnBatchCircRailOn').addEventListener('click', () => updateCirculationsBatch(ids, { railing: true }, { forceSidebar: true }));
      p.querySelector('#btnBatchCircRailOff').addEventListener('click', () => updateCirculationsBatch(ids, { railing: false }, { forceSidebar: true }));
      p.querySelector('#btnBatchCircCutOn').addEventListener('click', () => updateCirculationsBatch(ids, { cutSoil: true }, { forceSidebar: true }));
      p.querySelector('#btnBatchCircCutOff').addEventListener('click', () => updateCirculationsBatch(ids, { cutSoil: false }, { forceSidebar: true }));
      return true;
    }

    if (onlyKey === 'tree') {
      p.innerHTML = `
        <div class="panel-title"><span>Batch Override · ${ids.length} Trees</span><span>Override All</span></div>
        <div class="field">
          <label>Species / Form</label>
          <div class="segmented" style="display:flex;">
            <button type="button" class="seg-btn" data-btrkind="canopy" style="flex:1;">Canopy</button>
            <button type="button" class="seg-btn" data-btrkind="conifer" style="flex:1;">Conifer</button>
            <button type="button" class="seg-btn" data-btrkind="palm" style="flex:1;">Palm</button>
            <button type="button" class="seg-btn" data-btrkind="shrub" style="flex:1;">Shrub</button>
          </div>
        </div>
        <div class="field-grid">
          <div class="field"><label>Radius (m)</label><div class="row-between"><input type="number" id="inBatchTrR" step="0.2" min="0.5" max="12" value="3.4" style="flex:1;" /><button type="button" class="btn" id="btnBatchTrR">Set</button></div></div>
          <div class="field"><label>Height (m)</label><div class="row-between"><input type="number" id="inBatchTrH" step="0.5" min="0.8" max="28" value="8.5" style="flex:1;" /><button type="button" class="btn" id="btnBatchTrH">Set</button></div></div>
        </div>
        <div class="row-between">
          <input type="color" id="inBatchTrCol" value="#6c8a62" title="Override Foliage Color" />
          <button type="button" class="btn" id="btnBatchTrSnapG" style="flex:1;">Snap All to Ground</button>
        </div>
      `;
      body.appendChild(p);
      p.querySelectorAll('[data-btrkind]').forEach(b => b.addEventListener('click', () => updatePlacedTreesBatch(ids, { kind: b.dataset.btrkind }, { forceSidebar: true })));
      p.querySelector('#btnBatchTrR').addEventListener('click', () => { const v = parseFloat(p.querySelector('#inBatchTrR').value); if (Number.isFinite(v)) updatePlacedTreesBatch(ids, { radius: v }, { forceSidebar: true }); });
      p.querySelector('#btnBatchTrH').addEventListener('click', () => { const v = parseFloat(p.querySelector('#inBatchTrH').value); if (Number.isFinite(v)) updatePlacedTreesBatch(ids, { height: v }, { forceSidebar: true }); });
      p.querySelector('#inBatchTrCol').addEventListener('change', (e) => updatePlacedTreesBatch(ids, { color: e.target.value }, { forceSidebar: true }));
      p.querySelector('#btnBatchTrSnapG').addEventListener('click', () => {
        updatePlacedTreesBatch(ids, (t) => ({ z: Math.round((eng.getSupportSurfaceZ ? eng.getSupportSurfaceZ(t.x, t.y) : eng.getGroundZ(t.x, t.y)) * 100) / 100 }), { forceSidebar: true });
      });
      return true;
    }

    return false;
  }

  function renderTabSelected(body) {
    if (state.selectedItem) {
      if (state.selectedItem.kind === 'refimage') {
        const im = (state.refImages || []).find(x => x.id === state.selectedItem.id);
        if (im) { renderSelectedRefImage(body, im); return; }
        state.selectedItem = null;
      } else if (state.selectedItem.kind === 'dim') {
        const dim = state.dimensions.find(d => d.id === state.selectedItem.id);
        if (dim) { renderSelectedDim(body, dim); return; }
        state.selectedItem = null;
      } else if (state.selectedItem.kind === 'line') {
        const ann = state.annotations.find(a => a.id === state.selectedItem.id);
        if (ann) { renderSelectedLine(body, ann); return; }
        state.selectedItem = null;
      } else if (state.selectedItem.kind === 'text') {
        const ann = state.annotations.find(a => a.id === state.selectedItem.id);
        if (ann) { renderSelectedText(body, ann); return; }
        state.selectedItem = null;
      } else if (state.selectedItem.kind === 'section') {
        const plane = state.planes.find(p => p.id === state.selectedItem.id) || getActivePlane();
        if (plane) { renderSelectedSectionPlane(body, plane); return; }
        state.selectedItem = null;
      } else if (state.selectedItem.kind === 'terrain') {
        const mod = (state.terrainMods || []).find(m => m.id === state.selectedItem.id);
        if (mod) { renderSelectedTerrainMod(body, mod); return; }
        state.selectedItem = null;
      } else if (state.selectedItem.kind === 'circulation') {
        const circ = (state.circulations || []).find(c => c.id === state.selectedItem.id);
        if (circ) { renderSelectedCirculation(body, circ); return; }
        state.selectedItem = null;
      } else if (state.selectedItem.kind === 'slab') {
        const sl = (state.slabs || []).find(s => s.id === state.selectedItem.id);
        if (sl) { renderSelectedSlab(body, sl); return; }
        state.selectedItem = null;
      } else if (state.selectedItem.kind === 'canopy') {
        const cn = (state.canopies || []).find(c => c.id === state.selectedItem.id);
        if (cn) { renderSelectedCanopy(body, cn); return; }
        state.selectedItem = null;
      } else if (state.selectedItem.kind === 'tree') {
        const tr = (state.placedTrees || []).find(t => t.id === state.selectedItem.id);
        if (tr) { renderSelectedTree(body, tr); return; }
        state.selectedItem = null;
      } else if (state.selectedItem.kind === 'waterway') {
        const ww = (state.waterways || []).find(w => w.id === state.selectedItem.id);
        if (ww) { renderSelectedWaterway(body, ww); return; }
        state.selectedItem = null;
      } else if (state.selectedItem.kind === 'waternode') {
        const wn = (state.waterNodes || []).find(n => n.id === state.selectedItem.id);
        if (wn) { renderSelectedWaterNode(body, wn); return; }
        state.selectedItem = null;
      }
    }

    const showedFilter = renderSelectionFilterPanel(body);
    const showedBatch = renderSameTypeBatchOverridePanel(body);

    if (state.selectedIds.length === 0) {
      if (showedFilter || showedBatch) return;
      body.innerHTML = `
        <div class="panel-section">
          <div class="panel-title">Site &amp; Program Summary</div>
          <div class="earth-box">
            <div class="earth-stat"><div class="k">Plot Area</div><div class="v">${site.meta.siteArea.toFixed(0)} m²</div></div>
            <div class="earth-stat"><div class="k">Slope Drop</div><div class="v">${(site.meta.siteBounds.maxZ - site.meta.siteBounds.minZ).toFixed(1)} m</div></div>
            <div class="earth-stat"><div class="k">Target Net</div><div class="v">${prog.NET_TOTAL_TARGET} m²</div></div>
            <div class="earth-stat"><div class="k">Default Height</div><div class="v">${prog.DEFAULT_FLOOR_HEIGHT.toFixed(1)} m</div></div>
          </div>
          <div class="note-box">
            Click any space chip in the Program Bar above (or create a + Custom mass) to place a space volume. Zoom in on Plan to view rectangle dimensions, or click section / dim labels to edit.
          </div>
          <div class="row-between">
            <button class="btn" id="sbStarterBtn" style="flex:1">Place Starter Program</button>
          </div>
        </div>
        <div class="panel-section">
          <div class="panel-title">Kotagiri Site Rules (Brief)</div>
          <div class="note-box">
            • Touch the slope lightly: stepped contour benching (retaining walls ≤ 1.5–2 m each) or lifted on posts.<br/>
            • Balance cut against fill on site; no spoil tipped downslope.<br/>
            • Cool &amp; wet (~15–25 °C, intense monsoons): cross-ventilate, shed water, keep Seedbank earth-sheltered &amp; dry.
          </div>
        </div>
      `;
      document.getElementById('sbStarterBtn').addEventListener('click', placeStarterProgram);
      return;
    }

    if (state.selectedIds.length > 1) {
      const selVols = state.selectedIds.map(getVolume).filter(Boolean);
      const totalArea = selVols.reduce((s, v) => s + eng.getEffectiveDims(v, state.useGross).totalArea, 0);
      let cutSum = 0, fillSum = 0;
      for (const v of selVols) {
        const ew = eng.computeEarthwork(v, state.useGross, 12);
        cutSum += ew.cutVol;
        fillSum += ew.fillVol;
      }
      const avgH = selVols.reduce((s, v) => s + (v.floorHeight || 3.0), 0) / selVols.length;
      const splitCounts = new Map();
      for (const v of selVols) {
        if (v.splitRootId) splitCounts.set(v.splitRootId, (splitCounts.get(v.splitRootId) || 0) + 1);
      }
      let mergeableRootId = null;
      for (const [rid, cnt] of splitCounts.entries()) {
        if (cnt >= 2) { mergeableRootId = rid; break; }
      }
      const multiWrap = document.createElement('div');
      multiWrap.innerHTML = `
        <div class="panel-section">
          <div class="panel-title">Multi-Selection (${selVols.length} spaces)</div>
          <div class="earth-box">
            <div class="earth-stat"><div class="k">Combined Area</div><div class="v">${totalArea.toFixed(0)} m²</div></div>
            <div class="earth-stat"><div class="k">Earthwork</div><div class="v" style="font-size:11px;">C ${cutSum.toFixed(0)} · F ${fillSum.toFixed(0)} m³</div></div>
          </div>
          <div class="row-between">
            <button class="btn" id="sbGrpBtn" style="flex:1">Group Selected</button>
            <button class="btn" id="sbUngrpBtn" style="flex:1">Ungroup</button>
          </div>
          <div class="row-between">
            <button class="btn active" id="sbMergeMasses" style="flex:1" title="Merge selected masses into one movable/resizable mass (Shift+M)">Merge into 1 Mass</button>
            ${mergeableRootId && selVols.some(v => v.splitRootId !== mergeableRootId) ? `<button class="btn" id="sbMergeSplitParts" style="flex:1">Merge Split</button>` : ''}
          </div>
          <div class="field">
            <label>Align &amp; Snap Masses (to First Selected)</label>
            <div class="align-grid">
              <button type="button" class="btn align-btn" data-align="left" title="Align Left edges">Left</button>
              <button type="button" class="btn align-btn" data-align="center-u" title="Align Horizontal centers">Center H</button>
              <button type="button" class="btn align-btn" data-align="right" title="Align Right edges">Right</button>
              <button type="button" class="btn align-btn" data-align="top" title="Align Top edges">Top</button>
              <button type="button" class="btn align-btn" data-align="center-v" title="Align Vertical centers">Center V</button>
              <button type="button" class="btn align-btn" data-align="bottom" title="Align Bottom edges">Bottom</button>
            </div>
            <div class="align-grid-2" style="margin-top:4px;">
              <button type="button" class="btn align-btn" data-align="abut-row" title="Pack edge-to-edge along X row">Abut Row (H)</button>
              <button type="button" class="btn align-btn" data-align="abut-col" title="Pack edge-to-edge along Y column">Abut Col (V)</button>
              <button type="button" class="btn align-btn" data-align="dist-u" title="Distribute evenly horizontally">Distribute H</button>
              <button type="button" class="btn align-btn" data-align="dist-v" title="Distribute evenly vertically">Distribute V</button>
              <button type="button" class="btn align-btn" data-align="match-angle" title="Match angle of anchor mass">Match Angle</button>
              <button type="button" class="btn align-btn" data-align="match-z" title="Match base elevation of anchor mass">Match Base Z</button>
            </div>
          </div>
          <div class="field">
            <label>Set Floor Height for All (m)</label>
            <div class="row-between">
              <input type="number" id="sbBatchHeight" step="0.1" min="1.5" max="12" value="${avgH.toFixed(1)}" style="flex:1" />
              <button class="btn" id="sbApplyBatchHeight">Apply</button>
            </div>
          </div>
          <div class="field">
            <label>Set Roof for All</label>
            <div class="row-between">
              <select id="sbBatchRoofType" style="flex:1;padding:4px;border:1px solid var(--border);border-radius:4px;background:var(--surface);">
                <option value="flat">Flat</option>
                <option value="skillion" selected>Skillion</option>
                <option value="gable">Gable</option>
                <option value="hip">Hip</option>
              </select>
              <input type="number" id="sbBatchRoofAngle" step="1" min="5" max="55" value="22" style="width:54px;" title="Pitch Angle (°)" />
              <button class="btn" id="sbApplyBatchRoof">Apply</button>
            </div>
          </div>
          <div class="field">
            <label>Set Foundation for All</label>
            <div class="segmented" style="display:flex;">
              <button type="button" class="seg-btn" id="sbBatchFndFill" style="flex:1;">Soil Fill</button>
              <button type="button" class="seg-btn" id="sbBatchFndPosts" style="flex:1;">Lifted (Posts)</button>
            </div>
          </div>
          <div class="field">
            <label>Set Floors for All</label>
            <div class="row-between">
              <input type="number" id="sbBatchFloors" step="1" min="1" max="6" value="1" style="flex:1" />
              <button class="btn" id="sbApplyBatchFloors">Apply</button>
            </div>
          </div>
          <div class="row-between">
            <button class="btn" id="sbBatchSnapZ" style="flex:1">Snap All Z to Ground</button>
            <button class="btn danger" id="sbBatchRemove">Remove</button>
          </div>
        </div>
      `;
      body.appendChild(multiWrap);
      document.getElementById('sbGrpBtn').addEventListener('click', groupSelected);
      document.getElementById('sbUngrpBtn').addEventListener('click', ungroupSelected);
      const mergeMassesBtn = document.getElementById('sbMergeMasses');
      if (mergeMassesBtn) {
        mergeMassesBtn.addEventListener('click', () => mergeVolumes(state.selectedIds));
      }
      const mergeSplitBtn = document.getElementById('sbMergeSplitParts');
      if (mergeSplitBtn) {
        mergeSplitBtn.addEventListener('click', () => mergeSplitVolumes(state.selectedIds));
      }
      body.querySelectorAll('[data-align]').forEach(btn => {
        btn.addEventListener('click', () => alignSelectedVolumes(btn.dataset.align));
      });
      document.getElementById('sbApplyBatchHeight').addEventListener('click', () => {
        const val = Math.max(1.5, parseFloat(document.getElementById('sbBatchHeight').value) || 3.0);
        updateVolumesBatch(selVols.map(v => ({ id: v.id, floorHeight: val })));
      });
      document.getElementById('sbApplyBatchRoof').addEventListener('click', () => {
        const rt = document.getElementById('sbBatchRoofType').value;
        const ang = Math.max(5, Math.min(55, parseFloat(document.getElementById('sbBatchRoofAngle').value) || 22));
        updateVolumesBatch(selVols.map(v => ({
          id: v.id,
          roofType: rt,
          roofAngle: ang,
          roofOverhang: rt === 'flat' ? 0 : (v.roofOverhang > 0 ? v.roofOverhang : 0.5)
        })));
      });
      document.getElementById('sbBatchFndFill').addEventListener('click', () => {
        updateVolumesBatch(selVols.map(v => ({ id: v.id, foundationMode: 'fill' })), { forceSidebar: true });
      });
      document.getElementById('sbBatchFndPosts').addEventListener('click', () => {
        updateVolumesBatch(selVols.map(v => ({ id: v.id, foundationMode: 'posts' })), { forceSidebar: true });
      });
      document.getElementById('sbApplyBatchFloors').addEventListener('click', () => {
        const nf = Math.max(1, Math.min(6, parseInt(document.getElementById('sbBatchFloors').value, 10) || 1));
        updateVolumesBatch(selVols.map(v => {
          const curF = Math.max(1, v.floors || 1);
          const scale = Math.sqrt(curF / nf);
          return { id: v.id, floors: nf, w: Math.max(0.8, v.w * scale), d: Math.max(0.8, v.d * scale) };
        }), { forceSidebar: true });
      });
      document.getElementById('sbBatchSnapZ').addEventListener('click', () => {
        updateVolumesBatch(selVols.map(v => ({ id: v.id, zBase: Math.round(eng.getGroundZ(v.x, v.y) * 100) / 100 })));
      });
      document.getElementById('sbBatchRemove').addEventListener('click', () => removeVolumes(state.selectedIds));
      return;
    }

    const vol = getVolume(state.selectedIds[0]);
    if (!vol) return;
    const dims = eng.getEffectiveDims(vol, state.useGross);
    const ew = eng.computeEarthwork(vol, state.useGross, 14);
    const style = prog.getSpaceStyle(vol);
    const locked = prog.isAreaLocked(vol);

    const sec = document.createElement('div');
    sec.className = 'panel-section';
    const customIdentityHtml = vol.isCustom ? `
      <div class="field">
        <label>Name</label>
        <input type="text" id="inCustomName" value="${escapeHtml(vol.name)}" />
      </div>
      <div class="field">
        <label>Color</label>
        <div class="row-between">
          <div class="swatch-row" id="inCustomSwatches">
            ${prog.CUSTOM_SWATCHES.map(hex => `<button type="button" class="swatch-btn ${style.color.toLowerCase() === hex ? 'active' : ''}" data-cswatch="${hex}" style="background:${hex};"></button>`).join('')}
          </div>
          <label class="color-picker-inline" title="Custom color">
            <input type="color" id="inCustomColor" value="${style.color}" />
          </label>
        </div>
      </div>
    ` : (Array.isArray(vol.mergedParts) && vol.mergedParts.length >= 2 ? `
      <div class="field">
        <label>Merged Mass Name</label>
        <input type="text" id="inMergedName" value="${escapeHtml(vol.name || '')}" placeholder="e.g. Reception & Hall" />
      </div>
    ` : `<div style="font-weight:600;font-size:12px;">${escapeHtml(vol.name)}</div>`);

    const volKindBadge = Array.isArray(vol.mergedParts) && vol.mergedParts.length >= 2
      ? `Merged (${vol.mergedParts.length})`
      : (vol.groupId ? 'Group ' + vol.groupId : (vol.isCustom ? 'Custom' : 'Single'));

    sec.innerHTML = `
      <div class="panel-title">
        <span><span style="display:inline-block;width:8px;height:8px;border-radius:2px;background:${style.color};margin-right:5px;"></span>${escapeHtml(vol.ref || vol.id)} · ${escapeHtml(vol.short)}</span>
        <span>${volKindBadge}</span>
      </div>
      ${customIdentityHtml}
      <div class="field-grid">
        <div class="field">
          <label>Total Area (m²)</label>
          <div class="row-between" style="gap:4px;">
            <input type="number" id="inArea" step="1" min="1" max="5000" value="${vol.area.toFixed(1)}" style="flex:1;min-width:0;" />
            <button type="button" class="lock-toggle-btn ${locked ? 'locked' : ''}" id="btnToggleAreaLock" title="Lock area to keep constant during resize">${locked ? 'Locked' : 'Flex'}</button>
          </div>
        </div>
        <div class="field">
          <label>Floors (Area Split)</label>
          <input type="number" id="inFloors" step="1" min="1" max="6" value="${dims.floors}" />
        </div>
        <div class="field">
          <label>Width W (m)</label>
          <input type="number" id="inW" step="0.1" min="0.5" value="${vol.w.toFixed(2)}" />
        </div>
        <div class="field">
          <label>Depth D (m)</label>
          <input type="number" id="inD" step="0.1" min="0.5" value="${vol.d.toFixed(2)}" />
        </div>
        <div class="field">
          <label>Floor Height (m)</label>
          <input type="number" id="inFloorH" step="0.1" min="1.5" max="14" value="${(vol.floorHeight || 3.0).toFixed(1)}" />
        </div>
        <div class="field">
          <label>Rotation (°)</label>
          <input type="number" id="inRot" step="5" min="-180" max="180" value="${Math.round((vol.rot || 0) * 180 / Math.PI)}" />
        </div>
        <div class="field">
          <label>Base Z (m MSL)</label>
          <input type="number" id="inZBase" step="0.1" value="${vol.zBase.toFixed(2)}" />
        </div>
        <div class="field">
          <label>Total Height</label>
          <input type="text" disabled value="${dims.totalHeight.toFixed(1)} m (${dims.footprintArea.toFixed(1)}m²/F)" />
        </div>
      </div>
      <div class="row-between">
        <button class="btn" id="btnSnapNearest" style="flex:1">Snap to Nearest</button>
        <button class="btn" id="btnMatchAngle" style="flex:1">Match Angle</button>
      </div>
      <div class="row-between">
        <button class="btn" id="btnSnapZ" style="flex:1">Snap Z to Slope</button>
        <button class="btn" id="btnStackOnBelow" style="flex:1">Stack Above</button>
      </div>
      <div class="row-between">
        <button class="btn" id="btnSplitMass" style="flex:1" title="Split this mass into multiple movable parts (Shift+S)">Split Mass…</button>
        <button class="btn subtle" id="btnZFront" style="flex:1">Bring Front</button>
        <button class="btn subtle" id="btnZBack" style="flex:1">Send Back</button>
        ${vol.groupId ? '<button class="btn subtle" id="btnUngrpOne">Ungroup</button>' : ''}
      </div>
    `;
    body.appendChild(sec);

    if (vol.splitRootId) {
      const fam = getSplitFamily(vol);
      const famSum = fam.reduce((s, p) => s + (Number(p.area) || 0), 0);
      const baseTpl = getSpaceTemplate(vol.splitRootId);
      const targetStr = baseTpl ? ` / ${baseTpl.area.toFixed(0)} m² brief` : '';
      const splitPanel = document.createElement('div');
      splitPanel.className = 'panel-section';
      splitPanel.innerHTML = `
        <div class="panel-title">
          <span>Split Family (${fam.length} part${fam.length > 1 ? 's' : ''})</span>
          <span>${famSum.toFixed(1)} m²${targetStr}</span>
        </div>
        <div class="field">
          <label>Part Label (${escapeHtml(vol.ref)})</label>
          <input type="text" id="inSplitPartLabel" value="${escapeHtml(vol.short || '')}" placeholder="e.g. Sanitary Hall" />
        </div>
        <div class="split-family-list" id="splitFamilyList">
          ${fam.map(p => `
            <div class="split-family-row ${p.id === vol.id ? 'active' : ''}" data-split-select="${escapeHtml(p.id)}">
              <span><strong>${escapeHtml(p.ref)}</strong> · ${escapeHtml(p.short || p.name)}</span>
              <span style="font-family:var(--mono);">${p.area.toFixed(1)} m²</span>
            </div>
          `).join('')}
        </div>
        <div class="row-between" style="margin-top:4px;">
          <button type="button" class="btn subtle" id="btnSplitSelectAll" style="flex:1">Select All</button>
          ${fam.length >= 2 ? '<button type="button" class="btn" id="btnSplitMergeAll" style="flex:1">Merge All</button>' : ''}
        </div>
      `;
      body.appendChild(splitPanel);
    }

    if (Array.isArray(vol.mergedParts) && vol.mergedParts.length >= 2) {
      const mParts = vol.mergedParts;
      const origSum = mParts.reduce((s, p) => s + (Number(p.area) || 0), 0);
      const scaleRatio = origSum > 0.01 ? ((Number(vol.area) || origSum) / origSum) : 1;
      const mergedPanel = document.createElement('div');
      mergedPanel.className = 'panel-section';
      mergedPanel.innerHTML = `
        <div class="panel-title">
          <span>Merged Spaces (${mParts.length})</span>
          <span>${vol.area.toFixed(1)} m² total</span>
        </div>
        <div class="split-family-list" id="mergedPartsList">
          ${mParts.map(p => {
            const pStyle = prog.getSpaceStyle(p);
            const scaledA = Math.round((Number(p.area) || 0) * scaleRatio * 10) / 10;
            return `<div class="split-family-row">
              <span><span style="display:inline-block;width:7px;height:7px;border-radius:2px;background:${pStyle.color};margin-right:5px;"></span><strong>${escapeHtml(p.ref || p.id)}</strong> · ${escapeHtml(p.short || p.name || '')}</span>
              <span style="font-family:var(--mono);">${scaledA.toFixed(1)} m²</span>
            </div>`;
          }).join('')}
        </div>
        <div class="row-between" style="margin-top:4px;">
          <button type="button" class="btn active" id="btnUnmergeMass" style="flex:1" title="Separate back into individual space masses">Unmerge into ${mParts.length} Masses</button>
        </div>
      `;
      body.appendChild(mergedPanel);
    }

    // Roof Panel (Flat / Skillion / Gable / Hip + Pitch Angle / Direction / Overhang)
    const roof = eng.getRoofSpec(vol);
    const roofApex = eng.getRoofApexRise(dims, roof);
    const roofPanel = document.createElement('div');
    roofPanel.className = 'panel-section';
    const roofTypes = [['flat', 'Flat'], ['skillion', 'Skillion'], ['gable', 'Gable'], ['hip', 'Hip']];
    const typeBtnsHtml = roofTypes.map(([k, lbl]) =>
      `<button type="button" class="seg-btn ${roof.type === k ? 'active' : ''}" data-rooftype="${k}" style="flex:1;">${lbl}</button>`
    ).join('');

    let dirControlsHtml = '';
    if (roof.type === 'skillion') {
      const dirs = [[0, 'Back'], [90, 'Right'], [180, 'Front'], [270, 'Left']];
      dirControlsHtml = `
        <div class="field">
          <label>Slope Down</label>
          <div class="segmented" style="display:flex;">
            ${dirs.map(([dVal, lbl]) => `<button type="button" class="seg-btn ${roof.dir === dVal ? 'active' : ''}" data-roofdir="${dVal}" style="flex:1;">${lbl}</button>`).join('')}
          </div>
        </div>
      `;
    } else if (roof.type === 'gable') {
      const axis0 = roof.dir === 0 || roof.dir === 180;
      dirControlsHtml = `
        <div class="field">
          <label>Ridge Direction</label>
          <div class="segmented" style="display:flex;">
            <button type="button" class="seg-btn ${axis0 ? 'active' : ''}" data-roofdir="0" style="flex:1;">Along W</button>
            <button type="button" class="seg-btn ${!axis0 ? 'active' : ''}" data-roofdir="90" style="flex:1;">Along D</button>
          </div>
        </div>
      `;
    }

    const pitchControlsHtml = roof.type !== 'flat' ? `
      <div class="field-grid">
        <div class="field">
          <label>Pitch Angle (°)</label>
          <input type="number" id="inRoofAngle" step="1" min="5" max="55" value="${Math.round(roof.angle)}" />
        </div>
        <div class="field">
          <label>Overhang (m)</label>
          <input type="number" id="inRoofOverhang" step="0.1" min="0" max="2.5" value="${roof.overhang.toFixed(1)}" />
        </div>
      </div>
      <div class="field">
        <div class="row-between">
          <label>Slope Pitch</label>
          <span style="font-size:10.5px;font-family:var(--mono);color:var(--ink-muted);" id="roofRiseVal">Rise +${roofApex.toFixed(1)} m</span>
        </div>
        <input type="range" id="rngRoofAngle" min="5" max="55" step="1" value="${Math.round(roof.angle)}" />
      </div>
      ${dirControlsHtml}
    ` : `
      <div class="field">
        <label>Eave Overhang (m)</label>
        <input type="number" id="inRoofOverhang" step="0.1" min="0" max="2.5" value="${roof.overhang.toFixed(1)}" />
      </div>
    `;

    roofPanel.innerHTML = `
      <div class="panel-title">
        <span>Roof Type</span>
        <span>${roof.type === 'flat' ? 'Flat' : `${Math.round(roof.angle)}° (+${roofApex.toFixed(1)}m)`}</span>
      </div>
      <div class="segmented" style="display:flex;">${typeBtnsHtml}</div>
      ${pitchControlsHtml}
    `;
    body.appendChild(roofPanel);

    roofPanel.querySelectorAll('[data-rooftype]').forEach(btn => {
      btn.addEventListener('click', () => {
        const rt = btn.dataset.rooftype;
        const nextOv = (rt !== 'flat' && roof.type === 'flat' && roof.overhang === 0)
          ? 0.5
          : (rt === 'flat' ? 0 : roof.overhang);
        updateVolume(vol.id, { roofType: rt, roofAngle: roof.angle, roofOverhang: nextOv }, { forceSidebar: true });
      });
    });
    roofPanel.querySelectorAll('[data-roofdir]').forEach(btn => {
      btn.addEventListener('click', () => {
        updateVolume(vol.id, { roofDir: parseInt(btn.dataset.roofdir, 10) || 0 }, { forceSidebar: true });
      });
    });
    const inRoofAng = document.getElementById('inRoofAngle');
    if (inRoofAng) {
      inRoofAng.addEventListener('change', (e) => {
        const ang = Math.max(5, Math.min(55, parseFloat(e.target.value) || 22));
        updateVolume(vol.id, { roofAngle: ang }, { forceSidebar: true });
      });
    }
    const rngRoofAng = document.getElementById('rngRoofAngle');
    if (rngRoofAng) {
      let roofAngUndo = false;
      rngRoofAng.addEventListener('input', (e) => {
        if (!roofAngUndo) { pushUndo(); roofAngUndo = true; }
        const ang = Math.max(5, Math.min(55, parseFloat(e.target.value) || 22));
        if (inRoofAng) inRoofAng.value = ang;
        const riseEl = document.getElementById('roofRiseVal');
        if (riseEl) riseEl.textContent = `Rise +${eng.getRoofApexRise(dims, { ...roof, angle: ang }).toFixed(1)} m`;
        updateVolume(vol.id, { roofAngle: ang }, { silentUndo: true });
      });
      rngRoofAng.addEventListener('change', () => refreshAll({ forceSidebar: true }));
    }
    const inRoofOv = document.getElementById('inRoofOverhang');
    if (inRoofOv) {
      inRoofOv.addEventListener('change', (e) => {
        const ov = Math.max(0, Math.min(2.5, parseFloat(e.target.value) || 0));
        updateVolume(vol.id, { roofOverhang: ov }, { forceSidebar: true });
      });
    }

    // Foundation / Earthwork Panel (Soil Fill vs Lifted on Structural Posts)
    const isLiftedPosts = vol.foundationMode === 'posts';
    const ewPanel = document.createElement('div');
    ewPanel.className = 'panel-section';
    const warnWall = ew.maxCutDepth > 2.0 || ew.maxFillHeight > 2.0;
    ewPanel.innerHTML = `
      <div class="panel-title">
        <span>Foundation &amp; Earthwork</span>
        <span>${isLiftedPosts ? 'Lifted Structure' : 'Soil Fill'}</span>
      </div>
      <div class="field">
        <label>Below-Floor Support</label>
        <div class="segmented" style="display:flex;">
          <button type="button" class="seg-btn ${!isLiftedPosts ? 'active' : ''}" data-fmode="fill" style="flex:1;">Soil Fill</button>
          <button type="button" class="seg-btn ${isLiftedPosts ? 'active' : ''}" data-fmode="posts" style="flex:1;">Lifted (Structure)</button>
        </div>
      </div>
      ${isLiftedPosts ? `
        <div class="row-between">
          <div class="field" style="flex:1;">
            <label>Post Grid Spacing (m)</label>
            <input type="number" id="inVolPostSpacing" step="0.5" min="1.8" max="8" value="${(vol.postSpacing || 3.5).toFixed(1)}" />
          </div>
          <button type="button" class="btn" id="btnLiftClearSlope" style="align-self:flex-end;" title="Lift mass clear above slope/pad/slab on structural posts">Lift Clear</button>
        </div>
      ` : ''}
      <div class="earth-box">
        <div class="earth-stat"><div class="k">Cut Soil</div><div class="v m-cut" id="liveVolCut">${ew.cutVol.toFixed(1)} m³</div></div>
        <div class="earth-stat"><div class="k">Fill Soil</div><div class="v m-fill" id="liveVolFill">${ew.fillVol.toFixed(1)} m³</div></div>
        <div class="earth-stat"><div class="k">Max Cut Depth</div><div class="v" id="liveMaxCut">${ew.maxCutDepth.toFixed(2)} m</div></div>
        <div class="earth-stat"><div class="k">Max Fill Height</div><div class="v" id="liveMaxFill">${ew.maxFillHeight.toFixed(2)} m</div></div>
      </div>
      ${warnWall ? '<div class="warn-line">Brief note: cut/fill exceeds ~2.0 m single wall limit — consider stepping, lifting on posts, or moving along contour.</div>' : ''}
    `;
    body.appendChild(ewPanel);
    ewPanel.querySelectorAll('[data-fmode]').forEach(btn => {
      btn.addEventListener('click', () => {
        updateVolume(vol.id, { foundationMode: btn.dataset.fmode }, { forceSidebar: true });
      });
    });
    const inPS = document.getElementById('inVolPostSpacing');
    if (inPS) {
      inPS.addEventListener('change', (e) => {
        updateVolume(vol.id, { postSpacing: Math.max(1.8, Math.min(8, parseFloat(e.target.value) || 3.5)) }, { forceSidebar: true });
      });
    }
    const btnLiftClr = document.getElementById('btnLiftClearSlope');
    if (btnLiftClr) {
      btnLiftClr.addEventListener('click', () => {
        const supMax = Math.max(ew.maxGZ, eng.getSupportSurfaceZ(vol.x, vol.y));
        updateVolume(vol.id, { foundationMode: 'posts', zBase: Math.round((supMax + 0.8) * 100) / 100 }, { forceSidebar: true });
        toast('Lifted mass clear above slope/pad/slab on structural posts');
      });
    }

    // Water Collection & Routing Panel for this Space Bubble
    const bRef = prog.getBaseRef(vol);
    if (bRef !== 'D1' && bRef !== 'D10') {
      const wr = vol.waterRoute || { mode: 'auto', targetId: null };
      const curSelVal = wr.mode === 'none' ? '__none__' : (wr.mode === 'manual' && wr.targetId ? wr.targetId : '__auto__');
      const targetOpts = [
        `<option value="__auto__" ${curSelVal === '__auto__' ? 'selected' : ''}>Auto (Nearest Downhill Swale/Cistern)</option>`,
        `<option value="__none__" ${curSelVal === '__none__' ? 'selected' : ''}>None (Unrouted Overland Runoff)</option>`,
        ...(state.waterways || []).map(w => `<option value="${w.id}" ${curSelVal === w.id ? 'selected' : ''}>Channel: ${escapeHtml(w.name)}</option>`),
        ...(state.waterNodes || []).filter(n => n.kind === 'cistern' || n.kind === 'first-flush' || n.kind === 'check-soak').map(n => `<option value="${n.id}" ${curSelVal === n.id ? 'selected' : ''}>Node: ${escapeHtml(n.name)}</option>`)
      ].join('');
      const isWet = siteTools.isWetSpace(vol);
      const rainSnap = getRainwaterAnalysis();
      const myAssign = rainSnap.waterSystem.roofAssignments.find(a => a.volId === vol.id);
      const wrPanel = document.createElement('div');
      wrPanel.className = 'panel-section';
      wrPanel.innerHTML = `
        <div class="panel-title">
          <span>Water Routing (Roof / Greywater)</span>
          <span>${myAssign ? myAssign.stormM3 + ' m³' : ''}</span>
        </div>
        <div class="field">
          <label>Roof Catchment Route</label>
          <select id="selVolWaterRoute">${targetOpts}</select>
        </div>
        <div class="note-box">
          ${myAssign && myAssign.routed ? `Routed → <strong>${escapeHtml(myAssign.targetLabel)}</strong>` : 'No collection swale/cistern linked within range — draw with Water tool (H).'}
          ${isWet ? `<br/>Wet space greywater (~${siteTools.getWetSpaceDailyL(vol)} L/day) → Reed-Bed (D7) → D1 Terraces.` : ''}
          ${vol.ref === 'D6' ? '<br/>Brief note: Keep covered, lined, with compost leachate capture.' : ''}
        </div>
      `;
      body.appendChild(wrPanel);
      document.getElementById('selVolWaterRoute').addEventListener('change', (e) => {
        const val = e.target.value;
        if (val === '__auto__') updateVolume(vol.id, { waterRoute: { mode: 'auto', targetId: null } }, { forceSidebar: true });
        else if (val === '__none__') updateVolume(vol.id, { waterRoute: { mode: 'none', targetId: null } }, { forceSidebar: true });
        else updateVolume(vol.id, { waterRoute: { mode: 'manual', targetId: val } }, { forceSidebar: true });
      });
    }

    // Keywords & Description on this space
    const kwPanel = document.createElement('div');
    kwPanel.className = 'panel-section';
    const pillsHtml = state.keywords.map(k => {
      const has = vol.keywords.includes(k.id);
      if (!has) return '';
      return `<span class="kw-pill active-space ${k.enabled ? '' : 'off'}" data-kw="${k.id}" title="Click to remove from this space">${k.label} ×</span>`;
    }).join('');
    const availOptions = state.keywords
      .filter(k => !vol.keywords.includes(k.id))
      .map(k => `<option value="${k.id}">${k.label}</option>`)
      .join('');
    const noteHtml = vol.isCustom
      ? `<div class="field"><label>Description</label><textarea id="inCustomNote" rows="2" placeholder="Add space notes…">${escapeHtml(vol.note || '')}</textarea></div>`
      : `<div class="note-box">${escapeHtml(vol.note || '')}</div>`;
    kwPanel.innerHTML = `
      <div class="panel-title">Keywords &amp; Description</div>
      <div class="row-wrap" id="spaceKwPills">${pillsHtml || '<span style="color:var(--ink-muted)">No keywords assigned</span>'}</div>
      <div class="row-between">
        <select id="selAddKwToSpace" style="flex:1;padding:4px;border:1px solid var(--border);border-radius:4px;background:var(--surface);">
          <option value="">+ Add keyword to space…</option>
          ${availOptions}
        </select>
      </div>
      ${noteHtml}
      <div class="row-between">
        <button class="btn danger" id="btnRemoveOne" style="flex:1">Remove from Site</button>
        ${vol.isCustom ? '<button class="btn danger" id="btnDeleteCustom">Delete Custom</button>' : ''}
      </div>
    `;
    body.appendChild(kwPanel);

    // Custom Name / Color / Note listeners
    if (vol.isCustom) {
      const nameInp = document.getElementById('inCustomName');
      let nameUndo = false;
      nameInp.addEventListener('input', (e) => {
        if (!nameUndo) { pushUndo(); nameUndo = true; }
        const val = e.target.value;
        const short = val.trim().length > 14 ? val.trim().slice(0, 13).trim() + '…' : (val.trim() || vol.ref);
        updateVolume(vol.id, { name: val, short }, { silentUndo: true });
      });
      nameInp.addEventListener('change', () => refreshAll({ forceSidebar: true }));

      document.querySelectorAll('#inCustomSwatches [data-cswatch]').forEach(btn => {
        btn.addEventListener('click', () => {
          updateVolume(vol.id, { customColor: btn.dataset.cswatch }, { forceSidebar: true });
        });
      });
      document.getElementById('inCustomColor').addEventListener('change', (e) => {
        updateVolume(vol.id, { customColor: e.target.value }, { forceSidebar: true });
      });
      const noteInp = document.getElementById('inCustomNote');
      if (noteInp) {
        let noteUndo = false;
        noteInp.addEventListener('input', (e) => {
          if (!noteUndo) { pushUndo(); noteUndo = true; }
          updateVolume(vol.id, { note: e.target.value }, { silentUndo: true });
        });
      }
      const delCustomBtn = document.getElementById('btnDeleteCustom');
      if (delCustomBtn) {
        delCustomBtn.addEventListener('click', () => deleteCustomSpace(vol.id));
      }
    }

    // Bind Area / Lock / Dimensions controls
    document.getElementById('inArea').addEventListener('change', (e) => {
      const newArea = Math.max(1, Math.min(5000, parseFloat(e.target.value) || vol.area));
      const ratio = Math.sqrt(newArea / Math.max(0.1, vol.area));
      updateVolume(vol.id, { area: newArea, w: vol.w * ratio, d: vol.d * ratio }, { forceSidebar: true });
    });
    document.getElementById('btnToggleAreaLock').addEventListener('click', () => {
      const nextLocked = !prog.isAreaLocked(vol);
      updateVolume(vol.id, { areaLocked: nextLocked, freeResize: !nextLocked }, { forceSidebar: true });
      toast(nextLocked ? `Area locked at ${vol.area.toFixed(1)} m²` : 'Area unlocked for free resize');
    });
    document.getElementById('inFloors').addEventListener('change', (e) => {
      const f = Math.max(1, Math.min(6, Math.round(parseFloat(e.target.value) || 1)));
      const fpArea = vol.area / f;
      const ratio = vol.w / Math.max(0.2, vol.d);
      const nw = Math.sqrt(fpArea * ratio);
      const nd = fpArea / nw;
      updateVolume(vol.id, { floors: f, w: nw, d: nd }, { forceSidebar: true });
    });
    document.getElementById('inW').addEventListener('change', (e) => {
      const fpArea = vol.area / Math.max(1, vol.floors || 1);
      const isLocked = prog.isAreaLocked(vol);
      const minSide = Math.min(1.5, Math.max(0.5, Math.sqrt(fpArea) * 0.5));
      const nw = Math.max(minSide, Math.min(isLocked ? fpArea / minSide : 200, parseFloat(e.target.value) || vol.w));
      if (isLocked) {
        updateVolume(vol.id, { w: nw, d: fpArea / nw }, { forceSidebar: true });
      } else {
        updateVolume(vol.id, { w: nw, area: Math.round(nw * vol.d * Math.max(1, vol.floors || 1) * 10) / 10 }, { forceSidebar: true });
      }
    });
    document.getElementById('inD').addEventListener('change', (e) => {
      const fpArea = vol.area / Math.max(1, vol.floors || 1);
      const isLocked = prog.isAreaLocked(vol);
      const minSide = Math.min(1.5, Math.max(0.5, Math.sqrt(fpArea) * 0.5));
      const nd = Math.max(minSide, Math.min(isLocked ? fpArea / minSide : 200, parseFloat(e.target.value) || vol.d));
      if (isLocked) {
        updateVolume(vol.id, { d: nd, w: fpArea / nd }, { forceSidebar: true });
      } else {
        updateVolume(vol.id, { d: nd, area: Math.round(vol.w * nd * Math.max(1, vol.floors || 1) * 10) / 10 }, { forceSidebar: true });
      }
    });
    document.getElementById('inFloorH').addEventListener('change', (e) => {
      const fh = Math.max(1.5, Math.min(14, parseFloat(e.target.value) || 3.0));
      updateVolume(vol.id, { floorHeight: fh }, { forceSidebar: true });
    });
    document.getElementById('inRot').addEventListener('change', (e) => {
      const deg = parseFloat(e.target.value) || 0;
      updateVolume(vol.id, { rot: deg * Math.PI / 180 }, { forceSidebar: true });
    });
    document.getElementById('inZBase').addEventListener('change', (e) => {
      const zb = parseFloat(e.target.value);
      if (!Number.isNaN(zb)) updateVolume(vol.id, { zBase: zb }, { forceSidebar: true });
    });
    document.getElementById('btnSnapNearest').addEventListener('click', () => snapVolumeToNearest(vol.id));
    document.getElementById('btnMatchAngle').addEventListener('click', () => matchNearestAngle(vol.id));
    document.getElementById('btnSnapZ').addEventListener('click', () => {
      updateVolume(vol.id, { zBase: Math.round(eng.getGroundZ(vol.x, vol.y) * 100) / 100 }, { forceSidebar: true });
    });
    document.getElementById('btnStackOnBelow').addEventListener('click', () => {
      const others = state.volumes.filter(v => v.id !== vol.id && eng.minEdgeDistanceRects(vol, v, state.useGross) === 0);
      if (!others.length) {
        toast('Place bubble overlapping another bubble first to stack on top');
        return;
      }
      others.sort((a, b) => (b.zBase + eng.getEffectiveDims(b, state.useGross).totalHeight) - (a.zBase + eng.getEffectiveDims(a, state.useGross).totalHeight));
      const base = others[0];
      const topZ = base.zBase + eng.getEffectiveDims(base, state.useGross).totalHeight;
      updateVolume(vol.id, { zBase: Math.round(topZ * 100) / 100, zOrder: state.nextZOrder++ }, { forceSidebar: true });
      toast(`Stacked on top of ${base.ref} (${topZ.toFixed(1)} m)`);
    });
    document.getElementById('btnSplitMass').addEventListener('click', () => openSplitMassModal(vol.id));
    const inSplitLbl = document.getElementById('inSplitPartLabel');
    if (inSplitLbl) {
      let splitLblUndo = false;
      inSplitLbl.addEventListener('input', (e) => {
        if (!splitLblUndo) { pushUndo(); splitLblUndo = true; }
        const val = e.target.value;
        const cleanShort = val.trim() ? val.trim().slice(0, 18) : `${vol.baseShort || vol.ref} ${vol.splitIndex || 1}`;
        const cleanName = val.trim() || `${vol.baseName || vol.ref} (${vol.splitIndex || 1})`;
        updateVolume(vol.id, { short: cleanShort, name: cleanName }, { silentUndo: true });
      });
      inSplitLbl.addEventListener('change', () => refreshAll({ forceSidebar: true }));
    }
    document.querySelectorAll('[data-split-select]').forEach(row => {
      row.addEventListener('click', () => selectVolume(row.dataset.splitSelect, true));
    });
    const btnSplitSelAll = document.getElementById('btnSplitSelectAll');
    if (btnSplitSelAll) {
      btnSplitSelAll.addEventListener('click', () => {
        const fam = getSplitFamily(vol);
        state.selectedIds = fam.map(p => p.id);
        state.selectedItem = null;
        state.multiSelected = { ...emptyMultiSelected(), volumes: state.selectedIds.slice() };
        refreshAll({ forceSidebar: true });
      });
    }
    const btnSplitMergeAll = document.getElementById('btnSplitMergeAll');
    if (btnSplitMergeAll) {
      btnSplitMergeAll.addEventListener('click', () => mergeSplitVolumes(vol.splitRootId));
    }
    const inMergedNameEl = document.getElementById('inMergedName');
    if (inMergedNameEl) {
      let mergedNameUndo = false;
      inMergedNameEl.addEventListener('input', (e) => {
        if (!mergedNameUndo) { pushUndo(); mergedNameUndo = true; }
        const val = e.target.value;
        const cleanShort = val.trim() ? val.trim().slice(0, 22) : (vol.ref || 'Merged');
        updateVolume(vol.id, { name: val, short: cleanShort }, { silentUndo: true });
      });
      inMergedNameEl.addEventListener('change', () => refreshAll({ forceSidebar: true }));
    }
    const btnUnmergeEl = document.getElementById('btnUnmergeMass');
    if (btnUnmergeEl) {
      btnUnmergeEl.addEventListener('click', () => unmergeVolume(vol.id));
    }

    document.getElementById('btnZFront').addEventListener('click', () => {
      updateVolume(vol.id, { zOrder: state.nextZOrder++ });
    });
    document.getElementById('btnZBack').addEventListener('click', () => {
      const minZOrd = Math.min(...state.volumes.map(v => v.zOrder || 0));
      updateVolume(vol.id, { zOrder: minZOrd - 1 });
    });
    const ungrpBtn = document.getElementById('btnUngrpOne');
    if (ungrpBtn) ungrpBtn.addEventListener('click', ungroupSelected);

    document.querySelectorAll('#spaceKwPills .kw-pill').forEach(pill => {
      pill.addEventListener('click', () => {
        const kw = pill.dataset.kw;
        updateVolume(vol.id, { keywords: vol.keywords.filter(k => k !== kw) }, { forceSidebar: true });
      });
    });
    document.getElementById('selAddKwToSpace').addEventListener('change', (e) => {
      const kw = e.target.value;
      if (!kw) return;
      if (!vol.keywords.includes(kw)) {
        updateVolume(vol.id, { keywords: [...vol.keywords, kw] }, { forceSidebar: true });
      }
    });
    document.getElementById('btnRemoveOne').addEventListener('click', () => removeVolumes([vol.id]));
  }

  function renderTabKeywords(body) {
    const header = document.createElement('div');
    header.className = 'panel-section';
    header.innerHTML = `
      <div class="panel-title">Roombook Keywords (Include / Exclude)</div>
      <div class="note-box">Toggle any keyword below to include or exclude it from relevance grading, outline saturation, merged bridges, and Relevance sorting.</div>
      <div class="field"><input type="text" id="kwFilterInput" placeholder="Filter keywords…" value="${kwSearch}" /></div>
      <div class="row-between">
        <button class="btn" id="btnKwAll" style="flex:1">Include All</button>
        <button class="btn" id="btnKwNone" style="flex:1">Exclude All</button>
      </div>
      <div class="row-between">
        <input type="text" id="kwCustomInput" placeholder="New custom keyword…" style="flex:1;padding:4px 6px;border:1px solid var(--border);border-radius:4px;background:var(--surface);" />
        <button class="btn" id="btnKwAddCustom">Add</button>
      </div>
    `;
    body.appendChild(header);

    const groups = new Map();
    const q = kwSearch.trim().toLowerCase();
    for (const kw of state.keywords) {
      if (q && !kw.label.toLowerCase().includes(q) && !kw.group.toLowerCase().includes(q)) continue;
      if (!groups.has(kw.group)) groups.set(kw.group, []);
      groups.get(kw.group).push(kw);
    }

    const listSec = document.createElement('div');
    listSec.className = 'panel-section';
    for (const [grpName, kws] of groups.entries()) {
      const gt = document.createElement('div');
      gt.className = 'kw-group-title';
      gt.textContent = grpName;
      listSec.appendChild(gt);

      for (const kw of kws) {
        const count = catalog.filter(s => s.keywords.includes(kw.id)).length;
        const row = document.createElement('label');
        row.className = 'kw-check-row';
        row.innerHTML = `
          <span class="kw-check-left">
            <input type="checkbox" ${kw.enabled ? 'checked' : ''} data-kwid="${kw.id}" />
            <span>${kw.label}</span>
          </span>
          <span class="kw-count">${count}</span>
        `;
        row.querySelector('input').addEventListener('change', (e) => {
          pushUndo();
          kw.enabled = e.target.checked;
          refreshAll();
        });
        listSec.appendChild(row);
      }
    }
    body.appendChild(listSec);

    document.getElementById('kwFilterInput').addEventListener('input', (e) => {
      kwSearch = e.target.value;
      renderSidebar();
      const inp = document.getElementById('kwFilterInput');
      if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
    });
    document.getElementById('btnKwAll').addEventListener('click', () => {
      pushUndo();
      state.keywords.forEach(k => { k.enabled = true; });
      refreshAll();
    });
    document.getElementById('btnKwNone').addEventListener('click', () => {
      pushUndo();
      state.keywords.forEach(k => { k.enabled = false; });
      refreshAll();
    });
    document.getElementById('btnKwAddCustom').addEventListener('click', () => {
      const inp = document.getElementById('kwCustomInput');
      const raw = (inp.value || '').trim();
      if (!raw) return;
      const id = raw.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      if (!state.keywords.some(k => k.id === id)) {
        pushUndo();
        state.keywords.push({ id, label: raw, group: 'Custom', enabled: true });
        refreshAll();
        toast(`Added keyword "${raw}"`);
      }
    });
  }

  let layerSearch = '';

  function renderTabSections(body) {
    const plane = getActivePlane();
    const qLayer = layerSearch.trim().toLowerCase();

    const layerPanel = document.createElement('div');
    layerPanel.className = 'panel-section';
    const layerDefs = [
      ['googleEarth', 'Google Earth Satellite (Plan)', null],
      ['siteBoundary', 'Site Boundary (6,390 m²)', 'siteBoundary'],
      ['contours', 'Contour Lines (2m & 5m)', 'contours'],
      ['roads', 'Access Roads', 'roads'],
      ['waterways', 'Natural Waterways / Streams', 'waterways'],
      ['waterSystem', 'Drawn Waterways & Nodes', null],
      ['buildings', 'Context Buildings', 'buildings'],
      ['plotBuildings', 'Existing Buildings Inside Plot', null],
      ['trees', 'Site Vegetation (Trees)', 'trees'],
      ['slabs', 'Cantilever / Lifted Slabs', null],
      ['canopies', 'Semi-Open Shade Canopies', null],
      ['cutFill', 'Cut & Fill Soil Volumes (3D)', 'cut'],
      ['sectionCutFill', 'Section Cut & Fill Display', null],
      ['sectionEarthHatch', 'Section Earth Poché Hatch', null],
      ['transparentBubbles', 'Transparent Masses & Circulation', null],
      ['labels3d', '3D Space Names', null],
      ['planKeywords', 'Plan Keywords & Bridges', null],
      ['snap', 'Magnetic Snap & Smart Guides (S)', null],
      ['rainwater', 'Rainwater Flow Overlay (W)', 'rainwater'],
      ['sun', 'Kotagiri Sun Shadows & Arc (O)', null],
      ['rectDims', 'Rectangle Dimensions (Zoomed)', null],
      ['sectionLines', 'Section Cut Lines (Plan)', 'sectionLine'],
      ['annotations', 'Annotations (Text & Pen Paths)', null],
      ['translucentTerrain', 'Translucent Terrain (3D)', null]
    ];
    const extraColorDefs = [
      ['terrain', '3D Terrain Color'],
      ['fill', 'Fill Soil Color'],
      ['padWall', 'Pad Retaining Wall Color'],
      ['sectionLine', 'Section Cut Line Color']
    ];
    const filteredLayers = qLayer ? layerDefs.filter(([, lbl]) => lbl.toLowerCase().includes(qLayer)) : layerDefs;
    const filteredExtra = qLayer ? extraColorDefs.filter(([, lbl]) => lbl.toLowerCase().includes(qLayer)) : extraColorDefs;

    layerPanel.innerHTML = `
      <div class="panel-title">
        <span>Layers &amp; Editable Colors</span>
        <button type="button" class="btn subtle" id="btnResetLayerColors" style="padding:1px 6px;font-size:10px;">Reset Colors</button>
      </div>
      <div class="field" style="margin-bottom:4px;">
        <input type="text" id="inLayerSearch" placeholder="Search layers…" value="${escapeHtml(layerSearch)}" />
      </div>` +
      (filteredLayers.length === 0 && filteredExtra.length === 0
        ? `<div class="note-box">No layers matching "${escapeHtml(layerSearch)}".</div>`
        : filteredLayers.map(([k, lbl, colKey]) => `
        <div class="layer-row-color">
          <label class="kw-check-left" style="flex:1;cursor:pointer;">
            <input type="checkbox" data-layer="${k}" ${state.layers[k] !== false && state.layers[k] ? 'checked' : ''} />
            <span>${lbl}</span>
          </label>
          ${colKey ? `<input type="color" class="layer-color-swatch" data-layercolor="${colKey}" value="${getLayerColor(colKey)}" title="Edit ${lbl} color" />` : ''}
        </div>
      `).join('')) +
      (!qLayer ? `<div style="margin-top:4px;padding-top:5px;border-top:1px solid var(--border);display:flex;flex-direction:column;gap:3px;">
      <div class="layer-row-color">
        <span style="font-size:11px;color:var(--ink-muted);">Object Opacity (100% Solid)</span>
        <div style="display:flex;align-items:center;gap:5px;">
          <input type="range" id="rngSideObjectOpacity" min="0.15" max="1" step="0.05" value="${(Number(state.objectOpacity) || 0.72).toFixed(2)}" style="width:74px;" title="Adjust object opacity up to 100% solid opaque" />
          <span id="lblSideObjectOpacity" style="font-size:10px;font-family:var(--font-mono);min-width:28px;text-align:right;">${Math.round((Number(state.objectOpacity) || 0.72) * 100)}%</span>
        </div>
      </div>
      <div class="layer-row-color">
        <span style="font-size:11px;color:var(--ink-muted);">Navigation Input</span>
        <div class="segmented" id="inputModeSwitch" style="padding:1px;">
          <button type="button" class="seg-btn ${state.inputMode === 'auto' ? 'active' : ''}" data-imode="auto" style="padding:1px 5px;font-size:10px;">Auto</button>
          <button type="button" class="seg-btn ${state.inputMode === 'trackpad' ? 'active' : ''}" data-imode="trackpad" style="padding:1px 5px;font-size:10px;">Touchpad</button>
          <button type="button" class="seg-btn ${state.inputMode === 'mouse' ? 'active' : ''}" data-imode="mouse" style="padding:1px 5px;font-size:10px;">Mouse</button>
        </div>
      </div>
      <div class="layer-row-color">
        <span style="font-size:11px;color:var(--ink-muted);">Google Earth Opacity</span>
        <div style="display:flex;align-items:center;gap:5px;">
          <input type="range" id="rngGoogleEarthOpacity" min="0.1" max="1" step="0.05" value="${(Number(state.googleEarthOpacity) || 0.65).toFixed(2)}" style="width:74px;" title="Adjust Google Earth underlay opacity" />
          <span id="lblGoogleEarthOpacity" style="font-size:10px;font-family:var(--font-mono);min-width:28px;text-align:right;">${Math.round((Number(state.googleEarthOpacity) || 0.65) * 100)}%</span>
        </div>
      </div>` : `<div style="margin-top:4px;display:flex;flex-direction:column;gap:3px;">`) +
      filteredExtra.map(([ck, lbl]) => `
        <div class="layer-row-color">
          <span style="font-size:11px;color:var(--ink-muted);">${lbl}</span>
          <input type="color" class="layer-color-swatch" data-layercolor="${ck}" value="${getLayerColor(ck)}" title="Edit ${lbl}" />
        </div>
      `).join('') + `</div>`;
    body.appendChild(layerPanel);

    const inLayerSearchEl = layerPanel.querySelector('#inLayerSearch');
    if (inLayerSearchEl) {
      inLayerSearchEl.addEventListener('input', (e) => {
        layerSearch = e.target.value;
        renderSidebar();
        const inp = document.getElementById('inLayerSearch');
        if (inp) { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }
      });
    }

    const isPres = state.renderMode === 'presentation';
    const perfPanel = document.createElement('div');
    perfPanel.className = 'panel-section';
    perfPanel.innerHTML = `
      <div class="panel-title">Performance &amp; View Sync</div>
      <div class="segmented" style="display:flex;">
        <button type="button" class="seg-btn ${!isPres ? 'active' : ''}" data-rmode="performance" style="flex:1;">Performance (Fast)</button>
        <button type="button" class="seg-btn ${isPres ? 'active' : ''}" data-rmode="presentation" style="flex:1;">Visual (Presentation)</button>
      </div>
      <div class="row-between">
        <label class="kw-check-row" style="flex:1;padding:2px 0;">
          <span class="kw-check-left"><input type="checkbox" id="chkLiveSync" ${state.liveSync !== false ? 'checked' : ''} /><span>Live Multi-View Sync</span></span>
        </label>
        <button type="button" class="btn ${_viewsDirty ? 'sync-dirty' : ''}" id="btnSideManualSync" style="padding:2px 8px;">Update Views</button>
      </div>
    `;
    if (!qLayer) body.appendChild(perfPanel);

    const secPanel = document.createElement('div');
    secPanel.className = 'panel-section';
    const optsHtml = state.planes.map(p => `<option value="${p.id}" ${p.id === plane.id ? 'selected' : ''}>Section ${p.name}–${p.name}'${p.kind === 'offset' ? ' (Offset)' : (p.kind === 'aligned' ? ' (Aligned)' : '')}</option>`).join('');
    secPanel.innerHTML = `
      <div class="panel-title">Clipping Planes (Rhino-style)</div>
      <div class="row-between">
        <select id="selPlaneSelect" style="flex:1;padding:4px 6px;border:1px solid var(--border);border-radius:4px;background:var(--surface);">${optsHtml}</select>
        <button class="btn" id="btnAddPlane">+ New</button>
        ${state.planes.length > 1 ? '<button class="btn danger" id="btnDelPlane">Del</button>' : ''}
      </div>
      ${_buildSectionModeInspectorHtml(plane, 'tab')}
      <label class="kw-check-row">
        <span class="kw-check-left"><input type="checkbox" id="chkClipEnabled" ${plane.enabled ? 'checked' : ''} /><span>Enable 3D Clipping Plane</span></span>
      </label>
      <label class="kw-check-row">
        <span class="kw-check-left"><input type="checkbox" id="chkClipFillCap" ${state.layers.clipFillCap !== false ? 'checked' : ''} /><span>Fill Cut Objects at Clip Plane (Poché)</span></span>
      </label>
      <div class="field">
        <label>Angle: ${Math.round(plane.angleDeg)}°</label>
        <input type="range" id="rngPlaneAngle" min="-180" max="180" step="1" value="${Math.round(plane.angleDeg)}" />
      </div>
      <div class="row-between">
        <button class="btn" id="btnPlaneSlideBack" style="flex:1">Slide -2 m</button>
        <button class="btn" id="btnPlaneSlideFwd" style="flex:1">Slide +2 m</button>
        <button class="btn" id="btnPlaneFlip">Flip</button>
      </div>
      <div class="field-grid">
        <div class="field"><label>Center X (m)</label><input type="number" id="inPlaneCx" step="1" value="${plane.cx.toFixed(1)}" /></div>
        <div class="field"><label>Center Y (m)</label><input type="number" id="inPlaneCy" step="1" value="${plane.cy.toFixed(1)}" /></div>
      </div>
      <div class="field">
        <label>Section Projection Depth (m)</label>
        <input type="number" id="inPlaneDepth" step="2" min="2" max="80" value="${plane.projDepth || 18}" />
      </div>
    `;
    if (!qLayer) body.appendChild(secPanel);
    if (!qLayer) _bindSectionModeInspector(secPanel, plane, 'tab');

    perfPanel.querySelectorAll('[data-rmode]').forEach(btn => {
      btn.addEventListener('click', () => setRenderMode(btn.dataset.rmode));
    });
    const chkLiveSyncEl = perfPanel.querySelector('#chkLiveSync');
    if (chkLiveSyncEl) {
      chkLiveSyncEl.addEventListener('change', (e) => {
        state.liveSync = e.target.checked;
        if (state.liveSync) triggerManualSync();
        else updateSyncButtonUI();
      });
    }
    const btnSideManualSyncEl = perfPanel.querySelector('#btnSideManualSync');
    if (btnSideManualSyncEl) btnSideManualSyncEl.addEventListener('click', triggerManualSync);

    const selPlaneEl = secPanel.querySelector('#selPlaneSelect');
    if (selPlaneEl) selPlaneEl.addEventListener('change', (e) => setActivePlane(e.target.value, true));
    const btnAddPlaneEl = secPanel.querySelector('#btnAddPlane');
    if (btnAddPlaneEl) {
      btnAddPlaneEl.addEventListener('click', () => {
        addSectionPlane({
          cx: 0,
          cy: -20,
          angleDeg: (plane.angleDeg + 90) % 180,
          flipped: false,
          enabled: true,
          projDepth: 18
        });
      });
    }
    const delBtn = secPanel.querySelector('#btnDelPlane');
    if (delBtn) {
      delBtn.addEventListener('click', () => {
        state.planes = state.planes.filter(p => p.id !== plane.id);
        state.activePlaneId = state.planes[0].id;
        refreshAll({ forceSidebar: true });
      });
    }
    const chkClipEl = secPanel.querySelector('#chkClipEnabled');
    if (chkClipEl) chkClipEl.addEventListener('change', (e) => updateActivePlane({ enabled: e.target.checked }));
    const chkFillCapEl = secPanel.querySelector('#chkClipFillCap');
    if (chkFillCapEl) chkFillCapEl.addEventListener('change', (e) => { state.layers.clipFillCap = e.target.checked; refreshAll(); });
    const rngAngEl = secPanel.querySelector('#rngPlaneAngle');
    if (rngAngEl) {
      rngAngEl.addEventListener('input', (e) => updateActivePlane({ angleDeg: parseFloat(e.target.value) }, { silentUndo: true }));
      rngAngEl.addEventListener('change', () => persistAutoNow());
    }
    const btnBackEl = secPanel.querySelector('#btnPlaneSlideBack');
    if (btnBackEl) btnBackEl.addEventListener('click', () => { const b = eng.getPlaneBasis(plane); updateActivePlane({ cx: plane.cx - b.vx * 2, cy: plane.cy - b.vy * 2 }); });
    const btnFwdEl = secPanel.querySelector('#btnPlaneSlideFwd');
    if (btnFwdEl) btnFwdEl.addEventListener('click', () => { const b = eng.getPlaneBasis(plane); updateActivePlane({ cx: plane.cx + b.vx * 2, cy: plane.cy + b.vy * 2 }); });
    const btnFlipEl = secPanel.querySelector('#btnPlaneFlip');
    if (btnFlipEl) btnFlipEl.addEventListener('click', () => updateActivePlane({ flipped: !plane.flipped }));
    const inCxEl = secPanel.querySelector('#inPlaneCx');
    if (inCxEl) inCxEl.addEventListener('change', (e) => updateActivePlane({ cx: parseFloat(e.target.value) || 0 }));
    const inCyEl = secPanel.querySelector('#inPlaneCy');
    if (inCyEl) inCyEl.addEventListener('change', (e) => updateActivePlane({ cy: parseFloat(e.target.value) || 0 }));
    const inDepthEl = secPanel.querySelector('#inPlaneDepth');
    if (inDepthEl) inDepthEl.addEventListener('change', (e) => updateActivePlane({ projDepth: Math.max(2, parseFloat(e.target.value) || 18) }));
    layerPanel.querySelectorAll('input[data-layer]').forEach(cb => {
      cb.addEventListener('change', () => {
        if (cb.dataset.layer === 'transparentBubbles') {
          setObjectOpacity(cb.checked ? 0.65 : 1.0);
          return;
        }
        state.layers[cb.dataset.layer] = cb.checked;
        refreshAll();
      });
    });
    const rngSideOp = document.getElementById('rngSideObjectOpacity');
    if (rngSideOp) {
      rngSideOp.addEventListener('input', () => setObjectOpacity(parseFloat(rngSideOp.value), { silentUndo: true }));
      rngSideOp.addEventListener('change', () => persistAutoNow());
    }
    layerPanel.querySelectorAll('#inputModeSwitch [data-imode]').forEach(btn => {
      btn.addEventListener('click', () => setInputMode(btn.dataset.imode));
    });
    const rngGe = document.getElementById('rngGoogleEarthOpacity');
    if (rngGe) {
      rngGe.addEventListener('input', () => {
        const v = Math.max(0.05, Math.min(1, parseFloat(rngGe.value) || 0.65));
        state.googleEarthOpacity = v;
        const lblGe = document.getElementById('lblGoogleEarthOpacity');
        if (lblGe) lblGe.textContent = `${Math.round(v * 100)}%`;
        planView.render();
      });
      rngGe.addEventListener('change', () => {
        persistAuto();
      });
    }
    layerPanel.querySelectorAll('input[data-layercolor]').forEach(inp => {
      inp.addEventListener('input', () => {
        state.layerColors[inp.dataset.layercolor] = inp.value;
        refreshAll({ silentUndo: true });
      });
      inp.addEventListener('change', () => {
        state.layerColors[inp.dataset.layercolor] = inp.value;
        refreshAll({ forceSidebar: true });
      });
    });
    document.getElementById('btnResetLayerColors').addEventListener('click', () => {
      pushUndo();
      state.layerColors = {};
      refreshAll({ forceSidebar: true });
      toast('Reset layer colors to theme defaults');
    });
  }

  function renderTabImages(body) {
    const refImgs = state.refImages || [];
    if (refImgs.length > 0 && (!state.selectedRefImageId || !refImgs.some(x => x.id === state.selectedRefImageId))) {
      state.selectedRefImageId = refImgs[refImgs.length - 1].id;
    }
    const activeIm = refImgs.find(x => x.id === state.selectedRefImageId) || refImgs[refImgs.length - 1] || null;
    const calActive = activeIm && (
      (planView && planView.imgCalibrate && planView.imgCalibrate.imgId === activeIm.id) ||
      (sectionView && sectionView.imgCalibrate && sectionView.imgCalibrate.imgId === activeIm.id)
    );
    const isCropped = activeIm && (
      (activeIm.cropL || 0) > 0.005 || (activeIm.cropT || 0) > 0.005 ||
      (activeIm.cropR ?? 1) < 0.995 || (activeIm.cropB ?? 1) < 0.995
    );

    const imgPanel = document.createElement('div');
    imgPanel.className = 'panel-section';
    imgPanel.id = 'sidebarImagesPanel';
    imgPanel.innerHTML = `
      <div class="panel-title">
        <span>Case-Study Images (${refImgs.length})</span>
        <button type="button" class="btn ${state.refImagesVisible !== false ? 'active' : 'subtle'}" id="btnSideImgAllVis" style="padding:1px 6px;font-size:10px;">${state.refImagesVisible !== false ? 'All Shown' : 'All Hidden'}</button>
      </div>
      <div class="sidebar-img-dropzone" id="sideImgDropzone">
        Drag &amp; drop PNG/JPG onto Plan, Section, or here
        <div class="row-between" style="margin-top:6px;gap:4px;">
          <button type="button" class="btn" id="btnSideImpPlanImg" style="flex:1;">+ Plan Img</button>
          <button type="button" class="btn" id="btnSideImpSecImg" style="flex:1;">+ Section Img</button>
        </div>
      </div>
      ${refImgs.length > 0 ? `
        <div style="display:flex;flex-direction:column;gap:3px;max-height:150px;overflow-y:auto;">
          ${refImgs.map(im => `
            <div class="sidebar-img-row ${activeIm && im.id === activeIm.id ? 'active' : ''}" data-sideimg="${escapeHtml(im.id)}">
              <span style="min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1;">
                <strong>[${im.view === 'section' ? 'SEC' : 'PLN'}]</strong> ${escapeHtml(im.name)} (${im.widthM.toFixed(1)}m)
              </span>
              <button type="button" class="btn subtle" data-sideimgvis="${escapeHtml(im.id)}" style="padding:1px 5px;font-size:9.5px;">${im.visible ? 'Hide' : 'Show'}</button>
              <button type="button" class="btn subtle danger" data-sideimgdel="${escapeHtml(im.id)}" style="padding:1px 5px;font-size:9.5px;">×</button>
            </div>
          `).join('')}
        </div>
      ` : '<div class="note-box">Import precedent Plan or Section drawings to compare true-to-scale on site.</div>'}
    `;
    body.appendChild(imgPanel);

    if (activeIm) {
      const optPanel = document.createElement('div');
      optPanel.className = 'panel-section';
      optPanel.innerHTML = `
        <div class="panel-title">
          <span>Selected Image Options</span>
          <span style="font-size:10px;color:var(--ink-muted);">${activeIm.view === 'section' ? 'Section' : 'Plan'}</span>
        </div>
        <div class="field">
          <label>Quick Scale Preset</label>
          <select id="selSideImgScalePreset" style="width:100%;padding:4px 6px;border:1px solid var(--border);border-radius:4px;background:var(--surface);">
            <option value="">Scale Preset…</option>
            <option value="auto">Auto Detect (Bar / Name)</option>
            <option value="1:50">1:50 (A3 150dpi)</option>
            <option value="1:100">1:100 (A3 150dpi)</option>
            <option value="1:200">1:200 (A3 150dpi)</option>
            <option value="1:500">1:500 (A3 150dpi)</option>
            <option value="fit-site">Fit Site Width (60m)</option>
            <option value="match-mass">Match Selected Mass</option>
          </select>
        </div>
        <div class="row-between" style="gap:4px;">
          <button type="button" class="btn ${calActive ? 'active' : ''}" id="btnSideImgCal" style="flex:1;">Manual 2-Pt</button>
          <button type="button" class="btn" id="btnSideImgAuto" style="flex:1;">Auto Scale</button>
        </div>
        <div class="field-grid">
          <div class="field">
            <label>True Width (m)</label>
            <input type="number" id="inSideImgWidthM" step="0.5" min="1" max="500" value="${activeIm.widthM.toFixed(1)}" />
          </div>
          ${activeIm.view === 'plan' ? `
          <div class="field">
            <label>Rotation (°)</label>
            <input type="number" id="inSideImgRot" step="1" min="-180" max="180" value="${Math.round(activeIm.rotDeg || 0)}" />
          </div>` : `
          <div class="field">
            <label>Height (m)</label>
            <input type="text" value="${activeIm.heightM.toFixed(1)} m" disabled />
          </div>`}
        </div>
        <div class="field">
          <div class="row-between">
            <label>Transparency / Opacity</label>
            <span id="lblSideRefImgOp" style="font-size:10px;font-family:var(--mono);">${Math.round((Number(activeIm.opacity) || 0) * 100)}%</span>
          </div>
          <input type="range" id="rngSideRefImgOp" min="0" max="1" step="0.05" value="${Number(activeIm.opacity).toFixed(2)}" />
        </div>
        <div class="row-between" style="gap:4px;">
          <button type="button" class="btn ${activeIm.front ? 'active' : 'subtle'}" id="btnSideImgFront" style="flex:1;">Bring Front</button>
          <button type="button" class="btn ${!activeIm.front ? 'active' : 'subtle'}" id="btnSideImgBack" style="flex:1;">Send Back</button>
          <button type="button" class="btn ${activeIm.locked ? 'active' : 'subtle'}" id="btnSideImgLock">${activeIm.locked ? 'Locked' : 'Unlock'}</button>
        </div>
        <div class="row-between" style="gap:4px;">
          <button type="button" class="btn ${state.refImageCropMode ? 'active' : 'subtle'}" id="btnSideImgCrop" style="flex:1;">${state.refImageCropMode ? 'Done Crop' : 'Crop Image'}</button>
          <button type="button" class="btn subtle" id="btnSideImgResetCrop" style="flex:1;${isCropped ? '' : 'opacity:0.55;'}">Reset Crop</button>
        </div>
        <button type="button" class="btn danger" id="btnSideImgDelActive" style="width:100%;">Delete Image</button>
      `;
      body.appendChild(optPanel);

      const selPreset = optPanel.querySelector('#selSideImgScalePreset');
      if (selPreset) {
        selPreset.addEventListener('change', () => {
          if (selPreset.value) {
            autoScaleRefImage(activeIm.id, selPreset.value);
            selPreset.value = '';
          }
        });
      }
      const inW = optPanel.querySelector('#inSideImgWidthM');
      if (inW) {
        inW.addEventListener('change', () => {
          const nw = Math.max(1, Math.min(800, parseFloat(inW.value) || activeIm.widthM));
          const asp = Math.max(0.1, (activeIm.widthM || 1) / Math.max(0.1, activeIm.heightM || 1));
          updateRefImage(activeIm.id, { widthM: nw, heightM: Math.round((nw / asp) * 100) / 100, scaleNote: `Manual (${nw.toFixed(1)}m)` }, { forceSidebar: true });
        });
      }
      const inRot = optPanel.querySelector('#inSideImgRot');
      if (inRot) {
        inRot.addEventListener('change', () => {
          updateRefImage(activeIm.id, { rotDeg: parseFloat(inRot.value) || 0 }, { forceSidebar: true });
        });
      }
      const rngOp = optPanel.querySelector('#rngSideRefImgOp');
      if (rngOp) {
      rngOp.addEventListener('input', (ev) => {
        const v = parseFloat(ev.target.value);
        const lbl = optPanel.querySelector('#lblSideRefImgOp');
        if (lbl) lbl.textContent = `${Math.round(v * 100)}%`;
        updateRefImage(activeIm.id, { opacity: v }, { silentUndo: true });
      });
      rngOp.addEventListener('change', () => persistAutoNow());
      }
      optPanel.querySelector('#btnSideImgFront').addEventListener('click', () => bringRefImageFront(activeIm.id));
      optPanel.querySelector('#btnSideImgBack').addEventListener('click', () => sendRefImageBack(activeIm.id));
      optPanel.querySelector('#btnSideImgCal').addEventListener('click', () => startCalibrateRefImage(activeIm.id));
      optPanel.querySelector('#btnSideImgAuto').addEventListener('click', () => autoScaleRefImage(activeIm.id, 'auto'));
      optPanel.querySelector('#btnSideImgLock').addEventListener('click', () => updateRefImage(activeIm.id, { locked: !activeIm.locked }, { forceSidebar: true }));
      optPanel.querySelector('#btnSideImgCrop').addEventListener('click', () => toggleRefImageCrop(activeIm.id));
      optPanel.querySelector('#btnSideImgResetCrop').addEventListener('click', () => resetRefImageCrop(activeIm.id));
      optPanel.querySelector('#btnSideImgDelActive').addEventListener('click', () => deleteRefImage(activeIm.id));
    }

    imgPanel.querySelector('#btnSideImgAllVis').addEventListener('click', () => {
      state.refImagesVisible = state.refImagesVisible === false;
      refreshAll({ forceSidebar: true });
    });
    imgPanel.querySelector('#btnSideImpPlanImg').addEventListener('click', () => {
      const fIn = document.getElementById('fileImportRefImg');
      if (fIn) { _pendingImportImgView = 'plan'; fIn.value = ''; fIn.click(); }
    });
    imgPanel.querySelector('#btnSideImpSecImg').addEventListener('click', () => {
      const fIn = document.getElementById('fileImportRefImg');
      if (fIn) { _pendingImportImgView = 'section'; fIn.value = ''; fIn.click(); }
    });
    const dz = imgPanel.querySelector('#sideImgDropzone');
    if (dz) {
      dz.addEventListener('dragover', (ev) => { ev.preventDefault(); dz.classList.add('drag-over'); });
      dz.addEventListener('dragleave', () => dz.classList.remove('drag-over'));
      dz.addEventListener('drop', (ev) => {
        ev.preventDefault();
        dz.classList.remove('drag-over');
        const files = ev.dataTransfer && ev.dataTransfer.files;
        if (files && files.length) {
          for (const f of files) {
            if (f.type && f.type.startsWith('image/')) importRefImageFile(f, 'plan', null);
          }
        }
      });
    }
    imgPanel.querySelectorAll('[data-sideimg]').forEach(row => {
      row.addEventListener('click', (ev) => {
        if (ev.target && ev.target.closest('button')) return;
        state.selectedRefImageId = row.dataset.sideimg;
        refreshAll({ forceSidebar: true });
      });
    });
    imgPanel.querySelectorAll('[data-sideimgvis]').forEach(btn => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const im = (state.refImages || []).find(x => x.id === btn.dataset.sideimgvis);
        if (im) updateRefImage(im.id, { visible: !im.visible }, { forceSidebar: true });
      });
    });
    imgPanel.querySelectorAll('[data-sideimgdel]').forEach(btn => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        deleteRefImage(btn.dataset.sideimgdel);
      });
    });
  }

  let _iterDirHandle = null;
  async function syncIterationsToFolder() {
    if (!_iterDirHandle) return false;
    try {
      const idxHandle = await _iterDirHandle.getFileHandle('index.js', { create: true });
      const idxWr = await idxHandle.createWritable();
      await idxWr.write(`window.GROUNDWORK_SHARED_ITERATIONS = ${JSON.stringify(state.iterations, null, 2)};\n`);
      await idxWr.close();
      for (const it of state.iterations) {
        if (!it.filename) continue;
        const fh = await _iterDirHandle.getFileHandle(it.filename, { create: true });
        const wr = await fh.createWritable();
        await wr.write(JSON.stringify(it, null, 2));
        await wr.close();
      }
      return true;
    } catch (_) {
      return false;
    }
  }

  function renderTabIterations(body) {
    const iterColors = ['#b85d43', '#4f7d99', '#5a8c4e', '#c9a252', '#8b7285', '#575249'];
    const p = document.createElement('div');
    p.className = 'panel-section';
    p.innerHTML = `
      <div class="panel-title">
        <span>Save Iteration Snapshot</span>
        <span style="font-size:10px;color:var(--ink-muted);">${_iterDirHandle ? 'Folder Connected' : 'Local + Export'}</span>
      </div>
      <div class="field">
        <label>Iteration Name</label>
        <input type="text" id="inIterName" placeholder="e.g. Option B - Stepped Ridge" />
      </div>
      <div class="field">
        <label>Color Tag</label>
        <div class="row-between">
          <div class="swatch-row" id="iterSwatches">
            ${iterColors.map((c, idx) => `<button type="button" class="swatch-btn ${idx === 0 ? 'active' : ''}" data-icol="${c}" style="background:${c};"></button>`).join('')}
          </div>
          <input type="color" id="inIterColor" value="#b85d43" class="layer-color-swatch" title="Custom tag color" />
        </div>
      </div>
      <div class="field">
        <label>Description / Notes</label>
        <textarea id="inIterDesc" rows="2" placeholder="Notes on courtyard orientation, cut/fill strategy, or solar access…"></textarea>
      </div>
      <div class="row-between">
        <button class="btn active" id="btnSaveIter" style="flex:1">Save Dated Iteration</button>
      </div>
      <div class="row-between" style="gap:4px;">
        <button class="btn" id="btnIterConnectFolder" style="flex:1" title="Connect Groundwork_Studio/iterations folder for direct disk write">Connect Folder</button>
        <button class="btn" id="btnIterExportShared" style="flex:1" title="Download iterations/index.js for GitHub/device sharing">Export index.js</button>
      </div>
      <div class="row-between" style="gap:4px;">
        <button class="btn subtle" id="btnIterExportJson" style="flex:1">Export Full .json</button>
        <button class="btn subtle" id="btnIterImportJson" style="flex:1">Import .json</button>
      </div>
    `;
    body.appendChild(p);

    const listP = document.createElement('div');
    listP.className = 'panel-section';
    listP.innerHTML = `<div class="panel-title">Saved Iterations (${state.iterations.length})</div>`;
    if (state.iterations.length === 0) {
      listP.innerHTML += `<div class="note-box">No snapshots yet. Save iterations with date, color tag, and notes; sync to the project iterations/ folder to reach them across devices.</div>`;
    } else {
      for (const it of state.iterations) {
        const tagCol = it.color || '#6d685f';
        const dStr = it.dateStr || (it.timestamp ? it.timestamp.slice(0, 16).replace('T', ' ') : '');
        const row = document.createElement('div');
        row.className = 'iter-item';
        row.style.borderLeftColor = tagCol;
        row.innerHTML = `
          <div class="iter-meta">
            <div class="iter-title-row">
              <span class="iter-color-dot" style="background:${tagCol};"></span>
              <strong style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(it.name)}</strong>
              ${it.shared ? '<span class="iter-shared-badge">Shared</span>' : ''}
            </div>
            <div class="iter-date">${escapeHtml(dStr)} · ${(it.volumes || []).length} masses · Cut ${(it.cut || 0).toFixed(0)} / Fill ${(it.fill || 0).toFixed(0)} m³</div>
            ${it.description ? `<div class="iter-desc">${escapeHtml(it.description)}</div>` : ''}
          </div>
          <div class="bar-group" style="flex-shrink:0;">
            <button class="btn" data-load="${it.id}">Load</button>
            <button class="btn subtle" data-dl="${it.id}" title="Download dated JSON">JSON</button>
            <button class="btn danger" data-del="${it.id}" title="Delete iteration">×</button>
          </div>
        `;
        row.querySelector('[data-load]').addEventListener('click', () => {
          pushUndo();
          state.volumes = JSON.parse(JSON.stringify(it.volumes || [])).map(normalizeVolume);
          state.planes = JSON.parse(JSON.stringify(it.planes || [createDefaultPlane()]));
          state.annotations = JSON.parse(JSON.stringify(it.annotations || []));
          state.terrainMods = JSON.parse(JSON.stringify(it.terrainMods || [])).map(m => siteTools.normalizeTerrainMod(m));
          state.circulations = JSON.parse(JSON.stringify(it.circulations || [])).map(c => siteTools.normalizeCirculation(c));
          state.slabs = JSON.parse(JSON.stringify(it.slabs || [])).map(s => siteTools.normalizeSlab(s));
          state.canopies = JSON.parse(JSON.stringify(it.canopies || [])).map(c => siteTools.normalizeCanopy(c));
          state.placedTrees = JSON.parse(JSON.stringify(it.placedTrees || [])).map(t => siteTools.normalizePlacedTree(t));
          state.waterways = JSON.parse(JSON.stringify(it.waterways || [])).map(w => siteTools.normalizeWaterway(w));
          state.waterNodes = JSON.parse(JSON.stringify(it.waterNodes || [])).map(n => siteTools.normalizeWaterNode(n));
          if (it.layerColors) state.layerColors = JSON.parse(JSON.stringify(it.layerColors));
          if (Array.isArray(it.customSpaces)) {
            state.customSpaces = JSON.parse(JSON.stringify(it.customSpaces)).map(normalizeVolume);
          }
          state.activePlaneId = it.activePlaneId || state.planes[0].id;
          state.selectedIds = [];
          state.selectedItem = null;
          state.multiSelected = emptyMultiSelected();
          refreshAll({ forceSidebar: true });
          toast(`Loaded "${it.name}"`);
        });
        row.querySelector('[data-dl]').addEventListener('click', () => {
          downloadBlob(new Blob([JSON.stringify(it, null, 2)], { type: 'application/json' }), it.filename || `${it.id}.json`);
        });
        row.querySelector('[data-del]').addEventListener('click', () => {
          const ok = window.confirm(`Delete saved iteration "${it.name}" (${dStr || it.id})? This cannot be undone.`);
          if (!ok) return;
          state.iterations = state.iterations.filter(x => x.id !== it.id);
          syncIterationsToFolder();
          refreshAll({ forceSidebar: true });
          toast(`Deleted "${it.name}"`);
        });
        listP.appendChild(row);
      }
    }
    body.appendChild(listP);

    const colorInp = document.getElementById('inIterColor');
    p.querySelectorAll('[data-icol]').forEach(btn => {
      btn.addEventListener('click', () => {
        if (colorInp) colorInp.value = btn.dataset.icol;
        p.querySelectorAll('[data-icol]').forEach(b => b.classList.toggle('active', b === btn));
      });
    });

    document.getElementById('btnSaveIter').addEventListener('click', () => {
      saveIterationSnapshot(
        document.getElementById('inIterName').value,
        colorInp ? colorInp.value : '#b85d43',
        document.getElementById('inIterDesc').value
      );
    });
    document.getElementById('btnIterConnectFolder').addEventListener('click', async () => {
      if (typeof window.showDirectoryPicker !== 'function') {
        toast('Folder picker unavailable here — use "Export index.js" into iterations/');
        return;
      }
      try {
        _iterDirHandle = await window.showDirectoryPicker({ mode: 'readwrite' });
        await syncIterationsToFolder();
        renderSidebar();
        toast('Connected iterations/ folder');
      } catch (_) {}
    });
    document.getElementById('btnIterExportShared').addEventListener('click', () => {
      const content = `/* Shared Project-Folder Iterations Index */\nwindow.GROUNDWORK_SHARED_ITERATIONS = ${JSON.stringify(state.iterations, null, 2)};\n`;
      downloadBlob(new Blob([content], { type: 'application/javascript' }), 'index.js');
      toast('Exported iterations/index.js — save inside Groundwork_Studio/iterations/');
    });
    document.getElementById('btnIterExportJson').addEventListener('click', saveProjectJSON);
    document.getElementById('btnIterImportJson').addEventListener('click', () => document.getElementById('fileLoadJson').click());
  }

  function saveIterationSnapshot(nameRaw, colorRaw, descRaw) {
    const name = (nameRaw || '').trim() || `Iteration ${state.iterations.length + 1}`;
    const now = new Date();
    const pad2 = n => String(n).padStart(2, '0');
    const dateStr = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())} ${pad2(now.getHours())}:${pad2(now.getMinutes())}`;
    const fileDate = `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}_${pad2(now.getHours())}-${pad2(now.getMinutes())}`;
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'snapshot';
    const filename = `${fileDate}_${slug}.json`;

    let cut = 0, fill = 0;
    for (const v of state.volumes) {
      const ew = eng.computeEarthwork(v, state.useGross, 12);
      cut += ew.cutVol;
      fill += ew.fillVol;
    }
    const snapshot = {
      id: 'iter-' + Date.now(),
      name,
      dateStr,
      timestamp: now.toISOString(),
      filename,
      color: (colorRaw && /^#[0-9a-f]{6}$/i.test(colorRaw)) ? colorRaw : '#b85d43',
      description: (descRaw || '').trim(),
      cut,
      fill,
      volumes: JSON.parse(JSON.stringify(state.volumes)),
      planes: JSON.parse(JSON.stringify(state.planes)),
      annotations: JSON.parse(JSON.stringify(state.annotations)),
      terrainMods: JSON.parse(JSON.stringify(state.terrainMods || [])),
      circulations: JSON.parse(JSON.stringify(state.circulations || [])),
      slabs: JSON.parse(JSON.stringify(state.slabs || [])),
      canopies: JSON.parse(JSON.stringify(state.canopies || [])),
      placedTrees: JSON.parse(JSON.stringify(state.placedTrees || [])),
      waterways: JSON.parse(JSON.stringify(state.waterways || [])),
      waterNodes: JSON.parse(JSON.stringify(state.waterNodes || [])),
      layerColors: JSON.parse(JSON.stringify(state.layerColors || {})),
      customSpaces: JSON.parse(JSON.stringify(state.customSpaces)),
      activePlaneId: state.activePlaneId
    };
    state.iterations.unshift(snapshot);
    syncIterationsToFolder();
    refreshAll({ forceSidebar: true });
    toast(`Saved dated iteration "${name}" (${dateStr})`);
    return snapshot;
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function saveProjectJSON() {
    const data = JSON.stringify(state, null, 2);
    downloadBlob(new Blob([data], { type: 'application/json' }), 'groundwork-kotagiri-project.json');
    toast('Saved project JSON');
  }

  function exportPNG() {
    const ts = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
    if (state.layout === 'plan') {
      document.getElementById('planCanvas').toBlob(b => downloadBlob(b, `groundwork-plan-${ts}.png`));
    } else if (state.layout === 'section') {
      document.getElementById('sectionCanvas').toBlob(b => downloadBlob(b, `groundwork-section-${ts}.png`));
    } else if (state.layout === '3d') {
      const url = view3D.captureImageDataURL();
      fetch(url).then(r => r.blob()).then(b => downloadBlob(b, `groundwork-3d-${ts}.png`));
    } else {
      // Split composite sheet
      const cPlan = document.getElementById('planCanvas');
      const cSec = document.getElementById('sectionCanvas');
      const img3dUrl = view3D.captureImageDataURL();
      const img3d = new Image();
      img3d.onload = () => {
        const W = 1600, H = 1040, topH = 600, botH = 400, footH = 40;
        const isDark = state.theme === 'dark';
        const out = document.createElement('canvas');
        out.width = W; out.height = H;
        const ctx = out.getContext('2d');
        ctx.fillStyle = isDark ? '#181715' : '#f6f4ef';
        ctx.fillRect(0, 0, W, H);
        ctx.drawImage(cPlan, 0, 0, W / 2 - 1, topH);
        ctx.drawImage(img3d, W / 2 + 1, 0, W / 2 - 1, topH);
        ctx.drawImage(cSec, 0, topH + 2, W, botH - 2);
        ctx.fillStyle = isDark ? '#36332e' : '#ddd7ca';
        ctx.fillRect(W / 2 - 1, 0, 2, topH);
        ctx.fillRect(0, topH, W, 2);
        ctx.fillStyle = isDark ? '#21201d' : '#fcfbf8';
        ctx.fillRect(0, H - footH, W, footH);
        ctx.fillStyle = isDark ? '#ece8df' : '#22201d';
        ctx.font = '600 13px sans-serif';
        ctx.textBaseline = 'middle';
        ctx.fillText(`GROUNDWORK · KOTAGIRI — ${document.getElementById('mPlaced').textContent} · ${document.getElementById('mCut').textContent} · ${document.getElementById('mFill').textContent}`, 20, H - footH / 2);
        out.toBlob(b => downloadBlob(b, `groundwork-board-${ts}.png`));
      };
      img3d.src = img3dUrl;
    }
    toast('Exported PNG');
  }

  function escapeHtml(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  let toastTimer = null;
  function toast(msg) {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2400);
  }

  // Bind UI Events
  document.querySelectorAll('#layoutSwitch .seg-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      state.layout = btn.dataset.layout;
      refreshAll();
      setTimeout(handleResize, 20);
    });
  });

  document.querySelectorAll('#toolSwitch .seg-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      setTool(btn.dataset.tool);
    });
  });

  document.querySelectorAll('#dockSortSwitch .seg-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      state.dockSort = btn.dataset.sort;
      refreshAll();
    });
  });

  document.querySelectorAll('#sidebarTabs .tab-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      state.sidebarTab = btn.dataset.tab;
      renderSidebar();
    });
  });

  document.getElementById('btnGroup').addEventListener('click', groupSelected);
  document.getElementById('btnUngroup').addEventListener('click', ungroupSelected);
  document.getElementById('btnGross').addEventListener('click', () => {
    state.useGross = !state.useGross;
    refreshAll();
  });
  document.getElementById('btnClearDims').addEventListener('click', () => {
    if (!state.dimensions.length) return;
    pushUndo();
    state.dimensions = [];
    if (state.selectedItem && state.selectedItem.kind === 'dim') state.selectedItem = null;
    refreshAll({ forceSidebar: true });
    toast('Cleared dimensions');
  });
  document.getElementById('btnUndo').addEventListener('click', undo);
  document.getElementById('btnRedo').addEventListener('click', redo);

  document.getElementById('btnToggleSidebar').addEventListener('click', () => {
    state.sidebarOpen = !state.sidebarOpen;
    refreshAll();
    setTimeout(handleResize, 20);
  });
  document.getElementById('btnCollapseDock').addEventListener('click', () => {
    state.dockOpen = false;
    refreshAll();
    setTimeout(handleResize, 20);
  });
  document.getElementById('btnShowDock').addEventListener('click', () => {
    state.dockOpen = true;
    refreshAll();
    setTimeout(handleResize, 20);
  });

  function toggleSnapLayer() {
    state.layers.snap = state.layers.snap === false;
    refreshAll();
    toast(state.layers.snap ? 'Magnetic Snap & Align ON' : 'Magnetic Snap & Align OFF');
  }
  document.getElementById('btnToggleSnap').addEventListener('click', toggleSnapLayer);
  document.getElementById('btn3dSnapToggle').addEventListener('click', toggleSnapLayer);
  document.getElementById('btnSecSnapToggle').addEventListener('click', toggleSnapLayer);

  function toggleRainwaterLayer() {
    state.layers.rainwater = !state.layers.rainwater;
    refreshAll();
    toast(state.layers.rainwater ? 'Rainwater Flow Analysis ON' : 'Rainwater Flow Analysis OFF');
  }
  function toggleSunLayer() {
    state.layers.sun = !state.layers.sun;
    refreshAll({ forceSidebar: true });
    toast(state.layers.sun ? 'Kotagiri Sun & Shadows ON' : 'Kotagiri Sun & Shadows OFF');
  }
  document.getElementById('btnPlanRainToggle').addEventListener('click', toggleRainwaterLayer);
  const earthPlanBtnEl = document.getElementById('btnPlanEarthToggle');
  if (earthPlanBtnEl) {
    earthPlanBtnEl.addEventListener('click', () => {
      state.layers.googleEarth = !state.layers.googleEarth;
      refreshAll({ forceSidebar: true });
      toast(state.layers.googleEarth ? 'Google Earth Satellite Layer ON' : 'Google Earth Satellite Layer OFF');
    });
  }
  const sunPlanBtn = document.getElementById('btnPlanSunToggle');
  if (sunPlanBtn) sunPlanBtn.addEventListener('click', toggleSunLayer);
  const kwPlanBtnEl = document.getElementById('btnPlanKwToggle');
  if (kwPlanBtnEl) {
    kwPlanBtnEl.addEventListener('click', () => {
      state.layers.planKeywords = state.layers.planKeywords === false;
      refreshAll({ forceSidebar: true });
      toast(state.layers.planKeywords ? 'Plan Keywords Shown' : 'Plan Keywords Hidden');
    });
  }
  const clipCapBtnEl = document.getElementById('btn3dClipCapToggle');
  if (clipCapBtnEl) {
    clipCapBtnEl.addEventListener('click', () => {
      state.layers.clipFillCap = state.layers.clipFillCap === false;
      refreshAll({ forceSidebar: true });
      toast(state.layers.clipFillCap ? 'Fill Cut Objects ON' : 'Fill Cut Objects OFF');
    });
  }
  const opaqueBtnEl = document.getElementById('btn3dOpaqueToggle');
  if (opaqueBtnEl) {
    opaqueBtnEl.addEventListener('click', () => {
      const goOpaque = (Number(state.objectOpacity) || 0.72) < 0.995;
      setObjectOpacity(goOpaque ? 1.0 : 0.60, { forceSidebar: true });
      toast(goOpaque ? 'Objects 100% Solid Opaque' : 'Objects Translucent (60%)');
    });
  }
  const rngHudOp = document.getElementById('rngObjectOpacity');
  if (rngHudOp) {
    rngHudOp.addEventListener('input', () => setObjectOpacity(parseFloat(rngHudOp.value), { silentUndo: true }));
    rngHudOp.addEventListener('change', () => persistAutoNow());
  }
  const labels3dBtnEl = document.getElementById('btn3dLabelsToggle');
  if (labels3dBtnEl) {
    labels3dBtnEl.addEventListener('click', () => {
      state.layers.labels3d = state.layers.labels3d === false;
      refreshAll({ forceSidebar: true });
      toast(state.layers.labels3d ? '3D Space Names Shown' : '3D Space Names Hidden');
    });
  }
  const selTreeK = document.getElementById('selTreeKind');
  if (selTreeK) {
    selTreeK.addEventListener('change', (e) => {
      state.treeDrawKind = e.target.value;
      const defR = state.treeDrawKind === 'shrub' ? 1.4 : (state.treeDrawKind === 'conifer' ? 2.4 : (state.treeDrawKind === 'palm' ? 2.0 : 3.4));
      state.treeDrawRadius = defR;
      refreshAll();
    });
  }
  const inTreeRad = document.getElementById('inTreeDrawRadius');
  if (inTreeRad) {
    inTreeRad.addEventListener('change', (e) => {
      state.treeDrawRadius = Math.max(0.5, Math.min(12, parseFloat(e.target.value) || 3.4));
      refreshAll();
    });
  }
  const rngPlanRotEl = document.getElementById('rngPlanRotate');
  if (rngPlanRotEl) {
    rngPlanRotEl.addEventListener('input', (e) => setPlanRotation(parseFloat(e.target.value)));
  }
  const inPlanRotEl = document.getElementById('inPlanRotateDeg');
  if (inPlanRotEl) {
    inPlanRotEl.addEventListener('input', (e) => {
      const v = parseFloat(e.target.value);
      if (Number.isFinite(v)) setPlanRotation(v);
    });
    inPlanRotEl.addEventListener('change', (e) => {
      const v = parseFloat(e.target.value);
      setPlanRotation(Number.isFinite(v) ? v : 0);
    });
  }
  const btnInputModeEl = document.getElementById('btnInputModeToggle');
  if (btnInputModeEl) {
    btnInputModeEl.addEventListener('click', () => {
      setInputMode(state.inputMode === 'trackpad' ? 'mouse' : 'trackpad');
    });
  }
  const btnSecLinesEl = document.getElementById('btnPlanSecLinesToggle');
  if (btnSecLinesEl) {
    btnSecLinesEl.addEventListener('click', () => {
      state.layers.sectionLines = state.layers.sectionLines === false;
      refreshAll();
    });
  }
  document.querySelectorAll('#northRotatePopover [data-prot]').forEach(btn => {
    btn.addEventListener('click', () => setPlanRotation((state.planRotationDeg || 0) + (parseFloat(btn.dataset.prot) || 0)));
  });
  const btnRotSec = document.getElementById('btnPlanRotAlignSec');
  if (btnRotSec) {
    btnRotSec.addEventListener('click', () => {
      const pl = getActivePlane();
      if (pl) setPlanRotation(-(pl.angleDeg || 0));
    });
  }
  const btnRotRst = document.getElementById('btnPlanRotReset');
  if (btnRotRst) btnRotRst.addEventListener('click', () => setPlanRotation(0));
  const btnRotSave = document.getElementById('btnPlanRotSaveView');
  if (btnRotSave) {
    btnRotSave.addEventListener('click', () => {
      saveViewportView('plan');
      const pop = document.getElementById('northRotatePopover');
      if (pop) pop.style.display = 'none';
    });
  }

  // Saved Views triggers on upper-left viewport titles (Plan, 3D, Section)
  const btnPlanVT = document.getElementById('btnPlanViewsTrigger');
  if (btnPlanVT) btnPlanVT.addEventListener('click', (e) => { e.stopPropagation(); toggleViewsPopover('plan'); });
  const btn3dVT = document.getElementById('btn3dViewsTrigger');
  if (btn3dVT) btn3dVT.addEventListener('click', (e) => { e.stopPropagation(); toggleViewsPopover('view3d'); });
  const btnSecVT = document.getElementById('btnSecViewsTrigger');
  if (btnSecVT) btnSecVT.addEventListener('click', (e) => { e.stopPropagation(); toggleViewsPopover('section'); });

  // 3D Parallel / Perspective Toggle + Exit Isolated Edit button
  const btn3dProj = document.getElementById('btn3dProjToggle');
  if (btn3dProj) {
    btn3dProj.addEventListener('click', () => {
      set3DProjection(state.view3dProjection === 'parallel' ? 'perspective' : 'parallel');
    });
  }
  const btnExitIso = document.getElementById('btnExitIsoEdit');
  if (btnExitIso) {
    btnExitIso.addEventListener('click', () => {
      if (view3D && view3D.exitIsolatedEdit) view3D.exitIsolatedEdit();
    });
  }

  // Case-Study Reference Images Separate Toolbar bindings
  const btnToggleImgBar = document.getElementById('btnToggleImageBar');
  if (btnToggleImgBar) btnToggleImgBar.addEventListener('click', () => toggleImageToolbar());
  const btnCloseImgBar = document.getElementById('btnCloseImageBar');
  if (btnCloseImgBar) btnCloseImgBar.addEventListener('click', () => toggleImageToolbar(false));
  const fileRefImg = document.getElementById('fileImportRefImg');
  const btnImpPlanImg = document.getElementById('btnImportPlanImg');
  const btnImpSecImg = document.getElementById('btnImportSecImg');
  if (btnImpPlanImg && fileRefImg) {
    btnImpPlanImg.addEventListener('click', () => { _pendingImportImgView = 'plan'; fileRefImg.value = ''; fileRefImg.click(); });
  }
  if (btnImpSecImg && fileRefImg) {
    btnImpSecImg.addEventListener('click', () => { _pendingImportImgView = 'section'; fileRefImg.value = ''; fileRefImg.click(); });
  }
  if (fileRefImg) {
    fileRefImg.addEventListener('change', (e) => {
      const f = e.target.files && e.target.files[0];
      if (!f) return;
      importRefImageFile(f, _pendingImportImgView, null);
    });
  }
  const btnMasterImgVis = document.getElementById('btnRefImgMasterVis');
  if (btnMasterImgVis) {
    btnMasterImgVis.addEventListener('click', () => {
      state.refImagesVisible = state.refImagesVisible === false;
      refreshAll();
      toast(state.refImagesVisible ? 'Case-Study Images Shown' : 'Case-Study Images Hidden');
    });
  }
  const selRefImgEl = document.getElementById('selRefImage');
  if (selRefImgEl) {
    selRefImgEl.addEventListener('change', () => {
      state.selectedRefImageId = selRefImgEl.value || null;
      refreshAll();
    });
  }
  const btnRefVis = document.getElementById('btnRefImgVis');
  if (btnRefVis) {
    btnRefVis.addEventListener('click', () => {
      const im = (state.refImages || []).find(x => x.id === state.selectedRefImageId);
      if (im) updateRefImage(im.id, { visible: !im.visible });
    });
  }
  const btnRefCal = document.getElementById('btnRefImgCalibrate');
  if (btnRefCal) {
    btnRefCal.addEventListener('click', () => {
      if (state.selectedRefImageId) startCalibrateRefImage(state.selectedRefImageId);
    });
  }
  const btnRefAuto = document.getElementById('btnRefImgAutoScale');
  if (btnRefAuto) {
    btnRefAuto.addEventListener('click', () => {
      if (state.selectedRefImageId) autoScaleRefImage(state.selectedRefImageId, 'auto');
    });
  }
  const selRefPreset = document.getElementById('selRefImgScalePreset');
  if (selRefPreset) {
    selRefPreset.addEventListener('change', () => {
      const val = selRefPreset.value;
      selRefPreset.value = '';
      if (val && state.selectedRefImageId) autoScaleRefImage(state.selectedRefImageId, val);
    });
  }
  const inRefW = document.getElementById('inRefImgWidthM');
  if (inRefW) {
    inRefW.addEventListener('change', () => {
      const v = parseFloat(inRefW.value);
      if (state.selectedRefImageId && Number.isFinite(v) && v >= 0.5) {
        updateRefImage(state.selectedRefImageId, { widthM: v, scaleNote: `Manual (${v.toFixed(1)}m)` });
      }
    });
  }
  const rngRefOp = document.getElementById('rngRefImgOpacity');
  if (rngRefOp) {
    rngRefOp.addEventListener('input', () => {
      if (state.selectedRefImageId) updateRefImage(state.selectedRefImageId, { opacity: parseFloat(rngRefOp.value) }, { silentUndo: true });
    });
  }
  const inRefRot = document.getElementById('inRefImgRot');
  if (inRefRot) {
    inRefRot.addEventListener('change', () => {
      if (state.selectedRefImageId) updateRefImage(state.selectedRefImageId, { rotDeg: parseFloat(inRefRot.value) || 0 });
    });
  }
  const btnRefLock = document.getElementById('btnRefImgLock');
  if (btnRefLock) {
    btnRefLock.addEventListener('click', () => {
      const im = (state.refImages || []).find(x => x.id === state.selectedRefImageId);
      if (im) updateRefImage(im.id, { locked: !im.locked });
    });
  }
  const btnRefFront = document.getElementById('btnRefImgFront');
  if (btnRefFront) {
    btnRefFront.addEventListener('click', () => {
      if (state.selectedRefImageId) bringRefImageFront(state.selectedRefImageId);
    });
  }
  const btnRefBack = document.getElementById('btnRefImgBack');
  if (btnRefBack) {
    btnRefBack.addEventListener('click', () => {
      if (state.selectedRefImageId) sendRefImageBack(state.selectedRefImageId);
    });
  }
  const btnRefCrop = document.getElementById('btnRefImgCrop');
  if (btnRefCrop) {
    btnRefCrop.addEventListener('click', () => {
      if (state.selectedRefImageId) toggleRefImageCrop(state.selectedRefImageId);
    });
  }
  const btnRefResetCrop = document.getElementById('btnRefImgResetCrop');
  if (btnRefResetCrop) {
    btnRefResetCrop.addEventListener('click', () => {
      if (state.selectedRefImageId) resetRefImageCrop(state.selectedRefImageId);
    });
  }
  const btnRefDel = document.getElementById('btnRefImgDelete');
  if (btnRefDel) {
    btnRefDel.addEventListener('click', () => {
      if (state.selectedRefImageId) deleteRefImage(state.selectedRefImageId);
    });
  }

  // Close Saved Views popovers when clicking elsewhere
  document.addEventListener('pointerdown', (e) => {
    if (e.target && e.target.closest && (e.target.closest('.views-popover') || e.target.closest('.vp-tag-btn') || e.target.closest('#btnSecCutFillOpts'))) return;
    closeAllViewsPopovers();
  });

  // Global slider Shift-precision & mouse wheel control (when slider is clicked/focused)
  let _activeSliderEl = null;
  document.addEventListener('pointerdown', (e) => {
    const el = e.target;
    if (el && el.tagName === 'INPUT' && el.type === 'range') {
      _activeSliderEl = el;
      el.focus();
      if (!el.dataset.baseStep) el.dataset.baseStep = el.step || '1';
      if (e.shiftKey || e.altKey) {
        const b = parseFloat(el.dataset.baseStep) || 1;
        el.step = String(Math.max(0.01, b * 0.1));
      } else {
        el.step = el.dataset.baseStep;
      }
    } else {
      _activeSliderEl = null;
    }
  });
  window.addEventListener('keydown', (e) => {
    if ((e.key === 'Shift' || e.key === 'Alt') && _activeSliderEl && _activeSliderEl.dataset.baseStep) {
      const b = parseFloat(_activeSliderEl.dataset.baseStep) || 1;
      _activeSliderEl.step = String(Math.max(0.01, b * 0.1));
    }
  });
  window.addEventListener('keyup', (e) => {
    if ((e.key === 'Shift' || e.key === 'Alt') && _activeSliderEl && _activeSliderEl.dataset.baseStep) {
      _activeSliderEl.step = _activeSliderEl.dataset.baseStep;
    }
  });
  window.addEventListener('pointerup', () => {
    if (_activeSliderEl && _activeSliderEl.dataset.baseStep) {
      _activeSliderEl.step = _activeSliderEl.dataset.baseStep;
    }
    _activeSliderEl = null;
  });
  document.addEventListener('wheel', (e) => {
    const el = e.target;
    if (!el || el.tagName !== 'INPUT' || el.type !== 'range') return;
    if (document.activeElement !== el && _activeSliderEl !== el) return;
    e.preventDefault();
    if (!el.dataset.baseStep) el.dataset.baseStep = el.step || '1';
    const baseStep = parseFloat(el.dataset.baseStep) || 1;
    const mult = (e.shiftKey || e.altKey) ? 0.1 : (e.ctrlKey ? 5 : 1);
    const delta = (e.deltaY < 0 ? 1 : -1) * baseStep * mult;
    const min = el.min !== '' ? parseFloat(el.min) : -Infinity;
    const max = el.max !== '' ? parseFloat(el.max) : Infinity;
    const cur = parseFloat(el.value) || 0;
    const next = Math.max(min, Math.min(max, Math.round((cur + delta) * 1000) / 1000));
    el.step = String(Math.min(baseStep, baseStep * mult));
    el.value = String(next);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }, { passive: false });
  const rmBtnEl = document.getElementById('btnRenderMode');
  if (rmBtnEl) {
    rmBtnEl.addEventListener('click', () => {
      setRenderMode(state.renderMode === 'presentation' ? 'performance' : 'presentation');
    });
  }
  const syncBtnEl = document.getElementById('btnManualSync');
  if (syncBtnEl) syncBtnEl.addEventListener('click', triggerManualSync);
  const btnOpenRoombook = document.getElementById('btnOpenRoombook');
  const roombookModal = document.getElementById('roombookModal');
  const roombookFrame = document.getElementById('roombookPdfFrame');
  const btnCloseRoombook = document.getElementById('btnCloseRoombookModal');
  if (btnOpenRoombook && roombookModal) {
    btnOpenRoombook.addEventListener('click', () => {
      if (roombookFrame && !roombookFrame.getAttribute('src')) {
        roombookFrame.setAttribute('src', roombookFrame.dataset.src || 'assets/MM26WS_Groundwork_Roombook_clean.pdf#view=FitH');
      }
      roombookModal.classList.add('open');
    });
  }
  if (btnCloseRoombook && roombookModal) {
    btnCloseRoombook.addEventListener('click', () => roombookModal.classList.remove('open'));
  }
  if (roombookModal) {
    roombookModal.addEventListener('click', (e) => {
      if (e.target === roombookModal) roombookModal.classList.remove('open');
    });
  }

  const btn3dBoxEl = document.getElementById('btn3dBoxSelect');
  if (btn3dBoxEl) {
    btn3dBoxEl.addEventListener('click', () => {
      if (view3D.setBoxSelectMode) view3D.setBoxSelectMode(!view3D.boxSelectMode);
      updateTopBarMetrics();
      toast(view3D.boxSelectMode ? '3D Box Select ON (L→R Window / R→L Crossing)' : '3D Orbit Mode ON');
    });
  }
  document.querySelectorAll('#sectionTypeSwitch .seg-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      state.sectionDrawMode = ['offset', 'aligned'].includes(btn.dataset.smode) ? btn.dataset.smode : 'straight';
      planView.secPolyDraft = [];
      refreshAll();
    });
  });
  document.querySelectorAll('#terrainShapeSwitch .seg-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      state.terrainDrawShape = btn.dataset.shape === 'poly' ? 'poly' : 'rect';
      planView.polyDraft = [];
      refreshAll();
    });
  });
  document.querySelectorAll('#waterModeSwitch .seg-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      state.waterDrawMode = btn.dataset.wmode === 'node' ? 'node' : 'line';
      planView.waterDraft = [];
      refreshAll();
    });
  });
  const selWLineEl = document.getElementById('selWaterLineKind');
  if (selWLineEl) {
    selWLineEl.addEventListener('change', (e) => {
      state.waterLineKind = e.target.value;
      refreshAll();
    });
  }
  const selWNodeEl = document.getElementById('selWaterNodeKind');
  if (selWNodeEl) {
    selWNodeEl.addEventListener('change', (e) => {
      state.waterNodeKind = e.target.value;
      refreshAll();
    });
  }

  document.getElementById('btnToggleRectDims').addEventListener('click', () => {
    state.layers.rectDims = !state.layers.rectDims;
    refreshAll();
    toast(state.layers.rectDims ? 'Rectangle Dimensions ON' : 'Rectangle Dimensions OFF');
  });
  function toggleAnnotationsLayer() {
    state.layers.annotations = !state.layers.annotations;
    refreshAll();
    toast(state.layers.annotations ? 'Annotations ON' : 'Annotations OFF');
  }
  document.getElementById('btnPlanAnnToggle').addEventListener('click', toggleAnnotationsLayer);
  document.getElementById('btnSecAnnToggle').addEventListener('click', toggleAnnotationsLayer);
  const btnSecCf = document.getElementById('btnSecCutFillToggle');
  if (btnSecCf) {
    btnSecCf.addEventListener('click', () => {
      state.layers.sectionCutFill = state.layers.sectionCutFill === false;
      refreshAll();
      const pop = document.getElementById('secCutFillPopover');
      if (pop && pop.style.display !== 'none') renderSecCutFillPopover();
      toast(state.layers.sectionCutFill ? 'Section Cut & Fill ON' : 'Section Cut & Fill OFF (Simple)');
    });
  }
  const btnSecCfOpts = document.getElementById('btnSecCutFillOpts');
  if (btnSecCfOpts) {
    btnSecCfOpts.addEventListener('click', (e) => {
      e.stopPropagation();
      toggleSecCutFillPopover();
    });
  }

  document.getElementById('btnPlanFit').addEventListener('click', () => planView.fitSite());
  document.getElementById('btn3dFit').addEventListener('click', () => view3D.fitSite());
  document.getElementById('btnSecFit').addEventListener('click', () => sectionView.fitSection());
  document.getElementById('btnSecFlip').addEventListener('click', () => {
    const p = getActivePlane();
    if (p) updateActivePlane({ flipped: !p.flipped });
  });
  document.getElementById('btn3dClipToggle').addEventListener('click', () => {
    const p = getActivePlane();
    if (p) updateActivePlane({ enabled: !p.enabled });
  });
  document.getElementById('btn3dTranslucent').addEventListener('click', () => {
    state.layers.translucentTerrain = !state.layers.translucentTerrain;
    refreshAll();
  });
  const btn3dArctic = document.getElementById('btn3dArcticToggle');
  if (btn3dArctic) {
    btn3dArctic.addEventListener('click', () => {
      set3DDisplayMode(state.view3dDisplayMode === 'arctic' ? 'shaded' : 'arctic');
    });
  }

  // Theme Toggle
  document.getElementById('btnTheme').addEventListener('click', () => {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    refreshAll();
  });

  // Centered Project / Export, Shortcuts, Custom Bubble & Split Mass Modals
  const projectModal = document.getElementById('projectModal');
  const scaledExportModal = document.getElementById('scaledExportModal');
  const shortcutsModal = document.getElementById('shortcutsModal');
  const customBubbleModal = document.getElementById('customBubbleModal');
  const splitMassModal = document.getElementById('splitMassModal');
  const cbColorInput = document.getElementById('cbColor');
  const cbColorHex = document.getElementById('cbColorHex');
  const cbSwatches = document.getElementById('cbSwatches');

  function syncCbSwatches(hex) {
    cbColorInput.value = hex;
    cbColorHex.textContent = hex;
    cbSwatches.querySelectorAll('.swatch-btn').forEach(b => {
      b.classList.toggle('active', b.dataset.swatch.toLowerCase() === hex.toLowerCase());
    });
  }
  if (cbSwatches) {
    cbSwatches.innerHTML = prog.CUSTOM_SWATCHES.map(hex =>
      `<button type="button" class="swatch-btn" data-swatch="${hex}" style="background:${hex};" title="${hex}"></button>`
    ).join('');
    cbSwatches.querySelectorAll('.swatch-btn').forEach(b => {
      b.addEventListener('click', () => syncCbSwatches(b.dataset.swatch));
    });
    cbColorInput.addEventListener('input', (e) => syncCbSwatches(e.target.value));
  }

  function closeAllModals() {
    projectModal.classList.remove('open');
    if (scaledExportModal) scaledExportModal.classList.remove('open');
    shortcutsModal.classList.remove('open');
    customBubbleModal.classList.remove('open');
    if (splitMassModal) splitMassModal.classList.remove('open');
  }
  function openProjectModal() { closeAllModals(); projectModal.classList.add('open'); }
  function closeProjectModal() { projectModal.classList.remove('open'); }

  const EXPORT_PAPERS = {
    A4: { w: 210, h: 297, label: 'A4' },
    A3: { w: 297, h: 420, label: 'A3' },
    A2: { w: 420, h: 594, label: 'A2' },
    A1: { w: 594, h: 841, label: 'A1' },
    A0: { w: 841, h: 1189, label: 'A0' }
  };
  const scaledExportCfg = {
    view: 'plan',
    format: 'svg',
    scale: 500,
    paper: 'A3',
    orient: 'landscape',
    centerMode: 'view',
    dpi: 300,
    includeTitleBlock: true,
    lightPaper: false
  };
  let _crc32Table = null;
  function injectPngDpi(arrayBuffer, dpi) {
    const src = new Uint8Array(arrayBuffer);
    if (src.length < 33) return new Blob([src], { type: 'image/png' });
    if (!_crc32Table) {
      _crc32Table = new Uint32Array(256);
      for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
        _crc32Table[n] = c >>> 0;
      }
    }
    const ppm = Math.max(1, Math.round((Number(dpi) || 300) / 0.0254));
    const chunk = new Uint8Array(21);
    const dv = new DataView(chunk.buffer);
    dv.setUint32(0, 9, false);
    chunk[4] = 0x70; chunk[5] = 0x48; chunk[6] = 0x59; chunk[7] = 0x73; // 'pHYs'
    dv.setUint32(8, ppm, false);
    dv.setUint32(12, ppm, false);
    chunk[16] = 1; // meter
    let crc = 0xffffffff;
    for (let i = 4; i < 17; i++) crc = _crc32Table[(crc ^ chunk[i]) & 0xff] ^ (crc >>> 8);
    dv.setUint32(17, (crc ^ 0xffffffff) >>> 0, false);

    const out = new Uint8Array(src.length + 21);
    out.set(src.subarray(0, 33), 0);
    out.set(chunk, 33);
    out.set(src.subarray(33), 54);
    return new Blob([out], { type: 'image/png' });
  }

  function computeScaledExportSpec(cfg = scaledExportCfg) {
    const c = { ...scaledExportCfg, ...(cfg || {}) };
    const view = c.view === 'section' ? 'section' : 'plan';
    const scale = Math.max(10, Math.min(10000, Number(c.scale) || 500));
    const mmPerM = 1000 / scale;

    let pageWmm = 420, pageHmm = 297, paperLabel = 'A3 Landscape';
    if (c.paper === 'FIT') {
      const vpCanvas = view === 'section' ? sectionView.canvas : planView.canvas;
      const vpCam = view === 'section' ? sectionView.cam : planView.cam;
      const cw = (vpCanvas && vpCanvas.clientWidth) || 900;
      const ch = (vpCanvas && vpCanvas.clientHeight) || 520;
      const vw = cw / Math.max(0.2, vpCam.pxPerM);
      const vh = ch / Math.max(0.2, vpCam.pxPerM);
      pageWmm = Math.max(80, Math.round(vw * mmPerM * 100) / 100);
      pageHmm = Math.max(60, Math.round(vh * mmPerM * 100) / 100);
      paperLabel = 'Fit Current View';
    } else {
      const base = EXPORT_PAPERS[c.paper] || EXPORT_PAPERS.A3;
      const isPort = c.orient === 'portrait';
      pageWmm = isPort ? base.w : base.h;
      pageHmm = isPort ? base.h : base.w;
      paperLabel = `${base.label} ${isPort ? 'Portrait' : 'Landscape'}`;
    }

    const sb = window.GROUNDWORK_SITE.meta.siteBounds;
    let cx = planView.cam.cx, cy = planView.cam.cy;
    let cs = sectionView.cam.cs, cz = sectionView.cam.cz;
    if (c.centerMode === 'site') {
      cx = (sb.minX + sb.maxX) * 0.5;
      cy = (sb.minY + sb.maxY) * 0.5;
      const plane = getActivePlane();
      if (plane) {
        const { pts } = eng.sliceTerrainAlongPlane(plane, 85, 1.0);
        let minZ = Infinity, maxZ = -Infinity;
        for (const p of pts) {
          if (p.z < minZ) minZ = p.z;
          if (p.z > maxZ) maxZ = p.z;
        }
        for (const v of state.volumes) {
          const dims = eng.getEffectiveDims(v, state.useGross);
          const roof = eng.getRoofSpec(v);
          const apexRise = eng.getRoofApexRise(dims, roof);
          if (v.zBase < minZ) minZ = v.zBase;
          if (v.zBase + dims.totalHeight + apexRise > maxZ) maxZ = v.zBase + dims.totalHeight + apexRise;
        }
        cs = 0;
        cz = Number.isFinite(minZ) ? (minZ + maxZ) * 0.5 + 1.5 : sectionView.cam.cz;
      }
    }

    const cssPxPerMm = 96 / 25.4;
    const logicalW = pageWmm * cssPxPerMm;
    const logicalH = pageHmm * cssPxPerMm;
    const dpi = Math.max(72, Math.min(600, Number(c.dpi) || 300));
    const rawDpr = dpi / 96;
    const dpr = Math.min(rawDpr, 8192 / Math.max(logicalW, logicalH));
    const effectiveDpi = Math.round(dpr * 96);

    return {
      ...c,
      view,
      scale,
      mmPerM,
      pageWmm,
      pageHmm,
      paperLabel,
      worldW: pageWmm / mmPerM,
      worldH: pageHmm / mmPerM,
      cx, cy, cs, cz,
      dpi,
      effectiveDpi,
      clamped: effectiveDpi < dpi - 1,
      widthPx: Math.max(1, Math.round(logicalW * dpr)),
      heightPx: Math.max(1, Math.round(logicalH * dpr))
    };
  }

  function renderScaledExportPreview() {
    if (!scaledExportModal) return;
    const spec = computeScaledExportSpec(scaledExportCfg);
    const covEl = document.getElementById('seCoverageText');
    const dpiWrap = document.getElementById('seDpiWrap');
    const orientWrap = document.getElementById('seOrientSwitch');
    const runBtn = document.getElementById('btnRunScaledExport');
    const secTab = document.getElementById('seSecTabBtn');
    const plane = getActivePlane();
    if (secTab && plane) secTab.textContent = `Section ${plane.name}–${plane.name}'`;
    if (dpiWrap) dpiWrap.style.display = spec.format === 'png' ? '' : 'none';
    if (orientWrap) orientWrap.style.opacity = spec.paper === 'FIT' ? '0.45' : '1';
    if (runBtn) {
      runBtn.textContent = spec.format === 'png'
        ? 'Export Scaled PNG'
        : (spec.format === 'pdf' ? 'Print / Save PDF' : 'Export Scaled SVG');
    }
    if (covEl) {
      const pngNote = spec.format === 'png'
        ? ` · ${spec.widthPx}×${spec.heightPx} px @ ${spec.effectiveDpi} DPI${spec.clamped ? ' (clamped)' : ''}`
        : '';
      covEl.textContent = `Sheet: ${spec.pageWmm.toFixed(0)}×${spec.pageHmm.toFixed(0)} mm (${spec.paperLabel}) · Scale 1:${spec.scale} (1 m = ${spec.mmPerM.toFixed(2)} mm) · Covers ${spec.worldW.toFixed(1)} × ${spec.worldH.toFixed(1)} m${pngNote}`;
    }

    const cvs = document.getElementById('sePreviewCanvas');
    if (!cvs) return;
    const ctx = cvs.getContext('2d');
    const cw = cvs.width, ch = cvs.height;
    const isDark = state.theme === 'dark';
    ctx.clearRect(0, 0, cw, ch);
    ctx.fillStyle = isDark ? '#181715' : '#f0ede5';
    ctx.fillRect(0, 0, cw, ch);

    const kFit = Math.min((cw - 24) / spec.pageWmm, (ch - 18) / spec.pageHmm);
    const sw = spec.pageWmm * kFit;
    const sh = spec.pageHmm * kFit;
    const sx = (cw - sw) * 0.5;
    const sy = (ch - sh) * 0.5;

    // Sheet background + 6mm border
    ctx.fillStyle = spec.lightPaper ? '#ffffff' : (isDark ? '#21201d' : '#fcfbf8');
    ctx.strokeStyle = isDark ? '#504b42' : '#bdb5a5';
    ctx.lineWidth = 1;
    ctx.fillRect(sx, sy, sw, sh);
    ctx.strokeRect(sx, sy, sw, sh);

    ctx.save();
    ctx.beginPath();
    ctx.rect(sx, sy, sw, sh);
    ctx.clip();

    if (spec.includeTitleBlock) {
      const m = 6 * kFit;
      ctx.strokeStyle = isDark && !spec.lightPaper ? '#6d685f' : '#9c9587';
      ctx.lineWidth = 0.7;
      ctx.strokeRect(sx + m, sy + m, sw - m * 2, sh - m * 2);
    }

    const pxPerMPrev = spec.mmPerM * kFit;
    if (spec.view === 'plan') {
      const rRad = ((state.planRotationDeg || 0) * Math.PI) / 180;
      const cR = Math.cos(rRad), sR = Math.sin(rRad);
      const toP = (wx, wy) => {
        const dx = wx - spec.cx, dy = wy - spec.cy;
        const rx = dx * cR - dy * sR;
        const ry = dx * sR + dy * cR;
        return { x: sx + sw * 0.5 + rx * pxPerMPrev, y: sy + sh * 0.5 - ry * pxPerMPrev };
      };
      const sbPts = window.GROUNDWORK_SITE.siteBoundary || [];
      if (sbPts.length >= 3) {
        ctx.beginPath();
        sbPts.forEach((pt, idx) => {
          const q = toP(pt[0], pt[1]);
          if (idx === 0) ctx.moveTo(q.x, q.y);
          else ctx.lineTo(q.x, q.y);
        });
        ctx.closePath();
        ctx.fillStyle = 'rgba(108, 134, 105, 0.14)';
        ctx.strokeStyle = isDark && !spec.lightPaper ? '#d4cec0' : '#4a453c';
        ctx.lineWidth = 0.9;
        ctx.fill();
        ctx.stroke();
      }
      for (const vol of state.volumes) {
        const dims = eng.getEffectiveDims(vol, state.useGross);
        const q = toP(vol.x, vol.y);
        const pw = dims.w * pxPerMPrev, pd = dims.d * pxPerMPrev;
        ctx.save();
        ctx.translate(q.x, q.y);
        ctx.rotate(-((vol.rot || 0) + rRad));
        ctx.fillStyle = prog.getSpaceStyle(vol).color;
        ctx.globalAlpha = 0.72;
        ctx.fillRect(-pw * 0.5, -pd * 0.5, pw, pd);
        ctx.restore();
      }
    } else if (plane) {
      const toSP = (s, z) => ({
        x: sx + sw * 0.5 + (s - spec.cs) * pxPerMPrev,
        y: sy + sh * 0.5 - (z - spec.cz) * pxPerMPrev
      });
      const halfSpan = Math.max(80, Math.min(260, spec.worldW * 0.55 + Math.abs(spec.cs)));
      const { pts } = eng.sliceTerrainAlongPlane(plane, halfSpan, 1.0);
      if (pts.length > 1) {
        ctx.beginPath();
        pts.forEach((p, i) => {
          const q = toSP(p.s, p.z);
          if (i === 0) ctx.moveTo(q.x, q.y);
          else ctx.lineTo(q.x, q.y);
        });
        ctx.strokeStyle = isDark && !spec.lightPaper ? '#cbc4b7' : '#4e483e';
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
      for (const vol of state.volumes) {
        const sl = eng.sliceVolumeWithPlane(vol, plane, state.useGross, plane.projDepth || 18);
        if (!sl || sl.kind !== 'cut') continue;
        const p1 = toSP(sl.sMin, sl.zTop);
        const p2 = toSP(sl.sMax, sl.zBase);
        ctx.fillStyle = prog.getSpaceStyle(vol).color;
        ctx.globalAlpha = 0.72;
        ctx.fillRect(p1.x, p1.y, Math.max(2, p2.x - p1.x), Math.max(2, p2.y - p1.y));
        ctx.globalAlpha = 1;
      }
    }
    ctx.restore();
  }

  function buildScaledSVG(cfg = scaledExportCfg) {
    const spec = computeScaledExportSpec(cfg);
    if (spec.view === 'section') {
      return sectionView.exportSVG({
        scale: spec.scale,
        pageWmm: spec.pageWmm,
        pageHmm: spec.pageHmm,
        cs: spec.cs,
        cz: spec.cz,
        includeTitleBlock: spec.includeTitleBlock,
        lightPaper: spec.lightPaper,
        paperLabel: spec.paperLabel
      });
    }
    return planView.exportSVG({
      scale: spec.scale,
      pageWmm: spec.pageWmm,
      pageHmm: spec.pageHmm,
      cx: spec.cx,
      cy: spec.cy,
      includeTitleBlock: spec.includeTitleBlock,
      lightPaper: spec.lightPaper,
      paperLabel: spec.paperLabel
    });
  }

  function buildScaledPNGBlob(cfg = scaledExportCfg) {
    const spec = computeScaledExportSpec(cfg);
    const rendered = spec.view === 'section'
      ? sectionView.renderScaledCanvas({
        scale: spec.scale,
        pageWmm: spec.pageWmm,
        pageHmm: spec.pageHmm,
        cs: spec.cs,
        cz: spec.cz,
        dpi: spec.dpi,
        includeTitleBlock: spec.includeTitleBlock,
        lightPaper: spec.lightPaper,
        paperLabel: spec.paperLabel
      })
      : planView.renderScaledCanvas({
        scale: spec.scale,
        pageWmm: spec.pageWmm,
        pageHmm: spec.pageHmm,
        cx: spec.cx,
        cy: spec.cy,
        dpi: spec.dpi,
        includeTitleBlock: spec.includeTitleBlock,
        lightPaper: spec.lightPaper,
        paperLabel: spec.paperLabel
      });
    return new Promise((resolve, reject) => {
      rendered.canvas.toBlob(async (rawBlob) => {
        if (!rawBlob) return reject(new Error('Failed to encode scaled PNG'));
        const buf = await rawBlob.arrayBuffer();
        const blob = injectPngDpi(buf, rendered.effectiveDpi);
        resolve({ blob, spec, effectiveDpi: rendered.effectiveDpi, widthPx: rendered.widthPx, heightPx: rendered.heightPx });
      }, 'image/png');
    });
  }

  function printScaledSheet(cfg = scaledExportCfg) {
    const spec = computeScaledExportSpec(cfg);
    const svg = buildScaledSVG(spec);
    const frame = document.createElement('iframe');
    frame.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden;';
    document.body.appendChild(frame);
    const doc = frame.contentDocument || frame.contentWindow.document;
    doc.open();
    doc.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>Groundwork ${spec.view} 1:${spec.scale}</title><style>@page{size:${spec.pageWmm.toFixed(2)}mm ${spec.pageHmm.toFixed(2)}mm;margin:0;}html,body{margin:0;padding:0;width:${spec.pageWmm.toFixed(2)}mm;height:${spec.pageHmm.toFixed(2)}mm;overflow:hidden;background:#fff;}svg{display:block;width:${spec.pageWmm.toFixed(2)}mm;height:${spec.pageHmm.toFixed(2)}mm;}</style></head><body>${svg}</body></html>`);
    doc.close();
    setTimeout(() => {
      try {
        frame.contentWindow.focus();
        frame.contentWindow.print();
      } finally {
        setTimeout(() => frame.remove(), 1500);
      }
    }, 100);
  }

  async function runScaledExport() {
    const spec = computeScaledExportSpec(scaledExportCfg);
    const plane = getActivePlane();
    const tag = spec.view === 'section'
      ? `section-${(plane ? plane.name : 'A').toLowerCase()}`
      : 'plan';
    const baseName = `groundwork-${tag}-1to${spec.scale}-${spec.paper.toLowerCase()}`;
    if (spec.format === 'svg') {
      const svg = buildScaledSVG(spec);
      downloadBlob(new Blob([svg], { type: 'image/svg+xml' }), `${baseName}.svg`);
      closeScaledExportModal();
      toast(`Exported Scaled SVG (1:${spec.scale} · ${spec.paperLabel})`);
    } else if (spec.format === 'png') {
      try {
        const res = await buildScaledPNGBlob(spec);
        downloadBlob(res.blob, `${baseName}-${res.effectiveDpi}dpi.png`);
        closeScaledExportModal();
        toast(`Exported Scaled PNG (1:${spec.scale} · ${res.widthPx}×${res.heightPx}px @ ${res.effectiveDpi} DPI)`);
      } catch (err) {
        toast('Scaled PNG export failed');
      }
    } else {
      closeScaledExportModal();
      printScaledSheet(spec);
      toast(`Opened Print / PDF sheet (1:${spec.scale} · ${spec.paperLabel})`);
    }
  }

  function syncScaledExportUI() {
    if (!scaledExportModal) return;
    scaledExportModal.querySelectorAll('[data-se-view]').forEach(b => b.classList.toggle('active', b.dataset.seView === scaledExportCfg.view));
    scaledExportModal.querySelectorAll('[data-se-fmt]').forEach(b => b.classList.toggle('active', b.dataset.seFmt === scaledExportCfg.format));
    scaledExportModal.querySelectorAll('[data-se-scale]').forEach(b => b.classList.toggle('active', Number(b.dataset.seScale) === Number(scaledExportCfg.scale)));
    scaledExportModal.querySelectorAll('[data-se-orient]').forEach(b => b.classList.toggle('active', b.dataset.seOrient === scaledExportCfg.orient));
    scaledExportModal.querySelectorAll('[data-se-center]').forEach(b => b.classList.toggle('active', b.dataset.seCenter === scaledExportCfg.centerMode));
    scaledExportModal.querySelectorAll('[data-se-dpi]').forEach(b => b.classList.toggle('active', Number(b.dataset.seDpi) === Number(scaledExportCfg.dpi)));
    const inSc = document.getElementById('inSeScale');
    if (inSc && document.activeElement !== inSc) inSc.value = String(scaledExportCfg.scale);
    const selP = document.getElementById('selSePaper');
    if (selP) selP.value = scaledExportCfg.paper;
    const chkTb = document.getElementById('chkSeTitleBlock');
    if (chkTb) chkTb.checked = !!scaledExportCfg.includeTitleBlock;
    const chkLp = document.getElementById('chkSeLightPaper');
    if (chkLp) chkLp.checked = !!scaledExportCfg.lightPaper;
    renderScaledExportPreview();
  }

  function openScaledExportModal(preferredView = null) {
    closeAllModals();
    if (preferredView === 'plan' || preferredView === 'section') {
      scaledExportCfg.view = preferredView;
    } else {
      scaledExportCfg.view = state.layout === 'section' ? 'section' : 'plan';
    }
    scaledExportCfg.lightPaper = state.theme === 'dark';
    if (scaledExportModal) scaledExportModal.classList.add('open');
    syncScaledExportUI();
  }
  function closeScaledExportModal() {
    if (scaledExportModal) scaledExportModal.classList.remove('open');
  }
  function toggleShortcutsModal() {
    const wasOpen = shortcutsModal.classList.contains('open');
    closeAllModals();
    if (!wasOpen) shortcutsModal.classList.add('open');
  }
  function openCustomBubbleModal() {
    closeAllModals();
    document.getElementById('cbName').value = '';
    document.getElementById('cbRef').value = 'U' + state.nextCustomNum;
    document.getElementById('cbDesc').value = '';
    document.getElementById('cbArea').value = '40';
    document.getElementById('cbAreaLocked').checked = true;
    document.getElementById('cbFloors').value = '1';
    document.getElementById('cbFloorH').value = String(prog.DEFAULT_FLOOR_HEIGHT);
    const cbRoofSel = document.getElementById('cbRoofType');
    if (cbRoofSel) cbRoofSel.value = 'flat';
    syncCbSwatches(prog.CUSTOM_SWATCHES[(state.nextCustomNum - 1) % prog.CUSTOM_SWATCHES.length]);
    customBubbleModal.classList.add('open');
    setTimeout(() => document.getElementById('cbName').focus(), 20);
  }
  function closeCustomBubbleModal() { customBubbleModal.classList.remove('open'); }

  document.getElementById('btnAddCustomBubble').addEventListener('click', openCustomBubbleModal);
  document.getElementById('btnCloseCustomModal').addEventListener('click', closeCustomBubbleModal);
  document.getElementById('btnCancelCustomModal').addEventListener('click', closeCustomBubbleModal);
  customBubbleModal.addEventListener('click', (e) => {
    if (e.target === customBubbleModal) closeCustomBubbleModal();
  });
  document.getElementById('customBubbleForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const name = document.getElementById('cbName').value;
    const ref = document.getElementById('cbRef').value;
    const note = document.getElementById('cbDesc').value;
    const customColor = cbColorInput.value;
    const area = parseFloat(document.getElementById('cbArea').value) || 40;
    const areaLocked = document.getElementById('cbAreaLocked').checked;
    const floors = parseInt(document.getElementById('cbFloors').value, 10) || 1;
    const floorHeight = parseFloat(document.getElementById('cbFloorH').value) || prog.DEFAULT_FLOOR_HEIGHT;
    const roofType = document.getElementById('cbRoofType') ? document.getElementById('cbRoofType').value : 'flat';
    closeCustomBubbleModal();
    createCustomBubble({ name, ref, note, customColor, area, areaLocked, floors, floorHeight, roofType });
  });

  // Split Mass Modal logic
  let _splitModalState = {
    volId: null,
    totalArea: 36,
    baseRef: 'B5',
    baseShort: 'Sanitary',
    count: 2,
    dir: 'auto',
    parts: []
  };

  function _computeSplitPreviewIndices(vol, count) {
    const rootId = vol.splitRootId || vol.id;
    const used = new Set();
    for (const v of state.volumes) {
      if (v.id !== vol.id && v.splitRootId === rootId && Number.isFinite(Number(v.splitIndex))) {
        used.add(Number(v.splitIndex));
      }
    }
    const nextIdx = () => { let k = 1; while (used.has(k)) k++; used.add(k); return k; };
    const out = [];
    if (vol.splitRootId && Number.isFinite(Number(vol.splitIndex)) && !used.has(Number(vol.splitIndex))) {
      used.add(Number(vol.splitIndex));
      out.push(Number(vol.splitIndex));
    } else {
      out.push(nextIdx());
    }
    for (let i = 1; i < count; i++) out.push(nextIdx());
    return out;
  }

  function _buildEqualSplitParts(vol, count) {
    const total = Math.max(2, Math.round(vol.area * 10) / 10);
    const idxs = _computeSplitPreviewIndices(vol, count);
    const baseShort = vol.baseShort || vol.short || vol.ref;
    const baseRef = vol.baseRef || String(vol.ref || vol.id).split('.')[0];
    const each = Math.round((total / count) * 10) / 10;
    const parts = [];
    let running = 0;
    for (let i = 0; i < count; i++) {
      const a = i === count - 1 ? Math.max(1, Math.round((total - running) * 10) / 10) : Math.max(1, each);
      running += a;
      parts.push({
        ref: `${baseRef}.${idxs[i]}`,
        label: `${baseShort} ${idxs[i]}`,
        area: a
      });
    }
    return parts;
  }

  function _updateSplitTotalIndicator() {
    const lbl = document.getElementById('lblSplitTotalCheck');
    if (!lbl) return;
    const sum = _splitModalState.parts.reduce((s, p) => s + (Number(p.area) || 0), 0);
    const target = _splitModalState.totalArea;
    lbl.textContent = `${sum.toFixed(1)} / ${target.toFixed(1)} m²`;
    const match = Math.abs(sum - target) < 0.25;
    lbl.classList.toggle('ok', match);
    lbl.classList.toggle('warn', !match);
  }

  function _renderSplitPartsRows() {
    const listEl = document.getElementById('splitPartsList');
    if (!listEl) return;
    const totalSum = Math.max(1, _splitModalState.parts.reduce((s, p) => s + (Number(p.area) || 0), 0));
    listEl.innerHTML = _splitModalState.parts.map((p, idx) => {
      const pct = Math.round(((Number(p.area) || 0) / totalSum) * 100);
      return `
        <div class="split-part-row">
          <span class="split-part-ref">${escapeHtml(p.ref)}</span>
          <input type="text" data-splitlabel="${idx}" value="${escapeHtml(p.label)}" placeholder="Part label" />
          <input type="number" data-splitarea="${idx}" min="1" max="5000" step="0.5" value="${p.area.toFixed(1)}" />
          <span class="split-part-pct" data-splitpct="${idx}">${pct}%</span>
        </div>
      `;
    }).join('');

    listEl.querySelectorAll('[data-splitlabel]').forEach(inp => {
      inp.addEventListener('input', (e) => {
        const i = parseInt(inp.dataset.splitlabel, 10);
        if (_splitModalState.parts[i]) _splitModalState.parts[i].label = e.target.value;
      });
    });

    listEl.querySelectorAll('[data-splitarea]').forEach(inp => {
      inp.addEventListener('input', (e) => {
        const i = parseInt(inp.dataset.splitarea, 10);
        const val = Math.max(1, parseFloat(e.target.value) || 1);
        const parts = _splitModalState.parts;
        if (!parts[i]) return;
        parts[i].area = Math.round(val * 10) / 10;

        const keepTotal = document.getElementById('chkSplitKeepTotal') && document.getElementById('chkSplitKeepTotal').checked;
        if (keepTotal && parts.length >= 2) {
          const others = parts.map((_, j) => j).filter(j => j !== i);
          const remaining = Math.max(others.length, Math.round((_splitModalState.totalArea - parts[i].area) * 10) / 10);
          const othersSum = others.reduce((s, j) => s + parts[j].area, 0);
          let assigned = 0;
          others.forEach((j, k) => {
            if (k === others.length - 1) {
              parts[j].area = Math.max(1, Math.round((remaining - assigned) * 10) / 10);
            } else {
              const share = othersSum > 0 ? (parts[j].area / othersSum) : (1 / others.length);
              parts[j].area = Math.max(1, Math.round(remaining * share * 10) / 10);
              assigned += parts[j].area;
            }
            const otherInp = listEl.querySelector(`[data-splitarea="${j}"]`);
            if (otherInp && document.activeElement !== otherInp) {
              otherInp.value = parts[j].area.toFixed(1);
            }
          });
        }
        const curSum = Math.max(1, parts.reduce((s, p) => s + (Number(p.area) || 0), 0));
        parts.forEach((p, j) => {
          const pctEl = listEl.querySelector(`[data-splitpct="${j}"]`);
          if (pctEl) pctEl.textContent = `${Math.round((p.area / curSum) * 100)}%`;
        });
        _updateSplitTotalIndicator();
      });
    });

    _updateSplitTotalIndicator();
  }

  function _setSplitModalCount(nextCount) {
    const vol = getVolume(_splitModalState.volId);
    if (!vol) return;
    const count = Math.max(2, Math.min(10, Math.round(parseFloat(nextCount) || 2)));
    _splitModalState.count = count;
    const inCnt = document.getElementById('inSplitCount');
    if (inCnt) inCnt.value = String(count);
    if (splitMassModal) {
      splitMassModal.querySelectorAll('[data-splitcount]').forEach(b => {
        b.classList.toggle('active', parseInt(b.dataset.splitcount, 10) === count);
      });
    }
    _splitModalState.parts = _buildEqualSplitParts(vol, count);
    _renderSplitPartsRows();
  }

  function openSplitMassModal(volId) {
    const targetId = volId || (state.selectedIds && state.selectedIds[0]);
    const vol = getVolume(targetId);
    if (!vol || !splitMassModal) {
      toast('Select a single mass first to split');
      return;
    }
    closeAllModals();
    const baseRef = vol.baseRef || String(vol.ref || vol.id).split('.')[0];
    const baseShort = vol.baseShort || vol.short || baseRef;
    _splitModalState = {
      volId: vol.id,
      totalArea: Math.round(vol.area * 10) / 10,
      baseRef,
      baseShort,
      count: 2,
      dir: 'auto',
      parts: _buildEqualSplitParts(vol, 2)
    };
    const titleEl = document.getElementById('splitMassModalTitle');
    if (titleEl) titleEl.textContent = `Split Mass — ${vol.ref} ${vol.short}`;
    const infoEl = document.getElementById('splitSourceInfo');
    if (infoEl) {
      infoEl.innerHTML = `Source: <strong>${escapeHtml(vol.name)}</strong> · ${vol.area.toFixed(1)} m² · ${Math.max(1, vol.floors || 1)} floor${(vol.floors || 1) > 1 ? 's' : ''}. Each split part stays linked to program totals and can move anywhere on site.`;
    }
    const chkKeep = document.getElementById('chkSplitKeepTotal');
    if (chkKeep) chkKeep.checked = true;
    const inCnt = document.getElementById('inSplitCount');
    if (inCnt) inCnt.value = '2';
    splitMassModal.querySelectorAll('[data-splitcount]').forEach(b => {
      b.classList.toggle('active', parseInt(b.dataset.splitcount, 10) === 2);
    });
    splitMassModal.querySelectorAll('[data-splitdir]').forEach(b => {
      b.classList.toggle('active', b.dataset.splitdir === 'auto');
    });
    _renderSplitPartsRows();
    splitMassModal.classList.add('open');
  }

  function closeSplitMassModal() {
    if (splitMassModal) splitMassModal.classList.remove('open');
  }

  if (splitMassModal) {
    document.getElementById('btnCloseSplitModal').addEventListener('click', closeSplitMassModal);
    document.getElementById('btnCancelSplitModal').addEventListener('click', closeSplitMassModal);
    splitMassModal.addEventListener('click', (e) => {
      if (e.target === splitMassModal) closeSplitMassModal();
    });
    splitMassModal.querySelectorAll('[data-splitcount]').forEach(btn => {
      btn.addEventListener('click', () => _setSplitModalCount(parseInt(btn.dataset.splitcount, 10)));
    });
    document.getElementById('inSplitCount').addEventListener('change', (e) => {
      _setSplitModalCount(e.target.value);
    });
    splitMassModal.querySelectorAll('[data-splitdir]').forEach(btn => {
      btn.addEventListener('click', () => {
        _splitModalState.dir = btn.dataset.splitdir || 'auto';
        splitMassModal.querySelectorAll('[data-splitdir]').forEach(b => {
          b.classList.toggle('active', b === btn);
        });
      });
    });
    document.getElementById('btnSplitEqualize').addEventListener('click', () => {
      const vol = getVolume(_splitModalState.volId);
      if (vol) {
        _splitModalState.parts = _buildEqualSplitParts(vol, _splitModalState.count);
        _renderSplitPartsRows();
      }
    });
    document.getElementById('splitMassForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const vid = _splitModalState.volId;
      const dir = _splitModalState.dir;
      const parts = _splitModalState.parts.map(p => ({ area: p.area, label: p.label }));
      closeSplitMassModal();
      splitVolume(vid, parts, { dir });
    });
  }

  document.getElementById('btnExportMenu').addEventListener('click', openProjectModal);
  document.getElementById('btnCloseProjectModal').addEventListener('click', closeProjectModal);
  projectModal.addEventListener('click', (e) => {
    if (e.target === projectModal) closeProjectModal();
  });

  document.getElementById('btnShortcuts').addEventListener('click', toggleShortcutsModal);
  document.getElementById('btnCloseShortcutsModal').addEventListener('click', () => shortcutsModal.classList.remove('open'));
  shortcutsModal.addEventListener('click', (e) => {
    if (e.target === shortcutsModal) shortcutsModal.classList.remove('open');
  });

  document.getElementById('actSaveJson').addEventListener('click', () => { closeProjectModal(); saveProjectJSON(); });
  document.getElementById('actLoadJson').addEventListener('click', () => { closeProjectModal(); document.getElementById('fileLoadJson').click(); });
  document.getElementById('fileLoadJson').addEventListener('change', (e) => {
    const f = e.target.files && e.target.files[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const loaded = JSON.parse(reader.result);
        pushUndo();
        state = normalizeState(loaded);
        refreshAll();
        planView.fitSite();
        sectionView.fitSection();
        toast('Project loaded');
      } catch (err) {
        toast('Invalid project JSON');
      }
    };
    reader.readAsText(f);
    e.target.value = '';
  });
  document.getElementById('actSaveIteration').addEventListener('click', () => {
    closeProjectModal();
    state.sidebarTab = 'iterations';
    state.sidebarOpen = true;
    saveIterationSnapshot('');
    setTimeout(handleResize, 20);
  });
  document.getElementById('actExportPng').addEventListener('click', () => { closeProjectModal(); exportPNG(); });
  document.getElementById('actExportPlanSvg').addEventListener('click', () => {
    closeProjectModal();
    downloadBlob(new Blob([planView.exportSVG()], { type: 'image/svg+xml' }), 'groundwork-plan.svg');
    toast('Exported Plan SVG');
  });
  document.getElementById('actExportSectionSvg').addEventListener('click', () => {
    closeProjectModal();
    downloadBlob(new Blob([sectionView.exportSVG()], { type: 'image/svg+xml' }), 'groundwork-section.svg');
    toast('Exported Section SVG');
  });
  const actScaledEl = document.getElementById('actScaledExport');
  if (actScaledEl) {
    actScaledEl.addEventListener('click', () => openScaledExportModal());
  }
  if (scaledExportModal) {
    document.getElementById('btnCloseScaledExport').addEventListener('click', closeScaledExportModal);
    document.getElementById('btnCancelScaledExport').addEventListener('click', closeScaledExportModal);
    scaledExportModal.addEventListener('click', (e) => {
      if (e.target === scaledExportModal) closeScaledExportModal();
    });
    scaledExportModal.querySelectorAll('[data-se-view]').forEach(b => {
      b.addEventListener('click', () => { scaledExportCfg.view = b.dataset.seView; syncScaledExportUI(); });
    });
    scaledExportModal.querySelectorAll('[data-se-fmt]').forEach(b => {
      b.addEventListener('click', () => { scaledExportCfg.format = b.dataset.seFmt; syncScaledExportUI(); });
    });
    scaledExportModal.querySelectorAll('[data-se-scale]').forEach(b => {
      b.addEventListener('click', () => { scaledExportCfg.scale = Number(b.dataset.seScale) || 500; syncScaledExportUI(); });
    });
    scaledExportModal.querySelectorAll('[data-se-orient]').forEach(b => {
      b.addEventListener('click', () => { scaledExportCfg.orient = b.dataset.seOrient; syncScaledExportUI(); });
    });
    scaledExportModal.querySelectorAll('[data-se-center]').forEach(b => {
      b.addEventListener('click', () => { scaledExportCfg.centerMode = b.dataset.seCenter; syncScaledExportUI(); });
    });
    scaledExportModal.querySelectorAll('[data-se-dpi]').forEach(b => {
      b.addEventListener('click', () => { scaledExportCfg.dpi = Number(b.dataset.seDpi) || 300; syncScaledExportUI(); });
    });
    const inScEl = document.getElementById('inSeScale');
    if (inScEl) {
      inScEl.addEventListener('input', () => {
        const v = Number(inScEl.value);
        if (Number.isFinite(v) && v >= 10) {
          scaledExportCfg.scale = Math.min(10000, v);
          syncScaledExportUI();
        }
      });
    }
    const selPapEl = document.getElementById('selSePaper');
    if (selPapEl) {
      selPapEl.addEventListener('change', () => { scaledExportCfg.paper = selPapEl.value; syncScaledExportUI(); });
    }
    const chkTbEl = document.getElementById('chkSeTitleBlock');
    if (chkTbEl) {
      chkTbEl.addEventListener('change', () => { scaledExportCfg.includeTitleBlock = chkTbEl.checked; renderScaledExportPreview(); });
    }
    const chkLpEl = document.getElementById('chkSeLightPaper');
    if (chkLpEl) {
      chkLpEl.addEventListener('change', () => { scaledExportCfg.lightPaper = chkLpEl.checked; renderScaledExportPreview(); });
    }
    document.getElementById('btnRunScaledExport').addEventListener('click', () => { runScaledExport(); });
  }
  document.getElementById('actStarterLayout').addEventListener('click', () => { closeProjectModal(); placeStarterProgram(); });
  document.getElementById('actClearBoard').addEventListener('click', () => { closeProjectModal(); clearBoard(); });

  function setTool(toolName) {
    closeInlineTextEditor();
    state.tool = toolName;
    planView.dimDraft = null;
    planView.lineDraft = null;
    if (toolName !== 'line') planView.penDraft = null;
    planView.polyDraft = [];
    planView.waterDraft = [];
    planView.secPolyDraft = [];
    view3D.dimDraft = null;
    sectionView.dimDraft = null;
    sectionView.lineDraft = null;
    if (toolName !== 'line') sectionView.penDraft = null;
    refreshAll();
    const names = {
      select: 'Select tool (V)',
      terrain: 'Terrain Pad / Retaining Wall tool (P)',
      terrace: 'Parametric Stepped Terrace tool (Shift+T)',
      slab: 'Cantilever / Lifted Slab Terrace tool (Shift+P)',
      canopy: 'Semi-Open Shade Canopy tool (Y)',
      ramp: 'Parametric Ramp tool (K)',
      stair: 'Parametric Stair tool (J)',
      tree: 'Tree Placer tool (T)',
      water: 'Waterways & Water Nodes tool (H)',
      dimension: 'Dimension tool (D)',
      line: 'Line / Arrow tool (L)',
      text: 'Text Annotation tool (A)',
      section: 'Create New Section Plane tool (C)'
    };
    toast(names[toolName] || toolName);
  }

  function setLayout(layoutName) {
    state.layout = layoutName;
    refreshAll();
    setTimeout(handleResize, 20);
  }

  // Keyboard shortcuts
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && (projectModal.classList.contains('open') || (scaledExportModal && scaledExportModal.classList.contains('open')) || shortcutsModal.classList.contains('open') || customBubbleModal.classList.contains('open') || (splitMassModal && splitMassModal.classList.contains('open')))) {
      closeAllModals();
      return;
    }
    if (document.activeElement && ['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement.tagName)) return;

    const k = e.key.toLowerCase();
    const hasMod = e.ctrlKey || e.metaKey || e.altKey;

    if ((e.ctrlKey || e.metaKey) && k === 'z') {
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && k === 'y') {
      e.preventDefault();
      redo();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && k === 's') {
      e.preventDefault();
      openProjectModal();
      return;
    }

    if (e.key === '?') {
      e.preventDefault();
      toggleShortcutsModal();
      return;
    }

    if (hasMod) return;

    if (k === 'v') { setTool('select'); }
    else if (k === 'p' && e.shiftKey) { setTool('slab'); }
    else if (k === 'p') { setTool('terrain'); }
    else if (k === 't' && e.shiftKey) { setTool('terrace'); }
    else if (k === 'y') { setTool('canopy'); }
    else if (k === 'k') { setTool('ramp'); }
    else if (k === 'j') { setTool('stair'); }
    else if (k === 't') { setTool('tree'); }
    else if (k === 'h') { setTool('water'); }
    else if (k === 'd') { setTool('dimension'); }
    else if (k === 'l') { setTool('line'); }
    else if (k === 'a' && e.shiftKey) {
      e.preventDefault();
      set3DDisplayMode(state.view3dDisplayMode === 'arctic' ? 'shaded' : 'arctic');
    }
    else if (k === 'a') { setTool('text'); }
    else if (k === 's' && e.shiftKey) {
      if (state.selectedIds.length === 1) {
        e.preventDefault();
        openSplitMassModal(state.selectedIds[0]);
      } else {
        toast('Select a single mass to split');
      }
    }
    else if (k === 's') { toggleSnapLayer(); }
    else if (k === 'w') { toggleRainwaterLayer(); }
    else if (k === 'o') { toggleSunLayer(); }
    else if (k === 'u') {
      if (view3D.setBoxSelectMode) view3D.setBoxSelectMode(!view3D.boxSelectMode);
      updateTopBarMetrics();
      toast(view3D.boxSelectMode ? '3D Box Select ON' : '3D Orbit Mode ON');
    }
    else if (k === 'r') {
      state.layers.rectDims = !state.layers.rectDims;
      refreshAll();
      toast(state.layers.rectDims ? 'Rectangle Dimensions ON' : 'Rectangle Dimensions OFF');
    }
    else if (k === 'c' && e.shiftKey) {
      const p = getActivePlane();
      if (p) {
        updateActivePlane({ enabled: !p.enabled });
        toast(p.enabled ? '3D Clipping Plane ON' : '3D Clipping Plane OFF');
      }
    } else if (k === 'c') { setTool('section'); }
    else if (k === 'x') {
      const p = getActivePlane();
      if (p) {
        updateActivePlane({ flipped: !p.flipped });
        toast('Flipped Section direction');
      }
    } else if (e.key === '1') { setLayout('split'); }
    else if (e.key === '2') { setLayout('plan'); }
    else if (e.key === '3') { setLayout('3d'); }
    else if (e.key === '4') { setLayout('section'); }
    else if (k === 'f') {
      planView.fitSite();
      view3D.fitSite();
      sectionView.fitSection();
      toast('Fitted site');
    } else if (k === 't') {
      state.layers.translucentTerrain = !state.layers.translucentTerrain;
      refreshAll();
      toast(state.layers.translucentTerrain ? 'Translucent Ground ON' : 'Translucent Ground OFF');
    } else if (k === 'n') {
      state.useGross = !state.useGross;
      refreshAll();
      toast(state.useGross ? 'Gross Area (+32%)' : 'Net Area');
    } else if (k === 'i') {
      state.sidebarOpen = !state.sidebarOpen;
      refreshAll();
      setTimeout(handleResize, 20);
    } else if (k === 'b') {
      state.dockOpen = !state.dockOpen;
      refreshAll();
      setTimeout(handleResize, 20);
    } else if (k === 'm' && e.shiftKey) {
      if (state.selectedIds.length >= 2) {
        e.preventDefault();
        mergeVolumes(state.selectedIds);
      } else {
        toast('Select 2 or more masses to merge');
      }
    } else if (k === 'm') {
      state.theme = state.theme === 'dark' ? 'light' : 'dark';
      refreshAll();
      toast(state.theme === 'dark' ? 'Dark Mode' : 'Light Mode');
    } else if (k === 'g' && e.shiftKey) {
      ungroupSelected();
    } else if (k === 'g') {
      groupSelected();
    } else if (k === 'z' && state.selectedIds.length) {
      const sel = state.selectedIds.map(getVolume).filter(Boolean);
      updateVolumesBatch(sel.map(v => ({ id: v.id, zBase: Math.round(eng.getGroundZ(v.x, v.y) * 100) / 100 })));
      toast('Snapped Z to slope');
    } else if ((k === 'q' || k === 'e') && (state.selectedIds.length || getMultiSelectCount() > 0)) {
      const deg = k === 'q' ? 15 : -15;
      rotateSelectedGroup(deg);
    } else if ((e.key === '[' || e.key === ']') && state.selectedIds.length) {
      const dh = e.key === ']' ? 0.2 : -0.2;
      const sel = state.selectedIds.map(getVolume).filter(Boolean);
      updateVolumesBatch(sel.map(v => ({
        id: v.id,
        floorHeight: Math.max(1.5, Math.min(14, Math.round(((v.floorHeight || 3.0) + dh) * 10) / 10))
      })));
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      if (getMultiSelectCount() > 1 || (getMultiSelectCount() === 1 && !state.selectedIds.length && !state.selectedItem)) {
        e.preventDefault();
        deleteMultiSelection();
      } else if (state.selectedIds.length) {
        e.preventDefault();
        removeVolumes(state.selectedIds);
      } else if (state.selectedItem) {
        e.preventDefault();
        if (state.selectedItem.kind === 'line') {
          const selAnn = (state.annotations || []).find(a => a.id === state.selectedItem.id);
          const av = selAnn && selAnn.view === 'section' ? sectionView : planView;
          if (av && typeof av.deleteSelectedAnchor === 'function' && av.deleteSelectedAnchor()) {
            return;
          }
          deleteAnnotation(state.selectedItem.id);
        }
        else if (state.selectedItem.kind === 'dim') deleteDimension(state.selectedItem.id);
        else if (state.selectedItem.kind === 'text') deleteAnnotation(state.selectedItem.id);
        else if (state.selectedItem.kind === 'terrain') deleteTerrainMod(state.selectedItem.id);
        else if (state.selectedItem.kind === 'circulation') deleteCirculation(state.selectedItem.id);
        else if (state.selectedItem.kind === 'slab') deleteSlab(state.selectedItem.id);
        else if (state.selectedItem.kind === 'canopy') deleteCanopy(state.selectedItem.id);
        else if (state.selectedItem.kind === 'tree') deletePlacedTree(state.selectedItem.id);
        else if (state.selectedItem.kind === 'waterway') deleteWaterway(state.selectedItem.id);
        else if (state.selectedItem.kind === 'waternode') deleteWaterNode(state.selectedItem.id);
        else if (state.selectedItem.kind === 'section') clearSelection();
      }
    } else if (e.key === 'Escape') {
      closeAllViewsPopovers();
      if (planView && planView.imgCalibrate) { planView.imgCalibrate = null; planView.render(); renderImageToolbar(); return; }
      if (sectionView && sectionView.imgCalibrate) { sectionView.imgCalibrate = null; sectionView.render(); renderImageToolbar(); return; }
      if (view3D && view3D.isolatedEdit) { view3D.exitIsolatedEdit(); return; }
      if (state.selectedItem || getMultiSelectCount() > 0) clearSelection();
      setTool('select');
    }
  });

  function handleResize() {
    planView.resize();
    view3D.resize();
    sectionView.resize();
  }
  window.addEventListener('resize', handleResize);
  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => handleResize());
    document.querySelectorAll('.viewport').forEach(el => ro.observe(el));
  }

  // Expose debug handle for automated checks
  window.__GROUNDWORK_APP__ = {
    getState: () => state,
    placeStarterProgram,
    placeSpaceAt,
    getVolume,
    updateVolume,
    selectVolume,
    updateActivePlane,
    clearBoard,
    alignSelectedVolumes,
    snapVolumeToNearest,
    matchNearestAngle,
    addTerrainMod,
    createTerraceForD1,
    updateTerrainMod,
    deleteTerrainMod,
    addCirculation,
    updateCirculation,
    deleteCirculation,
    addSlab,
    updateSlab,
    deleteSlab,
    addCanopy,
    updateCanopy,
    deleteCanopy,
    addPlacedTree,
    updatePlacedTree,
    deletePlacedTree,
    addSectionPlane,
    convertActivePlaneKind,
    addOffsetJogToActivePlane,
    removeOffsetJogFromActivePlane,
    addAlignedVertexToActivePlane,
    removeAlignedVertexFromActivePlane,
    groupSelected,
    ungroupSelected,
    splitVolume,
    mergeSplitVolumes,
    openSplitMassModal,
    captureGroupTransformOrigin,
    applyGroupTransform,
    rotateSelectedGroup,
    setObjectOpacity,
    setInputMode,
    setMultiSelection,
    filterMultiSelection,
    deleteMultiSelection,
    setPlanRotation,
    addWaterway,
    updateWaterway,
    deleteWaterway,
    addWaterNode,
    updateWaterNode,
    deleteWaterNode,
    generateWaterChain,
    saveIterationSnapshot,
    setActivePlane,
    getLayerColor,
    getRainwaterAnalysis,
    getSunAnalysis,
    setRenderMode,
    triggerManualSync,
    refreshAll,
    setTool,
    duplicateForAltCopy,
    addRefImage,
    updateRefImage,
    deleteRefImage,
    bringRefImageFront,
    sendRefImageBack,
    toggleRefImageCrop,
    resetRefImageCrop,
    importRefImageFile,
    autoScaleRefImage,
    applyRefImageCalibration,
    startCalibrateRefImage,
    toggleImageToolbar,
    normalizeDimStyle,
    updateDimensionsBatch,
    updateAnnotationsBatch,
    updateTerrainModsBatch,
    updateSlabsBatch,
    updateCanopiesBatch,
    updateCirculationsBatch,
    updatePlacedTreesBatch,
    updateWaterwaysBatch,
    updateWaterNodesBatch,
    addDimension,
    addSectionDimension,
    updateDimension,
    addAnnotation,
    bringAnnotationFront,
    sendAnnotationBack,
    updateAnnotation,
    set3DProjection,
    set3DDisplayMode,
    saveViewportView,
    applyViewportView,
    deleteViewportView,
    renameViewportView,
    toggleViewsPopover,
    toggleSecCutFillPopover,
    openScaledExportModal,
    computeScaledExportSpec,
    buildScaledSVG,
    buildScaledPNGBlob,
    injectPngDpi,
    mergeVolumes,
    unmergeVolume,
    planView,
    view3D,
    sectionView,
    exportPlanSVG: () => planView.exportSVG(),
    exportSectionSVG: () => sectionView.exportSVG()
  };

  // Boot: apply DOM layout classes first, then size and fit all viewports
  refreshAll();
  handleResize();
  planView.fitSite();
  view3D.fitSite();
  sectionView.fitSection();
})();
