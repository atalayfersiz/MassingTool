/* Plan Viewport: Interactive True-Scale Bubble Diagram, Keyword Bridges, Grouping, Clipping Plane & Dimensions */
(function () {
  class PlanView {
    constructor(canvas, api) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.api = api;

      const sb = window.GROUNDWORK_SITE.meta.siteBounds;
      this.cam = {
        cx: (sb.minX + sb.maxX) * 0.5,
        cy: (sb.minY + sb.maxY) * 0.5,
        pxPerM: 4.6
      };

      this.hoverId = null;
      this.hoverItem = null;
      this.dragState = null;
      this.dimDraft = null;
      this.lineDraft = null;
      this.penDraft = null;
      this.selectedAnchor = null;
      this.hoverPenHint = null;
      this.dimHitBoxes = [];
      this.sectionTextBoxes = [];
      this.annHitBoxes = [];
      this._refImgLockBtns = [];
      this.marquee = null;
      this.spaceHeld = false;
      this.cursorWorld = null;
      this.snapGuides = [];
      this.polyDraft = [];
      this.waterDraft = [];
      this.secPolyDraft = [];
      this._secVertHandles = [];
      this._secOffsetHandles = [];
      this._secJogHandles = [];
      this.northArrowBox = null;
      this._groupRotHandle = null;
      this._touchNav = null;
      this._wheelSession = { mode: null, lastTs: 0 };
      this._refImgCache = new Map();
      this.imgCalibrate = null;
      this._exportSize = null;
      this._exportLightPaper = false;
      this._googleEarthImg = null;
      this._googleEarthReady = false;
      if (window.GROUNDWORK_GOOGLE_EARTH && window.GROUNDWORK_GOOGLE_EARTH.src) {
        const geImg = new Image();
        geImg.onload = () => {
          this._googleEarthReady = true;
          this.render();
        };
        geImg.src = window.GROUNDWORK_GOOGLE_EARTH.src;
        this._googleEarthImg = geImg;
      }

      this._bindEvents();
    }

    _planRotRad() {
      const st = this.api.getState ? this.api.getState() : null;
      return ((st && st.planRotationDeg) || 0) * Math.PI / 180;
    }

    fitSite() {
      const sb = window.GROUNDWORK_SITE.meta.siteBounds;
      const w = this.canvas.clientWidth || 800;
      const h = this.canvas.clientHeight || 600;
      const siteW = Math.max(40, sb.maxX - sb.minX + 36);
      const siteH = Math.max(40, sb.maxY - sb.minY + 36);
      this.cam.cx = (sb.minX + sb.maxX) * 0.5;
      this.cam.cy = (sb.minY + sb.maxY) * 0.5;
      this.cam.pxPerM = Math.max(1.5, Math.min(20, Math.min(w / siteW, h / siteH)));
      this.render();
    }

    _getViewSize() {
      if (this._exportSize) return { w: this._exportSize.w, h: this._exportSize.h };
      return { w: this.canvas.clientWidth || 1, h: this.canvas.clientHeight || 1 };
    }

    worldToScreen(wx, wy) {
      const { w, h } = this._getViewSize();
      const r = this._planRotRad();
      const dx = wx - this.cam.cx;
      const dy = wy - this.cam.cy;
      if (Math.abs(r) < 1e-6) {
        return {
          x: w * 0.5 + dx * this.cam.pxPerM,
          y: h * 0.5 - dy * this.cam.pxPerM
        };
      }
      const c = Math.cos(r), s = Math.sin(r);
      const rx = dx * c - dy * s;
      const ry = dx * s + dy * c;
      return {
        x: w * 0.5 + rx * this.cam.pxPerM,
        y: h * 0.5 - ry * this.cam.pxPerM
      };
    }

    screenToWorld(sx, sy) {
      const { w, h } = this._getViewSize();
      const rx = (sx - w * 0.5) / this.cam.pxPerM;
      const ry = -(sy - h * 0.5) / this.cam.pxPerM;
      const r = this._planRotRad();
      if (Math.abs(r) < 1e-6) {
        return { x: this.cam.cx + rx, y: this.cam.cy + ry };
      }
      const c = Math.cos(r), s = Math.sin(r);
      return {
        x: this.cam.cx + rx * c + ry * s,
        y: this.cam.cy - rx * s + ry * c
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
        const st = this.api.getState();
        if (e.key === 'Enter' && (st.tool === 'terrain' || st.tool === 'slab' || st.tool === 'canopy') && st.terrainDrawShape === 'poly' && this.polyDraft.length >= 3) {
          this._commitPolyTerrainMod();
        }
        if (e.key === 'Enter' && st.tool === 'water' && st.waterDrawMode !== 'node' && this.waterDraft.length >= 2) {
          this._commitWaterwayDraft();
        }
        if (e.key === 'Enter' && st.tool === 'section' && st.sectionDrawMode === 'aligned' && this.secPolyDraft.length >= 3) {
          this._commitAlignedSectionDraft();
        }
        if ((e.key === 'Backspace' || e.key === 'Delete') && st.tool === 'section' && this.secPolyDraft.length > 0 && !['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) {
          e.preventDefault();
          this.secPolyDraft.pop();
          this.render();
        }
        if (e.key === 'Escape' && this.secPolyDraft.length > 0) {
          this.secPolyDraft = [];
          this.render();
        }
        if ((e.key === 'Backspace' || e.key === 'Delete') && this.penDraft && this.penDraft.anchors.length > 0 && !['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) {
          e.preventDefault();
          this.penDraft.anchors.pop();
          if (this.penDraft.anchors.length === 0) this.penDraft = null;
          this.render();
        }
        if ((e.key === 'Enter' || e.key === 'Escape') && this.penDraft) {
          if (e.key === 'Enter' && this.penDraft.anchors.length >= 2) {
            this._commitPenDraft(false);
          } else if (e.key === 'Escape' && this.penDraft.anchors.length >= 2) {
            this._commitPenDraft(false);
          } else {
            this.penDraft = null;
            this.render();
          }
        }
      });
      window.addEventListener('keyup', (e) => {
        if (e.code === 'Space') this.spaceHeld = false;
      });

      this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());

      // Touchpad-safe wheel with gesture session lock: prevents simultaneous zoom-out while panning with touchpad
      this.canvas.addEventListener('wheel', (e) => {
        e.preventDefault();
        const st = this.api.getState();
        const imode = (st && st.inputMode) || 'auto';
        const gesture = this._classifyWheelGesture(e, imode);
        if (gesture === 'pan') {
          const drx = -e.deltaX / this.cam.pxPerM;
          const dry = e.deltaY / this.cam.pxPerM;
          const r = this._planRotRad();
          const c = Math.cos(r), s = Math.sin(r);
          this.cam.cx -= (drx * c + dry * s);
          this.cam.cy -= (-drx * s + dry * c);
          this.render();
          return;
        }
        const pos = this._getPointerPos(e);
        const before = this.screenToWorld(pos.x, pos.y);
        const factor = gesture === 'pinch'
          ? Math.max(0.75, Math.min(1.35, Math.exp(-Math.max(-80, Math.min(80, e.deltaY)) * 0.011)))
          : (e.deltaY < 0 ? 1.12 : 1 / 1.12);
        this.cam.pxPerM = Math.max(1.2, Math.min(38, this.cam.pxPerM * factor));
        const after = this.screenToWorld(pos.x, pos.y);
        this.cam.cx += before.x - after.x;
        this.cam.cy += before.y - after.y;
        this.render();
      }, { passive: false });

      // Multi-touch 2-finger Pan & Pinch-Zoom for touchscreens
      this.canvas.addEventListener('touchstart', (e) => {
        if (e.touches.length === 2) {
          e.preventDefault();
          const rect = this.canvas.getBoundingClientRect();
          const t0 = e.touches[0], t1 = e.touches[1];
          this._touchNav = {
            midX: (t0.clientX + t1.clientX) * 0.5 - rect.left,
            midY: (t0.clientY + t1.clientY) * 0.5 - rect.top,
            dist: Math.max(10, Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY)),
            origCx: this.cam.cx,
            origCy: this.cam.cy,
            origPx: this.cam.pxPerM
          };
        }
      }, { passive: false });
      this.canvas.addEventListener('touchmove', (e) => {
        if (e.touches.length === 2 && this._touchNav) {
          e.preventDefault();
          const rect = this.canvas.getBoundingClientRect();
          const t0 = e.touches[0], t1 = e.touches[1];
          const midX = (t0.clientX + t1.clientX) * 0.5 - rect.left;
          const midY = (t0.clientY + t1.clientY) * 0.5 - rect.top;
          const dist = Math.max(10, Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY));
          const before = this.screenToWorld(this._touchNav.midX, this._touchNav.midY);
          this.cam.pxPerM = Math.max(1.2, Math.min(38, this._touchNav.origPx * (dist / this._touchNav.dist)));
          const after = this.screenToWorld(midX, midY);
          this.cam.cx += before.x - after.x;
          this.cam.cy += before.y - after.y;
          this._touchNav.midX = midX;
          this._touchNav.midY = midY;
          this._touchNav.dist = dist;
          this._touchNav.origPx = this.cam.pxPerM;
          this.render();
        }
      }, { passive: false });
      this.canvas.addEventListener('touchend', (e) => {
        if (e.touches.length < 2) this._touchNav = null;
      });

      this.canvas.addEventListener('dblclick', (e) => {
        const pos = this._getPointerPos(e);
        const state = this.api.getState();
        if ((state.tool === 'terrain' || state.tool === 'terrace' || state.tool === 'slab' || state.tool === 'canopy') && state.terrainDrawShape === 'poly' && this.polyDraft.length >= 3) {
          this._commitPolyTerrainMod();
          return;
        }
        if (state.tool === 'water' && state.waterDrawMode !== 'node' && this.waterDraft.length >= 2) {
          this._commitWaterwayDraft();
          return;
        }
        if (state.tool === 'section' && state.sectionDrawMode === 'aligned' && this.secPolyDraft.length >= 3) {
          const pts = this.secPolyDraft;
          if (pts.length >= 4 && Math.hypot(pts[pts.length - 1].x - pts[pts.length - 2].x, pts[pts.length - 1].y - pts[pts.length - 2].y) < 0.5) {
            pts.pop();
          }
          if (pts.length >= 3) this._commitAlignedSectionDraft();
          return;
        }
        if (this._isSectionActive(state) && state.tool !== 'section') {
          const ap = this.api.getActivePlane && this.api.getActivePlane();
          if (ap && ap.kind === 'aligned' && Array.isArray(ap.points) && ap.points.length >= 3) {
            for (let i = 0; i < ap.points.length - 1; i++) {
              const sA = this.worldToScreen(ap.points[i].x, ap.points[i].y);
              const sB = this.worldToScreen(ap.points[i + 1].x, ap.points[i + 1].y);
              if (this._distPointToSegment(pos.x, pos.y, sA.x, sA.y, sB.x, sB.y) <= 8 && this.api.addAlignedVertexToActivePlane) {
                this.api.addAlignedVertexToActivePlane(this.screenToWorld(pos.x, pos.y), i + 1);
                return;
              }
            }
          }
        }
        if (state.tool === 'line' && this.penDraft && this.penDraft.anchors.length >= 2) {
          // Remove duplicate point added by the 2nd click of dblclick if very close to previous
          const a = this.penDraft.anchors;
          if (a.length >= 3 && Math.hypot(a[a.length - 1].x - a[a.length - 2].x, a[a.length - 1].y - a[a.length - 2].y) < 0.35) {
            a.pop();
          }
          this._commitPenDraft(false);
          return;
        }
        if (state.tool !== 'line') {
          const selAnn = this._getEditableLineAnnotation(state);
          const epHit = this._hitTestSelectedLineEndpoint(pos.x, pos.y);
          if (epHit && epHit.ann && epHit.handleKind === 'anchor' && Number.isInteger(epHit.idx)) {
            this._toggleAnchorSmoothPlan(epHit.ann, epHit.idx);
            return;
          }
          if (selAnn && selAnn.anchors && selAnn.anchors.length >= 2) {
            const segHit = this._hitTestLineSegment(selAnn, pos.x, pos.y, 9);
            if (segHit) {
              this._insertAnchorOnPlanPath(selAnn, segHit.segIdx, segHit.t, true);
              return;
            }
          }
        }
        if (state.selectedItem && state.selectedItem.kind === 'terrain') {
          const mod = (state.terrainMods || []).find(m => m.id === state.selectedItem.id);
          if (mod && mod.pts && mod.pts.length >= 3) {
            const vHit = this._hitTestTerrainModVertex(pos.x, pos.y);
            if (vHit && mod.pts.length > 3) {
              this.api.pushUndo();
              const nextPts = mod.pts.filter((_, idx) => idx !== vHit.idx);
              this.api.updateTerrainMod(mod.id, { shape: 'poly', pts: nextPts }, { silentUndo: true, forceSidebar: true });
              return;
            }
            const hHit = this._hitTestTerrainModHandles(pos.x, pos.y);
            if (hHit && hHit.kind === 'edge') {
              const a = mod.pts[hHit.aIdx];
              const b = mod.pts[hHit.bIdx];
              const w = this.screenToWorld(pos.x, pos.y);
              const dx = b.x - a.x, dy = b.y - a.y;
              const len2 = dx * dx + dy * dy;
              const t = len2 > 1e-6 ? Math.max(0.1, Math.min(0.9, ((w.x - a.x) * dx + (w.y - a.y) * dy) / len2)) : 0.5;
              const insPt = { x: a.x + dx * t, y: a.y + dy * t };
              this.api.pushUndo();
              const nextPts = mod.pts.map(p => ({ x: p.x, y: p.y }));
              nextPts.splice(hHit.aIdx + 1, 0, insPt);
              this.api.updateTerrainMod(mod.id, { shape: 'poly', pts: nextPts }, { silentUndo: true, forceSidebar: true });
              return;
            }
          }
        }
        if (!state.layers.annotations) return;
        const annHit = this._hitTestAnnotations(pos.x, pos.y);
        if (annHit && annHit.kind === 'text') {
          this.api.openInlineTextEditor({
            view: 'plan',
            clientX: e.clientX,
            clientY: e.clientY,
            existingId: annHit.ann.id,
            initialText: annHit.ann.text
          });
        }
      });

      // Drag-and-drop Case-Study image files directly onto Plan viewport
      const vpPlanEl = this.canvas.parentElement;
      if (vpPlanEl) {
        let dragDepth = 0;
        const hasImageFiles = (dt) => {
          if (!dt) return false;
          if (dt.items && dt.items.length) {
            return [...dt.items].some(it => it.kind === 'file' && (!it.type || it.type.startsWith('image/')));
          }
          return dt.types && [...dt.types].includes('Files');
        };
        vpPlanEl.addEventListener('dragenter', (ev) => {
          if (!hasImageFiles(ev.dataTransfer)) return;
          ev.preventDefault();
          dragDepth++;
          vpPlanEl.classList.add('img-drag-over');
        });
        vpPlanEl.addEventListener('dragover', (ev) => {
          if (!hasImageFiles(ev.dataTransfer)) return;
          ev.preventDefault();
          if (ev.dataTransfer) ev.dataTransfer.dropEffect = 'copy';
          vpPlanEl.classList.add('img-drag-over');
        });
        vpPlanEl.addEventListener('dragleave', () => {
          dragDepth = Math.max(0, dragDepth - 1);
          if (dragDepth === 0) vpPlanEl.classList.remove('img-drag-over');
        });
        vpPlanEl.addEventListener('drop', (ev) => {
          const files = ev.dataTransfer && ev.dataTransfer.files;
          if (!files || !files.length) return;
          const imgFiles = [...files].filter(f => !f.type || f.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|svg)$/i.test(f.name || ''));
          if (!imgFiles.length) return;
          ev.preventDefault();
          ev.stopPropagation();
          dragDepth = 0;
          vpPlanEl.classList.remove('img-drag-over');
          const pos = this._getPointerPos(ev);
          const world = this.screenToWorld(pos.x, pos.y);
          for (const f of imgFiles) {
            if (this.api.importRefImageFile) {
              this.api.importRefImageFile(f, 'plan', { x: world.x, y: world.y });
            }
          }
        });
      }

      this.canvas.addEventListener('pointerdown', (e) => {
        const pos = this._getPointerPos(e);
        const world = this.screenToWorld(pos.x, pos.y);
        const state = this.api.getState();

        // Pan on middle button, right button, or Space + left button
        if (e.button === 1 || e.button === 2 || (e.button === 0 && this.spaceHeld)) {
          this.dragState = {
            type: 'pan',
            startX: pos.x,
            startY: pos.y,
            origCx: this.cam.cx,
            origCy: this.cam.cy
          };
          try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}
          return;
        }

        if (e.button !== 0) return;

        // Manual 2-Point True Scale Calibration click for imported Case-Study Plan image
        if (this.imgCalibrate) {
          if (!this.imgCalibrate.p1) {
            this.imgCalibrate.p1 = { x: world.x, y: world.y };
            this.imgCalibrate.p2 = { x: world.x, y: world.y };
            this.render();
          } else {
            const p1 = this.imgCalibrate.p1;
            const distM = Math.hypot(world.x - p1.x, world.y - p1.y);
            const imgId = this.imgCalibrate.imgId;
            this.imgCalibrate = null;
            if (distM > 0.1) {
              const raw = window.prompt(`Measured span on image: ${distM.toFixed(2)} m.\nEnter the REAL-WORLD length in meters (e.g. 10):`, '10');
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

        // Clickable North Arrow -> toggle Plan Rotate Popover
        if (this.northArrowBox && Math.hypot(pos.x - this.northArrowBox.cx, pos.y - this.northArrowBox.cy) <= this.northArrowBox.r + 4) {
          const pop = document.getElementById('northRotatePopover');
          if (pop) {
            const opening = pop.style.display === 'none' || !pop.style.display;
            pop.style.display = opening ? 'flex' : 'none';
            if (opening) {
              const rng = document.getElementById('rngPlanRotate');
              const lbl = document.getElementById('lblPlanRotVal');
              if (rng) rng.value = state.planRotationDeg || 0;
              if (lbl) lbl.textContent = `${state.planRotationDeg || 0}°`;
            }
          }
          return;
        }

        // Tree Placer tool
        if (state.tool === 'tree') {
          this.api.addPlacedTree({
            kind: state.treeDrawKind || 'canopy',
            radius: state.treeDrawRadius || 3.4,
            x: world.x,
            y: world.y
          });
          return;
        }

        // Dimension tool
        if (state.tool === 'dimension') {
          let wPt = world;
          if (this.dimDraft && e.shiftKey) {
            wPt = this._snapAnglePoint(this.dimDraft.p1, world, true);
          }
          const z = window.GROUNDWORK_ENGINE.getGroundZ(wPt.x, wPt.y);
          const pt = { x: wPt.x, y: wPt.y, z };
          if (!this.dimDraft) {
            this.dimDraft = { p1: pt, p2: pt };
          } else {
            const dim = this.api.addDimension('plan', this.dimDraft.p1, pt);
            this.dimDraft = null;
            if (dim) this.api.selectItem('dim', dim.id);
          }
          this.render();
          return;
        }

        // Illustrator-style Pen Tool (click for corners, click+drag for smooth cubic Bézier curves,
        // click vertex to delete or resume open end, Alt+Drag vertex for handles, Alt+Click vertex for corner, click segment to insert vertex)
        if (state.tool === 'line') {
          if (!this.penDraft) {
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
                  startWorld: world,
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
                .filter(a => a.view === 'plan' && a.type === 'line' && a.anchors && a.anchors.length >= 2)
                .sort((a, b) => ((a.front !== false ? 1 : 0) - (b.front !== false ? 1 : 0)) || ((a.zOrder || 0) - (b.zOrder || 0)));
              for (let i = cands.length - 1; i >= 0; i--) {
                segHit = this._hitTestLineSegment(cands[i], pos.x, pos.y, 8);
                if (segHit) break;
              }
            }
            if (segHit) {
              const insertedIdx = this._insertAnchorOnPlanPath(segHit.ann, segHit.segIdx, segHit.t, false);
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
              anchors: [{ x: world.x, y: world.y, inX: 0, inY: 0, outX: 0, outY: 0 }],
              cursor: { x: world.x, y: world.y },
              draggingHandle: true
            };
            this.dragState = { type: 'pen-handle', idx: 0 };
            try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}
          } else {
            const first = this.penDraft.anchors[0];
            const firstScr = this.worldToScreen(first.x, first.y);
            if (this.penDraft.anchors.length >= 3 && Math.hypot(pos.x - firstScr.x, pos.y - firstScr.y) <= 11) {
              this._commitPenDraft(true);
              return;
            }
            const prev = this.penDraft.anchors[this.penDraft.anchors.length - 1];
            const prevScr = this.worldToScreen(prev.x, prev.y);
            if (Math.hypot(pos.x - prevScr.x, pos.y - prevScr.y) <= 10) {
              prev.outX = 0;
              prev.outY = 0;
              this.penDraft.draggingHandle = false;
              this.render();
              return;
            }
            const pt = this._snapAnglePoint(prev, world, e.shiftKey);
            this.penDraft.anchors.push({ x: pt.x, y: pt.y, inX: 0, inY: 0, outX: 0, outY: 0 });
            this.penDraft.cursor = { x: pt.x, y: pt.y };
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
            view: 'plan',
            clientX: e.clientX,
            clientY: e.clientY,
            worldPos: { x: world.x, y: world.y }
          });
          return;
        }

        // Terrain Grading Pad / Stepped Terrace / Cantilever Slab / Shade Canopy tool (Rectangular or Polygonal)
        if (state.tool === 'terrain' || state.tool === 'terrace' || state.tool === 'slab' || state.tool === 'canopy') {
          let targetW = world;
          if (e.shiftKey && state.terrainDrawShape === 'poly' && this.polyDraft.length > 0) {
            targetW = this._snapAnglePoint(this.polyDraft[this.polyDraft.length - 1], world, true);
          }
          const snapRes = (state.layers.snap !== false && !e.altKey)
            ? this._snapPointToSiteEdges(targetW, state, { orthoRefs: this.polyDraft.slice(-1) })
            : { x: targetW.x, y: targetW.y, guides: [] };
          this.snapGuides = snapRes.guides || [];
          if (state.terrainDrawShape === 'poly') {
            if (this.polyDraft.length >= 3) {
              const p0 = this.worldToScreen(this.polyDraft[0].x, this.polyDraft[0].y);
              if (Math.hypot(pos.x - p0.x, pos.y - p0.y) <= 12) {
                this._commitPolyTerrainMod();
                return;
              }
            }
            this.polyDraft.push({ x: snapRes.x, y: snapRes.y });
            this.render();
            return;
          } else {
            this.dragState = {
              type: 'tmod-draw-rect',
              toolKind: state.tool,
              startWorld: { x: snapRes.x, y: snapRes.y },
              currWorld: { x: snapRes.x, y: snapRes.y }
            };
            try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}
            this.render();
            return;
          }
        }

        // Parametric Ramp / Stair border drawing tool
        if (state.tool === 'ramp' || state.tool === 'stair') {
          const snapRes = (state.layers.snap !== false && !e.altKey)
            ? this._snapPointToSiteEdges(world, state)
            : { x: world.x, y: world.y, guides: [] };
          const p1 = { x: snapRes.x, y: snapRes.y };
          this.dragState = {
            type: 'circ-draw',
            kind: state.tool,
            p1,
            p2: { ...p1 }
          };
          try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}
          this.render();
          return;
        }

        // Waterways & Water Nodes drawing tool
        if (state.tool === 'water') {
          let targetW = world;
          if (e.shiftKey && state.waterDrawMode !== 'node' && this.waterDraft.length > 0) {
            targetW = this._snapAnglePoint(this.waterDraft[this.waterDraft.length - 1], world, true);
          }
          const snapRes = (state.layers.snap !== false && !e.altKey)
            ? this._snapPointToSiteEdges(targetW, state, { orthoRefs: this.waterDraft.slice(-1), includeWater: true })
            : { x: targetW.x, y: targetW.y, guides: [] };
          this.snapGuides = snapRes.guides || [];
          if (state.waterDrawMode === 'node') {
            this.api.addWaterNode({
              kind: state.waterNodeKind || 'cistern',
              x: snapRes.x,
              y: snapRes.y
            });
            this.snapGuides = [];
            return;
          }
          if (this.waterDraft.length >= 2) {
            const lastPt = this.waterDraft[this.waterDraft.length - 1];
            const lastScr = this.worldToScreen(lastPt.x, lastPt.y);
            if (Math.hypot(pos.x - lastScr.x, pos.y - lastScr.y) <= 8) {
              this._commitWaterwayDraft();
              return;
            }
          }
          this.waterDraft.push({ x: snapRes.x, y: snapRes.y });
          this.render();
          return;
        }

        // Section plane tool: straight / offset drag OR aligned bend-path clicks
        if (state.tool === 'section') {
          const smode = state.sectionDrawMode || 'straight';
          if (smode === 'aligned') {
            const pt = this.secPolyDraft.length > 0
              ? this._snapAnglePoint(this.secPolyDraft[this.secPolyDraft.length - 1], world, e.shiftKey)
              : { x: world.x, y: world.y };
            const last = this.secPolyDraft[this.secPolyDraft.length - 1];
            if (last && this.secPolyDraft.length >= 3) {
              const lastScr = this.worldToScreen(last.x, last.y);
              if (Math.hypot(pos.x - lastScr.x, pos.y - lastScr.y) <= 10) {
                this._commitAlignedSectionDraft();
                return;
              }
            }
            this.secPolyDraft.push({ x: Math.round(pt.x * 100) / 100, y: Math.round(pt.y * 100) / 100 });
            this.render();
            return;
          }
          this.dragState = { type: 'sec-draw', mode: smode, p1: world, p2: world };
          try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}
          this.render();
          return;
        }

        // 1. Selected dimension endpoints (p1 / p2)
        const dimEpHit = this._hitTestSelectedDimEndpoint(pos.x, pos.y);
        if (dimEpHit) {
          this.api.pushUndo();
          this.dragState = {
            type: 'dim-endpoint',
            dimId: dimEpHit.dim.id,
            endpoint: dimEpHit.endpoint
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

        // 3. Active section plane handles (ONLY when section is already selected!)
        if (this._isSectionActive(state)) {
          const secHandle = this._hitTestSectionHandles(pos.x, pos.y, true);
          if (secHandle) {
            this.api.pushUndo();
            const ap = this.api.getActivePlane();
            const origPlane = {
              ...ap,
              breaks: Array.isArray(ap.breaks) ? ap.breaks.slice() : [],
              offsets: Array.isArray(ap.offsets) ? ap.offsets.slice() : [0],
              points: Array.isArray(ap.points) ? ap.points.map(q => ({ ...q })) : null
            };
            if (typeof secHandle === 'object' && secHandle.kind === 'sec-vert') {
              this.dragState = { type: 'sec-vert-drag', vertIdx: secHandle.vertIdx, startWorld: world, origPlane };
            } else if (typeof secHandle === 'object' && secHandle.kind === 'sec-offset') {
              const rad0 = (origPlane.angleDeg || 0) * Math.PI / 180;
              this.dragState = {
                type: 'sec-offset-drag',
                segIdx: secHandle.segIdx,
                origOffset: origPlane.offsets[secHandle.segIdx] || 0,
                vx0: -Math.sin(rad0),
                vy0: Math.cos(rad0),
                startWorld: world,
                origPlane
              };
            } else if (typeof secHandle === 'object' && secHandle.kind === 'sec-jog') {
              const rad0 = (origPlane.angleDeg || 0) * Math.PI / 180;
              this.dragState = {
                type: 'sec-jog-drag',
                breakIdx: secHandle.breakIdx,
                origBreak: origPlane.breaks[secHandle.breakIdx] || 0,
                tx0: Math.cos(rad0),
                ty0: Math.sin(rad0),
                startWorld: world,
                origPlane
              };
            } else {
              let altCopied = false;
              if (e.altKey && (secHandle === 'center' || secHandle === 'body') && this.api.duplicateForAltCopy) {
                const dup = this.api.duplicateForAltCopy({ kind: 'section', id: state.activePlaneId, skipUndo: true });
                if (dup && dup.item) altCopied = true;
              }
              this.dragState = {
                type: (secHandle === 'center' || secHandle === 'body') ? 'sec-move' : 'sec-rotate',
                handle: secHandle,
                startWorld: world,
                origPlane,
                altCopied
              };
            }
            try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}
            return;
          }
        }

        // 4-0. Mixed-group rigid rotate knob when multiple/mixed architectural items are selected
        if (this._groupRotHandle && Math.hypot(pos.x - this._groupRotHandle.x, pos.y - this._groupRotHandle.y) <= 10) {
          const gOrigin = this.api.captureGroupTransformOrigin();
          if (gOrigin && gOrigin.totalCount >= 2) {
            this.api.pushUndo();
            this.dragState = {
              type: 'group-rotate',
              groupOrigin: gOrigin,
              startPtrAng: Math.atan2(world.y - gOrigin.anchorY, world.x - gOrigin.anchorX)
            };
            try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}
            return;
          }
        }

        // 4. Resize/rotate handles on currently selected space / circulation / terrain pad / slab / canopy
        if (state.selectedItem && (state.selectedItem.kind === 'terrain' || state.selectedItem.kind === 'slab' || state.selectedItem.kind === 'canopy')) {
          const polyKind = state.selectedItem.kind;
          const tHit = polyKind === 'terrain'
            ? this._hitTestTerrainModHandles(pos.x, pos.y)
            : this._hitTestPolyItemHandles(pos.x, pos.y, polyKind);
          if (tHit) {
            const mod = tHit.mod;
            const obb = window.GROUNDWORK_SITE_TOOLS.getTerrainModOBB(mod);
            this.api.pushUndo();
            if (tHit.kind === 'rotate') {
              this.dragState = {
                type: 'tmod-rotate',
                itemKind: polyKind,
                modId: mod.id,
                origPts: mod.pts.map(p => ({ x: p.x, y: p.y })),
                origCenter: { x: obb.cx, y: obb.cy },
                origW: obb.w,
                origD: obb.d,
                origRotRad: ((mod.rotDeg || 0) * Math.PI) / 180,
                startPtrAng: Math.atan2(world.y - obb.cy, world.x - obb.cx)
              };
            } else if (tHit.kind === 'vertex') {
              this.dragState = {
                type: 'tmod-vertex',
                itemKind: polyKind,
                modId: mod.id,
                idx: tHit.idx
              };
            } else if (tHit.kind === 'edge') {
              const pA = mod.pts[tHit.aIdx];
              const pB = mod.pts[tHit.bIdx];
              this.dragState = {
                type: 'tmod-edge-stretch',
                itemKind: polyKind,
                modId: mod.id,
                origPts: mod.pts.map(p => ({ x: p.x, y: p.y })),
                shape: mod.shape,
                aIdx: tHit.aIdx,
                bIdx: tHit.bIdx,
                nx: tHit.nx,
                ny: tHit.ny,
                edgeMid: { x: (pA.x + pB.x) * 0.5, y: (pA.y + pB.y) * 0.5 },
                startWorld: world,
                altStart: !!e.altKey
              };
            }
            try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}
            return;
          }
        }
        if (state.selectedItem && state.selectedItem.kind === 'circulation') {
          const cHit = this._hitTestCircHandles(pos.x, pos.y);
          if (cHit) {
            this.api.pushUndo();
            this.dragState = {
              type: cHit.kind === 'rotate' ? 'circ-rotate' : 'circ-resize',
              circId: cHit.circ.id,
              handle: cHit.kind,
              origCirc: { ...cHit.circ },
              altStart: !!e.altKey
            };
            try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}
            return;
          }
        }
        const handleHit = this._hitTestHandles(pos.x, pos.y);
        if (handleHit) {
          const vol = this.api.getVolume(handleHit.id);
          if (vol) {
            this.api.pushUndo();
            this.dragState = {
              type: handleHit.kind === 'rotate' ? 'rotate' : 'resize',
              id: vol.id,
              handle: handleHit.kind,
              origVol: { ...vol },
              origGz: window.GROUNDWORK_ENGINE.getGroundZ(vol.x, vol.y),
              altStart: !!e.altKey
            };
            try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}
            return;
          }
        }

        // 4b. Selected Case-Study Reference Image resize / rotate / crop / on-canvas lock handles
        const imgHandleHit = this._hitTestRefImageHandles(pos.x, pos.y);
        if (imgHandleHit) {
          const im = imgHandleHit.img;
          if (imgHandleHit.kind === 'lock') {
            this.api.updateRefImage(im.id, { locked: !im.locked }, { forceSidebar: true });
            return;
          }
          this.api.pushUndo();
          this.dragState = {
            type: imgHandleHit.kind === 'rotate'
              ? 'refimg-rotate'
              : (imgHandleHit.kind.startsWith('crop-') ? 'refimg-crop' : 'refimg-resize'),
            handleKind: imgHandleHit.kind,
            imgId: im.id,
            origImg: { ...im },
            startWorld: world,
            startDist: Math.max(0.2, Math.hypot(world.x - im.x, world.y - im.y)),
            startAng: Math.atan2(world.y - im.y, world.x - im.x)
          };
          try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}
          return;
        }

        // 5. Dimension text box -> select & drag (Shift multi-select, Alt+Drag copies!)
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
            let stNow = this.api.getState();
            let dragDimIds = (stNow.multiSelected && stNow.multiSelected.dim && stNow.multiSelected.dim.length) ? stNow.multiSelected.dim.slice() : [dim.id];
            this.api.pushUndo();
            let altCopied = false;
            if (e.altKey && this.api.duplicateForAltCopy) {
              const dup = this.api.duplicateForAltCopy({ kind: 'dim', ids: dragDimIds, skipUndo: true });
              if (dup && dup.ids && dup.ids.length) {
                dragDimIds = dup.ids;
                altCopied = true;
              }
            }
            const stUse = this.api.getState();
            const origDims = {};
            for (const did of dragDimIds) {
              const dm = stUse.dimensions.find(x => x.id === did && x.view === 'plan');
              if (dm) origDims[did] = { p1: { ...dm.p1 }, p2: { ...dm.p2 } };
            }
            this.dragState = {
              type: 'dim-move',
              dimId: dragDimIds[0],
              dimIds: dragDimIds,
              origDims,
              startWorld: world,
              origP1: { ...dim.p1 },
              origP2: { ...dim.p2 },
              altCopied
            };
            try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}
            this.render();
            return;
          }
        }

        // 6. Annotations (Text & Line/Arrow) when visible — Shift multi-select, Alt+Drag copies!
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
            let stNow = this.api.getState();
            let dragAnnIds = (stNow.multiSelected && stNow.multiSelected.annotation && stNow.multiSelected.annotation.length) ? stNow.multiSelected.annotation.slice() : [ann.id];
            this.api.pushUndo();
            let altCopied = false;
            if (e.altKey && this.api.duplicateForAltCopy) {
              const dup = this.api.duplicateForAltCopy({ kind: 'annotation', ids: dragAnnIds, skipUndo: true });
              if (dup && dup.ids && dup.ids.length) {
                dragAnnIds = dup.ids;
                altCopied = true;
              }
            }
            const stUse = this.api.getState();
            const origAnns = {};
            for (const aid of dragAnnIds) {
              const a = (stUse.annotations || []).find(x => x.id === aid && x.view === 'plan');
              if (a) {
                origAnns[aid] = a.type === 'text'
                  ? { type: 'text', x: a.x, y: a.y }
                  : {
                      type: 'line',
                      p1: { ...a.p1 },
                      p2: { ...a.p2 },
                      anchors: a.anchors ? a.anchors.map(pt => ({ ...pt })) : null
                    };
              }
            }
            const targetAnn = (stUse.annotations || []).find(x => x.id === dragAnnIds[0]) || ann;
            this.dragState = {
              type: 'ann-move',
              annId: dragAnnIds[0],
              annIds: dragAnnIds,
              origAnns,
              kind: targetAnn.type,
              startWorld: world,
              orig: targetAnn.type === 'text'
                ? { x: targetAnn.x, y: targetAnn.y }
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

        // 7. Unselected / any section plane clickable ONLY from its text box (Alt+Drag copies Section!)
        const secBoxHit = this._hitTestSectionTextBoxes(pos.x, pos.y);
        if (secBoxHit) {
          if (this.api.setActivePlane && secBoxHit.planeId !== state.activePlaneId) {
            this.api.setActivePlane(secBoxHit.planeId, true);
          }
          let plane = this.api.getActivePlane();
          this.api.selectItem('section', plane ? plane.id : secBoxHit.planeId);
          let altCopied = false;
          if (e.altKey && this.api.duplicateForAltCopy) {
            const dup = this.api.duplicateForAltCopy({ kind: 'section', id: plane ? plane.id : secBoxHit.planeId });
            if (dup && dup.item) { plane = dup.item; altCopied = true; }
          }
          this.dragState = {
            type: (!altCopied && (secBoxHit.handle === 'a' || secBoxHit.handle === 'b')) ? 'sec-rotate' : 'sec-move',
            handle: secBoxHit.handle,
            startPos: pos,
            startWorld: world,
            origPlane: { ...(plane || this.api.getActivePlane()) },
            altCopied
          };
          try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}
          this.render();
          return;
        }

        // 7b. Water Nodes & Selected Waterway Vertex Handles (Alt+Drag copies Water Node!)
        if (state.selectedItem && state.selectedItem.kind === 'waterway') {
          const wvHit = this._hitTestWaterwayVertex(pos.x, pos.y);
          if (wvHit) {
            this.api.pushUndo();
            this.dragState = {
              type: 'ww-vertex',
              wwId: wvHit.ww.id,
              idx: wvHit.idx
            };
            try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}
            return;
          }
        }
        const wnHit = this._hitTestWaterNode(pos.x, pos.y);
        if (wnHit) {
          if (e.shiftKey) {
            this.api.toggleSelectItem('waternode', wnHit.id);
            this.render();
            return;
          }
          this.api.selectItem('waternode', wnHit.id);
          this.api.pushUndo();
          let targetWnId = wnHit.id;
          let altCopied = false;
          if (e.altKey && this.api.duplicateForAltCopy) {
            const dup = this.api.duplicateForAltCopy({ kind: 'waternode', id: wnHit.id, skipUndo: true });
            if (dup && dup.id) { targetWnId = dup.id; altCopied = true; }
          }
          this.dragState = {
            type: 'wn-move',
            wnId: targetWnId,
            altCopied
          };
          try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}
          this.render();
          return;
        }

        // 8. Space mass hit (topmost zOrder first) — Alt+Drag Rhino-style Copy (predefined -> Custom!)
        const hitVol = this._hitTestVolume(world.x, world.y);
        if (hitVol) {
          const alreadySelected = state.selectedIds.includes(hitVol.id);
          if (e.shiftKey) {
            this.api.toggleSelect(hitVol.id);
          } else if (!alreadySelected) {
            this.api.selectVolume(hitVol.id, e.detail < 2);
          } else if (state.selectedIds[0] !== hitVol.id) {
            const curSt = this.api.getState();
            if (!this._hasMixedSelection(curSt)) {
              this.api.setSelection([hitVol.id, ...state.selectedIds.filter(id => id !== hitVol.id)]);
            }
          }
          let stNow = this.api.getState();
          this.api.pushUndo();
          let altCopied = false;
          let activePrimaryId = hitVol.id;
          if (e.altKey && !e.shiftKey && this.api.duplicateForAltCopy) {
            const isMixed = this._hasMixedSelection(stNow);
            const dup = this.api.duplicateForAltCopy(isMixed
              ? { kind: 'group', skipUndo: true }
              : { kind: 'volume', ids: stNow.selectedIds.slice(), skipUndo: true });
            if (dup) {
              altCopied = true;
              stNow = this.api.getState();
              if (dup.primaryId) activePrimaryId = dup.primaryId;
              else if (dup.newVolIds && dup.newVolIds.length) activePrimaryId = dup.newVolIds[0];
            }
          }
          if (this._hasMixedSelection(stNow)) {
            this.dragState = {
              type: 'group-move',
              startWorld: world,
              groupOrigin: this.api.captureGroupTransformOrigin(),
              primaryId: activePrimaryId,
              moved: false,
              altCopied,
              wasAlreadySelected: alreadySelected,
              shiftKey: !!e.shiftKey
            };
          } else {
            const dragIds = stNow.selectedIds.slice();
            const origins = {};
            for (const id of dragIds) {
              const v = this.api.getVolume(id);
              if (v) {
                origins[id] = {
                  x: v.x,
                  y: v.y,
                  zBase: v.zBase,
                  rot: v.rot || 0,
                  gz: window.GROUNDWORK_ENGINE.getGroundZ(v.x, v.y)
                };
              }
            }
            this.dragState = {
              type: 'move',
              startWorld: world,
              primaryId: activePrimaryId,
              origins,
              moved: false,
              altCopied,
              wasAlreadySelected: alreadySelected,
              shiftKey: !!e.shiftKey
            };
          }
          try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}
          this.render();
          return;
        }

        // 8a-canopy. Shade Canopy body hit -> select & drag (Alt+Drag copies!)
        const hitCanopy = this._hitTestPolyItemBody(world.x, world.y, 'canopy');
        if (hitCanopy) {
          if (e.shiftKey) {
            this.api.toggleSelectItem('canopy', hitCanopy.id);
            this.render();
            return;
          }
          const alreadyInSel = this.api.isItemMultiSelected && this.api.isItemMultiSelected('canopy', hitCanopy.id);
          if (!alreadyInSel) this.api.selectItem('canopy', hitCanopy.id, e.detail < 2);
          let stNow = this.api.getState();
          this.api.pushUndo();
          let altCopied = false;
          let targetCanopy = hitCanopy;
          if (e.altKey && this.api.duplicateForAltCopy) {
            const dup = this.api.duplicateForAltCopy(this._hasMixedSelection(stNow)
              ? { kind: 'group', skipUndo: true }
              : { kind: 'canopy', id: hitCanopy.id, skipUndo: true });
            if (dup) {
              altCopied = true;
              stNow = this.api.getState();
              if (dup.item) targetCanopy = dup.item;
            }
          }
          if (this._hasMixedSelection(stNow)) {
            this.dragState = { type: 'group-move', startWorld: world, groupOrigin: this.api.captureGroupTransformOrigin(), moved: false, altCopied };
          } else {
            this.dragState = {
              type: 'tmod-move',
              itemKind: 'canopy',
              modId: targetCanopy.id,
              startWorld: world,
              origPts: targetCanopy.pts.map(p => ({ x: p.x, y: p.y })),
              origOBB: window.GROUNDWORK_SITE_TOOLS.getTerrainModOBB(targetCanopy),
              altCopied
            };
          }
          try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}
          this.render();
          return;
        }

        // 8b. Ramp / Stair body hit -> select & drag (Alt+Drag copies!)
        const hitCirc = this._hitTestCirculationBody(world.x, world.y);
        if (hitCirc) {
          if (e.shiftKey) {
            this.api.toggleSelectItem('circulation', hitCirc.id);
            this.render();
            return;
          }
          const alreadyInSel = this.api.isItemMultiSelected && this.api.isItemMultiSelected('circulation', hitCirc.id);
          if (!alreadyInSel) this.api.selectItem('circulation', hitCirc.id, e.detail < 2);
          let stNow = this.api.getState();
          this.api.pushUndo();
          let altCopied = false;
          let targetCirc = hitCirc;
          if (e.altKey && this.api.duplicateForAltCopy) {
            const dup = this.api.duplicateForAltCopy(this._hasMixedSelection(stNow)
              ? { kind: 'group', skipUndo: true }
              : { kind: 'circulation', id: hitCirc.id, skipUndo: true });
            if (dup) {
              altCopied = true;
              stNow = this.api.getState();
              if (dup.item) targetCirc = dup.item;
            }
          }
          if (this._hasMixedSelection(stNow)) {
            this.dragState = { type: 'group-move', startWorld: world, groupOrigin: this.api.captureGroupTransformOrigin(), moved: false, altCopied };
          } else {
            this.dragState = {
              type: 'circ-move',
              circId: targetCirc.id,
              startWorld: world,
              orig: { x: targetCirc.x, y: targetCirc.y, rot: targetCirc.rot || 0, length: targetCirc.length, width: targetCirc.width },
              altCopied
            };
          }
          try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}
          this.render();
          return;
        }

        // 8b2. Cantilever / Lifted Slab body hit -> select & drag (Alt+Drag copies!)
        const hitSlab = this._hitTestPolyItemBody(world.x, world.y, 'slab');
        if (hitSlab) {
          if (e.shiftKey) {
            this.api.toggleSelectItem('slab', hitSlab.id);
            this.render();
            return;
          }
          const alreadyInSel = this.api.isItemMultiSelected && this.api.isItemMultiSelected('slab', hitSlab.id);
          if (!alreadyInSel) this.api.selectItem('slab', hitSlab.id, e.detail < 2);
          let stNow = this.api.getState();
          this.api.pushUndo();
          let altCopied = false;
          let targetSlab = hitSlab;
          if (e.altKey && this.api.duplicateForAltCopy) {
            const dup = this.api.duplicateForAltCopy(this._hasMixedSelection(stNow)
              ? { kind: 'group', skipUndo: true }
              : { kind: 'slab', id: hitSlab.id, skipUndo: true });
            if (dup) {
              altCopied = true;
              stNow = this.api.getState();
              if (dup.item) targetSlab = dup.item;
            }
          }
          if (this._hasMixedSelection(stNow)) {
            this.dragState = { type: 'group-move', startWorld: world, groupOrigin: this.api.captureGroupTransformOrigin(), moved: false, altCopied };
          } else {
            this.dragState = {
              type: 'tmod-move',
              itemKind: 'slab',
              modId: targetSlab.id,
              startWorld: world,
              origPts: targetSlab.pts.map(p => ({ x: p.x, y: p.y })),
              origOBB: window.GROUNDWORK_SITE_TOOLS.getTerrainModOBB(targetSlab),
              altCopied
            };
          }
          try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}
          this.render();
          return;
        }

        // 8c. Terrain Grading Pad body hit -> select & drag (Alt+Drag copies!)
        const hitMod = this._hitTestTerrainModBody(world.x, world.y);
        if (hitMod) {
          if (e.shiftKey) {
            this.api.toggleSelectItem('terrain', hitMod.id);
            this.render();
            return;
          }
          const alreadyInSel = this.api.isItemMultiSelected && this.api.isItemMultiSelected('terrain', hitMod.id);
          if (!alreadyInSel) this.api.selectItem('terrain', hitMod.id, e.detail < 2);
          let stNow = this.api.getState();
          this.api.pushUndo();
          let altCopied = false;
          let targetMod = hitMod;
          if (e.altKey && this.api.duplicateForAltCopy) {
            const dup = this.api.duplicateForAltCopy(this._hasMixedSelection(stNow)
              ? { kind: 'group', skipUndo: true }
              : { kind: 'terrain', id: hitMod.id, skipUndo: true });
            if (dup) {
              altCopied = true;
              stNow = this.api.getState();
              if (dup.item) targetMod = dup.item;
            }
          }
          if (this._hasMixedSelection(stNow)) {
            this.dragState = { type: 'group-move', startWorld: world, groupOrigin: this.api.captureGroupTransformOrigin(), moved: false, altCopied };
          } else {
            this.dragState = {
              type: 'tmod-move',
              itemKind: 'terrain',
              modId: targetMod.id,
              startWorld: world,
              origPts: targetMod.pts.map(p => ({ x: p.x, y: p.y })),
              origOBB: window.GROUNDWORK_SITE_TOOLS.getTerrainModOBB(targetMod),
              altCopied
            };
          }
          try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}
          this.render();
          return;
        }

        // 8d. Placed Tree hit -> select & move (Shift multi-select, Alt+Drag copies, auto-snaps to terrain/pad/slab!)
        const hitTree = this._hitTestPlacedTree(pos.x, pos.y);
        if (hitTree) {
          if (e.shiftKey) {
            this.api.toggleSelectItem('tree', hitTree.id);
            this.render();
            return;
          }
          this.api.selectItem('tree', hitTree.id);
          this.api.pushUndo();
          let targetTreeId = hitTree.id;
          let altCopied = false;
          if (e.altKey && this.api.duplicateForAltCopy) {
            const dup = this.api.duplicateForAltCopy({ kind: 'tree', id: hitTree.id, skipUndo: true });
            if (dup && dup.id) { targetTreeId = dup.id; altCopied = true; }
          }
          this.dragState = { type: 'tree-move', treeId: targetTreeId, altCopied };
          try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}
          this.render();
          return;
        }

        // 8e. Drawn Waterway body hit -> select & drag (Shift multi-select, Alt+Drag copies!)
        const hitWw = this._hitTestWaterwayBody(world.x, world.y);
        if (hitWw) {
          if (e.shiftKey) {
            this.api.toggleSelectItem('waterway', hitWw.id);
            this.render();
            return;
          }
          this.api.selectItem('waterway', hitWw.id);
          this.api.pushUndo();
          let targetWw = hitWw;
          let altCopied = false;
          if (e.altKey && this.api.duplicateForAltCopy) {
            const dup = this.api.duplicateForAltCopy({ kind: 'waterway', id: hitWw.id, skipUndo: true });
            if (dup && dup.item) { targetWw = dup.item; altCopied = true; }
          }
          this.dragState = {
            type: 'ww-move',
            wwId: targetWw.id,
            startWorld: world,
            origPts: (targetWw.pts || []).map(p => ({ x: p.x, y: p.y })),
            altCopied
          };
          try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}
          this.render();
          return;
        }

        // 8f. Unlocked Case-Study Plan Reference Image body hit -> select & move (Alt+Drag copies!)
        const hitRefImg = this._hitTestRefImageBody(world.x, world.y);
        if (hitRefImg) {
          let targetImg = hitRefImg;
          let altCopied = false;
          state.selectedRefImageId = hitRefImg.id;
          this.api.selectItem('refimage', hitRefImg.id, false);
          this.api.pushUndo();
          if (e.altKey && this.api.duplicateForAltCopy) {
            const dup = this.api.duplicateForAltCopy({ kind: 'refimage', id: hitRefImg.id, skipUndo: true });
            if (dup && dup.item) { targetImg = dup.item; altCopied = true; }
          }
          if (this.api.renderImageToolbar) this.api.renderImageToolbar();
          this.dragState = {
            type: 'refimg-move',
            imgId: targetImg.id,
            startWorld: world,
            origX: targetImg.x,
            origY: targetImg.y,
            altCopied
          };
          try { this.canvas.setPointerCapture(e.pointerId); } catch (_) {}
          this.render();
          return;
        }

        // 9. Empty canvas -> clear selection + marquee select (L->R Window / R->L Crossing)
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
        const world = this.screenToWorld(pos.x, pos.y);
        this.cursorWorld = {
          x: world.x,
          y: world.y,
          z: window.GROUNDWORK_ENGINE.getGroundZ(world.x, world.y)
        };
        this.api.updateCursorReadout(this.cursorWorld);

        const state = this.api.getState();

        if (!this.dragState) {
          if (this.imgCalibrate && this.imgCalibrate.p1) {
            this.imgCalibrate.p2 = { x: world.x, y: world.y };
            this.canvas.style.cursor = 'crosshair';
            this.render();
            return;
          }
          if ((state.tool === 'terrain' || state.tool === 'terrace' || state.tool === 'slab' || state.tool === 'canopy') && state.terrainDrawShape === 'poly' && this.polyDraft.length > 0) {
            if (e.shiftKey) {
              this.cursorWorld = this._snapAnglePoint(this.polyDraft[this.polyDraft.length - 1], world, true);
              this.api.updateCursorReadout(this.cursorWorld);
            }
            this.render();
            return;
          }
          if (state.tool === 'water' && state.waterDrawMode !== 'node' && this.waterDraft.length > 0) {
            if (e.shiftKey) {
              this.cursorWorld = this._snapAnglePoint(this.waterDraft[this.waterDraft.length - 1], world, true);
              this.api.updateCursorReadout(this.cursorWorld);
            }
            this.render();
            return;
          }
          if (state.tool === 'section' && state.sectionDrawMode === 'aligned' && this.secPolyDraft && this.secPolyDraft.length > 0) {
            if (e.shiftKey) {
              this.cursorWorld = this._snapAnglePoint(this.secPolyDraft[this.secPolyDraft.length - 1], world, true);
              this.api.updateCursorReadout(this.cursorWorld);
            }
            this.render();
            return;
          }
          if (state.tool === 'dimension' && this.dimDraft) {
            this.dimDraft.p2 = this._snapAnglePoint(this.dimDraft.p1, this.cursorWorld, e.shiftKey);
            this.render();
            return;
          }
          if (state.tool === 'line' && this.penDraft) {
            const prev = this.penDraft.anchors[this.penDraft.anchors.length - 1];
            this.penDraft.cursor = this._snapAnglePoint(prev, world, e.shiftKey);
            this.render();
            return;
          }
          const hit = this._hitTestVolume(world.x, world.y);
          const nextHover = hit ? hit.id : null;
          if (nextHover !== this.hoverId) {
            this.hoverId = nextHover;
            this.render();
          }
          this._updateCursorStyle(pos.x, pos.y, hit);
          return;
        }

        if (this.dragState.type === 'pan') {
          const drx = (pos.x - this.dragState.startX) / this.cam.pxPerM;
          const dry = -(pos.y - this.dragState.startY) / this.cam.pxPerM;
          const r = this._planRotRad();
          const c = Math.cos(r), s = Math.sin(r);
          this.cam.cx = this.dragState.origCx - (drx * c + dry * s);
          this.cam.cy = this.dragState.origCy - (-drx * s + dry * c);
          this.render();
          return;
        }

        if (this.dragState.type === 'refimg-move') {
          const d = this._orthoDelta(world.x - this.dragState.startWorld.x, world.y - this.dragState.startWorld.y, e.shiftKey);
          this.api.updateRefImage(this.dragState.imgId, {
            x: Math.round((this.dragState.origX + d.dx) * 100) / 100,
            y: Math.round((this.dragState.origY + d.dy) * 100) / 100
          }, { silentUndo: true, sourceView: 'plan' });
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
          const rad = ((o.rotDeg || 0) * Math.PI) / 180;
          const c = Math.cos(rad), s = Math.sin(rad);
          const wx = world.x - this.dragState.startWorld.x;
          const wy = world.y - this.dragState.startWorld.y;
          // Local image axes: +u along +X (width), +v downward in draw space (-Y in world)
          const du = wx * c + wy * s;
          const dvWorld = -wx * s + wy * c;
          const dvImg = -dvWorld;
          const dNormU = du / Math.max(0.2, o.widthM);
          const dNormV = dvImg / Math.max(0.2, o.heightM);
          let cL = cL0, cT = cT0, cR = cR0, cB = cB0;
          if (hk.includes('w')) cL = Math.max(0, Math.min(cR - 0.04, cL0 + dNormU * spanU));
          if (hk.includes('e')) cR = Math.min(1, Math.max(cL + 0.04, cR0 + dNormU * spanU));
          if (hk.includes('n')) cT = Math.max(0, Math.min(cB - 0.04, cT0 + dNormV * spanV));
          if (hk.includes('s')) cB = Math.min(1, Math.max(cT + 0.04, cB0 + dNormV * spanV));
          const newW = Math.max(0.5, o.widthM * ((cR - cL) / spanU));
          const newH = Math.max(0.5, o.heightM * ((cB - cT) / spanV));
          const midUShift = (((cL + cR) * 0.5) - ((cL0 + cR0) * 0.5)) / spanU * o.widthM;
          const midVWorldShift = -((((cT + cB) * 0.5) - ((cT0 + cB0) * 0.5)) / spanV * o.heightM);
          const newX = o.x + midUShift * c - midVWorldShift * s;
          const newY = o.y + midUShift * s + midVWorldShift * c;
          this.api.updateRefImage(o.id, {
            cropL: Math.round(cL * 1000) / 1000,
            cropT: Math.round(cT * 1000) / 1000,
            cropR: Math.round(cR * 1000) / 1000,
            cropB: Math.round(cB * 1000) / 1000,
            widthM: Math.round(newW * 100) / 100,
            heightM: Math.round(newH * 100) / 100,
            x: Math.round(newX * 100) / 100,
            y: Math.round(newY * 100) / 100
          }, { silentUndo: true, sourceView: 'plan' });
          return;
        }

        if (this.dragState.type === 'refimg-resize') {
          const o = this.dragState.origImg;
          const curDist = Math.max(0.4, Math.hypot(world.x - o.x, world.y - o.y));
          const ratio = curDist / Math.max(0.2, this.dragState.startDist);
          const newW = Math.max(1, Math.min(800, Math.round(o.widthM * ratio * 100) / 100));
          const newH = Math.max(1, Math.min(800, Math.round(o.heightM * ratio * 100) / 100));
          this.api.updateRefImage(o.id, { widthM: newW, heightM: newH, scaleNote: `Manual (${newW.toFixed(1)}m)` }, { silentUndo: true, sourceView: 'plan' });
          return;
        }

        if (this.dragState.type === 'refimg-rotate') {
          const o = this.dragState.origImg;
          const curAng = Math.atan2(world.y - o.y, world.x - o.x);
          let deg = (o.rotDeg || 0) + ((curAng - this.dragState.startAng) * 180) / Math.PI;
          if (e.shiftKey) deg = Math.round(deg / 15) * 15;
          this.api.updateRefImage(o.id, { rotDeg: Math.round(deg * 10) / 10 }, { silentUndo: true, sourceView: 'plan' });
          return;
        }

        if (this.dragState.type === 'tree-move') {
          const eng = window.GROUNDWORK_ENGINE;
          const supZ = eng.getSupportSurfaceZ
            ? eng.getSupportSurfaceZ(world.x, world.y)
            : (eng.getPadGroundZ ? eng.getPadGroundZ(world.x, world.y) : eng.getGroundZ(world.x, world.y));
          this.api.updatePlacedTree(this.dragState.treeId, {
            x: world.x,
            y: world.y,
            z: Math.round(supZ * 100) / 100
          }, { silentUndo: true, sourceView: 'plan' });
          return;
        }

        if (this.dragState.type === 'ww-move') {
          const dx = world.x - this.dragState.startWorld.x;
          const dy = world.y - this.dragState.startWorld.y;
          const pts = (this.dragState.origPts || []).map(p => ({ x: p.x + dx, y: p.y + dy }));
          this.api.updateWaterway(this.dragState.wwId, { pts }, { silentUndo: true, sourceView: 'plan' });
          return;
        }

        if (this.dragState.type === 'line-draw' && this.lineDraft) {
          if (Math.hypot(pos.x - this.lineDraft.startPos.x, pos.y - this.lineDraft.startPos.y) > 4) {
            this.lineDraft.moved = true;
          }
          this.lineDraft.p2 = this._snapAnglePoint(this.lineDraft.p1, world, e.shiftKey);
          this.render();
          return;
        }

        if (this.dragState.type === 'dim-endpoint') {
          const dim = state.dimensions.find(d => d.id === this.dragState.dimId);
          if (!dim) return;
          const otherPt = this.dragState.endpoint === 'p1' ? dim.p2 : dim.p1;
          const snapped = this._snapAnglePoint(otherPt, world, e.shiftKey);
          const nz = window.GROUNDWORK_ENGINE.getGroundZ(snapped.x, snapped.y);
          this.api.updateDimension(dim.id, {
            [this.dragState.endpoint]: { x: snapped.x, y: snapped.y, z: nz }
          }, { silentUndo: true });
          return;
        }

        if (this.dragState.type === 'dim-move') {
          const dx = world.x - this.dragState.startWorld.x;
          const dy = world.y - this.dragState.startWorld.y;
          const entries = Object.entries(this.dragState.origDims || {});
          if (entries.length > 1) {
            for (const [did, o] of entries) {
              const p1x = o.p1.x + dx, p1y = o.p1.y + dy;
              const p2x = o.p2.x + dx, p2y = o.p2.y + dy;
              this.api.updateDimension(did, {
                p1: { x: p1x, y: p1y, z: window.GROUNDWORK_ENGINE.getGroundZ(p1x, p1y) },
                p2: { x: p2x, y: p2y, z: window.GROUNDWORK_ENGINE.getGroundZ(p2x, p2y) }
              }, { silentUndo: true, sourceView: 'plan' });
            }
          } else {
            const p1x = this.dragState.origP1.x + dx;
            const p1y = this.dragState.origP1.y + dy;
            const p2x = this.dragState.origP2.x + dx;
            const p2y = this.dragState.origP2.y + dy;
            this.api.updateDimension(this.dragState.dimId, {
              p1: { x: p1x, y: p1y, z: window.GROUNDWORK_ENGINE.getGroundZ(p1x, p1y) },
              p2: { x: p2x, y: p2y, z: window.GROUNDWORK_ENGINE.getGroundZ(p2x, p2y) }
            }, { silentUndo: true });
          }
          return;
        }

        if (this.dragState.type === 'pen-handle' && this.penDraft) {
          const anchor = this.penDraft.anchors[this.dragState.idx];
          if (anchor) {
            const pt = e.shiftKey ? this._snapAnglePoint(anchor, world, true) : world;
            const ox = pt.x - anchor.x;
            const oy = pt.y - anchor.y;
            anchor.outX = ox;
            anchor.outY = oy;
            if (!e.altKey) {
              anchor.inX = -ox;
              anchor.inY = -oy;
            }
            this.penDraft.cursor = { x: pt.x, y: pt.y };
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
            const pt = e.shiftKey ? this._snapAnglePoint(cur, world, true) : world;
            const ox = pt.x - cur.x;
            const oy = pt.y - cur.y;
            cur.outX = ox;
            cur.outY = oy;
            cur.inX = -ox;
            cur.inY = -oy;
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
            const od = this._orthoDelta(world.x - this.dragState.startWorld.x, world.y - this.dragState.startWorld.y, e.shiftKey);
            cur.x = this.dragState.origAnchor.x + od.dx;
            cur.y = this.dragState.origAnchor.y + od.dy;
            this.api.updateAnnotation(ann.id, {
              anchors,
              p1: { x: anchors[0].x, y: anchors[0].y },
              p2: { x: anchors[anchors.length - 1].x, y: anchors[anchors.length - 1].y }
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
              const snapped = this._snapAnglePoint(refPt, world, e.shiftKey);
              cur.x = snapped.x;
              cur.y = snapped.y;
            } else if (this.dragState.handleKind === 'out') {
              cur.outX = world.x - cur.x;
              cur.outY = world.y - cur.y;
              if (!e.altKey) { cur.inX = -cur.outX; cur.inY = -cur.outY; }
            } else if (this.dragState.handleKind === 'in') {
              cur.inX = world.x - cur.x;
              cur.inY = world.y - cur.y;
              if (!e.altKey) { cur.outX = -cur.inX; cur.outY = -cur.inY; }
            }
            this.api.updateAnnotation(ann.id, {
              anchors,
              p1: { x: anchors[0].x, y: anchors[0].y },
              p2: { x: anchors[anchors.length - 1].x, y: anchors[anchors.length - 1].y }
            }, { silentUndo: true });
            return;
          }
          const otherPt = this.dragState.endpoint === 'p1' ? ann.p2 : ann.p1;
          const snapped = this._snapAnglePoint(otherPt, world, e.shiftKey);
          this.api.updateAnnotation(ann.id, { [this.dragState.endpoint]: snapped }, { silentUndo: true });
          return;
        }

        if (this.dragState.type === 'ann-move') {
          const od = this._orthoDelta(world.x - this.dragState.startWorld.x, world.y - this.dragState.startWorld.y, e.shiftKey);
          const dx = od.dx;
          const dy = od.dy;
          const shiftLine = (o) => {
            const patch = {
              p1: { x: o.p1.x + dx, y: o.p1.y + dy },
              p2: { x: o.p2.x + dx, y: o.p2.y + dy }
            };
            if (o.anchors && o.anchors.length) {
              patch.anchors = o.anchors.map(a => ({ ...a, x: a.x + dx, y: a.y + dy }));
            }
            return patch;
          };
          const entries = Object.entries(this.dragState.origAnns || {});
          if (entries.length > 1) {
            for (const [aid, o] of entries) {
              if (o.type === 'text') {
                this.api.updateAnnotation(aid, { x: o.x + dx, y: o.y + dy }, { silentUndo: true, sourceView: 'plan' });
              } else {
                this.api.updateAnnotation(aid, shiftLine(o), { silentUndo: true, sourceView: 'plan' });
              }
            }
          } else if (this.dragState.kind === 'text') {
            this.api.updateAnnotation(this.dragState.annId, {
              x: this.dragState.orig.x + dx,
              y: this.dragState.orig.y + dy
            }, { silentUndo: true });
          } else {
            this.api.updateAnnotation(this.dragState.annId, shiftLine(this.dragState.orig), { silentUndo: true });
          }
          return;
        }

        if (this.dragState.type === 'group-move') {
          let dx = world.x - this.dragState.startWorld.x;
          let dy = world.y - this.dragState.startWorld.y;
          if (Math.hypot(dx, dy) > 0.02) this.dragState.moved = true;
          this.snapGuides = [];
          this.api.applyGroupTransform(this.dragState.groupOrigin, dx, dy, 0, 0, { silentUndo: true, sourceView: 'plan' });
          return;
        }

        if (this.dragState.type === 'group-rotate') {
          const d = this.dragState;
          const curAng = Math.atan2(world.y - d.groupOrigin.anchorY, world.x - d.groupOrigin.anchorX);
          let dRot = Math.atan2(Math.sin(curAng - d.startPtrAng), Math.cos(curAng - d.startPtrAng));
          if (e.shiftKey) {
            const step = Math.PI / 12;
            dRot = Math.round(dRot / step) * step;
          }
          this.snapGuides = [];
          this.api.applyGroupTransform(d.groupOrigin, 0, 0, dRot, 0, { silentUndo: true, sourceView: 'plan' });
          return;
        }

        if (this.dragState.type === 'move') {
          const od = this._orthoDelta(world.x - this.dragState.startWorld.x, world.y - this.dragState.startWorld.y, e.shiftKey);
          let dx = od.dx;
          let dy = od.dy;
          if (Math.hypot(dx, dy) > 0.02) this.dragState.moved = true;
          // Rhino-style mid-drag Alt tap also triggers Copy cleanly
          if (e.altKey && !this.dragState.altCopied && this.dragState.moved && this.api.duplicateForAltCopy) {
            // Reset originals back to their start spot before cloning, then switch drag onto clones!
            const restoreBatch = [];
            for (const [id, orig] of Object.entries(this.dragState.origins)) {
              restoreBatch.push({ id, x: orig.x, y: orig.y, zBase: orig.zBase, rot: orig.rot });
            }
            this.api.updateVolumesBatch(restoreBatch, { silentUndo: true, sourceView: 'plan' });
            const dup = this.api.duplicateForAltCopy({ kind: 'volume', ids: Object.keys(this.dragState.origins), skipUndo: true });
            if (dup && dup.ids && dup.ids.length) {
              const newOrigins = {};
              for (const nid of dup.ids) {
                const nv = this.api.getVolume(nid);
                if (nv) newOrigins[nid] = { x: nv.x, y: nv.y, zBase: nv.zBase, rot: nv.rot || 0, gz: window.GROUNDWORK_ENGINE.getGroundZ(nv.x, nv.y) };
              }
              this.dragState.origins = newOrigins;
              this.dragState.primaryId = dup.primaryId;
              this.dragState.altCopied = true;
            }
          }
          let snapRot = null;
          if (state.layers.snap !== false) {
            const snap = this._computeMoveSnap(dx, dy, state);
            dx = snap.dx;
            dy = snap.dy;
            snapRot = snap.snapRot;
            this.snapGuides = snap.guides || [];
          } else {
            this.snapGuides = [];
          }
          const origCount = Object.keys(this.dragState.origins).length;
          const updates = [];
          for (const [id, orig] of Object.entries(this.dragState.origins)) {
            const nx = orig.x + dx;
            const ny = orig.y + dy;
            const newGZ = window.GROUNDWORK_ENGINE.getGroundZ(nx, ny);
            const zOffset = orig.zBase - orig.gz;
            const patch = { id, x: nx, y: ny, zBase: newGZ + zOffset };
            if (snapRot !== null && origCount === 1 && id === this.dragState.primaryId) {
              patch.rot = snapRot;
            }
            updates.push(patch);
          }
          this.api.updateVolumesBatch(updates, { silentUndo: true, sourceView: 'plan' });
          return;
        }

        if (this.dragState.type === 'ww-vertex') {
          const ww = (state.waterways || []).find(w => w.id === this.dragState.wwId);
          if (!ww) return;
          const snapRes = (state.layers.snap !== false && !e.altKey)
            ? this._snapPointToSiteEdges(world, state, { includeWater: true })
            : { x: world.x, y: world.y, guides: [] };
          this.snapGuides = snapRes.guides || [];
          const pts = ww.pts.map((p, i) => i === this.dragState.idx ? { x: snapRes.x, y: snapRes.y } : { x: p.x, y: p.y });
          this.api.updateWaterway(ww.id, { pts }, { silentUndo: true, sourceView: 'plan' });
          return;
        }

        if (this.dragState.type === 'wn-move') {
          const snapRes = (state.layers.snap !== false && !e.altKey)
            ? this._snapPointToSiteEdges(world, state, { includeWater: true })
            : { x: world.x, y: world.y, guides: [] };
          this.snapGuides = snapRes.guides || [];
          this.api.updateWaterNode(this.dragState.wnId, { x: snapRes.x, y: snapRes.y }, { silentUndo: true, sourceView: 'plan' });
          return;
        }

        if (this.dragState.type === 'rotate') {
          const vol = this.api.getVolume(this.dragState.id);
          if (!vol) return;
          let ang = Math.atan2(world.y - vol.y, world.x - vol.x) - Math.PI * 0.5;
          if (e.shiftKey) {
            const step = Math.PI / 12; // 15 deg snap
            ang = Math.round(ang / step) * step;
            this.snapGuides = [];
          } else if (state.layers.snap !== false && !e.altKey) {
            const rs = this._computeRotateSnap(vol, ang, state);
            ang = rs.ang;
            this.snapGuides = rs.guides || [];
          } else {
            this.snapGuides = [];
          }
          this.api.updateVolume(vol.id, { rot: ang }, { silentUndo: true });
          return;
        }

        if (this.dragState.type === 'resize') {
          const eng = window.GROUNDWORK_ENGINE;
          const orig = this.dragState.origVol;
          const origDims = eng.getEffectiveDims(orig, state.useGross);
          const lin = Math.sqrt(origDims.grossFactor);
          const floors = Math.max(1, orig.floors || 1);
          const footprintArea = orig.area / floors;
          const locked = window.GROUNDWORK_PROGRAM.isAreaLocked(orig);
          const h = this.dragState.handle;
          const symmetric = !!(e.altKey || this.dragState.altStart);

          const dx = world.x - orig.x;
          const dy = world.y - orig.y;
          const c = Math.cos(orig.rot || 0);
          const s = Math.sin(orig.rot || 0);
          let lx = dx * c + dy * s;
          let ly = -dx * s + dy * c;

          let snappedU = false;
          let snappedV = false;
          if (state.layers.snap !== false) {
            const rzs = this._computeResizeSnap(orig, origDims, h, lx, ly, symmetric, state);
            lx = rzs.lx;
            ly = rzs.ly;
            snappedU = !!rzs.snappedU;
            snappedV = !!rzs.snappedV;
            this.snapGuides = rzs.guides || [];
          } else {
            this.snapGuides = [];
          }

          const uWest0 = -origDims.w * 0.5;
          const uEast0 = origDims.w * 0.5;
          const vSouth0 = -origDims.d * 0.5;
          const vNorth0 = origDims.d * 0.5;

          let rawEffW = origDims.w;
          let rawEffD = origDims.d;
          if (symmetric) {
            if (h.includes('e') || h.includes('w')) rawEffW = Math.abs(lx) * 2;
            if (h.includes('n') || h.includes('s')) rawEffD = Math.abs(ly) * 2;
          } else {
            if (h.includes('e')) rawEffW = lx - uWest0;
            else if (h.includes('w')) rawEffW = uEast0 - lx;
            if (h.includes('n')) rawEffD = ly - vSouth0;
            else if (h.includes('s')) rawEffD = vNorth0 - ly;
          }

          let newW = orig.w;
          let newD = orig.d;
          if (!locked) {
            if (h.includes('e') || h.includes('w')) newW = Math.max(0.8, rawEffW / lin);
            if (h.includes('n') || h.includes('s')) newD = Math.max(0.8, rawEffD / lin);
          } else {
            const minSide = Math.min(1.5, Math.max(0.5, Math.sqrt(footprintArea) * 0.5));
            const maxSide = footprintArea / minSide;
            const hasU = h.includes('e') || h.includes('w');
            const hasV = h.includes('n') || h.includes('s');
            let driveU = hasU && (!hasV || Math.abs(rawEffW - origDims.w) >= Math.abs(rawEffD - origDims.d));
            if (hasU && hasV) {
              if (snappedU && !snappedV) driveU = true;
              else if (snappedV && !snappedU) driveU = false;
            }
            if (driveU) {
              newW = Math.max(minSide, Math.min(maxSide, rawEffW / lin));
              newD = footprintArea / newW;
            } else {
              newD = Math.max(minSide, Math.min(maxSide, rawEffD / lin));
              newW = footprintArea / newD;
            }
          }

          const finalEffW = newW * lin;
          const finalEffD = newD * lin;
          let cu = 0;
          let cv = 0;
          if (!symmetric) {
            if (h.includes('e')) cu = uWest0 + finalEffW * 0.5;
            else if (h.includes('w')) cu = uEast0 - finalEffW * 0.5;
            if (h.includes('n')) cv = vSouth0 + finalEffD * 0.5;
            else if (h.includes('s')) cv = vNorth0 - finalEffD * 0.5;
          }

          const nx = orig.x + cu * c - cv * s;
          const ny = orig.y + cu * s + cv * c;
          const origGz = Number.isFinite(this.dragState.origGz)
            ? this.dragState.origGz
            : eng.getGroundZ(orig.x, orig.y);
          const zOffset = orig.zBase - origGz;
          const newZBase = Math.round((eng.getGroundZ(nx, ny) + zOffset) * 100) / 100;

          const patch = { x: nx, y: ny, zBase: newZBase, w: newW, d: newD };
          if (!locked) {
            patch.area = Math.round(newW * newD * floors * 10) / 10;
          }
          this.api.updateVolume(orig.id, patch, { silentUndo: true, sourceView: 'plan' });
          return;
        }

        if (this.dragState.type === 'tmod-draw-rect') {
          let tgt = world;
          if (e.shiftKey) {
            // Lock exact square along active rotated plan axis
            const a = this.dragState.startWorld;
            const r = this._planRotRad();
            const ux = Math.cos(r), uy = -Math.sin(r);
            const vx = Math.sin(r), vy = Math.cos(r);
            const ddx = world.x - a.x, ddy = world.y - a.y;
            const du = ddx * ux + ddy * uy;
            const dv = ddx * vx + ddy * vy;
            const side = Math.max(Math.abs(du), Math.abs(dv));
            const sdu = (du >= 0 ? 1 : -1) * side;
            const sdv = (dv >= 0 ? 1 : -1) * side;
            tgt = { x: a.x + sdu * ux + sdv * vx, y: a.y + sdu * uy + sdv * vy };
          }
          const snapRes = (state.layers.snap !== false && !e.altKey)
            ? this._snapPointToSiteEdges(tgt, state, { orthoRefs: [this.dragState.startWorld] })
            : { x: tgt.x, y: tgt.y, guides: [] };
          this.dragState.currWorld = { x: snapRes.x, y: snapRes.y };
          this.snapGuides = snapRes.guides || [];
          this.render();
          return;
        }

        if (this.dragState.type === 'circ-draw') {
          let p2 = this._snapAnglePoint(this.dragState.p1, world, e.shiftKey);
          if (!e.shiftKey && state.layers.snap !== false && !e.altKey) {
            const snapRes = this._snapPointToSiteEdges(p2, state, { orthoRefs: [this.dragState.p1] });
            p2 = { x: snapRes.x, y: snapRes.y };
            this.snapGuides = snapRes.guides || [];
          } else {
            this.snapGuides = [];
          }
          this.dragState.p2 = p2;
          this.render();
          return;
        }

        if (this.dragState.type === 'tmod-vertex') {
          const k = this.dragState.itemKind || 'terrain';
          const list = k === 'slab' ? (state.slabs || []) : (k === 'canopy' ? (state.canopies || []) : (state.terrainMods || []));
          const mod = list.find(m => m.id === this.dragState.modId);
          if (!mod) return;
          const n = mod.pts.length;
          const orthoRefs = [mod.pts[(this.dragState.idx - 1 + n) % n], mod.pts[(this.dragState.idx + 1) % n]];
          const snapRes = (state.layers.snap !== false && !e.altKey)
            ? this._snapPointToSiteEdges(world, state, { excludeModId: mod.id, orthoRefs })
            : { x: world.x, y: world.y, guides: [] };
          this.snapGuides = snapRes.guides || [];
          const pts = mod.pts.map((p, i) => i === this.dragState.idx ? { x: snapRes.x, y: snapRes.y } : { x: p.x, y: p.y });
          if (k === 'slab') this.api.updateSlab(mod.id, { shape: 'poly', pts }, { silentUndo: true, sourceView: 'plan' });
          else if (k === 'canopy') this.api.updateCanopy(mod.id, { shape: 'poly', pts }, { silentUndo: true, sourceView: 'plan' });
          else this.api.updateTerrainMod(mod.id, { shape: 'poly', pts }, { silentUndo: true, sourceView: 'plan' });
          return;
        }

        if (this.dragState.type === 'tmod-rotate') {
          const d = this.dragState;
          const k = d.itemKind || 'terrain';
          const curAng = Math.atan2(world.y - d.origCenter.y, world.x - d.origCenter.x);
          const deltaPtr = Math.atan2(Math.sin(curAng - d.startPtrAng), Math.cos(curAng - d.startPtrAng));
          let targetRot = d.origRotRad + deltaPtr;
          if (e.shiftKey) {
            const step = Math.PI / 12;
            targetRot = Math.round(targetRot / step) * step;
            this.snapGuides = [];
          } else if (state.layers.snap !== false && !e.altKey) {
            const rs = this._computeRotateSnap({ id: d.modId, x: d.origCenter.x, y: d.origCenter.y, w: d.origW, d: d.origD }, targetRot, state);
            targetRot = rs.ang;
            this.snapGuides = rs.guides || [];
          } else {
            this.snapGuides = [];
          }
          const applyDelta = targetRot - d.origRotRad;
          const c = Math.cos(applyDelta), s = Math.sin(applyDelta);
          const pts = d.origPts.map(p => ({
            x: d.origCenter.x + (p.x - d.origCenter.x) * c - (p.y - d.origCenter.y) * s,
            y: d.origCenter.y + (p.x - d.origCenter.x) * s + (p.y - d.origCenter.y) * c
          }));
          let deg = (targetRot * 180) / Math.PI;
          while (deg > 180) deg -= 360;
          while (deg < -180) deg += 360;
          const patch = { pts, rotDeg: Math.round(deg * 100) / 100 };
          if (k === 'slab') this.api.updateSlab(d.modId, patch, { silentUndo: true, sourceView: 'plan' });
          else if (k === 'canopy') this.api.updateCanopy(d.modId, patch, { silentUndo: true, sourceView: 'plan' });
          else this.api.updateTerrainMod(d.modId, patch, { silentUndo: true, sourceView: 'plan' });
          return;
        }

        if (this.dragState.type === 'tmod-edge-stretch') {
          const d = this.dragState;
          const k = d.itemKind || 'terrain';
          let shiftN = (world.x - d.startWorld.x) * d.nx + (world.y - d.startWorld.y) * d.ny;
          const symmetric = !!(e.altKey || d.altStart) && d.origPts.length === 4;
          if (state.layers.snap !== false && !e.altKey) {
            const es = this._computePadEdgeStretchSnap(d, shiftN, state);
            shiftN = es.shiftN;
            this.snapGuides = es.guides || [];
          } else {
            this.snapGuides = [];
          }
          const oppA = (d.aIdx + 2) % 4;
          const oppB = (d.bIdx + 2) % 4;
          const nextPts = d.origPts.map((p, i) => {
            if (i === d.aIdx || i === d.bIdx) {
              return { x: p.x + shiftN * d.nx, y: p.y + shiftN * d.ny };
            }
            if (symmetric && (i === oppA || i === oppB)) {
              return { x: p.x - shiftN * d.nx, y: p.y - shiftN * d.ny };
            }
            return { x: p.x, y: p.y };
          });
          if (window.GROUNDWORK_SITE_TOOLS.getPolygonStats(nextPts).padArea >= 0.5) {
            if (k === 'slab') this.api.updateSlab(d.modId, { pts: nextPts }, { silentUndo: true, sourceView: 'plan' });
            else if (k === 'canopy') this.api.updateCanopy(d.modId, { pts: nextPts }, { silentUndo: true, sourceView: 'plan' });
            else this.api.updateTerrainMod(d.modId, { pts: nextPts }, { silentUndo: true, sourceView: 'plan' });
          }
          return;
        }

        if (this.dragState.type === 'tmod-move') {
          const k = this.dragState.itemKind || 'terrain';
          const od = this._orthoDelta(world.x - this.dragState.startWorld.x, world.y - this.dragState.startWorld.y, e.shiftKey);
          let dx = od.dx;
          let dy = od.dy;
          if (state.layers.snap !== false && !e.altKey) {
            const snap = this._computePadMoveSnap(this.dragState.origPts, this.dragState.origOBB, this.dragState.modId, dx, dy, state);
            dx = snap.dx;
            dy = snap.dy;
            this.snapGuides = snap.guides || [];
          } else {
            this.snapGuides = [];
          }
          const pts = this.dragState.origPts.map(p => ({ x: p.x + dx, y: p.y + dy }));
          if (k === 'slab') this.api.updateSlab(this.dragState.modId, { pts }, { silentUndo: true, sourceView: 'plan' });
          else if (k === 'canopy') this.api.updateCanopy(this.dragState.modId, { pts }, { silentUndo: true, sourceView: 'plan' });
          else this.api.updateTerrainMod(this.dragState.modId, { pts }, { silentUndo: true, sourceView: 'plan' });
          return;
        }

        if (this.dragState.type === 'circ-move') {
          const od = this._orthoDelta(world.x - this.dragState.startWorld.x, world.y - this.dragState.startWorld.y, e.shiftKey);
          let dx = od.dx;
          let dy = od.dy;
          const o = this.dragState.orig;
          if (state.layers.snap !== false && !e.altKey) {
            const snap = this._computeMoveSnap(dx, dy, state, {
              id: this.dragState.circId,
              x: o.x, y: o.y, w: o.length, d: o.width, rot: o.rot
            });
            dx = snap.dx;
            dy = snap.dy;
            this.snapGuides = snap.guides || [];
          } else {
            this.snapGuides = [];
          }
          this.api.updateCirculation(this.dragState.circId, { x: o.x + dx, y: o.y + dy }, { silentUndo: true, sourceView: 'plan' });
          return;
        }

        if (this.dragState.type === 'circ-rotate') {
          const circ = (state.circulations || []).find(c => c.id === this.dragState.circId);
          if (!circ) return;
          let ang = Math.atan2(world.y - circ.y, world.x - circ.x);
          if (e.shiftKey) {
            const step = Math.PI / 12;
            ang = Math.round(ang / step) * step;
            this.snapGuides = [];
          } else if (state.layers.snap !== false && !e.altKey) {
            const rs = this._computeRotateSnap({ ...circ, w: circ.length, d: circ.width }, ang, state);
            ang = rs.ang;
            this.snapGuides = rs.guides || [];
          } else {
            this.snapGuides = [];
          }
          this.api.updateCirculation(circ.id, { rot: ang }, { silentUndo: true, sourceView: 'plan' });
          return;
        }

        if (this.dragState.type === 'circ-resize') {
          const orig = this.dragState.origCirc;
          const symmetric = !!(e.altKey || this.dragState.altStart);
          const dx = world.x - orig.x;
          const dy = world.y - orig.y;
          const c = Math.cos(orig.rot || 0);
          const s = Math.sin(orig.rot || 0);
          const lx = dx * c + dy * s;
          const ly = -dx * s + dy * c;
          const h = this.dragState.handle;
          const uW0 = -orig.length * 0.5, uE0 = orig.length * 0.5;
          const vS0 = -orig.width * 0.5, vN0 = orig.width * 0.5;
          let newL = orig.length;
          let newW = orig.width;
          if (symmetric) {
            if (h.includes('e') || h.includes('w')) newL = Math.max(1.2, Math.abs(lx) * 2);
            if (h.includes('n') || h.includes('s')) newW = Math.max(0.9, Math.abs(ly) * 2);
          } else {
            if (h.includes('e')) newL = Math.max(1.2, lx - uW0);
            else if (h.includes('w')) newL = Math.max(1.2, uE0 - lx);
            if (h.includes('n')) newW = Math.max(0.9, ly - vS0);
            else if (h.includes('s')) newW = Math.max(0.9, vN0 - ly);
          }
          let cu = 0, cv = 0;
          if (!symmetric) {
            if (h.includes('e')) cu = uW0 + newL * 0.5;
            else if (h.includes('w')) cu = uE0 - newL * 0.5;
            if (h.includes('n')) cv = vS0 + newW * 0.5;
            else if (h.includes('s')) cv = vN0 - newW * 0.5;
          }
          this.api.updateCirculation(orig.id, {
            x: orig.x + cu * c - cv * s,
            y: orig.y + cu * s + cv * c,
            length: newL,
            width: newW
          }, { silentUndo: true, sourceView: 'plan' });
          return;
        }

        if (this.dragState.type === 'sec-move') {
          if (this.dragState.startPos && Math.hypot(pos.x - this.dragState.startPos.x, pos.y - this.dragState.startPos.y) < 4) return;
          this.dragState.startPos = null;
          const dx = world.x - this.dragState.startWorld.x;
          const dy = world.y - this.dragState.startWorld.y;
          const op = this.dragState.origPlane;
          const patch = {
            cx: Math.round((op.cx + dx) * 100) / 100,
            cy: Math.round((op.cy + dy) * 100) / 100
          };
          if (op.kind === 'aligned' && Array.isArray(op.points)) {
            patch.points = op.points.map(q => ({
              x: Math.round((q.x + dx) * 100) / 100,
              y: Math.round((q.y + dy) * 100) / 100
            }));
          }
          this.api.updateActivePlane(patch, { sourceView: 'plan', silentUndo: true });
          return;
        }

        if (this.dragState.type === 'sec-vert-drag') {
          const op = this.dragState.origPlane;
          const pts = (op.points || []).map(q => ({ ...q }));
          const idx = this.dragState.vertIdx;
          if (pts[idx]) {
            pts[idx] = { x: Math.round(world.x * 100) / 100, y: Math.round(world.y * 100) / 100 };
            const sum = pts.reduce((acc, q) => ({ x: acc.x + q.x, y: acc.y + q.y }), { x: 0, y: 0 });
            this.api.updateActivePlane({
              points: pts,
              cx: Math.round((sum.x / pts.length) * 100) / 100,
              cy: Math.round((sum.y / pts.length) * 100) / 100
            }, { sourceView: 'plan', silentUndo: true });
          }
          return;
        }

        if (this.dragState.type === 'sec-offset-drag') {
          const d = this.dragState;
          const dPerp = (world.x - d.startWorld.x) * d.vx0 + (world.y - d.startWorld.y) * d.vy0;
          const nextOffsets = d.origPlane.offsets.slice();
          nextOffsets[d.segIdx] = Math.round((d.origOffset + dPerp) * 100) / 100;
          this.api.updateActivePlane({ offsets: nextOffsets }, { sourceView: 'plan', silentUndo: true });
          return;
        }

        if (this.dragState.type === 'sec-jog-drag') {
          const d = this.dragState;
          const dAlong = (world.x - d.startWorld.x) * d.tx0 + (world.y - d.startWorld.y) * d.ty0;
          const nextBreaks = d.origPlane.breaks.slice();
          let nextVal = Math.round((d.origBreak + dAlong) * 100) / 100;
          const prevB = d.breakIdx > 0 ? nextBreaks[d.breakIdx - 1] + 0.5 : -Infinity;
          const nxtB = d.breakIdx < nextBreaks.length - 1 ? nextBreaks[d.breakIdx + 1] - 0.5 : Infinity;
          nextVal = Math.max(prevB, Math.min(nxtB, nextVal));
          nextBreaks[d.breakIdx] = nextVal;
          this.api.updateActivePlane({ breaks: nextBreaks }, { sourceView: 'plan', silentUndo: true });
          return;
        }

        if (this.dragState.type === 'sec-rotate') {
          if (this.dragState.startPos && Math.hypot(pos.x - this.dragState.startPos.x, pos.y - this.dragState.startPos.y) < 4) return;
          this.dragState.startPos = null;
          const orig = this.dragState.origPlane;
          let deg = Math.atan2(world.y - orig.cy, world.x - orig.cx) * 180 / Math.PI;
          if (this.dragState.handle === 'a') deg += 180;
          if (e.shiftKey) deg = Math.round(deg / 15) * 15;
          const patch = { angleDeg: deg };
          if (orig.kind === 'aligned' && Array.isArray(orig.points)) {
            const dRad = (deg - (orig.angleDeg || 0)) * Math.PI / 180;
            const c = Math.cos(dRad), s = Math.sin(dRad);
            patch.points = orig.points.map(q => {
              const rx = q.x - orig.cx, ry = q.y - orig.cy;
              return {
                x: Math.round((orig.cx + rx * c - ry * s) * 100) / 100,
                y: Math.round((orig.cy + rx * s + ry * c) * 100) / 100
              };
            });
          }
          this.api.updateActivePlane(patch, { sourceView: 'plan', silentUndo: true });
          return;
        }

        if (this.dragState.type === 'sec-draw') {
          this.dragState.p2 = this._snapAnglePoint(this.dragState.p1, world, e.shiftKey);
          this.render();
          return;
        }

        if (this.dragState.type === 'marquee') {
          this.dragState.currPos = pos;
          this.render();
        }
      });

      this.canvas.addEventListener('pointerup', (e) => {
        if (!this.dragState) return;
        if (this.dragState.type === 'pen-handle' && this.penDraft) {
          this.penDraft.draggingHandle = false;
        }
        if (this.dragState.type === 'pen-convert-anchor') {
          const st = this.api.getState();
          const ann = (st.annotations || []).find(a => a.id === this.dragState.annId);
          if (ann && ann.anchors && ann.anchors[this.dragState.idx]) {
            if (!this.dragState.dragged) {
              const anchors = ann.anchors.map(a => ({ ...a }));
              anchors[this.dragState.idx] = { ...anchors[this.dragState.idx], inX: 0, inY: 0, outX: 0, outY: 0 };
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
                p1: { x: next[0].x, y: next[0].y },
                p2: { x: next[next.length - 1].x, y: next[next.length - 1].y }
              }, { forceSidebar: true });
            } else if (this.dragState.action === 'resume' && !ann.closed) {
              let nextAnchors = ann.anchors.map(a => ({ ...a }));
              if (this.dragState.idx === 0) {
                nextAnchors = nextAnchors.reverse().map(a => ({
                  ...a,
                  inX: a.outX || 0, inY: a.outY || 0,
                  outX: a.inX || 0, outY: a.inY || 0
                }));
              }
              const lastA = nextAnchors[nextAnchors.length - 1];
              this.penDraft = {
                resumeAnnId: ann.id,
                anchors: nextAnchors,
                cursor: { x: lastA.x, y: lastA.y },
                draggingHandle: false
              };
            }
          }
        }
        if (this.dragState.type === 'line-endpoint' && !this.dragState.moved) {
          this.api.refreshAll({ forceSidebar: true });
        }
        if (this.dragState.type === 'line-draw' && this.lineDraft) {
          if (this.lineDraft.moved) {
            const p2 = this.lineDraft.p2;
            if (Math.hypot(p2.x - this.lineDraft.p1.x, p2.y - this.lineDraft.p1.y) > 0.25) {
              this.api.addAnnotation({
                type: 'line',
                view: 'plan',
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
        }
        if (this.dragState.type === 'sec-draw') {
          const p1 = this.dragState.p1;
          const p2 = this.dragState.p2 || p1;
          const dist = Math.hypot(p2.x - p1.x, p2.y - p1.y);
          if (dist > 2) {
            const cx = (p1.x + p2.x) * 0.5;
            const cy = (p1.y + p2.y) * 0.5;
            const angleDeg = Math.atan2(p2.y - p1.y, p2.x - p1.x) * 180 / Math.PI;
            if (this.dragState.mode === 'offset') {
              this.api.addSectionPlane({ kind: 'offset', cx, cy, angleDeg, breaks: [0], offsets: [0, 12], enabled: true });
            } else {
              this.api.addSectionPlane({ kind: 'straight', cx, cy, angleDeg, enabled: true });
            }
            this.api.setTool('select');
          }
        }
        if (this.dragState.type === 'tmod-draw-rect') {
          const a = this.dragState.startWorld;
          const b = this.dragState.currWorld;
          const r = this._planRotRad();
          const ux = Math.cos(r), uy = -Math.sin(r);
          const vx = Math.sin(r), vy = Math.cos(r);
          const ddx = b.x - a.x, ddy = b.y - a.y;
          const du = ddx * ux + ddy * uy;
          const dv = ddx * vx + ddy * vy;
          if (Math.abs(du) > 0.6 && Math.abs(dv) > 0.6) {
            const p0 = { x: a.x, y: a.y };
            const p1 = { x: a.x + du * ux, y: a.y + du * uy };
            const p2 = { x: a.x + du * ux + dv * vx, y: a.y + du * uy + dv * vy };
            const p3 = { x: a.x + dv * vx, y: a.y + dv * vy };
            const pts = (du * dv >= 0) ? [p0, p1, p2, p3] : [p0, p3, p2, p1];
            const rotDeg = Math.round((-(this.api.getState().planRotationDeg || 0)) * 10) / 10;
            const tk = this.dragState.toolKind || 'terrain';
            if (tk === 'slab') {
              this.api.addSlab({ shape: 'rect', pts, rotDeg });
            } else if (tk === 'canopy') {
              this.api.addCanopy({ shape: 'rect', pts, rotDeg });
            } else if (tk === 'terrace') {
              this.api.addTerrainMod({ shape: 'rect', pts, rotDeg, mode: 'terrace', planted: true, plantStyle: 'terrace', retainingWalls: false, batterSlope: 1.8 });
            } else {
              this.api.addTerrainMod({ shape: 'rect', pts, rotDeg, mode: 'flatten', retainingWalls: false });
            }
            this.api.setTool('select');
          }
        }
        if (this.dragState.type === 'circ-draw') {
          const p1 = this.dragState.p1;
          const p2 = this.dragState.p2;
          const len = Math.hypot(p2.x - p1.x, p2.y - p1.y);
          if (len >= 1.2) {
            const kind = this.dragState.kind;
            this.api.addCirculation({
              kind,
              x: (p1.x + p2.x) * 0.5,
              y: (p1.y + p2.y) * 0.5,
              length: len,
              width: kind === 'stair' ? 2.0 : 1.8,
              rot: Math.atan2(p2.y - p1.y, p2.x - p1.x),
              autoTerrainZ: true
            });
            this.api.setTool('select');
          }
        }
        if (this.dragState.type === 'marquee') {
          const s0 = this.dragState.startPos;
          const s1 = this.dragState.currPos;
          const rx0 = Math.min(s0.x, s1.x), rx1 = Math.max(s0.x, s1.x);
          const ry0 = Math.min(s0.y, s1.y), ry1 = Math.max(s0.y, s1.y);
          const isWindow = s1.x >= s0.x;
          if (rx1 - rx0 > 5 && ry1 - ry0 > 5) {
            const st = this.api.getState();
            const eng = window.GROUNDWORK_ENGINE;
            const siteTools = window.GROUNDWORK_SITE_TOOLS;
            const matchPts = (pts) => {
              if (!pts || !pts.length) return false;
              const sPts = pts.map(p => this.worldToScreen(p.x, p.y));
              return isWindow
                ? siteTools.rectContainsAllPoints(sPts, rx0, rx1, ry0, ry1)
                : siteTools.rectIntersectsPolygon(sPts, rx0, rx1, ry0, ry1);
            };
            const matchPolyOrOpen = (pts) => {
              if (!pts || !pts.length) return false;
              const sPts = pts.map(p => this.worldToScreen(p.x, p.y));
              if (isWindow) return siteTools.rectContainsAllPoints(sPts, rx0, rx1, ry0, ry1);
              for (const sp of sPts) {
                if (sp.x >= rx0 && sp.x <= rx1 && sp.y >= ry0 && sp.y <= ry1) return true;
              }
              for (let i = 0; i < sPts.length - 1; i++) {
                if (siteTools.rectIntersectsSegment(sPts[i].x, sPts[i].y, sPts[i + 1].x, sPts[i + 1].y, rx0, rx1, ry0, ry1)) return true;
              }
              return false;
            };
            const hits = {
              volumes: st.volumes.filter(v => matchPts(eng.getFootprintCorners(v, st.useGross))).map(v => v.id),
              terrain: (st.terrainMods || []).filter(m => matchPts(m.pts)).map(m => m.id),
              slab: (st.slabs || []).filter(s => matchPts(s.pts)).map(s => s.id),
              canopy: (st.canopies || []).filter(cn => matchPts(cn.pts)).map(cn => cn.id),
              circulation: (st.circulations || []).filter(cItem => matchPts(siteTools.getCirculationCorners(cItem))).map(cItem => cItem.id),
              tree: (st.placedTrees || []).filter(t => {
                const sp = this.worldToScreen(t.x, t.y);
                return sp.x >= rx0 && sp.x <= rx1 && sp.y >= ry0 && sp.y <= ry1;
              }).map(t => t.id),
              waterway: (st.waterways || []).filter(w => matchPolyOrOpen(w.pts)).map(w => w.id),
              waternode: (st.waterNodes || []).filter(n => {
                const sp = this.worldToScreen(n.x, n.y);
                return sp.x >= rx0 && sp.x <= rx1 && sp.y >= ry0 && sp.y <= ry1;
              }).map(n => n.id),
              annotation: (st.annotations || []).filter(a => a.view === 'plan' && (a.type === 'text' ? matchPts([{ x: a.x, y: a.y }]) : matchPolyOrOpen([a.p1, a.p2]))).map(a => a.id),
              dim: (st.dimensions || []).filter(d => d.view === 'plan' && matchPolyOrOpen([d.p1, d.p2])).map(d => d.id)
            };
            this.api.setMultiSelection(hits, !!this.dragState.shiftKey);
          }
        }
        if (this.dragState.type === 'move' && !this.dragState.moved && !this.dragState.shiftKey) {
          const st = this.api.getState();
          if (this.dragState.wasAlreadySelected && st.selectedIds.length > 1) {
            this.api.selectVolume(this.dragState.primaryId, false);
          }
        }
        try { this.canvas.releasePointerCapture(e.pointerId); } catch (_) {}
        this.dragState = null;
        this.snapGuides = [];
        this.render();
      });

      // Drag-and-drop from Program Dock
      this.canvas.addEventListener('dragover', (e) => { e.preventDefault(); });
      this.canvas.addEventListener('drop', (e) => {
        e.preventDefault();
        const spaceId = e.dataTransfer.getData('text/plain');
        if (!spaceId) return;
        const pos = this._getPointerPos(e);
        const world = this.screenToWorld(pos.x, pos.y);
        this.api.placeSpaceAt(spaceId, world.x, world.y);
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

    _orthoDelta(dx, dy, shiftKey) {
      if (!shiftKey) return { dx, dy };
      const r = this._planRotRad();
      const ux = Math.cos(r), uy = -Math.sin(r);
      const vx = Math.sin(r), vy = Math.cos(r);
      const du = dx * ux + dy * uy;
      const dv = dx * vx + dy * vy;
      if (Math.abs(du) >= Math.abs(dv)) {
        return { dx: du * ux, dy: du * uy };
      }
      return { dx: dv * vx, dy: dv * vy };
    }

    _snapAnglePoint(origin, target, shiftKey) {
      if (!shiftKey || !origin) return { x: target.x, y: target.y };
      const dx = target.x - origin.x;
      const dy = target.y - origin.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 1e-6) return { x: target.x, y: target.y };
      const step = Math.PI * 0.5; // 90 deg strict Horizontal/Vertical Ortho aligned to active rotated Plan axis
      const baseAng = -this._planRotRad();
      const ang = baseAng + Math.round((Math.atan2(dy, dx) - baseAng) / step) * step;
      return { x: origin.x + Math.cos(ang) * dist, y: origin.y + Math.sin(ang) * dist };
    }

    _updateCursorStyle(sx, sy, hitVol) {
      const state = this.api.getState();
      const prevHintKey = this.hoverPenHint ? `${this.hoverPenHint.badge}:${Math.round(this.hoverPenHint.x)}:${Math.round(this.hoverPenHint.y)}` : '';
      let nextHint = null;
      if (state.tool === 'line' && !this.penDraft) {
        const ep = this._hitTestSelectedLineEndpoint(sx, sy);
        if (ep && ep.ann && ep.handleKind === 'anchor' && Number.isInteger(ep.idx)) {
          const isOpenEnd = !ep.ann.closed && (ep.idx === 0 || ep.idx === ep.ann.anchors.length - 1);
          nextHint = { x: sx, y: sy, badge: isOpenEnd ? '◇' : '−' };
        } else if (ep && (ep.handleKind === 'in' || ep.handleKind === 'out')) {
          nextHint = { x: sx, y: sy, badge: '●' };
        } else {
          const selAnn = this._getEditableLineAnnotation(state);
          let seg = (selAnn && selAnn.anchors && selAnn.anchors.length >= 2) ? this._hitTestLineSegment(selAnn, sx, sy, 9) : null;
          if (!seg && state.layers.annotations) {
            const cands = (state.annotations || [])
              .filter(a => a.view === 'plan' && a.type === 'line' && a.anchors && a.anchors.length >= 2);
            for (let i = cands.length - 1; i >= 0; i--) {
              seg = this._hitTestLineSegment(cands[i], sx, sy, 8);
              if (seg) break;
            }
          }
          if (seg) nextHint = { x: sx, y: sy, badge: '+' };
        }
      }
      this.hoverPenHint = nextHint;
      const nextHintKey = nextHint ? `${nextHint.badge}:${Math.round(nextHint.x)}:${Math.round(nextHint.y)}` : '';
      if (prevHintKey !== nextHintKey) this.render();

      if (this.spaceHeld) { this.canvas.style.cursor = 'grab'; return; }
      if (state.tool === 'text') { this.canvas.style.cursor = 'text'; return; }
      if (state.tool === 'line') {
        this.canvas.style.cursor = nextHint ? 'pointer' : 'crosshair';
        return;
      }
      if (state.tool === 'dimension' || state.tool === 'section' || state.tool === 'terrain' || state.tool === 'terrace' || state.tool === 'slab' || state.tool === 'canopy' || state.tool === 'water' || state.tool === 'tree') {
        this.canvas.style.cursor = 'crosshair';
        return;
      }
      if (this.northArrowBox && Math.hypot(sx - this.northArrowBox.cx, sy - this.northArrowBox.cy) <= this.northArrowBox.r + 4) {
        this.canvas.style.cursor = 'pointer';
        return;
      }
      if (this._hitTestSelectedDimEndpoint(sx, sy) || this._hitTestSelectedLineEndpoint(sx, sy)) {
        this.canvas.style.cursor = 'pointer';
        return;
      }
      if (this._isSectionActive(state)) {
        const sh = this._hitTestSectionHandles(sx, sy, true);
        if (sh) {
          this.canvas.style.cursor = (sh === 'center' || sh === 'body') ? 'move' : 'pointer';
          return;
        }
      }
      if (state.selectedItem && state.selectedItem.kind === 'terrain' && this._hitTestTerrainModHandles(sx, sy)) {
        this.canvas.style.cursor = 'pointer';
        return;
      }
      if (state.selectedItem && state.selectedItem.kind === 'circulation' && this._hitTestCircHandles(sx, sy)) {
        this.canvas.style.cursor = 'pointer';
        return;
      }
      if (this._hitTestHandles(sx, sy)) { this.canvas.style.cursor = 'pointer'; return; }
      if (this._hitTestDimTextBox(sx, sy) || this._hitTestSectionTextBoxes(sx, sy) ||
          this._hitTestWaterNode(sx, sy) || this._hitTestWaterwayVertex(sx, sy)) {
        this.canvas.style.cursor = 'pointer';
        return;
      }
      if (state.layers.annotations && this._hitTestAnnotations(sx, sy)) {
        this.canvas.style.cursor = 'move';
        return;
      }
      const wPos = this.screenToWorld(sx, sy);
      if (hitVol || this._hitTestPlacedTree(sx, sy) || this._hitTestCirculationBody(wPos.x, wPos.y) || this._hitTestTerrainModBody(wPos.x, wPos.y) ||
          (state.tool === 'select' && this._hitTestWaterwayBody(wPos.x, wPos.y))) {
        this.canvas.style.cursor = 'move';
        return;
      }
      this.canvas.style.cursor = 'default';
    }

    _isSectionActive(state) {
      return !!(
        (state.selectedItem && state.selectedItem.kind === 'section') ||
        state.tool === 'section' ||
        (this.dragState && this.dragState.type && this.dragState.type.startsWith('sec-'))
      );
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
      if (!state.selectedItem || state.selectedItem.kind !== 'dim') return null;
      const dim = state.dimensions.find(d => d.id === state.selectedItem.id && d.view === 'plan');
      if (!dim) return null;
      const s1 = this.worldToScreen(dim.p1.x, dim.p1.y);
      const s2 = this.worldToScreen(dim.p2.x, dim.p2.y);
      if (Math.hypot(sx - s1.x, sy - s1.y) <= 9) return { dim, endpoint: 'p1' };
      if (Math.hypot(sx - s2.x, sy - s2.y) <= 9) return { dim, endpoint: 'p2' };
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
      this.penDraft = null;
      if (resumeId) {
        this.api.updateAnnotation(resumeId, {
          anchors,
          closed: !!closed,
          p1: { x: anchors[0].x, y: anchors[0].y },
          p2: { x: anchors[anchors.length - 1].x, y: anchors[anchors.length - 1].y }
        }, { forceSidebar: true });
        this.api.selectItem('line', resumeId);
        this.selectedAnchor = { annId: resumeId, idx: anchors.length - 1 };
        this.render();
        return;
      }
      const ann = this.api.addAnnotation({
        type: 'line',
        view: 'plan',
        anchors,
        closed: !!closed,
        p1: { x: anchors[0].x, y: anchors[0].y },
        p2: { x: anchors[anchors.length - 1].x, y: anchors[anchors.length - 1].y },
        startCap: 'none',
        endCap: closed ? 'none' : 'none',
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
      if (!state || !state.layers.annotations) return null;
      if (state.selectedItem && state.selectedItem.kind === 'line') {
        return (state.annotations || []).find(a => a.id === state.selectedItem.id && a.view === 'plan') || null;
      }
      const ms = state.multiSelected && state.multiSelected.annotation;
      if (Array.isArray(ms) && ms.length === 1) {
        return (state.annotations || []).find(a => a.id === ms[0] && a.view === 'plan' && a.type === 'line') || null;
      }
      return null;
    }

    _splitCubicPlan(a, b, t) {
      const clampedT = Math.max(0.05, Math.min(0.95, t));
      const mt = 1 - clampedT;
      const p0x = a.x, p0y = a.y;
      const p1x = a.x + (a.outX || 0), p1y = a.y + (a.outY || 0);
      const p2x = b.x + (b.inX || 0), p2y = b.y + (b.inY || 0);
      const p3x = b.x, p3y = b.y;
      const q0x = mt * p0x + clampedT * p1x, q0y = mt * p0y + clampedT * p1y;
      const q1x = mt * p1x + clampedT * p2x, q1y = mt * p1y + clampedT * p2y;
      const q2x = mt * p2x + clampedT * p3x, q2y = mt * p2y + clampedT * p3y;
      const r0x = mt * q0x + clampedT * q1x, r0y = mt * q0y + clampedT * q1y;
      const r1x = mt * q1x + clampedT * q2x, r1y = mt * q1y + clampedT * q2y;
      const sx = mt * r0x + clampedT * r1x, sy = mt * r0y + clampedT * r1y;
      return {
        aOutX: q0x - p0x,
        aOutY: q0y - p0y,
        mid: {
          x: sx,
          y: sy,
          inX: r0x - sx,
          inY: r0y - sy,
          outX: r1x - sx,
          outY: r1y - sy
        },
        bInX: q2x - p3x,
        bInY: q2y - p3y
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
        const p0 = this.worldToScreen(a.x, a.y);
        const c1 = this.worldToScreen(a.x + (a.outX || 0), a.y + (a.outY || 0));
        const c2 = this.worldToScreen(b.x + (b.inX || 0), b.y + (b.inY || 0));
        const p3 = this.worldToScreen(b.x, b.y);
        let prev = p0;
        for (let s = 1; s <= steps; s++) {
          const t = s / steps, mt = 1 - t;
          const qx = mt * mt * mt * p0.x + 3 * mt * mt * t * c1.x + 3 * mt * t * t * c2.x + t * t * t * p3.x;
          const qy = mt * mt * mt * p0.y + 3 * mt * mt * t * c1.y + 3 * mt * t * t * c2.y + t * t * t * p3.y;
          const dist = this._distPointToSegment(sx, sy, prev.x, prev.y, qx, qy);
          if (dist <= tol && (!best || dist < best.dist)) {
            const tPrev = (s - 1) / steps;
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

    _insertAnchorOnPlanPath(ann, segIdx, t, forceSidebar = false) {
      if (!ann || !ann.anchors || ann.anchors.length < 2) return null;
      const anchors = ann.anchors.map(a => ({ ...a }));
      const nextIdx = (segIdx + 1) % anchors.length;
      const a = anchors[segIdx];
      const b = anchors[nextIdx];
      const split = this._splitCubicPlan(a, b, t);
      a.outX = split.aOutX;
      a.outY = split.aOutY;
      b.inX = split.bInX;
      b.inY = split.bInY;
      const insIdx = segIdx + 1;
      anchors.splice(insIdx, 0, split.mid);
      this.api.selectItem('line', ann.id);
      this.selectedAnchor = { annId: ann.id, idx: insIdx };
      this.api.updateAnnotation(ann.id, {
        anchors,
        p1: { x: anchors[0].x, y: anchors[0].y },
        p2: { x: anchors[anchors.length - 1].x, y: anchors[anchors.length - 1].y }
      }, { forceSidebar });
      return insIdx;
    }

    _toggleAnchorSmoothPlan(ann, idx) {
      if (!ann || !ann.anchors || idx < 0 || idx >= ann.anchors.length) return;
      const anchors = ann.anchors.map(a => ({ ...a }));
      const cur = anchors[idx];
      const hasHandles = Math.hypot(cur.inX || 0, cur.inY || 0) > 0.05 || Math.hypot(cur.outX || 0, cur.outY || 0) > 0.05;
      if (hasHandles) {
        cur.inX = 0; cur.inY = 0; cur.outX = 0; cur.outY = 0;
      } else {
        const n = anchors.length;
        const prev = anchors[ann.closed ? (idx - 1 + n) % n : Math.max(0, idx - 1)];
        const nxt = anchors[ann.closed ? (idx + 1) % n : Math.min(n - 1, idx + 1)];
        const tx = (nxt.x - prev.x) * 0.25;
        const ty = (nxt.y - prev.y) * 0.25;
        cur.inX = -tx; cur.inY = -ty; cur.outX = tx; cur.outY = ty;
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
        p1: { x: next[0].x, y: next[0].y },
        p2: { x: next[next.length - 1].x, y: next[next.length - 1].y }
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
          const sp = this.worldToScreen(a.x, a.y);
          const dA = Math.hypot(sx - sp.x, sy - sp.y);
          if (dA <= 7 && (!bestAnchor || dA < bestAnchor.dist)) {
            bestAnchor = { ann, handleKind: 'anchor', idx: i, dist: dA };
          }
          if (Math.hypot(a.inX || 0, a.inY || 0) > 0.05) {
            const si = this.worldToScreen(a.x + a.inX, a.y + a.inY);
            const dI = Math.hypot(sx - si.x, sy - si.y);
            if (dI <= 6 && (!bestHandle || dI < bestHandle.dist)) {
              bestHandle = { ann, handleKind: 'in', idx: i, dist: dI };
            }
          }
          if (Math.hypot(a.outX || 0, a.outY || 0) > 0.05) {
            const so = this.worldToScreen(a.x + a.outX, a.y + a.outY);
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
      const s1 = this.worldToScreen(ann.p1.x, ann.p1.y);
      const s2 = this.worldToScreen(ann.p2.x, ann.p2.y);
      if (Math.hypot(sx - s1.x, sy - s1.y) <= 9) return { ann, endpoint: 'p1' };
      if (Math.hypot(sx - s2.x, sy - s2.y) <= 9) return { ann, endpoint: 'p2' };
      return null;
    }

    _hitTestAnnotations(sx, sy) {
      const state = this.api.getState();
      if (!state.layers.annotations) return null;
      for (let i = this.annHitBoxes.length - 1; i >= 0; i--) {
        const b = this.annHitBoxes[i];
        if (sx >= b.x && sx <= b.x + b.w && sy >= b.y && sy <= b.y + b.h) {
          const ann = state.annotations.find(a => a.id === b.id);
          if (ann) return { kind: 'text', ann };
        }
      }
      const lines = state.annotations
        .filter(a => a.view === 'plan' && a.type === 'line')
        .sort((a, b) => ((a.front !== false ? 1 : 0) - (b.front !== false ? 1 : 0)) || ((a.zOrder || 0) - (b.zOrder || 0)));
      for (let i = lines.length - 1; i >= 0; i--) {
        const ann = lines[i];
        if (ann.anchors && ann.anchors.length >= 2) {
          const nSeg = ann.closed ? ann.anchors.length : ann.anchors.length - 1;
          const sampledScr = [];
          for (let k = 0; k < nSeg; k++) {
            const a = ann.anchors[k];
            const b = ann.anchors[(k + 1) % ann.anchors.length];
            const p0 = this.worldToScreen(a.x, a.y);
            const c1 = this.worldToScreen(a.x + (a.outX || 0), a.y + (a.outY || 0));
            const c2 = this.worldToScreen(b.x + (b.inX || 0), b.y + (b.inY || 0));
            const p3 = this.worldToScreen(b.x, b.y);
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
        const s1 = this.worldToScreen(ann.p1.x, ann.p1.y);
        const s2 = this.worldToScreen(ann.p2.x, ann.p2.y);
        if (this._distPointToSegment(sx, sy, s1.x, s1.y, s2.x, s2.y) <= 6) {
          return { kind: 'line', ann };
        }
      }
      return null;
    }

    _hitTestSectionTextBoxes(sx, sy) {
      for (let i = this.sectionTextBoxes.length - 1; i >= 0; i--) {
        const b = this.sectionTextBoxes[i];
        if (sx >= b.x && sx <= b.x + b.w && sy >= b.y && sy <= b.y + b.h) return b;
      }
      return null;
    }

    _hitTestVolume(wx, wy) {
      const state = this.api.getState();
      const sorted = [...state.volumes].sort((a, b) => (b.zOrder || 0) - (a.zOrder || 0));
      for (const vol of sorted) {
        if (window.GROUNDWORK_ENGINE.pointInFootprint(wx, wy, vol, state.useGross)) {
          return vol;
        }
      }
      return null;
    }

    _getHandlesForVolume(vol, useGross) {
      const dims = window.GROUNDWORK_ENGINE.getEffectiveDims(vol, useGross);
      const hw = dims.w * 0.5;
      const hd = dims.d * 0.5;
      const c = Math.cos(vol.rot || 0);
      const s = Math.sin(vol.rot || 0);
      const toScreen = (lx, ly) => {
        const wx = vol.x + lx * c - ly * s;
        const wy = vol.y + lx * s + ly * c;
        return this.worldToScreen(wx, wy);
      };
      const rotOffset = Math.max(14 / this.cam.pxPerM, 1.5);
      return [
        { kind: 'n', ...toScreen(0, hd) },
        { kind: 's', ...toScreen(0, -hd) },
        { kind: 'e', ...toScreen(hw, 0) },
        { kind: 'w', ...toScreen(-hw, 0) },
        { kind: 'ne', ...toScreen(hw, hd) },
        { kind: 'nw', ...toScreen(-hw, hd) },
        { kind: 'se', ...toScreen(hw, -hd) },
        { kind: 'sw', ...toScreen(-hw, -hd) },
        { kind: 'rotate', ...toScreen(0, hd + rotOffset), anchor: toScreen(0, hd) }
      ];
    }

    _hitTestHandles(sx, sy) {
      const state = this.api.getState();
      if (state.selectedIds.length === 0) return null;
      const vol = this.api.getVolume(state.selectedIds[0]);
      if (!vol) return null;
      const handles = this._getHandlesForVolume(vol, state.useGross);
      for (const h of handles) {
        if (Math.hypot(sx - h.x, sy - h.y) <= 10) {
          return { id: vol.id, kind: h.kind };
        }
      }
      return null;
    }

    _commitAlignedSectionDraft() {
      const pts = (this.secPolyDraft || []).map(p => ({ x: Math.round(p.x * 100) / 100, y: Math.round(p.y * 100) / 100 }));
      this.secPolyDraft = [];
      if (pts.length < 3) {
        this.render();
        return;
      }
      const sum = pts.reduce((acc, q) => ({ x: acc.x + q.x, y: acc.y + q.y }), { x: 0, y: 0 });
      const cx = Math.round((sum.x / pts.length) * 100) / 100;
      const cy = Math.round((sum.y / pts.length) * 100) / 100;
      const first = pts[0], last = pts[pts.length - 1];
      const angleDeg = Math.round(Math.atan2(last.y - first.y, last.x - first.x) * 180 / Math.PI * 10) / 10;
      this.api.addSectionPlane({ kind: 'aligned', cx, cy, angleDeg, points: pts, enabled: true });
      this.api.setTool('select');
    }

    _hitTestSectionHandles(sx, sy, onlyWhenActive) {
      const state = this.api.getState();
      if (state.layers.sectionLines === false) return null;
      if (onlyWhenActive && !this._isSectionActive(state)) return null;
      const plane = this.api.getActivePlane();
      if (!plane) return null;

      if (this._isSectionActive(state)) {
        for (const h of (this._secVertHandles || [])) {
          if (Math.hypot(sx - h.x, sy - h.y) <= 9) return { kind: 'sec-vert', vertIdx: h.vertIdx };
        }
        for (const h of (this._secOffsetHandles || [])) {
          if (Math.hypot(sx - h.x, sy - h.y) <= 10) return { kind: 'sec-offset', segIdx: h.segIdx };
        }
        for (const h of (this._secJogHandles || [])) {
          if (Math.hypot(sx - h.x, sy - h.y) <= 10) return { kind: 'sec-jog', breakIdx: h.breakIdx };
        }
      }

      const basis = window.GROUNDWORK_ENGINE.getPlaneBasis(plane);
      const ptsW = basis.polylineWorld && basis.polylineWorld.length >= 2
        ? basis.polylineWorld
        : [
          { x: basis.cx - 65 * basis.tx, y: basis.cy - 65 * basis.ty },
          { x: basis.cx + 65 * basis.tx, y: basis.cy + 65 * basis.ty }
        ];
      const scrPts = ptsW.map(p => this.worldToScreen(p.x, p.y));
      const pA = scrPts[0];
      const pB = scrPts[scrPts.length - 1];
      const pC = this.worldToScreen(plane.cx, plane.cy);
      if (Math.hypot(sx - pC.x, sy - pC.y) <= 10) return 'center';
      if (plane.kind !== 'aligned') {
        if (Math.hypot(sx - pA.x, sy - pA.y) <= 12) return 'a';
        if (Math.hypot(sx - pB.x, sy - pB.y) <= 12) return 'b';
      }
      for (let i = 0; i < scrPts.length - 1; i++) {
        if (this._distPointToSegment(sx, sy, scrPts[i].x, scrPts[i].y, scrPts[i + 1].x, scrPts[i + 1].y) <= 6) {
          return 'body';
        }
      }
      return null;
    }

    _targetDpr() {
      const st = this.api.getState();
      const cap = st.renderMode === 'presentation' ? 2 : 1.25;
      return Math.min(window.devicePixelRatio || 1, cap);
    }

    resize() {
      const parent = this.canvas.parentElement;
      if (!parent) return;
      const dpr = this._targetDpr();
      this._curDpr = dpr;
      const w = parent.clientWidth;
      const h = parent.clientHeight;
      if (w < 2 || h < 2) return;
      if (this.canvas.width !== Math.round(w * dpr) || this.canvas.height !== Math.round(h * dpr)) {
        this.canvas.width = Math.round(w * dpr);
        this.canvas.height = Math.round(h * dpr);
      }
      this.render();
    }

    _rgba(hex, alpha) {
      const { r, g, b } = this._hexToRgb(hex || '#6d685f');
      return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    }

    _palette() {
      const dark = this._exportLightPaper ? false : (this.api.getState().theme === 'dark');
      const lc = (k) => (this.api.getLayerColor ? this.api.getLayerColor(k) : '#6d685f');
      const boundaryC = lc('siteBoundary');
      const contourC = lc('contours');
      const roadC = lc('roads');
      const waterC = lc('waterways');
      const bldgC = lc('buildings');
      const treeC = lc('trees');
      const cutC = lc('cut');
      const fillC = lc('fill');
      const wallC = lc('padWall');
      const secC = lc('sectionLine');
      const rainC = lc('rainwater');

      return dark ? {
        bg: '#181715',
        gridMajor: 'rgba(236, 232, 223, 0.10)',
        gridMinor: 'rgba(236, 232, 223, 0.04)',
        roadFill: this._rgba(roadC, 0.35),
        roadStroke: roadC,
        roadAxis: this._rgba(roadC, 0.72),
        water: waterC,
        contourMinor: this._rgba(contourC, 0.24),
        contourMajor: this._rgba(contourC, 0.54),
        contourText: contourC,
        bldgFill: this._rgba(bldgC, 0.38),
        bldgStroke: this._rgba(bldgC, 0.68),
        boundaryStroke: boundaryC,
        boundaryFill: this._rgba(boundaryC, 0.05),
        treeFill: this._rgba(treeC, 0.16),
        treeStroke: this._rgba(treeC, 0.38),
        padWall: wallC,
        cutColor: cutC,
        fillColor: fillC,
        rainStream: rainC,
        linkFocus: 'rgba(236, 232, 223, 0.78)',
        linkDim: 'rgba(180, 173, 160, 0.20)',
        linkDirect: 'rgba(220, 214, 202, 0.45)',
        linkIndirect: 'rgba(170, 164, 152, 0.22)',
        conflictLine: 'rgba(217, 119, 98, 0.80)',
        conflictBg: '#21201d',
        conflictText: '#e08975',
        pillBg: 'rgba(36, 34, 30, 0.95)',
        pillText: '#ece8df',
        ink: '#ece8df',
        inkSub: '#cbc4b7',
        inkMuted: '#a49d91',
        inkSoft: '#bdb5a5',
        neutralMix: '#524d44',
        floorLine: 'rgba(236, 232, 223, 0.32)',
        handleFill: '#21201d',
        sectionStroke: secC,
        sectionMuted: this._rgba(secC, 0.45),
        sectionCenterOff: '#21201d',
        dimDraft: '#a49d91',
        dimStroke: '#ece8df',
        dimBg: 'rgba(33, 32, 29, 0.94)',
        dimBorder: '#504b42',
        badgeBg: 'rgba(33, 32, 29, 0.94)',
        badgeBorder: '#504b42',
        marqueeFill: 'rgba(236, 232, 223, 0.07)',
        marqueeStroke: 'rgba(236, 232, 223, 0.55)',
        northBg: 'rgba(33, 32, 29, 0.88)',
        northRing: '#504b42'
      } : {
        bg: this._exportLightPaper ? '#ffffff' : '#f6f4ef',
        gridMajor: 'rgba(34, 32, 29, 0.09)',
        gridMinor: 'rgba(34, 32, 29, 0.035)',
        roadFill: this._rgba(roadC, 0.32),
        roadStroke: roadC,
        roadAxis: this._rgba(roadC, 0.78),
        water: waterC,
        contourMinor: this._rgba(contourC, 0.28),
        contourMajor: this._rgba(contourC, 0.55),
        contourText: contourC,
        bldgFill: this._rgba(bldgC, 0.36),
        bldgStroke: this._rgba(bldgC, 0.65),
        boundaryStroke: boundaryC,
        boundaryFill: this._rgba(boundaryC, 0.05),
        treeFill: this._rgba(treeC, 0.16),
        treeStroke: this._rgba(treeC, 0.36),
        padWall: wallC,
        cutColor: cutC,
        fillColor: fillC,
        rainStream: rainC,
        linkFocus: 'rgba(34, 32, 29, 0.72)',
        linkDim: 'rgba(130, 124, 112, 0.16)',
        linkDirect: 'rgba(60, 56, 48, 0.42)',
        linkIndirect: 'rgba(110, 104, 94, 0.20)',
        conflictLine: 'rgba(166, 68, 48, 0.72)',
        conflictBg: '#fcfbf8',
        conflictText: '#9c4030',
        pillBg: 'rgba(255, 253, 247, 0.95)',
        pillText: '#22201d',
        ink: '#22201d',
        inkSub: '#403c35',
        inkMuted: '#6d685f',
        inkSoft: '#5c574e',
        neutralMix: '#b5afa2',
        floorLine: 'rgba(34, 32, 29, 0.28)',
        handleFill: '#fcfbf8',
        sectionStroke: secC,
        sectionMuted: this._rgba(secC, 0.45),
        sectionCenterOff: '#fcfbf8',
        dimDraft: '#6d685f',
        dimStroke: '#22201d',
        dimBg: 'rgba(252, 251, 248, 0.94)',
        dimBorder: '#bdb5a5',
        badgeBg: 'rgba(252, 251, 248, 0.94)',
        badgeBorder: '#bdb5a5',
        marqueeFill: 'rgba(36, 34, 31, 0.06)',
        marqueeStroke: 'rgba(36, 34, 31, 0.55)',
        northBg: 'rgba(252, 251, 248, 0.85)',
        northRing: '#bdb5a5'
      };
    }

    render() {
      let dpr, w, h;
      if (this._exportSize) {
        dpr = this._exportSize.dpr;
        w = this._exportSize.w;
        h = this._exportSize.h;
      } else {
        const targetDpr = this._targetDpr();
        if (this._curDpr !== targetDpr) {
          this.resize();
          return;
        }
        dpr = this._curDpr || targetDpr;
        w = this.canvas.width / dpr;
        h = this.canvas.height / dpr;
      }
      const ctx = this.ctx;
      if (w <= 0 || h <= 0) return;

      const pal = this._palette();
      this.dimHitBoxes = [];
      this.sectionTextBoxes = [];
      this.annHitBoxes = [];
      this._refImgLockBtns = [];

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.fillStyle = pal.bg;
      ctx.fillRect(0, 0, w, h);

      const state = this.api.getState();
      const site = window.GROUNDWORK_SITE;
      const eng = window.GROUNDWORK_ENGINE;
      const prog = window.GROUNDWORK_PROGRAM;

      // Georeferenced Google Earth Satellite Underlay (aligned to Rhino 0_MAKING MATTERS_Infos::GOOGLE EARTH IMAGE)
      if (state.layers.googleEarth && this._googleEarthReady && this._googleEarthImg && window.GROUNDWORK_GOOGLE_EARTH) {
        const ge = window.GROUNDWORK_GOOGLE_EARTH;
        const pTL = this.worldToScreen(ge.minX, ge.maxY);
        const imgW = (ge.maxX - ge.minX) * this.cam.pxPerM;
        const imgH = (ge.maxY - ge.minY) * this.cam.pxPerM;
        const r = this._planRotRad();
        ctx.save();
        ctx.globalAlpha = Math.max(0.05, Math.min(1, Number(state.googleEarthOpacity) || 0.65));
        ctx.translate(pTL.x, pTL.y);
        if (Math.abs(r) > 1e-6) ctx.rotate(-r);
        ctx.drawImage(this._googleEarthImg, 0, 0, imgW, imgH);
        ctx.restore();
      }

      // Imported Case-Study Plan Reference Images (Back layer)
      this._drawRefImages(ctx, state, false, pal);

      // Roads
      if (state.layers.roads && site.roadContours) {
        ctx.fillStyle = pal.roadFill;
        ctx.strokeStyle = pal.roadStroke;
        ctx.lineWidth = 1;
        for (const rc of site.roadContours) {
          this._strokePoly(ctx, rc.pts, rc.closed, true);
        }
        ctx.strokeStyle = pal.roadAxis;
        ctx.setLineDash([4, 4]);
        for (const ra of (site.roadAxes || [])) {
          this._strokePoly(ctx, ra.pts, false, false);
        }
        ctx.setLineDash([]);
      }

      // Waterways
      if (state.layers.waterways && site.waterways) {
        ctx.strokeStyle = pal.water;
        ctx.lineWidth = 2;
        for (const ww of site.waterways) {
          this._strokePoly(ctx, ww.pts, false, false);
        }
      }

      // Generated 2m minor contours + Rhino 5m major contours
      if (state.layers.contours) {
        const contours2m = eng.getGeneratedContours(2);
        ctx.strokeStyle = pal.contourMinor;
        ctx.lineWidth = 0.75;
        ctx.beginPath();
        for (const grp of contours2m) {
          if (grp.isMajor) continue;
          for (const [p1, p2] of grp.lines) {
            const s1 = this.worldToScreen(p1[0], p1[1]);
            const s2 = this.worldToScreen(p2[0], p2[1]);
            ctx.moveTo(s1.x, s1.y);
            ctx.lineTo(s2.x, s2.y);
          }
        }
        ctx.stroke();

        // 5m major contours
        ctx.strokeStyle = pal.contourMajor;
        ctx.lineWidth = 1.1;
        ctx.fillStyle = pal.contourText;
        ctx.font = '10px ui-monospace, monospace';
        for (const c5 of (site.contours5m || [])) {
          this._strokePoly(ctx, c5.pts, c5.closed, false);
          if (c5.pts.length > 2) {
            const mid = c5.pts[Math.floor(c5.pts.length * 0.5)];
            const sm = this.worldToScreen(mid[0], mid[1]);
            if (sm.x > 20 && sm.x < w - 30 && sm.y > 20 && sm.y < h - 20) {
              ctx.fillText(Math.round(c5.z) + 'm', sm.x + 3, sm.y - 3);
            }
          }
        }
      }

      // Context buildings
      if (state.layers.buildings && site.buildings) {
        ctx.fillStyle = pal.bldgFill;
        ctx.strokeStyle = pal.bldgStroke;
        ctx.lineWidth = 1;
        for (const b of site.buildings) {
          if (eng.isBuildingInsidePlot(b) && !state.layers.plotBuildings) continue;
          if (b.fp && b.fp.length >= 3) {
            this._strokePoly(ctx, b.fp, true, true);
          }
        }
      }

      // Site Boundary
      if (state.layers.siteBoundary && site.siteBoundary) {
        ctx.save();
        ctx.strokeStyle = pal.boundaryStroke;
        ctx.lineWidth = 1.8;
        ctx.setLineDash([8, 4]);
        this._strokePoly(ctx, site.siteBoundary, true, false);
        ctx.setLineDash([]);
        ctx.fillStyle = pal.boundaryFill;
        this._strokePoly(ctx, site.siteBoundary, true, true, true);
        ctx.restore();
      }

      // Trees
      if (state.layers.trees && site.trees) {
        ctx.fillStyle = pal.treeFill;
        ctx.strokeStyle = pal.treeStroke;
        ctx.lineWidth = 0.8;
        for (const t of site.trees) {
          const sp = this.worldToScreen(t[0], t[1]);
          const rad = Math.max(2, t[4] * this.cam.pxPerM);
          if (sp.x < -rad || sp.x > w + rad || sp.y < -rad || sp.y > h + rad) continue;
          ctx.beginPath();
          ctx.arc(sp.x, sp.y, rad, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      }

      // Context buildings & Trees already drawn; draw Sun ground shadows + Back-layer Annotations + Terrain Pads + Ramps/Stairs below bubbles
      if (state.layers.sun) {
        this._drawSunGroundShadows(ctx, state, pal);
      }
      const planAnnsSorted = (state.layers.annotations ? (state.annotations || []).filter(a => a.view === 'plan') : [])
        .sort((a, b) => (a.zOrder || 0) - (b.zOrder || 0));
      if (state.layers.annotations) {
        for (const ann of planAnnsSorted) {
          if (ann.front !== false) continue;
          const isSelAnn = !!(state.selectedItem && state.selectedItem.id === ann.id) ||
            !!(this.api.isItemMultiSelected && this.api.isItemMultiSelected('annotation', ann.id));
          if (ann.type === 'line') this._drawLineAnnotation(ctx, ann, false, isSelAnn, pal, { drawBody: true, drawHandles: false });
          else if (ann.type === 'text') this._drawTextAnnotation(ctx, ann, isSelAnn, pal);
        }
      }
      this._drawTerrainMods(ctx, state, pal);
      this._drawSlabs(ctx, state, pal);
      this._drawCirculations(ctx, state, pal);

      // Unselected section lines draw behind bubbles so labels stay uncluttered (draw ALL defined section lines!)
      const secActive = this._isSectionActive(state);
      if (state.layers.sectionLines !== false) {
        this._drawSectionLineAndArrows(ctx, pal, secActive);
      }

      // Determine focus space for relevance grading (dragged or primary selected or hovered)
      const focusId = (this.dragState && this.dragState.primaryId) ||
        (state.selectedIds.length === 1 ? state.selectedIds[0] : null) ||
        this.hoverId;
      const focusVol = focusId ? this.api.getVolume(focusId) : null;
      const activeKws = this.api.getActiveKeywordSet();
      const showPlanKeywords = state.layers.planKeywords !== false;

      // Compute proximity merges & relevance bridges BEFORE drawing bubbles (lines beneath labels, badges above!)
      const bridges = [];
      const conflicts = [];
      const mergedKwsByVol = new Map();
      const vols = [...state.volumes].sort((a, b) => (a.zOrder || 0) - (b.zOrder || 0));

      if (showPlanKeywords) {
        for (let i = 0; i < vols.length; i++) {
          for (let j = i + 1; j < vols.length; j++) {
            const A = vols[i], B = vols[j];
            const edgeDist = eng.minEdgeDistanceRects(A, B, state.useGross);
            if (edgeDist > 6.5) continue;
            const rel = prog.computeRelevance(A, B, activeKws);
            if (rel.hasConflict && edgeDist <= 5.0) {
              conflicts.push({ A, B, edgeDist });
            }
            if (rel.sharedKeywords.length > 0 || rel.hasDirectLink) {
              if (rel.score >= 0.25 || rel.hasDirectLink) {
                bridges.push({ A, B, rel, edgeDist });
                if (!mergedKwsByVol.has(A.id)) mergedKwsByVol.set(A.id, new Set());
                if (!mergedKwsByVol.has(B.id)) mergedKwsByVol.set(B.id, new Set());
                for (const k of rel.sharedKeywords) {
                  mergedKwsByVol.get(A.id).add(k);
                  mergedKwsByVol.get(B.id).add(k);
                }
              }
            }
          }
        }
      }

      // Draw proximity connection hairlines underneath bubbles
      if (showPlanKeywords) {
        for (const br of bridges) {
          const isFocusLink = focusVol && (br.A.id === focusVol.id || br.B.id === focusVol.id);
          const pA = this.worldToScreen(br.A.x, br.A.y);
          const pB = this.worldToScreen(br.B.x, br.B.y);
          ctx.save();
          if (focusVol) {
            ctx.strokeStyle = isFocusLink ? pal.linkFocus : pal.linkDim;
            ctx.lineWidth = isFocusLink ? 1.7 : 0.8;
          } else {
            ctx.strokeStyle = br.rel.hasDirectLink ? pal.linkDirect : pal.linkIndirect;
            ctx.lineWidth = br.rel.hasDirectLink ? 1.2 : 0.8;
          }
          ctx.beginPath();
          ctx.moveTo(pA.x, pA.y);
          ctx.lineTo(pB.x, pB.y);
          ctx.stroke();
          ctx.restore();
        }
      }

      // Draw bubbles
      for (const vol of vols) {
        const isSelected = state.selectedIds.includes(vol.id);
        const isFocus = focusVol && focusVol.id === vol.id;
        let rel = null;
        if (focusVol && !isFocus) {
          rel = prog.computeRelevance(focusVol, vol, activeKws);
        }
        this._drawBubble(ctx, vol, state.useGross, isSelected, isFocus, rel, activeKws, mergedKwsByVol.get(vol.id), pal);
      }

      // Draw conflict warnings
      for (const cf of conflicts) {
        const pA = this.worldToScreen(cf.A.x, cf.A.y);
        const pB = this.worldToScreen(cf.B.x, cf.B.y);
        const mx = (pA.x + pB.x) * 0.5;
        const my = (pA.y + pB.y) * 0.5;
        ctx.save();
        ctx.strokeStyle = pal.conflictLine;
        ctx.lineWidth = 1.25;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(pA.x, pA.y);
        ctx.lineTo(pB.x, pB.y);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = pal.conflictBg;
        ctx.strokeStyle = pal.conflictLine;
        const txt = 'separate';
        ctx.font = '10px sans-serif';
        const tw = ctx.measureText(txt).width + 10;
        ctx.fillRect(mx - tw * 0.5, my - 9, tw, 18);
        ctx.strokeRect(mx - tw * 0.5, my - 9, tw, 18);
        ctx.fillStyle = pal.conflictText;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(txt, mx, my);
        ctx.restore();
      }

      // Draw merged shared-keyword bridges cleanly ON TOP (only when Plan keywords are visible)
      const placedPills = [];
      for (const br of (showPlanKeywords ? bridges : [])) {
        if (br.rel.sharedKeywords.length === 0) continue;
        const isFocusLink = focusVol && (br.A.id === focusVol.id || br.B.id === focusVol.id);
        if (focusVol && !isFocusLink) continue;
        if (!focusVol && (!br.rel.hasDirectLink || br.edgeDist > 4.5)) continue;

        const pA = this.worldToScreen(br.A.x, br.A.y);
        const pB = this.worldToScreen(br.B.x, br.B.y);
        let mx = (pA.x + pB.x) * 0.5;
        let my = (pA.y + pB.y) * 0.5;
        // Nudge vertically if overlapping an already-placed bridge pill
        for (const prev of placedPills) {
          if (Math.abs(mx - prev.x) < 95 && Math.abs(my - prev.y) < 18) {
            my = prev.y + 19;
          }
        }
        placedPills.push({ x: mx, y: my });

        const labels = br.rel.sharedKeywords.slice(0, 2).map(id => this.api.getKeywordLabel(id));
        if (br.rel.sharedKeywords.length > 2) labels.push(`+${br.rel.sharedKeywords.length - 2}`);
        const text = labels.join(' · ');

        const accentCat = prog.getSpaceStyle(focusVol ? focusVol : br.A);
        ctx.save();
        ctx.font = '600 9.5px sans-serif';
        const tw = ctx.measureText(text).width + 12;
        const th = 16;
        ctx.fillStyle = pal.pillBg;
        ctx.strokeStyle = accentCat ? accentCat.color : pal.inkSoft;
        ctx.lineWidth = 1.2;
        this._roundRect(ctx, mx - tw * 0.5, my - th * 0.5, tw, th, 3);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = pal.pillText;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(text, mx, my + 0.5);
        ctx.restore();
      }

      // Magnetic Snap & Alignment Smart Guides
      if (this.snapGuides && this.snapGuides.length > 0) {
        this._drawSnapGuides(ctx, pal, state.theme === 'dark');
      }

      // Selection handles
      if (state.selectedIds.length >= 1 && !this._hasMixedSelection(state)) {
        const sel = this.api.getVolume(state.selectedIds[0]);
        if (sel) this._drawHandles(ctx, sel, state.useGross, pal);
      }
      this._drawCanopies(ctx, state, pal);
      this._drawGroupRotateHandle(ctx, state, pal);

      // Clipping Planes: always draw active badges (and front line/handles when selected)
      if (secActive) {
        if (state.layers.sectionLines !== false) {
        this._drawSectionLineAndArrows(ctx, pal, true, true);
      }
      }
      this._drawSectionBadgesAndHandles(ctx, pal, secActive, w, h);

      // Saved Plan dimensions + draft
      for (const dim of state.dimensions.filter(d => d.view === 'plan')) {
        const isSelDim = !!(state.selectedItem && state.selectedItem.kind === 'dim' && state.selectedItem.id === dim.id) ||
          !!(this.api.isItemMultiSelected && this.api.isItemMultiSelected('dim', dim.id));
        this._drawDimension(ctx, dim, false, isSelDim, pal);
      }
      if (this.dimDraft) {
        this._drawDimension(ctx, this.dimDraft, true, false, pal);
      }

      // Plan Annotations (Front-layer Bodies/Text + Selected Back-layer Handles on top)
      if (state.layers.annotations) {
        for (const ann of planAnnsSorted) {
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
      if (this.penDraft && this.penDraft.anchors.length > 0) {
        const draftAnchors = this.penDraft.draggingHandle
          ? this.penDraft.anchors
          : [...this.penDraft.anchors, { x: this.penDraft.cursor.x, y: this.penDraft.cursor.y, inX: 0, inY: 0, outX: 0, outY: 0 }];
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

      // Rainwater Flow & Collection Analysis Overlay (when toggled)
      if (state.layers.rainwater) {
        this._drawRainwaterOverlay(ctx, state, pal);
      }

      // User-drawn Trees, Waterways, Water Nodes & Kotagiri Routing System
      this._drawPlacedTrees(ctx, state, pal);
      if (state.layers.waterSystem !== false || state.tool === 'water' || state.layers.rainwater) {
        this._drawWaterSystem(ctx, state, pal);
      }

      // Sun Compass HUD if Sun layer is active
      if (state.layers.sun) {
        this._drawSunCompass(ctx, w, h, state, pal);
      }

      // Imported Case-Study Plan Reference Images (Front layer) + Calibration overlay + Alt-Copy badge
      this._drawRefImages(ctx, state, true, pal);
      this._drawImgCalibrateOverlay(ctx, pal);
      if (this.dragState && this.dragState.altCopied && this.cursorWorld) {
        const sp = this.worldToScreen(this.cursorWorld.x, this.cursorWorld.y);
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

      // Draw interactive draft previews for Pad / Poly / Ramp / Stair / Water tools
      this._drawDrafts(ctx, state, pal);

      // Marquee box (L->R Window: solid blue | R->L Crossing: dashed green)
      if (this.dragState && this.dragState.type === 'marquee') {
        const s = this.dragState.startPos;
        const c = this.dragState.currPos;
        const isWin = c.x >= s.x;
        const isDark = state.theme === 'dark';
        const col = isWin ? (isDark ? '#63a9db' : '#2f6f9e') : (isDark ? '#6cb985' : '#3e7d53');
        const fill = isWin
          ? (isDark ? 'rgba(99,169,219,0.16)' : 'rgba(47,111,158,0.12)')
          : (isDark ? 'rgba(108,185,133,0.16)' : 'rgba(62,125,83,0.12)');
        const rx = Math.min(s.x, c.x);
        const ry = Math.min(s.y, c.y);
        const rw = Math.abs(c.x - s.x);
        const rh = Math.abs(c.y - s.y);
        ctx.save();
        ctx.fillStyle = fill;
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.4;
        ctx.setLineDash(isWin ? [] : [5, 4]);
        ctx.fillRect(rx, ry, rw, rh);
        ctx.strokeRect(rx, ry, rw, rh);
        ctx.setLineDash([]);
        if (rw > 42 && rh > 16) {
          ctx.font = '600 9.5px ui-monospace, monospace';
          ctx.fillStyle = col;
          ctx.textAlign = 'left';
          ctx.textBaseline = 'top';
          ctx.fillText(isWin ? 'Window (Enclosed)' : 'Crossing (Touching)', rx + 4, ry + 3);
        }
        ctx.restore();
      }

      // Scale Bar & North Arrow (skip interactive chrome during offscreen scaled export)
      if (!this._exportSize) {
        this._drawScaleAndNorth(ctx, w, h, pal);
      }

      ctx.restore();
    }

    _strokePoly(ctx, pts, closed, fill, fillOnly) {
      if (!pts || pts.length < 2) return;
      ctx.beginPath();
      for (let i = 0; i < pts.length; i++) {
        const sp = this.worldToScreen(pts[i][0], pts[i][1]);
        if (i === 0) ctx.moveTo(sp.x, sp.y);
        else ctx.lineTo(sp.x, sp.y);
      }
      if (closed) ctx.closePath();
      if (fill) ctx.fill();
      if (!fillOnly) ctx.stroke();
    }

    _drawBubble(ctx, vol, useGross, isSelected, isFocus, rel, activeKws, mergedSet, pal) {
      const state = this.api.getState();
      const cat = window.GROUNDWORK_PROGRAM.getSpaceStyle(vol);
      const dims = window.GROUNDWORK_ENGINE.getEffectiveDims(vol, useGross);
      const center = this.worldToScreen(vol.x, vol.y);
      const pw = dims.w * this.cam.pxPerM;
      const pd = dims.d * this.cam.pxPerM;
      const theta = -((vol.rot || 0) + this._planRotRad());

      ctx.save();
      ctx.translate(center.x, center.y);
      ctx.rotate(theta);

      // Compute fill & relevance-graded outline saturation + continuous opacity up to true 100% solid opaque
      const op = this._getObjOpacity(state);
      const isFullOpaque = op >= 0.995;
      let fillAlpha = isFullOpaque ? 1.0 : Math.max(0.10, op * 0.44);
      let strokeColor = cat.color;
      let lineWidth = 1.4;

      if (isSelected || isFocus) {
        fillAlpha = isFullOpaque ? 1.0 : Math.min(0.95, Math.max(0.18, op * 0.62));
        strokeColor = pal.ink;
        lineWidth = 2.2;
      } else if (rel) {
        const s = rel.score; // 0..1
        strokeColor = this._mixColor(pal.neutralMix, cat.color, Math.pow(s, 0.7));
        lineWidth = 0.9 + s * 2.4;
        fillAlpha = isFullOpaque ? 1.0 : Math.min(0.95, Math.max(0.08, op * (0.24 + s * 0.36)));
      }

      const rgb = this._hexToRgb(cat.color);
      ctx.fillStyle = isFullOpaque
        ? `rgb(${rgb.r}, ${rgb.g}, ${rgb.b})`
        : `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${fillAlpha.toFixed(2)})`;
      ctx.fillRect(-pw * 0.5, -pd * 0.5, pw, pd);

      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = lineWidth;
      ctx.strokeRect(-pw * 0.5, -pd * 0.5, pw, pd);

      // Lifted on structural posts indicator in Plan
      if (vol.foundationMode === 'posts') {
        ctx.save();
        ctx.fillStyle = pal.ink;
        const inset = Math.min(4, pw * 0.12, pd * 0.12);
        const ps = Math.max(2.5, Math.min(4.5, this.cam.pxPerM * 0.35));
        for (const [cxp, cyp] of [
          [-pw * 0.5 + inset, -pd * 0.5 + inset],
          [pw * 0.5 - inset, -pd * 0.5 + inset],
          [pw * 0.5 - inset, pd * 0.5 - inset],
          [-pw * 0.5 + inset, pd * 0.5 - inset]
        ]) {
          ctx.fillRect(cxp - ps * 0.5, cyp - ps * 0.5, ps, ps);
        }
        if (pw >= 44 && pd >= 22) {
          ctx.font = '700 7.5px ui-monospace, monospace';
          ctx.fillStyle = isFullOpaque ? '#ffffff' : pal.inkSub;
          ctx.textAlign = 'right';
          ctx.textBaseline = 'bottom';
          ctx.fillText('POSTS', pw * 0.5 - 3, pd * 0.5 - 2);
        }
        ctx.restore();
      }

      // Subtle inner floor indicator when multi-floor
      if (dims.floors > 1) {
        ctx.strokeStyle = pal.floorLine;
        ctx.lineWidth = 0.9;
        ctx.strokeRect(-pw * 0.5 + 3, -pd * 0.5 + 3, Math.max(0, pw - 6), Math.max(0, pd - 6));
      }

      // Subtle architectural Plan roof lines & eave overhang
      const roof = window.GROUNDWORK_ENGINE.getRoofSpec(vol);
      if (roof.type !== 'flat' || roof.overhang > 0.05) {
        const ovPx = roof.overhang * this.cam.pxPerM;
        const epw = pw + ovPx * 2;
        const epd = pd + ovPx * 2;
        ctx.save();
        ctx.strokeStyle = pal.ink;
        ctx.fillStyle = pal.ink;
        ctx.globalAlpha = 0.36;
        ctx.lineWidth = 0.9;

        if (ovPx > 1.2) {
          ctx.setLineDash([3, 3]);
          ctx.strokeRect(-epw * 0.5, -epd * 0.5, epw, epd);
          ctx.setLineDash([]);
        }
        if (roof.type === 'gable') {
          ctx.beginPath();
          if (roof.dir === 0 || roof.dir === 180) {
            ctx.moveTo(-epw * 0.5, 0); ctx.lineTo(epw * 0.5, 0);
          } else {
            ctx.moveTo(0, -epd * 0.5); ctx.lineTo(0, epd * 0.5);
          }
          ctx.stroke();
        } else if (roof.type === 'hip') {
          ctx.beginPath();
          if (pw >= pd) {
            const rx = Math.max(0, (pw - pd) * 0.5);
            ctx.moveTo(-epw * 0.5, -epd * 0.5); ctx.lineTo(-rx, 0);
            ctx.moveTo(-epw * 0.5, epd * 0.5); ctx.lineTo(-rx, 0);
            ctx.moveTo(epw * 0.5, -epd * 0.5); ctx.lineTo(rx, 0);
            ctx.moveTo(epw * 0.5, epd * 0.5); ctx.lineTo(rx, 0);
            if (rx > 0.5) { ctx.moveTo(-rx, 0); ctx.lineTo(rx, 0); }
          } else {
            const ry = Math.max(0, (pd - pw) * 0.5);
            ctx.moveTo(-epw * 0.5, -epd * 0.5); ctx.lineTo(0, -ry);
            ctx.moveTo(epw * 0.5, -epd * 0.5); ctx.lineTo(0, -ry);
            ctx.moveTo(-epw * 0.5, epd * 0.5); ctx.lineTo(0, ry);
            ctx.moveTo(epw * 0.5, epd * 0.5); ctx.lineTo(0, ry);
            if (ry > 0.5) { ctx.moveTo(0, -ry); ctx.lineTo(0, ry); }
          }
          ctx.stroke();
        } else if (roof.type === 'skillion' && pw >= 22 && pd >= 18) {
          // Small slope-down arrow placed near the low corner to keep label clear
          const dirs = { 0: [0, -1], 90: [1, 0], 180: [0, 1], 270: [-1, 0] };
          const [ux, uy] = dirs[roof.dir] || [0, -1];
          const ax = ux * (pw * 0.5 - 10) + (ux === 0 ? pw * 0.5 - 10 : 0);
          const ay = uy * (pd * 0.5 - 10) + (uy === 0 ? pd * 0.5 - 10 : 0);
          const sx0 = ax - ux * 6, sy0 = ay - uy * 6;
          const sx1 = ax + ux * 4, sy1 = ay + uy * 4;
          const ang = Math.atan2(uy, ux);
          ctx.beginPath();
          ctx.moveTo(sx0, sy0); ctx.lineTo(sx1, sy1);
          ctx.moveTo(sx1, sy1); ctx.lineTo(sx1 - Math.cos(ang - 0.55) * 4, sy1 - Math.sin(ang - 0.55) * 4);
          ctx.moveTo(sx1, sy1); ctx.lineTo(sx1 - Math.cos(ang + 0.55) * 4, sy1 - Math.sin(ang + 0.55) * 4);
          ctx.stroke();
        }
        ctx.restore();
      }

      // Labels inside bubble (auto-fit cleanly)
      const areaStr = dims.floors > 1
        ? `${dims.totalArea.toFixed(0)} m² (${dims.floors}F · ${dims.footprintArea.toFixed(1)}/F)`
        : `${dims.totalArea.toFixed(0)} m²`;

      const yiq = (rgb.r * 299 + rgb.g * 587 + rgb.b * 114) / 1000;
      const useContrast = isFullOpaque || op >= 0.80;
      const textMain = useContrast ? (yiq < 138 ? '#fcfbf8' : '#1b1916') : pal.ink;
      const textSub = useContrast ? (yiq < 138 ? 'rgba(252,251,248,0.85)' : 'rgba(27,25,22,0.82)') : pal.inkSub;
      ctx.fillStyle = textMain;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      const maxTextW = Math.max(24, pw - 8);
      if (pw >= 34 && pd >= 22) {
        const title = `${vol.ref} ${vol.short}`;
        ctx.font = '600 11px sans-serif';
        ctx.fillText(this._truncate(ctx, title, maxTextW), 0, pd > 46 ? -8 : -4);

        ctx.font = '10.5px ui-monospace, monospace';
        ctx.fillStyle = textSub;
        ctx.fillText(this._truncate(ctx, areaStr, maxTextW), 0, pd > 46 ? 6 : 8);

        // Active keywords (exclude already merged ones so bridge stays clean)
        if (state.layers.planKeywords !== false && pd >= 66 && pw >= 60) {
          const activeList = (vol.keywords || [])
            .filter(k => activeKws.has(k) && !(mergedSet && mergedSet.has(k)))
            .map(k => this.api.getKeywordLabel(k));
          if (activeList.length > 0) {
            ctx.font = '9.5px sans-serif';
            ctx.fillStyle = textSub;
            const kwText = this._truncate(ctx, activeList.slice(0, 3).join(' · '), maxTextW);
            ctx.fillText(kwText, 0, 22);
          }
        }
      } else {
        ctx.font = '600 9.5px sans-serif';
        ctx.fillText(vol.ref, 0, 0);
      }

      // Group badge in corner
      if (vol.groupId && pw >= 36) {
        ctx.font = '600 9px ui-monospace, monospace';
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        ctx.fillStyle = pal.ink;
        ctx.fillText('GRP', -pw * 0.5 + 4, -pd * 0.5 + 3);
      }

      // Relevance percentage badge when comparing to focus
      if (rel && rel.score >= 0.15 && pw >= 40) {
        const pct = Math.round(rel.score * 100) + '%';
        ctx.font = '600 9.5px ui-monospace, monospace';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'top';
        ctx.fillStyle = cat.color;
        ctx.fillText(pct, pw * 0.5 - 4, -pd * 0.5 + 3);
      }

      // Zoom-adaptive exterior rectangle dimensions (width & depth along adjacent outer edges)
      if (state.layers.rectDims && this.cam.pxPerM >= 7.5 && pw >= 38 && pd >= 24) {
        const fmt = (v) => Number(v.toFixed(2)) + ' m';
        const wLabel = fmt(dims.w);
        const dLabel = fmt(dims.d);
        const topY = -pd * 0.5 - 8;
        const leftX = -pw * 0.5 - 8;

        ctx.strokeStyle = pal.inkMuted;
        ctx.lineWidth = 0.85;
        ctx.globalAlpha = isSelected ? 0.92 : 0.72;

        // Top width dim line + ticks
        ctx.beginPath();
        ctx.moveTo(-pw * 0.5, topY - 2.5); ctx.lineTo(-pw * 0.5, topY + 2.5);
        ctx.moveTo(pw * 0.5, topY - 2.5); ctx.lineTo(pw * 0.5, topY + 2.5);
        ctx.moveTo(-pw * 0.5, topY); ctx.lineTo(pw * 0.5, topY);
        ctx.stroke();

        // Left depth dim line + ticks
        ctx.beginPath();
        ctx.moveTo(leftX - 2.5, -pd * 0.5); ctx.lineTo(leftX + 2.5, -pd * 0.5);
        ctx.moveTo(leftX - 2.5, pd * 0.5); ctx.lineTo(leftX + 2.5, pd * 0.5);
        ctx.moveTo(leftX, -pd * 0.5); ctx.lineTo(leftX, pd * 0.5);
        ctx.stroke();

        ctx.font = '600 9.5px ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.globalAlpha = 1;

        // Width label on top edge
        ctx.save();
        ctx.translate(0, topY);
        if (Math.cos(theta) < -0.1) ctx.rotate(Math.PI);
        const twW = ctx.measureText(wLabel).width + 6;
        ctx.fillStyle = pal.bg;
        ctx.fillRect(-twW * 0.5, -6, twW, 12);
        ctx.fillStyle = pal.inkSub;
        ctx.fillText(wLabel, 0, 0);
        ctx.restore();

        // Depth label on left edge
        ctx.save();
        ctx.translate(leftX, 0);
        ctx.rotate(-Math.PI * 0.5);
        if (Math.cos(theta - Math.PI * 0.5) < -0.15) ctx.rotate(Math.PI);
        const twD = ctx.measureText(dLabel).width + 6;
        ctx.fillStyle = pal.bg;
        ctx.fillRect(-twD * 0.5, -6, twD, 12);
        ctx.fillStyle = pal.inkSub;
        ctx.fillText(dLabel, 0, 0);
        ctx.restore();
      }

      ctx.restore();
    }

    _drawHandles(ctx, vol, useGross, pal) {
      const handles = this._getHandlesForVolume(vol, useGross);
      const rotH = handles.find(h => h.kind === 'rotate');
      if (rotH && rotH.anchor) {
        ctx.save();
        ctx.strokeStyle = pal.ink;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(rotH.anchor.x, rotH.anchor.y);
        ctx.lineTo(rotH.x, rotH.y);
        ctx.stroke();
        ctx.restore();
      }
      ctx.save();
      for (const h of handles) {
        ctx.fillStyle = pal.handleFill;
        ctx.strokeStyle = pal.ink;
        ctx.lineWidth = 1.3;
        if (h.kind === 'rotate') {
          ctx.beginPath();
          ctx.arc(h.x, h.y, 4.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        } else {
          ctx.fillRect(h.x - 3.5, h.y - 3.5, 7, 7);
          ctx.strokeRect(h.x - 3.5, h.y - 3.5, 7, 7);
        }
      }
      ctx.restore();
    }

    _drawSectionLineAndArrows(ctx, pal, activeSelected, frontOnly = false) {
      const state = this.api.getState();
      const planes = state.planes || [];
      const activeId = state.activePlaneId || (planes[0] && planes[0].id);

      for (const plane of planes) {
        const isMain = plane.id === activeId;
        if (frontOnly && !(isMain && activeSelected)) continue;
        if (!frontOnly && isMain && activeSelected) continue;

        const isSelHighlight = isMain && activeSelected;
        const basis = window.GROUNDWORK_ENGINE.getPlaneBasis(plane);
        const ptsW = basis.polylineWorld && basis.polylineWorld.length >= 2
          ? basis.polylineWorld
          : [
            { x: basis.cx - 65 * basis.tx, y: basis.cy - 65 * basis.ty },
            { x: basis.cx + 65 * basis.tx, y: basis.cy + 65 * basis.ty }
          ];
        const scrPts = ptsW.map(p => this.worldToScreen(p.x, p.y));
        const pA = scrPts[0];
        const pB = scrPts[scrPts.length - 1];

        ctx.save();
        ctx.globalAlpha = isSelHighlight ? 1 : (isMain ? 0.52 : 0.28);
        ctx.strokeStyle = plane.enabled ? pal.sectionStroke : pal.sectionMuted;
        const baseLW = isSelHighlight ? (plane.enabled ? 2.1 : 1.4) : (isMain ? 1.3 : 1.0);

        if (basis.kind === 'offset' && basis.segments.length >= 2) {
          // Parallel cut segments in dash-dot
          ctx.lineWidth = baseLW;
          ctx.setLineDash([9, 4, 2, 4]);
          for (let i = 0; i < basis.segments.length; i++) {
            const s0 = scrPts[i * 2], s1 = scrPts[i * 2 + 1];
            if (!s0 || !s1) continue;
            ctx.beginPath();
            ctx.moveTo(s0.x, s0.y);
            ctx.lineTo(s1.x, s1.y);
            ctx.stroke();
          }
          // Perpendicular jog riser connectors in finer dashed line + corner ticks
          ctx.setLineDash([4, 3]);
          ctx.lineWidth = Math.max(0.9, baseLW * 0.8);
          for (const br of (basis.breaks || [])) {
            const j0 = this.worldToScreen(br.p1.x, br.p1.y);
            const j1 = this.worldToScreen(br.p2.x, br.p2.y);
            ctx.beginPath();
            ctx.moveTo(j0.x, j0.y);
            ctx.lineTo(j1.x, j1.y);
            ctx.stroke();
          }
          ctx.setLineDash([]);
          for (const br of (basis.breaks || [])) {
            for (const cPt of [br.p1, br.p2]) {
              const sc = this.worldToScreen(cPt.x, cPt.y);
              ctx.beginPath();
              ctx.arc(sc.x, sc.y, isMain ? 2.6 : 2.0, 0, Math.PI * 2);
              ctx.fillStyle = ctx.strokeStyle;
              ctx.fill();
            }
          }
        } else {
          ctx.lineWidth = baseLW;
          ctx.setLineDash([9, 4, 2, 4]);
          ctx.beginPath();
          scrPts.forEach((sp, i) => {
            if (i === 0) ctx.moveTo(sp.x, sp.y);
            else ctx.lineTo(sp.x, sp.y);
          });
          ctx.stroke();
          ctx.setLineDash([]);
          if (basis.kind === 'aligned' && scrPts.length >= 3) {
            ctx.fillStyle = ctx.strokeStyle;
            for (let i = 1; i < scrPts.length - 1; i++) {
              ctx.beginPath();
              ctx.arc(scrPts[i].x, scrPts[i].y, isMain ? 3.2 : 2.3, 0, Math.PI * 2);
              ctx.fill();
            }
          }
        }

        // View direction arrows at start and end endpoints using respective segment viewing normals
        const segFirst = (basis.segments && basis.segments[0]) ? basis.segments[0].basis : basis;
        const segLast = (basis.segments && basis.segments[basis.segments.length - 1]) ? basis.segments[basis.segments.length - 1].basis : basis;
        const arrowLen = isMain ? 16 : 12;
        const arrowSpecs = [
          { pt: pA, dir: { x: segFirst.vx, y: -segFirst.vy } },
          { pt: pB, dir: { x: segLast.vx, y: -segLast.vy } }
        ];
        for (const item of arrowSpecs) {
          const tip = { x: item.pt.x + item.dir.x * arrowLen, y: item.pt.y + item.dir.y * arrowLen };
          ctx.lineWidth = baseLW;
          ctx.beginPath();
          ctx.moveTo(item.pt.x, item.pt.y);
          ctx.lineTo(tip.x, tip.y);
          ctx.stroke();

          const ang = Math.atan2(item.dir.y, item.dir.x);
          ctx.beginPath();
          ctx.moveTo(tip.x, tip.y);
          ctx.lineTo(tip.x - Math.cos(ang - 0.5) * 6, tip.y - Math.sin(ang - 0.5) * 6);
          ctx.lineTo(tip.x - Math.cos(ang + 0.5) * 6, tip.y - Math.sin(ang + 0.5) * 6);
          ctx.closePath();
          ctx.fillStyle = ctx.strokeStyle;
          ctx.fill();
        }
        ctx.restore();
      }
    }

    _drawSectionBadgesAndHandles(ctx, pal, activeSelected, w, h) {
      const state = this.api.getState();
      const planes = state.planes || [];
      const activeId = state.activePlaneId || (planes[0] && planes[0].id);
      this._secVertHandles = [];
      this._secOffsetHandles = [];
      this._secJogHandles = [];

      for (const plane of planes) {
        const isMain = plane.id === activeId;
        const isHighlight = isMain && activeSelected;
        const basis = window.GROUNDWORK_ENGINE.getPlaneBasis(plane);
        const ptsW = basis.polylineWorld && basis.polylineWorld.length >= 2
          ? basis.polylineWorld
          : [
            { x: basis.cx - 65 * basis.tx, y: basis.cy - 65 * basis.ty },
            { x: basis.cx + 65 * basis.tx, y: basis.cy + 65 * basis.ty }
          ];
        const scrPts = ptsW.map(p => this.worldToScreen(p.x, p.y));
        const pA = scrPts[0];
        const pB = scrPts[scrPts.length - 1];
        const pC = this.worldToScreen(plane.cx, plane.cy);
        const name = plane.name || 'A';

        const drawBadge = (cx, cy, label, handleKey) => {
          ctx.font = isMain ? '600 10px sans-serif' : '500 9.5px sans-serif';
          const bw = Math.max(22, ctx.measureText(label).width + 12);
          const bh = 18;
          const bx = cx - bw * 0.5;
          const by = cy - bh * 0.5;
          ctx.fillStyle = isHighlight ? pal.sectionStroke : pal.dimBg;
          ctx.strokeStyle = isHighlight ? pal.sectionStroke : (isMain ? pal.sectionStroke : pal.dimBorder);
          ctx.lineWidth = isHighlight ? 1.6 : (isMain ? 1.2 : 0.9);
          this._roundRect(ctx, bx, by, bw, bh, 4);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = isHighlight ? pal.sectionCenterOff : pal.ink;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(label, cx, cy + 0.5);
          this.sectionTextBoxes.push({ planeId: plane.id, handle: handleKey, x: bx, y: by, w: bw, h: bh });
        };

        ctx.save();
        if (!isMain) ctx.globalAlpha = 0.78;
        drawBadge(pA.x, pA.y, `Sec ${name}`, 'a');
        drawBadge(pB.x, pB.y, `${name}'`, 'b');

        const inView = (pt) => pt.x >= 20 && pt.x <= w - 20 && pt.y >= 36 && pt.y <= h - 22;
        if (!inView(pA) && !inView(pB)) {
          const minX = 46, maxX = Math.max(50, w - 46);
          const minY = 48, maxY = Math.max(52, h - 34);
          const dx = pB.x - pA.x, dy = pB.y - pA.y;
          let t0 = 0, t1 = 1;
          const clip = (p, q) => {
            if (Math.abs(p) < 1e-8) return q >= 0;
            const r = q / p;
            if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; }
            else { if (r < t0) return false; if (r < t1) t1 = r; }
            return true;
          };
          if (clip(-dx, pA.x - minX) && clip(dx, maxX - pA.x) && clip(-dy, pA.y - minY) && clip(dy, maxY - pA.y) && t0 <= t1) {
            const ex = pA.x + t0 * dx;
            const ey = pA.y + t0 * dy;
            drawBadge(ex, ey, `Sec ${name}–${name}'`, 'body');
          }
        }

        if (isHighlight) {
          ctx.beginPath();
          ctx.arc(pC.x, pC.y, 5.5, 0, Math.PI * 2);
          ctx.fillStyle = plane.enabled ? pal.sectionStroke : pal.sectionCenterOff;
          ctx.strokeStyle = pal.handleFill;
          ctx.lineWidth = 1.5;
          ctx.fill();
          ctx.stroke();

          if (basis.kind === 'offset') {
            for (let i = 0; i < basis.segments.length; i++) {
              const s0 = scrPts[i * 2], s1 = scrPts[i * 2 + 1];
              if (!s0 || !s1) continue;
              const mx = (s0.x + s1.x) * 0.5, my = (s0.y + s1.y) * 0.5;
              const rawSegIdx = basis.segments[i].rawSegIdx;
              ctx.beginPath();
              ctx.moveTo(mx, my - 5.5);
              ctx.lineTo(mx + 5.5, my);
              ctx.lineTo(mx, my + 5.5);
              ctx.lineTo(mx - 5.5, my);
              ctx.closePath();
              ctx.fillStyle = '#2f6f9e';
              ctx.strokeStyle = pal.handleFill;
              ctx.lineWidth = 1.4;
              ctx.fill();
              ctx.stroke();
              this._secOffsetHandles.push({ segIdx: rawSegIdx, x: mx, y: my });
            }
            for (const br of (basis.breaks || [])) {
              const j0 = this.worldToScreen(br.p1.x, br.p1.y);
              const j1 = this.worldToScreen(br.p2.x, br.p2.y);
              const mx = (j0.x + j1.x) * 0.5, my = (j0.y + j1.y) * 0.5;
              ctx.fillStyle = '#d17b3f';
              ctx.strokeStyle = pal.handleFill;
              ctx.lineWidth = 1.4;
              ctx.fillRect(mx - 4.5, my - 4.5, 9, 9);
              ctx.strokeRect(mx - 4.5, my - 4.5, 9, 9);
              this._secJogHandles.push({ breakIdx: br.rawBreakIdx, x: mx, y: my });
            }
          } else if (basis.kind === 'aligned' && Array.isArray(plane.points)) {
            plane.points.forEach((pt, idx) => {
              const sp = this.worldToScreen(pt.x, pt.y);
              ctx.beginPath();
              ctx.arc(sp.x, sp.y, 5, 0, Math.PI * 2);
              ctx.fillStyle = '#2f6f9e';
              ctx.strokeStyle = pal.handleFill;
              ctx.lineWidth = 1.5;
              ctx.fill();
              ctx.stroke();
              this._secVertHandles.push({ vertIdx: idx, x: sp.x, y: sp.y });
            });
          }
        }
        ctx.restore();
      }
    }

    _drawDimension(ctx, dim, isDraft, isSelected, pal) {
      const p1 = dim.p1, p2 = dim.p2;
      const s1 = this.worldToScreen(p1.x, p1.y);
      const s2 = this.worldToScreen(p2.x, p2.y);
      const dHoriz = Math.hypot(p2.x - p1.x, p2.y - p1.y);
      const dz = (p2.z || 0) - (p1.z || 0);
      const slope = dHoriz > 0.1 ? (Math.abs(dz) / dHoriz) * 100 : 0;
      const dx = s2.x - s1.x;
      const dy = s2.y - s1.y;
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
      ctx.moveTo(s1.x, s1.y);
      ctx.lineTo(s2.x, s2.y);
      ctx.stroke();
      ctx.setLineDash([]);

      // Endpoint ticks / arrowheads / dots / extension witness lines
      if (screenDist > 2) {
        const ux = dx / screenDist, uy = dy / screenDist;
        const nx = -uy, ny = ux;
        if (st.extLines) {
          ctx.lineWidth = 0.9;
          ctx.globalAlpha = 0.72;
          for (const s of [s1, s2]) {
            ctx.beginPath();
            ctx.moveTo(s.x - nx * 6, s.y - ny * 6);
            ctx.lineTo(s.x + nx * 6, s.y + ny * 6);
            ctx.stroke();
          }
          ctx.globalAlpha = 1;
        }
        ctx.lineWidth = isSelected ? 1.8 : 1.35;
        if (st.tick === 'arrow') {
          this._drawCap(ctx, s1, -ux, -uy, 'arrow', 1.3, col);
          this._drawCap(ctx, s2, ux, uy, 'arrow', 1.3, col);
        } else if (st.tick === 'dot') {
          for (const s of [s1, s2]) {
            ctx.beginPath();
            ctx.arc(s.x, s.y, 3.0, 0, Math.PI * 2);
            ctx.fill();
          }
        } else if (st.tick === 'pipe') {
          for (const s of [s1, s2]) {
            ctx.beginPath();
            ctx.moveTo(s.x - nx * 5.5, s.y - ny * 5.5);
            ctx.lineTo(s.x + nx * 5.5, s.y + ny * 5.5);
            ctx.stroke();
          }
        } else {
          // Architectural 45° slash
          const rx = (ux + nx) * 0.7071 * 5.5;
          const ry = (uy + ny) * 0.7071 * 5.5;
          for (const s of [s1, s2]) {
            ctx.beginPath();
            ctx.moveTo(s.x - rx, s.y - ry);
            ctx.lineTo(s.x + rx, s.y + ry);
            ctx.stroke();
          }
        }
      }

      if (isSelected) {
        for (const s of [s1, s2]) {
          ctx.fillStyle = pal.handleFill;
          ctx.strokeStyle = col;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(s.x, s.y, 5.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      }

      // Parallel rotated dimension label (always oriented cleanly left-to-right / bottom-up along dim line!)
      const showBox = isDraft || isSelected || (this.cam.pxPerM >= 4.0 && screenDist >= 42);
      if (showBox) {
        const mx = (s1.x + s2.x) * 0.5;
        const my = (s1.y + s2.y) * 0.5;
        let ang = screenDist > 1 ? Math.atan2(dy, dx) : 0;
        if (ang > Math.PI * 0.5) ang -= Math.PI;
        else if (ang < -Math.PI * 0.5) ang += Math.PI;

        const prec = st.precision;
        const label = `${dHoriz.toFixed(prec)} m · ΔZ ${dz >= 0 ? '+' : ''}${dz.toFixed(prec)}m (${slope.toFixed(0)}%)`;
        const fs = st.fontSize || 11;
        ctx.font = `600 ${fs}px ui-monospace, monospace`;
        const tw = ctx.measureText(label).width + 10;
        const bh = fs + 6;
        const offY = st.textPos === 'center' ? 0 : -(bh * 0.5 + 5);

        ctx.save();
        ctx.translate(mx, my);
        ctx.rotate(ang);
        ctx.fillStyle = pal.dimBg;
        ctx.strokeStyle = isSelected ? col : pal.dimBorder;
        ctx.lineWidth = isSelected ? 1.5 : 0.9;
        this._roundRect(ctx, -tw * 0.5, offY - bh * 0.5, tw, bh, 3);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = col;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(label, 0, offY + 0.5);
        ctx.restore();

        if (!isDraft && dim.id) {
          const cxBox = mx - Math.sin(ang) * offY;
          const cyBox = my + Math.cos(ang) * offY;
          this.dimHitBoxes.push({ id: dim.id, cx: cxBox, cy: cyBox, x: cxBox - tw * 0.5, y: cyBox - bh * 0.5, w: tw, h: bh, ang });
        }
      }
      ctx.restore();
    }

    _drawPolyObjectDims(ctx, pts, pal, isSelected = false) {
      if (!pts || pts.length < 3) return;
      const n = pts.length;
      // Compute CCW orientation so outward normal points cleanly outside the object
      let signed2 = 0;
      for (let i = 0; i < n; i++) {
        const a = pts[i], b = pts[(i + 1) % n];
        signed2 += a.x * b.y - b.x * a.y;
      }
      const ccw = signed2 >= 0 ? 1 : -1;
      // For rectangles (4 pts), label the first 2 adjacent sides (W & D) to avoid clutter; for polygons, label all edges >= 1.5m
      const maxEdges = n === 4 ? 2 : n;
      ctx.save();
      ctx.font = '600 9px ui-monospace, monospace';
      for (let i = 0; i < maxEdges; i++) {
        const a = pts[i], b = pts[(i + 1) % n];
        const wLen = Math.hypot(b.x - a.x, b.y - a.y);
        if (wLen < 1.2) continue;
        const sa = this.worldToScreen(a.x, a.y);
        const sb = this.worldToScreen(b.x, b.y);
        const sLen = Math.hypot(sb.x - sa.x, sb.y - sa.y);
        if (!isSelected && sLen < 34) continue;
        const tx = (b.x - a.x) / wLen, ty = (b.y - a.y) / wLen;
        const outWx = ccw > 0 ? ty : -ty;
        const outWy = ccw > 0 ? -tx : tx;
        const midW = { x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5 };
        const offM = 10 / Math.max(1, this.cam.pxPerM);
        const pOut = this.worldToScreen(midW.x + outWx * offM, midW.y + outWy * offM);
        let ang = Math.atan2(sb.y - sa.y, sb.x - sa.x);
        if (ang > Math.PI * 0.5) ang -= Math.PI;
        else if (ang < -Math.PI * 0.5) ang += Math.PI;
        const txt = `${Number(wLen.toFixed(1))} m`;
        ctx.save();
        ctx.translate(pOut.x, pOut.y);
        ctx.rotate(ang);
        const tw = ctx.measureText(txt).width + 6;
        ctx.fillStyle = pal.dimBg;
        ctx.fillRect(-tw * 0.5, -6, tw, 12);
        ctx.fillStyle = isSelected ? pal.ink : pal.inkSoft;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(txt, 0, 0.5);
        ctx.restore();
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

      // Illustrator-style Cubic Bézier Pen Path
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
          const p0 = this.worldToScreen(anchors[0].x, anchors[0].y);
          ctx.moveTo(p0.x, p0.y);
          const nSeg = ann.closed ? anchors.length : anchors.length - 1;
          for (let i = 0; i < nSeg; i++) {
            const a = anchors[i];
            const b = anchors[(i + 1) % anchors.length];
            const c1 = this.worldToScreen(a.x + (a.outX || 0), a.y + (a.outY || 0));
            const c2 = this.worldToScreen(b.x + (b.inX || 0), b.y + (b.inY || 0));
            const pb = this.worldToScreen(b.x, b.y);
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

          // Optional start/end arrowheads aligned to exact curve tangents
          if (!ann.closed && !isDraft) {
            const a0 = anchors[0], a1 = anchors[1];
            const s0 = this.worldToScreen(a0.x, a0.y);
            const sT0 = Math.hypot(a0.outX || 0, a0.outY || 0) > 0.02
              ? this.worldToScreen(a0.x + a0.outX, a0.y + a0.outY)
              : this.worldToScreen(a1.x, a1.y);
            const l0 = Math.hypot(sT0.x - s0.x, sT0.y - s0.y);
            if (l0 > 4 && (ann.startCap || 'none') !== 'none') {
              this._drawCap(ctx, s0, -(sT0.x - s0.x) / l0, -(sT0.y - s0.y) / l0, ann.startCap, sw, col);
            }
            const ae = anchors[anchors.length - 1], ap = anchors[anchors.length - 2];
            const se = this.worldToScreen(ae.x, ae.y);
            const sTe = Math.hypot(ae.inX || 0, ae.inY || 0) > 0.02
              ? this.worldToScreen(ae.x + ae.inX, ae.y + ae.inY)
              : this.worldToScreen(ap.x, ap.y);
            const le = Math.hypot(se.x - sTe.x, se.y - sTe.y);
            if (le > 4 && (ann.endCap || 'none') !== 'none') {
              this._drawCap(ctx, se, (se.x - sTe.x) / le, (se.y - sTe.y) / le, ann.endCap, sw, col);
            }
          }
        }

        // Illustrator-style anchor squares & Bézier tangent handles when selected or drafting
        if (drawHandles && (isSelected || isDraft)) {
          for (let i = 0; i < anchors.length; i++) {
            const a = anchors[i];
            const sp = this.worldToScreen(a.x, a.y);
            const hasIn = Math.hypot(a.inX || 0, a.inY || 0) > 0.05;
            const hasOut = Math.hypot(a.outX || 0, a.outY || 0) > 0.05;
            const isSelPt = !isDraft && this.selectedAnchor && this.selectedAnchor.annId === ann.id && this.selectedAnchor.idx === i;
            ctx.strokeStyle = '#2f6f9e';
            ctx.lineWidth = 1.1;
            if (hasIn) {
              const si = this.worldToScreen(a.x + a.inX, a.y + a.inY);
              ctx.beginPath(); ctx.moveTo(sp.x, sp.y); ctx.lineTo(si.x, si.y); ctx.stroke();
              ctx.fillStyle = '#2f6f9e';
              ctx.beginPath(); ctx.arc(si.x, si.y, 3.6, 0, Math.PI * 2); ctx.fill();
            }
            if (hasOut) {
              const so = this.worldToScreen(a.x + a.outX, a.y + a.outY);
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

      const s1 = this.worldToScreen(ann.p1.x, ann.p1.y);
      const s2 = this.worldToScreen(ann.p2.x, ann.p2.y);

      ctx.save();
      if (drawBody) {
        ctx.strokeStyle = col;
        ctx.lineWidth = isSelected ? sw + 0.8 : sw;
        if (ann.dashed || isDraft) ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(s1.x, s1.y);
        ctx.lineTo(s2.x, s2.y);
        ctx.stroke();
        ctx.setLineDash([]);

        const dx = s2.x - s1.x, dy = s2.y - s1.y;
        const len = Math.hypot(dx, dy);
        if (len > 4) {
          const ux = dx / len, uy = dy / len;
          this._drawCap(ctx, s1, -ux, -uy, ann.startCap || 'none', sw, col);
          this._drawCap(ctx, s2, ux, uy, ann.endCap || 'arrow', sw, col);
        }
      }

      if (drawHandles && isSelected) {
        for (const s of [s1, s2]) {
          ctx.fillStyle = pal.handleFill;
          ctx.strokeStyle = pal.ink;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(s.x, s.y, 5.2, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    _drawTextAnnotation(ctx, ann, isSelected, pal) {
      const s = this.worldToScreen(ann.x, ann.y);
      const col = this._resolveAnnColor(ann.color, pal);
      const fs = ann.fontSize || 12;
      const label = ann.text || '';
      if (!label) return;

      ctx.save();
      ctx.font = `600 ${fs}px sans-serif`;
      const tw = ctx.measureText(label).width + 12;
      const th = fs + 8;
      const bx = s.x - tw * 0.5;
      const by = s.y - th * 0.5;

      if (ann.boxed || isSelected) {
        ctx.fillStyle = pal.dimBg;
        ctx.strokeStyle = isSelected ? pal.ink : col;
        ctx.lineWidth = isSelected ? 1.4 : 1;
        this._roundRect(ctx, bx, by, tw, th, 4);
        ctx.fill();
        ctx.stroke();
      } else {
        ctx.strokeStyle = pal.bg;
        ctx.lineWidth = 3;
        ctx.lineJoin = 'round';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.strokeText(label, s.x, s.y);
      }

      ctx.fillStyle = col;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(label, s.x, s.y);
      this.annHitBoxes.push({ id: ann.id, x: bx, y: by, w: tw, h: th });
      ctx.restore();
    }

    _drawScaleAndNorth(ctx, w, h, pal) {
      // Choose clean metric bar length (positioned cleanly left of bottom-right North Arrow)
      const targetPx = 90;
      const rawM = targetPx / this.cam.pxPerM;
      const steps = [1, 2, 5, 10, 20, 25, 50, 100];
      let barM = steps[0];
      for (const st of steps) {
        if (st <= rawM * 1.4) barM = st;
      }
      const barPx = barM * this.cam.pxPerM;
      const bx = w - 64 - barPx;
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
      ctx.font = '10.5px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`${barM} m`, bx + barPx * 0.5, by - 7);

      // Clickable Rotatable North Arrow at BOTTOM-RIGHT
      const nx = w - 28;
      const ny = h - 30;
      this.northArrowBox = { cx: nx, cy: ny, r: 16 };
      const rRad = this._planRotRad();
      const rotDeg = Math.round((this.api.getState().planRotationDeg || 0));
      ctx.beginPath();
      ctx.arc(nx, ny, 14, 0, Math.PI * 2);
      ctx.strokeStyle = Math.abs(rotDeg) > 0 ? pal.ink : pal.northRing;
      ctx.lineWidth = Math.abs(rotDeg) > 0 ? 1.5 : 1.1;
      ctx.fillStyle = pal.northBg;
      ctx.fill();
      ctx.stroke();

      ctx.save();
      ctx.translate(nx, ny);
      ctx.rotate(-rRad);
      ctx.beginPath();
      ctx.moveTo(0, -9);
      ctx.lineTo(-3.5, 4);
      ctx.lineTo(0, 1);
      ctx.lineTo(3.5, 4);
      ctx.closePath();
      ctx.fillStyle = pal.ink;
      ctx.fill();
      ctx.font = '700 8px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('N', 0, -17);
      ctx.restore();
      if (Math.abs(rotDeg) > 0) {
        ctx.fillStyle = pal.ink;
        ctx.font = '700 8px ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.fillText(`${rotDeg}°`, nx, ny + 21);
      }
      ctx.restore();
    }

    _roundRect(ctx, x, y, w, h, r) {
      ctx.beginPath();
      ctx.moveTo(x + r, y);
      ctx.lineTo(x + w - r, y);
      ctx.quadraticCurveTo(x + w, y, x + w, y + r);
      ctx.lineTo(x + w, y + h - r);
      ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
      ctx.lineTo(x + r, y + h);
      ctx.quadraticCurveTo(x, y + h, x, y + h - r);
      ctx.lineTo(x, y + r);
      ctx.quadraticCurveTo(x, y, x + r, y);
      ctx.closePath();
    }

    _truncate(ctx, text, maxW) {
      if (ctx.measureText(text).width <= maxW) return text;
      let s = text;
      while (s.length > 2 && ctx.measureText(s + '…').width > maxW) {
        s = s.slice(0, -1);
      }
      return s + '…';
    }

    _hexToRgb(hex) {
      const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
      return m ? { r: parseInt(m[1], 16), g: parseInt(m[2], 16), b: parseInt(m[3], 16) } : { r: 120, g: 120, b: 120 };
    }

    _mixColor(hexA, hexB, t) {
      const a = this._hexToRgb(hexA);
      const b = this._hexToRgb(hexB);
      const k = Math.max(0, Math.min(1, t));
      const r = Math.round(a.r + (b.r - a.r) * k);
      const g = Math.round(a.g + (b.g - a.g) * k);
      const bl = Math.round(a.b + (b.b - a.b) * k);
      return `rgb(${r},${g},${bl})`;
    }

    _drawScaledSheetFrame(ctx, w, h, dpr, opts) {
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
      const boxW = Math.max(barPx + 28 * cssPxPerMm, 94 * cssPxPerMm);
      const bx = w - pad - boxW - 4 * cssPxPerMm;
      const by = h - pad - boxH - 4 * cssPxPerMm;

      ctx.fillStyle = opts.lightPaper ? 'rgba(255,255,255,0.94)' : pal.badgeBg;
      ctx.strokeStyle = pal.ink;
      ctx.lineWidth = 0.25 * cssPxPerMm;
      ctx.fillRect(bx, by, boxW, boxH);
      ctx.strokeRect(bx, by, boxW, boxH);

      // North arrow on right side of title block
      const nx = bx + boxW - 10 * cssPxPerMm;
      const ny = by + boxH * 0.52;
      const rRad = this._planRotRad();
      ctx.save();
      ctx.translate(nx, ny);
      ctx.rotate(-rRad);
      const nr = 4.2 * cssPxPerMm;
      ctx.beginPath();
      ctx.moveTo(0, -nr);
      ctx.lineTo(-nr * 0.42, nr * 0.45);
      ctx.lineTo(0, nr * 0.12);
      ctx.lineTo(nr * 0.42, nr * 0.45);
      ctx.closePath();
      ctx.fillStyle = pal.ink;
      ctx.fill();
      ctx.font = `700 ${(2.6 * cssPxPerMm).toFixed(2)}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('N', 0, -nr - 2.1 * cssPxPerMm);
      ctx.restore();

      // Title + scale label
      const tx = bx + 3.5 * cssPxPerMm;
      ctx.fillStyle = pal.ink;
      ctx.font = `700 ${(2.8 * cssPxPerMm).toFixed(2)}px sans-serif`;
      ctx.textAlign = 'left';
      ctx.textBaseline = 'top';
      ctx.fillText(`GROUNDWORK KOTAGIRI · PLAN · 1:${scale}`, tx, by + 2.4 * cssPxPerMm);

      ctx.fillStyle = pal.inkSub;
      ctx.font = `${(2.2 * cssPxPerMm).toFixed(2)}px ui-monospace, monospace`;
      ctx.fillText(opts.paperLabel || `${Math.round(opts.pageWmm)}×${Math.round(opts.pageHmm)} mm`, tx, by + 6.0 * cssPxPerMm);

      // 4-segment architectural graphic scale bar (exact barPx)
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
      const prevDpr = this._curDpr;
      const prevCam = { ...this.cam };
      const prevExportSize = this._exportSize;
      const prevLightPaper = this._exportLightPaper;
      const prevDimHit = this.dimHitBoxes;
      const prevSecTxt = this.sectionTextBoxes;
      const prevAnnHit = this.annHitBoxes;
      const prevRefBtns = this._refImgLockBtns;
      const prevNorth = this.northArrowBox;

      try {
        this.canvas = offCanvas;
        this.ctx = offCtx;
        this._curDpr = dpr;
        this._exportSize = { w: logicalW, h: logicalH, dpr };
        this._exportLightPaper = !!opts.lightPaper;
        this.cam = {
          cx: opts.cx !== undefined ? opts.cx : prevCam.cx,
          cy: opts.cy !== undefined ? opts.cy : prevCam.cy,
          pxPerM: (1000 / scale) * cssPxPerMm
        };
        this.render();
        if (opts.includeTitleBlock !== false) {
          this._drawScaledSheetFrame(offCtx, logicalW, logicalH, dpr, {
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
        this._curDpr = prevDpr;
        this.cam = prevCam;
        this._exportSize = prevExportSize;
        this._exportLightPaper = prevLightPaper;
        this.dimHitBoxes = prevDimHit;
        this.sectionTextBoxes = prevSecTxt;
        this.annHitBoxes = prevAnnHit;
        this._refImgLockBtns = prevRefBtns;
        this.northArrowBox = prevNorth;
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
      const w = isScaled ? Math.max(50, Number(opts.pageWmm) || 420) : Math.max(800, this.canvas.clientWidth || 1000);
      const h = isScaled ? Math.max(50, Number(opts.pageHmm) || 297) : Math.max(600, this.canvas.clientHeight || 700);
      const unitPerM = isScaled ? (1000 / scale) : this.cam.pxPerM;
      const u = isScaled ? (25.4 / 96) : 1;
      const camCx = isScaled && opts.cx !== undefined ? opts.cx : this.cam.cx;
      const camCy = isScaled && opts.cy !== undefined ? opts.cy : this.cam.cy;

      const state = this.api.getState();
      const site = window.GROUNDWORK_SITE;
      const eng = window.GROUNDWORK_ENGINE;
      const prog = window.GROUNDWORK_PROGRAM;
      const rRad = this._planRotRad();
      const cR = Math.cos(rRad), sR = Math.sin(rRad);

      const toS = (wx, wy) => {
        const dx = wx - camCx;
        const dy = wy - camCy;
        const rx = Math.abs(rRad) < 1e-6 ? dx : (dx * cR - dy * sR);
        const ry = Math.abs(rRad) < 1e-6 ? dy : (dx * sR + dy * cR);
        return {
          x: (w * 0.5 + rx * unitPerM).toFixed(2),
          y: (h * 0.5 - ry * unitPerM).toFixed(2)
        };
      };
      const polyPath = (pts, closed) => {
        if (!pts || !pts.length) return '';
        return pts.map((p, i) => {
          const px = Array.isArray(p) ? p[0] : p.x;
          const py = Array.isArray(p) ? p[1] : p.y;
          const s = toS(px, py);
          return `${i === 0 ? 'M' : 'L'}${s.x},${s.y}`;
        }).join(' ') + (closed ? ' Z' : '');
      };

      const prevLight = this._exportLightPaper;
      this._exportLightPaper = !!(opts && opts.lightPaper);
      const pal = this._palette();
      this._exportLightPaper = prevLight;

      const parts = [];
      const dimAttrs = isScaled
        ? `width="${w.toFixed(2)}mm" height="${h.toFixed(2)}mm" viewBox="0 0 ${w.toFixed(2)} ${h.toFixed(2)}"`
        : `width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"`;
      parts.push(`<svg xmlns="http://www.w3.org/2000/svg" ${dimAttrs}>`);
      parts.push(`<rect width="${w.toFixed(2)}" height="${h.toFixed(2)}" fill="${pal.bg}"/>`);

      if (state.layers.roads && site.roadContours) {
        for (const rc of site.roadContours) {
          parts.push(`<path d="${polyPath(rc.pts, rc.closed)}" fill="${pal.roadFill}" stroke="${pal.roadStroke}" stroke-width="${(1 * u).toFixed(3)}"/>`);
        }
      }
      if (state.layers.waterways && site.waterways) {
        for (const ww of site.waterways) {
          parts.push(`<path d="${polyPath(ww.pts, false)}" fill="none" stroke="${pal.water}" stroke-width="${(2 * u).toFixed(3)}"/>`);
        }
      }
      if (state.layers.contours && site.contours5m) {
        for (const c5 of site.contours5m) {
          parts.push(`<path d="${polyPath(c5.pts, c5.closed)}" fill="none" stroke="${pal.contourText}" stroke-opacity="0.55" stroke-width="${(1 * u).toFixed(3)}"/>`);
        }
      }
      if (state.layers.buildings && site.buildings) {
        for (const b of site.buildings) {
          if (eng.isBuildingInsidePlot(b) && !state.layers.plotBuildings) continue;
          if (b.fp && b.fp.length >= 3) {
            parts.push(`<path d="${polyPath(b.fp, true)}" fill="${pal.bldgFill}" stroke="${pal.bldgStroke}" stroke-width="${(0.9 * u).toFixed(3)}"/>`);
          }
        }
      }
      if (state.layers.siteBoundary && site.siteBoundary) {
        parts.push(`<path d="${polyPath(site.siteBoundary, true)}" fill="${pal.boundaryFill}" stroke="${pal.boundaryStroke}" stroke-width="${(1.8 * u).toFixed(3)}" stroke-dasharray="${(8 * u).toFixed(2)} ${(4 * u).toFixed(2)}"/>`);
      }

      // Grading Pads & Stepped Terraces
      const siteTools = window.GROUNDWORK_SITE_TOOLS;
      for (const mod of (state.terrainMods || [])) {
        if (!mod.pts || mod.pts.length < 3) continue;
        if (mod.mode === 'terrace' && eng.computeTerraceLayout) {
          const layout = eng.computeTerraceLayout(mod);
          if (layout && layout.tiers && layout.tiers.length) {
            const tierCount = layout.tiers.length;
            const lightMode = !!(opts && opts.lightPaper) || state.theme !== 'dark';
            layout.tiers.forEach((tier, tIdx) => {
              if (!tier.poly || tier.poly.length < 3) return;
              const tNorm = tierCount > 1 ? (tIdx / (tierCount - 1)) : 0.5;
              const fillTier = lightMode
                ? `rgba(${Math.round(138 - 30 * tNorm)}, ${Math.round(172 - 22 * tNorm)}, ${Math.round(122 - 22 * tNorm)}, 0.42)`
                : `rgba(${Math.round(112 - 26 * tNorm)}, ${Math.round(146 - 20 * tNorm)}, ${Math.round(98 - 20 * tNorm)}, 0.44)`;
              parts.push(`<path d="${polyPath(tier.poly, true)}" fill="${fillTier}" stroke="${mod.riserStyle === 'stone' ? pal.padWall : pal.inkMuted}" stroke-width="${((mod.riserStyle === 'stone' ? 1.5 : 0.85) * u).toFixed(3)}"/>`);
            });
          }
          parts.push(`<path d="${polyPath(mod.pts, true)}" fill="none" stroke="${pal.inkSub}" stroke-width="${(1.2 * u).toFixed(3)}" stroke-dasharray="${(5 * u).toFixed(2)} ${(3 * u).toFixed(2)}"/>`);
        } else if (mod.retainingWalls !== false && siteTools && siteTools.buildMonolithicRetainingWallData) {
          const wd = siteTools.buildMonolithicRetainingWallData(mod);
          if (wd && wd.outerPts && wd.outerPts.length >= 3) {
            parts.push(`<path d="${polyPath(wd.outerPts, true)}" fill="none" stroke="${pal.padWall}" stroke-width="${(1.4 * u).toFixed(3)}"/>`);
          }
          if (wd && wd.innerPts && wd.innerPts.length >= 3) {
            parts.push(`<path d="${polyPath(wd.innerPts, true)}" fill="none" stroke="${pal.padWall}" stroke-width="${(1.4 * u).toFixed(3)}"/>`);
          }
        }
      }

      const activeKws = this.api.getActiveKeywordSet();
      const svgObjOp = this._getObjOpacity(state);
      const bubbleOpacity = svgObjOp >= 0.995 ? '1.0' : (svgObjOp * 0.65).toFixed(2);
      const showKws = state.layers.planKeywords !== false;
      const vols = [...state.volumes].sort((a, b) => (a.zOrder || 0) - (b.zOrder || 0));
      for (const vol of vols) {
        const cat = prog.getSpaceStyle(vol);
        const dims = eng.getEffectiveDims(vol, state.useGross);
        const center = toS(vol.x, vol.y);
        const pw = dims.w * unitPerM;
        const pd = dims.d * unitPerM;
        const deg = -(((vol.rot || 0) * 180 / Math.PI) + (state.planRotationDeg || 0));
        parts.push(`<g transform="translate(${center.x},${center.y}) rotate(${deg.toFixed(2)})">`);
        parts.push(`<rect x="${(-pw / 2).toFixed(2)}" y="${(-pd / 2).toFixed(2)}" width="${pw.toFixed(2)}" height="${pd.toFixed(2)}" fill="${cat.color}" fill-opacity="${bubbleOpacity}" stroke="${cat.color}" stroke-width="${(1.4 * u).toFixed(3)}"/>`);
        const roof = eng.getRoofSpec(vol);
        if (roof.type !== 'flat' || roof.overhang > 0.05) {
          const ovPx = roof.overhang * unitPerM;
          const epw = pw + ovPx * 2, epd = pd + ovPx * 2;
          if (ovPx > 1.2 * u) {
            parts.push(`<rect x="${(-epw / 2).toFixed(2)}" y="${(-epd / 2).toFixed(2)}" width="${epw.toFixed(2)}" height="${epd.toFixed(2)}" fill="none" stroke="${pal.ink}" stroke-opacity="0.35" stroke-width="${(0.9 * u).toFixed(3)}" stroke-dasharray="${(3 * u).toFixed(2)} ${(3 * u).toFixed(2)}"/>`);
          }
          if (roof.type === 'gable') {
            if (roof.dir === 0 || roof.dir === 180) {
              parts.push(`<line x1="${(-epw / 2).toFixed(2)}" y1="0" x2="${(epw / 2).toFixed(2)}" y2="0" stroke="${pal.ink}" stroke-opacity="0.35" stroke-width="${(0.9 * u).toFixed(3)}"/>`);
            } else {
              parts.push(`<line x1="0" y1="${(-epd / 2).toFixed(2)}" x2="0" y2="${(epd / 2).toFixed(2)}" stroke="${pal.ink}" stroke-opacity="0.35" stroke-width="${(0.9 * u).toFixed(3)}"/>`);
            }
          } else if (roof.type === 'hip') {
            if (pw >= pd) {
              const rx = Math.max(0, (pw - pd) * 0.5);
              parts.push(`<path d="M${(-epw / 2).toFixed(2)},${(-epd / 2).toFixed(2)} L${(-rx).toFixed(2)},0 L${(-epw / 2).toFixed(2)},${(epd / 2).toFixed(2)} M${(epw / 2).toFixed(2)},${(-epd / 2).toFixed(2)} L${rx.toFixed(2)},0 L${(epw / 2).toFixed(2)},${(epd / 2).toFixed(2)} M${(-rx).toFixed(2)},0 L${rx.toFixed(2)},0" fill="none" stroke="${pal.ink}" stroke-opacity="0.35" stroke-width="${(0.9 * u).toFixed(3)}"/>`);
            } else {
              const ry = Math.max(0, (pd - pw) * 0.5);
              parts.push(`<path d="M${(-epw / 2).toFixed(2)},${(-epd / 2).toFixed(2)} L0,${(-ry).toFixed(2)} L${(epw / 2).toFixed(2)},${(-epd / 2).toFixed(2)} M${(-epw / 2).toFixed(2)},${(epd / 2).toFixed(2)} L0,${ry.toFixed(2)} L${(epw / 2).toFixed(2)},${(epd / 2).toFixed(2)} M0,${(-ry).toFixed(2)} L0,${ry.toFixed(2)}" fill="none" stroke="${pal.ink}" stroke-opacity="0.35" stroke-width="${(0.9 * u).toFixed(3)}"/>`);
            }
          }
        }
        parts.push(`<text x="0" y="${(-3 * u).toFixed(2)}" text-anchor="middle" font-family="sans-serif" font-size="${(11 * u).toFixed(2)}" font-weight="600" fill="${pal.ink}">${this._esc((vol.ref || vol.id) + ' ' + vol.short)}</text>`);
        parts.push(`<text x="0" y="${(11 * u).toFixed(2)}" text-anchor="middle" font-family="monospace" font-size="${(10 * u).toFixed(2)}" fill="${pal.inkSub}">${dims.totalArea.toFixed(0)} m²</text>`);
        if (state.layers.rectDims && pw >= 38 * u && pd >= 24 * u) {
          parts.push(`<text x="0" y="${(-pd / 2 - 6 * u).toFixed(2)}" text-anchor="middle" font-family="monospace" font-size="${(9.5 * u).toFixed(2)}" fill="${pal.inkSub}">${Number(dims.w.toFixed(2))} m</text>`);
          parts.push(`<text x="${(-pw / 2 - 6 * u).toFixed(2)}" y="0" text-anchor="middle" transform="rotate(-90 ${(-pw / 2 - 6 * u).toFixed(2)} 0)" font-family="monospace" font-size="${(9.5 * u).toFixed(2)}" fill="${pal.inkSub}">${Number(dims.d.toFixed(2))} m</text>`);
        }
        parts.push(`</g>`);
      }

      // Section cut lines in Plan (SVG)
      if (state.layers.sectionLines !== false && eng.getPlaneBasis) {
        const activePlane = this.api.getActivePlane ? this.api.getActivePlane() : null;
        for (const p of (state.planes || [])) {
          const basis = eng.getPlaneBasis(p);
          const ptsW = basis.polylineWorld && basis.polylineWorld.length >= 2
            ? basis.polylineWorld
            : [eng.planeToWorld(-78, 0, basis), eng.planeToWorld(78, 0, basis)];
          const isAct = !!(activePlane && p.id === activePlane.id);
          const polyStr = ptsW.map(pt => { const s = toS(pt.x, pt.y); return `${s.x},${s.y}`; }).join(' ');
          const sa = toS(ptsW[0].x, ptsW[0].y);
          const sb = toS(ptsW[ptsW.length - 1].x, ptsW[ptsW.length - 1].y);
          parts.push(`<polyline points="${polyStr}" fill="none" stroke="${isAct ? pal.sectionStroke : pal.sectionMuted}" stroke-width="${((isAct ? 1.7 : 1.1) * u).toFixed(3)}" stroke-dasharray="${(9 * u).toFixed(2)} ${(4 * u).toFixed(2)} ${(2 * u).toFixed(2)} ${(4 * u).toFixed(2)}"/>`);
          parts.push(`<text x="${sa.x}" y="${(parseFloat(sa.y) - 4 * u).toFixed(2)}" text-anchor="middle" font-family="sans-serif" font-size="${(10 * u).toFixed(2)}" font-weight="700" fill="${pal.sectionStroke}">Sec ${this._esc(p.name)}</text>`);
          parts.push(`<text x="${sb.x}" y="${(parseFloat(sb.y) - 4 * u).toFixed(2)}" text-anchor="middle" font-family="sans-serif" font-size="${(10 * u).toFixed(2)}" font-weight="700" fill="${pal.sectionStroke}">${this._esc(p.name)}'</text>`);
        }
      }

      // Bridges
      if (showKws) {
        for (let i = 0; i < vols.length; i++) {
          for (let j = i + 1; j < vols.length; j++) {
            const A = vols[i], B = vols[j];
            if (eng.minEdgeDistanceRects(A, B, state.useGross) > 9.0) continue;
            const rel = prog.computeRelevance(A, B, activeKws);
            if (rel.sharedKeywords.length === 0) continue;
            const pA = toS(A.x, A.y), pB = toS(B.x, B.y);
            const mx = (parseFloat(pA.x) + parseFloat(pB.x)) * 0.5;
            const my = (parseFloat(pA.y) + parseFloat(pB.y)) * 0.5;
            const txt = rel.sharedKeywords.slice(0, 3).map(k => this.api.getKeywordLabel(k)).join(' · ');
            parts.push(`<line x1="${pA.x}" y1="${pA.y}" x2="${pB.x}" y2="${pB.y}" stroke="${pal.linkDirect}" stroke-width="${(1 * u).toFixed(3)}"/>`);
            parts.push(`<text x="${mx.toFixed(2)}" y="${my.toFixed(2)}" text-anchor="middle" font-family="sans-serif" font-size="${(9.5 * u).toFixed(2)}" fill="${pal.ink}">${this._esc(txt)}</text>`);
          }
        }
      }

      // Annotations (SVG - including Bezier Pen Paths)
      if (state.layers.annotations) {
        for (const ann of (state.annotations || []).filter(a => a.view === 'plan')) {
          const col = this._resolveAnnColor(ann.color, pal);
          if (ann.type === 'line') {
            const sw = ((ann.strokeWidth || 1.5) * u).toFixed(3);
            const dash = ann.dashed ? ` stroke-dasharray="${(5 * u).toFixed(2)} ${(4 * u).toFixed(2)}"` : '';
            if (ann.anchors && ann.anchors.length >= 2) {
              const nSeg = ann.closed ? ann.anchors.length : ann.anchors.length - 1;
              const pFirst = toS(ann.anchors[0].x, ann.anchors[0].y);
              let d = `M${pFirst.x},${pFirst.y}`;
              for (let k = 0; k < nSeg; k++) {
                const a = ann.anchors[k];
                const b = ann.anchors[(k + 1) % ann.anchors.length];
                const c1 = toS(a.x + (a.outX || 0), a.y + (a.outY || 0));
                const c2 = toS(b.x + (b.inX || 0), b.y + (b.inY || 0));
                const p3 = toS(b.x, b.y);
                d += ` C${c1.x},${c1.y} ${c2.x},${c2.y} ${p3.x},${p3.y}`;
              }
              if (ann.closed) d += ' Z';
              const fillAttr = ann.closed && ann.fillColor && ann.fillColor !== 'none'
                ? `fill="${this._resolveAnnColor(ann.fillColor, pal)}" fill-opacity="0.24"`
                : 'fill="none"';
              parts.push(`<path d="${d}" ${fillAttr} stroke="${col}" stroke-width="${sw}"${dash}/>`);
            } else if (ann.p1 && ann.p2) {
              const p1 = toS(ann.p1.x, ann.p1.y), p2 = toS(ann.p2.x, ann.p2.y);
              parts.push(`<line x1="${p1.x}" y1="${p1.y}" x2="${p2.x}" y2="${p2.y}" stroke="${col}" stroke-width="${sw}"${dash}/>`);
            }
          } else if (ann.type === 'text') {
            const p = toS(ann.x, ann.y);
            parts.push(`<text x="${p.x}" y="${p.y}" text-anchor="middle" dominant-baseline="central" font-family="sans-serif" font-size="${((ann.fontSize || 12) * u).toFixed(2)}" font-weight="600" fill="${col}">${this._esc(ann.text || '')}</text>`);
          }
        }
      }

      // Scaled Architectural Border, Exact Scale Bar (mm), North Arrow & Title Block
      if (isScaled && opts.includeTitleBlock !== false) {
        const pad = 6;
        parts.push(`<rect x="${pad}" y="${pad}" width="${(w - pad * 2).toFixed(2)}" height="${(h - pad * 2).toFixed(2)}" fill="none" stroke="${pal.ink}" stroke-width="0.35"/>`);
        let barM = 1;
        for (const s of [1, 2, 5, 10, 20, 25, 50, 100, 200]) {
          if (s * unitPerM <= 65) barM = s;
        }
        const barMm = barM * unitPerM;
        const boxH = 17;
        const boxW = Math.max(barMm + 28, 94);
        const bx = w - pad - boxW - 4;
        const by = h - pad - boxH - 4;
        parts.push(`<rect x="${bx.toFixed(2)}" y="${by.toFixed(2)}" width="${boxW.toFixed(2)}" height="${boxH.toFixed(2)}" fill="${opts.lightPaper ? '#ffffff' : pal.bg}" fill-opacity="0.94" stroke="${pal.ink}" stroke-width="0.25"/>`);

        const nx = bx + boxW - 10;
        const ny = by + boxH * 0.52;
        const rDeg = -(state.planRotationDeg || 0);
        parts.push(`<g transform="translate(${nx.toFixed(2)},${ny.toFixed(2)}) rotate(${rDeg.toFixed(2)})">`);
        parts.push(`<polygon points="0,-4.2 -1.8,1.9 0,0.5 1.8,1.9" fill="${pal.ink}"/>`);
        parts.push(`<text x="0" y="-6.1" text-anchor="middle" dominant-baseline="central" font-family="sans-serif" font-size="2.6" font-weight="700" fill="${pal.ink}">N</text>`);
        parts.push(`</g>`);

        const tx = bx + 3.5;
        parts.push(`<text x="${tx.toFixed(2)}" y="${(by + 4.5).toFixed(2)}" font-family="sans-serif" font-size="2.8" font-weight="700" fill="${pal.ink}">GROUNDWORK KOTAGIRI · PLAN · 1:${scale}</text>`);
        parts.push(`<text x="${tx.toFixed(2)}" y="${(by + 8.0).toFixed(2)}" font-family="monospace" font-size="2.2" fill="${pal.inkSub}">${this._esc(opts.paperLabel || `${Math.round(w)}×${Math.round(h)} mm`)}</text>`);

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

    _computeMoveSnap(dx, dy, state, customProxy = null) {
      const eng = window.GROUNDWORK_ENGINE;
      const dragIds = customProxy ? new Set([customProxy.id]) : new Set(Object.keys(this.dragState.origins));
      const primaryId = customProxy ? customProxy.id : this.dragState.primaryId;
      const orig = customProxy
        ? { x: customProxy.x, y: customProxy.y, rot: customProxy.rot || 0 }
        : this.dragState.origins[primaryId];
      const primaryVol = customProxy ? customProxy : this.api.getVolume(primaryId);
      if (!orig || !primaryVol) return { dx, dy, snapRot: null, guides: [] };

      const rawX = orig.x + dx;
      const rawY = orig.y + dy;
      const snapTol = Math.max(0.45, Math.min(2.2, 11 / Math.max(0.5, this.cam.pxPerM)));
      const dimsA = customProxy
        ? { w: customProxy.w, d: customProxy.d }
        : eng.getEffectiveDims(primaryVol, state.useGross);
      const isSingle = dragIds.size === 1;

      const targets = [];
      for (const v of state.volumes) {
        if (!dragIds.has(v.id)) {
          const d = eng.getEffectiveDims(v, state.useGross);
          targets.push({ id: v.id, ref: v.ref || v.id, x: v.x, y: v.y, w: d.w, d: d.d, rot: v.rot || 0 });
        }
      }
      for (const cItem of (state.circulations || [])) {
        if (!dragIds.has(cItem.id)) {
          targets.push({ id: cItem.id, ref: cItem.name, x: cItem.x, y: cItem.y, w: cItem.length, d: cItem.width, rot: cItem.rot || 0 });
        }
      }
      for (const m of (state.terrainMods || [])) {
        if (dragIds.has(m.id)) continue;
        if (m.pts && m.pts.length >= 3) {
          const obb = window.GROUNDWORK_SITE_TOOLS.getTerrainModOBB(m);
          targets.push({ id: m.id, ref: m.name, x: obb.cx, y: obb.cy, w: obb.w, d: obb.d, rot: obb.rot });
        }
      }
      for (const s of (state.slabs || [])) {
        if (dragIds.has(s.id) || !s.pts || s.pts.length < 3) continue;
        const obb = window.GROUNDWORK_SITE_TOOLS.getTerrainModOBB(s);
        targets.push({ id: s.id, ref: s.name, x: obb.cx, y: obb.cy, w: obb.w, d: obb.d, rot: obb.rot });
      }
      for (const cn of (state.canopies || [])) {
        if (dragIds.has(cn.id) || !cn.pts || cn.pts.length < 3) continue;
        const obb = window.GROUNDWORK_SITE_TOOLS.getTerrainModOBB(cn);
        targets.push({ id: cn.id, ref: cn.name, x: obb.cx, y: obb.cy, w: obb.w, d: obb.d, rot: obb.rot });
      }

      let bestU = null;
      let bestV = null;

      for (const B of targets) {
        const rotB = B.rot || 0;
        const cB = Math.cos(rotB);
        const sB = Math.sin(rotB);
        const rx = (rawX - B.x) * cB + (rawY - B.y) * sB;
        const ry = -(rawX - B.x) * sB + (rawY - B.y) * cB;

        const hBx = B.w * 0.5;
        const hBy = B.d * 0.5;

        let dA = (orig.rot || 0) - rotB;
        dA = Math.atan2(Math.sin(dA), Math.cos(dA));
        const qStep = Math.round(dA / (Math.PI * 0.5)) * (Math.PI * 0.5);
        const canAutoAngle = isSingle && Math.abs(dA - qStep) <= 0.28;
        const candRot = canAutoAngle ? (rotB + qStep) : (orig.rot || 0);
        const relRot = candRot - rotB;
        const ca = Math.abs(Math.cos(relRot));
        const sa = Math.abs(Math.sin(relRot));
        const hAx = (dimsA.w * ca + dimsA.d * sa) * 0.5;
        const hAy = (dimsA.w * sa + dimsA.d * ca) * 0.5;

        if (Math.abs(rx) > hAx + hBx + 28 || Math.abs(ry) > hAy + hBy + 28) continue;

        const nearY = Math.abs(ry) <= hAy + hBy + snapTol;
        const nearX = Math.abs(rx) <= hAx + hBx + snapTol;
        const distV = Math.max(0, Math.abs(ry) - (hAy + hBy));
        const distU = Math.max(0, Math.abs(rx) - (hAx + hBx));

        const uCands = [
          { val: 0, edgeLocal: 0, kind: 'Center' },
          { val: -hBx + hAx, edgeLocal: -hBx, kind: 'Flush' },
          { val: hBx - hAx, edgeLocal: hBx, kind: 'Flush' }
        ];
        if (nearY) {
          uCands.push(
            { val: -(hBx + hAx), edgeLocal: -hBx, kind: 'Abut' },
            { val: hBx + hAx, edgeLocal: hBx, kind: 'Abut' }
          );
        }
        for (const uc of uCands) {
          const err = Math.abs(rx - uc.val);
          const score = err + distV * 0.025 + (uc.kind === 'Center' ? 0.16 : 0);
          if (err < snapTol && (!bestU || score < bestU.score)) {
            bestU = {
              err,
              score,
              B,
              rotB,
              cB,
              sB,
              targetRx: uc.val,
              edgeLocal: uc.edgeLocal,
              ry,
              hAx,
              hAy,
              hBx,
              hBy,
              candRot,
              angleMatched: canAutoAngle && Math.abs(dA - qStep) > 0.015,
              kind: uc.kind
            };
          }
        }

        const vCands = [
          { val: 0, edgeLocal: 0, kind: 'Center' },
          { val: -hBy + hAy, edgeLocal: -hBy, kind: 'Flush' },
          { val: hBy - hAy, edgeLocal: hBy, kind: 'Flush' }
        ];
        if (nearX) {
          vCands.push(
            { val: -(hBy + hAy), edgeLocal: -hBy, kind: 'Abut' },
            { val: hBy + hAy, edgeLocal: hBy, kind: 'Abut' }
          );
        }
        for (const vc of vCands) {
          const err = Math.abs(ry - vc.val);
          const score = err + distU * 0.025 + (vc.kind === 'Center' ? 0.16 : 0);
          if (err < snapTol && (!bestV || score < bestV.score)) {
            bestV = {
              err,
              score,
              B,
              rotB,
              cB,
              sB,
              targetRy: vc.val,
              edgeLocal: vc.edgeLocal,
              rx,
              hAx,
              hAy,
              hBx,
              hBy,
              candRot,
              angleMatched: canAutoAngle && Math.abs(dA - qStep) > 0.015,
              kind: vc.kind
            };
          }
        }
      }

      let snapX = rawX;
      let snapY = rawY;
      let snapRot = null;
      const guides = [];

      if (bestU && bestV) {
        // Intersect constraint 1: n1 . (p - B1) = targetRx  where n1 = (c1, s1)
        // with constraint 2:      n2 . (p - B2) = targetRy  where n2 = (-s2, c2)
        const n1x = bestU.cB, n1y = bestU.sB;
        const rhs1 = bestU.B.x * n1x + bestU.B.y * n1y + bestU.targetRx;
        const n2x = -bestV.sB, n2y = bestV.cB;
        const rhs2 = bestV.B.x * n2x + bestV.B.y * n2y + bestV.targetRy;
        const det = n1x * n2y - n1y * n2x;
        if (Math.abs(det) > 0.05) {
          snapX = (rhs1 * n2y - n1y * rhs2) / det;
          snapY = (n1x * rhs2 - rhs1 * n2x) / det;
        } else {
          snapX = rawX + (bestU.targetRx - ((rawX - bestU.B.x) * bestU.cB + (rawY - bestU.B.y) * bestU.sB)) * bestU.cB;
          snapY = rawY + (bestU.targetRx - ((rawX - bestU.B.x) * bestU.cB + (rawY - bestU.B.y) * bestU.sB)) * bestU.sB;
        }
      } else if (bestU) {
        const curRx = (rawX - bestU.B.x) * bestU.cB + (rawY - bestU.B.y) * bestU.sB;
        const shift = bestU.targetRx - curRx;
        snapX = rawX + shift * bestU.cB;
        snapY = rawY + shift * bestU.sB;
      } else if (bestV) {
        const curRy = -(rawX - bestV.B.x) * bestV.sB + (rawY - bestV.B.y) * bestV.cB;
        const shift = bestV.targetRy - curRy;
        snapX = rawX + shift * (-bestV.sB);
        snapY = rawY + shift * bestV.cB;
      }

      const rotSrc = (bestU && (!bestV || bestU.err <= bestV.err)) ? bestU : bestV;
      if (isSingle && rotSrc && (rotSrc.kind === 'Abut' || rotSrc.kind === 'Flush' || rotSrc.kind === 'Center')) {
        if (Math.abs((orig.rot || 0) - rotSrc.candRot) > 0.002) {
          snapRot = rotSrc.candRot;
        }
      }

      if (bestU) {
        const finRy = -(snapX - bestU.B.x) * bestU.sB + (snapY - bestU.B.y) * bestU.cB;
        const vMin = Math.min(-bestU.hBy, finRy - bestU.hAy) - 2.2;
        const vMax = Math.max(bestU.hBy, finRy + bestU.hAy) + 2.2;
        const toW = (u, v) => ({
          x: bestU.B.x + u * bestU.cB - v * bestU.sB,
          y: bestU.B.y + u * bestU.sB + v * bestU.cB
        });
        const label = bestU.kind + (snapRot !== null && bestU === rotSrc ? ' · ∠ Match' : '');
        guides.push({ kind: 'line', p1: toW(bestU.edgeLocal, vMin), p2: toW(bestU.edgeLocal, vMax), label });
      }
      if (bestV) {
        const finRx = (snapX - bestV.B.x) * bestV.cB + (snapY - bestV.B.y) * bestV.sB;
        const uMin = Math.min(-bestV.hBx, finRx - bestV.hAx) - 2.2;
        const uMax = Math.max(bestV.hBx, finRx + bestV.hAx) + 2.2;
        const toW = (u, v) => ({
          x: bestV.B.x + u * bestV.cB - v * bestV.sB,
          y: bestV.B.y + u * bestV.sB + v * bestV.cB
        });
        const label = bestV.kind + (snapRot !== null && bestV === rotSrc ? ' · ∠ Match' : '');
        guides.push({ kind: 'line', p1: toW(uMin, bestV.edgeLocal), p2: toW(uMax, bestV.edgeLocal), label });
      }

      return { dx: snapX - orig.x, dy: snapY - orig.y, snapRot, guides };
    }

    _computeRotateSnap(vol, rawAng, state) {
      const tol = 0.07; // ~4 deg
      const cands = [];
      for (let k = -2; k <= 2; k++) {
        cands.push({ ang: k * Math.PI * 0.5, label: '0° / 90°' });
      }
      const plane = this.api.getActivePlane();
      if (plane) {
        const pRad = (plane.angleDeg || 0) * Math.PI / 180;
        for (let k = -2; k <= 2; k++) {
          cands.push({ ang: pRad + k * Math.PI * 0.5, label: `∠ ${plane.name}-${plane.name}'` });
        }
      }
      for (const B of state.volumes) {
        if (B.id === vol.id) continue;
        const bRot = B.rot || 0;
        for (let k = -2; k <= 2; k++) {
          cands.push({ ang: bRot + k * Math.PI * 0.5, label: `∠ ${B.ref || B.id}` });
        }
      }
      for (const C of (state.circulations || [])) {
        if (C.id === vol.id) continue;
        const cRot = C.rot || 0;
        for (let k = -2; k <= 2; k++) {
          cands.push({ ang: cRot + k * Math.PI * 0.5, label: `∠ ${C.name || 'Circ'}` });
        }
      }
      for (const M of (state.terrainMods || [])) {
        if (M.id === vol.id || !M.pts || M.pts.length < 3) continue;
        const obb = window.GROUNDWORK_SITE_TOOLS.getTerrainModOBB(M);
        for (let k = -2; k <= 2; k++) {
          cands.push({ ang: obb.rot + k * Math.PI * 0.5, label: `∠ ${M.name || 'Pad'}` });
        }
      }

      let best = null;
      for (const cd of cands) {
        const diff = Math.atan2(Math.sin(cd.ang - rawAng), Math.cos(cd.ang - rawAng));
        const err = Math.abs(diff);
        if (err < tol && (!best || err < best.err)) {
          best = { ang: rawAng + diff, err, label: cd.label };
        }
      }
      if (!best) return { ang: rawAng, guides: [] };
      const rLen = Math.max(vol.w, vol.d) * 0.8 + 4;
      const ca = Math.cos(best.ang), sa = Math.sin(best.ang);
      return {
        ang: best.ang,
        guides: [{
          kind: 'line',
          p1: { x: vol.x - ca * rLen, y: vol.y - sa * rLen },
          p2: { x: vol.x + ca * rLen, y: vol.y + sa * rLen },
          label: best.label
        }]
      };
    }

    _computeResizeSnap(orig, origDims, handle, lx, ly, symmetric, state) {
      const eng = window.GROUNDWORK_ENGINE;
      // Tiered screen-adaptive tolerance: strong magnetic catch for adjacent masses, refined catch for mid-range flush alignment
      const nearTol = Math.max(0.45, Math.min(1.15, 10 / Math.max(0.5, this.cam.pxPerM)));
      const flushTol = Math.max(0.35, Math.min(0.65, 6.5 / Math.max(0.5, this.cam.pxPerM)));
      const rot = orig.rot || 0;
      const c = Math.cos(rot), s = Math.sin(rot);
      const wantU = handle.includes('e') || handle.includes('w');
      const wantV = handle.includes('n') || handle.includes('s');

      const uHalf0 = origDims.w * 0.5;
      const vHalf0 = origDims.d * 0.5;

      let bestU = null;
      let bestV = null;

      const siteTools = window.GROUNDWORK_SITE_TOOLS;
      const resizeTargets = [];
      const addTarget = (pts, targetRot, name) => {
        if (!pts || pts.length < 2) return;
        const dRot = (targetRot || 0) - rot;
        const isOrtho = Math.abs(Math.sin(dRot)) <= 0.12 || Math.abs(Math.cos(dRot)) <= 0.12;
        resizeTargets.push({ pts, isOrtho, name: name || '' });
      };

      for (const B of state.volumes) {
        if (B.id === orig.id) continue;
        addTarget(eng.getFootprintCorners(B, state.useGross), B.rot || 0, B.ref || B.short);
      }
      for (const m of (state.terrainMods || [])) {
        if (m.id === orig.id || !m.pts || m.pts.length < 3) continue;
        const obb = siteTools.getTerrainModOBB(m);
        addTarget(m.pts, obb.rot || 0, m.name);
      }
      for (const sl of (state.slabs || [])) {
        if (sl.id === orig.id || !sl.pts || sl.pts.length < 3) continue;
        const obb = siteTools.getTerrainModOBB(sl);
        addTarget(sl.pts, obb.rot || 0, sl.name);
      }
      for (const cn of (state.canopies || [])) {
        if (cn.id === orig.id || !cn.pts || cn.pts.length < 3) continue;
        const obb = siteTools.getTerrainModOBB(cn);
        addTarget(cn.pts, obb.rot || 0, cn.name);
      }
      for (const cItem of (state.circulations || [])) {
        if (cItem.id === orig.id) continue;
        addTarget(siteTools.getCirculationCorners(cItem), cItem.rot || 0, cItem.name);
      }

      for (const tgt of resizeTargets) {
        let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
        const localPts = [];
        for (const pt of tgt.pts) {
          const u = (pt.x - orig.x) * c + (pt.y - orig.y) * s;
          const v = -(pt.x - orig.x) * s + (pt.y - orig.y) * c;
          localPts.push({ u, v });
          if (u < minU) minU = u;
          if (u > maxU) maxU = u;
          if (v < minV) minV = v;
          if (v > maxV) maxV = v;
        }
        const gapU = Math.max(0, minU - uHalf0, -uHalf0 - maxU);
        const gapV = Math.max(0, minV - vHalf0, -vHalf0 - maxV);
        if (gapU > 18 || gapV > 18) continue;

        if (wantU) {
          const isAdjU = gapV <= 4.0;
          const uTol = tgt.isOrtho ? (isAdjU ? nearTol : flushTol) : (gapV <= 2.5 && gapU <= 6.0 ? nearTol * 0.7 : 0);
          if (uTol > 0) {
            const uCands = tgt.isOrtho
              ? [
                  { val: minU, kind: isAdjU ? 'Snap Edge' : 'Align Edge' },
                  { val: maxU, kind: isAdjU ? 'Snap Edge' : 'Align Edge' }
                ]
              : localPts.map(lp => ({ val: lp.u, kind: 'Corner' }));
            for (const uc of uCands) {
              const targetU = uc.val;
              if (handle.includes('e') && targetU < (symmetric ? 0.4 : -uHalf0 + 0.6)) continue;
              if (handle.includes('w') && targetU > (symmetric ? -0.4 : uHalf0 - 0.6)) continue;
              const err = Math.abs(lx - targetU);
              const score = err + gapV * 0.015;
              if (err < uTol && (!bestU || score < bestU.score)) {
                bestU = { err, score, targetU, label: uc.kind, minV: Math.min(minV, -vHalf0), maxV: Math.max(maxV, vHalf0) };
              }
            }
          }
        }
        if (wantV) {
          const isAdjV = gapU <= 4.0;
          const vTol = tgt.isOrtho ? (isAdjV ? nearTol : flushTol) : (gapU <= 2.5 && gapV <= 6.0 ? nearTol * 0.7 : 0);
          if (vTol > 0) {
            const vCands = tgt.isOrtho
              ? [
                  { val: minV, kind: isAdjV ? 'Snap Edge' : 'Align Edge' },
                  { val: maxV, kind: isAdjV ? 'Snap Edge' : 'Align Edge' }
                ]
              : localPts.map(lp => ({ val: lp.v, kind: 'Corner' }));
            for (const vc of vCands) {
              const targetV = vc.val;
              if (handle.includes('n') && targetV < (symmetric ? 0.4 : -vHalf0 + 0.6)) continue;
              if (handle.includes('s') && targetV > (symmetric ? -0.4 : vHalf0 - 0.6)) continue;
              const err = Math.abs(ly - targetV);
              const score = err + gapU * 0.015;
              if (err < vTol && (!bestV || score < bestV.score)) {
                bestV = { err, score, targetV, label: vc.kind, minU: Math.min(minU, -uHalf0), maxU: Math.max(maxU, uHalf0) };
              }
            }
          }
        }
      }

      const toW = (u, v) => ({
        x: orig.x + u * c - v * s,
        y: orig.y + u * s + v * c
      });
      const guides = [];
      let outLx = lx;
      let outLy = ly;
      if (bestU) {
        outLx = bestU.targetU;
        guides.push({ kind: 'line', p1: toW(outLx, bestU.minV - 2), p2: toW(outLx, bestU.maxV + 2), label: bestU.label || 'Snap Edge' });
      }
      if (bestV) {
        outLy = bestV.targetV;
        guides.push({ kind: 'line', p1: toW(bestV.minU - 2, outLy), p2: toW(bestV.maxU + 2, outLy), label: bestV.label || 'Snap Edge' });
      }
      return { lx: outLx, ly: outLy, snappedU: !!bestU, snappedV: !!bestV, guides };
    }

    _drawSnapGuides(ctx, pal, isDark) {
      const col = isDark ? '#e07b5f' : '#b85d43';
      ctx.save();
      for (const g of this.snapGuides) {
        if (!g.p1 || !g.p2) continue;
        const a = this.worldToScreen(g.p1.x, g.p1.y);
        const b = this.worldToScreen(g.p2.x, g.p2.y);
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.4;
        ctx.setLineDash([5, 4]);
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        ctx.setLineDash([]);

        for (const pt of [a, b]) {
          ctx.fillStyle = col;
          ctx.beginPath();
          ctx.arc(pt.x, pt.y, 2.5, 0, Math.PI * 2);
          ctx.fill();
        }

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

    _commitPolyTerrainMod() {
      if (!this.polyDraft || this.polyDraft.length < 3) {
        this.polyDraft = [];
        return;
      }
      const pts = [];
      for (const p of this.polyDraft) {
        if (!pts.length || Math.hypot(p.x - pts[pts.length - 1].x, p.y - pts[pts.length - 1].y) > 0.25) {
          pts.push({ x: p.x, y: p.y });
        }
      }
      this.polyDraft = [];
      if (pts.length < 3) return;
      const tool = this.api.getState().tool;
      if (tool === 'slab') {
        this.api.addSlab({ shape: 'poly', pts });
      } else if (tool === 'canopy') {
        this.api.addCanopy({ shape: 'poly', pts });
      } else if (tool === 'terrace') {
        this.api.addTerrainMod({
          shape: 'poly',
          pts,
          mode: 'terrace',
          planted: true,
          plantStyle: 'terrace',
          retainingWalls: false,
          batterSlope: 1.8
        });
      } else {
        this.api.addTerrainMod({
          shape: 'poly',
          pts,
          mode: 'flatten',
          retainingWalls: false
        });
      }
      this.api.setTool('select');
    }

    _snapPointToSiteEdges(world, state, opts = {}) {
      const eng = window.GROUNDWORK_ENGINE;
      const siteTools = window.GROUNDWORK_SITE_TOOLS;
      const tol = Math.max(0.4, Math.min(1.8, 10 / Math.max(0.5, this.cam.pxPerM)));
      let bestPt = { x: world.x, y: world.y };
      let bestD = tol;
      let snapKind = null;
      let refPt = null;

      const checkPoly = (pts) => {
        for (let i = 0; i < pts.length; i++) {
          const p = pts[i];
          const dV = Math.hypot(world.x - p.x, world.y - p.y);
          if (dV < bestD) { bestD = dV; bestPt = { x: p.x, y: p.y }; snapKind = 'Vertex'; refPt = p; }
          const q = pts[(i + 1) % pts.length];
          const vx = q.x - p.x, vy = q.y - p.y;
          const len2 = vx * vx + vy * vy;
          if (len2 > 1e-6) {
            const t = Math.max(0, Math.min(1, ((world.x - p.x) * vx + (world.y - p.y) * vy) / len2));
            const px = p.x + t * vx, py = p.y + t * vy;
            const dE = Math.hypot(world.x - px, world.y - py);
            if (dE < bestD) { bestD = dE; bestPt = { x: px, y: py }; snapKind = 'Edge'; refPt = p; }
          }
        }
      };

      for (const v of state.volumes) checkPoly(eng.getFootprintCorners(v, state.useGross));
      for (const m of (state.terrainMods || [])) {
        if (m.id === opts.excludeModId || !m.pts || m.pts.length < 3) continue;
        checkPoly(m.pts);
      }
      for (const s of (state.slabs || [])) {
        if (s.id === opts.excludeModId || !s.pts || s.pts.length < 3) continue;
        checkPoly(s.pts);
      }
      for (const cn of (state.canopies || [])) {
        if (cn.id === opts.excludeModId || !cn.pts || cn.pts.length < 3) continue;
        checkPoly(cn.pts);
      }
      for (const c of (state.circulations || [])) checkPoly(siteTools.getCirculationCorners(c));

      if (opts.includeWater) {
        const checkPt = (px, py, kindLabel) => {
          if (px === undefined || py === undefined) return;
          const d = Math.hypot(world.x - px, world.y - py);
          if (d < bestD) {
            bestD = d;
            bestPt = { x: px, y: py };
            snapKind = kindLabel;
            refPt = { x: px, y: py };
          }
        };
        for (const wn of (state.waterNodes || [])) checkPt(wn.x, wn.y, wn.kind || 'node');
        for (const ww of (state.waterways || [])) {
          if (ww.id === opts.excludeWaterwayId || !ww.pts) continue;
          for (const p of ww.pts) checkPt(p.x, p.y, ww.kind || 'water');
          if (ww.pts.length >= 2 && siteTools.closestPointOnPolyline) {
            const cp = siteTools.closestPointOnPolyline(world.x, world.y, ww.pts);
            if (cp && cp.dist < bestD) {
              bestD = cp.dist;
              bestPt = { x: cp.x, y: cp.y };
              snapKind = 'channel';
              refPt = bestPt;
            }
          }
        }
        const siteWater = (window.GROUNDWORK_SITE && window.GROUNDWORK_SITE.waterways) || [];
        for (const sw of siteWater) {
          const pts = Array.isArray(sw) ? sw : (sw && sw.pts ? sw.pts : []);
          for (const p of pts) {
            const px = Array.isArray(p) ? p[0] : p.x;
            const py = Array.isArray(p) ? p[1] : p.y;
            checkPt(px, py, 'stream');
          }
        }
      }

      const guides = [];
      if (snapKind && refPt) {
        guides.push({ kind: 'line', p1: refPt, p2: bestPt, label: snapKind });
      }
      if (!snapKind && Array.isArray(opts.orthoRefs) && opts.orthoRefs.length > 0) {
        let bestOx = tol * 0.75, bestOy = tol * 0.75;
        let oxRef = null, oyRef = null;
        for (const r of opts.orthoRefs) {
          if (!r) continue;
          const dx = Math.abs(world.x - r.x);
          const dy = Math.abs(world.y - r.y);
          if (dx < bestOx) { bestOx = dx; oxRef = r; }
          if (dy < bestOy) { bestOy = dy; oyRef = r; }
        }
        if (oxRef) {
          bestPt.x = oxRef.x;
          guides.push({ kind: 'line', p1: oxRef, p2: { ...bestPt }, label: 'Ortho X' });
        }
        if (oyRef) {
          bestPt.y = oyRef.y;
          guides.push({ kind: 'line', p1: oyRef, p2: { ...bestPt }, label: 'Ortho Y' });
        }
      }
      return { x: bestPt.x, y: bestPt.y, guides };
    }

    _computePadMoveSnap(origPts, origOBB, modId, dx, dy, state) {
      const obbSnap = this._computeMoveSnap(dx, dy, state, {
        id: modId,
        x: origOBB.cx,
        y: origOBB.cy,
        w: origOBB.w,
        d: origOBB.d,
        rot: origOBB.rot || 0
      });
      const eng = window.GROUNDWORK_ENGINE;
      const siteTools = window.GROUNDWORK_SITE_TOOLS;
      const snapTol = Math.max(0.45, Math.min(2.0, 10 / Math.max(0.5, this.cam.pxPerM)));

      const tgtVerts = [];
      for (const v of state.volumes) tgtVerts.push(...eng.getFootprintCorners(v, state.useGross));
      for (const c of (state.circulations || [])) tgtVerts.push(...siteTools.getCirculationCorners(c));
      for (const m of (state.terrainMods || [])) {
        if (m.id !== modId && m.pts && m.pts.length >= 3) tgtVerts.push(...m.pts);
      }

      let bestV = null;
      for (const p of origPts) {
        const px = p.x + dx, py = p.y + dy;
        for (const q of tgtVerts) {
          const err = Math.hypot(q.x - px, q.y - py);
          if (err < snapTol && (!bestV || err < bestV.err)) {
            bestV = { err, dx: dx + (q.x - px), dy: dy + (q.y - py), q };
          }
        }
      }
      if (bestV && ((!obbSnap.guides || obbSnap.guides.length === 0) || bestV.err < 0.25)) {
        return {
          dx: bestV.dx,
          dy: bestV.dy,
          guides: [{ kind: 'line', p1: bestV.q, p2: bestV.q, label: 'Corner Snap' }]
        };
      }
      return { dx: obbSnap.dx, dy: obbSnap.dy, guides: obbSnap.guides || [] };
    }

    _computePadEdgeStretchSnap(d, shiftN, state) {
      const eng = window.GROUNDWORK_ENGINE;
      const siteTools = window.GROUNDWORK_SITE_TOOLS;
      const snapTol = Math.max(0.35, Math.min(1.5, 9 / Math.max(0.5, this.cam.pxPerM)));

      const pts = [];
      for (const v of state.volumes) pts.push(...eng.getFootprintCorners(v, state.useGross));
      for (const c of (state.circulations || [])) pts.push(...siteTools.getCirculationCorners(c));
      for (const m of (state.terrainMods || [])) {
        if (m.id !== d.modId && m.pts && m.pts.length >= 3) pts.push(...m.pts);
      }

      let best = null;
      for (const q of pts) {
        const proj = (q.x - d.edgeMid.x) * d.nx + (q.y - d.edgeMid.y) * d.ny;
        const err = Math.abs(proj - shiftN);
        if (err < snapTol && (!best || err < best.err)) {
          best = { err, shiftN: proj, q };
        }
      }
      if (!best) return { shiftN, guides: [] };
      const pEdge = { x: d.edgeMid.x + best.shiftN * d.nx, y: d.edgeMid.y + best.shiftN * d.ny };
      return {
        shiftN: best.shiftN,
        guides: [{ kind: 'line', p1: best.q, p2: pEdge, label: 'Align Edge' }]
      };
    }

    _getTerrainModHandles(mod) {
      if (!mod || !mod.pts || mod.pts.length < 3) return [];
      const siteTools = window.GROUNDWORK_SITE_TOOLS;
      const obb = siteTools.getTerrainModOBB(mod);
      let signed2 = 0;
      for (let i = 0; i < mod.pts.length; i++) {
        const a = mod.pts[i], b = mod.pts[(i + 1) % mod.pts.length];
        signed2 += a.x * b.y - b.x * a.y;
      }
      const ccwSign = signed2 >= 0 ? 1 : -1;
      const handles = [];
      for (let i = 0; i < mod.pts.length; i++) {
        const sp = this.worldToScreen(mod.pts[i].x, mod.pts[i].y);
        handles.push({ kind: 'vertex', idx: i, wx: mod.pts[i].x, wy: mod.pts[i].y, x: sp.x, y: sp.y });
      }
      for (let i = 0; i < mod.pts.length; i++) {
        const a = mod.pts[i];
        const b = mod.pts[(i + 1) % mod.pts.length];
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        if (len < 0.05) continue;
        const tx = (b.x - a.x) / len;
        const ty = (b.y - a.y) / len;
        const nx = ccwSign > 0 ? ty : -ty;
        const ny = ccwSign > 0 ? -tx : tx;
        const mx = (a.x + b.x) * 0.5;
        const my = (a.y + b.y) * 0.5;
        const sp = this.worldToScreen(mx, my);
        handles.push({
          kind: 'edge',
          idx: i,
          aIdx: i,
          bIdx: (i + 1) % mod.pts.length,
          nx, ny,
          ang: Math.atan2(b.y - a.y, b.x - a.x),
          wx: mx, wy: my,
          x: sp.x, y: sp.y
        });
      }
      const rotOff = Math.max(14 / this.cam.pxPerM, 1.5);
      const ax = obb.cx - Math.sin(obb.rot) * (obb.d * 0.5);
      const ay = obb.cy + Math.cos(obb.rot) * (obb.d * 0.5);
      const rx = obb.cx - Math.sin(obb.rot) * (obb.d * 0.5 + rotOff);
      const ry = obb.cy + Math.cos(obb.rot) * (obb.d * 0.5 + rotOff);
      handles.push({
        kind: 'rotate',
        ...this.worldToScreen(rx, ry),
        anchor: this.worldToScreen(ax, ay)
      });
      return handles;
    }

    _hitTestTerrainModHandles(sx, sy) {
      const state = this.api.getState();
      if (!state.selectedItem || state.selectedItem.kind !== 'terrain') return null;
      const mod = (state.terrainMods || []).find(m => m.id === state.selectedItem.id);
      if (!mod || !mod.pts || mod.pts.length < 3) return null;
      const hs = this._getTerrainModHandles(mod);
      const rotH = hs.find(h => h.kind === 'rotate');
      if (rotH && Math.hypot(sx - rotH.x, sy - rotH.y) <= 10) return { mod, ...rotH };
      for (const h of hs) {
        if (h.kind === 'vertex' && Math.hypot(sx - h.x, sy - h.y) <= 9) return { mod, ...h };
      }
      for (const h of hs) {
        if (h.kind === 'edge' && Math.hypot(sx - h.x, sy - h.y) <= 9) return { mod, ...h };
      }
      for (const h of hs) {
        if (h.kind !== 'edge') continue;
        const spA = this.worldToScreen(mod.pts[h.aIdx].x, mod.pts[h.aIdx].y);
        const spB = this.worldToScreen(mod.pts[h.bIdx].x, mod.pts[h.bIdx].y);
        if (Math.hypot(sx - spA.x, sy - spA.y) <= 8 || Math.hypot(sx - spB.x, sy - spB.y) <= 8) continue;
        if (this._distPointToSegment(sx, sy, spA.x, spA.y, spB.x, spB.y) <= 7) {
          return { mod, ...h };
        }
      }
      return null;
    }

    _hitTestTerrainModVertex(sx, sy) {
      const state = this.api.getState();
      if (!state.selectedItem || state.selectedItem.kind !== 'terrain') return null;
      const mod = (state.terrainMods || []).find(m => m.id === state.selectedItem.id);
      if (!mod || !mod.pts) return null;
      for (let i = 0; i < mod.pts.length; i++) {
        const sp = this.worldToScreen(mod.pts[i].x, mod.pts[i].y);
        if (Math.hypot(sx - sp.x, sy - sp.y) <= 9) return { mod, idx: i };
      }
      return null;
    }

    _hitTestTerrainModBody(wx, wy) {
      const state = this.api.getState();
      const eng = window.GROUNDWORK_ENGINE;
      const mods = state.terrainMods || [];
      for (let i = mods.length - 1; i >= 0; i--) {
        if (eng.pointInPolygon(wx, wy, mods[i].pts)) return mods[i];
      }
      return null;
    }

    _getCircHandles(circ) {
      const hl = circ.length * 0.5;
      const hw = circ.width * 0.5;
      const c = Math.cos(circ.rot || 0);
      const s = Math.sin(circ.rot || 0);
      const toS = (u, v) => this.worldToScreen(circ.x + u * c - v * s, circ.y + u * s + v * c);
      const rotOff = Math.max(14 / this.cam.pxPerM, 1.4);
      return [
        { kind: 'e', ...toS(hl, 0) },
        { kind: 'w', ...toS(-hl, 0) },
        { kind: 'n', ...toS(0, hw) },
        { kind: 's', ...toS(0, -hw) },
        { kind: 'ne', ...toS(hl, hw) },
        { kind: 'nw', ...toS(-hl, hw) },
        { kind: 'se', ...toS(hl, -hw) },
        { kind: 'sw', ...toS(-hl, -hw) },
        { kind: 'rotate', ...toS(hl + rotOff, 0), anchor: toS(hl, 0) }
      ];
    }

    _hitTestCircHandles(sx, sy) {
      const state = this.api.getState();
      if (!state.selectedItem || state.selectedItem.kind !== 'circulation') return null;
      const circ = (state.circulations || []).find(c => c.id === state.selectedItem.id);
      if (!circ) return null;
      for (const h of this._getCircHandles(circ)) {
        if (Math.hypot(sx - h.x, sy - h.y) <= 10) return { circ, kind: h.kind };
      }
      return null;
    }

    _hitTestCirculationBody(wx, wy) {
      const state = this.api.getState();
      const siteTools = window.GROUNDWORK_SITE_TOOLS;
      const list = state.circulations || [];
      for (let i = list.length - 1; i >= 0; i--) {
        if (siteTools.pointInCirculation(wx, wy, list[i])) return list[i];
      }
      return null;
    }

    _drawTerrainMods(ctx, state, pal) {
      const mods = state.terrainMods || [];
      if (mods.length === 0) return;
      const siteTools = window.GROUNDWORK_SITE_TOOLS;
      const isDark = state.theme === 'dark';

      for (const mod of mods) {
        if (!mod.pts || mod.pts.length < 3) continue;
        const isSel = !!(state.selectedItem && state.selectedItem.kind === 'terrain' && state.selectedItem.id === mod.id) ||
          !!(this.api.isItemMultiSelected && this.api.isItemMultiSelected('terrain', mod.id));
        const ew = siteTools.computeTerrainModEarthwork(mod);
        const isCutDom = ew.cutVol >= ew.fillVol;

        ctx.save();
        if (mod.mode === 'terrace') {
          const eng = window.GROUNDWORK_ENGINE;
          const tl = eng && eng.computeTerraceLayout ? eng.computeTerraceLayout(mod) : null;
          if (tl && tl.tiers && tl.tiers.length) {
            const perpX = -tl.dy, perpY = tl.dx;
            for (let ti = 0; ti < tl.tiers.length; ti++) {
              const tier = tl.tiers[ti];
              if (!tier.poly || tier.poly.length < 3) continue;
              ctx.beginPath();
              tier.poly.forEach((p, idx) => {
                const sp = this.worldToScreen(p.x, p.y);
                if (idx === 0) ctx.moveTo(sp.x, sp.y);
                else ctx.lineTo(sp.x, sp.y);
              });
              ctx.closePath();
              const even = ti % 2 === 0;
              ctx.fillStyle = isDark
                ? (even ? 'rgba(104, 148, 92, 0.30)' : 'rgba(84, 126, 74, 0.22)')
                : (even ? 'rgba(108, 134, 105, 0.28)' : 'rgba(130, 158, 120, 0.18)');
              ctx.fill();

              // Subtle contour planting furrows inside each bench
              ctx.save();
              ctx.clip();
              ctx.strokeStyle = isDark ? 'rgba(140, 192, 124, 0.35)' : 'rgba(73, 99, 70, 0.28)';
              ctx.lineWidth = 0.85;
              const nFurrows = Math.max(1, Math.min(4, Math.floor(tl.benchSpan / 1.4)));
              const halfL = Math.max(tl.span, 30);
              for (let fi = 1; fi <= nFurrows; fi++) {
                const sLine = tier.s0 + (fi / (nFurrows + 1)) * (tier.s1 - tier.s0);
                const bx = tl.cx + tl.dx * sLine;
                const by = tl.cy + tl.dy * sLine;
                const pA = this.worldToScreen(bx - perpX * halfL, by - perpY * halfL);
                const pB = this.worldToScreen(bx + perpX * halfL, by + perpY * halfL);
                ctx.beginPath();
                ctx.moveTo(pA.x, pA.y);
                ctx.lineTo(pB.x, pB.y);
                ctx.stroke();
              }
              ctx.restore();

              if (tier.edgeA && tier.edgeB) {
                const sa = this.worldToScreen(tier.edgeA.x, tier.edgeA.y);
                const sb = this.worldToScreen(tier.edgeB.x, tier.edgeB.y);
                ctx.strokeStyle = mod.riserStyle === 'stone'
                  ? (isSel ? pal.ink : (isDark ? '#b5aa99' : '#595247'))
                  : (isSel ? pal.ink : (isDark ? '#89b87a' : '#496346'));
                ctx.lineWidth = mod.riserStyle === 'stone' ? 2.2 : 1.35;
                ctx.beginPath();
                ctx.moveTo(sa.x, sa.y);
                ctx.lineTo(sb.x, sb.y);
                ctx.stroke();
                if (mod.riserStyle !== 'stone') {
                  // Subtle downslope batter ticks on vegetated riser
                  const mx = (sa.x + sb.x) * 0.5, my = (sa.y + sb.y) * 0.5;
                  const sNext = this.worldToScreen((tier.edgeA.x + tier.edgeB.x) * 0.5 + tl.dx * 0.55, (tier.edgeA.y + tier.edgeB.y) * 0.5 + tl.dy * 0.55);
                  ctx.lineWidth = 1.0;
                  ctx.beginPath();
                  ctx.moveTo(mx, my);
                  ctx.lineTo(sNext.x, sNext.y);
                  ctx.stroke();
                }
              }

              if (isSel || this.cam.pxPerM >= 6.0) {
                const tc = this.worldToScreen(tier.cx, tier.cy);
                ctx.font = '600 8.5px ui-monospace, monospace';
                ctx.fillStyle = isDark ? 'rgba(235,242,230,0.88)' : 'rgba(38,56,36,0.88)';
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillText(`${tier.z.toFixed(1)}m`, tc.x, tc.y);
              }
            }
          }
          ctx.lineJoin = 'miter';
          ctx.miterLimit = 10;
          ctx.strokeStyle = isSel ? pal.ink : (isDark ? '#85b378' : '#496346');
          ctx.lineWidth = isSel ? 1.8 : 1.35;
          ctx.beginPath();
          mod.pts.forEach((p, idx) => {
            const sp = this.worldToScreen(p.x, p.y);
            if (idx === 0) ctx.moveTo(sp.x, sp.y);
            else ctx.lineTo(sp.x, sp.y);
          });
          ctx.closePath();
          ctx.stroke();
        } else {
        // Optional Plantation / Landscape abstract pattern clipped inside pad polygon
        if (mod.planted) {
          ctx.save();
          ctx.beginPath();
          mod.pts.forEach((p, idx) => {
            const sp = this.worldToScreen(p.x, p.y);
            if (idx === 0) ctx.moveTo(sp.x, sp.y);
            else ctx.lineTo(sp.x, sp.y);
          });
          ctx.closePath();
          ctx.clip();
          ctx.fillStyle = isDark ? 'rgba(92, 134, 78, 0.14)' : 'rgba(102, 146, 86, 0.14)';
          const vsz = this._getViewSize();
          ctx.fillRect(0, 0, vsz.w, vsz.h);
          ctx.strokeStyle = isDark ? 'rgba(128, 178, 110, 0.45)' : 'rgba(72, 115, 58, 0.42)';
          ctx.lineWidth = 1;
          const stepM = mod.plantStyle === 'orchard' ? 4.2 : (mod.plantStyle === 'meadow' ? 3.2 : 2.6);
          const obb = siteTools.getTerrainModOBB(mod);
          const rot = (obb && obb.rot) || 0;
          const cO = Math.cos(rot), sO = Math.sin(rot);
          const cx = ew.cx, cy = ew.cy;
          const span = Math.max(obb.w, obb.d, 10) * 0.65;
          for (let v = -span; v <= span; v += stepM) {
            if (mod.plantStyle === 'terrace' || !mod.plantStyle) {
              const p1 = this.worldToScreen(cx - span * cO - v * sO, cy - span * sO + v * cO);
              const p2 = this.worldToScreen(cx + span * cO - v * sO, cy + span * sO + v * cO);
              ctx.beginPath();
              ctx.moveTo(p1.x, p1.y);
              ctx.lineTo(p2.x, p2.y);
              ctx.stroke();
            } else {
              for (let u = -span; u <= span; u += stepM) {
                const jx = Math.sin(u * 3.1 + v * 1.7) * 0.45;
                const jy = Math.cos(u * 2.3 - v * 2.9) * 0.45;
                const wx = cx + (u + jx) * cO - (v + jy) * sO;
                const wy = cy + (u + jx) * sO + (v + jy) * cO;
                const sp = this.worldToScreen(wx, wy);
                const radPx = Math.max(2, (mod.plantStyle === 'orchard' ? 1.1 : 0.45) * this.cam.pxPerM);
                ctx.beginPath();
                ctx.arc(sp.x, sp.y, radPx, 0, Math.PI * 2);
                ctx.stroke();
              }
            }
          }
          ctx.restore();
        }
        // Outline-only retaining wall rings (sharp mitered corners, NO solid color fill)
        if (mod.retainingWalls !== false) {
          const wallData = siteTools.buildMonolithicRetainingWallData(mod);
          ctx.lineJoin = 'miter';
          ctx.miterLimit = 10;
          ctx.strokeStyle = isSel ? pal.ink : (pal.padWall || (isDark ? '#8b8376' : '#4a453c'));
          ctx.lineWidth = isSel ? 2.0 : 1.45;
          if (wallData && wallData.outerPts && wallData.outerPts.length >= 3) {
            ctx.beginPath();
            wallData.outerPts.forEach((p, idx) => {
              const sp = this.worldToScreen(p.x, p.y);
              if (idx === 0) ctx.moveTo(sp.x, sp.y);
              else ctx.lineTo(sp.x, sp.y);
            });
            ctx.closePath();
            ctx.stroke();
          }
          if (wallData && wallData.innerPts && wallData.innerPts.length >= 3) {
            ctx.beginPath();
            wallData.innerPts.forEach((p, idx) => {
              const sp = this.worldToScreen(p.x, p.y);
              if (idx === 0) ctx.moveTo(sp.x, sp.y);
              else ctx.lineTo(sp.x, sp.y);
            });
            ctx.closePath();
            ctx.stroke();
          }
        }
        // Subtle dashed pad boundary outline (no fill inside pad or walls)
        ctx.lineJoin = 'miter';
        ctx.miterLimit = 10;
        ctx.strokeStyle = isSel ? pal.ink : (isCutDom ? (pal.cutColor || '#b85d43') : (pal.fillColor || '#9b7729'));
        ctx.lineWidth = isSel ? 1.6 : 1.0;
        ctx.setLineDash([5, 3]);
        ctx.beginPath();
        mod.pts.forEach((p, idx) => {
          const sp = this.worldToScreen(p.x, p.y);
          if (idx === 0) ctx.moveTo(sp.x, sp.y);
          else ctx.lineTo(sp.x, sp.y);
        });
        ctx.closePath();
        ctx.stroke();
        ctx.setLineDash([]);
        }

        // Show outer dimensions on Terrain Pad when Dims toggle is active
        if (state.layers.rectDims && (isSel || this.cam.pxPerM >= 4.2)) {
          this._drawPolyObjectDims(ctx, mod.pts, pal, isSel);
        }

        // Pad / Terrace label
        const sc = this.worldToScreen(ew.cx, ew.cy);
        const lbl = mod.mode === 'terrace'
          ? `${mod.name} · ${ew.padArea.toFixed(0)}m² (${ew.stepCount || 5} steps)`
          : (mod.mode === 'offset'
            ? `${mod.name} (${mod.deltaZ >= 0 ? '+' : ''}${mod.deltaZ.toFixed(1)}m)`
            : `${mod.name} · ${mod.targetZ.toFixed(1)}m`);
        ctx.font = '600 10px ui-monospace, monospace';
        const tw = ctx.measureText(lbl).width + 10;
        ctx.fillStyle = pal.badgeBg;
        ctx.strokeStyle = isSel ? pal.ink : pal.badgeBorder;
        ctx.lineWidth = 1;
        ctx.fillRect(sc.x - tw * 0.5, sc.y - 8, tw, 16);
        ctx.strokeRect(sc.x - tw * 0.5, sc.y - 8, tw, 16);
        ctx.fillStyle = pal.ink;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(lbl, sc.x, sc.y);

        if (isSel) {
          const hs = this._getTerrainModHandles(mod);
          const rotH = hs.find(h => h.kind === 'rotate');
          if (rotH && rotH.anchor) {
            ctx.strokeStyle = pal.ink;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(rotH.anchor.x, rotH.anchor.y);
            ctx.lineTo(rotH.x, rotH.y);
            ctx.stroke();
            ctx.fillStyle = pal.handleFill;
            ctx.lineWidth = 1.3;
            ctx.beginPath();
            ctx.arc(rotH.x, rotH.y, 4.5, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
          }
          for (const h of hs) {
            if (h.kind === 'edge') {
              ctx.save();
              ctx.translate(h.x, h.y);
              ctx.rotate(-(h.ang + this._planRotRad()));
              ctx.fillStyle = pal.handleFill;
              ctx.strokeStyle = pal.ink;
              ctx.lineWidth = 1.2;
              ctx.fillRect(-5, -2.5, 10, 5);
              ctx.strokeRect(-5, -2.5, 10, 5);
              ctx.restore();
            }
          }
          for (const h of hs) {
            if (h.kind === 'vertex') {
              ctx.fillStyle = pal.handleFill;
              ctx.strokeStyle = pal.ink;
              ctx.lineWidth = 1.4;
              ctx.fillRect(h.x - 4, h.y - 4, 8, 8);
              ctx.strokeRect(h.x - 4, h.y - 4, 8, 8);
            }
          }
        }
        ctx.restore();
      }
    }

    _drawCirculations(ctx, state, pal) {
      const list = state.circulations || [];
      if (list.length === 0) return;
      const siteTools = window.GROUNDWORK_SITE_TOOLS;
      const isDark = state.theme === 'dark';

      for (const circ of list) {
        const isSel = !!(state.selectedItem && state.selectedItem.kind === 'circulation' && state.selectedItem.id === circ.id) ||
          !!(this.api.isItemMultiSelected && this.api.isItemMultiSelected('circulation', circ.id));
        const prof = siteTools.computeCirculationProfile(circ, state.volumes, state.useGross);
        const pw = circ.length * this.cam.pxPerM;
        const pd = circ.width * this.cam.pxPerM;
        const center = this.worldToScreen(circ.x, circ.y);

        ctx.save();
        ctx.translate(center.x, center.y);
        ctx.rotate(-((circ.rot || 0) + this._planRotRad()));

        const op = this._getObjOpacity(state);
        const col = circ.kind === 'stair' ? (isDark ? '#8fa8b8' : '#4f6d82') : (isDark ? '#c9a66b' : '#8c6b32');
        ctx.fillStyle = op >= 0.995
          ? col
          : (op > 0.78
            ? (this._rgba ? this._rgba(col, op) : col)
            : (isDark ? `rgba(236,232,223,${(op * 0.24).toFixed(2)})` : `rgba(34,32,29,${(op * 0.16).toFixed(2)})`));
        ctx.strokeStyle = isSel ? pal.ink : col;
        ctx.lineWidth = isSel ? 2.0 : 1.4;
        ctx.fillRect(-pw * 0.5, -pd * 0.5, pw, pd);
        ctx.strokeRect(-pw * 0.5, -pd * 0.5, pw, pd);

        if (circ.kind === 'stair' && prof.steps) {
          ctx.strokeStyle = pal.inkSub;
          ctx.lineWidth = 0.8;
          ctx.beginPath();
          for (const st of prof.steps) {
            const xU = st.u1 * this.cam.pxPerM;
            ctx.moveTo(xU, -pd * 0.5);
            ctx.lineTo(xU, pd * 0.5);
            if (st.isLanding) {
              const x0 = st.u0 * this.cam.pxPerM;
              ctx.moveTo(x0, -pd * 0.5);
              ctx.lineTo(xU, pd * 0.5);
            }
          }
          ctx.stroke();
        } else if (prof.segments) {
          ctx.strokeStyle = pal.inkSub;
          ctx.lineWidth = 0.9;
          for (const seg of prof.segments) {
            if (seg.isLanding) {
              const x0 = seg.u0 * this.cam.pxPerM;
              const x1 = seg.u1 * this.cam.pxPerM;
              ctx.fillStyle = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)';
              ctx.fillRect(x0, -pd * 0.5, x1 - x0, pd);
              ctx.strokeRect(x0, -pd * 0.5, x1 - x0, pd);
            }
          }
        }

        // Direction walk arrow (always points from zLow to zHigh UP)
        const dirSign = prof.dz >= 0 ? 1 : -1;
        const aLen = Math.max(8, pw * 0.38);
        ctx.strokeStyle = isSel ? pal.ink : col;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.moveTo(-dirSign * aLen, 0);
        ctx.lineTo(dirSign * aLen, 0);
        ctx.lineTo(dirSign * (aLen - 5), -4);
        ctx.moveTo(dirSign * aLen, 0);
        ctx.lineTo(dirSign * (aLen - 5), 4);
        ctx.stroke();

        ctx.restore();

        // Show outer dimensions on Ramp / Stair when Dims toggle is active
        if (state.layers.rectDims && (isSel || this.cam.pxPerM >= 4.2)) {
          const corners = siteTools.getCirculationCorners(circ);
          this._drawPolyObjectDims(ctx, corners, pal, isSel);
        }

        // Compact readout label
        const lbl = circ.kind === 'stair'
          ? `${circ.name} · ${prof.riserCount}R`
          : `${circ.name} · ${prof.slopePct.toFixed(1)}%`;
        ctx.save();
        ctx.font = '600 9.5px ui-monospace, monospace';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        ctx.fillStyle = pal.ink;
        ctx.fillText(lbl, center.x, center.y - Math.max(10, pd * 0.5 + 4));
        ctx.restore();

        if (isSel) {
          const hs = this._getCircHandles(circ);
          const rotH = hs.find(h => h.kind === 'rotate');
          ctx.save();
          if (rotH && rotH.anchor) {
            ctx.strokeStyle = pal.ink;
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(rotH.anchor.x, rotH.anchor.y);
            ctx.lineTo(rotH.x, rotH.y);
            ctx.stroke();
          }
          for (const h of hs) {
            ctx.fillStyle = pal.handleFill;
            ctx.strokeStyle = pal.ink;
            ctx.lineWidth = 1.3;
            if (h.kind === 'rotate') {
              ctx.beginPath();
              ctx.arc(h.x, h.y, 4.5, 0, Math.PI * 2);
              ctx.fill();
              ctx.stroke();
            } else {
              ctx.fillRect(h.x - 3.5, h.y - 3.5, 7, 7);
              ctx.strokeRect(h.x - 3.5, h.y - 3.5, 7, 7);
            }
          }
          ctx.restore();
        }
      }
    }

    _drawRainwaterOverlay(ctx, state, pal) {
      const rain = this.api.getRainwaterAnalysis ? this.api.getRainwaterAnalysis() : null;
      if (!rain) return;
      const streamCol = pal.rainStream || (state.theme === 'dark' ? '#69b3e7' : '#2c76a8');
      const sinkCol = streamCol;
      const sinkFill = this._rgba ? this._rgba(streamCol, 0.20) : 'rgba(44,118,168,0.18)';

      ctx.save();
      for (const sl of rain.streamlines) {
        if (!sl.pts || sl.pts.length < 2) continue;
        const wFactor = Math.min(2.6, 0.9 + sl.maxAcc / 320);
        ctx.strokeStyle = streamCol;
        ctx.globalAlpha = Math.min(0.88, 0.38 + sl.maxAcc / 450);
        ctx.lineWidth = wFactor;
        ctx.beginPath();
        sl.pts.forEach((pt, idx) => {
          const sp = this.worldToScreen(pt.x, pt.y);
          if (idx === 0) ctx.moveTo(sp.x, sp.y);
          else ctx.lineTo(sp.x, sp.y);
        });
        ctx.stroke();

        // Terminal arrowhead
        const a = this.worldToScreen(sl.pts[sl.pts.length - 2].x, sl.pts[sl.pts.length - 2].y);
        const b = this.worldToScreen(sl.pts[sl.pts.length - 1].x, sl.pts[sl.pts.length - 1].y);
        const ang = Math.atan2(b.y - a.y, b.x - a.x);
        ctx.beginPath();
        ctx.moveTo(b.x, b.y);
        ctx.lineTo(b.x - Math.cos(ang - 0.5) * 6, b.y - Math.sin(ang - 0.5) * 6);
        ctx.moveTo(b.x, b.y);
        ctx.lineTo(b.x - Math.cos(ang + 0.5) * 6, b.y - Math.sin(ang + 0.5) * 6);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;

      for (const c of rain.collections) {
        const sp = this.worldToScreen(c.x, c.y);
        const rPx = Math.max(8, Math.min(18, Math.sqrt(c.catchmentM2) * 0.4));
        ctx.fillStyle = sinkFill;
        ctx.strokeStyle = sinkCol;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, rPx, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        const txt = `${c.id} · ${c.peakLs}L/s · ${c.stormM3}m³`;
        ctx.font = '600 9.5px ui-monospace, monospace';
        const tw = ctx.measureText(txt).width + 10;
        ctx.fillStyle = pal.badgeBg;
        ctx.strokeStyle = sinkCol;
        ctx.lineWidth = 1;
        ctx.fillRect(sp.x - tw * 0.5, sp.y + rPx + 2, tw, 15);
        ctx.strokeRect(sp.x - tw * 0.5, sp.y + rPx + 2, tw, 15);
        ctx.fillStyle = sinkCol;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(txt, sp.x, sp.y + rPx + 9.5);
      }

      // Risk indicator rings on flagged volumes
      for (const rv of rain.riskVolumes) {
        const vol = this.api.getVolume(rv.id);
        if (!vol) continue;
        const sp = this.worldToScreen(vol.x, vol.y);
        ctx.strokeStyle = '#b85d43';
        ctx.lineWidth = 1.6;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, 16, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.restore();
    }

    _drawDrafts(ctx, state, pal) {
      if (state.tool === 'section' && state.sectionDrawMode === 'aligned' && this.secPolyDraft && this.secPolyDraft.length > 0) {
        const scrPts = this.secPolyDraft.map(p => this.worldToScreen(p.x, p.y));
        const curW = this.cursorWorld;
        const curScr = curW ? this.worldToScreen(curW.x, curW.y) : null;
        ctx.save();
        ctx.strokeStyle = pal.sectionStroke || '#22201d';
        ctx.lineWidth = 2.0;
        ctx.setLineDash([7, 4]);
        ctx.beginPath();
        scrPts.forEach((sp, idx) => {
          if (idx === 0) ctx.moveTo(sp.x, sp.y);
          else ctx.lineTo(sp.x, sp.y);
        });
        if (curScr) ctx.lineTo(curScr.x, curScr.y);
        ctx.stroke();
        ctx.setLineDash([]);
        for (const sp of scrPts) {
          ctx.fillStyle = pal.badgeBg;
          ctx.strokeStyle = pal.sectionStroke || pal.ink;
          ctx.beginPath();
          ctx.arc(sp.x, sp.y, 4.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
        const tail = scrPts[scrPts.length - 1];
        ctx.font = '700 10px ui-monospace, monospace';
        ctx.fillStyle = pal.ink;
        ctx.fillText(`ALIGNED SECTION (${scrPts.length} pts · Dbl-click / Enter)`, tail.x + 8, tail.y - 8);
        ctx.restore();
      }
      if (this.dragState && this.dragState.type === 'sec-draw' && this.dragState.p1 && this.dragState.p2) {
        const p1 = this.dragState.p1, p2 = this.dragState.p2;
        const s1 = this.worldToScreen(p1.x, p1.y);
        const s2 = this.worldToScreen(p2.x, p2.y);
        ctx.save();
        ctx.strokeStyle = pal.sectionLine || '#22201d';
        ctx.lineWidth = 2.0;
        ctx.setLineDash([7, 4]);
        if (this.dragState.mode === 'offset') {
          const midW = { x: (p1.x + p2.x) * 0.5, y: (p1.y + p2.y) * 0.5 };
          const ang = Math.atan2(p2.y - p1.y, p2.x - p1.x);
          const vx = -Math.sin(ang), vy = Math.cos(ang);
          const mA = this.worldToScreen(midW.x, midW.y);
          const mB = this.worldToScreen(midW.x + vx * 12, midW.y + vy * 12);
          const s2Off = this.worldToScreen(p2.x + vx * 12, p2.y + vy * 12);
          ctx.beginPath();
          ctx.moveTo(s1.x, s1.y);
          ctx.lineTo(mA.x, mA.y);
          ctx.lineTo(mB.x, mB.y);
          ctx.lineTo(s2Off.x, s2Off.y);
          ctx.stroke();
        } else {
          ctx.beginPath();
          ctx.moveTo(s1.x, s1.y);
          ctx.lineTo(s2.x, s2.y);
          ctx.stroke();
        }
        ctx.setLineDash([]);
        for (const sp of [s1, s2]) {
          ctx.fillStyle = pal.badgeBg;
          ctx.strokeStyle = pal.sectionLine || pal.ink;
          ctx.beginPath();
          ctx.arc(sp.x, sp.y, 4.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
        ctx.font = '700 10px ui-monospace, monospace';
        ctx.fillStyle = pal.ink;
        ctx.fillText(this.dragState.mode === 'offset' ? 'NEW OFFSET SECTION' : 'NEW SECTION', (s1.x + s2.x) * 0.5, (s1.y + s2.y) * 0.5 - 8);
        ctx.restore();
      }
      if (this.dragState && this.dragState.type === 'tmod-draw-rect') {
        const tk = this.dragState.toolKind || 'terrain';
        const col = tk === 'slab' ? '#6d7b8c' : (tk === 'canopy' ? '#9b7b4c' : (tk === 'terrace' ? '#6c8669' : '#b85d43'));
        const lblPrefix = tk === 'slab' ? 'Slab' : (tk === 'canopy' ? 'Canopy' : (tk === 'terrace' ? 'Terrace' : 'Pad'));
        const s1 = this.worldToScreen(this.dragState.startWorld.x, this.dragState.startWorld.y);
        const s2 = this.worldToScreen(this.dragState.currWorld.x, this.dragState.currWorld.y);
        const wM = Math.abs(s2.x - s1.x) / Math.max(0.01, this.cam.pxPerM);
        const hM = Math.abs(s2.y - s1.y) / Math.max(0.01, this.cam.pxPerM);
        ctx.save();
        ctx.fillStyle = this._rgba ? this._rgba(col, 0.16) : 'rgba(184, 93, 67, 0.14)';
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.6;
        ctx.setLineDash([5, 3]);
        ctx.fillRect(Math.min(s1.x, s2.x), Math.min(s1.y, s2.y), Math.abs(s2.x - s1.x), Math.abs(s2.y - s1.y));
        ctx.strokeRect(Math.min(s1.x, s2.x), Math.min(s1.y, s2.y), Math.abs(s2.x - s1.x), Math.abs(s2.y - s1.y));
        ctx.setLineDash([]);
        ctx.font = '600 10px ui-monospace, monospace';
        ctx.fillStyle = pal.ink;
        ctx.fillText(`${lblPrefix} ${wM.toFixed(1)} × ${hM.toFixed(1)} m`, (s1.x + s2.x) * 0.5, Math.min(s1.y, s2.y) - 6);
        ctx.restore();
      }
      if ((state.tool === 'terrain' || state.tool === 'terrace' || state.tool === 'slab' || state.tool === 'canopy') && state.terrainDrawShape === 'poly' && this.polyDraft && this.polyDraft.length > 0) {
        const col = state.tool === 'slab' ? '#6d7b8c' : (state.tool === 'canopy' ? '#9b7b4c' : (state.tool === 'terrace' ? '#6c8669' : '#b85d43'));
        ctx.save();
        ctx.strokeStyle = col;
        ctx.fillStyle = this._rgba ? this._rgba(col, 0.14) : 'rgba(184, 93, 67, 0.12)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        this.polyDraft.forEach((p, idx) => {
          const sp = this.worldToScreen(p.x, p.y);
          if (idx === 0) ctx.moveTo(sp.x, sp.y);
          else ctx.lineTo(sp.x, sp.y);
        });
        if (this.cursorWorld) {
          const cp = this.worldToScreen(this.cursorWorld.x, this.cursorWorld.y);
          ctx.lineTo(cp.x, cp.y);
        }
        ctx.stroke();
        for (const p of this.polyDraft) {
          const sp = this.worldToScreen(p.x, p.y);
          ctx.fillStyle = '#ffffff';
          ctx.strokeStyle = col;
          ctx.beginPath();
          ctx.arc(sp.x, sp.y, 4, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
        ctx.restore();
      }
      if (this.dragState && this.dragState.type === 'circ-draw') {
        const p1 = this.dragState.p1;
        const p2 = this.dragState.p2;
        const len = Math.hypot(p2.x - p1.x, p2.y - p1.y);
        const wid = this.dragState.kind === 'stair' ? 2.0 : 1.8;
        const ang = Math.atan2(p2.y - p1.y, p2.x - p1.x);
        const mid = this.worldToScreen((p1.x + p2.x) * 0.5, (p1.y + p2.y) * 0.5);
        const pw = Math.max(4, len * this.cam.pxPerM);
        const pd = wid * this.cam.pxPerM;
        ctx.save();
        ctx.translate(mid.x, mid.y);
        ctx.rotate(-ang - this._planRotRad());
        ctx.fillStyle = 'rgba(79, 109, 130, 0.16)';
        ctx.strokeStyle = '#4f6d82';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([5, 3]);
        ctx.fillRect(-pw * 0.5, -pd * 0.5, pw, pd);
        ctx.strokeRect(-pw * 0.5, -pd * 0.5, pw, pd);
        ctx.setLineDash([]);
        ctx.restore();
      }
      if (state.tool === 'water' && state.waterDrawMode !== 'node' && this.waterDraft && this.waterDraft.length > 0) {
        const eng = window.GROUNDWORK_ENGINE;
        const kind = state.waterLineKind || state.waterDrawKind || 'swale';
        const col = kind === 'greywater' ? '#6b8e5a' : (pal.rainStream || '#2c76a8');
        const allPts = this.cursorWorld ? [...this.waterDraft, this.cursorWorld] : [...this.waterDraft];
        ctx.save();
        ctx.strokeStyle = col;
        ctx.lineWidth = 2.4;
        if (kind === 'pipe' || kind === 'interceptor' || kind === 'greywater') ctx.setLineDash([6, 4]);
        ctx.beginPath();
        allPts.forEach((p, idx) => {
          const sp = this.worldToScreen(p.x, p.y);
          if (idx === 0) ctx.moveTo(sp.x, sp.y);
          else ctx.lineTo(sp.x, sp.y);
        });
        ctx.stroke();
        ctx.setLineDash([]);
        for (const p of this.waterDraft) {
          const sp = this.worldToScreen(p.x, p.y);
          ctx.fillStyle = '#ffffff';
          ctx.strokeStyle = col;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(sp.x, sp.y, 4, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
        if (allPts.length >= 2) {
          let totLen = 0;
          for (let i = 1; i < allPts.length; i++) {
            totLen += Math.hypot(allPts[i].x - allPts[i - 1].x, allPts[i].y - allPts[i - 1].y);
          }
          const z0 = eng.getGroundZ(allPts[0].x, allPts[0].y);
          const z1 = eng.getGroundZ(allPts[allPts.length - 1].x, allPts[allPts.length - 1].y);
          const slopePct = totLen > 0.2 ? ((z0 - z1) / totLen) * 100 : 0;
          const cp = this.worldToScreen(allPts[allPts.length - 1].x, allPts[allPts.length - 1].y);
          const lbl = `${kind} · ${totLen.toFixed(1)}m · ${slopePct.toFixed(1)}%`;
          ctx.font = '600 9.5px ui-monospace, monospace';
          const tw = ctx.measureText(lbl).width + 10;
          ctx.fillStyle = pal.badgeBg;
          ctx.strokeStyle = col;
          ctx.lineWidth = 1;
          ctx.fillRect(cp.x + 8, cp.y - 20, tw, 16);
          ctx.strokeRect(cp.x + 8, cp.y - 20, tw, 16);
          ctx.fillStyle = pal.ink;
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(lbl, cp.x + 13, cp.y - 12);
        }
        ctx.restore();
      }
    }

    _commitWaterwayDraft() {
      if (!this.waterDraft || this.waterDraft.length < 2) {
        this.waterDraft = [];
        return;
      }
      const state = this.api.getState();
      const pts = [];
      for (const p of this.waterDraft) {
        if (!pts.length || Math.hypot(p.x - pts[pts.length - 1].x, p.y - pts[pts.length - 1].y) > 0.25) {
          pts.push({ x: p.x, y: p.y });
        }
      }
      this.waterDraft = [];
      this.snapGuides = [];
      if (pts.length >= 2) {
        this.api.addWaterway({
          kind: state.waterLineKind || state.waterDrawKind || 'swale',
          pts
        });
      }
      this.render();
    }

    _hitTestWaterNode(sx, sy) {
      const nodes = (this.api.getState().waterNodes || []);
      for (let i = nodes.length - 1; i >= 0; i--) {
        const sp = this.worldToScreen(nodes[i].x, nodes[i].y);
        if (Math.hypot(sx - sp.x, sy - sp.y) <= 13) return nodes[i];
      }
      return null;
    }

    _hitTestWaterwayVertex(sx, sy) {
      const state = this.api.getState();
      if (!state.selectedItem || state.selectedItem.kind !== 'waterway') return null;
      const ww = (state.waterways || []).find(w => w.id === state.selectedItem.id);
      if (!ww || !ww.pts) return null;
      for (let idx = 0; idx < ww.pts.length; idx++) {
        const sp = this.worldToScreen(ww.pts[idx].x, ww.pts[idx].y);
        if (Math.hypot(sx - sp.x, sy - sp.y) <= 10) return { ww, idx };
      }
      return null;
    }

    _hitTestWaterwayBody(wx, wy) {
      const siteTools = window.GROUNDWORK_SITE_TOOLS;
      const list = (this.api.getState().waterways || []);
      const tol = Math.max(0.65, Math.min(2.0, 9 / Math.max(0.4, this.cam.pxPerM)));
      for (let i = list.length - 1; i >= 0; i--) {
        const ww = list[i];
        if (!ww.pts || ww.pts.length < 2) continue;
        const cp = siteTools.closestPointOnPolyline(wx, wy, ww.pts);
        if (cp && cp.dist <= tol) return ww;
      }
      return null;
    }

    _drawWaterSystem(ctx, state, pal) {
      const siteTools = window.GROUNDWORK_SITE_TOOLS;
      const rain = this.api.getRainwaterAnalysis ? this.api.getRainwaterAnalysis() : null;
      const ws = rain && rain.waterSystem ? rain.waterSystem : null;
      const isDark = state.theme === 'dark';
      const rainCol = pal.rainStream || (isDark ? '#69b3e7' : '#2c76a8');
      const kindCols = {
        swale: rainCol,
        interceptor: isDark ? '#7ecaa0' : '#2f7a56',
        channel: rainCol,
        pipe: isDark ? '#aea3dc' : '#584b8a',
        greywater: isDark ? '#83ba72' : '#537e45'
      };

      ctx.save();
      // 1. Computed functional routes (roof -> waterway/node, greywater -> reed-bed -> D1, cistern -> outfall)
      if (ws && ws.routes) {
        const routeCols = {
          roof: rainCol,
          'waterway-link': rainCol,
          greywater: kindCols.greywater,
          irrigation: '#3c9658',
          overflow: isDark ? '#78a5c2' : '#4f7a96'
        };
        for (const r of ws.routes) {
          if (!r.fromPt || !r.toPt) continue;
          const a = this.worldToScreen(r.fromPt.x, r.fromPt.y);
          const b = this.worldToScreen(r.toPt.x, r.toPt.y);
          if (Math.hypot(b.x - a.x, b.y - a.y) < 4) continue;
          const col = r.uphillWarn ? '#b85d43' : (routeCols[r.kind] || rainCol);
          ctx.strokeStyle = col;
          ctx.lineWidth = r.kind === 'roof' ? 1.4 : 1.3;
          ctx.globalAlpha = 0.78;
          ctx.setLineDash(r.kind === 'overflow' ? [2, 3] : [5, 4]);
          ctx.beginPath();
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
          ctx.stroke();
          ctx.setLineDash([]);
          const ang = Math.atan2(b.y - a.y, b.x - a.x);
          const mx = (a.x + b.x) * 0.5, my = (a.y + b.y) * 0.5;
          ctx.beginPath();
          ctx.moveTo(mx + Math.cos(ang) * 4, my + Math.sin(ang) * 4);
          ctx.lineTo(mx - Math.cos(ang - 0.55) * 5, my - Math.sin(ang - 0.55) * 5);
          ctx.moveTo(mx + Math.cos(ang) * 4, my + Math.sin(ang) * 4);
          ctx.lineTo(mx - Math.cos(ang + 0.55) * 5, my - Math.sin(ang + 0.55) * 5);
          ctx.stroke();
        }
        ctx.globalAlpha = 1;
      }

      // 2. User-drawn Waterways / Swales / Interceptors / Greywater Pipes
      for (const ww of (state.waterways || [])) {
        if (!ww.pts || ww.pts.length < 2) continue;
        const isSel = !!(state.selectedItem && state.selectedItem.kind === 'waterway' && state.selectedItem.id === ww.id);
        const prof = siteTools.computeWaterwayProfile(ww);
        const col = kindCols[ww.kind] || rainCol;
        const pxW = Math.max(2.2, Math.min(8, (ww.width || 1.2) * this.cam.pxPerM * 0.6));

        ctx.strokeStyle = this._rgba ? this._rgba(col, 0.24) : 'rgba(44,118,168,0.22)';
        ctx.lineWidth = pxW + 2;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ww.pts.forEach((p, i) => {
          const sp = this.worldToScreen(p.x, p.y);
          if (i === 0) ctx.moveTo(sp.x, sp.y);
          else ctx.lineTo(sp.x, sp.y);
        });
        ctx.stroke();

        ctx.strokeStyle = isSel ? pal.ink : col;
        ctx.lineWidth = isSel ? 2.6 : 2.0;
        if (ww.kind === 'interceptor') ctx.setLineDash([6, 3]);
        else if (ww.kind === 'pipe') ctx.setLineDash([8, 3]);
        else if (ww.kind === 'greywater') ctx.setLineDash([4, 3]);
        ctx.stroke();
        ctx.setLineDash([]);

        // Flow direction chevrons
        const flowPts = prof.flowPts || ww.pts;
        for (let i = 0; i < flowPts.length - 1; i++) {
          const sa = this.worldToScreen(flowPts[i].x, flowPts[i].y);
          const sb = this.worldToScreen(flowPts[i + 1].x, flowPts[i + 1].y);
          const segLen = Math.hypot(sb.x - sa.x, sb.y - sa.y);
          if (segLen < 14) continue;
          const mx = (sa.x + sb.x) * 0.5, my = (sa.y + sb.y) * 0.5;
          const ang = Math.atan2(sb.y - sa.y, sb.x - sa.x);
          ctx.strokeStyle = isSel ? pal.ink : col;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(mx + Math.cos(ang) * 4, my + Math.sin(ang) * 4);
          ctx.lineTo(mx - Math.cos(ang - 0.55) * 5, my - Math.sin(ang - 0.55) * 5);
          ctx.moveTo(mx + Math.cos(ang) * 4, my + Math.sin(ang) * 4);
          ctx.lineTo(mx - Math.cos(ang + 0.55) * 5, my - Math.sin(ang + 0.55) * 5);
          ctx.stroke();
        }

        // Compact badge at midpoint (only when selected or zoomed in enough to read cleanly)
        if (isSel || this.cam.pxPerM >= 5.2) {
          const midPt = ww.pts[Math.floor(ww.pts.length * 0.5)];
          const sm = this.worldToScreen(midPt.x, midPt.y);
          const lbl = `${ww.name} · ${prof.avgSlopePct.toFixed(1)}%`;
          ctx.font = '600 9px ui-monospace, monospace';
          const tw = ctx.measureText(lbl).width + 8;
          ctx.fillStyle = pal.badgeBg;
          ctx.strokeStyle = isSel ? pal.ink : col;
          ctx.lineWidth = 1;
          ctx.fillRect(sm.x - tw * 0.5, sm.y - 19, tw, 14);
          ctx.strokeRect(sm.x - tw * 0.5, sm.y - 19, tw, 14);
          ctx.fillStyle = isSel ? pal.ink : col;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(lbl, sm.x, sm.y - 12);
        }

        if (isSel) {
          for (const p of ww.pts) {
            const sp = this.worldToScreen(p.x, p.y);
            ctx.fillStyle = pal.handleFill;
            ctx.strokeStyle = pal.ink;
            ctx.lineWidth = 1.5;
            ctx.fillRect(sp.x - 4, sp.y - 4, 8, 8);
            ctx.strokeRect(sp.x - 4, sp.y - 4, 8, 8);
          }
        }
      }

      // 3. Water Infrastructure Nodes (First-Flush, Check-Soak, Cistern, Reed-Bed, Outfall)
      const nodeColors = {
        cistern: rainCol,
        'reed-bed': kindCols.greywater,
        'first-flush': '#c78c32',
        'check-soak': '#3b82a0',
        outfall: '#28648f'
      };
      for (const wn of (state.waterNodes || [])) {
        const sp = this.worldToScreen(wn.x, wn.y);
        const isSel = !!(state.selectedItem && state.selectedItem.kind === 'waternode' && state.selectedItem.id === wn.id);
        const col = nodeColors[wn.kind] || rainCol;
        ctx.fillStyle = pal.badgeBg;
        ctx.strokeStyle = isSel ? pal.ink : col;
        ctx.lineWidth = isSel ? 2.2 : 1.7;

        if (wn.kind === 'cistern') {
          ctx.beginPath();
          ctx.arc(sp.x, sp.y, 9, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(sp.x, sp.y, 5.5, 0, Math.PI * 2);
          ctx.fillStyle = this._rgba ? this._rgba(col, 0.35) : col;
          ctx.fill();
        } else if (wn.kind === 'reed-bed') {
          this._roundRect(ctx, sp.x - 10, sp.y - 6, 20, 12, 4);
          ctx.fill();
          ctx.stroke();
          ctx.beginPath();
          ctx.moveTo(sp.x - 6, sp.y); ctx.lineTo(sp.x + 6, sp.y);
          ctx.moveTo(sp.x - 4, sp.y - 2.5); ctx.lineTo(sp.x + 4, sp.y - 2.5);
          ctx.stroke();
        } else if (wn.kind === 'first-flush') {
          ctx.beginPath();
          ctx.moveTo(sp.x, sp.y - 8); ctx.lineTo(sp.x + 8, sp.y);
          ctx.lineTo(sp.x, sp.y + 8); ctx.lineTo(sp.x - 8, sp.y);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        } else if (wn.kind === 'outfall') {
          ctx.beginPath();
          ctx.moveTo(sp.x + 8, sp.y);
          ctx.lineTo(sp.x - 6, sp.y - 7);
          ctx.lineTo(sp.x - 6, sp.y + 7);
          ctx.closePath();
          ctx.fill();
          ctx.stroke();
        } else {
          ctx.fillRect(sp.x - 7, sp.y - 6, 14, 12);
          ctx.strokeRect(sp.x - 7, sp.y - 6, 14, 12);
          ctx.beginPath();
          ctx.moveTo(sp.x - 5, sp.y); ctx.lineTo(sp.x + 5, sp.y);
          ctx.stroke();
        }

        const specTag = wn.kind === 'cistern' ? ` ${wn.capacityM3}m³`
          : (wn.kind === 'reed-bed' ? ` ${wn.areaM2}m²` : '');
        const nLbl = `${wn.name}${specTag}`;
        ctx.font = '600 9px ui-monospace, monospace';
        const tw = ctx.measureText(nLbl).width + 8;
        ctx.fillStyle = pal.badgeBg;
        ctx.strokeStyle = isSel ? pal.ink : col;
        ctx.lineWidth = 1;
        ctx.fillRect(sp.x - tw * 0.5, sp.y + 11, tw, 13);
        ctx.strokeRect(sp.x - tw * 0.5, sp.y + 11, tw, 13);
        ctx.fillStyle = isSel ? pal.ink : col;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(nLbl, sp.x, sp.y + 17.5);
      }
      ctx.restore();
    }

    _drawSunGroundShadows(ctx, state, pal) {
      const sun = this.api.getSunAnalysis ? this.api.getSunAnalysis() : null;
      if (!sun || !sun.solar || sun.solar.altDeg <= 2.5) return;
      const eng = window.GROUNDWORK_ENGINE;
      const dir = sun.solar.dir;
      if (!dir || dir.z <= 0.04) return;
      const rawDx = -dir.x / dir.z;
      const rawDy = -dir.y / dir.z;
      const convexHull2D = (pts) => {
        const s = pts.slice().sort((a, b) => a.x === b.x ? a.y - b.y : a.x - b.x);
        const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
        const lo = [], hi = [];
        for (const p of s) {
          while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], p) <= 0) lo.pop();
          lo.push(p);
        }
        for (let i = s.length - 1; i >= 0; i--) {
          const p = s[i];
          while (hi.length >= 2 && cross(hi[hi.length - 2], hi[hi.length - 1], p) <= 0) hi.pop();
          hi.push(p);
        }
        lo.pop(); hi.pop();
        return lo.concat(hi);
      };

      ctx.save();
      ctx.fillStyle = state.theme === 'dark' ? 'rgba(0, 0, 0, 0.30)' : 'rgba(28, 25, 20, 0.14)';
      for (const vol of state.volumes) {
        const dims = eng.getEffectiveDims(vol, state.useGross);
        const roof = eng.getRoofSpec(vol);
        const h = dims.totalHeight + (roof.rise || 0);
        let sx = rawDx * h, sy = rawDy * h;
        const sLen = Math.hypot(sx, sy);
        if (sLen > 45) {
          const k = 45 / sLen;
          sx *= k; sy *= k;
        }
        const baseCorners = eng.getFootprintCorners(vol, state.useGross);
        const topCorners = baseCorners.map(c => ({ x: c.x + sx, y: c.y + sy }));
        const hull = convexHull2D([...baseCorners, ...topCorners]);
        if (hull.length < 3) continue;
        ctx.beginPath();
        hull.forEach((p, idx) => {
          const sp = this.worldToScreen(p.x, p.y);
          if (idx === 0) ctx.moveTo(sp.x, sp.y);
          else ctx.lineTo(sp.x, sp.y);
        });
        ctx.closePath();
        ctx.fill();
      }
      // Semi-open canopy shade shadows on ground/terrace
      const siteTools = window.GROUNDWORK_SITE_TOOLS;
      for (const cn of (state.canopies || [])) {
        if (!cn.pts || cn.pts.length < 3 || state.layers.canopies === false) continue;
        const info = siteTools.computeCanopyElevation(cn);
        const h = Math.max(1.5, info.zEave - info.baseZ + info.rise * 0.5);
        let sx = rawDx * h, sy = rawDy * h;
        const sLen = Math.hypot(sx, sy);
        if (sLen > 35) { const k = 35 / sLen; sx *= k; sy *= k; }
        const shifted = cn.pts.map(p => ({ x: p.x + sx, y: p.y + sy }));
        ctx.beginPath();
        shifted.forEach((p, idx) => {
          const sp = this.worldToScreen(p.x, p.y);
          if (idx === 0) ctx.moveTo(sp.x, sp.y);
          else ctx.lineTo(sp.x, sp.y);
        });
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    _drawSunCompass(ctx, w, h, state, pal) {
      const sun = this.api.getSunAnalysis ? this.api.getSunAnalysis() : null;
      if (!sun || !sun.solar) return;
      const siteTools = window.GROUNDWORK_SITE_TOOLS;
      const cx = 56;
      const cy = h - 78;
      const r = 26;
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, r + 6, 0, Math.PI * 2);
      ctx.fillStyle = pal.northBg;
      ctx.strokeStyle = pal.northRing;
      ctx.lineWidth = 1;
      ctx.fill();
      ctx.stroke();

      // Cardinal ticks + Solar day path arc (rotated with Plan North)
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(-this._planRotRad());
      ctx.fillStyle = pal.inkMuted;
      ctx.font = '600 8px ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('N', 0, -r);
      ctx.fillText('S', 0, r);
      ctx.fillText('E', r, 0);
      ctx.fillText('W', -r, 0);

      const arc = (sun.solar.dayArc || []).filter(p => p.altDeg > 0);
      if (arc.length > 1) {
        ctx.strokeStyle = '#d99a32';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        arc.forEach((p, idx) => {
          const rr = r * 0.85 * Math.cos((p.altDeg * Math.PI) / 180);
          const az = (p.azDeg * Math.PI) / 180;
          const px = Math.sin(az) * rr;
          const py = -Math.cos(az) * rr;
          if (idx === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        });
        ctx.stroke();
      }

      if (sun.solar.isDaylight) {
        const rr = r * 0.85 * Math.cos(sun.solar.altRad);
        const az = sun.solar.azRad;
        const sx = Math.sin(az) * rr;
        const sy = -Math.cos(az) * rr;
        ctx.strokeStyle = '#d99a32';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(0, 0);
        ctx.stroke();
        ctx.fillStyle = '#f2b742';
        ctx.beginPath();
        ctx.arc(sx, sy, 4.2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      const readout = `${siteTools.formatDayOfYear(sun.dayOfYear)} ${siteTools.formatHourIST(sun.hour).replace(' IST', '')} · ${sun.solar.altDeg.toFixed(0)}°/${sun.solar.azDeg.toFixed(0)}°`;
      ctx.font = '600 9px ui-monospace, monospace';
      const tw = ctx.measureText(readout).width + 10;
      ctx.fillStyle = pal.badgeBg;
      ctx.strokeStyle = pal.badgeBorder;
      ctx.fillRect(cx - tw * 0.5, cy + r + 10, tw, 14);
      ctx.strokeRect(cx - tw * 0.5, cy + r + 10, tw, 14);
      ctx.fillStyle = pal.ink;
      ctx.fillText(readout, cx, cy + r + 17);
      ctx.restore();
    }

    _hitTestPlacedTree(sx, sy) {
      const trees = (this.api.getState().placedTrees || []);
      for (let i = trees.length - 1; i >= 0; i--) {
        const tr = trees[i];
        const sp = this.worldToScreen(tr.x, tr.y);
        const rPx = Math.max(9, Math.min(28, (tr.radius || 3.4) * this.cam.pxPerM));
        if (Math.hypot(sx - sp.x, sy - sp.y) <= rPx) return tr;
      }
      return null;
    }

    _drawPlacedTrees(ctx, state, pal) {
      const trees = state.placedTrees || [];
      if (!trees.length || state.layers.trees === false) return;
      ctx.save();
      for (const tr of trees) {
        const isSel = !!(state.selectedItem && state.selectedItem.kind === 'tree' && state.selectedItem.id === tr.id) ||
          !!(this.api.isItemMultiSelected && this.api.isItemMultiSelected('tree', tr.id));
        const sp = this.worldToScreen(tr.x, tr.y);
        const rPx = Math.max(4, (tr.radius || 3.4) * this.cam.pxPerM);
        const col = tr.color || '#6c8a62';
        const op = this._getObjOpacity(state);
        ctx.fillStyle = op >= 0.995 ? col : (this._rgba ? this._rgba(col, Math.max(0.16, op * 0.60)) : col);
        ctx.strokeStyle = isSel ? pal.ink : col;
        ctx.lineWidth = isSel ? 2.0 : 1.25;
        ctx.beginPath();
        ctx.arc(sp.x, sp.y, rPx, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Architectural canopy detail: trunk center tick + inner ring / spokes
        ctx.beginPath();
        ctx.moveTo(sp.x - 3, sp.y); ctx.lineTo(sp.x + 3, sp.y);
        ctx.moveTo(sp.x, sp.y - 3); ctx.lineTo(sp.x, sp.y + 3);
        ctx.stroke();
        if (tr.kind === 'conifer' && rPx > 6) {
          ctx.beginPath();
          for (let a = 0; a < 6; a++) {
            const ang = (a / 6) * Math.PI * 2;
            ctx.moveTo(sp.x, sp.y);
            ctx.lineTo(sp.x + Math.cos(ang) * rPx * 0.85, sp.y + Math.sin(ang) * rPx * 0.85);
          }
          ctx.stroke();
        } else if (tr.kind === 'palm' && rPx > 6) {
          ctx.beginPath();
          for (let a = 0; a < 5; a++) {
            const ang = (a / 5) * Math.PI * 2;
            ctx.moveTo(sp.x, sp.y);
            ctx.quadraticCurveTo(
              sp.x + Math.cos(ang + 0.35) * rPx * 0.65, sp.y + Math.sin(ang + 0.35) * rPx * 0.65,
              sp.x + Math.cos(ang) * rPx * 0.95, sp.y + Math.sin(ang) * rPx * 0.95
            );
          }
          ctx.stroke();
        }
      }
      ctx.restore();
    }

    _getObjOpacity(state) {
      if (state && Number.isFinite(Number(state.objectOpacity))) {
        return Math.max(0.15, Math.min(1.0, Number(state.objectOpacity)));
      }
      return (state && state.layers && state.layers.transparentBubbles === false) ? 1.0 : 0.72;
    }

    _hasMixedSelection(st) {
      if (!st || !st.multiSelected) return false;
      const ms = st.multiSelected;
      const nonVol = (ms.terrain ? ms.terrain.length : 0) +
        (ms.circulation ? ms.circulation.length : 0) +
        (ms.slab ? ms.slab.length : 0) +
        (ms.canopy ? ms.canopy.length : 0);
      const vols = ms.volumes ? ms.volumes.length : 0;
      return (nonVol > 0 && (vols > 0 || nonVol > 1));
    }

    _hitTestPolyItemBody(wx, wy, kind) {
      const st = this.api.getState();
      if (kind === 'slab' && st.layers.slabs === false) return null;
      if (kind === 'canopy' && st.layers.canopies === false) return null;
      const list = kind === 'slab' ? (st.slabs || []) : (st.canopies || []);
      const eng = window.GROUNDWORK_ENGINE;
      for (let i = list.length - 1; i >= 0; i--) {
        const it = list[i];
        if (it && it.pts && it.pts.length >= 3 && eng.pointInPolygon(wx, wy, it.pts)) return it;
      }
      return null;
    }

    _hitTestPolyItemHandles(sx, sy, kind) {
      const st = this.api.getState();
      if (!st.selectedItem || st.selectedItem.kind !== kind) return null;
      const list = kind === 'slab' ? (st.slabs || []) : (st.canopies || []);
      const item = list.find(x => x.id === st.selectedItem.id);
      if (!item || !item.pts || item.pts.length < 3) return null;
      const hs = this._getTerrainModHandles(item);
      for (const h of hs) {
        const tol = h.kind === 'rotate' ? 11 : 9;
        if (Math.hypot(sx - h.x, sy - h.y) <= tol) return { ...h, mod: item };
      }
      return null;
    }

    _drawSlabs(ctx, state, pal) {
      const list = state.slabs || [];
      if (!list.length || state.layers.slabs === false) return;
      const op = this._getObjOpacity(state);
      const isFullOpaque = op >= 0.995;
      const siteTools = window.GROUNDWORK_SITE_TOOLS;

      for (const slab of list) {
        if (!slab.pts || slab.pts.length < 3) continue;
        const isSel = !!(state.selectedItem && state.selectedItem.kind === 'slab' && state.selectedItem.id === slab.id) ||
          !!(this.api.isItemMultiSelected && this.api.isItemMultiSelected('slab', slab.id));
        const col = slab.color || '#c4bcb0';
        const stats = siteTools.getPolygonStats(slab.pts);

        ctx.save();
        ctx.beginPath();
        slab.pts.forEach((p, idx) => {
          const sp = this.worldToScreen(p.x, p.y);
          if (idx === 0) ctx.moveTo(sp.x, sp.y);
          else ctx.lineTo(sp.x, sp.y);
        });
        ctx.closePath();
        ctx.fillStyle = isFullOpaque ? col : (this._rgba ? this._rgba(col, Math.max(0.18, op * 0.65)) : col);
        ctx.fill();

        // Perimeter terrace edge & guardrail stroke
        ctx.strokeStyle = isSel ? pal.ink : (state.theme === 'dark' ? '#d8d2c6' : '#575249');
        ctx.lineWidth = isSel ? 2.2 : 1.5;
        ctx.stroke();

        // Support mode indicator: columns dots or cantilever dashed beam
        if (slab.supportMode === 'columns') {
          ctx.fillStyle = pal.ink;
          for (const p of slab.pts) {
            const sp = this.worldToScreen(p.x, p.y);
            ctx.fillRect(sp.x - 2.5, sp.y - 2.5, 5, 5);
          }
        }

        // Show outer dimensions on Cantilever Slab when Dims toggle is active
        if (state.layers.rectDims && (isSel || this.cam.pxPerM >= 4.2)) {
          this._drawPolyObjectDims(ctx, slab.pts, pal, isSel);
        }

        const cp = this.worldToScreen(stats.cx, stats.cy);
        ctx.font = '600 9px ui-monospace, monospace';
        ctx.fillStyle = pal.ink;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(`${slab.name} · Z${slab.zTop.toFixed(1)}m${slab.groupId ? ' [' + slab.groupId + ']' : ''}`, cp.x, cp.y);

        if (state.selectedItem && state.selectedItem.kind === 'slab' && state.selectedItem.id === slab.id) {
          const hs = this._getTerrainModHandles(slab);
          for (const h of hs) {
            ctx.fillStyle = h.kind === 'rotate' ? pal.ink : '#ffffff';
            ctx.strokeStyle = pal.ink;
            ctx.lineWidth = 1.3;
            ctx.beginPath();
            if (h.kind === 'rotate' || h.kind === 'vertex') ctx.arc(h.x, h.y, h.kind === 'rotate' ? 5 : 4, 0, Math.PI * 2);
            else ctx.rect(h.x - 3.5, h.y - 3.5, 7, 7);
            ctx.fill();
            ctx.stroke();
          }
        }
        ctx.restore();
      }
    }

    _drawCanopies(ctx, state, pal) {
      const list = state.canopies || [];
      if (!list.length || state.layers.canopies === false) return;
      const op = this._getObjOpacity(state);
      const isFullOpaque = op >= 0.995;
      const siteTools = window.GROUNDWORK_SITE_TOOLS;

      for (const cn of list) {
        if (!cn.pts || cn.pts.length < 3) continue;
        const isSel = !!(state.selectedItem && state.selectedItem.kind === 'canopy' && state.selectedItem.id === cn.id) ||
          !!(this.api.isItemMultiSelected && this.api.isItemMultiSelected('canopy', cn.id));
        const col = cn.color || '#9b8266';
        const stats = siteTools.getPolygonStats(cn.pts);
        const obb = siteTools.getTerrainModOBB(cn);

        ctx.save();
        ctx.beginPath();
        cn.pts.forEach((p, idx) => {
          const sp = this.worldToScreen(p.x, p.y);
          if (idx === 0) ctx.moveTo(sp.x, sp.y);
          else ctx.lineTo(sp.x, sp.y);
        });
        ctx.closePath();

        const alpha = cn.style === 'solid'
          ? (isFullOpaque ? 1.0 : Math.max(0.18, op * 0.55))
          : (isFullOpaque ? 0.42 : Math.max(0.10, op * 0.25));
        ctx.fillStyle = (cn.style === 'solid' && isFullOpaque) ? col : (this._rgba ? this._rgba(col, alpha) : col);
        ctx.fill();

        // Canopy dashed/double perimeter outline
        ctx.strokeStyle = isSel ? pal.ink : col;
        ctx.lineWidth = isSel ? 2.2 : 1.6;
        ctx.setLineDash(cn.style === 'solid' ? [] : [6, 3]);
        ctx.stroke();
        ctx.setLineDash([]);

        if (cn.hasPosts !== false) {
          ctx.fillStyle = pal.ink;
          for (const p of cn.pts) {
            const sp = this.worldToScreen(p.x, p.y);
            ctx.beginPath();
            ctx.arc(sp.x, sp.y, 2.5, 0, Math.PI * 2);
            ctx.fill();
          }
        }

        // Show outer dimensions on Shade Canopy when Dims toggle is active
        if (state.layers.rectDims && (isSel || this.cam.pxPerM >= 4.2)) {
          this._drawPolyObjectDims(ctx, cn.pts, pal, isSel);
        }

        const cp = this.worldToScreen(stats.cx, stats.cy);
        ctx.font = '600 9px ui-monospace, monospace';
        ctx.fillStyle = pal.ink;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(`${cn.name} (${cn.style})${cn.groupId ? ' [' + cn.groupId + ']' : ''}`, cp.x, cp.y);

        if (state.selectedItem && state.selectedItem.kind === 'canopy' && state.selectedItem.id === cn.id) {
          const hs = this._getTerrainModHandles(cn);
          for (const h of hs) {
            ctx.fillStyle = h.kind === 'rotate' ? pal.ink : '#ffffff';
            ctx.strokeStyle = pal.ink;
            ctx.lineWidth = 1.3;
            ctx.beginPath();
            if (h.kind === 'rotate' || h.kind === 'vertex') ctx.arc(h.x, h.y, h.kind === 'rotate' ? 5 : 4, 0, Math.PI * 2);
            else ctx.rect(h.x - 3.5, h.y - 3.5, 7, 7);
            ctx.fill();
            ctx.stroke();
          }
        }
        ctx.restore();
      }
    }

    _drawGroupRotateHandle(ctx, state, pal) {
      this._groupRotHandle = null;
      const origin = this.api.captureGroupTransformOrigin ? this.api.captureGroupTransformOrigin() : null;
      if (!origin || origin.totalCount < 2) return;
      const cp = this.worldToScreen(origin.anchorX, origin.anchorY);
      const hx = cp.x;
      const hy = cp.y - 34;
      this._groupRotHandle = { x: hx, y: hy, anchorX: origin.anchorX, anchorY: origin.anchorY, isGrouped: !!origin.isGrouped };
      ctx.save();
      ctx.strokeStyle = pal.ink;
      ctx.lineWidth = 1.4;
      ctx.setLineDash([3, 2]);
      ctx.beginPath();
      ctx.moveTo(cp.x, cp.y);
      ctx.lineTo(hx, hy);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = pal.ink;
      ctx.beginPath();
      ctx.arc(cp.x, cp.y, 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = origin.isGrouped ? '#c98a3b' : '#2f6f9e';
      ctx.strokeStyle = pal.ink;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(hx, hy, 6.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.font = '700 8.5px ui-monospace, monospace';
      ctx.fillStyle = pal.ink;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillText(origin.isGrouped ? 'ROTATE GROUP' : 'ROTATE EACH', hx, hy - 9);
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
      if (state.refImagesVisible === false) return null;
      // 1. Always check on-canvas Lock / Unlock badge so locked images can be unlocked directly in view
      for (const b of (this._refImgLockBtns || [])) {
        if (sx >= b.x && sx <= b.x + b.w && sy >= b.y && sy <= b.y + b.h) {
          const imHit = (state.refImages || []).find(x => x.id === b.id);
          if (imHit) return { img: imHit, kind: 'lock' };
        }
      }
      // 2. Scale / Rotate / Crop handles ONLY when image is actively selected!
      const selImgId = (state.selectedItem && state.selectedItem.kind === 'refimage')
        ? state.selectedItem.id
        : (state.refImageCropMode ? state.selectedRefImageId : null);
      if (!selImgId) return null;
      const im = (state.refImages || []).find(x => x.id === selImgId && x.view === 'plan' && x.visible && !x.locked);
      if (!im) return null;
      const rad = ((im.rotDeg || 0) * Math.PI) / 180;
      const c = Math.cos(rad), s = Math.sin(rad);
      const hw = im.widthM * 0.5, hh = im.heightM * 0.5;
      const toW = (u, v) => ({ x: im.x + u * c - v * s, y: im.y + u * s + v * c });
      if (state.refImageCropMode) {
        const cropDefs = [
          [-hw, hh, 'crop-nw'], [hw, hh, 'crop-ne'], [hw, -hh, 'crop-se'], [-hw, -hh, 'crop-sw'],
          [0, hh, 'crop-n'], [0, -hh, 'crop-s'], [-hw, 0, 'crop-w'], [hw, 0, 'crop-e']
        ];
        for (const [u, v, kind] of cropDefs) {
          const wp = toW(u, v);
          const sp = this.worldToScreen(wp.x, wp.y);
          if (Math.hypot(sx - sp.x, sy - sp.y) <= 10) return { img: im, kind };
        }
        return null;
      }
      const rotPt = toW(0, hh + 24 / Math.max(1, this.cam.pxPerM));
      const rotScr = this.worldToScreen(rotPt.x, rotPt.y);
      if (Math.hypot(sx - rotScr.x, sy - rotScr.y) <= 10) return { img: im, kind: 'rotate' };
      for (const [u, v] of [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]]) {
        const wp = toW(u, v);
        const sp = this.worldToScreen(wp.x, wp.y);
        if (Math.hypot(sx - sp.x, sy - sp.y) <= 9) return { img: im, kind: 'corner' };
      }
      return null;
    }

    _hitTestRefImageBody(wx, wy) {
      const state = this.api.getState();
      if (state.refImagesVisible === false) return null;
      const list = (state.refImages || []).filter(x => x.view === 'plan' && x.visible && !x.locked);
      for (let i = list.length - 1; i >= 0; i--) {
        const im = list[i];
        const rad = ((im.rotDeg || 0) * Math.PI) / 180;
        const c = Math.cos(rad), s = Math.sin(rad);
        const dx = wx - im.x, dy = wy - im.y;
        const u = dx * c + dy * s;
        const v = -dx * s + dy * c;
        if (Math.abs(u) <= im.widthM * 0.5 && Math.abs(v) <= im.heightM * 0.5) return im;
      }
      return null;
    }

    _drawRefImages(ctx, state, frontLayer, pal) {
      if (state.refImagesVisible === false) return;
      const list = (state.refImages || [])
        .filter(im => im.view === 'plan' && im.visible && !!im.front === !!frontLayer)
        .sort((a, b) => (Number(a.zOrder) || 0) - (Number(b.zOrder) || 0));
      if (!list.length) return;
      const planR = this._planRotRad();
      for (const im of list) {
        const el = this._getRefImageElement(im);
        const center = this.worldToScreen(im.x, im.y);
        const pw = im.widthM * this.cam.pxPerM;
        const ph = im.heightM * this.cam.pxPerM;
        const rad = ((im.rotDeg || 0) * Math.PI) / 180;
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
        ctx.translate(center.x, center.y);
        ctx.rotate(-rad - planR);
        if (isCrop && el) {
          const fullW = pw / spanU;
          const fullH = ph / spanV;
          const fullL = -pw * 0.5 - cL * fullW;
          const fullT = -ph * 0.5 - cT * fullH;
          ctx.globalAlpha = Math.max(0.12, imgAlpha * 0.28);
          ctx.drawImage(el, fullL, fullT, fullW, fullH);
        }
        ctx.globalAlpha = imgAlpha;
        if (el) {
          const natW = el.naturalWidth || im.naturalW || 1000;
          const natH = el.naturalHeight || im.naturalH || 700;
          ctx.drawImage(el, cL * natW, cT * natH, spanU * natW, spanV * natH, -pw * 0.5, -ph * 0.5, pw, ph);
        } else {
          ctx.fillStyle = 'rgba(130, 125, 115, 0.2)';
          ctx.fillRect(-pw * 0.5, -ph * 0.5, pw, ph);
        }
        ctx.globalAlpha = 1;
        if (showBox) {
          const boxCol = isCrop ? '#d97706' : '#2f6f9e';
          ctx.strokeStyle = boxCol;
          ctx.lineWidth = isCrop ? 2.0 : 1.6;
          ctx.setLineDash(isCrop ? [] : [5, 3]);
          ctx.strokeRect(-pw * 0.5, -ph * 0.5, pw, ph);
          ctx.setLineDash([]);
          const hs = isCrop
            ? [
                [-pw * 0.5, -ph * 0.5], [pw * 0.5, -ph * 0.5], [pw * 0.5, ph * 0.5], [-pw * 0.5, ph * 0.5],
                [0, -ph * 0.5], [0, ph * 0.5], [-pw * 0.5, 0], [pw * 0.5, 0]
              ]
            : [[-pw * 0.5, -ph * 0.5], [pw * 0.5, -ph * 0.5], [pw * 0.5, ph * 0.5], [-pw * 0.5, ph * 0.5]];
          for (const [cxp, cyp] of hs) {
            ctx.fillStyle = '#ffffff';
            ctx.strokeStyle = boxCol;
            ctx.lineWidth = 1.6;
            ctx.fillRect(cxp - 4.5, cyp - 4.5, 9, 9);
            ctx.strokeRect(cxp - 4.5, cyp - 4.5, 9, 9);
          }
          if (!isCrop) {
            ctx.beginPath();
            ctx.moveTo(0, -ph * 0.5);
            ctx.lineTo(0, -ph * 0.5 - 22);
            ctx.stroke();
            ctx.beginPath();
            ctx.arc(0, -ph * 0.5 - 24, 5.5, 0, Math.PI * 2);
            ctx.fillStyle = boxCol;
            ctx.fill();
            ctx.strokeStyle = '#ffffff';
            ctx.stroke();
          }
          ctx.font = '600 9.5px ui-monospace, monospace';
          const isCropped = cL > 0.005 || cT > 0.005 || cR < 0.995 || cB < 0.995;
          const tag = `${im.name} · ${im.widthM.toFixed(1)}×${im.heightM.toFixed(1)}m${isCrop ? ' [CROPPING]' : (isCropped ? ' [CROPPED]' : '')}`;
          const tw = ctx.measureText(tag).width + 10;
          ctx.fillStyle = pal.badgeBg;
          ctx.fillRect(-tw * 0.5, ph * 0.5 + 4, tw, 15);
          ctx.fillStyle = boxCol;
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText(tag, 0, ph * 0.5 + 11.5);
        }
        ctx.restore();

        // On-canvas clickable Lock / Unlock button on top-right corner when selected OR locked
        if (showBox || im.locked) {
          const rotTotal = -rad - planR;
          const cT0 = Math.cos(rotTotal), sT0 = Math.sin(rotTotal);
          const lx = pw * 0.5 - 20;
          const ly = -ph * 0.5 + 12;
          const bx = center.x + lx * cT0 - ly * sT0;
          const by = center.y + lx * sT0 + ly * cT0;
          const bw = im.locked ? 54 : 40;
          const bh = 16;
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
      if (!this.imgCalibrate) return;
      ctx.save();
      if (this.imgCalibrate.p1 && this.imgCalibrate.p2) {
        const s1 = this.worldToScreen(this.imgCalibrate.p1.x, this.imgCalibrate.p1.y);
        const s2 = this.worldToScreen(this.imgCalibrate.p2.x, this.imgCalibrate.p2.y);
        const dist = Math.hypot(this.imgCalibrate.p2.x - this.imgCalibrate.p1.x, this.imgCalibrate.p2.y - this.imgCalibrate.p1.y);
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
      }
      ctx.restore();
    }

    _esc(str) {
      return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }
  }

  window.GroundworkPlanView = PlanView;
})();
