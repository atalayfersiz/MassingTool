/* Live Architectural Section Viewport: Simultaneously Updated Terrain Cut, Cut/Fill Soil & Volumes, Height Editing & Dimensions */
(function () {
  class SectionView {
    constructor(canvas, api) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.api = api;

      const meta = window.GROUNDWORK_SITE.meta;
      this.cam = {
        cs: 0,
        cz: (meta.siteBounds.minZ + meta.siteBounds.maxZ) * 0.5 + 2,
        pxPerM: 6.5
      };

      this.dragState = null;
      this.dimDraft = null;
      this.lineDraft = null;
      this.penDraft = null;
      this.selectedAnchor = null;
      this.hoverPenHint = null;
      this.dimHitBoxes = [];
      this.annHitBoxes = [];
      this._refImgLockBtns = [];
      this._refImgLockBtns = [];
      this.hoverItem = null;
      this.spaceHeld = false;
      this.lastSlices = [];
      this.lastPadSlices = [];
      this.padEdgeHandles = [];
      this.lastCircSlices = [];
      this.lastSlabSlices = [];
      this.lastCanopySlices = [];
      this.lastTreeBoxes = [];
      this.lastWaterwayBoxes = [];
      this.lastWaterNodeBoxes = [];
      this.snapGuides = [];
      this._touchNav = null;
      this._wheelSession = { mode: null, lastTs: 0 };
      this._refImgCache = new Map();
      this.imgCalibrate = null;
      this._exportSize = null;
      this._exportLightPaper = false;
      this._lastSecCursor = null;

      this._bindEvents();
    }

    fitSection() {
      const plane = this.api.getActivePlane();
      if (!plane) return;
      const eng = window.GROUNDWORK_ENGINE;
      const planeInfo = eng.getPlaneBasis(plane);
      const { pts } = eng.sliceTerrainAlongPlane(plane, Math.max(85, (planeInfo.totalDrawLen || 135) * 0.6), 1.0);
      let minZ = Infinity, maxZ = -Infinity;
      for (const p of pts) {
        if (p.z < minZ) minZ = p.z;
        if (p.z > maxZ) maxZ = p.z;
      }
      for (const v of this.api.getState().volumes) {
        const dims = eng.getEffectiveDims(v, this.api.getState().useGross);
        const roof = eng.getRoofSpec(v);
        const apexRise = eng.getRoofApexRise(dims, roof);
        if (v.zBase < minZ) minZ = v.zBase;
        if (v.zBase + dims.totalHeight + apexRise > maxZ) maxZ = v.zBase + dims.totalHeight + apexRise;
      }
      const w = this.canvas.clientWidth || 800;
      const h = this.canvas.clientHeight || 360;
      this.cam.cs = 0;
      this.cam.cz = (minZ + maxZ) * 0.5 + 1.5;
      const spanS = Math.max(135, (planeInfo.totalDrawLen || 135) + 20);
      const spanZ = Math.max(22, (maxZ - minZ) + 14);
      this.cam.pxPerM = Math.max(2.2, Math.min(28, Math.min(w / spanS, h / spanZ)));
      this.render();
    }

    _getViewSize() {
      if (this._exportSize) return { w: this._exportSize.w, h: this._exportSize.h };
      return { w: this.canvas.clientWidth || 1, h: this.canvas.clientHeight || 1 };
    }

    secToScreen(s, z) {
      const { w, h } = this._getViewSize();
      return {
        x: w * 0.5 + (s - this.cam.cs) * this.cam.pxPerM,
        y: h * 0.5 - (z - this.cam.cz) * this.cam.pxPerM
      };
    }

    screenToSec(sx, sy) {
      const { w, h } = this._getViewSize();
      return {
        s: this.cam.cs + (sx - w * 0.5) / this.cam.pxPerM,
        z: this.cam.cz - (sy - h * 0.5) / this.cam.pxPerM
      };
    }

    _getPointerPos(e) {
      const rect = this.canvas.getBoundingClientRect();
      return { x: e.clientX - rect.left, y: e.clientY - rect.top };
    }

    _bindEvents() {
      window.addEventListener('keydown', (e) => {
        const tag = document.activeElement ? document.activeElement.tagName : '';
        if (e.code === 'Space' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) {
          this.spaceHeld = true;
        }
        if ((e.key === 'Backspace' || e.key === 'Delete') && this.penDraft && this.penDraft.anchors.length > 0 && !['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) {
          e.preventDefault();
          this.penDraft.anchors.pop();
          if (this.penDraft.anchors.length === 0) this.penDraft = null;
          this.render();
        }
        if ((e.key === 'Enter' || e.key === 'Escape') && this.penDraft) {
          if (this.penDraft.anchors.length >= 2) this._commitPenDraft(false);
          else { this.penDraft = null; this.render(); }
        }
      });
      window.addEventListener('keyup', (e) => {
        if (e.code === 'Space') this.spaceHeld = false;
      });

      this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

      // Touchpad-safe wheel with gesture session lock: fixes simultaneous zoom-out while panning
      this.canvas.addEventListener('wheel', (e) => {
        e.preventDefault();
        const pos = this._getPointerPos(e);
        const state = this.api.getState();
        const imode = (state && state.inputMode) || 'auto';
        const gesture = this._classifyWheelGesture(e, imode);
        if (gesture === 'pan') {
          this.cam.cs += e.deltaX / this.cam.pxPerM;
          this.cam.cz -= e.deltaY / this.cam.pxPerM;
          this.render();
          return;
        }
        const before = this.screenToSec(pos.x, pos.y);
        const factor = gesture === 'pinch'
          ? Math.max(0.75, Math.min(1.35, Math.exp(-Math.max(-80, Math.min(80, e.deltaY)) * 0.011)))
          : (e.deltaY < 0 ? 1.12 : 1 / 1.12);
        this.cam.pxPerM = Math.max(1.8, Math.min(48, this.cam.pxPerM * factor));
        const after = this.screenToSec(pos.x, pos.y);
        this.cam.cs += before.s - after.s;
        this.cam.cz += before.z - after.z;
        this.render();
      }, { passive: false });

      this.canvas.addEventListener('touchstart', (e) => {
        if (e.touches && e.touches.length === 2) {
          e.preventDefault();
          const r = this.canvas.getBoundingClientRect();
          const t0 = e.touches[0], t1 = e.touches[1];
          this._touchNav = {
            dist: Math.max(10, Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY)),
            mx: ((t0.clientX + t1.clientX) * 0.5) - r.left,
            my: ((t0.clientY + t1.clientY) * 0.5) - r.top
          };
        }
      }, { passive: false });

      this.canvas.addEventListener('touchmove', (e) => {
        if (this._touchNav && e.touches && e.touches.length === 2) {
          e.preventDefault();
          const r = this.canvas.getBoundingClientRect();
          const t0 = e.touches[0], t1 = e.touches[1];
          const dist = Math.max(10, Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY));
          const mx = ((t0.clientX + t1.clientX) * 0.5) - r.left;
          const my = ((t0.clientY + t1.clientY) * 0.5) - r.top;
          const before = this.screenToSec(mx, my);
          const scale = dist / this._touchNav.dist;
          this.cam.pxPerM = Math.max(1.8, Math.min(48, this.cam.pxPerM * scale));
          const after = this.screenToSec(mx, my);
          this.cam.cs += (before.s - after.s) - (mx - this._touchNav.mx) / this.cam.pxPerM;
          this.cam.cz += (before.z - after.z) + (my - this._touchNav.my) / this.cam.pxPerM;
          this._touchNav.dist = dist;
          this._touchNav.mx = mx;
          this._touchNav.my = my;
          this.render();
        }
      }, { passive: false });

      this.canvas.addEventListener('touchend', () => { this._touchNav = null; });

      this.canvas.addEventListener('dblclick', (e) => {
        const pos = this._getPointerPos(e);
        const state = this.api.getState();
        if (state.tool !== 'line') {
          const selAnn = this._getEditableLineAnnotation(state);
          const epHit = this._hitTestSelectedLineEndpoint(pos.x, pos.y);
          if (epHit && epHit.ann && epHit.handleKind === 'anchor' && Number.isInteger(epHit.idx)) {
            this._toggleAnchorSmoothSec(epHit.ann, epHit.idx);
            return;
          }
          if (selAnn && selAnn.anchors && selAnn.anchors.length >= 2) {
            const segHit = this._hitTestLineSegment(selAnn, pos.x, pos.y, 9);
            if (segHit) {
              this._insertAnchorOnSecPath(selAnn, segHit.segIdx, segHit.t, true);
              return;
            }
          }
        }
        if (!state.layers.annotations) return;
        const annHit = this._hitTestAnnotations(pos.x, pos.y);
        if (annHit && annHit.kind === 'text') {
          this.api.openInlineTextEditor({
            view: 'section',
            planeId: annHit.ann.planeId,
            clientX: e.clientX,
            clientY: e.clientY,
            existingId: annHit.ann.id,
            initialText: annHit.ann.text
          });
        }
      });

      // Drag-and-drop Case-Study image files directly onto Section viewport
      const vpSecEl = this.canvas.parentElement;
      if (vpSecEl) {
        let dragDepth = 0;
        const hasImageFiles = (dt) => {
          if (!dt) return false;
          if (dt.items && dt.items.length) {
            return [...dt.items].some(it => it.kind === 'file' && (!it.type || it.type.startsWith('image/')));
          }
          return dt.types && [...dt.types].includes('Files');
        };
        vpSecEl.addEventListener('dragenter', (ev) => {
          if (!hasImageFiles(ev.dataTransfer)) return;
          ev.preventDefault();
          dragDepth++;
          vpSecEl.classList.add('img-drag-over');
        });
        vpSecEl.addEventListener('dragover', (ev) => {
          if (!hasImageFiles(ev.dataTransfer)) return;
          ev.preventDefault();
          if (ev.dataTransfer) ev.dataTransfer.dropEffect = 'copy';
          vpSecEl.classList.add('img-drag-over');
        });
        vpSecEl.addEventListener('dragleave', () => {
          dragDepth = Math.max(0, dragDepth - 1);
          if (dragDepth === 0) vpSecEl.classList.remove('img-drag-over');
        });
        vpSecEl.addEventListener('drop', (ev) => {
          const files = ev.dataTransfer && ev.dataTransfer.files;
          if (!files || !files.length) return;
          const imgFiles = [...files].filter(f => !f.type || f.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|svg)$/i.test(f.name || ''));
          if (!imgFiles.length) return;
          ev.preventDefault();
          ev.stopPropagation();
          dragDepth = 0;
          vpSecEl.classList.remove('img-drag-over');
          const pos = this._getPointerPos(ev);
          const sec = this.screenToSec(pos.x, pos.y);
          for (const f of imgFiles) {
            if (this.api.importRefImageFile) {
              this.api.importRefImageFile(f, 'section', { s: sec.s, z: sec.z });
            }
          }
        });
      }

      this.canvas.addEventListener('pointerdown', (e) => {
        const pos = this._getPointerPos(e);
        const sec = this.screenToSec(pos.x, pos.y);
        const state = this.api.getState();
        const plane = this.api.getActivePlane();
        const planeId = plane ? plane.id : 'sec-A';

        if (e.button === 1 || e.button === 2 || (e.button === 0 && this.spaceHeld)) {
          this.dragState = {
            type: 'pan',
            startX: pos.x,
            startY: pos.y,
            origCs: this.cam.cs,
            origCz: this.cam.cz
          };
          try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}
          return;
        }

        if (e.button !== 0) return;

        // Manual 2-Point True Scale Calibration click for Case-Study Section image
        if (this.imgCalibrate) {
          if (!this.imgCalibrate.p1) {
            this.imgCalibrate.p1 = { s: sec.s, z: sec.z };
            this.imgCalibrate.p2 = { s: sec.s, z: sec.z };
            this.render();
          } else {
            const p1 = this.imgCalibrate.p1;
            const distM = Math.hypot(sec.s - p1.s, sec.z - p1.z);
            const imgId = this.imgCalibrate.imgId;
            this.imgCalibrate = null;
            if (distM > 0.1) {
              const raw = window.prompt(`Measured span on section image: ${distM.toFixed(2)} m.\nEnter REAL-WORLD length in meters (e.g. 5):`, '5');
              const realM = raw !== null ? parseFloat(raw) : NaN;
              if (Number.isFinite(realM) && realM > 0.05 && this.api.applyRefImageCalibration) {
                this.api.applyRefImageCalibration(imgId, distM, realM);
              }
            }
            if (this.api.renderImageToolbar) this.api.renderImageToolbar();
            this.render();
          }
          return;
        }

        // Dimension tool
        if (state.tool === 'dimension') {
          if (!this.dimDraft) {
            this.dimDraft = { planeId, s1: sec.s, z1: sec.z, s2: sec.s, z2: sec.z };
          } else {
            const dim = this.api.addSectionDimension(planeId, this.dimDraft.s1, this.dimDraft.z1, sec.s, sec.z);
            this.dimDraft = null;
            if (dim) this.api.selectItem('dim', dim.id);
          }
          this.render();
          return;
        }

        // Illustrator-style Pen Tool in Section (click for corners, click+drag for cubic Bézier curves,
        // click vertex to delete/resume, Alt+Drag vertex for handles, Alt+Click vertex for corner, click segment to insert vertex)
        if (state.tool === 'line') {
          if (!this.penDraft || this.penDraft.planeId !== planeId) {
            const epHit = this._hitTestSelectedLineEndpoint(pos.x, pos.y);
            if (epHit && epHit.ann && epHit.ann.anchors && epHit.ann.anchors.length >= 2) {
              const ann = epHit.ann;
              if (epHit.handleKind === 'in' || epHit.handleKind === 'out') {
                this.api.pushUndo();
                this.dragState = {
                  type: 'line-endpoint',
                  annId: ann.id,
                  handleKind: epHit.handleKind,
                  idx: epHit.idx
                };
                try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}
                this.render();
                return;
              }
              if (epHit.handleKind === 'anchor' && Number.isInteger(epHit.idx)) {
                const idx = epHit.idx;
                this.selectedAnchor = { annId: ann.id, idx };
                if (e.altKey) {
                  this.api.pushUndo();
                  this.dragState = {
                    type: 'pen-convert-anchor',
                    annId: ann.id,
                    idx,
                    startPos: pos,
                    dragged: false
                  };
                  try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}
                  this.render();
                  return;
                }
                const isOpenEnd = !ann.closed && (idx === 0 || idx === ann.anchors.length - 1);
                this.dragState = {
                  type: 'pen-anchor-or-action',
                  action: isOpenEnd ? 'resume' : 'delete',
                  annId: ann.id,
                  idx,
                  startPos: pos,
                  startSec: sec,
                  origAnchor: { ...ann.anchors[idx] },
                  undoPushed: false,
                  dragged: false
                };
                try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}
                this.render();
                return;
              }
            }
            const selAnn = this._getEditableLineAnnotation(state);
            let segHit = (selAnn && selAnn.anchors && selAnn.anchors.length >= 2) ? this._hitTestLineSegment(selAnn, pos.x, pos.y, 9) : null;
            if (!segHit && state.layers.annotations) {
              const cands = (state.annotations || [])
                .filter(a => a.view === 'section' && a.planeId === planeId && a.type === 'line' && a.anchors && a.anchors.length >= 2)
                .sort((a, b) => ((a.front !== false ? 1 : 0) - (b.front !== false ? 1 : 0)) || ((a.zOrder || 0) - (b.zOrder || 0)));
              for (let i = cands.length - 1; i >= 0; i--) {
                segHit = this._hitTestLineSegment(cands[i], pos.x, pos.y, 8);
                if (segHit) break;
              }
            }
            if (segHit) {
              const insertedIdx = this._insertAnchorOnSecPath(segHit.ann, segHit.segIdx, segHit.t, false);
              if (insertedIdx !== null) {
                this.dragState = {
                  type: 'line-endpoint',
                  annId: segHit.ann.id,
                  handleKind: 'anchor',
                  idx: insertedIdx
                };
                try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}
                this.render();
                return;
              }
            }
            this.penDraft = {
              planeId,
              anchors: [{ s: sec.s, z: sec.z, inS: 0, inZ: 0, outS: 0, outZ: 0 }],
              cursor: { s: sec.s, z: sec.z },
              draggingHandle: true
            };
            this.dragState = { type: 'pen-handle', idx: 0 };
            try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}
          } else {
            const first = this.penDraft.anchors[0];
            const firstScr = this.secToScreen(first.s, first.z);
            if (this.penDraft.anchors.length >= 3 && Math.hypot(pos.x - firstScr.x, pos.y - firstScr.y) <= 11) {
              this._commitPenDraft(true);
              return;
            }
            const prev = this.penDraft.anchors[this.penDraft.anchors.length - 1];
            const prevScr = this.secToScreen(prev.s, prev.z);
            if (Math.hypot(pos.x - prevScr.x, pos.y - prevScr.y) <= 10) {
              prev.outS = 0;
              prev.outZ = 0;
              this.penDraft.draggingHandle = false;
              this.render();
              return;
            }
            const pt = this._snapAngleSec(prev, sec, e.shiftKey);
            this.penDraft.anchors.push({ s: pt.s, z: pt.z, inS: 0, inZ: 0, outS: 0, outZ: 0 });
            this.penDraft.cursor = { s: pt.s, z: pt.z };
            this.penDraft.draggingHandle = true;
            this.dragState = { type: 'pen-handle', idx: this.penDraft.anchors.length - 1 };
            try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}
          }
          this.render();
          return;
        }

        // Text annotation tool
        if (state.tool === 'text') {
          this.api.openInlineTextEditor({
            view: 'section',
            planeId,
            clientX: e.clientX,
            clientY: e.clientY,
            worldPos: { s: sec.s, z: sec.z }
          });
          return;
        }

        // Section Terrain Pad, Stepped Terrace, or Cantilever Slab draw tool
        if (state.tool === 'terrain' || state.tool === 'terrace' || state.tool === 'slab') {
          const basis = window.GROUNDWORK_ENGINE.getPlaneBasis(plane);
          this.dragState = {
            type: state.tool === 'slab' ? 'slab-sec-draw' : 'tmod-sec-draw',
            toolKind: state.tool,
            startPos: pos,
            currPos: pos,
            startSec: sec,
            currSec: sec,
            plane,
            basis
          };
          try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}
          this.render();
          return;
        }

        // Tree placer tool in Section
        if (state.tool === 'tree') {
          const eng = window.GROUNDWORK_ENGINE;
          const basis = eng.getPlaneBasis(plane);
          const wp = eng.planeToWorld(sec.s, 0, basis);
          const gz = eng.getSupportSurfaceZ
            ? eng.getSupportSurfaceZ(wp.x, wp.y)
            : (eng.getPadGroundZ ? eng.getPadGroundZ(wp.x, wp.y) : eng.getGroundZ(wp.x, wp.y));
          const rawTree = {
            kind: state.treeDrawKind || 'canopy',
            radius: state.treeDrawRadius || 3.4,
            x: Math.round(wp.x * 100) / 100,
            y: Math.round(wp.y * 100) / 100
          };
          if (Math.abs(sec.z - gz) >= 1.2) {
            rawTree.z = Math.round(sec.z * 100) / 100;
          }
          this.api.addPlacedTree(rawTree);
          this.render();
          return;
        }

        // 1. Selected dimension endpoint handle
        const dimEpHit = this._hitTestSelectedDimEndpoint(pos.x, pos.y);
        if (dimEpHit) {
          this.api.pushUndo();
          this.dragState = {
            type: 'dim-endpoint',
            dimId: dimEpHit.dim.id,
            endKey: dimEpHit.endpoint
          };
          try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}
          return;
        }

        // 2. Selected pen / line annotation anchors & Bézier handles
        const lineEpHit = this._hitTestSelectedLineEndpoint(pos.x, pos.y);
        if (lineEpHit) {
          if (lineEpHit.handleKind === 'anchor' && Number.isInteger(lineEpHit.idx)) {
            this.selectedAnchor = { annId: lineEpHit.ann.id, idx: lineEpHit.idx };
          }
          this.api.pushUndo();
          if (e.altKey && lineEpHit.handleKind === 'anchor' && Number.isInteger(lineEpHit.idx)) {
            this.dragState = {
              type: 'pen-convert-anchor',
              annId: lineEpHit.ann.id,
              idx: lineEpHit.idx,
              startPos: pos,
              dragged: false
            };
          } else {
            this.dragState = {
              type: 'line-endpoint',
              annId: lineEpHit.ann.id,
              endpoint: lineEpHit.endpoint,
              handleKind: lineEpHit.handleKind,
              idx: lineEpHit.idx,
              moved: false
            };
          }
          try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}
          this.render();
          return;
        }

        // 3. Dimension text box click/drag (Shift multi-select, Alt+Drag copies!)
        const dimBoxHit = this._hitTestDimTextBox(pos.x, pos.y);
        if (dimBoxHit) {
          const dim = state.dimensions.find(d => d.id === dimBoxHit.id);
          if (dim) {
            if (e.shiftKey) {
              this.api.toggleSelectItem('dim', dim.id);
              this.render();
              return;
            }
            const alreadyInSel = this.api.isItemMultiSelected && this.api.isItemMultiSelected('dim', dim.id);
            if (!alreadyInSel) this.api.selectItem('dim', dim.id);
            this.api.pushUndo();
            let targetDim = dim;
            let altCopied = false;
            if (e.altKey && this.api.duplicateForAltCopy) {
              const dup = this.api.duplicateForAltCopy({ kind: 'dim', id: dim.id, skipUndo: true });
              if (dup && dup.item) { targetDim = dup.item; altCopied = true; }
            }
            this.dragState = {
              type: 'dim-move',
              dimId: targetDim.id,
              startSec: sec,
              orig: { s1: targetDim.s1, z1: targetDim.z1, s2: targetDim.s2, z2: targetDim.z2 },
              altCopied
            };
            try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}
            this.render();
            return;
          }
        }

        // 4. Annotations (Text & Line/Arrow) — Shift multi-select, Alt+Drag copies!
        if (state.layers.annotations) {
          const annHit = this._hitTestAnnotations(pos.x, pos.y);
          if (annHit) {
            const ann = annHit.ann;
            if (e.shiftKey) {
              this.api.toggleSelectItem(ann.type, ann.id);
              this.render();
              return;
            }
            const alreadyInSel = this.api.isItemMultiSelected && this.api.isItemMultiSelected('annotation', ann.id);
            if (!alreadyInSel) this.api.selectItem(ann.type, ann.id);
            this.api.pushUndo();
            let targetAnn = ann;
            let altCopied = false;
            if (e.altKey && this.api.duplicateForAltCopy) {
              const dup = this.api.duplicateForAltCopy({ kind: ann.type, id: ann.id, skipUndo: true });
              if (dup && dup.item) { targetAnn = dup.item; altCopied = true; }
            }
            this.dragState = {
              type: 'ann-move',
              annId: targetAnn.id,
              kind: targetAnn.type,
              startSec: sec,
              orig: targetAnn.type === 'text'
                ? { s: targetAnn.s, z: targetAnn.z }
                : {
                    p1: { ...targetAnn.p1 },
                    p2: { ...targetAnn.p2 },
                    anchors: targetAnn.anchors ? targetAnn.anchors.map(pt => ({ ...pt })) : null
                  },
              altCopied
            };
            try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}
            this.render();
            return;
          }
        }

        // 4b. Selected Case-Study Section image corner resize / crop / lock handles
        const secImgHandle = this._hitTestRefImageHandles(pos.x, pos.y);
        if (secImgHandle) {
          const im = secImgHandle.img;
          if (secImgHandle.kind === 'lock') {
            this.api.updateRefImage(im.id, { locked: !im.locked }, { forceSidebar: true });
            return;
          }
          this.api.pushUndo();
          this.dragState = {
            type: secImgHandle.kind.startsWith('crop-') ? 'refimg-crop' : 'refimg-resize',
            handleKind: secImgHandle.kind,
            imgId: im.id,
            origImg: { ...im },
            startSec: sec,
            startDist: Math.max(0.2, Math.hypot(sec.s - im.s, sec.z - im.z))
          };
          try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}
          return;
        }

        // 5. Top-edge height handles & volume slices (Alt+Drag Rhino-style Copy!)
        const hit = this._hitTestSlice(pos.x, pos.y, sec);
        if (hit) {
          const vol = hit.slice.vol;
          if (e.shiftKey) {
            this.api.toggleSelect(vol.id);
          } else if (!state.selectedIds.includes(vol.id)) {
            this.api.selectVolume(vol.id, e.detail < 2);
          }

          this.api.pushUndo();
          if (hit.mode === 'height') {
            this.dragState = {
              type: 'height',
              id: vol.id,
              origFloorHeight: vol.floorHeight || 3.0,
              floors: Math.max(1, vol.floors || 1),
              zBase: vol.zBase,
              roofOffsetAtGrip: (hit.slice.zRoofMid || hit.slice.zTop) - hit.slice.zTop,
              startZ: sec.z
            };
          } else {
            let stNow = this.api.getState();
            const msNow = stNow.multiSelected || {};
            const hasMixed = ((msNow.terrain || []).length + (msNow.circulation || []).length + (msNow.slab || []).length + (msNow.canopy || []).length) > 0;
            let altCopied = false;
            let targetVolId = vol.id;
            if (e.altKey && !e.shiftKey && this.api.duplicateForAltCopy) {
              const dup = this.api.duplicateForAltCopy(hasMixed
                ? { kind: 'group', skipUndo: true }
                : { kind: 'volume', ids: stNow.selectedIds.slice(), skipUndo: true });
              if (dup) {
                altCopied = true;
                stNow = this.api.getState();
                if (dup.primaryId) targetVolId = dup.primaryId;
              }
            }
            if (hasMixed && this.api.captureGroupTransformOrigin) {
              const groupOrigin = this.api.captureGroupTransformOrigin({ kind: 'volume', id: targetVolId });
              this.dragState = {
                type: 'group-move',
                startSec: sec,
                groupOrigin,
                altCopied
              };
            } else {
              const origins = {};
              for (const id of stNow.selectedIds) {
                const v = this.api.getVolume(id);
                if (v) origins[id] = { x: v.x, y: v.y, zBase: v.zBase };
              }
              this.dragState = {
                type: 'move',
                id: targetVolId,
                startSec: sec,
                altCopied,
                origSlice: {
                  sMin: hit.slice.sMin,
                  sMax: hit.slice.sMax,
                  zBase: hit.slice.zBase,
                  zTop: hit.slice.zTop
                },
                origins
              };
            }
          }
          try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}
          this.render();
          return;
        }

        // 5a. Selected Ramp/Stair Start/End Lift Handles in Section
        const circLiftHit = this._hitTestCircLiftHandle(pos.x, pos.y);
        if (circLiftHit) {
          const prof = circLiftHit.cs.profile;
          this.api.selectItem('circulation', circLiftHit.cs.circ.id);
          this.api.pushUndo();
          this.dragState = {
            type: 'circ-end-lift',
            circId: circLiftHit.cs.circ.id,
            end: circLiftHit.end,
            startZ: sec.z,
            origZ: circLiftHit.end === 'start' ? prof.zStart : prof.zEnd,
            baseZ: circLiftHit.end === 'start' ? prof.baseStartZ : prof.baseEndZ,
            sPos: circLiftHit.end === 'start' ? circLiftHit.cs.sStart : circLiftHit.cs.sEnd,
            autoTerrainZ: circLiftHit.cs.circ.autoTerrainZ
          };
          try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}
          this.render();
          return;
        }

        // 5b-0. Selected terrain pad left/right edge horizontal stretch handle
        const padEdgeHit = this._hitTestPadEdgeHandle(pos.x, pos.y);
        if (padEdgeHit) {
          this.api.selectItem('terrain', padEdgeHit.mod.id);
          this.api.pushUndo();
          const eng = window.GROUNDWORK_ENGINE;
          const basis = eng.getPlaneBasis(plane);
          const origPts = padEdgeHit.mod.pts.map(p => ({ x: p.x, y: p.y }));
          const origLocals = origPts.map(p => eng.worldToPlane(p.x, p.y, basis));
          this.dragState = {
            type: 'tmod-sec-stretch',
            modId: padEdgeHit.mod.id,
            side: padEdgeHit.side,
            sMin: padEdgeHit.sMin,
            sMax: padEdgeHit.sMax,
            sMid: (padEdgeHit.sMin + padEdgeHit.sMax) * 0.5,
            startS: sec.s,
            origPts,
            origLocals,
            basis
          };
          try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}
          this.render();
          return;
        }

        // 5b. Terrain pad push/pull click & drag in Section
        const padHit = this._hitTestTerrainModSlice(sec);
        if (padHit) {
          if (e.shiftKey && this.api.toggleSelectItem) {
            this.api.toggleSelectItem('terrain', padHit.mod.id);
            this.render();
            return;
          }
          this.api.selectItem('terrain', padHit.mod.id);
          this.api.pushUndo();
          const sp0 = padHit.spans[0];
          this.dragState = {
            type: 'tmod-z',
            modId: padHit.mod.id,
            startZ: sec.z,
            mode: padHit.mod.mode,
            origPadZ: padHit.padZMid,
            padMidS: sp0 ? (sp0.sMin + sp0.sMax) * 0.5 : sec.s,
            origTargetZ: padHit.mod.targetZ,
            origDeltaZ: padHit.mod.deltaZ || 0,
            origZOffset: padHit.mod.zOffset || 0
          };
          try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}
          this.render();
          return;
        }

        // 5b-2. Cantilever Slab click & vertical Z push/pull in Section
        const slabHit = this._hitTestSlabSlice(sec);
        if (slabHit) {
          if (e.shiftKey && this.api.toggleSelectItem) {
            this.api.toggleSelectItem('slab', slabHit.slab.id);
            this.render();
            return;
          }
          this.api.selectItem('slab', slabHit.slab.id);
          this.api.pushUndo();
          this.dragState = {
            type: 'slab-z',
            slabId: slabHit.slab.id,
            startZ: sec.z,
            origZTop: slabHit.slab.zTop,
            midS: (slabHit.sMin + slabHit.sMax) * 0.5
          };
          try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}
          this.render();
          return;
        }

        // 5b-3. Shade Canopy click & vertical Z drag in Section
        const canopyHit = this._hitTestCanopySlice(sec);
        if (canopyHit) {
          if (e.shiftKey && this.api.toggleSelectItem) {
            this.api.toggleSelectItem('canopy', canopyHit.canopy.id);
            this.render();
            return;
          }
          this.api.selectItem('canopy', canopyHit.canopy.id);
          this.api.pushUndo();
          this.dragState = {
            type: 'canopy-z',
            canopyId: canopyHit.canopy.id,
            startZ: sec.z,
            origZEave: canopyHit.zEave
          };
          try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}
          this.render();
          return;
        }

        // 5c. Ramp / Stair body click in Section
        const circHit = this._hitTestCircSlice(sec);
        if (circHit) {
          if (e.shiftKey && this.api.toggleSelectItem) this.api.toggleSelectItem('circulation', circHit.circ.id);
          else this.api.selectItem('circulation', circHit.circ.id);
          this.render();
          return;
        }

        // 5d. Placed Tree click & slide along Section plane (Shift multi-select, Alt+Drag copies, auto-snaps Z!)
        const treeHit = this._hitTestPlacedTree(pos.x, pos.y);
        if (treeHit) {
          if (e.shiftKey && this.api.toggleSelectItem) {
            this.api.toggleSelectItem('tree', treeHit.tree.id);
            this.render();
            return;
          }
          this.api.selectItem('tree', treeHit.tree.id);
          this.api.pushUndo();
          let targetTree = treeHit.tree;
          let altCopied = false;
          if (e.altKey && this.api.duplicateForAltCopy) {
            const dup = this.api.duplicateForAltCopy({ kind: 'tree', id: treeHit.tree.id, skipUndo: true });
            if (dup && dup.item) { targetTree = dup.item; altCopied = true; }
          }
          const eng = window.GROUNDWORK_ENGINE;
          const basis = eng.getPlaneBasis(plane);
          const lp = eng.worldToPlane(targetTree.x, targetTree.y, basis);
          this.dragState = {
            type: 'tree-move',
            treeId: targetTree.id,
            startS: sec.s,
            origS: lp.s,
            origDepth: lp.depth,
            basis,
            altCopied
          };
          try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}
          this.render();
          return;
        }

        // 5e. Unlocked Case-Study Section Reference Image body click & drag (Alt+Drag copies!)
        const secImgHit = this._hitTestRefImageBody(sec.s, sec.z);
        if (secImgHit) {
          let targetImg = secImgHit;
          let altCopied = false;
          state.selectedRefImageId = secImgHit.id;
          this.api.selectItem('refimage', secImgHit.id, false);
          this.api.pushUndo();
          if (e.altKey && this.api.duplicateForAltCopy) {
            const dup = this.api.duplicateForAltCopy({ kind: 'refimage', id: secImgHit.id, skipUndo: true });
            if (dup && dup.item) { targetImg = dup.item; altCopied = true; }
          }
          if (this.api.renderImageToolbar) this.api.renderImageToolbar();
          this.dragState = {
            type: 'refimg-move',
            imgId: targetImg.id,
            startSec: sec,
            origS: targetImg.s,
            origZ: targetImg.z,
            altCopied
          };
          try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}
          this.render();
          return;
        }

        // 6. Empty canvas -> start Window (L->R) / Crossing (R->L) Marquee Box Selection
        if (!e.shiftKey) {
          this.api.clearSelection();
        }
        this.dragState = {
          type: 'marquee',
          startPos: pos,
          currPos: pos,
          shiftKey: !!e.shiftKey
        };
        try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}
        this.render();
      });

      this.canvas.addEventListener('pointermove', (e) => {
        const pos = this._getPointerPos(e);
        const sec = this.screenToSec(pos.x, pos.y);
        this._lastSecCursor = sec;
        const plane = this.api.getActivePlane();
        if (plane) {
          const basis = window.GROUNDWORK_ENGINE.getPlaneBasis(plane);
          const wp = window.GROUNDWORK_ENGINE.planeToWorld(sec.s, 0, basis);
          this.api.updateCursorReadout({ x: wp.x, y: wp.y, z: sec.z });
        }

        const state = this.api.getState();

        if (!this.dragState) {
          if (this.imgCalibrate && this.imgCalibrate.p1) {
            this.imgCalibrate.p2 = { s: sec.s, z: sec.z };
            this.canvas.style.cursor = 'crosshair';
            this.render();
            return;
          }
          if (state.tool === 'dimension' && this.dimDraft) {
            this.dimDraft.s2 = sec.s;
            this.dimDraft.z2 = sec.z;
            this.render();
            return;
          }
          if (state.tool === 'line' && this.penDraft) {
            const prev = this.penDraft.anchors[this.penDraft.anchors.length - 1];
            this.penDraft.cursor = this._snapAngleSec(prev, sec, e.shiftKey);
            this.render();
            return;
          }
          const prevHintKey = this.hoverPenHint ? `${this.hoverPenHint.badge}:${Math.round(this.hoverPenHint.x)}:${Math.round(this.hoverPenHint.y)}` : '';
          let nextHint = null;
          if (state.tool === 'line' && !this.penDraft) {
            const ep = this._hitTestSelectedLineEndpoint(pos.x, pos.y);
            if (ep && ep.ann && ep.handleKind === 'anchor' && Number.isInteger(ep.idx)) {
              const isOpenEnd = !ep.ann.closed && (ep.idx === 0 || ep.idx === ep.ann.anchors.length - 1);
              nextHint = { x: pos.x, y: pos.y, badge: isOpenEnd ? '◇' : '−' };
            } else if (ep && (ep.handleKind === 'in' || ep.handleKind === 'out')) {
              nextHint = { x: pos.x, y: pos.y, badge: '●' };
            } else {
              const selAnn = this._getEditableLineAnnotation(state);
              let seg = (selAnn && selAnn.anchors && selAnn.anchors.length >= 2) ? this._hitTestLineSegment(selAnn, pos.x, pos.y, 9) : null;
              if (!seg && state.layers.annotations) {
                const cands = (state.annotations || [])
                  .filter(a => a.view === 'section' && a.planeId === planeId && a.type === 'line' && a.anchors && a.anchors.length >= 2);
                for (let i = cands.length - 1; i >= 0; i--) {
                  seg = this._hitTestLineSegment(cands[i], pos.x, pos.y, 8);
                  if (seg) break;
                }
              }
              if (seg) nextHint = { x: pos.x, y: pos.y, badge: '+' };
            }
          }
          this.hoverPenHint = nextHint;
          const nextHintKey = nextHint ? `${nextHint.badge}:${Math.round(nextHint.x)}:${Math.round(nextHint.y)}` : '';
          if (prevHintKey !== nextHintKey) this.render();

          const hit = this._hitTestSlice(pos.x, pos.y, sec);
          this.hoverItem = hit ? { id: hit.slice.vol.id, mode: hit.mode } : null;
          if (this.spaceHeld) this.canvas.style.cursor = 'grab';
          else if (state.tool === 'text') this.canvas.style.cursor = 'text';
          else if (state.tool === 'line') this.canvas.style.cursor = nextHint ? 'pointer' : 'crosshair';
          else if (state.tool === 'dimension') this.canvas.style.cursor = 'crosshair';
          else if (this._hitTestSelectedDimEndpoint(pos.x, pos.y) || this._hitTestSelectedLineEndpoint(pos.x, pos.y) || this._hitTestDimTextBox(pos.x, pos.y)) this.canvas.style.cursor = 'pointer';
          else if (this._hitTestCircLiftHandle(pos.x, pos.y) || this._hitTestTerrainModSlice(sec) || this._hitTestSlabSlice(sec) || this._hitTestCanopySlice(sec)) this.canvas.style.cursor = 'ns-resize';
          else if (state.layers.annotations && this._hitTestAnnotations(pos.x, pos.y)) this.canvas.style.cursor = 'move';
          else if (hit && hit.mode === 'height') this.canvas.style.cursor = 'ns-resize';
          else if (hit) this.canvas.style.cursor = 'move';
          else this.canvas.style.cursor = 'default';
          return;
        }

        if (this.dragState.type === 'pan') {
          const dx = (pos.x - this.dragState.startX) / this.cam.pxPerM;
          const dy = (pos.y - this.dragState.startY) / this.cam.pxPerM;
          this.cam.cs = this.dragState.origCs - dx;
          this.cam.cz = this.dragState.origCz + dy;
          this.render();
          return;
        }

        if (this.dragState.type === 'line-draw' && this.lineDraft) {
          if (Math.hypot(pos.x - this.lineDraft.startPos.x, pos.y - this.lineDraft.startPos.y) > 4) {
            this.lineDraft.moved = true;
          }
          this.lineDraft.p2 = this._snapAngleSec(this.lineDraft.p1, sec, e.shiftKey);
          this.render();
          return;
        }

        if (this.dragState.type === 'dim-endpoint') {
          const dim = state.dimensions.find(d => d.id === this.dragState.dimId);
          if (!dim) return;
          const other = this.dragState.endKey === '1'
            ? { s: dim.s2, z: dim.z2 }
            : { s: dim.s1, z: dim.z1 };
          const snapped = this._snapAngleSec(other, sec, e.shiftKey);
          if (this.dragState.endKey === '1') {
            this.api.updateDimension(dim.id, { s1: snapped.s, z1: snapped.z }, { silentUndo: true });
          } else {
            this.api.updateDimension(dim.id, { s2: snapped.s, z2: snapped.z }, { silentUndo: true });
          }
          return;
        }

        if (this.dragState.type === 'dim-move') {
          const ds = sec.s - this.dragState.startSec.s;
          const dz = sec.z - this.dragState.startSec.z;
          const o = this.dragState.orig;
          this.api.updateDimension(this.dragState.dimId, {
            s1: o.s1 + ds, z1: o.z1 + dz,
            s2: o.s2 + ds, z2: o.z2 + dz
          }, { silentUndo: true });
          return;
        }

        if (this.dragState.type === 'pen-handle' && this.penDraft) {
          const anchor = this.penDraft.anchors[this.dragState.idx];
          if (anchor) {
            const pt = e.shiftKey ? this._snapAngleSec(anchor, sec, true) : sec;
            anchor.outS = pt.s - anchor.s;
            anchor.outZ = pt.z - anchor.z;
            if (!e.altKey) {
              anchor.inS = -anchor.outS;
              anchor.inZ = -anchor.outZ;
            }
            this.penDraft.cursor = { s: pt.s, z: pt.z };
            this.render();
          }
          return;
        }

        if (this.dragState.type === 'pen-convert-anchor') {
          const ann = state.annotations.find(a => a.id === this.dragState.annId);
          if (!ann || !ann.anchors || !ann.anchors[this.dragState.idx]) return;
          if (Math.hypot(pos.x - this.dragState.startPos.x, pos.y - this.dragState.startPos.y) > 3) {
            this.dragState.dragged = true;
          }
          if (this.dragState.dragged) {
            const anchors = ann.anchors.map(a => ({ ...a }));
            const cur = anchors[this.dragState.idx];
            const pt = e.shiftKey ? this._snapAngleSec(cur, sec, true) : sec;
            const os = pt.s - cur.s;
            const oz = pt.z - cur.z;
            cur.outS = os;
            cur.outZ = oz;
            cur.inS = -os;
            cur.inZ = -oz;
            this.api.updateAnnotation(ann.id, { anchors }, { silentUndo: true });
          }
          return;
        }

        if (this.dragState.type === 'pen-anchor-or-action') {
          const ann = state.annotations.find(a => a.id === this.dragState.annId);
          if (!ann || !ann.anchors || !ann.anchors[this.dragState.idx]) return;
          if (!this.dragState.dragged && Math.hypot(pos.x - this.dragState.startPos.x, pos.y - this.dragState.startPos.y) > 2.5) {
            this.dragState.dragged = true;
            if (!this.dragState.undoPushed) {
              this.api.pushUndo();
              this.dragState.undoPushed = true;
            }
          }
          if (this.dragState.dragged) {
            const anchors = ann.anchors.map(a => ({ ...a }));
            const cur = anchors[this.dragState.idx];
            let ds = sec.s - this.dragState.startSec.s;
            let dz = sec.z - this.dragState.startSec.z;
            if (e.shiftKey) { if (Math.abs(ds) >= Math.abs(dz)) dz = 0; else ds = 0; }
            cur.s = this.dragState.origAnchor.s + ds;
            cur.z = this.dragState.origAnchor.z + dz;
            this.api.updateAnnotation(ann.id, {
              anchors,
              p1: { s: anchors[0].s, z: anchors[0].z },
              p2: { s: anchors[anchors.length - 1].s, z: anchors[anchors.length - 1].z }
            }, { silentUndo: true });
          }
          return;
        }

        if (this.dragState.type === 'line-endpoint') {
          this.dragState.moved = true;
          const ann = state.annotations.find(a => a.id === this.dragState.annId);
          if (!ann) return;
          if (ann.anchors && ann.anchors.length >= 2 && Number.isInteger(this.dragState.idx)) {
            const anchors = ann.anchors.map(a => ({ ...a }));
            const cur = anchors[this.dragState.idx];
            if (!cur) return;
            if (this.dragState.handleKind === 'anchor') {
              const refPt = anchors[this.dragState.idx > 0 ? this.dragState.idx - 1 : 1] || cur;
              const snapped = this._snapAngleSec(refPt, sec, e.shiftKey);
              cur.s = snapped.s;
              cur.z = snapped.z;
            } else if (this.dragState.handleKind === 'out') {
              cur.outS = sec.s - cur.s;
              cur.outZ = sec.z - cur.z;
              if (!e.altKey) { cur.inS = -cur.outS; cur.inZ = -cur.outZ; }
            } else if (this.dragState.handleKind === 'in') {
              cur.inS = sec.s - cur.s;
              cur.inZ = sec.z - cur.z;
              if (!e.altKey) { cur.outS = -cur.inS; cur.outZ = -cur.inZ; }
            }
            this.api.updateAnnotation(ann.id, {
              anchors,
              p1: { s: anchors[0].s, z: anchors[0].z },
              p2: { s: anchors[anchors.length - 1].s, z: anchors[anchors.length - 1].z }
            }, { silentUndo: true });
            return;
          }
          const other = this.dragState.endpoint === 'p1' ? ann.p2 : ann.p1;
          const snapped = this._snapAngleSec(other, sec, e.shiftKey);
          this.api.updateAnnotation(ann.id, { [this.dragState.endpoint]: snapped }, { silentUndo: true });
          return;
        }

        if (this.dragState.type === 'ann-move') {
          let ds = sec.s - this.dragState.startSec.s;
          let dz = sec.z - this.dragState.startSec.z;
          if (e.shiftKey) { if (Math.abs(ds) >= Math.abs(dz)) dz = 0; else ds = 0; }
          if (this.dragState.kind === 'text') {
            this.api.updateAnnotation(this.dragState.annId, {
              s: this.dragState.orig.s + ds,
              z: this.dragState.orig.z + dz
            }, { silentUndo: true });
          } else {
            const patch = {
              p1: { s: this.dragState.orig.p1.s + ds, z: this.dragState.orig.p1.z + dz },
              p2: { s: this.dragState.orig.p2.s + ds, z: this.dragState.orig.p2.z + dz }
            };
            if (this.dragState.orig.anchors && this.dragState.orig.anchors.length) {
              patch.anchors = this.dragState.orig.anchors.map(a => ({ ...a, s: a.s + ds, z: a.z + dz }));
            }
            this.api.updateAnnotation(this.dragState.annId, patch, { silentUndo: true });
          }
          return;
        }

        if (this.dragState.type === 'height') {
          const totalH = Math.max(1.5, Math.min(24, sec.z - this.dragState.zBase - (this.dragState.roofOffsetAtGrip || 0)));
          const snappedTotal = Math.round(totalH * 10) / 10;
          const newFloorH = Math.max(1.2, Math.round((snappedTotal / this.dragState.floors) * 10) / 10);
          this.api.updateVolume(this.dragState.id, { floorHeight: newFloorH }, { silentUndo: true, sourceView: 'section' });
          return;
        }

        if (this.dragState.type === 'refimg-move') {
          let ds = sec.s - this.dragState.startSec.s;
          let dz = sec.z - this.dragState.startSec.z;
          if (e.shiftKey) {
            if (Math.abs(ds) >= Math.abs(dz)) dz = 0; else ds = 0;
          }
          this.api.updateRefImage(this.dragState.imgId, {
            s: Math.round((this.dragState.origS + ds) * 100) / 100,
            z: Math.round((this.dragState.origZ + dz) * 100) / 100
          }, { silentUndo: true, sourceView: 'section' });
          return;
        }

        if (this.dragState.type === 'refimg-crop') {
          const o = this.dragState.origImg;
          const hk = this.dragState.handleKind;
          const cL0 = Number.isFinite(o.cropL) ? o.cropL : 0;
          const cT0 = Number.isFinite(o.cropT) ? o.cropT : 0;
          const cR0 = Number.isFinite(o.cropR) ? o.cropR : 1;
          const cB0 = Number.isFinite(o.cropB) ? o.cropB : 1;
          const spanU = Math.max(0.04, cR0 - cL0);
          const spanV = Math.max(0.04, cB0 - cT0);
          const ds = sec.s - this.dragState.startSec.s;
          const dz = sec.z - this.dragState.startSec.z;
          const dNormU = ds / Math.max(0.2, o.widthM);
          const dNormV = -dz / Math.max(0.2, o.heightM); // +Z is up, +T is down
          let cL = cL0, cT = cT0, cR = cR0, cB = cB0;
          if (hk.includes('w')) cL = Math.max(0, Math.min(cR - 0.04, cL0 + dNormU * spanU));
          if (hk.includes('e')) cR = Math.min(1, Math.max(cL + 0.04, cR0 + dNormU * spanU));
          if (hk.includes('n')) cT = Math.max(0, Math.min(cB - 0.04, cT0 + dNormV * spanV));
          if (hk.includes('s')) cB = Math.min(1, Math.max(cT + 0.04, cB0 + dNormV * spanV));
          const newW = Math.max(0.5, o.widthM * ((cR - cL) / spanU));
          const newH = Math.max(0.5, o.heightM * ((cB - cT) / spanV));
          const midUShift = (((cL + cR) * 0.5) - ((cL0 + cR0) * 0.5)) / spanU * o.widthM;
          const midVShift = (((cT + cB) * 0.5) - ((cT0 + cB0) * 0.5)) / spanV * o.heightM;
          this.api.updateRefImage(o.id, {
            cropL: Math.round(cL * 1000) / 1000,
            cropT: Math.round(cT * 1000) / 1000,
            cropR: Math.round(cR * 1000) / 1000,
            cropB: Math.round(cB * 1000) / 1000,
            widthM: Math.round(newW * 100) / 100,
            heightM: Math.round(newH * 100) / 100,
            s: Math.round((o.s + midUShift) * 100) / 100,
            z: Math.round((o.z - midVShift) * 100) / 100
          }, { silentUndo: true, sourceView: 'section' });
          return;
        }

        if (this.dragState.type === 'refimg-resize') {
          const o = this.dragState.origImg;
          const curDist = Math.max(0.4, Math.hypot(sec.s - o.s, sec.z - o.z));
          const ratio = curDist / Math.max(0.2, this.dragState.startDist);
          const newW = Math.max(1, Math.min(800, Math.round(o.widthM * ratio * 100) / 100));
          const newH = Math.max(1, Math.min(800, Math.round(o.heightM * ratio * 100) / 100));
          this.api.updateRefImage(o.id, { widthM: newW, heightM: newH, scaleNote: `Manual (${newW.toFixed(1)}m)` }, { silentUndo: true, sourceView: 'section' });
          return;
        }

        if (this.dragState.type === 'move') {
          let ds = sec.s - this.dragState.startSec.s;
          let dz = sec.z - this.dragState.startSec.z;
          const activePlane = this.api.getActivePlane();
          const basis = window.GROUNDWORK_ENGINE.getPlaneBasis(activePlane);
          if (state.layers.snap !== false && (!e.altKey || this.dragState.altCopied)) {
            const snap = this._computeSecMoveSnap(ds, dz, basis, state);
            ds = snap.ds;
            dz = snap.dz;
            this.snapGuides = snap.guides || [];
          } else {
            this.snapGuides = [];
          }
          const dx = ds * basis.tx;
          const dy = ds * basis.ty;
          const updates = [];
          for (const [id, orig] of Object.entries(this.dragState.origins)) {
            updates.push({
              id,
              x: orig.x + dx,
              y: orig.y + dy,
              zBase: Math.round((orig.zBase + dz) * 100) / 100
            });
          }
          this.api.updateVolumesBatch(updates, { silentUndo: true, sourceView: 'section' });
          return;
        }

        if (this.dragState.type === 'circ-end-lift') {
          const d = this.dragState;
          let newZ = d.origZ + (sec.z - d.startZ);
          if (state.layers.snap !== false && !e.altKey) {
            const zTol = 0.45;
            let best = null;
            const tryZ = (tz, s1, s2, label) => {
              const err = Math.abs(newZ - tz);
              if (err < zTol && (!best || err < best.err)) {
                best = { err, z: tz, s1: Math.min(d.sPos, s1) - 3, s2: Math.max(d.sPos, s2) + 3, label };
              }
            };
            tryZ(d.baseZ, d.sPos - 4, d.sPos + 4, 'Grade Z');
            for (const other of (this.lastSlices || [])) {
              if (!other || !other.vol) continue;
              tryZ(other.zBase, other.sMin, other.sMax, `Base Z (${other.vol.ref})`);
              tryZ(other.zTop, other.sMin, other.sMax, `Top Z (${other.vol.ref})`);
            }
            for (const ps of (this.lastPadSlices || [])) {
              const sp0 = ps.spans[0];
              tryZ(ps.padZMid, sp0 ? sp0.sMin : d.sPos - 4, sp0 ? sp0.sMax : d.sPos + 4, `Pad Z (${ps.mod.name})`);
            }
            if (best) {
              newZ = Math.round(best.z * 100) / 100;
              this.snapGuides = [{ s1: best.s1, z1: newZ, s2: best.s2, z2: newZ, label: best.label }];
            } else {
              this.snapGuides = [];
            }
          } else {
            this.snapGuides = [];
          }
          const lift = Math.round((newZ - d.baseZ) * 100) / 100;
          const patch = d.end === 'start'
            ? (d.autoTerrainZ ? { startLift: lift } : { startLift: lift, zStart: Math.round(newZ * 100) / 100 })
            : (d.autoTerrainZ ? { endLift: lift } : { endLift: lift, zEnd: Math.round(newZ * 100) / 100 });
          this.api.updateCirculation(d.circId, patch, { silentUndo: true, sourceView: 'section' });
          return;
        }

        if (this.dragState.type === 'group-move' && this.api.applyGroupTransform) {
          const ds = sec.s - this.dragState.startSec.s;
          const dz = sec.z - this.dragState.startSec.z;
          const activePlane = this.api.getActivePlane();
          const basis = window.GROUNDWORK_ENGINE.getPlaneBasis(activePlane);
          this.api.applyGroupTransform(this.dragState.groupOrigin, ds * basis.tx, ds * basis.ty, 0, dz, {
            silentUndo: true,
            sourceView: 'section',
            adaptToHill: Math.abs(dz) < 0.05
          });
          return;
        }

        if (this.dragState.type === 'tmod-sec-draw' || this.dragState.type === 'slab-sec-draw') {
          this.dragState.currPos = pos;
          this.dragState.currSec = sec;
          this.render();
          return;
        }

        if (this.dragState.type === 'slab-z') {
          let rawZ = this.dragState.origZTop + (sec.z - this.dragState.startZ);
          if (state.layers.snap !== false && !e.altKey) {
            const sp = this._computeSecPadSnap(this.dragState.slabId, this.dragState.midS, rawZ);
            rawZ = sp.z;
            this.snapGuides = sp.guides || [];
          } else {
            this.snapGuides = [];
          }
          this.api.updateSlab(this.dragState.slabId, { zTop: Math.round(rawZ * 100) / 100 }, { silentUndo: true, sourceView: 'section' });
          return;
        }

        if (this.dragState.type === 'canopy-z') {
          const newZEave = Math.round((this.dragState.origZEave + (sec.z - this.dragState.startZ)) * 100) / 100;
          this.api.updateCanopy(this.dragState.canopyId, { autoHeight: false, zEave: newZEave }, { silentUndo: true, sourceView: 'section' });
          return;
        }

        if (this.dragState.type === 'tmod-sec-stretch') {
          const d = this.dragState;
          let deltaS = sec.s - d.startS;
          if (d.side === 'left') {
            deltaS = Math.min(deltaS, (d.sMax - 1.0) - d.sMin);
          } else {
            deltaS = Math.max(deltaS, (d.sMin + 1.0) - d.sMax);
          }
          const newPts = d.origPts.map((pt, idx) => {
            const moveIt = d.side === 'left'
              ? (d.origLocals[idx].s <= d.sMid)
              : (d.origLocals[idx].s > d.sMid);
            return moveIt
              ? {
                x: Math.round((pt.x + d.basis.tx * deltaS) * 100) / 100,
                y: Math.round((pt.y + d.basis.ty * deltaS) * 100) / 100
              }
              : { x: pt.x, y: pt.y };
          });
          this.api.updateTerrainMod(d.modId, { pts: newPts }, { silentUndo: true, sourceView: 'section' });
          return;
        }

        if (this.dragState.type === 'tree-move') {
          const d = this.dragState;
          const ds = sec.s - d.startS;
          const eng = window.GROUNDWORK_ENGINE;
          const wp = eng.planeToWorld(d.origS + ds, d.origDepth, d.basis);
          const supZ = eng.getSupportSurfaceZ
            ? eng.getSupportSurfaceZ(wp.x, wp.y)
            : (eng.getPadGroundZ ? eng.getPadGroundZ(wp.x, wp.y) : eng.getGroundZ(wp.x, wp.y));
          this.api.updatePlacedTree(d.treeId, {
            x: Math.round(wp.x * 100) / 100,
            y: Math.round(wp.y * 100) / 100,
            z: Math.round(supZ * 100) / 100
          }, { silentUndo: true, sourceView: 'section' });
          return;
        }

        if (this.dragState.type === 'tmod-z') {
          let rawZ = this.dragState.origPadZ + (sec.z - this.dragState.startZ);
          if (state.layers.snap !== false && !e.altKey) {
            const sp = this._computeSecPadSnap(this.dragState.modId, this.dragState.padMidS, rawZ);
            rawZ = sp.z;
            this.snapGuides = sp.guides || [];
          } else {
            this.snapGuides = [];
          }
          const effDz = rawZ - this.dragState.origPadZ;
          const patch = this.dragState.mode === 'terrace'
            ? { zOffset: Math.round(((this.dragState.origZOffset || 0) + effDz) * 100) / 100 }
            : (this.dragState.mode === 'offset'
              ? { deltaZ: Math.round((this.dragState.origDeltaZ + effDz) * 100) / 100 }
              : { targetZ: Math.round((this.dragState.origTargetZ + effDz) * 100) / 100 });
          this.api.updateTerrainMod(this.dragState.modId, patch, { silentUndo: true, sourceView: 'section' });
          return;
        }

        if (this.dragState.type === 'marquee') {
          this.dragState.currPos = pos;
          this.render();
        }
      });

      this.canvas.addEventListener('pointerup', (e) => {
        if (!this.dragState) return;
        this.snapGuides = [];
        if (this.dragState.type === 'tmod-sec-draw' || this.dragState.type === 'slab-sec-draw') {
          const d = this.dragState;
          const s1 = d.startSec.s, s2 = d.currSec.s;
          let sMin = Math.min(s1, s2), sMax = Math.max(s1, s2);
          if (sMax - sMin < 1.0) {
            const midS = (s1 + s2) * 0.5;
            sMin = midS - 4.0;
            sMax = midS + 4.0;
          }
          const eng = window.GROUNDWORK_ENGINE;
          const pts = [
            eng.planeToWorld(sMin, -4, d.basis),
            eng.planeToWorld(sMax, -4, d.basis),
            eng.planeToWorld(sMax, 4, d.basis),
            eng.planeToWorld(sMin, 4, d.basis)
          ].map(p => ({ x: Math.round(p.x * 100) / 100, y: Math.round(p.y * 100) / 100 }));
          if (d.type === 'slab-sec-draw') {
            this.api.addSlab({
              shape: 'poly',
              pts,
              zTop: Math.round(d.currSec.z * 100) / 100,
              thickness: 0.35,
              supportMode: 'cantilever',
              rotDeg: Math.round(((d.plane && d.plane.angleDeg) || 0) * 10) / 10
            });
          } else if (d.toolKind === 'terrace') {
            this.api.addTerrainMod({
              shape: 'poly',
              pts,
              mode: 'terrace',
              planted: true,
              plantStyle: 'terrace',
              batterSlope: 1.8,
              rotDeg: Math.round(((d.plane && d.plane.angleDeg) || 0) * 10) / 10,
              retainingWalls: false
            });
          } else {
            this.api.addTerrainMod({
              shape: 'poly',
              pts,
              mode: 'flatten',
              targetZ: Math.round(d.currSec.z * 100) / 100,
              rotDeg: Math.round(((d.plane && d.plane.angleDeg) || 0) * 10) / 10,
              retainingWalls: false
            });
          }
        }
        if (this.dragState.type === 'marquee') {
          const a = this.screenToSec(this.dragState.startPos.x, this.dragState.startPos.y);
          const b = this.screenToSec(this.dragState.currPos.x, this.dragState.currPos.y);
          const minS = Math.min(a.s, b.s), maxS = Math.max(a.s, b.s);
          const minZ = Math.min(a.z, b.z), maxZ = Math.max(a.z, b.z);
          const isWindow = this.dragState.currPos.x >= this.dragState.startPos.x;
          if (Math.hypot(this.dragState.currPos.x - this.dragState.startPos.x, this.dragState.currPos.y - this.dragState.startPos.y) > 6) {
            const st = this.api.getState();
            const pl = this.api.getActivePlane();
            const hits = { volumes: [], terrain: [], circulation: [], slab: [], canopy: [], tree: [], waterway: [], waternode: [], annotation: [], dim: [] };
            const matchBox = (s0, s1, z0, z1) => {
              const loS = Math.min(s0, s1), hiS = Math.max(s0, s1);
              const loZ = Math.min(z0, z1), hiZ = Math.max(z0, z1);
              return isWindow
                ? (loS >= minS && hiS <= maxS && loZ >= minZ && hiZ <= maxZ)
                : (hiS >= minS && loS <= maxS && hiZ >= minZ && loZ <= maxZ);
            };
            for (const sl of this.lastSlices) {
              if (matchBox(sl.sMin, sl.sMax, sl.zBase, sl.zPeak || sl.zTop)) hits.volumes.push(sl.vol.id);
            }
            for (const ps of (this.lastPadSlices || [])) {
              for (const sp of ps.spans) {
                if (matchBox(sp.sMin, sp.sMax, ps.padZMid - 0.5, ps.padZMid + 0.5)) {
                  hits.terrain.push(ps.mod.id);
                  break;
                }
              }
            }
            for (const cs of (this.lastCircSlices || [])) {
              if (matchBox(cs.sMin, cs.sMax, cs.zMin, cs.zMax)) hits.circulation.push(cs.circ.id);
            }
            for (const sls of (this.lastSlabSlices || [])) {
              if (matchBox(sls.sMin, sls.sMax, sls.zBot, sls.zTop)) hits.slab.push(sls.slab.id);
            }
            for (const cns of (this.lastCanopySlices || [])) {
              if (matchBox(cns.sMin, cns.sMax, cns.zEave - 0.5, cns.zPeak + 0.5)) hits.canopy.push(cns.canopy.id);
            }
            for (const tb of (this.lastTreeBoxes || [])) {
              if (matchBox(tb.sMin, tb.sMax, tb.zMin, tb.zMax)) hits.tree.push(tb.tree.id);
            }
            for (const wb of (this.lastWaterwayBoxes || [])) {
              if (matchBox(wb.sMin, wb.sMax, wb.zMin, wb.zMax)) hits.waterway.push(wb.ww.id);
            }
            for (const nb of (this.lastWaterNodeBoxes || [])) {
              if (matchBox(nb.sMin, nb.sMax, nb.zMin, nb.zMax)) hits.waternode.push(nb.wn.id);
            }
            if (pl) {
              for (const ann of (st.annotations || [])) {
                if (ann.view !== 'section' || ann.planeId !== pl.id) continue;
                if (ann.type === 'text') {
                  if (matchBox(ann.s - 0.5, ann.s + 0.5, ann.z - 0.4, ann.z + 0.4)) hits.annotation.push(ann.id);
                } else if (ann.p1 && ann.p2 && matchBox(ann.p1.s, ann.p2.s, ann.p1.z, ann.p2.z)) {
                  hits.annotation.push(ann.id);
                }
              }
              for (const dm of (st.dimensions || [])) {
                if (dm.view !== 'section' || dm.planeId !== pl.id) continue;
                if (Number.isFinite(dm.s1) && Number.isFinite(dm.s2) && matchBox(dm.s1, dm.s2, dm.z1, dm.z2)) hits.dim.push(dm.id);
              }
            }
            const totalHits = Object.values(hits).reduce((acc, arr) => acc + arr.length, 0);
            if (totalHits > 0) {
              this.api.setMultiSelection(hits, this.dragState.shiftKey);
            }
          }
        }
        if (this.dragState.type === 'pen-handle' && this.penDraft) {
          this.penDraft.draggingHandle = false;
        }
        if (this.dragState.type === 'pen-convert-anchor') {
          const st = this.api.getState();
          const ann = (st.annotations || []).find(a => a.id === this.dragState.annId);
          if (ann && ann.anchors && ann.anchors[this.dragState.idx]) {
            if (!this.dragState.dragged) {
              const anchors = ann.anchors.map(a => ({ ...a }));
              anchors[this.dragState.idx] = { ...anchors[this.dragState.idx], inS: 0, inZ: 0, outS: 0, outZ: 0 };
              this.api.updateAnnotation(ann.id, { anchors }, { silentUndo: true, forceSidebar: true });
            } else {
              this.api.refreshAll({ forceSidebar: true });
            }
          }
        }
        if (this.dragState.type === 'pen-anchor-or-action') {
          const st = this.api.getState();
          const ann = (st.annotations || []).find(a => a.id === this.dragState.annId);
          if (ann && ann.anchors) {
            if (this.dragState.dragged) {
              this.api.refreshAll({ forceSidebar: true });
            } else if (this.dragState.action === 'delete' && ann.anchors.length > 2) {
              const idx = this.dragState.idx;
              const next = ann.anchors.filter((_, i) => i !== idx).map(a => ({ ...a }));
              this.selectedAnchor = null;
              this.api.updateAnnotation(ann.id, {
                anchors: next,
                p1: { s: next[0].s, z: next[0].z },
                p2: { s: next[next.length - 1].s, z: next[next.length - 1].z }
              }, { forceSidebar: true });
            } else if (this.dragState.action === 'resume' && !ann.closed) {
              let nextAnchors = ann.anchors.map(a => ({ ...a }));
              if (this.dragState.idx === 0) {
                nextAnchors = nextAnchors.reverse().map(a => ({
                  ...a,
                  inS: a.outS || 0, inZ: a.outZ || 0,
                  outS: a.inS || 0, outZ: a.inZ || 0
                }));
              }
              const lastA = nextAnchors[nextAnchors.length - 1];
              this.penDraft = {
                resumeAnnId: ann.id,
                planeId: ann.planeId,
                anchors: nextAnchors,
                cursor: { s: lastA.s, z: lastA.z },
                draggingHandle: false
              };
            }
          }
        }
        if (this.dragState.type === 'line-endpoint' && !this.dragState.moved) {
          this.api.refreshAll({ forceSidebar: true });
        }
        if (this.dragState.type === 'line-draw' && this.lineDraft && this.lineDraft.moved) {
          const p2 = this.lineDraft.p2;
          if (Math.hypot(p2.s - this.lineDraft.p1.s, p2.z - this.lineDraft.p1.z) > 0.2) {
            this.api.addAnnotation({
              type: 'line',
              view: 'section',
              planeId: this.lineDraft.planeId,
              p1: { ...this.lineDraft.p1 },
              p2: { ...p2 },
              startCap: 'none',
              endCap: 'arrow',
              dashed: false,
              strokeWidth: 1.5,
              color: 'ink'
            });
          }
          this.lineDraft = null;
        }
        try { this.canvas.releasePointerCapture(e.pointerId); } catch (_) {}
        this.dragState = null;
        this.render();
      });
    }

    _classifyWheelGesture(e, imode) {
      if (e.ctrlKey) return 'pinch';
      if (imode === 'trackpad') return 'pan';
      if (imode === 'mouse') return 'zoom';
      const now = performance.now();
      const absX = Math.abs(e.deltaX || 0);
      // Mouse scroll wheel (vertical scroll with no horizontal deltaX) ALWAYS zooms in/out cleanly
      if (e.deltaMode !== 0 || absX < 1.5) {
        this._wheelSession = { mode: 'zoom', lastTs: now };
        return 'zoom';
      }
      this._wheelSession = { mode: 'pan', lastTs: now };
      return 'pan';
    }

    _snapAngleSec(origin, target, shiftKey) {
      if (!shiftKey || !origin) return { s: target.s, z: target.z };
      const ds = target.s - origin.s;
      const dz = target.z - origin.z;
      const dist = Math.hypot(ds, dz);
      if (dist < 1e-6) return { s: target.s, z: target.z };
      const step = Math.PI * 0.5; // 90 deg strict Horizontal/Vertical Ortho snap
      const ang = Math.round(Math.atan2(dz, ds) / step) * step;
      return { s: origin.s + Math.cos(ang) * dist, z: origin.z + Math.sin(ang) * dist };
    }

    _distPointToSegment(px, py, ax, ay, bx, by) {
      const dx = bx - ax, dy = by - ay;
      const len2 = dx * dx + dy * dy;
      if (len2 < 1e-6) return Math.hypot(px - ax, py - ay);
      const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
      return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
    }

    _hitTestSelectedDimEndpoint(sx, sy) {
      const state = this.api.getState();
      const plane = this.api.getActivePlane();
      if (!plane || !state.selectedItem || state.selectedItem.kind !== 'dim') return null;
      const dim = state.dimensions.find(d => d.id === state.selectedItem.id && d.view === 'section' && d.planeId === plane.id);
      if (!dim) return null;
      const p1 = this.secToScreen(dim.s1, dim.z1);
      const p2 = this.secToScreen(dim.s2, dim.z2);
      if (Math.hypot(sx - p1.x, sy - p1.y) <= 9) return { dim, endpoint: '1' };
      if (Math.hypot(sx - p2.x, sy - p2.y) <= 9) return { dim, endpoint: '2' };
      return null;
    }

    _hitTestDimTextBox(sx, sy) {
      for (let i = this.dimHitBoxes.length - 1; i >= 0; i--) {
        const b = this.dimHitBoxes[i];
        if (b.ang !== undefined && b.cx !== undefined && b.cy !== undefined) {
          const dx = sx - b.cx, dy = sy - b.cy;
          const c = Math.cos(-b.ang), s = Math.sin(-b.ang);
          const lx = dx * c - dy * s;
          const ly = dx * s + dy * c;
          if (Math.abs(lx) <= b.w * 0.5 + 3 && Math.abs(ly) <= b.h * 0.5 + 3) return b;
        } else if (sx >= b.x && sx <= b.x + b.w && sy >= b.y && sy <= b.y + b.h) {
          return b;
        }
      }
      return null;
    }

    _commitPenDraft(closed = false) {
      if (!this.penDraft || !this.penDraft.anchors || this.penDraft.anchors.length < 2) {
        this.penDraft = null;
        this.render();
        return;
      }
      const resumeId = this.penDraft.resumeAnnId || null;
      const anchors = this.penDraft.anchors.map(a => ({ ...a }));
      const planeId = this.penDraft.planeId;
      this.penDraft = null;
      if (resumeId) {
        this.api.updateAnnotation(resumeId, {
          anchors,
          closed: !!closed,
          p1: { s: anchors[0].s, z: anchors[0].z },
          p2: { s: anchors[anchors.length - 1].s, z: anchors[anchors.length - 1].z }
        }, { forceSidebar: true });
        this.api.selectItem('line', resumeId);
        this.selectedAnchor = { annId: resumeId, idx: anchors.length - 1 };
        this.render();
        return;
      }
      const ann = this.api.addAnnotation({
        type: 'line',
        view: 'section',
        planeId,
        anchors,
        closed: !!closed,
        p1: { s: anchors[0].s, z: anchors[0].z },
        p2: { s: anchors[anchors.length - 1].s, z: anchors[anchors.length - 1].z },
        startCap: 'none',
        endCap: 'none',
        dashed: false,
        strokeWidth: 1.8,
        color: 'ink'
      });
      if (ann) {
        this.api.selectItem('line', ann.id);
        this.selectedAnchor = { annId: ann.id, idx: anchors.length - 1 };
      }
      this.render();
    }

    _getEditableLineAnnotation(state) {
      const plane = this.api.getActivePlane();
      if (!plane || !state || !state.layers.annotations) return null;
      if (state.selectedItem && state.selectedItem.kind === 'line') {
        return (state.annotations || []).find(a => a.id === state.selectedItem.id && a.view === 'section' && a.planeId === plane.id) || null;
      }
      const ms = state.multiSelected && state.multiSelected.annotation;
      if (Array.isArray(ms) && ms.length === 1) {
        return (state.annotations || []).find(a => a.id === ms[0] && a.view === 'section' && a.planeId === plane.id && a.type === 'line') || null;
      }
      return null;
    }

    _splitCubicSec(a, b, t) {
      const clampedT = Math.max(0.05, Math.min(0.95, t));
      const mt = 1 - clampedT;
      const p0s = a.s, p0z = a.z;
      const p1s = a.s + (a.outS || 0), p1z = a.z + (a.outZ || 0);
      const p2s = b.s + (b.inS || 0), p2z = b.z + (b.inZ || 0);
      const p3s = b.s, p3z = b.z;
      const q0s = mt * p0s + clampedT * p1s, q0z = mt * p0z + clampedT * p1z;
      const q1s = mt * p1s + clampedT * p2s, q1z = mt * p1z + clampedT * p2z;
      const q2s = mt * p2s + clampedT * p3s, q2z = mt * p2z + clampedT * p3z;
      const r0s = mt * q0s + clampedT * q1s, r0z = mt * q0z + clampedT * q1z;
      const r1s = mt * q1s + clampedT * q2s, r1z = mt * q1z + clampedT * q2z;
      const ss = mt * r0s + clampedT * r1s, sz = mt * r0z + clampedT * r1z;
      return {
        aOutS: q0s - p0s,
        aOutZ: q0z - p0z,
        mid: {
          s: ss,
          z: sz,
          inS: r0s - ss,
          inZ: r0z - sz,
          outS: r1s - ss,
          outZ: r1z - sz
        },
        bInS: q2s - p3s,
        bInZ: q2z - p3z
      };
    }

    _hitTestLineSegment(ann, sx, sy, tol = 9) {
      if (!ann || !ann.anchors || ann.anchors.length < 2) return null;
      const nSeg = ann.closed ? ann.anchors.length : ann.anchors.length - 1;
      let best = null;
      const steps = 16;
      for (let k = 0; k < nSeg; k++) {
        const a = ann.anchors[k];
        const b = ann.anchors[(k + 1) % ann.anchors.length];
        const p0 = this.secToScreen(a.s, a.z);
        const c1 = this.secToScreen(a.s + (a.outS || 0), a.z + (a.outZ || 0));
        const c2 = this.secToScreen(b.s + (b.inS || 0), b.z + (b.inZ || 0));
        const p3 = this.secToScreen(b.s, b.z);
        let prev = p0;
        for (let stp = 1; stp <= steps; stp++) {
          const t = stp / steps, mt = 1 - t;
          const qx = mt * mt * mt * p0.x + 3 * mt * mt * t * c1.x + 3 * mt * t * t * c2.x + t * t * t * p3.x;
          const qy = mt * mt * mt * p0.y + 3 * mt * mt * t * c1.y + 3 * mt * t * t * c2.y + t * t * t * p3.y;
          const dist = this._distPointToSegment(sx, sy, prev.x, prev.y, qx, qy);
          if (dist <= tol && (!best || dist < best.dist)) {
            const tPrev = (stp - 1) / steps;
            const dx = qx - prev.x, dy = qy - prev.y;
            const len2 = dx * dx + dy * dy;
            const localFrac = len2 > 1e-6 ? Math.max(0, Math.min(1, ((sx - prev.x) * dx + (sy - prev.y) * dy) / len2)) : 0.5;
            const tEst = tPrev + localFrac * (t - tPrev);
            best = { ann, segIdx: k, t: Math.max(0.05, Math.min(0.95, tEst)), dist };
          }
          prev = { x: qx, y: qy };
        }
      }
      return best;
    }

    _insertAnchorOnSecPath(ann, segIdx, t, forceSidebar = false) {
      if (!ann || !ann.anchors || ann.anchors.length < 2) return null;
      const anchors = ann.anchors.map(a => ({ ...a }));
      const nextIdx = (segIdx + 1) % anchors.length;
      const a = anchors[segIdx];
      const b = anchors[nextIdx];
      const split = this._splitCubicSec(a, b, t);
      a.outS = split.aOutS;
      a.outZ = split.aOutZ;
      b.inS = split.bInS;
      b.inZ = split.bInZ;
      const insIdx = segIdx + 1;
      anchors.splice(insIdx, 0, split.mid);
      this.api.selectItem('line', ann.id);
      this.selectedAnchor = { annId: ann.id, idx: insIdx };
      this.api.updateAnnotation(ann.id, {
        anchors,
        p1: { s: anchors[0].s, z: anchors[0].z },
        p2: { s: anchors[anchors.length - 1].s, z: anchors[anchors.length - 1].z }
      }, { forceSidebar });
      return insIdx;
    }

    _toggleAnchorSmoothSec(ann, idx) {
      if (!ann || !ann.anchors || idx < 0 || idx >= ann.anchors.length) return;
      const anchors = ann.anchors.map(a => ({ ...a }));
      const cur = anchors[idx];
      const hasHandles = Math.hypot(cur.inS || 0, cur.inZ || 0) > 0.05 || Math.hypot(cur.outS || 0, cur.outZ || 0) > 0.05;
      if (hasHandles) {
        cur.inS = 0; cur.inZ = 0; cur.outS = 0; cur.outZ = 0;
      } else {
        const n = anchors.length;
        const prev = anchors[ann.closed ? (idx - 1 + n) % n : Math.max(0, idx - 1)];
        const nxt = anchors[ann.closed ? (idx + 1) % n : Math.min(n - 1, idx + 1)];
        const ts = (nxt.s - prev.s) * 0.25;
        const tz = (nxt.z - prev.z) * 0.25;
        cur.inS = -ts; cur.inZ = -tz; cur.outS = ts; cur.outZ = tz;
      }
      this.selectedAnchor = { annId: ann.id, idx };
      this.api.updateAnnotation(ann.id, { anchors }, { forceSidebar: true });
    }

    deleteSelectedAnchor() {
      const state = this.api.getState();
      const ann = this._getEditableLineAnnotation(state);
      if (!ann || !ann.anchors || ann.anchors.length <= 2 || !this.selectedAnchor || this.selectedAnchor.annId !== ann.id) {
        return false;
      }
      const idx = this.selectedAnchor.idx;
      if (!Number.isInteger(idx) || idx < 0 || idx >= ann.anchors.length) return false;
      const next = ann.anchors.filter((_, i) => i !== idx).map(a => ({ ...a }));
      this.selectedAnchor = { annId: ann.id, idx: Math.min(idx, next.length - 1) };
      this.api.updateAnnotation(ann.id, {
        anchors: next,
        p1: { s: next[0].s, z: next[0].z },
        p2: { s: next[next.length - 1].s, z: next[next.length - 1].z }
      }, { forceSidebar: true });
      return true;
    }

    _hitTestSelectedLineEndpoint(sx, sy) {
      const state = this.api.getState();
      const ann = this._getEditableLineAnnotation(state);
      if (!ann) return null;
      if (ann.anchors && ann.anchors.length >= 2) {
        let bestAnchor = null;
        let bestHandle = null;
        for (let i = 0; i < ann.anchors.length; i++) {
          const a = ann.anchors[i];
          const sp = this.secToScreen(a.s, a.z);
          const dA = Math.hypot(sx - sp.x, sy - sp.y);
          if (dA <= 7 && (!bestAnchor || dA < bestAnchor.dist)) {
            bestAnchor = { ann, handleKind: 'anchor', idx: i, dist: dA };
          }
          if (Math.hypot(a.inS || 0, a.inZ || 0) > 0.05) {
            const si = this.secToScreen(a.s + a.inS, a.z + a.inZ);
            const dI = Math.hypot(sx - si.x, sy - si.y);
            if (dI <= 6 && (!bestHandle || dI < bestHandle.dist)) {
              bestHandle = { ann, handleKind: 'in', idx: i, dist: dI };
            }
          }
          if (Math.hypot(a.outS || 0, a.outZ || 0) > 0.05) {
            const so = this.secToScreen(a.s + a.outS, a.z + a.outZ);
            const dO = Math.hypot(sx - so.x, sy - so.y);
            if (dO <= 6 && (!bestHandle || dO < bestHandle.dist)) {
              bestHandle = { ann, handleKind: 'out', idx: i, dist: dO };
            }
          }
        }
        if (bestAnchor && bestHandle) {
          return bestAnchor.dist <= bestHandle.dist + 0.5 ? bestAnchor : bestHandle;
        }
        return bestAnchor || bestHandle;
      }
      const p1 = this.secToScreen(ann.p1.s, ann.p1.z);
      const p2 = this.secToScreen(ann.p2.s, ann.p2.z);
      if (Math.hypot(sx - p1.x, sy - p1.y) <= 9) return { ann, endpoint: 'p1' };
      if (Math.hypot(sx - p2.x, sy - p2.y) <= 9) return { ann, endpoint: 'p2' };
      return null;
    }

    _hitTestAnnotations(sx, sy) {
      const state = this.api.getState();
      const plane = this.api.getActivePlane();
      if (!plane || !state.layers.annotations) return null;
      for (let i = this.annHitBoxes.length - 1; i >= 0; i--) {
        const b = this.annHitBoxes[i];
        if (sx >= b.x && sx <= b.x + b.w && sy >= b.y && sy <= b.y + b.h) {
          const ann = state.annotations.find(a => a.id === b.id);
          if (ann) return { kind: 'text', ann };
        }
      }
      const lines = (state.annotations || [])
        .filter(a => a.view === 'section' && a.planeId === plane.id && a.type === 'line')
        .sort((a, b) => ((a.front !== false ? 1 : 0) - (b.front !== false ? 1 : 0)) || ((a.zOrder || 0) - (b.zOrder || 0)));
      for (let i = lines.length - 1; i >= 0; i--) {
        const ann = lines[i];
        if (ann.anchors && ann.anchors.length >= 2) {
          const nSeg = ann.closed ? ann.anchors.length : ann.anchors.length - 1;
          const sampledScr = [];
          for (let k = 0; k < nSeg; k++) {
            const a = ann.anchors[k];
            const b = ann.anchors[(k + 1) % ann.anchors.length];
            const p0 = this.secToScreen(a.s, a.z);
            const c1 = this.secToScreen(a.s + (a.outS || 0), a.z + (a.outZ || 0));
            const c2 = this.secToScreen(b.s + (b.inS || 0), b.z + (b.inZ || 0));
            const p3 = this.secToScreen(b.s, b.z);
            let prev = p0;
            sampledScr.push(p0);
            for (let step = 1; step <= 10; step++) {
              const t = step / 10, mt = 1 - t;
              const qx = mt * mt * mt * p0.x + 3 * mt * mt * t * c1.x + 3 * mt * t * t * c2.x + t * t * t * p3.x;
              const qy = mt * mt * mt * p0.y + 3 * mt * mt * t * c1.y + 3 * mt * t * t * c2.y + t * t * t * p3.y;
              if (this._distPointToSegment(sx, sy, prev.x, prev.y, qx, qy) <= 8) {
                return { kind: 'line', ann };
              }
              prev = { x: qx, y: qy };
              sampledScr.push(prev);
            }
          }
          if (ann.closed && sampledScr.length >= 3) {
            let inside = false;
            for (let p = 0, q = sampledScr.length - 1; p < sampledScr.length; q = p++) {
              const xi = sampledScr[p].x, yi = sampledScr[p].y;
              const xj = sampledScr[q].x, yj = sampledScr[q].y;
              if (((yi > sy) !== (yj > sy)) && (sx < (xj - xi) * (sy - yi) / ((yj - yi) || 1e-9) + xi)) {
                inside = !inside;
              }
            }
            if (inside) return { kind: 'line', ann };
          }
          continue;
        }
        const p1 = this.secToScreen(ann.p1.s, ann.p1.z);
        const p2 = this.secToScreen(ann.p2.s, ann.p2.z);
        if (this._distPointToSegment(sx, sy, p1.x, p1.y, p2.x, p2.y) <= 6) {
          return { kind: 'line', ann };
        }
      }
      return null;
    }

    _hitTestSlice(sx, sy, sec) {
      // Check cut slices first (top-down reverse), then projected slices
      const ordered = [
        ...this.lastSlices.filter(sl => sl.kind === 'cut').reverse(),
        ...this.lastSlices.filter(sl => sl.kind === 'projected').reverse()
      ];
      for (const sl of ordered) {
        const sMid = (sl.sMin + sl.sMax) * 0.5;
        const pGrip = this.secToScreen(sMid, sl.zRoofMid || sl.zTop);
        if (Math.abs(sx - pGrip.x) <= 13 && Math.abs(sy - pGrip.y) <= 7) {
          return { slice: sl, mode: 'height' };
        }
        // Check along top roof segments within [sMin..sMax]
        const topPts = sl.wallRoofPts || [{ s: sl.sMin, z: sl.zTop }, { s: sl.sMax, z: sl.zTop }];
        for (let i = 0; i < topPts.length - 1; i++) {
          const a = this.secToScreen(topPts[i].s, topPts[i].z);
          const b = this.secToScreen(topPts[i + 1].s, topPts[i + 1].z);
          if (this._distPointToSegment(sx, sy, a.x, a.y, b.x, b.y) <= 6) {
            return { slice: sl, mode: 'height' };
          }
        }
        // Body (up to sloped roof top or zPeak)
        if (sec.s >= sl.sMin && sec.s <= sl.sMax && sec.z >= sl.zBase && sec.z <= (sl.zPeak || sl.zTop)) {
          return { slice: sl, mode: 'move' };
        }
      }
      return null;
    }

    resize() {
      const parent = this.canvas.parentElement;
      if (!parent) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = parent.clientWidth;
      const h = parent.clientHeight;
      if (w < 2 || h < 2) return;
      if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) {
        this.canvas.width = Math.round(w * dpr);
        this.canvas.height = Math.round(h * dpr);
      }
      this.render();
    }

    _getObjOpacity(state) {
      if (state && Number.isFinite(Number(state.objectOpacity))) {
        return Math.max(0.15, Math.min(1.0, Number(state.objectOpacity)));
      }
      return (state && state.layers && state.layers.transparentBubbles === false) ? 1.0 : 0.72;
    }

    _palette() {
      const dark = this._exportLightPaper ? false : (this.api.getState().theme === 'dark');
      const colOf = (k, fb) => (this.api.getLayerColor ? this.api.getLayerColor(k) : fb) || fb;
      const cutC = colOf('cut', dark ? '#d47a61' : '#b85d43');
      const fillC = colOf('fill', dark ? '#d8b463' : '#b58a2d');
      const bldgC = colOf('buildings', dark ? '#7d776c' : '#8c867a');
      const wallC = colOf('padWall', dark ? '#787166' : '#6e685d');
      const rainC = colOf('rainwater', dark ? '#69b3e7' : '#2c76a8');
      return dark ? {
        bg: '#181715',
        bldgCutFill: this._rgba(bldgC, 0.48),
        bldgProjFill: this._rgba(bldgC, 0.22),
        bldgCutStroke: bldgC,
        bldgProjStroke: this._rgba(bldgC, 0.45),
        padWall: wallC,
        rainStream: rainC,
        projText: '#a49d91',
        earthFill: 'rgba(64, 59, 51, 0.48)',
        earthHatch: 'rgba(168, 158, 140, 0.14)',
        groundLine: '#b8b0a1',
        cutFill: this._rgba(cutC, 0.36),
        cutStroke: cutC,
        fillFill: this._rgba(fillC, 0.38),
        fillStroke: fillC,
        floorLine: 'rgba(236, 232, 223, 0.45)',
        ink: '#ece8df',
        inkSub: '#cbc4b7',
        inkMuted: '#a49d91',
        gripFill: '#21201d',
        badgeBg: 'rgba(33, 32, 29, 0.94)',
        badgeBorder: '#504b42',
        cutText: cutC,
        fillText: fillC,
        gridMajor: 'rgba(236, 232, 223, 0.11)',
        gridMinor: 'rgba(236, 232, 223, 0.045)',
        plotTick: 'rgba(236, 232, 223, 0.45)',
        dimDraft: '#a49d91',
        dimStroke: '#ece8df',
        summaryBg: 'rgba(33, 32, 29, 0.92)',
        summaryBorder: '#36332e'
      } : {
        bg: this._exportLightPaper ? '#ffffff' : '#f6f4ef',
        bldgCutFill: this._rgba(bldgC, 0.42),
        bldgProjFill: this._rgba(bldgC, 0.20),
        bldgCutStroke: bldgC,
        bldgProjStroke: this._rgba(bldgC, 0.45),
        padWall: wallC,
        rainStream: rainC,
        projText: '#6d685f',
        earthFill: 'rgba(206, 198, 182, 0.42)',
        earthHatch: 'rgba(130, 120, 102, 0.16)',
        groundLine: '#4e483e',
        cutFill: this._rgba(cutC, 0.34),
        cutStroke: cutC,
        fillFill: this._rgba(fillC, 0.38),
        fillStroke: fillC,
        floorLine: 'rgba(34, 32, 29, 0.45)',
        ink: '#22201d',
        inkSub: '#4a453c',
        inkMuted: '#857d6e',
        gripFill: '#fcfbf8',
        badgeBg: 'rgba(252, 251, 248, 0.92)',
        badgeBorder: '#bdb5a5',
        cutText: cutC,
        fillText: fillC,
        gridMajor: 'rgba(34, 32, 29, 0.10)',
        gridMinor: 'rgba(34, 32, 29, 0.045)',
        plotTick: 'rgba(34, 32, 29, 0.45)',
        dimDraft: '#6d685f',
        dimStroke: '#22201d',
        summaryBg: 'rgba(252, 251, 248, 0.92)',
        summaryBorder: '#ddd7ca'
      };
    }

    render() {
      const ctx = this.ctx;
      const dpr = this._exportSize ? this._exportSize.dpr : Math.min(window.devicePixelRatio || 1, 2);
      const w = this._exportSize ? this._exportSize.w : (this.canvas.width / dpr);
      const h = this._exportSize ? this._exportSize.h : (this.canvas.height / dpr);
      if (w <= 0 || h <= 0) return;

      const pal = this._palette();
      this.dimHitBoxes = [];
      this.annHitBoxes = [];
      this._refImgLockBtns = [];
      this._refImgLockBtns = [];

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.fillStyle = pal.bg;
      ctx.fillRect(0, 0, w, h);

      const state = this.api.getState();
      const eng = window.GROUNDWORK_ENGINE;
      const prog = window.GROUNDWORK_PROGRAM;
      const site = window.GROUNDWORK_SITE;
      const plane = this.api.getActivePlane();
      if (!plane) { ctx.restore(); return; }

      // Determine visible horizontal span in section coordinates
      const planeInfo = eng.getPlaneBasis(plane);
      const sLeft = this.screenToSec(0, 0).s;
      const sRight = this.screenToSec(w, 0).s;
      const halfSpan = Math.max(80, Math.min(360, Math.max(Math.abs(sLeft), Math.abs(sRight), (planeInfo.totalDrawLen || 120) * 0.55) + 20));

      this._drawElevationGrid(ctx, w, h, pal);

      // Imported Case-Study Section Reference Images (Back layer) + Back-layer Annotations
      this._drawRefImages(ctx, state, plane, false, pal);
      const secAnnsSorted = (state.layers.annotations ? (state.annotations || []).filter(a => a.view === 'section' && a.planeId === plane.id) : [])
        .sort((a, b) => (a.zOrder || 0) - (b.zOrder || 0));
      if (state.layers.annotations) {
        for (const ann of secAnnsSorted) {
          if (ann.front !== false) continue;
          const isSelAnn = !!(state.selectedItem && state.selectedItem.id === ann.id) ||
            !!(this.api.isItemMultiSelected && this.api.isItemMultiSelected('annotation', ann.id));
          if (ann.type === 'line') this._drawLineAnnotation(ctx, ann, false, isSelAnn, pal, { drawBody: true, drawHandles: false });
          else if (ann.type === 'text') this._drawTextAnnotation(ctx, ann, isSelAnn, pal);
        }
      }

      // Terrain profile along clipping plane
      const { basis, pts: groundPts, breaks: secBreaks } = eng.sliceTerrainAlongPlane(plane, halfSpan, 0.35);

      if (secBreaks && secBreaks.length > 0) {
        this._drawSectionBreakLines(ctx, secBreaks, h, pal);
      }

      // Context buildings cut / projected
      if (state.layers.buildings && site.buildings) {
        for (const b of site.buildings) {
          if (eng.isBuildingInsidePlot(b) && !state.layers.plotBuildings) continue;
          const bSlices = eng.sliceContextBuildingSegments
            ? eng.sliceContextBuildingSegments(b, plane, plane.projDepth || 18)
            : [eng.sliceContextBuilding(b, plane, plane.projDepth || 18)].filter(Boolean);
          for (const bs of bSlices) {
            const p1 = this.secToScreen(bs.sMin, bs.maxZ);
            const p2 = this.secToScreen(bs.sMax, bs.minZ);
            ctx.save();
            ctx.fillStyle = bs.isCut ? pal.bldgCutFill : pal.bldgProjFill;
            ctx.strokeStyle = bs.isCut ? pal.bldgCutStroke : pal.bldgProjStroke;
            ctx.lineWidth = bs.isCut ? 1.2 : 0.8;
            ctx.fillRect(p1.x, p1.y, Math.max(2, p2.x - p1.x), Math.max(2, p2.y - p1.y));
            ctx.strokeRect(p1.x, p1.y, Math.max(2, p2.x - p1.x), Math.max(2, p2.y - p1.y));
            ctx.restore();
          }
        }
      }

      // Compute all volume slices
      const slices = [];
      for (const vol of state.volumes) {
        const segSlices = eng.sliceVolumeWithPlaneSegments
          ? eng.sliceVolumeWithPlaneSegments(vol, plane, state.useGross, plane.projDepth || 18)
          : [eng.sliceVolumeWithPlane(vol, plane, state.useGross, plane.projDepth || 18)].filter(Boolean);
        for (const sl of segSlices) slices.push(sl);
      }
      this.lastSlices = slices;

      // 1. Draw projected spaces behind cut plane first
      for (const sl of slices) {
        if (sl.kind !== 'projected') continue;
        const pEaveLeft = this.secToScreen(sl.sMin, sl.zTop);
        const pBaseRight = this.secToScreen(sl.sMax, sl.zBase);
        const bw = Math.max(4, pBaseRight.x - pEaveLeft.x);
        const bh = Math.max(4, pBaseRight.y - pEaveLeft.y);
        const cat = prog.getSpaceStyle(sl.vol);
        const isSel = state.selectedIds.includes(sl.vol.id);
        const topPts = (sl.wallRoofPts && sl.wallRoofPts.length >= 2)
          ? sl.wallRoofPts
          : [{ s: sl.sMin, z: sl.zTop }, { s: sl.sMax, z: sl.zTop }];
        ctx.save();
        ctx.beginPath();
        const b0 = this.secToScreen(sl.sMin, sl.zBase);
        const b1 = this.secToScreen(sl.sMax, sl.zBase);
        ctx.moveTo(b0.x, b0.y);
        ctx.lineTo(b1.x, b1.y);
        for (let i = topPts.length - 1; i >= 0; i--) {
          const sp = this.secToScreen(topPts[i].s, topPts[i].z);
          ctx.lineTo(sp.x, sp.y);
        }
        ctx.closePath();
        ctx.fillStyle = this._rgba(cat.color, 0.12);
        ctx.strokeStyle = isSel ? pal.ink : this._rgba(cat.color, 0.65);
        ctx.lineWidth = isSel ? 1.5 : 1;
        ctx.setLineDash([4, 3]);
        ctx.fill();
        ctx.stroke();

        // Projected roof cap overhang line
        const capPts = sl.roofCapPts || topPts;
        if (sl.roof && (sl.roof.type !== 'flat' || sl.roof.overhang > 0.01) && capPts.length >= 2) {
          ctx.beginPath();
          for (let i = 0; i < capPts.length; i++) {
            const sp = this.secToScreen(capPts[i].s, capPts[i].z);
            if (i === 0) ctx.moveTo(sp.x, sp.y);
            else ctx.lineTo(sp.x, sp.y);
          }
          ctx.strokeStyle = isSel ? pal.ink : this._rgba(cat.color, 0.8);
          ctx.lineWidth = 1.6;
          ctx.stroke();
        }
        ctx.setLineDash([]);
        if (bw > 32 && bh > 18) {
          ctx.fillStyle = pal.projText;
          ctx.font = '10px sans-serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(`${sl.vol.ref} ${sl.vol.short} (${sl.dims.totalArea.toFixed(0)}m²)`, pEaveLeft.x + bw * 0.5, pEaveLeft.y + bh * 0.5);
        }
        ctx.restore();
      }

      // 2. Draw earth fill below terrain line
      const showSecCF = state.layers.sectionCutFill !== false;
      const cfStyle = state.layers.sectionCutFillStyle || 'both';
      const cfOpts = {
        showColor: cfStyle !== 'hatch',
        showHatch: cfStyle !== 'color',
        monoStroke: pal.inkSub
      };
      const showSecBadges = showSecCF && state.layers.sectionCutFillBadges !== false;
      const showEarthHatch = state.layers.sectionEarthHatch !== false;

      if (groundPts.length >= 2) {
        ctx.save();
        ctx.beginPath();
        const first = this.secToScreen(groundPts[0].s, groundPts[0].z);
        ctx.moveTo(first.x, h + 10);
        ctx.lineTo(first.x, first.y);
        for (let i = 1; i < groundPts.length; i++) {
          const sp = this.secToScreen(groundPts[i].s, groundPts[i].z);
          ctx.lineTo(sp.x, sp.y);
        }
        const last = this.secToScreen(groundPts[groundPts.length - 1].s, groundPts[groundPts.length - 1].z);
        ctx.lineTo(last.x, h + 10);
        ctx.closePath();
        ctx.fillStyle = pal.earthFill;
        ctx.fill();

        // Subtle diagonal earth hatch clipped inside soil body
        if (showEarthHatch) {
          ctx.save();
          ctx.clip();
          ctx.strokeStyle = pal.earthHatch;
          ctx.lineWidth = 1;
          ctx.beginPath();
          for (let x = -h; x < w + h; x += 14) {
            ctx.moveTo(x, 0);
            ctx.lineTo(x + h, h);
          }
          ctx.stroke();
          ctx.restore();
        }

        // Existing ground line
        ctx.beginPath();
        ctx.moveTo(first.x, first.y);
        for (let i = 1; i < groundPts.length; i++) {
          const sp = this.secToScreen(groundPts[i].s, groundPts[i].z);
          ctx.lineTo(sp.x, sp.y);
        }
        ctx.strokeStyle = pal.groundLine;
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.restore();
      }

      // 3. Draw site boundary intersections + Terrain Pads + Slabs + Circulations + Water System + Trees
      this._drawSiteBoundaryTicks(ctx, basis, h, pal);
      this._drawTerrainModSlices(ctx, state, plane, basis, pal);
      this._drawSlabSlices(ctx, state, plane, basis, pal);
      this._drawCirculationSlices(ctx, state, plane, pal);
      this._drawWaterSystemSlices(ctx, state, plane, basis, pal);
      this._drawPlacedTreeSlices(ctx, state, plane, basis, pal);

      // 4. Draw Cut & Fill soil polygons for cut spaces
      let cutSectionTotal = 0;
      let fillSectionTotal = 0;

      for (const sl of slices) {
        if (sl.kind !== 'cut') continue;
        cutSectionTotal += sl.earth.cutVol;
        fillSectionTotal += sl.earth.fillVol;

        if (showSecCF) {
          for (const poly of sl.cutPolys) {
            this._drawSoilPoly(ctx, poly, pal.cutFill, pal.cutStroke, +1, cfOpts);
          }
          for (const poly of sl.fillPolys) {
            this._drawSoilPoly(ctx, poly, pal.fillFill, pal.fillStroke, -1, cfOpts);
          }
        }
      }

      // 5. Draw cut space volumes ON TOP (plus structural support posts for lifted masses)
      const objOp = this._getObjOpacity(state);
      const isFullOpaque = objOp >= 0.995;
      for (const sl of slices) {
        if (sl.kind !== 'cut') continue;
        const p1 = this.secToScreen(sl.sMin, sl.zTop);
        const p2 = this.secToScreen(sl.sMax, sl.zBase);
        const bw = Math.max(6, p2.x - p1.x);
        const bh = Math.max(6, p2.y - p1.y);
        const cat = prog.getSpaceStyle(sl.vol);
        const isSel = state.selectedIds.includes(sl.vol.id);
        const topPts = (sl.wallRoofPts && sl.wallRoofPts.length >= 2)
          ? sl.wallRoofPts
          : [{ s: sl.sMin, z: sl.zTop }, { s: sl.sMax, z: sl.zTop }];

        ctx.save();
        // Structural columns & bearer beam beneath lifted mass (foundationMode === 'posts')
        if (sl.vol.foundationMode === 'posts') {
          const spanS = Math.max(0.5, sl.sMax - sl.sMin);
          const sp = Math.max(1.8, Math.min(8.0, Number(sl.vol.postSpacing) || 3.5));
          const nCols = Math.max(2, Math.round(spanS / sp) + 1);
          const b0L = this.secToScreen(sl.sMin, sl.zBase);
          const b1R = this.secToScreen(sl.sMax, sl.zBase - 0.24);
          ctx.fillStyle = state.theme === 'dark' ? '#7a7368' : '#575148';
          ctx.fillRect(b0L.x, b0L.y, Math.max(4, b1R.x - b0L.x), Math.max(3, b1R.y - b0L.y));
          for (let ci = 0; ci < nCols; ci++) {
            const sv = sl.sMin + 0.35 + Math.max(0, spanS - 0.7) * (nCols > 1 ? ci / (nCols - 1) : 0.5);
            const wp = eng.planeToWorld(sv, 0, basis);
            const supZ = eng.getSupportSurfaceZ
              ? eng.getSupportSurfaceZ(wp.x, wp.y, { maxZ: sl.zBase + 0.05 })
              : eng.getGroundZ(wp.x, wp.y);
            if (sl.zBase - supZ > 0.2) {
              const ptT = this.secToScreen(sv, sl.zBase - 0.22);
              const ptB = this.secToScreen(sv, supZ);
              const colW = Math.max(3.2, 0.28 * this.cam.pxPerM);
              ctx.fillRect(ptT.x - colW * 0.5, ptT.y, colW, Math.max(2, ptB.y - ptT.y));
              ctx.fillRect(ptB.x - colW * 1.0, ptB.y - 2.5, colW * 2.0, 3.5);
            }
          }
        }

        // Closed polygonal volume + pitched roof profile
        ctx.beginPath();
        const b0 = this.secToScreen(sl.sMin, sl.zBase);
        const b1 = this.secToScreen(sl.sMax, sl.zBase);
        ctx.moveTo(b0.x, b0.y);
        ctx.lineTo(b1.x, b1.y);
        for (let i = topPts.length - 1; i >= 0; i--) {
          const sp = this.secToScreen(topPts[i].s, topPts[i].z);
          ctx.lineTo(sp.x, sp.y);
        }
        ctx.closePath();
        const fillAlpha = isFullOpaque ? 1.0 : Math.min(0.95, Math.max(0.12, isSel ? objOp * 0.82 : objOp * 0.68));
        ctx.fillStyle = this._rgba(cat.color, fillAlpha);
        ctx.fill();

        // Floor dividers when multi-floor
        if (sl.dims.floors > 1) {
          ctx.strokeStyle = pal.floorLine;
          ctx.lineWidth = 1;
          for (let f = 1; f < sl.dims.floors; f++) {
            const fz = sl.zBase + f * sl.dims.floorHeight;
            const fy = this.secToScreen(sl.sMin, fz).y;
            ctx.beginPath();
            ctx.moveTo(p1.x, fy);
            ctx.lineTo(p1.x + bw, fy);
            ctx.stroke();
          }
        }

        // Subtle dashed eave line when roof is pitched
        if (sl.roof && sl.roof.type !== 'flat') {
          ctx.save();
          ctx.strokeStyle = pal.floorLine;
          ctx.lineWidth = 0.9;
          ctx.setLineDash([3, 3]);
          ctx.beginPath();
          ctx.moveTo(p1.x, p1.y);
          ctx.lineTo(p1.x + bw, p1.y);
          ctx.stroke();
          ctx.restore();
        }

        // Building perimeter stroke
        ctx.beginPath();
        ctx.moveTo(b0.x, b0.y);
        ctx.lineTo(b1.x, b1.y);
        for (let i = topPts.length - 1; i >= 0; i--) {
          const sp = this.secToScreen(topPts[i].s, topPts[i].z);
          ctx.lineTo(sp.x, sp.y);
        }
        ctx.closePath();
        ctx.strokeStyle = isSel ? pal.ink : cat.color;
        ctx.lineWidth = isSel ? 2.2 : 1.6;
        ctx.stroke();

        // Thickened overhanging roof cap line
        const capPts = sl.roofCapPts || topPts;
        if (sl.roof && (sl.roof.type !== 'flat' || sl.roof.overhang > 0.01) && capPts.length >= 2) {
          ctx.beginPath();
          for (let i = 0; i < capPts.length; i++) {
            const sp = this.secToScreen(capPts[i].s, capPts[i].z);
            if (i === 0) ctx.moveTo(sp.x, sp.y);
            else ctx.lineTo(sp.x, sp.y);
          }
          ctx.strokeStyle = isSel ? pal.ink : this._darkenHex(cat.color, state.theme === 'dark' ? 0.85 : 0.68);
          ctx.lineWidth = isSel ? 3.4 : 2.8;
          ctx.lineCap = 'round';
          ctx.lineJoin = 'round';
          ctx.stroke();
        }

        // Interactive top-edge height drag grip placed at mid roof elevation
        const gripY = this.secToScreen((sl.sMin + sl.sMax) * 0.5, sl.zRoofMid || sl.zTop).y;
        ctx.fillStyle = isSel ? pal.ink : pal.gripFill;
        ctx.strokeStyle = pal.ink;
        ctx.lineWidth = 1.2;
        const gx = p1.x + bw * 0.5;
        ctx.fillRect(gx - 10, gripY - 3, 20, 6);
        ctx.strokeRect(gx - 10, gripY - 3, 20, 6);

        // Clean Section Label: Space Name + Area + Height (NO keywords)
        const cx = p1.x + bw * 0.5;
        const cy = p1.y + bh * 0.5;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        let labelInk = pal.ink;
        let labelSub = pal.inkSub;
        if (fillAlpha >= 0.62 && bw >= 54 && bh >= 28) {
          const hm = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(cat.color || '');
          if (hm) {
            const yiq = (parseInt(hm[1], 16) * 299 + parseInt(hm[2], 16) * 587 + parseInt(hm[3], 16) * 114) / 1000;
            labelInk = yiq >= 145 ? '#1a1815' : '#faf8f5';
            labelSub = yiq >= 145 ? '#3b3730' : '#ded9ce';
          }
        }
        ctx.fillStyle = labelInk;
        const nameTxt = `${sl.vol.ref} ${sl.vol.short}`;
        const metaTxt = `${sl.dims.totalArea.toFixed(0)} m² · H ${sl.dims.totalHeight.toFixed(1)}m`;

        if (bw >= 54 && bh >= 28) {
          ctx.font = '600 11px sans-serif';
          ctx.fillText(nameTxt, cx, cy - 6);
          ctx.font = '10px ui-monospace, monospace';
          ctx.fillStyle = labelSub;
          ctx.fillText(metaTxt, cx, cy + 7);
        } else {
          ctx.fillStyle = pal.ink;
          ctx.font = '600 10px sans-serif';
          ctx.fillText(`${nameTxt} · ${sl.dims.totalArea.toFixed(0)}m²`, cx, gripY - 11);
        }

        // Earthwork Cut & Fill volume badges right beneath/beside the sliced volume
        if (showSecBadges && (sl.earth.cutVol >= 0.5 || sl.earth.fillVol >= 0.5)) {
          const ewParts = [];
          if (sl.earth.cutVol >= 0.5) ewParts.push(`Cut ${sl.earth.cutVol.toFixed(1)} m³`);
          if (sl.earth.fillVol >= 0.5) ewParts.push(`Fill ${sl.earth.fillVol.toFixed(1)} m³`);
          const ewText = ewParts.join(' · ');
          ctx.font = '600 9.5px ui-monospace, monospace';
          const tw = ctx.measureText(ewText).width + 10;
          const by = p2.y + 12;
          ctx.fillStyle = pal.badgeBg;
          ctx.strokeStyle = pal.badgeBorder;
          ctx.lineWidth = 1;
          ctx.fillRect(cx - tw * 0.5, by - 8, tw, 15);
          ctx.strokeRect(cx - tw * 0.5, by - 8, tw, 15);
          ctx.fillStyle = cfStyle === 'hatch' ? pal.ink : (sl.earth.cutVol > sl.earth.fillVol ? pal.cutText : pal.fillText);
          ctx.fillText(ewText, cx, by);
        }

        ctx.restore();
      }

      // 5b. Shade Canopies drawn above volumes + Front Case-Study Section Images + Calibration + Alt-Copy badge
      this._drawCanopySlices(ctx, state, plane, basis, pal);
      this._drawRefImages(ctx, state, plane, true, pal);
      this._drawImgCalibrateOverlay(ctx, pal);
      if (this.dragState && this.dragState.altCopied && this._lastSecCursor) {
        const sp = this.secToScreen(this._lastSecCursor.s, this._lastSecCursor.z);
        ctx.save();
        ctx.font = '700 9.5px ui-monospace, monospace';
        const lbl = '+ COPY';
        const tw = ctx.measureText(lbl).width + 10;
        ctx.fillStyle = '#2f7a56';
        ctx.fillRect(sp.x + 12, sp.y - 22, tw, 16);
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(lbl, sp.x + 12 + tw * 0.5, sp.y - 14);
        ctx.restore();
      }

      // Magnetic Snap Guides in Section
      if (this.snapGuides && this.snapGuides.length > 0) {
        this._drawSnapGuides(ctx, pal, state.theme === 'dark');
      }

      // Section Marquee Box Selection (L->R Window solid blue | R->L Crossing dashed green)
      if (this.dragState && this.dragState.type === 'marquee') {
        const s = this.dragState.startPos;
        const c = this.dragState.currPos;
        const isWin = c.x >= s.x;
        const isDark = state.theme === 'dark';
        const col = isWin ? (isDark ? '#63a9db' : '#2f6f9e') : (isDark ? '#6cb985' : '#3e7d53');
        const fill = isWin
          ? (isDark ? 'rgba(99,169,219,0.16)' : 'rgba(47,111,158,0.12)')
          : (isDark ? 'rgba(108,185,133,0.16)' : 'rgba(62,125,83,0.12)');
        const rx = Math.min(s.x, c.x), ry = Math.min(s.y, c.y);
        const rw = Math.abs(c.x - s.x), rh = Math.abs(c.y - s.y);
        ctx.save();
        ctx.fillStyle = fill;
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.4;
        ctx.setLineDash(isWin ? [] : [5, 4]);
        ctx.fillRect(rx, ry, rw, rh);
        ctx.strokeRect(rx, ry, rw, rh);
        ctx.setLineDash([]);
        if (rw > 40 && rh > 15) {
          ctx.font = '600 9.5px ui-monospace, monospace';
          ctx.fillStyle = col;
          ctx.textAlign = 'left';
          ctx.textBaseline = 'top';
          ctx.fillText(isWin ? 'Window' : 'Crossing', rx + 4, ry + 3);
        }
        ctx.restore();
      }

      // Section Terrain Pad / Cantilever Slab creation preview
      if (this.dragState && (this.dragState.type === 'tmod-sec-draw' || this.dragState.type === 'slab-sec-draw')) {
        const isSlab = this.dragState.type === 'slab-sec-draw';
        const s = this.dragState.startPos;
        const c = this.dragState.currPos;
        const rx = Math.min(s.x, c.x), ry = Math.min(s.y, c.y);
        const rw = Math.max(8, Math.abs(c.x - s.x)), rh = Math.max(4, Math.abs(c.y - s.y));
        const col = isSlab ? (state.theme === 'dark' ? '#b8b0a2' : '#575249') : (state.theme === 'dark' ? '#c28b5a' : '#8c5a2b');
        ctx.save();
        ctx.fillStyle = isSlab
          ? (state.theme === 'dark' ? 'rgba(184,176,162,0.22)' : 'rgba(87,82,73,0.16)')
          : (state.theme === 'dark' ? 'rgba(194,139,90,0.16)' : 'rgba(140,90,43,0.14)');
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.6;
        ctx.setLineDash([5, 4]);
        ctx.fillRect(rx, ry, rw, rh);
        ctx.strokeRect(rx, ry, rw, rh);
        ctx.setLineDash([]);
        ctx.lineWidth = isSlab ? 3.2 : 2.2;
        ctx.beginPath();
        ctx.moveTo(rx, c.y);
        ctx.lineTo(rx + rw, c.y);
        ctx.stroke();
        ctx.font = '600 9.5px ui-monospace, monospace';
        ctx.fillStyle = col;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'bottom';
        ctx.fillText(`${isSlab ? 'Slab' : 'Pad'} Z=${this.dragState.currSec.z.toFixed(2)}m · W=${Math.abs(this.dragState.currSec.s - this.dragState.startSec.s).toFixed(1)}m`, rx + 2, c.y - 4);
        ctx.restore();
      }

      // 6. Section dimensions + draft
      for (const dim of state.dimensions.filter(d => d.view === 'section' && d.planeId === plane.id)) {
        const isSelDim = !!(state.selectedItem && state.selectedItem.kind === 'dim' && state.selectedItem.id === dim.id) ||
          !!(this.api.isItemMultiSelected && this.api.isItemMultiSelected('dim', dim.id));
        this._drawSectionDimension(ctx, dim, false, isSelDim, pal);
      }
      if (this.dimDraft && this.dimDraft.planeId === plane.id) {
        this._drawSectionDimension(ctx, this.dimDraft, true, false, pal);
      }

      // 7. Section Annotations (Front-layer Bodies/Text + Selected Back-layer Handles on top)
      if (state.layers.annotations) {
        for (const ann of secAnnsSorted) {
          const isSelAnn = !!(state.selectedItem && state.selectedItem.id === ann.id) ||
            !!(this.api.isItemMultiSelected && this.api.isItemMultiSelected('annotation', ann.id));
          if (ann.front === false) {
            if (isSelAnn && ann.type === 'line') {
              this._drawLineAnnotation(ctx, ann, false, true, pal, { drawBody: false, drawHandles: true });
            }
            continue;
          }
          if (ann.type === 'line') this._drawLineAnnotation(ctx, ann, false, isSelAnn, pal, { drawBody: true, drawHandles: true });
          else if (ann.type === 'text') this._drawTextAnnotation(ctx, ann, isSelAnn, pal);
        }
      }
      if (this.hoverPenHint && state.tool === 'line' && !this.penDraft) {
        ctx.save();
        ctx.font = '700 10px ui-monospace, monospace';
        ctx.fillStyle = '#2f6f9e';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.2;
        ctx.fillRect(this.hoverPenHint.x + 10, this.hoverPenHint.y - 18, 15, 15);
        ctx.strokeRect(this.hoverPenHint.x + 10, this.hoverPenHint.y - 18, 15, 15);
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(this.hoverPenHint.badge, this.hoverPenHint.x + 17.5, this.hoverPenHint.y - 10.5);
        ctx.restore();
      }
      if (this.penDraft && this.penDraft.planeId === plane.id && this.penDraft.anchors.length > 0) {
        const draftAnchors = this.penDraft.draggingHandle
          ? this.penDraft.anchors
          : [...this.penDraft.anchors, { s: this.penDraft.cursor.s, z: this.penDraft.cursor.z, inS: 0, inZ: 0, outS: 0, outZ: 0 }];
        this._drawLineAnnotation(ctx, {
          anchors: draftAnchors,
          closed: false,
          startCap: 'none',
          endCap: 'none',
          dashed: false,
          strokeWidth: 1.6,
          color: 'ink'
        }, true, true, pal);
      }

      // 8. Scale bar + Section earthwork summary readout (skip interactive chrome during scaled sheet export)
      if (!this._exportSize) {
        this._drawSectionOverlay(ctx, w, h, plane, cutSectionTotal, fillSectionTotal, slices, pal);
      }

      ctx.restore();
    }

    _drawElevationGrid(ctx, w, h, pal) {
      const topZ = this.screenToSec(0, 0).z;
      const botZ = this.screenToSec(0, h).z;
      const minZ = Math.floor(Math.min(botZ, topZ) / 5) * 5;
      const maxZ = Math.ceil(Math.max(botZ, topZ) / 5) * 5;

      ctx.save();
      ctx.font = '10px ui-monospace, monospace';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      for (let z = minZ; z <= maxZ; z += 5) {
        const py = this.secToScreen(0, z).y;
        ctx.strokeStyle = (z % 10 === 0) ? pal.gridMajor : pal.gridMinor;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, py);
        ctx.lineTo(w, py);
        ctx.stroke();
        if (z % 5 === 0) {
          ctx.fillStyle = pal.inkMuted;
          ctx.fillText(`${z}m`, 8, py - 2);
        }
      }
      ctx.restore();
    }

    _drawSectionBreakLines(ctx, breaks, h, pal) {
      if (!breaks || !breaks.length) return;
      ctx.save();
      ctx.font = '600 9px "Inter", system-ui, sans-serif';
      ctx.textBaseline = 'middle';
      ctx.textAlign = 'center';
      for (let i = 0; i < breaks.length; i++) {
        const br = breaks[i];
        const sp = this.secToScreen(br.s, 0);
        const x = Math.round(sp.x) + 0.5;
        ctx.strokeStyle = br.kind === 'jog' ? 'rgba(217, 160, 91, 0.72)' : 'rgba(130, 178, 224, 0.72)';
        ctx.lineWidth = 1.2;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, h);
        ctx.stroke();
        ctx.setLineDash([]);
        const label = br.label || (br.kind === 'bend' ? 'Bend' : 'Jog');
        const tw = ctx.measureText(label).width + 10;
        const py = 14 + (i % 2) * 18;
        ctx.fillStyle = (pal && pal.bg && pal.theme !== 'dark') ? 'rgba(248, 246, 240, 0.92)' : 'rgba(18, 21, 24, 0.85)';
        ctx.strokeStyle = br.kind === 'jog' ? '#d9a05b' : '#82b2e0';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(x - tw * 0.5, py - 8, tw, 16, 4);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = br.kind === 'jog' ? '#f3c382' : '#aed4f7';
        ctx.fillText(label, x, py);
      }
      ctx.restore();
    }

    _drawSiteBoundaryTicks(ctx, basis, h, pal) {
      const sb = window.GROUNDWORK_SITE.siteBoundary;
      if (!sb || sb.length < 3) return;
      const eng = window.GROUNDWORK_ENGINE;
      const segs = (basis && basis.segments && basis.segments.length)
        ? basis.segments
        : [{ basis, sOrigin: 0, sMin: -Infinity, sMax: Infinity }];
      const hits = [];
      for (const seg of segs) {
        const sbBasis = seg.basis || basis;
        const sOrigin = seg.sOrigin || 0;
        for (let i = 0; i < sb.length; i++) {
          const a = eng.worldToPlane(sb[i][0], sb[i][1], sbBasis);
          const b = eng.worldToPlane(sb[(i + 1) % sb.length][0], sb[(i + 1) % sb.length][1], sbBasis);
          if ((a.depth >= 0 && b.depth <= 0) || (a.depth <= 0 && b.depth >= 0)) {
            const den = a.depth - b.depth;
            if (Math.abs(den) > 1e-8) {
              const t = a.depth / den;
              if (t >= 0 && t <= 1) {
                const sLoc = a.s + t * (b.s - a.s);
                const s = sLoc + sOrigin;
                if (s < seg.sMin - 1e-4 || s > seg.sMax + 1e-4) continue;
                const wp = eng.planeToWorld(sLoc, 0, sbBasis);
                hits.push({ s, z: eng.getGroundZ(wp.x, wp.y) });
              }
            }
          }
        }
      }
      if (!hits.length) return;
      ctx.save();
      ctx.strokeStyle = pal.plotTick;
      ctx.setLineDash([4, 4]);
      ctx.font = '9.5px sans-serif';
      ctx.fillStyle = pal.projText;
      ctx.textAlign = 'center';
      for (const hit of hits) {
        const sp = this.secToScreen(hit.s, hit.z);
        ctx.beginPath();
        ctx.moveTo(sp.x, sp.y - 26);
        ctx.lineTo(sp.x, sp.y + 18);
        ctx.stroke();
        ctx.fillText('Plot Edge', sp.x, sp.y - 30);
      }
      ctx.restore();
    }

    _drawSoilPoly(ctx, poly, fillRgba, strokeColor, dir, opts = {}) {
      if (!poly || poly.length < 3) return;
      const showColor = opts.showColor !== false;
      const showHatch = opts.showHatch !== false;
      const strokeCol = showColor ? strokeColor : (opts.monoStroke || strokeColor);
      const tracePoly = () => {
        ctx.beginPath();
        for (let i = 0; i < poly.length; i++) {
          const sp = this.secToScreen(poly[i].s, poly[i].z);
          if (i === 0) ctx.moveTo(sp.x, sp.y);
          else ctx.lineTo(sp.x, sp.y);
        }
        ctx.closePath();
      };

      ctx.save();
      if (showColor) {
        tracePoly();
        ctx.fillStyle = fillRgba;
        ctx.fill();
      }

      // Clean diagonal hatch clipped strictly inside Cut/Fill region
      if (showHatch) {
        tracePoly();
        ctx.save();
        ctx.clip();
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
        for (const pt of poly) {
          const sp = this.secToScreen(pt.s, pt.z);
          if (sp.x < minX) minX = sp.x;
          if (sp.x > maxX) maxX = sp.x;
          if (sp.y < minY) minY = sp.y;
          if (sp.y > maxY) maxY = sp.y;
        }
        ctx.strokeStyle = strokeCol;
        ctx.globalAlpha = showColor ? 0.42 : 0.36;
        ctx.lineWidth = 1;
        ctx.beginPath();
        const span = (maxY - minY) + 20;
        for (let x = minX - span; x <= maxX + span; x += 6) {
          if (dir > 0) {
            ctx.moveTo(x, minY - 4);
            ctx.lineTo(x + span, minY - 4 + span);
          } else {
            ctx.moveTo(x + span, minY - 4);
            ctx.lineTo(x, minY - 4 + span);
          }
        }
        ctx.stroke();
        ctx.restore();
      }

      // Rebuild polygon path because ctx.restore() does not restore canvas path
      tracePoly();
      ctx.strokeStyle = strokeCol;
      ctx.lineWidth = showColor ? 1.25 : 1.0;
      ctx.stroke();
      ctx.restore();
    }

    _drawSectionDimension(ctx, dim, isDraft, isSelected, pal) {
      const s1 = dim.s1, z1 = dim.z1, s2 = dim.s2, z2 = dim.z2;
      const p1 = this.secToScreen(s1, z1);
      const p2 = this.secToScreen(s2, z2);
      const ds = Math.abs(s2 - s1);
      const dz = z2 - z1;
      const dist = Math.hypot(ds, dz);
      const slope = ds > 0.1 ? (Math.abs(dz) / ds) * 100 : 0;
      const dx = p2.x - p1.x;
      const dy = p2.y - p1.y;
      const screenDist = Math.hypot(dx, dy);

      const st = this.api.normalizeDimStyle
        ? this.api.normalizeDimStyle(dim.style || this.api.getState().dimStyle)
        : { tick: 'slash', lineStyle: 'solid', textPos: 'above', fontSize: 11, color: 'ink', precision: 2, extLines: true };
      const col = isDraft ? pal.dimDraft : this._resolveAnnColor(st.color, pal);

      ctx.save();
      ctx.strokeStyle = col;
      ctx.fillStyle = col;
      ctx.lineWidth = isSelected ? 1.9 : 1.25;
      if (isDraft || st.lineStyle === 'dashed') ctx.setLineDash([5, 3]);
      ctx.beginPath();
      ctx.moveTo(p1.x, p1.y);
      ctx.lineTo(p2.x, p2.y);
      ctx.stroke();
      ctx.setLineDash([]);

      if (screenDist > 2) {
        const ux = dx / screenDist, uy = dy / screenDist;
        const nx = -uy, ny = ux;
        if (st.extLines) {
          ctx.lineWidth = 0.9;
          ctx.globalAlpha = 0.72;
          for (const p of [p1, p2]) {
            ctx.beginPath();
            ctx.moveTo(p.x - nx * 6, p.y - ny * 6);
            ctx.lineTo(p.x + nx * 6, p.y + ny * 6);
            ctx.stroke();
          }
          ctx.globalAlpha = 1;
        }
        ctx.lineWidth = isSelected ? 1.8 : 1.35;
        if (st.tick === 'arrow') {
          this._drawCap(ctx, p1, -ux, -uy, 'arrow', 1.3, col);
          this._drawCap(ctx, p2, ux, uy, 'arrow', 1.3, col);
        } else if (st.tick === 'dot') {
          for (const p of [p1, p2]) {
            ctx.beginPath();
            ctx.arc(p.x, p.y, 3.0, 0, Math.PI * 2);
            ctx.fill();
          }
        } else if (st.tick === 'pipe') {
          for (const p of [p1, p2]) {
            ctx.beginPath();
            ctx.moveTo(p.x - nx * 5.5, p.y - ny * 5.5);
            ctx.lineTo(p.x + nx * 5.5, p.y + ny * 5.5);
            ctx.stroke();
          }
        } else {
          const rx = (ux + nx) * 0.7071 * 5.5;
          const ry = (uy + ny) * 0.7071 * 5.5;
          for (const p of [p1, p2]) {
            ctx.beginPath();
            ctx.moveTo(p.x - rx, p.y - ry);
            ctx.lineTo(p.x + rx, p.y + ry);
            ctx.stroke();
          }
        }
      }

      if (isSelected) {
        for (const p of [p1, p2]) {
          ctx.fillStyle = pal.gripFill;
          ctx.strokeStyle = col;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(p.x, p.y, 5.0, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      }

      const showBox = isDraft || isSelected || (this.cam.pxPerM >= 4.2 && screenDist >= 42);
      if (showBox) {
        const mx = (p1.x + p2.x) * 0.5;
        const my = (p1.y + p2.y) * 0.5;
        let ang = screenDist > 1 ? Math.atan2(dy, dx) : 0;
        if (ang > Math.PI * 0.5) ang -= Math.PI;
        else if (ang < -Math.PI * 0.5) ang += Math.PI;

        const prec = st.precision;
        const txt = `${dist.toFixed(prec)} m (ΔS ${ds.toFixed(1)} · ΔZ ${dz >= 0 ? '+' : ''}${dz.toFixed(1)}m · ${slope.toFixed(0)}%)`;
        const fs = Math.max(9, (st.fontSize || 11) - 1);
        ctx.font = `600 ${fs}px ui-monospace, monospace`;
        const tw = ctx.measureText(txt).width + 10;
        const bh = fs + 6;
        const offY = st.textPos === 'center' ? 0 : -(bh * 0.5 + 5);

        ctx.save();
        ctx.translate(mx, my);
        ctx.rotate(ang);
        ctx.fillStyle = pal.badgeBg;
        ctx.strokeStyle = isSelected ? col : pal.badgeBorder;
        ctx.lineWidth = isSelected ? 1.5 : 0.9;
        ctx.fillRect(-tw * 0.5, offY - bh * 0.5, tw, bh);
        ctx.strokeRect(-tw * 0.5, offY - bh * 0.5, tw, bh);
        ctx.fillStyle = col;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(txt, 0, offY + 0.5);
        ctx.restore();

        if (!isDraft && dim.id) {
          const cxBox = mx - Math.sin(ang) * offY;
          const cyBox = my + Math.cos(ang) * offY;
          this.dimHitBoxes.push({ id: dim.id, cx: cxBox, cy: cyBox, x: cxBox - tw * 0.5, y: cyBox - bh * 0.5, w: tw, h: bh, ang });
        }
      }
      ctx.restore();
    }

    _resolveAnnColor(colorVal, pal) {
      return (colorVal && colorVal !== 'ink') ? colorVal : pal.ink;
    }

    _drawCap(ctx, pt, dirX, dirY, capType, sw, color) {
      if (!capType || capType === 'none') return;
      const ang = Math.atan2(dirY, dirX);
      const sz = 7 + sw * 1.4;
      ctx.save();
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = Math.max(1.2, sw);
      if (capType === 'arrow') {
        ctx.beginPath();
        ctx.moveTo(pt.x, pt.y);
        ctx.lineTo(pt.x - Math.cos(ang - 0.42) * sz, pt.y - Math.sin(ang - 0.42) * sz);
        ctx.lineTo(pt.x - Math.cos(ang + 0.42) * sz, pt.y - Math.sin(ang + 0.42) * sz);
        ctx.closePath();
        ctx.fill();
      } else if (capType === 'open-arrow') {
        ctx.beginPath();
        ctx.moveTo(pt.x - Math.cos(ang - 0.45) * sz, pt.y - Math.sin(ang - 0.45) * sz);
        ctx.lineTo(pt.x, pt.y);
        ctx.lineTo(pt.x - Math.cos(ang + 0.45) * sz, pt.y - Math.sin(ang + 0.45) * sz);
        ctx.stroke();
      } else if (capType === 'dot') {
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, 2.5 + sw * 0.7, 0, Math.PI * 2);
        ctx.fill();
      } else if (capType === 'tick') {
        const px = -dirY, py = dirX;
        const ts = 5 + sw;
        ctx.beginPath();
        ctx.moveTo(pt.x - (dirX * 0.4 + px) * ts * 0.6, pt.y - (dirY * 0.4 + py) * ts * 0.6);
        ctx.lineTo(pt.x + (dirX * 0.4 + px) * ts * 0.6, pt.y + (dirY * 0.4 + py) * ts * 0.6);
        ctx.stroke();
      }
      ctx.restore();
    }

    _drawLineAnnotation(ctx, ann, isDraft, isSelected, pal, opts = {}) {
      const col = this._resolveAnnColor(ann.color, pal);
      const sw = ann.strokeWidth || 1.5;
      const drawBody = opts.drawBody !== false;
      const drawHandles = opts.drawHandles !== false;

      // Illustrator-style Cubic Bézier Pen Path in Section
      if (ann.anchors && ann.anchors.length >= 1) {
        const anchors = ann.anchors;
        ctx.save();
        ctx.strokeStyle = col;
        ctx.lineWidth = isSelected ? sw + 0.7 : sw;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';
        if (ann.dashed) ctx.setLineDash([5, 4]);
        if (drawBody && anchors.length >= 2) {
          ctx.beginPath();
          const p0 = this.secToScreen(anchors[0].s, anchors[0].z);
          ctx.moveTo(p0.x, p0.y);
          const nSeg = ann.closed ? anchors.length : anchors.length - 1;
          for (let i = 0; i < nSeg; i++) {
            const a = anchors[i];
            const b = anchors[(i + 1) % anchors.length];
            const c1 = this.secToScreen(a.s + (a.outS || 0), a.z + (a.outZ || 0));
            const c2 = this.secToScreen(b.s + (b.inS || 0), b.z + (b.inZ || 0));
            const pb = this.secToScreen(b.s, b.z);
            ctx.bezierCurveTo(c1.x, c1.y, c2.x, c2.y, pb.x, pb.y);
          }
          if (ann.closed) {
            ctx.closePath();
            if ((Number(ann.fillOpacity) || 0) > 0.01) {
              ctx.globalAlpha = Number(ann.fillOpacity);
              ctx.fillStyle = col;
              ctx.fill();
              ctx.globalAlpha = 1;
            }
          }
          ctx.stroke();
          ctx.setLineDash([]);
        }
        if (drawHandles && (isSelected || isDraft)) {
          for (let i = 0; i < anchors.length; i++) {
            const a = anchors[i];
            const sp = this.secToScreen(a.s, a.z);
            const isSelPt = !isDraft && this.selectedAnchor && this.selectedAnchor.annId === ann.id && this.selectedAnchor.idx === i;
            ctx.strokeStyle = '#2f6f9e';
            ctx.lineWidth = 1.1;
            if (Math.hypot(a.inS || 0, a.inZ || 0) > 0.05) {
              const si = this.secToScreen(a.s + a.inS, a.z + a.inZ);
              ctx.beginPath(); ctx.moveTo(sp.x, sp.y); ctx.lineTo(si.x, si.y); ctx.stroke();
              ctx.fillStyle = '#2f6f9e';
              ctx.beginPath(); ctx.arc(si.x, si.y, 3.6, 0, Math.PI * 2); ctx.fill();
            }
            if (Math.hypot(a.outS || 0, a.outZ || 0) > 0.05) {
              const so = this.secToScreen(a.s + a.outS, a.z + a.outZ);
              ctx.beginPath(); ctx.moveTo(sp.x, sp.y); ctx.lineTo(so.x, so.y); ctx.stroke();
              ctx.fillStyle = '#2f6f9e';
              ctx.beginPath(); ctx.arc(so.x, so.y, 3.6, 0, Math.PI * 2); ctx.fill();
            }
            const sz = isSelPt ? 4.4 : 3.8;
            ctx.fillStyle = isSelPt ? '#2f6f9e' : ((isDraft && i === 0 && anchors.length >= 3) ? '#d97706' : '#ffffff');
            ctx.strokeStyle = isSelPt ? '#ffffff' : '#2f6f9e';
            ctx.lineWidth = 1.5;
            ctx.fillRect(sp.x - sz, sp.y - sz, sz * 2, sz * 2);
            ctx.strokeRect(sp.x - sz, sp.y - sz, sz * 2, sz * 2);
          }
        }
        ctx.restore();
        return;
      }

      const p1 = this.secToScreen(ann.p1.s, ann.p1.z);
      const p2 = this.secToScreen(ann.p2.s, ann.p2.z);

      ctx.save();
      if (drawBody) {
        ctx.strokeStyle = col;
        ctx.lineWidth = isSelected ? sw + 0.8 : sw;
        if (ann.dashed || isDraft) ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(p1.x, p1.y);
        ctx.lineTo(p2.x, p2.y);
        ctx.stroke();
        ctx.setLineDash([]);

        const dx = p2.x - p1.x, dy = p2.y - p1.y;
        const len = Math.hypot(dx, dy);
        if (len > 4) {
          const ux = dx / len, uy = dy / len;
          this._drawCap(ctx, p1, -ux, -uy, ann.startCap || 'none', sw, col);
          this._drawCap(ctx, p2, ux, uy, ann.endCap || 'arrow', sw, col);
        }
      }

      if (drawHandles && isSelected) {
        for (const p of [p1, p2]) {
          ctx.fillStyle = pal.gripFill;
          ctx.strokeStyle = pal.ink;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(p.x, p.y, 5.0, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    _drawTextAnnotation(ctx, ann, isSelected, pal) {
      const p = this.secToScreen(ann.s, ann.z);
      const col = this._resolveAnnColor(ann.color, pal);
      const fs = ann.fontSize || 12;
      const label = ann.text || '';
      if (!label) return;

      ctx.save();
      ctx.font = `600 ${fs}px sans-serif`;
      const tw = ctx.measureText(label).width + 12;
      const th = fs + 8;
      const bx = p.x - tw * 0.5;
      const by = p.y - th * 0.5;

      if (ann.boxed || isSelected) {
        ctx.fillStyle = pal.badgeBg;
        ctx.strokeStyle = isSelected ? pal.ink : col;
        ctx.lineWidth = isSelected ? 1.4 : 1;
        ctx.fillRect(bx, by, tw, th);
        ctx.strokeRect(bx, by, tw, th);
      } else {
        ctx.strokeStyle = pal.bg;
        ctx.lineWidth = 3;
        ctx.lineJoin = 'round';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.strokeText(label, p.x, p.y);
      }

      ctx.fillStyle = col;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, p.x, p.y);
      this.annHitBoxes.push({ id: ann.id, x: bx, y: by, w: tw, h: th });
      ctx.restore();
    }

    _drawSectionOverlay(ctx, w, h, plane, cutSectionTotal, fillSectionTotal, slices, pal) {
      // Scale bar bottom right
      const targetPx = 85;
      const rawM = targetPx / this.cam.pxPerM;
      const steps = [1, 2, 5, 10, 20, 25, 50];
      let barM = steps[0];
      for (const st of steps) {
        if (st <= rawM * 1.4) barM = st;
      }
      const barPx = barM * this.cam.pxPerM;
      const bx = w - 20 - barPx;
      const by = h - 18;
      ctx.save();
      ctx.strokeStyle = pal.ink;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(bx, by - 4);
      ctx.lineTo(bx, by);
      ctx.lineTo(bx + barPx, by);
      ctx.lineTo(bx + barPx, by - 4);
      ctx.stroke();
      ctx.fillStyle = pal.ink;
      ctx.font = '10px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`${barM} m (1:1 H/V)`, bx + barPx * 0.5, by - 7);

      // Legend & Cut/Fill tally for this Section bottom left
      const cutCount = slices.filter(s => s.kind === 'cut').length;
      const stOverlay = this.api.getState();
      const showCfTally = stOverlay.layers.sectionCutFill !== false && stOverlay.layers.sectionCutFillBadges !== false;
      const summary = showCfTally
        ? `Sec ${plane.name}–${plane.name}' (${cutCount} cut) · Cut: ${cutSectionTotal.toFixed(1)} m³ · Fill: ${fillSectionTotal.toFixed(1)} m³ · Net: ${(cutSectionTotal - fillSectionTotal >= 0 ? '+' : '')}${(cutSectionTotal - fillSectionTotal).toFixed(1)} m³`
        : `Sec ${plane.name}–${plane.name}' (${cutCount} cut)`;
      ctx.font = '11px ui-monospace, monospace';
      const sw = ctx.measureText(summary).width + 16;
      ctx.fillStyle = pal.summaryBg;
      ctx.strokeStyle = pal.summaryBorder;
      ctx.lineWidth = 1;
      ctx.fillRect(10, h - 30, sw, 22);
      ctx.strokeRect(10, h - 30, sw, 22);
      ctx.fillStyle = pal.ink;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(summary, 18, h - 19);
      ctx.restore();
    }

    _rgba(hex, a) {
      const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
      if (!m) return `rgba(120,120,120,${a})`;
      return `rgba(${parseInt(m[1], 16)},${parseInt(m[2], 16)},${parseInt(m[3], 16)},${a})`;
    }

    _drawScaledSheetFrame(ctx, w, h, dpr, plane, opts) {
      const cssPxPerMm = opts.cssPxPerMm || (96 / 25.4);
      const scale = Math.max(10, Number(opts.scale) || 500);
      const pad = 6 * cssPxPerMm;
      const prevLight = this._exportLightPaper;
      this._exportLightPaper = !!opts.lightPaper;
      const pal = this._palette();
      this._exportLightPaper = prevLight;

      ctx.save();
      ctx.scale(dpr, dpr);

      // 6 mm inset sheet border
      ctx.strokeStyle = pal.ink;
      ctx.lineWidth = 0.35 * cssPxPerMm;
      ctx.strokeRect(pad, pad, w - pad * 2, h - pad * 2);

      // Pick architectural bar length (20..65 mm on sheet)
      let barM = 1;
      for (const s of [1, 2, 5, 10, 20, 25, 50, 100, 200]) {
        const mm = s * (1000 / scale);
        if (mm <= 65) barM = s;
      }
      const barMm = barM * (1000 / scale);
      const barPx = barMm * cssPxPerMm;
      const boxH = 17 * cssPxPerMm;
      const boxW = Math.max(barPx + 22 * cssPxPerMm, 98 * cssPxPerMm);
      const bx = w - pad - boxW - 4 * cssPxPerMm;
      const by = h - pad - boxH - 4 * cssPxPerMm;

      ctx.fillStyle = opts.lightPaper ? 'rgba(255,255,255,0.94)' : pal.badgeBg;
      ctx.strokeStyle = pal.ink;
      ctx.lineWidth = 0.25 * cssPxPerMm;
      ctx.fillRect(bx, by, boxW, boxH);
      ctx.strokeRect(bx, by, boxW, boxH);

      const tx = bx + 3.5 * cssPxPerMm;
      ctx.fillStyle = pal.ink;
      ctx.font = `700 ${(2.8 * cssPxPerMm).toFixed(2)}px sans-serif`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      const secName = plane ? `${plane.name}–${plane.name}'` : 'A–A\'';
      ctx.fillText(`GROUNDWORK KOTAGIRI · SECTION ${secName} · 1:${scale}`, tx, by + 2.4 * cssPxPerMm);

      ctx.fillStyle = pal.inkSub;
      ctx.font = `${(2.2 * cssPxPerMm).toFixed(2)}px ui-monospace, monospace`;
      ctx.fillText(`${opts.paperLabel || `${Math.round(opts.pageWmm)}×${Math.round(opts.pageHmm)} mm`} · 1:1 H/V`, tx, by + 6.0 * cssPxPerMm);

      // 4-segment architectural graphic scale bar
      const sbx = tx;
      const sby = by + boxH - 4.8 * cssPxPerMm;
      const barH = 1.8 * cssPxPerMm;
      const segW = barPx / 4;
      for (let i = 0; i < 4; i++) {
        ctx.fillStyle = (i % 2 === 0) ? pal.ink : (opts.lightPaper ? '#ffffff' : pal.bg);
        ctx.fillRect(sbx + i * segW, sby, segW, barH);
      }
      ctx.strokeStyle = pal.ink;
      ctx.lineWidth = 0.22 * cssPxPerMm;
      ctx.strokeRect(sbx, sby, barPx, barH);
      ctx.fillStyle = pal.ink;
      ctx.font = `600 ${(2.1 * cssPxPerMm).toFixed(2)}px ui-monospace, monospace`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'bottom';
      ctx.fillText('0', sbx, sby - 0.6 * cssPxPerMm);
      ctx.textAlign = 'right';
      ctx.fillText(`${barM} m`, sbx + barPx, sby - 0.6 * cssPxPerMm);

      ctx.restore();
    }

    renderScaledCanvas(opts) {
      const scale = Math.max(10, Number(opts.scale) || 500);
      const pageWmm = Math.max(50, Number(opts.pageWmm) || 420);
      const pageHmm = Math.max(50, Number(opts.pageHmm) || 297);
      const cssPxPerMm = 96 / 25.4;
      const logicalW = pageWmm * cssPxPerMm;
      const logicalH = pageHmm * cssPxPerMm;
      const rawDpr = Math.max(72, Math.min(600, Number(opts.dpi) || 300)) / 96;
      const dpr = Math.min(rawDpr, 8192 / Math.max(logicalW, logicalH));
      const effectiveDpi = Math.round(dpr * 96);

      const offCanvas = document.createElement('canvas');
      offCanvas.width = Math.max(1, Math.round(logicalW * dpr));
      offCanvas.height = Math.max(1, Math.round(logicalH * dpr));
      const offCtx = offCanvas.getContext('2d');

      const prevCanvas = this.canvas;
      const prevCtx = this.ctx;
      const prevCam = { ...this.cam };
      const prevExportSize = this._exportSize;
      const prevLightPaper = this._exportLightPaper;
      const prevDimHit = this.dimHitBoxes;
      const prevAnnHit = this.annHitBoxes;
      const prevRefBtns = this._refImgLockBtns;
      const prevSlices = this.lastSlices;
      const prevPadSlices = this.lastPadSlices;
      const prevPadEdges = this.padEdgeHandles;
      const prevCircSlices = this.lastCircSlices;
      const prevSlabSlices = this.lastSlabSlices;
      const prevCanopySlices = this.lastCanopySlices;
      const prevTreeBoxes = this.lastTreeBoxes;
      const prevWwBoxes = this.lastWaterwayBoxes;
      const prevWnBoxes = this.lastWaterNodeBoxes;

      try {
        this.canvas = offCanvas;
        this.ctx = offCtx;
        this._exportSize = { w: logicalW, h: logicalH, dpr };
        this._exportLightPaper = !!opts.lightPaper;
        this.cam = {
          cs: opts.cs !== undefined ? opts.cs : prevCam.cs,
          cz: opts.cz !== undefined ? opts.cz : prevCam.cz,
          pxPerM: (1000 / scale) * cssPxPerMm
        };
        this.render();
        if (opts.includeTitleBlock !== false) {
          this._drawScaledSheetFrame(offCtx, logicalW, logicalH, dpr, this.api.getActivePlane(), {
            scale,
            pageWmm,
            pageHmm,
            paperLabel: opts.paperLabel,
            lightPaper: !!opts.lightPaper,
            cssPxPerMm
          });
        }
      } finally {
        this.canvas = prevCanvas;
        this.ctx = prevCtx;
        this.cam = prevCam;
        this._exportSize = prevExportSize;
        this._exportLightPaper = prevLightPaper;
        this.dimHitBoxes = prevDimHit;
        this.annHitBoxes = prevAnnHit;
        this._refImgLockBtns = prevRefBtns;
        this.lastSlices = prevSlices;
        this.lastPadSlices = prevPadSlices;
        this.padEdgeHandles = prevPadEdges;
        this.lastCircSlices = prevCircSlices;
        this.lastSlabSlices = prevSlabSlices;
        this.lastCanopySlices = prevCanopySlices;
        this.lastTreeBoxes = prevTreeBoxes;
        this.lastWaterwayBoxes = prevWwBoxes;
        this.lastWaterNodeBoxes = prevWnBoxes;
      }

      return {
        canvas: offCanvas,
        effectiveDpi,
        pageWmm,
        pageHmm,
        widthPx: offCanvas.width,
        heightPx: offCanvas.height
      };
    }

    exportSVG(opts = null) {
      const isScaled = !!(opts && opts.scale);
      const scale = isScaled ? Math.max(10, Number(opts.scale) || 500) : null;
      const w = isScaled ? Math.max(50, Number(opts.pageWmm) || 420) : Math.max(900, this.canvas.clientWidth || 1000);
      const h = isScaled ? Math.max(50, Number(opts.pageHmm) || 297) : Math.max(360, this.canvas.clientHeight || 420);
      const unitPerM = isScaled ? (1000 / scale) : this.cam.pxPerM;
      const u = isScaled ? (25.4 / 96) : 1;
      const camCs = isScaled && opts.cs !== undefined ? opts.cs : this.cam.cs;
      const camCz = isScaled && opts.cz !== undefined ? opts.cz : this.cam.cz;

      const state = this.api.getState();
      const eng = window.GROUNDWORK_ENGINE;
      const prog = window.GROUNDWORK_PROGRAM;
      const siteTools = window.GROUNDWORK_SITE_TOOLS;
      const plane = this.api.getActivePlane();
      if (!plane) return '<svg xmlns="http://www.w3.org/2000/svg"></svg>';

      const prevLight = this._exportLightPaper;
      this._exportLightPaper = !!(opts && opts.lightPaper);
      const pal = this._palette();
      this._exportLightPaper = prevLight;

      const toS = (s, z) => ({
        x: (w * 0.5 + (s - camCs) * unitPerM).toFixed(2),
        y: (h * 0.5 - (z - camCz) * unitPerM).toFixed(2)
      });

      const parts = [];
      const dimAttrs = isScaled
        ? `width="${w.toFixed(2)}mm" height="${h.toFixed(2)}mm" viewBox="0 0 ${w.toFixed(2)} ${h.toFixed(2)}"`
        : `width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"`;
      parts.push(`<svg xmlns="http://www.w3.org/2000/svg" ${dimAttrs}>`);
      parts.push(`<rect width="${w.toFixed(2)}" height="${h.toFixed(2)}" fill="${pal.bg}"/>`);

      const halfSpan = Math.max(110, Math.min(360, Math.ceil((w * 0.5) / unitPerM) + Math.abs(camCs) + 20));
      const { basis, pts, breaks: svgBreaks } = eng.sliceTerrainAlongPlane(plane, halfSpan, 0.4);
      if (pts.length > 1) {
        const dLine = pts.map((p, i) => {
          const sp = toS(p.s, p.z);
          return `${i === 0 ? 'M' : 'L'}${sp.x},${sp.y}`;
        }).join(' ');
        const first = toS(pts[0].s, pts[0].z);
        const last = toS(pts[pts.length - 1].s, pts[pts.length - 1].z);
        parts.push(`<path d="M${first.x},${h.toFixed(2)} ${dLine.replace(/^M/, 'L')} L${last.x},${h.toFixed(2)} Z" fill="${pal.earthFill}"/>`);
        parts.push(`<path d="${dLine}" fill="none" stroke="${pal.groundLine}" stroke-width="${(1.6 * u).toFixed(3)}"/>`);
      }
      if (svgBreaks && svgBreaks.length > 0) {
        for (const br of svgBreaks) {
          const sp = toS(br.s, 0);
          const bx = sp.x;
          const label = br.label || (br.kind === 'bend' ? 'Bend' : 'Jog');
          const stroke = br.kind === 'jog' ? '#d9a05b' : '#82b2e0';
          parts.push(`<line x1="${bx}" y1="0" x2="${bx}" y2="${h.toFixed(2)}" stroke="${stroke}" stroke-width="${(0.9 * u).toFixed(3)}" stroke-dasharray="${(4 * u).toFixed(2)},${(3 * u).toFixed(2)}" stroke-opacity="0.75"/>`);
          parts.push(`<text x="${bx}" y="${(12 * u).toFixed(2)}" text-anchor="middle" font-family="Inter,Arial,sans-serif" font-size="${(8 * u).toFixed(2)}" font-weight="600" fill="${stroke}">${this._esc(label)}</text>`);
        }
      }

      const showSecCfSvg = state.layers.sectionCutFill !== false;
      const svgCfStyle = state.layers.sectionCutFillStyle || 'both';
      const showOrigGroundSvg = showSecCfSvg && state.layers.sectionOrigGround !== false;

      // Terrain Mods & Stepped Terraces in Section (SVG)
      if (siteTools && siteTools.sliceTerrainModWithPlane) {
        for (const mod of (state.terrainMods || [])) {
          const mSl = siteTools.sliceTerrainModWithPlane(mod, plane);
          if (!mSl) continue;
          if (showSecCfSvg) {
            for (const poly of (mSl.cutPolys || [])) {
              const d = poly.map((p, i) => { const sp = toS(p.s, p.z); return `${i ? 'L' : 'M'}${sp.x},${sp.y}`; }).join(' ') + ' Z';
              if (svgCfStyle === 'hatch') {
                parts.push(`<path d="${d}" fill="none" stroke="${pal.inkSub}" stroke-width="${(1 * u).toFixed(3)}" stroke-dasharray="${(3 * u).toFixed(2)} ${(2 * u).toFixed(2)}"/>`);
              } else {
                parts.push(`<path d="${d}" fill="${pal.cutStroke}" fill-opacity="0.38" stroke="${pal.cutStroke}" stroke-width="${(1.2 * u).toFixed(3)}"/>`);
              }
            }
            for (const poly of (mSl.fillPolys || [])) {
              const d = poly.map((p, i) => { const sp = toS(p.s, p.z); return `${i ? 'L' : 'M'}${sp.x},${sp.y}`; }).join(' ') + ' Z';
              if (svgCfStyle === 'hatch') {
                parts.push(`<path d="${d}" fill="none" stroke="${pal.inkSub}" stroke-width="${(1 * u).toFixed(3)}" stroke-dasharray="${(3 * u).toFixed(2)} ${(2 * u).toFixed(2)}"/>`);
              } else {
                parts.push(`<path d="${d}" fill="${pal.fillStroke}" fill-opacity="0.42" stroke="${pal.fillStroke}" stroke-width="${(1.2 * u).toFixed(3)}"/>`);
              }
            }
          }
          if (showOrigGroundSvg && mSl.spans) {
            for (const sp of mSl.spans) {
              const ptsOrig = [];
              for (let i = 0; i <= 12; i++) {
                const sv = sp.sMin + (sp.sMax - sp.sMin) * (i / 12);
                const wp = eng.planeToWorld(sv, 0, basis);
                const oz = eng.getOriginalGroundZ(wp.x, wp.y);
                const sc = toS(sv, oz);
                ptsOrig.push(`${sc.x},${sc.y}`);
              }
              parts.push(`<polyline points="${ptsOrig.join(' ')}" fill="none" stroke="${pal.groundLine}" stroke-opacity="0.45" stroke-width="${(1.2 * u).toFixed(3)}" stroke-dasharray="${(4 * u).toFixed(2)} ${(4 * u).toFixed(2)}"/>`);
            }
          }
          if (mod.mode === 'terrace' && mSl.spans) {
            const plantCol = (this._exportLightPaper || opts && opts.lightPaper || state.theme !== 'dark') ? '#437538' : '#78ab67';
            for (const sp of mSl.spans) {
              if (!sp.samples || sp.samples.length < 2) continue;
              const pStr = sp.samples.map(pt => { const sc = toS(pt.s, pt.modZ); return `${sc.x},${sc.y}`; }).join(' ');
              parts.push(`<polyline points="${pStr}" fill="none" stroke="${plantCol}" stroke-width="${(2.2 * u).toFixed(3)}"/>`);
            }
          }
        }
      }

      const slices = [];
      for (const vol of state.volumes) {
        const segSlices = eng.sliceVolumeWithPlaneSegments
          ? eng.sliceVolumeWithPlaneSegments(vol, plane, state.useGross, plane.projDepth || 18)
          : [eng.sliceVolumeWithPlane(vol, plane, state.useGross, plane.projDepth || 18)].filter(Boolean);
        for (const sl of segSlices) slices.push(sl);
      }

      for (const sl of slices) {
        if (sl.kind !== 'cut') continue;
        if (showSecCfSvg) {
          for (const poly of sl.cutPolys) {
            const d = poly.map((p, i) => { const sp = toS(p.s, p.z); return `${i ? 'L' : 'M'}${sp.x},${sp.y}`; }).join(' ') + ' Z';
            if (svgCfStyle === 'hatch') {
              parts.push(`<path d="${d}" fill="none" stroke="${pal.inkSub}" stroke-width="${(1 * u).toFixed(3)}" stroke-dasharray="${(3 * u).toFixed(2)} ${(2 * u).toFixed(2)}"/>`);
            } else {
              parts.push(`<path d="${d}" fill="${pal.cutStroke}" fill-opacity="0.38" stroke="${pal.cutStroke}" stroke-width="${(1.2 * u).toFixed(3)}"/>`);
            }
          }
          for (const poly of sl.fillPolys) {
            const d = poly.map((p, i) => { const sp = toS(p.s, p.z); return `${i ? 'L' : 'M'}${sp.x},${sp.y}`; }).join(' ') + ' Z';
            if (svgCfStyle === 'hatch') {
              parts.push(`<path d="${d}" fill="none" stroke="${pal.inkSub}" stroke-width="${(1 * u).toFixed(3)}" stroke-dasharray="${(3 * u).toFixed(2)} ${(2 * u).toFixed(2)}"/>`);
            } else {
              parts.push(`<path d="${d}" fill="${pal.fillStroke}" fill-opacity="0.42" stroke="${pal.fillStroke}" stroke-width="${(1.2 * u).toFixed(3)}"/>`);
            }
          }
        }
        const p1 = toS(sl.sMin, sl.zTop);
        const p2 = toS(sl.sMax, sl.zBase);
        const bw = Math.max(4 * u, parseFloat(p2.x) - parseFloat(p1.x));
        const bh = Math.max(4 * u, parseFloat(p2.y) - parseFloat(p1.y));
        const cat = prog.getSpaceStyle(sl.vol);
        const topPts = (sl.wallRoofPts && sl.wallRoofPts.length >= 2)
          ? sl.wallRoofPts
          : [{ s: sl.sMin, z: sl.zTop }, { s: sl.sMax, z: sl.zTop }];
        const b0 = toS(sl.sMin, sl.zBase);
        const b1 = toS(sl.sMax, sl.zBase);
        const polyPts = [`${b0.x},${b0.y}`, `${b1.x},${b1.y}`, ...topPts.slice().reverse().map(pt => {
          const sp = toS(pt.s, pt.z);
          return `${sp.x},${sp.y}`;
        })].join(' ');
        parts.push(`<polygon points="${polyPts}" fill="${cat.color}" fill-opacity="0.25" stroke="${cat.color}" stroke-width="${(1.6 * u).toFixed(3)}"/>`);
        const capPts = sl.roofCapPts || topPts;
        if (sl.roof && (sl.roof.type !== 'flat' || sl.roof.overhang > 0.01) && capPts.length >= 2) {
          const capStr = capPts.map(pt => { const sp = toS(pt.s, pt.z); return `${sp.x},${sp.y}`; }).join(' ');
          parts.push(`<polyline points="${capStr}" fill="none" stroke="${this._darkenHex(cat.color, 0.7)}" stroke-width="${(2.6 * u).toFixed(3)}" stroke-linecap="round" stroke-linejoin="round"/>`);
        }
        const cx = (parseFloat(p1.x) + bw * 0.5).toFixed(2);
        const cy = (parseFloat(p1.y) + bh * 0.5).toFixed(2);
        parts.push(`<text x="${cx}" y="${cy}" text-anchor="middle" font-family="sans-serif" font-size="${(10.5 * u).toFixed(2)}" font-weight="600" fill="${pal.ink}">${this._esc((sl.vol.ref || sl.vol.id) + ' ' + sl.vol.short + ' (' + sl.dims.totalArea.toFixed(0) + 'm²)')}</text>`);
      }

      if (state.layers.annotations) {
        for (const ann of (state.annotations || []).filter(a => a.view === 'section' && a.planeId === plane.id)) {
          const col = this._resolveAnnColor(ann.color, pal);
          if (ann.type === 'line') {
            const sw = ((ann.strokeWidth || 1.5) * u).toFixed(3);
            const dash = ann.dashed ? ` stroke-dasharray="${(5 * u).toFixed(2)} ${(4 * u).toFixed(2)}"` : '';
            if (ann.anchors && ann.anchors.length >= 2) {
              const nSeg = ann.closed ? ann.anchors.length : ann.anchors.length - 1;
              const pFirst = toS(ann.anchors[0].s, ann.anchors[0].z);
              let d = `M${pFirst.x},${pFirst.y}`;
              for (let k = 0; k < nSeg; k++) {
                const a = ann.anchors[k];
                const b = ann.anchors[(k + 1) % ann.anchors.length];
                const c1 = toS(a.s + (a.outS || 0), a.z + (a.outZ || 0));
                const c2 = toS(b.s + (b.inS || 0), b.z + (b.inZ || 0));
                const p3 = toS(b.s, b.z);
                d += ` C${c1.x},${c1.y} ${c2.x},${c2.y} ${p3.x},${p3.y}`;
              }
              if (ann.closed) d += ' Z';
              const fillAttr = ann.closed && ann.fillColor && ann.fillColor !== 'none'
                ? `fill="${this._resolveAnnColor(ann.fillColor, pal)}" fill-opacity="0.24"`
                : 'fill="none"';
              parts.push(`<path d="${d}" ${fillAttr} stroke="${col}" stroke-width="${sw}"${dash}/>`);
            } else if (ann.p1 && ann.p2) {
              const p1 = toS(ann.p1.s, ann.p1.z), p2 = toS(ann.p2.s, ann.p2.z);
              parts.push(`<line x1="${p1.x}" y1="${p1.y}" x2="${p2.x}" y2="${p2.y}" stroke="${col}" stroke-width="${sw}"${dash}/>`);
            }
          } else if (ann.type === 'text') {
            const p = toS(ann.s, ann.z);
            parts.push(`<text x="${p.x}" y="${p.y}" text-anchor="middle" dominant-baseline="central" font-family="sans-serif" font-size="${((ann.fontSize || 12) * u).toFixed(2)}" font-weight="600" fill="${col}">${this._esc(ann.text || '')}</text>`);
          }
        }
      }

      // Scaled Architectural Border, Exact Scale Bar (mm) & Title Block
      if (isScaled && opts.includeTitleBlock !== false) {
        const pad = 6;
        parts.push(`<rect x="${pad}" y="${pad}" width="${(w - pad * 2).toFixed(2)}" height="${(h - pad * 2).toFixed(2)}" fill="none" stroke="${pal.ink}" stroke-width="0.35"/>`);
        let barM = 1;
        for (const s of [1, 2, 5, 10, 20, 25, 50, 100, 200]) {
          if (s * unitPerM <= 65) barM = s;
        }
        const barMm = barM * unitPerM;
        const boxH = 17;
        const boxW = Math.max(barMm + 22, 98);
        const bx = w - pad - boxW - 4;
        const by = h - pad - boxH - 4;
        parts.push(`<rect x="${bx.toFixed(2)}" y="${by.toFixed(2)}" width="${boxW.toFixed(2)}" height="${boxH.toFixed(2)}" fill="${opts.lightPaper ? '#ffffff' : pal.bg}" fill-opacity="0.94" stroke="${pal.ink}" stroke-width="0.25"/>`);

        const tx = bx + 3.5;
        parts.push(`<text x="${tx.toFixed(2)}" y="${(by + 4.5).toFixed(2)}" font-family="sans-serif" font-size="2.8" font-weight="700" fill="${pal.ink}">GROUNDWORK KOTAGIRI · SECTION ${this._esc(plane.name)}–${this._esc(plane.name)}' · 1:${scale}</text>`);
        parts.push(`<text x="${tx.toFixed(2)}" y="${(by + 8.0).toFixed(2)}" font-family="monospace" font-size="2.2" fill="${pal.inkSub}">${this._esc(opts.paperLabel || `${Math.round(w)}×${Math.round(h)} mm`)} · 1:1 H/V</text>`);

        const sby = by + boxH - 4.8;
        const barH = 1.8;
        const segW = barMm / 4;
        for (let i = 0; i < 4; i++) {
          const fillSeg = (i % 2 === 0) ? pal.ink : (opts.lightPaper ? '#ffffff' : pal.bg);
          parts.push(`<rect x="${(tx + i * segW).toFixed(2)}" y="${sby.toFixed(2)}" width="${segW.toFixed(2)}" height="${barH.toFixed(2)}" fill="${fillSeg}" stroke="${pal.ink}" stroke-width="0.22"/>`);
        }
        parts.push(`<text x="${tx.toFixed(2)}" y="${(sby - 0.8).toFixed(2)}" font-family="monospace" font-size="2.1" font-weight="600" fill="${pal.ink}">0</text>`);
        parts.push(`<text x="${(tx + barMm).toFixed(2)}" y="${(sby - 0.8).toFixed(2)}" text-anchor="end" font-family="monospace" font-size="2.1" font-weight="600" fill="${pal.ink}">${barM} m</text>`);
      }

      parts.push('</svg>');
      return parts.join('\n');
    }

    _darkenHex(hex, factor = 0.7) {
      const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
      if (!m) return hex;
      const clamp = (v) => Math.max(0, Math.min(255, Math.round(v)));
      const r = clamp(parseInt(m[1], 16) * factor).toString(16).padStart(2, '0');
      const g = clamp(parseInt(m[2], 16) * factor).toString(16).padStart(2, '0');
      const b = clamp(parseInt(m[3], 16) * factor).toString(16).padStart(2, '0');
      return `#${r}${g}${b}`;
    }

    _computeSecMoveSnap(ds, dz, basis, state) {
      const eng = window.GROUNDWORK_ENGINE;
      const os = this.dragState.origSlice;
      const primaryOrig = this.dragState.origins[this.dragState.id];
      if (!os || !primaryOrig) return { ds, dz, guides: [] };

      const dragIds = new Set(Object.keys(this.dragState.origins));
      const rawSMin = os.sMin + ds;
      const rawSMax = os.sMax + ds;
      const rawZBase = os.zBase + dz;
      const rawZTop = os.zTop + dz;
      const zTol = 0.45;
      const sTol = 0.6;

      let bestS = null;
      let bestZ = null;

      // Snap Z to slope at raw X/Y
      const nx = primaryOrig.x + ds * basis.tx;
      const ny = primaryOrig.y + ds * basis.ty;
      const gz = eng.getGroundZ(nx, ny);
      const gzErr = Math.abs(rawZBase - gz);
      if (gzErr < zTol) {
        bestZ = {
          err: gzErr,
          newDz: gz - os.zBase,
          lineZ: gz,
          sMin: rawSMin - 4,
          sMax: rawSMax + 4,
          label: `Slope Z ${gz.toFixed(1)}m`
        };
      }

      for (const other of this.lastSlices) {
        if (!other || !other.vol || dragIds.has(other.vol.id)) continue;

        const zCands = [
          { cur: rawZBase, target: other.zBase, newDz: other.zBase - os.zBase, label: `Base Z (${other.vol.ref})` },
          { cur: rawZBase, target: other.zTop, newDz: other.zTop - os.zBase, label: `Stack Z (${other.vol.ref})` },
          { cur: rawZTop, target: other.zBase, newDz: other.zBase - os.zTop, label: `Flush Z (${other.vol.ref})` }
        ];
        for (const zc of zCands) {
          const err = Math.abs(zc.cur - zc.target);
          if (err < zTol && (!bestZ || err < bestZ.err)) {
            bestZ = {
              err,
              newDz: zc.newDz,
              lineZ: zc.target,
              sMin: Math.min(rawSMin, other.sMin) - 3,
              sMax: Math.max(rawSMax, other.sMax) + 3,
              label: zc.label
            };
          }
        }

        const sCands = [
          { cur: rawSMin, target: other.sMax, newDs: other.sMax - os.sMin, label: 'Abut' },
          { cur: rawSMax, target: other.sMin, newDs: other.sMin - os.sMax, label: 'Abut' },
          { cur: rawSMin, target: other.sMin, newDs: other.sMin - os.sMin, label: 'Flush' },
          { cur: rawSMax, target: other.sMax, newDs: other.sMax - os.sMax, label: 'Flush' }
        ];
        for (const sc of sCands) {
          const err = Math.abs(sc.cur - sc.target);
          if (err < sTol && (!bestS || err < bestS.err)) {
            bestS = {
              err,
              newDs: sc.newDs,
              lineS: sc.target,
              zMin: Math.min(rawZBase, other.zBase) - 2,
              zMax: Math.max(rawZTop, other.zTop) + 2.5,
              label: sc.label
            };
          }
        }
      }

      // Snap bubbles TO Terrain Pads & Circulations in Section
      for (const ps of (this.lastPadSlices || [])) {
        const sp0 = ps.spans[0];
        if (!sp0) continue;
        const pz = ps.padZMid;
        const zPadErr = Math.abs(rawZBase - pz);
        if (zPadErr < zTol && (!bestZ || zPadErr < bestZ.err)) {
          bestZ = {
            err: zPadErr,
            newDz: pz - os.zBase,
            lineZ: pz,
            sMin: Math.min(rawSMin, sp0.sMin) - 3,
            sMax: Math.max(rawSMax, sp0.sMax) + 3,
            label: `Pad Z (${ps.mod.name})`
          };
        }
        for (const sp of ps.spans) {
          const sCands = [
            { cur: rawSMin, target: sp.sMin, newDs: sp.sMin - os.sMin, label: 'Pad Edge' },
            { cur: rawSMax, target: sp.sMax, newDs: sp.sMax - os.sMax, label: 'Pad Edge' },
            { cur: rawSMin, target: sp.sMax, newDs: sp.sMax - os.sMin, label: 'Abut Pad' },
            { cur: rawSMax, target: sp.sMin, newDs: sp.sMin - os.sMax, label: 'Abut Pad' }
          ];
          for (const sc of sCands) {
            const err = Math.abs(sc.cur - sc.target);
            if (err < sTol && (!bestS || err < bestS.err)) {
              bestS = {
                err,
                newDs: sc.newDs,
                lineS: sc.target,
                zMin: Math.min(rawZBase, pz) - 2,
                zMax: Math.max(rawZTop, pz) + 2.5,
                label: sc.label
              };
            }
          }
        }
      }
      for (const cs of (this.lastCircSlices || [])) {
        const prof = cs.profile;
        if (!prof) continue;
        for (const tz of [prof.zStart, prof.zEnd]) {
          const err = Math.abs(rawZBase - tz);
          if (err < zTol && (!bestZ || err < bestZ.err)) {
            bestZ = {
              err,
              newDz: tz - os.zBase,
              lineZ: tz,
              sMin: Math.min(rawSMin, cs.sMin) - 3,
              sMax: Math.max(rawSMax, cs.sMax) + 3,
              label: `Circ Z (${cs.circ.name})`
            };
          }
        }
      }
      for (const sls of (this.lastSlabSlices || [])) {
        const err = Math.abs(rawZBase - sls.zTop);
        if (err < zTol && (!bestZ || err < bestZ.err)) {
          bestZ = {
            err,
            newDz: sls.zTop - os.zBase,
            lineZ: sls.zTop,
            sMin: Math.min(rawSMin, sls.sMin) - 3,
            sMax: Math.max(rawSMax, sls.sMax) + 3,
            label: `Slab Z (${sls.slab.name})`
          };
        }
      }

      const guides = [];
      const outDs = bestS ? bestS.newDs : ds;
      const outDz = bestZ ? bestZ.newDz : dz;
      if (bestZ) {
        guides.push({ s1: bestZ.sMin, z1: bestZ.lineZ, s2: bestZ.sMax, z2: bestZ.lineZ, label: bestZ.label });
      }
      if (bestS) {
        guides.push({ s1: bestS.lineS, z1: bestS.zMin, s2: bestS.lineS, z2: bestS.zMax, label: bestS.label });
      }
      return { ds: outDs, dz: outDz, guides };
    }

    _drawSnapGuides(ctx, pal, isDark) {
      const col = isDark ? '#e07b5f' : '#b85d43';
      ctx.save();
      for (const g of this.snapGuides) {
        const a = this.secToScreen(g.s1, g.z1);
        const b = this.secToScreen(g.s2, g.z2);
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.4;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        ctx.setLineDash([]);
        if (g.label) {
          const mx = (a.x + b.x) * 0.5;
          const my = (a.y + b.y) * 0.5;
          ctx.font = '600 9.5px ui-monospace, monospace';
          const tw = ctx.measureText(g.label).width + 10;
          ctx.fillStyle = pal.badgeBg;
          ctx.strokeStyle = col;
          ctx.lineWidth = 1;
          ctx.fillRect(mx - tw * 0.5, my - 8, tw, 15);
          ctx.strokeRect(mx - tw * 0.5, my - 8, tw, 15);
          ctx.fillStyle = col;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(g.label, mx, my);
        }
      }
      ctx.restore();
    }

    _computeSecPadSnap(modId, midS, rawZ) {
      const zTol = 0.45;
      const eng = window.GROUNDWORK_ENGINE;
      const plane = this.api.getActivePlane();
      let best = null;
      const tryZ = (tz, s1, s2, label) => {
        const err = Math.abs(rawZ - tz);
        if (err < zTol && (!best || err < best.err)) {
          best = { err, z: tz, s1: Math.min(midS - 3, s1), s2: Math.max(midS + 3, s2), label };
        }
      };

      if (plane) {
        const basis = eng.getPlaneBasis(plane);
        const wp = eng.planeToWorld(midS, 0, basis);
        tryZ(eng.getOriginalGroundZ(wp.x, wp.y), midS - 4, midS + 4, 'Orig Z');
      }
      for (const sl of (this.lastSlices || [])) {
        if (!sl || !sl.vol) continue;
        tryZ(sl.zBase, sl.sMin, sl.sMax, `Base Z (${sl.vol.ref})`);
        tryZ(sl.zTop, sl.sMin, sl.sMax, `Top Z (${sl.vol.ref})`);
      }
      for (const ps of (this.lastPadSlices || [])) {
        if (!ps || ps.mod.id === modId) continue;
        const sp0 = ps.spans[0];
        tryZ(ps.padZMid, sp0 ? sp0.sMin : midS - 4, sp0 ? sp0.sMax : midS + 4, `Pad Z (${ps.mod.name})`);
      }
      for (const cs of (this.lastCircSlices || [])) {
        if (!cs || !cs.profile) continue;
        tryZ(cs.profile.zStart, cs.sMin, cs.sMax, `Start Z (${cs.circ.name})`);
        tryZ(cs.profile.zEnd, cs.sMin, cs.sMax, `End Z (${cs.circ.name})`);
      }
      for (const sls of (this.lastSlabSlices || [])) {
        if (!sls || sls.slab.id === modId) continue;
        tryZ(sls.zTop, sls.sMin, sls.sMax, `Slab Z (${sls.slab.name})`);
      }
      if (!best) return { z: rawZ, guides: [] };
      const sz = Math.round(best.z * 100) / 100;
      return { z: sz, guides: [{ s1: best.s1, z1: sz, s2: best.s2, z2: sz, label: best.label }] };
    }

    _hitTestCircLiftHandle(sx, sy) {
      const state = this.api.getState();
      if (!state.selectedItem || state.selectedItem.kind !== 'circulation') return null;
      for (const cs of (this.lastCircSlices || [])) {
        if (cs.circ.id !== state.selectedItem.id) continue;
        if (cs.startPtScreen && Math.hypot(sx - cs.startPtScreen.x, sy - cs.startPtScreen.y) <= 10) {
          return { cs, end: 'start' };
        }
        if (cs.endPtScreen && Math.hypot(sx - cs.endPtScreen.x, sy - cs.endPtScreen.y) <= 10) {
          return { cs, end: 'end' };
        }
      }
      return null;
    }

    _hitTestTerrainModSlice(sec) {
      const tolZ = Math.max(0.8, 12 / Math.max(1, this.cam.pxPerM));
      for (const ps of (this.lastPadSlices || [])) {
        for (const sp of ps.spans) {
          if (sec.s >= sp.sMin - 0.5 && sec.s <= sp.sMax + 0.5) {
            if (Math.abs(sec.z - ps.padZMid) <= tolZ) return ps;
          }
        }
      }
      return null;
    }

    _hitTestCircSlice(sec) {
      for (const cs of (this.lastCircSlices || [])) {
        if (sec.s >= cs.sMin - 0.5 && sec.s <= cs.sMax + 0.5 && sec.z >= cs.zMin - 0.8 && sec.z <= cs.zMax + 1.2) {
          return cs;
        }
      }
      return null;
    }

    _drawTerrainModSlices(ctx, state, plane, basis, pal) {
      this.lastPadSlices = [];
      this.padEdgeHandles = [];
      const mods = state.terrainMods || [];
      if (mods.length === 0) return;
      const eng = window.GROUNDWORK_ENGINE;
      const siteTools = window.GROUNDWORK_SITE_TOOLS;
      const isDark = state.theme === 'dark';

      const showSecCF = state.layers.sectionCutFill !== false;
      const cfStyle = state.layers.sectionCutFillStyle || 'both';
      const cfOpts = {
        showColor: cfStyle !== 'hatch',
        showHatch: cfStyle !== 'color',
        monoStroke: pal.inkSub
      };
      const showOrigGround = showSecCF && state.layers.sectionOrigGround !== false;

      for (const mod of mods) {
        const sl = siteTools.sliceTerrainModWithPlane(mod, plane);
        if (!sl) continue;
        const stats = siteTools.getPolygonStats(mod.pts);
        const padZMid = mod.mode === 'terrace'
          ? (stats.avgOrigZ + (mod.zOffset || 0))
          : (mod.mode === 'offset' ? stats.avgOrigZ + (mod.deltaZ || 0) : mod.targetZ);
        this.lastPadSlices.push({ mod, spans: sl.spans, padZMid });
        const isSel = !!(state.selectedItem && state.selectedItem.kind === 'terrain' && state.selectedItem.id === mod.id) ||
          !!(this.api.isItemMultiSelected && this.api.isItemMultiSelected('terrain', mod.id));

        if (showSecCF) {
          for (const poly of sl.cutPolys) this._drawSoilPoly(ctx, poly, pal.cutFill, pal.cutStroke, +1, cfOpts);
          for (const poly of sl.fillPolys) this._drawSoilPoly(ctx, poly, pal.fillFill, pal.fillStroke, -1, cfOpts);
        }

        // Draw dashed original terrain profile over cut span
        ctx.save();
        if (showOrigGround) {
          ctx.strokeStyle = pal.groundLine;
          ctx.globalAlpha = 0.45;
          ctx.setLineDash([4, 4]);
          ctx.lineWidth = 1.2;
          for (const sp of sl.spans) {
            ctx.beginPath();
            const n = 12;
            for (let i = 0; i <= n; i++) {
              const sv = sp.sMin + (sp.sMax - sp.sMin) * (i / n);
              const wp = eng.planeToWorld(sv, 0, basis);
              const oz = eng.getOriginalGroundZ(wp.x, wp.y);
              const pt = this.secToScreen(sv, oz);
              if (i === 0) ctx.moveTo(pt.x, pt.y);
              else ctx.lineTo(pt.x, pt.y);
            }
            ctx.stroke();
          }
          ctx.setLineDash([]);
          ctx.globalAlpha = 1;
        }

        // Stepped Terrace profile cap, flat-tread crops, and dry-stone risers in Section
        if (mod.mode === 'terrace') {
          const plantCol = isDark ? '#78ab67' : '#437538';
          const turfCol = isDark ? 'rgba(92,140,78,0.34)' : 'rgba(67,117,56,0.28)';
          for (const sp of sl.spans) {
            const samples = sp.samples || [];
            if (samples.length < 2) continue;
            ctx.beginPath();
            samples.forEach((pt, idx) => {
              const scr = this.secToScreen(pt.s, pt.modZ);
              if (idx === 0) ctx.moveTo(scr.x, scr.y);
              else ctx.lineTo(scr.x, scr.y);
            });
            ctx.strokeStyle = isSel ? pal.ink : plantCol;
            ctx.lineWidth = isSel ? 3.2 : 2.6;
            ctx.stroke();

            // Thin turf bed band along the stepped terrace top
            ctx.beginPath();
            samples.forEach((pt, idx) => {
              const scr = this.secToScreen(pt.s, pt.modZ + 0.08);
              if (idx === 0) ctx.moveTo(scr.x, scr.y);
              else ctx.lineTo(scr.x, scr.y);
            });
            for (let idx = samples.length - 1; idx >= 0; idx--) {
              const scr = this.secToScreen(samples[idx].s, samples[idx].modZ - 0.14);
              ctx.lineTo(scr.x, scr.y);
            }
            ctx.closePath();
            ctx.fillStyle = turfCol;
            ctx.fill();

            // Small crop silhouettes ONLY along flat bench treads
            ctx.strokeStyle = plantCol;
            ctx.lineWidth = 1.25;
            let lastCropS = -1e9;
            for (let k = 1; k < samples.length - 1; k++) {
              const prev = samples[k - 1], cur = samples[k], nxt = samples[k + 1];
              const slope = Math.abs(nxt.modZ - prev.modZ) / Math.max(0.05, Math.abs(nxt.s - prev.s));
              if (slope < 0.14 && cur.s - lastCropS >= 1.8) {
                lastCropS = cur.s;
                const base = this.secToScreen(cur.s, cur.modZ);
                ctx.beginPath();
                ctx.arc(base.x, base.y - 2.5, 4.5, Math.PI, 0);
                ctx.arc(base.x + 5, base.y - 2, 3.5, Math.PI, 0);
                ctx.stroke();
              }
            }
          }
          if (sl.riserMarks && sl.riserMarks.length) {
            for (const rm of sl.riserMarks) {
              const pTop = this.secToScreen(rm.s, rm.zHigh);
              const pBot = this.secToScreen(rm.s, rm.zLow);
              const rw = 5;
              const rh = Math.max(4, pBot.y - pTop.y);
              ctx.fillStyle = pal.padWall || (isDark ? '#8a8275' : '#6e685d');
              ctx.strokeStyle = isSel ? pal.ink : pal.groundLine;
              ctx.lineWidth = 1.1;
              ctx.fillRect(pTop.x - rw * 0.5, pTop.y, rw, rh);
              ctx.strokeRect(pTop.x - rw * 0.5, pTop.y, rw, rh);
            }
          }
        } else if (mod.planted) {
          const plantCol = isDark ? '#69995a' : '#437538';
          const turfCol = isDark ? 'rgba(92,140,78,0.28)' : 'rgba(67,117,56,0.24)';
          const style = mod.plantStyle || 'terrace';
          const stepM = style === 'meadow' ? 1.4 : (style === 'orchard' ? 3.2 : 2.1);
          for (const sp of sl.spans) {
            const pA = this.secToScreen(sp.sMin, padZMid);
            const pB = this.secToScreen(sp.sMax, padZMid);
            ctx.fillStyle = turfCol;
            ctx.fillRect(Math.min(pA.x, pB.x), pA.y - 5, Math.abs(pB.x - pA.x), 5);
            ctx.strokeStyle = plantCol;
            ctx.lineWidth = 1.3;
            for (let sv = sp.sMin + stepM * 0.5; sv < sp.sMax - 0.3; sv += stepM) {
              const wp = eng.planeToWorld(sv, 0, basis);
              const gz = eng.getPadGroundZ ? eng.getPadGroundZ(wp.x, wp.y) : padZMid;
              const base = this.secToScreen(sv, gz);
              ctx.beginPath();
              if (style === 'orchard') {
                const top = this.secToScreen(sv, gz + 1.8);
                ctx.moveTo(base.x, base.y);
                ctx.lineTo(top.x, top.y + 4);
                ctx.moveTo(top.x + 7, top.y);
                ctx.arc(top.x, top.y, 7, 0, Math.PI * 2);
              } else if (style === 'meadow') {
                ctx.moveTo(base.x, base.y);
                ctx.lineTo(base.x - 3, base.y - 9);
                ctx.moveTo(base.x, base.y);
                ctx.lineTo(base.x, base.y - 12);
                ctx.moveTo(base.x, base.y);
                ctx.lineTo(base.x + 3.5, base.y - 8);
              } else {
                // Terrace shrubs
                ctx.arc(base.x, base.y - 3, 5.5, Math.PI, 0);
                ctx.arc(base.x + 6, base.y - 2, 4, Math.PI, 0);
              }
              ctx.stroke();
            }
          }
        }

        // Draw solid retaining wall bars at cut boundary stations (respecting inward/center/outward sLeft..sRight)
        for (const ws of sl.wallStations) {
          const s0 = ws.sLeft !== undefined ? ws.sLeft : (ws.s - ws.thickness * 0.5);
          const s1 = ws.sRight !== undefined ? ws.sRight : (ws.s + ws.thickness * 0.5);
          const pTop = this.secToScreen(s0, ws.zHigh);
          const pBot = this.secToScreen(s1, ws.zLow);
          const ww = Math.max(4, pBot.x - pTop.x);
          const wh = Math.max(4, pBot.y - pTop.y);
          ctx.fillStyle = pal.padWall || (isDark ? '#787166' : '#6e685d');
          ctx.strokeStyle = isSel ? pal.ink : pal.groundLine;
          ctx.lineWidth = isSel ? 1.8 : 1.1;
          ctx.fillRect(pTop.x, pTop.y, ww, wh);
          ctx.strokeRect(pTop.x, pTop.y, ww, wh);
        }

        // Show Pad span & elevation dimension when Dims toggle is ON
        if (state.layers.rectDims && sl.spans.length > 0 && (isSel || this.cam.pxPerM >= 5.0)) {
          const sp0 = sl.spans[0];
          const spanM = Math.abs(sp0.sMax - sp0.sMin);
          if (spanM >= 1.2) {
            const pM = this.secToScreen((sp0.sMin + sp0.sMax) * 0.5, padZMid);
            ctx.font = '600 8.5px ui-monospace, monospace';
            const dTxt = `${spanM.toFixed(1)}m · Z${padZMid.toFixed(1)}`;
            const tw = ctx.measureText(dTxt).width + 6;
            ctx.fillStyle = pal.badgeBg;
            ctx.fillRect(pM.x - tw * 0.5, pM.y - 19, tw, 12);
            ctx.fillStyle = isSel ? pal.ink : pal.inkSoft;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(dTxt, pM.x, pM.y - 13);
          }
        }

        // Pad grip handle for direct Section vertical push/pull + horizontal edge stretch grips
        if (sl.spans.length > 0) {
          const sp0 = sl.spans[0];
          const midS = (sp0.sMin + sp0.sMax) * 0.5;
          const wpMid = eng.planeToWorld(midS, 0, basis);
          const padZ = eng.getPadGroundZ ? eng.getPadGroundZ(wpMid.x, wpMid.y) : eng.getGroundZ(wpMid.x, wpMid.y);
          const gp = this.secToScreen(midS, padZ);
          ctx.fillStyle = isSel ? pal.ink : pal.gripFill;
          ctx.strokeStyle = pal.ink;
          ctx.lineWidth = 1.3;
          ctx.fillRect(gp.x - 5, gp.y - 5, 10, 10);
          ctx.strokeRect(gp.x - 5, gp.y - 5, 10, 10);

          if (isSel) {
            const leftPt = this.secToScreen(sp0.sMin, padZMid);
            const rightPt = this.secToScreen(sp0.sMax, padZMid);
            for (const hSide of [
              { pt: leftPt, side: 'left' },
              { pt: rightPt, side: 'right' }
            ]) {
              ctx.fillStyle = '#c98a3b';
              ctx.strokeStyle = pal.ink;
              ctx.lineWidth = 1.4;
              ctx.fillRect(hSide.pt.x - 4.5, hSide.pt.y - 4.5, 9, 9);
              ctx.strokeRect(hSide.pt.x - 4.5, hSide.pt.y - 4.5, 9, 9);
              this.padEdgeHandles.push({
                mod,
                side: hSide.side,
                x: hSide.pt.x,
                y: hSide.pt.y,
                sMin: sp0.sMin,
                sMax: sp0.sMax
              });
            }
          }
        }
        ctx.restore();
      }
    }

    _drawCirculationSlices(ctx, state, plane, pal) {
      this.lastCircSlices = [];
      const list = state.circulations || [];
      if (list.length === 0) return;
      const eng = window.GROUNDWORK_ENGINE;
      const basis = eng.getPlaneBasis(plane);
      const siteTools = window.GROUNDWORK_SITE_TOOLS;
      const isDark = state.theme === 'dark';

      for (const circ of list) {
        const prof = siteTools.computeCirculationProfile(circ, state.volumes, state.useGross);
        const sl = siteTools.sliceCirculationWithPlane(circ, prof, plane, plane.projDepth || 18);
        if (!sl || !sl.topPts || sl.topPts.length < 2) continue;

        const sStart = eng.worldToPlane(prof.startPt.x, prof.startPt.y, basis).s;
        const sEnd = eng.worldToPlane(prof.endPt.x, prof.endPt.y, basis).s;
        const pStart = this.secToScreen(sStart, prof.zStart);
        const pEnd = this.secToScreen(sEnd, prof.zEnd);
        sl.sStart = sStart;
        sl.sEnd = sEnd;
        sl.startPtScreen = pStart;
        sl.endPtScreen = pEnd;
        this.lastCircSlices.push(sl);

        const isSel = !!(state.selectedItem && state.selectedItem.kind === 'circulation' && state.selectedItem.id === circ.id) ||
          !!(this.api.isItemMultiSelected && this.api.isItemMultiSelected('circulation', circ.id));
        const col = circ.kind === 'stair' ? (isDark ? '#8fa8b8' : '#4f6d82') : (isDark ? '#c9a66b' : '#8c6b32');
        const objOp = this._getObjOpacity(state);
        const isFullOpaque = objOp >= 0.995;
        ctx.save();
        if (sl.kind === 'projected') ctx.setLineDash([4, 3]);
        ctx.beginPath();
        sl.topPts.forEach((p, idx) => {
          const sp = this.secToScreen(p.s, p.z);
          if (idx === 0) ctx.moveTo(sp.x, sp.y);
          else ctx.lineTo(sp.x, sp.y);
        });
        for (let i = sl.bottomPts.length - 1; i >= 0; i--) {
          const sp = this.secToScreen(sl.bottomPts[i].s, sl.bottomPts[i].z);
          ctx.lineTo(sp.x, sp.y);
        }
        ctx.closePath();
        const cFillAlpha = isFullOpaque ? 1.0 : Math.min(0.95, objOp * 0.72);
        ctx.fillStyle = this._rgba(isDark ? '#86959e' : '#a8b2b8', cFillAlpha);
        ctx.strokeStyle = isSel ? pal.ink : col;
        ctx.lineWidth = isSel ? 2.0 : 1.4;
        ctx.fill();
        ctx.stroke();

        // Handrail line 1.0m above
        if (circ.railing !== false) {
          ctx.beginPath();
          sl.topPts.forEach((p, idx) => {
            const sp = this.secToScreen(p.s, p.z + 1.0);
            if (idx === 0) ctx.moveTo(sp.x, sp.y);
            else ctx.lineTo(sp.x, sp.y);
          });
          ctx.lineWidth = 1.0;
          ctx.stroke();
        }

        // Interactive Start / End Lift handles when selected in Section
        if (isSel) {
          ctx.setLineDash([]);
          for (const hInfo of [
            { pt: pStart, tag: 'S', fill: '#4f7d99' },
            { pt: pEnd, tag: 'E', fill: '#c98a3b' }
          ]) {
            ctx.fillStyle = pal.gripFill;
            ctx.strokeStyle = pal.ink;
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.arc(hInfo.pt.x, hInfo.pt.y, 5.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = hInfo.fill;
            ctx.font = '700 9px ui-monospace, monospace';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'bottom';
            ctx.fillText(hInfo.tag, hInfo.pt.x, hInfo.pt.y - 7);
          }
        }
        ctx.restore();
      }
    }

    _drawWaterSystemSlices(ctx, state, plane, basis, pal) {
      if (!(state.layers.waterSystem !== false || state.layers.rainwater || state.tool === 'water')) return;
      const eng = window.GROUNDWORK_ENGINE;
      const isDark = state.theme === 'dark';
      const rainCol = pal.rainStream || (isDark ? '#69b3e7' : '#2c76a8');

      this.lastWaterwayBoxes = [];
      this.lastWaterNodeBoxes = [];
      ctx.save();
      // 1. Waterways crossing the section plane
      for (const ww of (state.waterways || [])) {
        if (!ww.pts || ww.pts.length < 2) continue;
        const col = ww.kind === 'greywater' ? '#5c8c4e' : (ww.kind === 'pipe' ? '#6c5fa8' : rainCol);
        const isSelWw = !!(this.api.isItemMultiSelected && this.api.isItemMultiSelected('waterway', ww.id));
        const lp = ww.pts.map(p => eng.worldToPlane(p.x, p.y, basis));
        for (let i = 0; i < lp.length - 1; i++) {
          const a = lp[i], b = lp[i + 1];
          if ((a.depth >= 0 && b.depth < 0) || (b.depth >= 0 && a.depth < 0)) {
            const t = a.depth / (a.depth - b.depth);
            const sX = a.s + t * (b.s - a.s);
            const wp = eng.planeToWorld(sX, 0, basis);
            const gz = eng.getPadGroundZ ? eng.getPadGroundZ(wp.x, wp.y) : eng.getGroundZ(wp.x, wp.y);
            const hw = Math.max(0.4, (ww.width || 1.0) * 0.5);
            const zBot = gz - (ww.invertDepthM || 0.55);
            this.lastWaterwayBoxes.push({ ww, sMin: sX - hw, sMax: sX + hw, zMin: zBot, zMax: gz });
            if (ww.kind === 'pipe' || ww.kind === 'greywater') {
              const zInv = gz - (ww.invertDepthM || 0.55);
              const sp = this.secToScreen(sX, zInv);
              ctx.fillStyle = this._rgba(col, 0.35);
              ctx.strokeStyle = isSelWw ? pal.ink : col;
              ctx.lineWidth = isSelWw ? 2.2 : 1.6;
              ctx.beginPath();
              ctx.arc(sp.x, sp.y, 4.5, 0, Math.PI * 2);
              ctx.fill();
              ctx.stroke();
            } else {
              const hwS = Math.max(0.35, (ww.width || 1.0) * 0.5);
              const zBotS = gz - (ww.invertDepthM || 0.4);
              const pL = this.secToScreen(sX - hwS, gz);
              const pM = this.secToScreen(sX, zBotS);
              const pR = this.secToScreen(sX + hwS, gz);
              ctx.strokeStyle = isSelWw ? pal.ink : col;
              ctx.fillStyle = this._rgba(col, 0.25);
              ctx.lineWidth = isSelWw ? 2.2 : 1.6;
              ctx.beginPath();
              ctx.moveTo(pL.x, pL.y);
              ctx.lineTo(pM.x, pM.y);
              ctx.lineTo(pR.x, pR.y);
              ctx.closePath();
              ctx.fill();
              ctx.stroke();
            }
            const spLbl = this.secToScreen(sX, gz + 0.6);
            ctx.font = '600 8.5px ui-monospace, monospace';
            ctx.fillStyle = col;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'bottom';
            ctx.fillText(ww.name || ww.kind, spLbl.x, spLbl.y);
          }
        }
      }

      // 2. Water nodes projected within ±12m of the section plane
      for (const wn of (state.waterNodes || [])) {
        const lp = eng.worldToPlane(wn.x, wn.y, basis);
        if (Math.abs(lp.depth) > 12) continue;
        const gz = wn.z || (eng.getPadGroundZ ? eng.getPadGroundZ(wn.x, wn.y) : eng.getGroundZ(wn.x, wn.y));
        const col = wn.kind === 'reed-bed' ? '#5c8c4e' : (wn.kind === 'first-flush' ? '#c78c32' : rainCol);
        const isSelWn = !!(this.api.isItemMultiSelected && this.api.isItemMultiSelected('waternode', wn.id));
        const nodeR = wn.kind === 'cistern' ? Math.max(1.2, Math.min(3.0, Math.sqrt((wn.capacityM3 || 30) / 8))) : Math.max(1.0, Math.sqrt(wn.areaM2 || 10) * 0.4);
        this.lastWaterNodeBoxes.push({ wn, sMin: lp.s - nodeR, sMax: lp.s + nodeR, zMin: gz - 1.6, zMax: gz + 0.5 });
        ctx.globalAlpha = Math.abs(lp.depth) <= 1.5 ? 0.92 : 0.48;
        if (wn.kind === 'cistern') {
          const r = nodeR;
          const p1 = this.secToScreen(lp.s - r, gz + 0.4);
          const p2 = this.secToScreen(lp.s + r, gz - 1.6);
          ctx.fillStyle = this._rgba(col, 0.30);
          ctx.strokeStyle = isSelWn ? pal.ink : col;
          ctx.lineWidth = isSelWn ? 2.2 : 1.4;
          ctx.fillRect(p1.x, p1.y, p2.x - p1.x, p2.y - p1.y);
          ctx.strokeRect(p1.x, p1.y, p2.x - p1.x, p2.y - p1.y);
        } else if (wn.kind === 'reed-bed') {
          const hw = Math.max(1.2, Math.min(3.5, Math.sqrt(wn.areaM2 || 15) * 0.5));
          const p1 = this.secToScreen(lp.s - hw, gz + 0.35);
          const p2 = this.secToScreen(lp.s + hw, gz - 0.35);
          ctx.fillStyle = this._rgba('#5c8c4e', 0.35);
          ctx.strokeStyle = isSelWn ? pal.ink : '#5c8c4e';
          ctx.lineWidth = isSelWn ? 2.2 : 1.4;
          ctx.fillRect(p1.x, p1.y, p2.x - p1.x, p2.y - p1.y);
          ctx.strokeRect(p1.x, p1.y, p2.x - p1.x, p2.y - p1.y);
        } else {
          const sp = this.secToScreen(lp.s, gz + 0.3);
          ctx.fillStyle = col;
          ctx.strokeStyle = isSelWn ? pal.ink : col;
          ctx.lineWidth = isSelWn ? 2.0 : 1.2;
          ctx.beginPath();
          ctx.arc(sp.x, sp.y, 4, 0, Math.PI * 2);
          ctx.fill();
          if (isSelWn) ctx.stroke();
        }
        const lbl = this.secToScreen(lp.s, gz + 0.8);
        ctx.font = '600 8.5px ui-monospace, monospace';
        ctx.fillStyle = col;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillText(`${wn.name}${wn.kind === 'cistern' ? ` ${wn.capacityM3}m³` : ''}`, lbl.x, lbl.y);
      }
      ctx.restore();
    }

    _hitTestPadEdgeHandle(px, py) {
      for (const h of (this.padEdgeHandles || [])) {
        if (Math.abs(px - h.x) <= 9 && Math.abs(py - h.y) <= 9) return h;
      }
      return null;
    }

    _hitTestPlacedTree(px, py) {
      for (let i = (this.lastTreeBoxes || []).length - 1; i >= 0; i--) {
        const tb = this.lastTreeBoxes[i];
        if (Math.hypot(px - tb.pCenter.x, py - tb.pCenter.y) <= Math.max(14, tb.pxRadius + 4)) {
          return tb;
        }
      }
      return null;
    }

    _drawPlacedTreeSlices(ctx, state, plane, basis, pal) {
      this.lastTreeBoxes = [];
      const trees = state.placedTrees || [];
      if (trees.length === 0) return;
      const eng = window.GROUNDWORK_ENGINE;
      const projDepth = plane.projDepth || 18;
      const objOp = this._getObjOpacity(state);
      const isFullOpaque = objOp >= 0.995;

      ctx.save();
      for (const tree of trees) {
        const lp = eng.worldToPlane(tree.x, tree.y, basis);
        if (Math.abs(lp.depth) > projDepth) continue;
        const zBase = Number.isFinite(Number(tree.zBase))
          ? Number(tree.zBase)
          : (Number.isFinite(Number(tree.z))
            ? Number(tree.z)
            : (eng.getSupportSurfaceZ ? eng.getSupportSurfaceZ(tree.x, tree.y) : eng.getGroundZ(tree.x, tree.y)));
        const h = Math.max(1.5, Number(tree.height) || 8.5);
        const r = Math.max(0.5, Number(tree.radius) || 3.4);
        const zTop = zBase + h;
        const pBase = this.secToScreen(lp.s, zBase);
        const pTrunkTop = this.secToScreen(lp.s, zBase + h * 0.42);
        const pCrownCenter = this.secToScreen(lp.s, zBase + h * 0.68);
        const rxPx = Math.max(7, r * this.cam.pxPerM);
        const ryPx = Math.max(8, h * 0.34 * this.cam.pxPerM);

        this.lastTreeBoxes.push({
          tree,
          sMin: lp.s - r,
          sMax: lp.s + r,
          zMin: zBase,
          zMax: zTop,
          pCenter: pCrownCenter,
          pxRadius: Math.max(rxPx, ryPx)
        });

        const isSel = !!(state.selectedItem && state.selectedItem.kind === 'tree' && state.selectedItem.id === tree.id) ||
          !!(this.api.isItemMultiSelected && this.api.isItemMultiSelected('tree', tree.id));
        const col = tree.color || '#4a7a42';
        ctx.globalAlpha = Math.abs(lp.depth) <= 2.2 ? (isFullOpaque ? 1.0 : Math.max(0.45, objOp)) : (isFullOpaque ? 0.72 : 0.38);

        // Trunk
        ctx.strokeStyle = isSel ? pal.ink : (state.theme === 'dark' ? '#a68b6b' : '#6e563b');
        ctx.lineWidth = Math.max(1.5, r * 0.25 * this.cam.pxPerM * 0.35);
        ctx.beginPath();
        ctx.moveTo(pBase.x, pBase.y);
        ctx.lineTo(pTrunkTop.x, pTrunkTop.y);
        ctx.stroke();

        // Canopy silhouette by kind
        ctx.fillStyle = this._rgba(col, isFullOpaque ? 1.0 : Math.max(0.28, objOp * 0.72));
        ctx.strokeStyle = isSel ? pal.ink : col;
        ctx.lineWidth = isSel ? 2.0 : 1.3;
        ctx.beginPath();
        if (tree.kind === 'conifer') {
          const pApex = this.secToScreen(lp.s, zTop);
          const pLeft = this.secToScreen(lp.s - r, zBase + h * 0.26);
          const pRight = this.secToScreen(lp.s + r, zBase + h * 0.26);
          ctx.moveTo(pApex.x, pApex.y);
          ctx.lineTo(pRight.x, pRight.y);
          ctx.lineTo(pLeft.x, pLeft.y);
          ctx.closePath();
        } else if (tree.kind === 'palm') {
          const pTop = this.secToScreen(lp.s, zBase + h * 0.88);
          for (let a = 0; a < 5; a++) {
            const ang = -Math.PI + (a / 4) * Math.PI;
            ctx.moveTo(pTop.x, pTop.y);
            ctx.quadraticCurveTo(
              pTop.x + Math.cos(ang) * rxPx * 0.7,
              pTop.y - ryPx * 0.6,
              pTop.x + Math.cos(ang) * rxPx * 1.15,
              pTop.y + Math.abs(Math.sin(ang)) * ryPx * 0.45
            );
          }
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(pTop.x, pTop.y, Math.max(3.5, rxPx * 0.22), 0, Math.PI * 2);
        } else {
          ctx.ellipse(pCrownCenter.x, pCrownCenter.y, rxPx, ryPx, 0, 0, Math.PI * 2);
        }
        ctx.fill();
        ctx.stroke();
      }
      ctx.restore();
    }

    _hitTestSlabSlice(sec) {
      const tolZ = Math.max(0.65, 10 / Math.max(1, this.cam.pxPerM));
      for (const sls of (this.lastSlabSlices || [])) {
        for (const sp of sls.spans) {
          if (sec.s >= sp.sMin - 0.4 && sec.s <= sp.sMax + 0.4 && sec.z >= sls.zBot - tolZ && sec.z <= sls.zTop + tolZ) {
            return sls;
          }
        }
      }
      return null;
    }

    _hitTestCanopySlice(sec) {
      const tolZ = Math.max(0.65, 10 / Math.max(1, this.cam.pxPerM));
      for (const cns of (this.lastCanopySlices || [])) {
        for (const sp of cns.spans) {
          if (sec.s >= sp.sMin - 0.4 && sec.s <= sp.sMax + 0.4 && sec.z >= cns.zEave - tolZ && sec.z <= cns.zPeak + tolZ) {
            return cns;
          }
        }
      }
      return null;
    }

    _drawSlabSlices(ctx, state, plane, basis, pal) {
      this.lastSlabSlices = [];
      if (state.layers.slabs === false) return;
      const list = state.slabs || [];
      if (!list.length) return;
      const eng = window.GROUNDWORK_ENGINE;
      const siteTools = window.GROUNDWORK_SITE_TOOLS;
      const isDark = state.theme === 'dark';
      const objOp = this._getObjOpacity(state);
      const isFullOpaque = objOp >= 0.995;

      ctx.save();
      for (const slab of list) {
        const sl = siteTools.sliceSlabWithPlane ? siteTools.sliceSlabWithPlane(slab, plane, plane.projDepth || 18) : null;
        if (!sl) continue;
        this.lastSlabSlices.push(sl);
        const isSel = !!(state.selectedItem && state.selectedItem.kind === 'slab' && state.selectedItem.id === slab.id) ||
          !!(this.api.isItemMultiSelected && this.api.isItemMultiSelected('slab', slab.id));
        const fillCol = slab.color || '#c4bcb0';
        const alpha = sl.kind === 'projected' ? (isFullOpaque ? 0.55 : 0.25) : (isFullOpaque ? 1.0 : Math.min(0.95, objOp * 0.85));

        for (const sp of sl.spans) {
          const pTL = this.secToScreen(sp.sMin, sl.zTop);
          const pBR = this.secToScreen(sp.sMax, sl.zBot);
          const rw = Math.max(4, pBR.x - pTL.x);
          const rh = Math.max(4, pBR.y - pTL.y);

          // Structural support columns / core beneath slab
          ctx.fillStyle = isDark ? '#706a60' : '#7b7468';
          if (slab.supportMode === 'columns') {
            const spanS = Math.max(0.5, sp.sMax - sp.sMin);
            const nC = Math.max(2, Math.round(spanS / 4.2) + 1);
            for (let i = 0; i < nC; i++) {
              const sv = sp.sMin + 0.35 + Math.max(0, spanS - 0.7) * (nC > 1 ? i / (nC - 1) : 0.5);
              const wp = eng.planeToWorld(sv, 0, basis);
              const gz = eng.getPadGroundZ ? eng.getPadGroundZ(wp.x, wp.y) : eng.getGroundZ(wp.x, wp.y);
              if (sl.zBot - gz > 0.15) {
                const ptA = this.secToScreen(sv, sl.zBot);
                const ptB = this.secToScreen(sv, gz);
                const cw = Math.max(3.5, 0.32 * this.cam.pxPerM);
                ctx.fillRect(ptA.x - cw * 0.5, ptA.y, cw, Math.max(2, ptB.y - ptA.y));
              }
            }
          } else {
            const midS = (sp.sMin + sp.sMax) * 0.5;
            const wp = eng.planeToWorld(midS, 0, basis);
            const gz = eng.getPadGroundZ ? eng.getPadGroundZ(wp.x, wp.y) : eng.getGroundZ(wp.x, wp.y);
            if (sl.zBot - gz > 0.15) {
              const coreHalfS = Math.max(0.4, (sp.sMax - sp.sMin) * (slab.supportMode === 'wall-core' ? 0.25 : 0.16));
              const cL = this.secToScreen(midS - coreHalfS, sl.zBot);
              const cR = this.secToScreen(midS + coreHalfS, gz);
              ctx.fillRect(cL.x, cL.y, Math.max(6, cR.x - cL.x), Math.max(3, cR.y - cL.y));
            }
          }

          // Slab deck plate
          if (sl.kind === 'projected') ctx.setLineDash([4, 3]);
          ctx.fillStyle = this._rgba(fillCol, alpha);
          ctx.strokeStyle = isSel ? pal.ink : (isDark ? '#b5ada0' : '#4a453c');
          ctx.lineWidth = isSel ? 2.1 : 1.4;
          ctx.fillRect(pTL.x, pTL.y, rw, rh);
          ctx.strokeRect(pTL.x, pTL.y, rw, rh);
          ctx.setLineDash([]);

          // Guardrail 1.05m above deck
          if (slab.railing !== false) {
            const pRL = this.secToScreen(sp.sMin, sl.zTop + 1.05);
            const pRR = this.secToScreen(sp.sMax, sl.zTop + 1.05);
            ctx.strokeStyle = isSel ? pal.ink : (isDark ? '#9e978b' : '#635d52');
            ctx.lineWidth = 1.0;
            ctx.beginPath();
            ctx.moveTo(pTL.x, pTL.y); ctx.lineTo(pRL.x, pRL.y);
            ctx.lineTo(pRR.x, pRR.y); ctx.lineTo(pBR.x, pTL.y);
            ctx.stroke();
          }

          // Vertical push/pull grip
          const midX = (pTL.x + pBR.x) * 0.5;
          if (state.layers.rectDims && (isSel || this.cam.pxPerM >= 5.0)) {
            const spLen = Math.abs(sp.sMax - sp.sMin);
            if (spLen >= 1.2) {
              ctx.font = '600 8.5px ui-monospace, monospace';
              const dTxt = `${spLen.toFixed(1)}m · t${(slab.thickness || 0.35).toFixed(2)}m`;
              const tw = ctx.measureText(dTxt).width + 6;
              ctx.fillStyle = pal.badgeBg;
              ctx.fillRect(midX - tw * 0.5, pTL.y - 19, tw, 12);
              ctx.fillStyle = isSel ? pal.ink : pal.inkSoft;
              ctx.textAlign = 'center';
              ctx.textBaseline = 'middle';
              ctx.fillText(dTxt, midX, pTL.y - 13);
            }
          }
          ctx.fillStyle = isSel ? pal.ink : pal.gripFill;
          ctx.strokeStyle = pal.ink;
          ctx.lineWidth = 1.2;
          ctx.fillRect(midX - 4.5, pTL.y - 4.5, 9, 9);
          ctx.strokeRect(midX - 4.5, pTL.y - 4.5, 9, 9);
        }
      }
      ctx.restore();
    }

    _drawCanopySlices(ctx, state, plane, basis, pal) {
      this.lastCanopySlices = [];
      if (state.layers.canopies === false) return;
      const list = state.canopies || [];
      if (!list.length) return;
      const eng = window.GROUNDWORK_ENGINE;
      const siteTools = window.GROUNDWORK_SITE_TOOLS;
      const isDark = state.theme === 'dark';

      ctx.save();
      for (const cn of list) {
        const sl = siteTools.sliceCanopyWithPlane ? siteTools.sliceCanopyWithPlane(cn, plane, plane.projDepth || 18) : null;
        if (!sl) continue;
        this.lastCanopySlices.push(sl);
        const isSel = !!(state.selectedItem && state.selectedItem.kind === 'canopy' && state.selectedItem.id === cn.id) ||
          !!(this.api.isItemMultiSelected && this.api.isItemMultiSelected('canopy', cn.id));
        const col = cn.color || '#9b8266';

        for (const sp of sl.spans) {
          const wL = eng.planeToWorld(sp.sMin, 0, basis);
          const wR = eng.planeToWorld(sp.sMax, 0, basis);
          const wM = eng.planeToWorld((sp.sMin + sp.sMax) * 0.5, 0, basis);
          const zL = sl.zEave + (siteTools.getCanopyRiseAtWorld ? siteTools.getCanopyRiseAtWorld(cn, wL.x, wL.y, sl.info) : 0);
          const zR = sl.zEave + (siteTools.getCanopyRiseAtWorld ? siteTools.getCanopyRiseAtWorld(cn, wR.x, wR.y, sl.info) : 0);
          const zM = sl.zEave + (siteTools.getCanopyRiseAtWorld ? siteTools.getCanopyRiseAtWorld(cn, wM.x, wM.y, sl.info) : sl.rise);
          const pL = this.secToScreen(sp.sMin, zL);
          const pR = this.secToScreen(sp.sMax, zR);
          const pMid = this.secToScreen((sp.sMin + sp.sMax) * 0.5, zM);

          // Slender support posts dropping to live terrain / pad / slab
          if (cn.hasPosts !== false) {
            ctx.strokeStyle = isSel ? pal.ink : (isDark ? '#9e9588' : '#5c5246');
            ctx.lineWidth = 1.6;
            for (const endPair of [{ s: sp.sMin, topZ: zL }, { s: sp.sMax, topZ: zR }]) {
              const wp = eng.planeToWorld(endPair.s, 0, basis);
              const supZ = eng.getSupportSurfaceZ
                ? eng.getSupportSurfaceZ(wp.x, wp.y, { maxZ: endPair.topZ - 0.5 })
                : eng.getGroundZ(wp.x, wp.y);
              if (endPair.topZ - supZ > 0.3) {
                const ptT = this.secToScreen(endPair.s, endPair.topZ);
                const ptB = this.secToScreen(endPair.s, supZ);
                ctx.beginPath();
                ctx.moveTo(ptT.x, ptT.y);
                ctx.lineTo(ptB.x, ptB.y);
                ctx.stroke();
              }
            }
          }

          // Roof line (solid / dashed louvre / pergola)
          if (sl.kind === 'projected') ctx.setLineDash([4, 3]);
          else if (cn.style === 'louvre') ctx.setLineDash([6, 3]);
          else if (cn.style === 'pergola') ctx.setLineDash([3, 4]);
          ctx.strokeStyle = isSel ? pal.ink : col;
          ctx.lineWidth = isSel ? 3.4 : 2.8;
          ctx.beginPath();
          if (cn.roofType === 'gable') {
            ctx.moveTo(pL.x, pL.y);
            ctx.lineTo(pMid.x, pMid.y);
            ctx.lineTo(pR.x, pR.y);
          } else {
            ctx.moveTo(pL.x, pL.y);
            ctx.lineTo(pR.x, pR.y);
          }
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }
      ctx.restore();
    }

    _getRefImageElement(im) {
      if (!im || !im.src) return null;
      let el = this._refImgCache.get(im.id);
      if (!el || el._gwSrc !== im.src) {
        el = new Image();
        el._gwSrc = im.src;
        el._gwReady = false;
        el.onload = () => { el._gwReady = true; this.render(); };
        el.src = im.src;
        this._refImgCache.set(im.id, el);
      }
      return el._gwReady ? el : null;
    }

    _hitTestRefImageHandles(sx, sy) {
      const state = this.api.getState();
      const plane = this.api.getActivePlane();
      if (state.refImagesVisible === false) return null;
      for (const b of (this._refImgLockBtns || [])) {
        if (sx >= b.x && sx <= b.x + b.w && sy >= b.y && sy <= b.y + b.h) {
          const imHit = (state.refImages || []).find(x => x.id === b.id);
          if (imHit) return { img: imHit, kind: 'lock' };
        }
      }
      const selImgId = (state.selectedItem && state.selectedItem.kind === 'refimage')
        ? state.selectedItem.id
        : (state.refImageCropMode ? state.selectedRefImageId : null);
      if (!selImgId) return null;
      const im = (state.refImages || []).find(x =>
        x.id === selImgId && x.view === 'section' && x.visible && !x.locked &&
        (!x.planeId || !plane || x.planeId === plane.id)
      );
      if (!im) return null;
      const hw = im.widthM * 0.5, hh = im.heightM * 0.5;
      const isCrop = !!state.refImageCropMode;
      const defs = isCrop
        ? [
            [-hw, -hh, 'crop-sw'], [hw, -hh, 'crop-se'], [hw, hh, 'crop-ne'], [-hw, hh, 'crop-nw'],
            [0, hh, 'crop-n'], [0, -hh, 'crop-s'], [-hw, 0, 'crop-w'], [hw, 0, 'crop-e']
          ]
        : [[-hw, -hh, 'corner'], [hw, -hh, 'corner'], [hw, hh, 'corner'], [-hw, hh, 'corner']];
      for (const [ds, dz, kind] of defs) {
        const sp = this.secToScreen(im.s + ds, im.z + dz);
        if (Math.hypot(sx - sp.x, sy - sp.y) <= 10) return { img: im, kind };
      }
      return null;
    }

    _hitTestRefImageBody(s, z) {
      const state = this.api.getState();
      const plane = this.api.getActivePlane();
      if (state.refImagesVisible === false) return null;
      const list = (state.refImages || []).filter(x =>
        x.view === 'section' && x.visible && !x.locked &&
        (!x.planeId || !plane || x.planeId === plane.id)
      );
      for (let i = list.length - 1; i >= 0; i--) {
        const im = list[i];
        if (Math.abs(s - im.s) <= im.widthM * 0.5 && Math.abs(z - im.z) <= im.heightM * 0.5) return im;
      }
      return null;
    }

    _drawRefImages(ctx, state, plane, frontLayer, pal) {
      if (state.refImagesVisible === false) return;
      const list = (state.refImages || []).filter(im =>
        im.view === 'section' && im.visible && !!im.front === !!frontLayer &&
        (!im.planeId || !plane || im.planeId === plane.id)
      ).sort((a, b) => (Number(a.zOrder) || 0) - (Number(b.zOrder) || 0));
      if (!list.length) return;
      for (const im of list) {
        const el = this._getRefImageElement(im);
        const center = this.secToScreen(im.s, im.z);
        const pw = im.widthM * this.cam.pxPerM;
        const ph = im.heightM * this.cam.pxPerM;
        const isActivelySelected = !!(state.selectedItem && state.selectedItem.kind === 'refimage' && state.selectedItem.id === im.id);
        const isCrop = !im.locked && !!state.refImageCropMode && (isActivelySelected || state.selectedRefImageId === im.id);
        const showBox = !im.locked && (isActivelySelected || isCrop);
        const cL = Number.isFinite(im.cropL) ? im.cropL : 0;
        const cT = Number.isFinite(im.cropT) ? im.cropT : 0;
        const cR = Number.isFinite(im.cropR) ? im.cropR : 1;
        const cB = Number.isFinite(im.cropB) ? im.cropB : 1;
        const spanU = Math.max(0.04, cR - cL);
        const spanV = Math.max(0.04, cB - cT);
        const imgAlpha = Number.isFinite(Number(im.opacity)) ? Math.max(0, Math.min(1, Number(im.opacity))) : 0.72;
        ctx.save();
        if (isCrop && el) {
          const fullW = pw / spanU;
          const fullH = ph / spanV;
          const fullL = center.x - pw * 0.5 - cL * fullW;
          const fullT = center.y - ph * 0.5 - cT * fullH;
          ctx.globalAlpha = Math.max(0.12, imgAlpha * 0.28);
          ctx.drawImage(el, fullL, fullT, fullW, fullH);
        }
        ctx.globalAlpha = imgAlpha;
        if (el) {
          const natW = el.naturalWidth || im.naturalW || 1000;
          const natH = el.naturalHeight || im.naturalH || 700;
          ctx.drawImage(el, cL * natW, cT * natH, spanU * natW, spanV * natH, center.x - pw * 0.5, center.y - ph * 0.5, pw, ph);
        } else {
          ctx.fillStyle = 'rgba(130, 125, 115, 0.2)';
          ctx.fillRect(center.x - pw * 0.5, center.y - ph * 0.5, pw, ph);
        }
        ctx.globalAlpha = 1;
        if (showBox) {
          const boxCol = isCrop ? '#d97706' : '#2f6f9e';
          ctx.strokeStyle = boxCol;
          ctx.lineWidth = isCrop ? 2.0 : 1.6;
          ctx.setLineDash(isCrop ? [] : [5, 3]);
          ctx.strokeRect(center.x - pw * 0.5, center.y - ph * 0.5, pw, ph);
          ctx.setLineDash([]);
          const hs = isCrop
            ? [
                [center.x - pw * 0.5, center.y - ph * 0.5], [center.x + pw * 0.5, center.y - ph * 0.5],
                [center.x + pw * 0.5, center.y + ph * 0.5], [center.x - pw * 0.5, center.y + ph * 0.5],
                [center.x, center.y - ph * 0.5], [center.x, center.y + ph * 0.5],
                [center.x - pw * 0.5, center.y], [center.x + pw * 0.5, center.y]
              ]
            : [
                [center.x - pw * 0.5, center.y - ph * 0.5], [center.x + pw * 0.5, center.y - ph * 0.5],
                [center.x + pw * 0.5, center.y + ph * 0.5], [center.x - pw * 0.5, center.y + ph * 0.5]
              ];
          for (const [cxp, cyp] of hs) {
            ctx.fillStyle = '#ffffff';
            ctx.strokeStyle = boxCol;
            ctx.lineWidth = 1.6;
            ctx.fillRect(cxp - 4.5, cyp - 4.5, 9, 9);
            ctx.strokeRect(cxp - 4.5, cyp - 4.5, 9, 9);
          }
          ctx.font = '600 9.5px ui-monospace, monospace';
          const isCropped = cL > 0.005 || cT > 0.005 || cR < 0.995 || cB < 0.995;
          const tag = `${im.name} · ${im.widthM.toFixed(1)}×${im.heightM.toFixed(1)}m${isCrop ? ' [CROPPING]' : (isCropped ? ' [CROPPED]' : '')}`;
          const tw = ctx.measureText(tag).width + 10;
          ctx.fillStyle = pal.badgeBg;
          ctx.fillRect(center.x - tw * 0.5, center.y + ph * 0.5 + 4, tw, 15);
          ctx.fillStyle = boxCol;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(tag, center.x, center.y + ph * 0.5 + 11.5);
        }
        ctx.restore();

        if (showBox || im.locked) {
          const bw = im.locked ? 54 : 40;
          const bh = 16;
          const bx = center.x + pw * 0.5 - bw * 0.5 - 4;
          const by = center.y - ph * 0.5 + bh * 0.5 + 4;
          const rx = bx - bw * 0.5;
          const ry = by - bh * 0.5;
          if (!this._refImgLockBtns) this._refImgLockBtns = [];
          this._refImgLockBtns.push({ id: im.id, x: rx, y: ry, w: bw, h: bh });
          ctx.save();
          ctx.fillStyle = im.locked ? '#b45309' : pal.badgeBg;
          ctx.strokeStyle = im.locked ? '#f59e0b' : '#2f6f9e';
          ctx.lineWidth = 1.2;
          ctx.fillRect(rx, ry, bw, bh);
          ctx.strokeRect(rx, ry, bw, bh);
          ctx.font = '700 9px ui-monospace, monospace';
          ctx.fillStyle = im.locked ? '#ffffff' : '#2f6f9e';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(im.locked ? 'Unlock' : 'Lock', bx, by);
          ctx.restore();
        }
      }
    }

    _drawImgCalibrateOverlay(ctx, pal) {
      if (!this.imgCalibrate || !this.imgCalibrate.p1 || !this.imgCalibrate.p2) return;
      const s1 = this.secToScreen(this.imgCalibrate.p1.s, this.imgCalibrate.p1.z);
      const s2 = this.secToScreen(this.imgCalibrate.p2.s, this.imgCalibrate.p2.z);
      const dist = Math.hypot(this.imgCalibrate.p2.s - this.imgCalibrate.p1.s, this.imgCalibrate.p2.z - this.imgCalibrate.p1.z);
      ctx.save();
      ctx.strokeStyle = '#d9534f';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      ctx.moveTo(s1.x, s1.y);
      ctx.lineTo(s2.x, s2.y);
      ctx.stroke();
      ctx.setLineDash([]);
      for (const sp of [s1, s2]) {
        ctx.fillStyle = '#d9534f';
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
      const lbl = `2-Pt Scale: ${dist.toFixed(2)} m (click 2nd pt)`;
      ctx.font = '700 10px ui-monospace, monospace';
      const tw = ctx.measureText(lbl).width + 12;
      const mx = (s1.x + s2.x) * 0.5, my = (s1.y + s2.y) * 0.5 - 12;
      ctx.fillStyle = pal.badgeBg;
      ctx.strokeStyle = '#d9534f';
      ctx.fillRect(mx - tw * 0.5, my - 8, tw, 16);
      ctx.strokeRect(mx - tw * 0.5, my - 8, tw, 16);
      ctx.fillStyle = '#d9534f';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(lbl, mx, my);
      ctx.restore();
    }

    _esc(str) {
      return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }
  }

  window.GroundworkSectionView = SectionView;
})();
