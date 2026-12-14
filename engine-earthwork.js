/* Geometric, Terrain, Earthwork Cut/Fill, and Clipping-Plane Section Engine */
(function () {
  let _activeTerrainMods = [];
  let _activeCircCutouts = [];
  let _sceneVolumes = [];
  let _sceneUseGross = false;
  let _activeSlabs = [];
  let _padGradedZ = null;
  let _gradedZ = null;
  let _terrainVersion = 0;
  let _earthworkContextVersion = 0;
  let _lastTerrainModSig = null;
  let _lastCircCutoutSig = null;
  let _lastSceneVolSig = null;
  let _lastSlabSig = null;
  const _contourCache = {};
  const _earthworkCache = new Map();

  function _clearTerrainCaches() {
    for (const k of Object.keys(_contourCache)) {
      delete _contourCache[k];
    }
    _earthworkCache.clear();
  }

  function _computeTerrainModSig(mods) {
    if (!Array.isArray(mods) || mods.length === 0) return '';
    return mods.map((m) => {
      if (!m) return '';
      const pts = (m.pts || []).map(p => {
        const px = Array.isArray(p) ? p[0] : p.x;
        const py = Array.isArray(p) ? p[1] : p.y;
        return `${(Number(px) || 0).toFixed(3)},${(Number(py) || 0).toFixed(3)}`;
      }).join(';');
      return `${m.id || ''}|${m.mode || 'flatten'}|${m.retainingWalls !== false ? 1 : 0}|${(Number(m.targetZ) || 0).toFixed(3)}|${(Number(m.deltaZ) || 0).toFixed(3)}|${(Number(m.batterSlope) || 0).toFixed(3)}|${m.terraceMode || ''}|${m.stepCount || 0}|${(Number(m.maxRiserH) || 0).toFixed(3)}|${m.stepDir || ''}|${m.riserStyle || ''}|${(Number(m.zOffset) || 0).toFixed(3)}|${m.programRef || ''}|${pts}`;
    }).join('||');
  }

  function _computeCircCutoutSig(cutouts) {
    if (!Array.isArray(cutouts) || cutouts.length === 0) return '';
    return cutouts.map((c) => {
      if (!c) return '';
      const hl = Number(c.halfL) || 0;
      const sz0 = c.soffitZAtU ? c.soffitZAtU(-hl) : 0;
      const szM = c.soffitZAtU ? c.soffitZAtU(0) : 0;
      const sz1 = c.soffitZAtU ? c.soffitZAtU(hl) : 0;
      const szQ1 = c.soffitZAtU ? c.soffitZAtU(-hl * 0.5) : 0;
      const szQ2 = c.soffitZAtU ? c.soffitZAtU(hl * 0.5) : 0;
      return `${c.id || ''}|${(Number(c.x) || 0).toFixed(3)}|${(Number(c.y) || 0).toFixed(3)}|${(Number(c.length) || 0).toFixed(3)}|${(Number(c.width) || 0).toFixed(3)}|${(Number(c.rot) || 0).toFixed(4)}|${(Number(c.slabThickness) || 0).toFixed(3)}|${sz0.toFixed(3)}|${szQ1.toFixed(3)}|${szM.toFixed(3)}|${szQ2.toFixed(3)}|${sz1.toFixed(3)}`;
    }).join('||');
  }

  function getSite() {
    return window.GROUNDWORK_SITE;
  }

  function pointInPolygon(x, y, poly) {
    if (!poly || poly.length < 3) return false;
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const pi = poly[i];
      const pj = poly[j];
      const xi = Array.isArray(pi) ? pi[0] : pi.x;
      const yi = Array.isArray(pi) ? pi[1] : pi.y;
      const xj = Array.isArray(pj) ? pj[0] : pj.x;
      const yj = Array.isArray(pj) ? pj[1] : pj.y;
      const intersect = ((yi > y) !== (yj > y)) &&
        (x < ((xj - xi) * (y - yi)) / ((yj - yi) || 1e-12) + xi);
      if (intersect) inside = !inside;
    }
    return inside;
  }

  function distPointToPolygonEdge(x, y, poly) {
    if (!poly || poly.length < 2) return Infinity;
    let best = Infinity;
    const p = { x, y };
    for (let i = 0; i < poly.length; i++) {
      const pa = poly[i];
      const pb = poly[(i + 1) % poly.length];
      const a = { x: Array.isArray(pa) ? pa[0] : pa.x, y: Array.isArray(pa) ? pa[1] : pa.y };
      const b = { x: Array.isArray(pb) ? pb[0] : pb.x, y: Array.isArray(pb) ? pb[1] : pb.y };
      const d = distPointToSegment(p, a, b);
      if (d < best) best = d;
    }
    return best;
  }

  function sampleHeightfieldArray(zArr, hf, x, y) {
    const fx = (x - hf.minX) / hf.cellSize;
    const fy = (y - hf.minY) / hf.cellSize;
    const ix = Math.max(0, Math.min(hf.nx - 2, Math.floor(fx)));
    const iy = Math.max(0, Math.min(hf.ny - 2, Math.floor(fy)));
    const tx = Math.max(0, Math.min(1, fx - ix));
    const ty = Math.max(0, Math.min(1, fy - iy));
    const row0 = iy * hf.nx;
    const row1 = (iy + 1) * hf.nx;
    const z00 = zArr[row0 + ix];
    const z10 = zArr[row0 + ix + 1];
    const z01 = zArr[row1 + ix];
    const z11 = zArr[row1 + ix + 1];
    return (z00 * (1 - tx) + z10 * tx) * (1 - ty) + (z01 * (1 - tx) + z11 * tx) * ty;
  }

  function _ensureModBBox(mod) {
    if (mod._bbox) return mod._bbox;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const pt of (mod.pts || [])) {
      const px = Array.isArray(pt) ? pt[0] : pt.x;
      const py = Array.isArray(pt) ? pt[1] : pt.y;
      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (py < minY) minY = py;
      if (py > maxY) maxY = py;
    }
    const pad = Math.max(0, Number(mod.batterSlope) || 0) + 0.5;
    mod._bbox = { minX: minX - pad, maxX: maxX + pad, minY: minY - pad, maxY: maxY + pad };
    return mod._bbox;
  }

  function _polyXY(pt) {
    return Array.isArray(pt) ? { x: Number(pt[0]) || 0, y: Number(pt[1]) || 0 } : { x: Number(pt.x) || 0, y: Number(pt.y) || 0 };
  }

  function _polyAreaAndCentroid(pts) {
    const n = pts.length;
    if (n < 3) return { area: 0, cx: 0, cy: 0 };
    let area2 = 0, cxSum = 0, cySum = 0;
    for (let i = 0; i < n; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % n];
      const cr = a.x * b.y - b.x * a.y;
      area2 += cr;
      cxSum += (a.x + b.x) * cr;
      cySum += (a.y + b.y) * cr;
    }
    const area = Math.abs(area2) * 0.5;
    if (area < 1e-6) {
      let sx = 0, sy = 0;
      for (const p of pts) { sx += p.x; sy += p.y; }
      return { area: 0, cx: sx / n, cy: sy / n };
    }
    const inv = 1 / (3 * area2);
    return { area, cx: cxSum * inv, cy: cySum * inv };
  }

  function _clipPolyBySlab(pts, cx, cy, dx, dy, sMin, sMax) {
    const clipHalf = (poly, isLower, bound) => {
      const out = [];
      const n = poly.length;
      if (n < 3) return out;
      const fn = (p) => {
        const s = (p.x - cx) * dx + (p.y - cy) * dy;
        return isLower ? (s - bound) : (bound - s);
      };
      for (let i = 0; i < n; i++) {
        const a = poly[i];
        const b = poly[(i + 1) % n];
        const fa = fn(a);
        const fb = fn(b);
        const inA = fa >= -1e-6;
        const inB = fb >= -1e-6;
        if (inA && inB) {
          out.push(b);
        } else if (inA && !inB) {
          const denom = fa - fb;
          const t = Math.abs(denom) > 1e-9 ? Math.max(0, Math.min(1, fa / denom)) : 0.5;
          out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
        } else if (!inA && inB) {
          const denom = fa - fb;
          const t = Math.abs(denom) > 1e-9 ? Math.max(0, Math.min(1, fa / denom)) : 0.5;
          out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
          out.push(b);
        }
      }
      const clean = [];
      for (const p of out) {
        if (!clean.length || Math.hypot(p.x - clean[clean.length - 1].x, p.y - clean[clean.length - 1].y) > 1e-4) {
          clean.push(p);
        }
      }
      if (clean.length >= 2 && Math.hypot(clean[0].x - clean[clean.length - 1].x, clean[0].y - clean[clean.length - 1].y) <= 1e-4) {
        clean.pop();
      }
      return clean;
    };
    const r1 = clipHalf(pts, true, sMin);
    return clipHalf(r1, false, sMax);
  }

  function _linePolyCutSegment(pts, cx, cy, dx, dy, sVal) {
    const pxAxis = -dy, pyAxis = dx;
    const hits = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      const sa = (a.x - cx) * dx + (a.y - cy) * dy - sVal;
      const sb = (b.x - cx) * dx + (b.y - cy) * dy - sVal;
      if ((sa >= -1e-5 && sb <= 1e-5) || (sa <= 1e-5 && sb >= -1e-5)) {
        const denom = sa - sb;
        const t = Math.abs(denom) > 1e-9 ? Math.max(0, Math.min(1, sa / denom)) : 0.5;
        const hx = a.x + (b.x - a.x) * t;
        const hy = a.y + (b.y - a.y) * t;
        const proj = (hx - cx) * pxAxis + (hy - cy) * pyAxis;
        hits.push({ x: hx, y: hy, proj });
      }
    }
    if (hits.length < 2) return null;
    hits.sort((u, v) => u.proj - v.proj);
    return { a: { x: hits[0].x, y: hits[0].y }, b: { x: hits[hits.length - 1].x, y: hits[hits.length - 1].y } };
  }

  function computeTerraceLayout(mod) {
    if (!mod || !mod.pts || mod.pts.length < 3) return null;
    if (mod._terraceLayout) return mod._terraceLayout;
    const pts = mod.pts.map(_polyXY);
    const { area, cx, cy } = _polyAreaAndCentroid(pts);
    const h = 2.0;
    const gx = (getOriginalGroundZ(cx + h, cy) - getOriginalGroundZ(cx - h, cy)) / (2 * h);
    const gy = (getOriginalGroundZ(cx, cy + h) - getOriginalGroundZ(cx, cy - h)) / (2 * h);
    const gLen = Math.hypot(gx, gy);
    const downX = gLen > 1e-5 ? (-gx / gLen) : 0;
    const downY = gLen > 1e-5 ? (-gy / gLen) : -1;

    let dx = downX, dy = downY;
    const sDir = mod.stepDir || 'auto';
    if (sDir !== 'contour' && pts.length === 4 && mod.shape !== 'poly') {
      const e01x = pts[1].x - pts[0].x, e01y = pts[1].y - pts[0].y;
      const e01L = Math.hypot(e01x, e01y) || 1;
      const ux = e01x / e01L, uy = e01y / e01L;
      const vx = -uy, vy = ux;
      let chosenX = ux, chosenY = uy;
      if (sDir === 'along-w') {
        chosenX = ux; chosenY = uy;
      } else if (sDir === 'along-d') {
        chosenX = vx; chosenY = vy;
      } else {
        const dotU = Math.abs(ux * gx + uy * gy);
        const dotV = Math.abs(vx * gx + vy * gy);
        if (dotV >= dotU) { chosenX = vx; chosenY = vy; }
      }
      if (chosenX * downX + chosenY * downY < 0) {
        chosenX = -chosenX; chosenY = -chosenY;
      }
      dx = chosenX; dy = chosenY;
    }

    let sMin = Infinity, sMax = -Infinity;
    for (const p of pts) {
      const s = (p.x - cx) * dx + (p.y - cy) * dy;
      if (s < sMin) sMin = s;
      if (s > sMax) sMax = s;
    }
    const span = Math.max(0.5, sMax - sMin);
    const probeZ = (sVal) => {
      const midSlice = _clipPolyBySlab(pts, cx, cy, dx, dy, Math.max(sMin, sVal - 0.5), Math.min(sMax, sVal + 0.5));
      if (midSlice.length >= 3) {
        const c = _polyAreaAndCentroid(midSlice);
        return getOriginalGroundZ(c.cx, c.cy);
      }
      return getOriginalGroundZ(cx + dx * sVal, cy + dy * sVal);
    };
    const zDrop = Math.abs(probeZ(sMin + span * 0.08) - probeZ(sMax - span * 0.08));

    let N;
    if (mod.terraceMode === 'count') {
      N = Math.max(2, Math.min(16, Math.round(Number(mod.stepCount) || 5)));
    } else {
      const maxR = Math.max(0.3, Math.min(2.0, Number(mod.maxRiserH) || 0.85));
      N = Math.max(2, Math.min(16, Math.ceil(Math.max(0.5, zDrop) / maxR)));
    }

    const benchSpan = span / N;
    const zOffset = Number(mod.zOffset) || 0;
    const tiers = [];
    for (let i = 0; i < N; i++) {
      const s0 = sMin + i * benchSpan;
      const s1 = sMin + (i + 1) * benchSpan;
      const poly = _clipPolyBySlab(pts, cx, cy, dx, dy, s0, s1);
      const ac = _polyAreaAndCentroid(poly.length >= 3 ? poly : [
        { x: cx + dx * s0, y: cy + dy * s0 },
        { x: cx + dx * s1, y: cy + dy * s1 },
        { x: cx + dx * s1 - dy * 0.5, y: cy + dy * s1 + dx * 0.5 }
      ]);
      let zSum = getOriginalGroundZ(ac.cx, ac.cy);
      let zCnt = 1;
      for (const vp of poly) {
        zSum += getOriginalGroundZ(vp.x, vp.y);
        zCnt++;
      }
      const tierZ = Math.round(((zSum / zCnt) + zOffset) * 100) / 100;
      const divider = i < N - 1 ? _linePolyCutSegment(pts, cx, cy, dx, dy, s1) : null;
      tiers.push({
        index: i,
        s0,
        s1,
        sMid: (s0 + s1) * 0.5,
        poly,
        area: ac.area,
        cx: ac.cx,
        cy: ac.cy,
        z: tierZ,
        edgeA: divider ? divider.a : null,
        edgeB: divider ? divider.b : null
      });
    }

    let sumRiser = 0, maxRiser = 0, zMinT = Infinity, zMaxT = -Infinity, totalBenchArea = 0;
    for (let i = 0; i < tiers.length; i++) {
      const tz = tiers[i].z;
      if (tz < zMinT) zMinT = tz;
      if (tz > zMaxT) zMaxT = tz;
      totalBenchArea += tiers[i].area;
      if (i > 0) {
        const dh = Math.abs(tiers[i - 1].z - tz);
        sumRiser += dh;
        if (dh > maxRiser) maxRiser = dh;
      }
    }
    const avgRiserH = tiers.length > 1 ? sumRiser / (tiers.length - 1) : 0;
    const riserW = (mod.riserStyle === 'stone')
      ? Math.min(benchSpan * 0.14, 0.22)
      : Math.min(benchSpan * 0.36, Math.max(0.28, avgRiserH * 0.9));

    const layout = {
      cx, cy, area, dx, dy, sMin, sMax, span, benchSpan,
      stepCount: N, tiers, riserW,
      avgRiserH: Math.round(avgRiserH * 100) / 100,
      maxRiserH: Math.round(maxRiser * 100) / 100,
      totalBenchArea,
      treadWidth: Math.round(benchSpan * 100) / 100,
      zMin: zMinT,
      zMax: zMaxT
    };
    mod._terraceLayout = layout;
    return layout;
  }

  function evalTerrainModZ(mod, x, y, baseZ) {
    if (!mod || !mod.pts || mod.pts.length < 3) return baseZ;
    const orig = Number.isFinite(baseZ) ? baseZ : getOriginalGroundZ(x, y);
    if (mod.mode === 'terrace') {
      const layout = computeTerraceLayout(mod);
      if (!layout || !layout.tiers.length) return orig;
      const evalInside = (px, py) => {
        const s = (px - layout.cx) * layout.dx + (py - layout.cy) * layout.dy;
        const N = layout.tiers.length;
        const idx = Math.max(0, Math.min(N - 1, Math.floor((s - layout.sMin) / layout.benchSpan)));
        const rw = layout.riserW;
        const halfR = rw * 0.5;
        if (rw > 0.02) {
          const s0 = layout.tiers[idx].s0;
          const s1 = layout.tiers[idx].s1;
          if (idx > 0 && s - s0 < halfR) {
            const t = (s - (s0 - halfR)) / rw;
            const tc = Math.max(0, Math.min(1, t));
            const u = tc * tc * (3 - 2 * tc);
            return layout.tiers[idx - 1].z * (1 - u) + layout.tiers[idx].z * u;
          }
          if (idx < N - 1 && s1 - s < halfR) {
            const t = (s - (s1 - halfR)) / rw;
            const tc = Math.max(0, Math.min(1, t));
            const u = tc * tc * (3 - 2 * tc);
            return layout.tiers[idx].z * (1 - u) + layout.tiers[idx + 1].z * u;
          }
        }
        return layout.tiers[idx].z;
      };
      if (pointInPolygon(x, y, mod.pts)) {
        return evalInside(x, y);
      }
      const batter = Math.max(0, Number(mod.batterSlope) || 0);
      if (batter > 0.05) {
        const d = distPointToPolygonEdge(x, y, mod.pts);
        if (d < batter) {
          const target = evalInside(x, y);
          const t = d / batter;
          const u = t * t * (3 - 2 * t);
          return target * (1 - u) + orig * u;
        }
      }
      return orig;
    }

    const targetVal = mod.mode === 'offset' ? (orig + (Number(mod.deltaZ) || 0)) : Number(mod.targetZ);
    if (!Number.isFinite(targetVal)) return orig;
    if (pointInPolygon(x, y, mod.pts)) {
      return targetVal;
    }
    const batter = Math.max(0, Number(mod.batterSlope) || 0);
    if (batter > 0.05) {
      const d = distPointToPolygonEdge(x, y, mod.pts);
      if (d < batter) {
        const t = d / batter;
        const u = t * t * (3 - 2 * t);
        return targetVal * (1 - u) + orig * u;
      }
    }
    return orig;
  }

  function _evalTerrainModsAt(x, y, baseZ) {
    let z = baseZ;
    for (const mod of _activeTerrainMods) {
      if (!mod || !mod.pts || mod.pts.length < 3) continue;
      const bb = _ensureModBBox(mod);
      if (x < bb.minX || x > bb.maxX || y < bb.minY || y > bb.maxY) continue;
      z = evalTerrainModZ(mod, x, y, z);
    }
    return z;
  }

  function getOriginalGroundZ(x, y) {
    const site = getSite();
    if (!site || !site.heightfield) return 1975.0;
    return sampleHeightfieldArray(site.heightfield.z, site.heightfield, x, y);
  }

  function getPadGroundZ(x, y) {
    const site = getSite();
    if (!site || !site.heightfield) return 1975.0;
    const hf = site.heightfield;
    const origZ = sampleHeightfieldArray(hf.z, hf, x, y);
    if (_activeTerrainMods.length === 0) return origZ;
    return _evalTerrainModsAt(x, y, origZ);
  }

  function getGroundZ(x, y) {
    let z = getPadGroundZ(x, y);
    if (_activeCircCutouts.length === 0) return z;
    for (const c of _activeCircCutouts) {
      const bb = c.bbox;
      if (bb && (x < bb.minX || x > bb.maxX || y < bb.minY || y > bb.maxY)) continue;
      const dx = x - c.x;
      const dy = y - c.y;
      const u = dx * c.cos + dy * c.sin;
      const v = -dx * c.sin + dy * c.cos;
      if (Math.abs(u) <= c.halfL && Math.abs(v) <= c.halfW) {
        const sz = c.soffitZAtU(u);
        if (Number.isFinite(sz) && sz < z) z = sz;
      }
    }
    return z;
  }

  function _applyCutoutsToGradedZ() {
    const site = getSite();
    if (!site || !site.heightfield) {
      _gradedZ = null;
      return;
    }
    const hf = site.heightfield;
    if (_activeTerrainMods.length === 0 && _activeCircCutouts.length === 0) {
      _gradedZ = null;
      return;
    }
    if (!_gradedZ || _gradedZ.length !== hf.z.length) {
      _gradedZ = new Float32Array(hf.z.length);
    }
    _gradedZ.set(_padGradedZ && _activeTerrainMods.length > 0 ? _padGradedZ : hf.z);

    for (const c of _activeCircCutouts) {
      const bb = c.bbox;
      if (!bb) continue;
      const ix0 = Math.max(0, Math.floor((bb.minX - hf.minX) / hf.cellSize) - 1);
      const ix1 = Math.min(hf.nx - 1, Math.ceil((bb.maxX - hf.minX) / hf.cellSize) + 1);
      const iy0 = Math.max(0, Math.floor((bb.minY - hf.minY) / hf.cellSize) - 1);
      const iy1 = Math.min(hf.ny - 1, Math.ceil((bb.maxY - hf.minY) / hf.cellSize) + 1);
      for (let iy = iy0; iy <= iy1; iy++) {
        const wy = hf.minY + iy * hf.cellSize;
        const row = iy * hf.nx;
        for (let ix = ix0; ix <= ix1; ix++) {
          const wx = hf.minX + ix * hf.cellSize;
          const dx = wx - c.x;
          const dy = wy - c.y;
          const u = dx * c.cos + dy * c.sin;
          const v = -dx * c.sin + dy * c.cos;
          if (Math.abs(u) <= c.halfL && Math.abs(v) <= c.halfW) {
            const sz = c.soffitZAtU(u);
            if (Number.isFinite(sz) && sz < _gradedZ[row + ix]) {
              _gradedZ[row + ix] = sz;
            }
          }
        }
      }
    }
  }

  function setTerrainMods(mods) {
    const nextMods = Array.isArray(mods) ? mods : [];
    const sig = _computeTerrainModSig(nextMods);
    if (_lastTerrainModSig !== null && sig === _lastTerrainModSig) {
      return false;
    }
    _lastTerrainModSig = sig;
    _activeTerrainMods = nextMods;
    for (const m of _activeTerrainMods) {
      if (m) {
        delete m._bbox;
        delete m._terraceLayout;
      }
    }
    _terrainVersion++;
    _clearTerrainCaches();

    const site = getSite();
    if (!site || !site.heightfield) {
      _padGradedZ = null;
      _gradedZ = null;
      return true;
    }
    const hf = site.heightfield;
    if (_activeTerrainMods.length === 0) {
      _padGradedZ = null;
      _applyCutoutsToGradedZ();
      return true;
    }
    if (!_padGradedZ || _padGradedZ.length !== hf.z.length) {
      _padGradedZ = new Float32Array(hf.z.length);
    }
    _padGradedZ.set(hf.z);

    for (const mod of _activeTerrainMods) {
      if (!mod || !mod.pts || mod.pts.length < 3) continue;
      const bb = _ensureModBBox(mod);
      const ix0 = Math.max(0, Math.floor((bb.minX - hf.minX) / hf.cellSize) - 1);
      const ix1 = Math.min(hf.nx - 1, Math.ceil((bb.maxX - hf.minX) / hf.cellSize) + 1);
      const iy0 = Math.max(0, Math.floor((bb.minY - hf.minY) / hf.cellSize) - 1);
      const iy1 = Math.min(hf.ny - 1, Math.ceil((bb.maxY - hf.minY) / hf.cellSize) + 1);
      for (let iy = iy0; iy <= iy1; iy++) {
        const wy = hf.minY + iy * hf.cellSize;
        const row = iy * hf.nx;
        for (let ix = ix0; ix <= ix1; ix++) {
          const wx = hf.minX + ix * hf.cellSize;
          const curZ = _padGradedZ[row + ix];
          const targetVal = mod.mode === 'offset' ? (curZ + (Number(mod.deltaZ) || 0)) : Number(mod.targetZ);
          if (!Number.isFinite(targetVal)) continue;
          if (pointInPolygon(wx, wy, mod.pts)) {
            _padGradedZ[row + ix] = targetVal;
          } else {
            const batter = Math.max(0, Number(mod.batterSlope) || 0);
            if (batter > 0.05) {
              const d = distPointToPolygonEdge(wx, wy, mod.pts);
              if (d < batter) {
                const t = d / batter;
                const u = t * t * (3 - 2 * t);
                _padGradedZ[row + ix] = targetVal * (1 - u) + curZ * u;
              }
            }
          }
        }
      }
    }
    _applyCutoutsToGradedZ();
    return true;
  }

  function setCircCutouts(cutouts) {
    const nextCutouts = Array.isArray(cutouts) ? cutouts : [];
    const sig = _computeCircCutoutSig(nextCutouts);
    if (_lastCircCutoutSig !== null && sig === _lastCircCutoutSig) {
      return false;
    }
    _lastCircCutoutSig = sig;
    _activeCircCutouts = nextCutouts;
    _terrainVersion++;
    _clearTerrainCaches();
    _applyCutoutsToGradedZ();
    return true;
  }

  function getTerrainVersion() {
    return _terrainVersion;
  }

  function getPadHeightfieldZ() {
    const site = getSite();
    if (_padGradedZ && _activeTerrainMods.length > 0) return _padGradedZ;
    return site && site.heightfield ? site.heightfield.z : null;
  }

  function getActiveCircCutouts() {
    return _activeCircCutouts;
  }

  function getActiveTerrainMods() {
    return _activeTerrainMods;
  }

  function setSceneVolumes(volumes, useGross) {
    const list = Array.isArray(volumes) ? volumes : [];
    const ug = !!useGross;
    const sig = `${ug ? 1 : 0}|` + list.map(v =>
      `${v.id}:${(Number(v.x) || 0).toFixed(2)},${(Number(v.y) || 0).toFixed(2)},${(Number(v.w) || 0).toFixed(2)},${(Number(v.d) || 0).toFixed(2)},${(Number(v.rot) || 0).toFixed(3)},${(Number(v.zBase) || 0).toFixed(2)},${v.floors || 1},${v.foundationMode || 'fill'}`
    ).join(';');
    if (_lastSceneVolSig !== null && sig === _lastSceneVolSig) return false;
    _lastSceneVolSig = sig;
    _sceneVolumes = list;
    _sceneUseGross = ug;
    _earthworkContextVersion++;
    _earthworkCache.clear();
    return true;
  }

  function setSlabs(slabs) {
    const list = Array.isArray(slabs) ? slabs : [];
    const sig = list.map(s =>
      `${s.id}:${(Number(s.zTop) || 0).toFixed(2)},${(Number(s.thickness) || 0.35).toFixed(2)}:${(s.pts || []).map(p => `${(Number(p.x) || 0).toFixed(2)},${(Number(p.y) || 0).toFixed(2)}`).join(',')}`
    ).join(';');
    if (_lastSlabSig !== null && sig === _lastSlabSig) return false;
    _lastSlabSig = sig;
    _activeSlabs = list;
    _earthworkContextVersion++;
    _earthworkCache.clear();
    return true;
  }

  function getActiveSlabs() {
    return _activeSlabs;
  }

  function getEarthworkContextVersion() {
    return _earthworkContextVersion;
  }

  function getSupportSurfaceZ(wx, wy, opts = {}) {
    let best = getPadGroundZ(wx, wy);
    const maxZ = Number.isFinite(opts.maxZ) ? opts.maxZ : Infinity;
    for (const slab of _activeSlabs) {
      if (!slab || !slab.pts || slab.pts.length < 3) continue;
      if (slab.zTop <= maxZ + 0.08 && slab.zTop > best && pointInPolygon(wx, wy, slab.pts)) {
        best = slab.zTop;
      }
    }
    if (opts.includeMassTops) {
      for (const v of _sceneVolumes) {
        if (opts.excludeVolId && v.id === opts.excludeVolId) continue;
        if (!pointInFootprint(wx, wy, v, _sceneUseGross)) continue;
        const dims = getEffectiveDims(v, _sceneUseGross);
        const topZ = v.zBase + dims.totalHeight;
        if (topZ <= maxZ + 0.08 && topZ > best) best = topZ;
      }
    }
    return best;
  }

  function getEarthworkMaskAt(wx, wy, vol) {
    // Returns 0 = normal Cut & Fill, 1 = skip Fill (lifted posts or resting on slab), 2 = skip Cut & Fill (overlapping another mass below)
    if (!vol) return 0;
    const volIdx = _sceneVolumes.findIndex(v => v.id === vol.id);
    for (let i = 0; i < _sceneVolumes.length; i++) {
      const other = _sceneVolumes[i];
      if (!other || other.id === vol.id) continue;
      const oDims = getEffectiveDims(other, _sceneUseGross);
      const maxR = Math.hypot(oDims.w, oDims.d) * 0.5 + 0.1;
      if (Math.abs(wx - other.x) > maxR || Math.abs(wy - other.y) > maxR) continue;
      if (!pointInFootprint(wx, wy, other, _sceneUseGross)) continue;
      if (other.zBase < vol.zBase - 0.01) return 2;
      if (Math.abs(other.zBase - vol.zBase) <= 0.01 && volIdx >= 0 && i < volIdx) return 2;
    }
    if (vol.foundationMode === 'posts') return 1;
    for (const slab of _activeSlabs) {
      if (!slab || !slab.pts || slab.pts.length < 3) continue;
      if (slab.zTop <= vol.zBase + 0.15 && pointInPolygon(wx, wy, slab.pts)) return 1;
    }
    return 0;
  }

  function getGradedHeightfieldZ() {
    const site = getSite();
    return _gradedZ || (site && site.heightfield ? site.heightfield.z : null);
  }

  function getEffectiveDims(vol, useGross) {
    const mult = (useGross && vol.ref !== 'D1' && vol.ref !== 'D10')
      ? window.GROUNDWORK_PROGRAM.GROSS_MULTIPLIER
      : 1.0;
    const lin = Math.sqrt(mult);
    const w = vol.w * lin;
    const d = vol.d * lin;
    const totalArea = vol.area * mult;
    const footprintArea = w * d;
    const floors = Math.max(1, Math.round(vol.floors || 1));
    const floorHeight = Math.max(1.0, Number(vol.floorHeight) || 3.0);
    const totalHeight = floors * floorHeight;
    return { w, d, totalArea, footprintArea, floors, floorHeight, totalHeight, grossFactor: mult };
  }

  function getFootprintCorners(vol, useGross) {
    const dims = getEffectiveDims(vol, useGross);
    const hw = dims.w * 0.5;
    const hd = dims.d * 0.5;
    const c = Math.cos(vol.rot || 0);
    const s = Math.sin(vol.rot || 0);
    const local = [
      [-hw, -hd],
      [hw, -hd],
      [hw, hd],
      [-hw, hd]
    ];
    return local.map(([lx, ly]) => ({
      x: vol.x + lx * c - ly * s,
      y: vol.y + lx * s + ly * c
    }));
  }

  function pointInFootprint(px, py, vol, useGross) {
    const dims = getEffectiveDims(vol, useGross);
    const dx = px - vol.x;
    const dy = py - vol.y;
    const c = Math.cos(vol.rot || 0);
    const s = Math.sin(vol.rot || 0);
    const lx = dx * c + dy * s;
    const ly = -dx * s + dy * c;
    return Math.abs(lx) <= dims.w * 0.5 && Math.abs(ly) <= dims.d * 0.5;
  }

  function minEdgeDistanceRects(volA, volB, useGross) {
    const ca = getFootprintCorners(volA, useGross);
    const cb = getFootprintCorners(volB, useGross);
    // Separating axis distance / point-to-segment minimum distance
    if (polygonsOverlap(ca, cb)) return 0;
    let minD = Infinity;
    for (const p of ca) {
      for (let i = 0; i < cb.length; i++) {
        minD = Math.min(minD, distPointToSegment(p, cb[i], cb[(i + 1) % cb.length]));
      }
    }
    for (const p of cb) {
      for (let i = 0; i < ca.length; i++) {
        minD = Math.min(minD, distPointToSegment(p, ca[i], ca[(i + 1) % ca.length]));
      }
    }
    return minD;
  }

  function distPointToSegment(p, a, b) {
    const vx = b.x - a.x;
    const vy = b.y - a.y;
    const lenSq = vx * vx + vy * vy;
    if (lenSq < 1e-9) return Math.hypot(p.x - a.x, p.y - a.y);
    let t = ((p.x - a.x) * vx + (p.y - a.y) * vy) / lenSq;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(p.x - (a.x + t * vx), p.y - (a.y + t * vy));
  }

  function polygonsOverlap(polyA, polyB) {
    const polys = [polyA, polyB];
    for (const poly of polys) {
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i];
        const b = poly[(i + 1) % poly.length];
        const nx = -(b.y - a.y);
        const ny = b.x - a.x;
        let minA = Infinity, maxA = -Infinity;
        for (const p of polyA) {
          const proj = p.x * nx + p.y * ny;
          if (proj < minA) minA = proj;
          if (proj > maxA) maxA = proj;
        }
        let minB = Infinity, maxB = -Infinity;
        for (const p of polyB) {
          const proj = p.x * nx + p.y * ny;
          if (proj < minB) minB = proj;
          if (proj > maxB) maxB = proj;
        }
        if (maxA < minB || maxB < minA) return false;
      }
    }
    return true;
  }

  function computeEarthwork(vol, useGross, maxSamples = 20) {
    const cacheKey = `${_terrainVersion}|${_earthworkContextVersion}|${useGross ? 1 : 0}|${maxSamples}|${vol.id || ''}|${vol.ref || ''}|${vol.foundationMode || 'fill'}|${(Number(vol.x) || 0).toFixed(3)}|${(Number(vol.y) || 0).toFixed(3)}|${(Number(vol.w) || 0).toFixed(3)}|${(Number(vol.d) || 0).toFixed(3)}|${(Number(vol.rot) || 0).toFixed(4)}|${(Number(vol.zBase) || 0).toFixed(3)}|${vol.floors || 1}`;
    const cached = _earthworkCache.get(cacheKey);
    if (cached) return cached;

    const dims = getEffectiveDims(vol, useGross);
    const w = dims.w;
    const d = dims.d;
    const nx = Math.max(6, Math.min(maxSamples, Math.ceil(w / 0.55)));
    const ny = Math.max(6, Math.min(maxSamples, Math.ceil(d / 0.55)));
    const dx = w / nx;
    const dy = d / ny;
    const dA = dx * dy;
    const c = Math.cos(vol.rot || 0);
    const s = Math.sin(vol.rot || 0);

    // Sample corners (nx+1) x (ny+1) for watertight Cut/Fill 3D prism generation
    const stride = nx + 1;
    const cornerX = new Float64Array((nx + 1) * (ny + 1));
    const cornerY = new Float64Array((nx + 1) * (ny + 1));
    const cornerGZ = new Float64Array((nx + 1) * (ny + 1));
    const cellMask = new Uint8Array(nx * ny);

    let minGZ = Infinity;
    let maxGZ = -Infinity;
    let sumGZ = 0;
    let cntGZ = 0;

    for (let iy = 0; iy <= ny; iy++) {
      const ly = -d * 0.5 + iy * dy;
      for (let ix = 0; ix <= nx; ix++) {
        const lx = -w * 0.5 + ix * dx;
        const wx = vol.x + lx * c - ly * s;
        const wy = vol.y + lx * s + ly * c;
        const gz = getGroundZ(wx, wy);
        const idx = iy * stride + ix;
        cornerX[idx] = wx;
        cornerY[idx] = wy;
        cornerGZ[idx] = gz;
        if (gz < minGZ) minGZ = gz;
        if (gz > maxGZ) maxGZ = gz;
        sumGZ += gz;
        cntGZ++;
      }
    }

    let cutVol = 0;
    let fillVol = 0;
    let maxCutDepth = 0;
    let maxFillHeight = 0;

    for (let iy = 0; iy < ny; iy++) {
      const ly = -d * 0.5 + (iy + 0.5) * dy;
      for (let ix = 0; ix < nx; ix++) {
        const lx = -w * 0.5 + (ix + 0.5) * dx;
        const wx = vol.x + lx * c - ly * s;
        const wy = vol.y + lx * s + ly * c;
        const mask = getEarthworkMaskAt(wx, wy, vol);
        cellMask[iy * nx + ix] = mask;
        if (mask === 2) continue; // Overlapped by mass below -> exclude from Cut & Fill
        const gz = getGroundZ(wx, wy);
        const diff = gz - vol.zBase;
        if (diff > 0) {
          cutVol += diff * dA;
          if (diff > maxCutDepth) maxCutDepth = diff;
        } else if (diff < 0 && mask === 0) {
          const fh = -diff;
          fillVol += fh * dA;
          if (fh > maxFillHeight) maxFillHeight = fh;
        }
      }
    }

    const res = {
      cutVol,
      fillVol,
      netVol: cutVol - fillVol,
      maxCutDepth,
      maxFillHeight,
      minGZ,
      maxGZ,
      avgGZ: cntGZ ? sumGZ / cntGZ : vol.zBase,
      nx,
      ny,
      w,
      d,
      zBase: vol.zBase,
      cornerX,
      cornerY,
      cornerGZ,
      cellMask
    };
    if (_earthworkCache.size > 450) _earthworkCache.clear();
    _earthworkCache.set(cacheKey, res);
    return res;
  }

  /* Section plane frame:
     effectiveAngle = angleDeg + (flipped ? 180 : 0)
     t = (cos a, sin a) -> left-to-right along section line
     n = (sin a, -cos a) -> toward viewer / clipped side
     viewDir = -n = (-sin a, cos a) -> into kept section */
  function getPlaneSegments(plane) {
    if (!plane) plane = { cx: 0, cy: 0, angleDeg: 22, flipped: false, kind: 'straight' };
    const kind = (plane.kind === 'offset' || plane.kind === 'aligned') ? plane.kind : 'straight';
    const flipped = !!plane.flipped;
    const deg0 = Number(plane.angleDeg) || 0;
    const rad0 = deg0 * Math.PI / 180;
    const tx0 = Math.cos(rad0), ty0 = Math.sin(rad0);
    const vx0 = -ty0, vy0 = tx0;

    if (kind === 'aligned' && Array.isArray(plane.points) && plane.points.length >= 3) {
      const pts = plane.points.map(p => ({ x: Number(p.x) || 0, y: Number(p.y) || 0 }));
      const ordered = flipped ? pts.slice().reverse() : pts.slice();
      const rawSegs = [];
      let totalLen = 0;
      for (let i = 0; i < ordered.length - 1; i++) {
        const a = ordered[i], b = ordered[i + 1];
        const len = Math.hypot(b.x - a.x, b.y - a.y);
        if (len < 0.05) continue;
        rawSegs.push({ a, b, len });
        totalLen += len;
      }
      if (rawSegs.length >= 1 && totalLen >= 0.1) {
        const segments = [];
        const breaks = [];
        let cursor = -totalLen * 0.5;
        for (let i = 0; i < rawSegs.length; i++) {
          const { a, b, len } = rawSegs[i];
          const tx = (b.x - a.x) / len;
          const ty = (b.y - a.y) / len;
          const nx = ty, ny = -tx;
          const vx = -nx, vy = -ny;
          const rad = Math.atan2(ty, tx);
          const sStart = cursor;
          const sEnd = cursor + len;
          segments.push({
            idx: i,
            sMin: i === 0 ? -Infinity : sStart,
            sMax: i === rawSegs.length - 1 ? Infinity : sEnd,
            drawSMin: sStart,
            drawSMax: sEnd,
            sOrigin: sStart,
            offset: 0,
            len,
            basis: { cx: a.x, cy: a.y, tx, ty, nx, ny, vx, vy, rad }
          });
          if (i < rawSegs.length - 1) {
            const nxt = rawSegs[i + 1];
            const ntx = (nxt.b.x - nxt.a.x) / nxt.len;
            const nty = (nxt.b.y - nxt.a.y) / nxt.len;
            const deltaDeg = Math.atan2(tx * nty - ty * ntx, tx * ntx + ty * nty) * 180 / Math.PI;
            breaks.push({
              s: sEnd,
              kind: 'bend',
              vertIdx: flipped ? (ordered.length - 2 - i) : (i + 1),
              deltaDeg,
              pt: { x: b.x, y: b.y },
              label: `Bend ${Math.round(Math.abs(deltaDeg))}°`
            });
          }
          cursor = sEnd;
        }
        const midSeg = segments[Math.floor(segments.length * 0.5)];
        return {
          kind: 'aligned',
          segments,
          breaks,
          polylineWorld: ordered,
          baseBasis: { cx: plane.cx || 0, cy: plane.cy || 0, tx: midSeg.basis.tx, ty: midSeg.basis.ty, vx: midSeg.basis.vx, vy: midSeg.basis.vy, rad: midSeg.basis.rad },
          totalDrawLen: Math.max(40, totalLen)
        };
      }
    }

    if (kind === 'offset') {
      const cx0 = Number(plane.cx) || 0;
      const cy0 = Number(plane.cy) || 0;
      const rawBreaks = Array.isArray(plane.breaks) && plane.breaks.length
        ? plane.breaks.map(Number).filter(Number.isFinite).sort((a, b) => a - b)
        : [0];
      const rawOffsets = [];
      for (let i = 0; i < rawBreaks.length + 1; i++) {
        const val = Array.isArray(plane.offsets) && Number.isFinite(Number(plane.offsets[i]))
          ? Number(plane.offsets[i])
          : (i * 12);
        rawOffsets.push(val);
      }

      const tx = flipped ? -tx0 : tx0;
      const ty = flipped ? -ty0 : ty0;
      const nx = ty, ny = -tx;
      const vx = -nx, vy = -ny;
      const rad = rad0 + (flipped ? Math.PI : 0);

      const effBreaks = flipped ? rawBreaks.slice().reverse().map(b => -b) : rawBreaks.slice();
      const effOffsets = flipped ? rawOffsets.slice().reverse().map(o => -o) : rawOffsets.slice();

      const drawMin = Math.min(-65, effBreaks[0] - 25);
      const drawMax = Math.max(65, effBreaks[effBreaks.length - 1] + 25);

      const segments = [];
      const polylineWorld = [];
      const breaks = [];

      for (let i = 0; i < effOffsets.length; i++) {
        const off = effOffsets[i];
        const segCx = cx0 + off * vx;
        const segCy = cy0 + off * vy;
        const sMin = i === 0 ? -Infinity : effBreaks[i - 1];
        const sMax = i === effOffsets.length - 1 ? Infinity : effBreaks[i];
        const dMin = i === 0 ? drawMin : effBreaks[i - 1];
        const dMax = i === effOffsets.length - 1 ? drawMax : effBreaks[i];
        const rawSegIdx = flipped ? (rawOffsets.length - 1 - i) : i;
        segments.push({
          idx: i,
          rawSegIdx,
          sMin,
          sMax,
          drawSMin: dMin,
          drawSMax: dMax,
          sOrigin: 0,
          offset: off,
          rawOffset: rawOffsets[rawSegIdx],
          basis: { cx: segCx, cy: segCy, tx, ty, nx, ny, vx, vy, rad }
        });
        polylineWorld.push({ x: segCx + dMin * tx, y: segCy + dMin * ty, segIdx: i, rawSegIdx });
        polylineWorld.push({ x: segCx + dMax * tx, y: segCy + dMax * ty, segIdx: i, rawSegIdx });
      }

      for (let k = 0; k < effBreaks.length; k++) {
        const delta = effOffsets[k + 1] - effOffsets[k];
        const rawBreakIdx = flipped ? (rawBreaks.length - 1 - k) : k;
        breaks.push({
          s: effBreaks[k],
          kind: 'jog',
          rawBreakIdx,
          offsetDelta: delta,
          p1: polylineWorld[k * 2 + 1],
          p2: polylineWorld[(k + 1) * 2],
          label: `Jog ${(delta >= 0 ? '+' : '')}${delta.toFixed(1)}m`
        });
      }

      return {
        kind: 'offset',
        segments,
        breaks,
        polylineWorld,
        baseBasis: { cx: cx0, cy: cy0, tx, ty, nx, ny, vx, vy, rad, tx0, ty0, vx0, vy0 },
        totalDrawLen: Math.max(80, drawMax - drawMin)
      };
    }

    // Default: Straight section plane
    const deg = deg0 + (flipped ? 180 : 0);
    const rad = deg * Math.PI / 180;
    const tx = Math.cos(rad), ty = Math.sin(rad);
    const nx = ty, ny = -tx;
    const vx = -nx, vy = -ny;
    const cx = plane.cx || 0, cy = plane.cy || 0;
    const segBasis = { cx, cy, tx, ty, nx, ny, vx, vy, rad };
    const polylineWorld = [
      { x: cx - 65 * tx, y: cy - 65 * ty },
      { x: cx + 65 * tx, y: cy + 65 * ty }
    ];
    return {
      kind: 'straight',
      segments: [{ idx: 0, sMin: -Infinity, sMax: Infinity, drawSMin: -65, drawSMax: 65, sOrigin: 0, offset: 0, basis: segBasis }],
      breaks: [],
      polylineWorld,
      baseBasis: segBasis,
      totalDrawLen: 130
    };
  }

  function getPlaneBasis(plane) {
    const info = getPlaneSegments(plane);
    const b = info.baseBasis;
    return {
      cx: b.cx,
      cy: b.cy,
      tx: b.tx, ty: b.ty,
      nx: b.nx, ny: b.ny,
      vx: b.vx, vy: b.vy,
      rad: b.rad,
      tx0: b.tx0 !== undefined ? b.tx0 : b.tx,
      ty0: b.ty0 !== undefined ? b.ty0 : b.ty,
      vx0: b.vx0 !== undefined ? b.vx0 : b.vx,
      vy0: b.vy0 !== undefined ? b.vy0 : b.vy,
      kind: info.kind,
      segments: info.segments,
      breaks: info.breaks,
      polylineWorld: info.polylineWorld,
      totalDrawLen: info.totalDrawLen
    };
  }

  function worldToPlane(x, y, basis) {
    if (basis && Array.isArray(basis.segments) && basis.segments.length > 1) {
      let bestIn = null;
      let bestAny = null;
      for (const seg of basis.segments) {
        const sb = seg.basis;
        const dx = x - sb.cx;
        const dy = y - sb.cy;
        const sLoc = dx * sb.tx + dy * sb.ty;
        const s = sLoc + seg.sOrigin;
        const depth = dx * sb.vx + dy * sb.vy;
        const absD = Math.abs(depth);
        if (s >= seg.sMin - 1e-4 && s <= seg.sMax + 1e-4) {
          if (!bestIn || absD < bestIn.absD) bestIn = { s, depth, absD };
        } else {
          const clampS = Math.max(seg.sMin, Math.min(seg.sMax, s));
          const dist2 = (s - clampS) * (s - clampS) + depth * depth;
          if (!bestAny || dist2 < bestAny.dist2) bestAny = { s, depth, dist2 };
        }
      }
      if (bestIn) return { s: bestIn.s, depth: bestIn.depth };
      if (bestAny) return { s: bestAny.s, depth: bestAny.depth };
    }
    const dx = x - basis.cx;
    const dy = y - basis.cy;
    const s = dx * basis.tx + dy * basis.ty;
    const depth = dx * basis.vx + dy * basis.vy; // > 0 means kept side behind cut
    return { s, depth };
  }

  function planeToWorld(s, depth, basis) {
    if (basis && Array.isArray(basis.segments) && basis.segments.length > 1) {
      let target = basis.segments[0];
      for (const seg of basis.segments) {
        if (s >= seg.sMin && s <= seg.sMax) {
          target = seg;
          break;
        }
      }
      if (s > basis.segments[basis.segments.length - 1].sMax) {
        target = basis.segments[basis.segments.length - 1];
      }
      const ds = s - target.sOrigin;
      const sb = target.basis;
      return {
        x: sb.cx + ds * sb.tx + depth * sb.vx,
        y: sb.cy + ds * sb.ty + depth * sb.vy
      };
    }
    return {
      x: basis.cx + s * basis.tx + depth * basis.vx,
      y: basis.cy + s * basis.ty + depth * basis.vy
    };
  }

  function sliceTerrainAlongPlane(plane, halfLen = 110, step = 0.25) {
    const basis = getPlaneBasis(plane);
    const breaks = basis.breaks || [];
    const sVals = [];
    for (let s = -halfLen; s <= halfLen + 1e-6; s += step) {
      sVals.push(s);
    }
    for (const b of breaks) {
      if (b.s >= -halfLen && b.s <= halfLen) {
        if (b.kind === 'jog') {
          sVals.push(b.s - 0.01, b.s + 0.01);
        } else {
          sVals.push(b.s);
        }
      }
    }
    sVals.sort((a, b) => a - b);
    const pts = [];
    for (let i = 0; i < sVals.length; i++) {
      const s = sVals[i];
      if (pts.length && Math.abs(s - pts[pts.length - 1].s) < 1e-4) continue;
      const wp = planeToWorld(s, 0, basis);
      pts.push({ s, x: wp.x, y: wp.y, z: getGroundZ(wp.x, wp.y) });
    }
    return { basis, pts, breaks };
  }

  function getRoofSpec(vol) {
    const validTypes = ['flat', 'skillion', 'gable', 'hip'];
    const rawType = vol && vol.roofType ? String(vol.roofType).toLowerCase() : 'flat';
    const type = validTypes.includes(rawType) ? rawType : 'flat';
    const rawAng = vol && Number.isFinite(Number(vol.roofAngle)) ? Number(vol.roofAngle) : 22;
    const angle = Math.max(5, Math.min(55, rawAng));
    const rawDir = vol && Number.isFinite(Number(vol.roofDir)) ? Number(vol.roofDir) : 0;
    const dir = ((Math.round(rawDir / 90) * 90) % 360 + 360) % 360;
    const rawOv = vol && Number.isFinite(Number(vol.roofOverhang)) ? Number(vol.roofOverhang) : 0;
    const overhang = Math.max(0, Math.min(2.5, rawOv));
    return { type, angle, dir, overhang };
  }

  function getRoofRiseAtLocal(lx, ly, w, d, roof) {
    if (!roof || roof.type === 'flat') return 0;
    const hw = w * 0.5;
    const hd = d * 0.5;
    const t = Math.tan(roof.angle * Math.PI / 180);
    if (roof.type === 'skillion') {
      if (roof.dir === 0) return (hd - ly) * t;
      if (roof.dir === 180) return (ly + hd) * t;
      if (roof.dir === 90) return (hw - lx) * t;
      return (lx + hw) * t; // 270
    }
    if (roof.type === 'gable') {
      if (roof.dir === 0 || roof.dir === 180) return (hd - Math.abs(ly)) * t;
      return (hw - Math.abs(lx)) * t;
    }
    // hip
    return Math.min(hw - Math.abs(lx), hd - Math.abs(ly)) * t;
  }

  function getRoofApexRise(dims, roof) {
    if (!roof || roof.type === 'flat') return 0;
    const t = Math.tan(roof.angle * Math.PI / 180);
    if (roof.type === 'skillion') {
      return ((roof.dir === 0 || roof.dir === 180) ? dims.d : dims.w) * t;
    }
    if (roof.type === 'gable') {
      return ((roof.dir === 0 || roof.dir === 180) ? dims.d * 0.5 : dims.w * 0.5) * t;
    }
    return Math.min(dims.w, dims.d) * 0.5 * t;
  }

  function intersectExpandedRectWithPlane(vol, wExt, dExt, basis) {
    const hw = wExt * 0.5;
    const hd = dExt * 0.5;
    const c = Math.cos(vol.rot || 0);
    const s = Math.sin(vol.rot || 0);
    const local = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]];
    const localPts = local.map(([lx, ly]) => worldToPlane(
      vol.x + lx * c - ly * s,
      vol.y + lx * s + ly * c,
      basis
    ));
    const cutS = [];
    let minDepth = Infinity, maxDepth = -Infinity;
    let minSAll = Infinity, maxSAll = -Infinity;
    for (let i = 0; i < localPts.length; i++) {
      const a = localPts[i];
      const b = localPts[(i + 1) % localPts.length];
      if (a.depth < minDepth) minDepth = a.depth;
      if (a.depth > maxDepth) maxDepth = a.depth;
      if (a.s < minSAll) minSAll = a.s;
      if (a.s > maxSAll) maxSAll = a.s;
      if ((a.depth >= 0 && b.depth <= 0) || (a.depth <= 0 && b.depth >= 0)) {
        const denom = a.depth - b.depth;
        if (Math.abs(denom) < 1e-9) {
          if (Math.abs(a.depth) < 1e-6) cutS.push(a.s, b.s);
        } else {
          const t = a.depth / denom;
          if (t >= -1e-6 && t <= 1 + 1e-6) cutS.push(a.s + t * (b.s - a.s));
        }
      }
    }
    const isCut = cutS.length >= 2 && (Math.max(...cutS) - Math.min(...cutS)) > 0.05;
    return { cutS, isCut, minDepth, maxDepth, minSAll, maxSAll };
  }

  function buildProjectedRoofSilhouette(vol, dims, roof, zEave, basis, expandOv) {
    const hw = dims.w * 0.5 + expandOv;
    const hd = dims.d * 0.5 + expandOv;
    const hwRef = dims.w * 0.5;
    const hdRef = dims.d * 0.5;
    const c = Math.cos(vol.rot || 0);
    const sRot = Math.sin(vol.rot || 0);
    const toSZ = (lx, ly) => {
      const wx = vol.x + lx * c - ly * sRot;
      const wy = vol.y + lx * sRot + ly * c;
      const lp = worldToPlane(wx, wy, basis);
      const z = zEave + getRoofRiseAtLocal(lx, ly, dims.w, dims.d, roof);
      return { s: lp.s, z };
    };

    const edges = [];
    const addPoly = (pts) => {
      for (let i = 0; i < pts.length; i++) {
        edges.push([pts[i], pts[(i + 1) % pts.length]]);
      }
    };

    const p00 = toSZ(-hw, -hd), p10 = toSZ(hw, -hd), p11 = toSZ(hw, hd), p01 = toSZ(-hw, hd);
    if (roof.type === 'flat' || roof.type === 'skillion') {
      addPoly([p00, p10, p11, p01]);
    } else if (roof.type === 'gable') {
      if (roof.dir === 0 || roof.dir === 180) {
        const rL = toSZ(-hw, 0), rR = toSZ(hw, 0);
        edges.push([p00, p10], [p10, rR], [rR, p11], [p11, p01], [p01, rL], [rL, p00], [rL, rR]);
      } else {
        const rB = toSZ(0, -hd), rT = toSZ(0, hd);
        edges.push([p00, rB], [rB, p10], [p10, p11], [p11, rT], [rT, p01], [p01, p00], [rB, rT]);
      }
    } else {
      if (hwRef >= hdRef) {
        const rx = Math.max(0, hwRef - hdRef);
        const rL = toSZ(-rx, 0), rR = toSZ(rx, 0);
        edges.push([p00, p10], [p10, p11], [p11, p01], [p01, p00], [p00, rL], [p01, rL], [p10, rR], [p11, rR], [rL, rR]);
      } else {
        const ry = Math.max(0, hdRef - hwRef);
        const rB = toSZ(0, -ry), rT = toSZ(0, ry);
        edges.push([p00, p10], [p10, p11], [p11, p01], [p01, p00], [p00, rB], [p10, rB], [p01, rT], [p11, rT], [rB, rT]);
      }
    }

    // Collect upper envelope breakpoints (all vertices + pairwise edge intersections)
    const candS = [];
    for (const [a, b] of edges) candS.push(a.s, b.s);
    for (let i = 0; i < edges.length; i++) {
      const [a, b] = edges[i];
      for (let j = i + 1; j < edges.length; j++) {
        const [cPt, dPt] = edges[j];
        const aMin = Math.min(a.s, b.s), aMax = Math.max(a.s, b.s);
        const cMin = Math.min(cPt.s, dPt.s), cMax = Math.max(cPt.s, dPt.s);
        if (aMax < cMin || cMax < aMin) continue;
        const dx1 = b.s - a.s, dz1 = b.z - a.z;
        const dx2 = dPt.s - cPt.s, dz2 = dPt.z - cPt.z;
        const den = dx1 * dz2 - dz1 * dx2;
        if (Math.abs(den) < 1e-8) continue;
        const t = ((cPt.s - a.s) * dz2 - (cPt.z - a.z) * dx2) / den;
        const u = ((cPt.s - a.s) * dz1 - (cPt.z - a.z) * dx1) / den;
        if (t > 1e-5 && t < 1 - 1e-5 && u > 1e-5 && u < 1 - 1e-5) {
          candS.push(a.s + t * dx1);
        }
      }
    }
    candS.sort((a, b) => a - b);
    const uniqS = [];
    for (const sv of candS) {
      if (!uniqS.length || sv - uniqS[uniqS.length - 1] > 1e-4) uniqS.push(sv);
    }

    return uniqS.map(sv => {
      let maxZ = zEave;
      for (const [a, b] of edges) {
        const lo = Math.min(a.s, b.s) - 1e-5, hi = Math.max(a.s, b.s) + 1e-5;
        if (sv >= lo && sv <= hi) {
          const span = b.s - a.s;
          const zv = Math.abs(span) < 1e-6 ? Math.max(a.z, b.z) : (a.z + ((sv - a.s) / span) * (b.z - a.z));
          if (zv > maxZ) maxZ = zv;
        }
      }
      return { s: sv, z: maxZ };
    });
  }

  function _sliceVolumeOnSegment(vol, seg, useGross, projDepth = 18) {
    const basis = seg.basis;
    const sOrigin = seg.sOrigin || 0;
    const locMin = seg.sMin === -Infinity ? -Infinity : (seg.sMin - sOrigin);
    const locMax = seg.sMax === Infinity ? Infinity : (seg.sMax - sOrigin);

    const dims = getEffectiveDims(vol, useGross);
    const roof = getRoofSpec(vol);
    const apexRise = getRoofApexRise(dims, roof);
    const wallCut = intersectExpandedRectWithPlane(vol, dims.w, dims.d, basis);

    let isCut = false;
    let cMin = 0, cMax = 0;
    if (wallCut.isCut) {
      const rawMin = Math.min(...wallCut.cutS);
      const rawMax = Math.max(...wallCut.cutS);
      cMin = Math.max(rawMin, locMin);
      cMax = Math.min(rawMax, locMax);
      if (cMax - cMin > 0.08) isCut = true;
    }

    const projMinLoc = Math.max(wallCut.minSAll, locMin);
    const projMaxLoc = Math.min(wallCut.maxSAll, locMax);
    const isProjected = !isCut && wallCut.maxDepth > 0 && wallCut.minDepth <= projDepth && (projMaxLoc - projMinLoc) > 0.25;

    if (!isCut && !isProjected) {
      return null;
    }

    const earth = computeEarthwork(vol, useGross, 16);
    const zBase = vol.zBase;
    const zTop = vol.zBase + dims.totalHeight;

    if (!isCut) {
      const rawWallRoofPts = buildProjectedRoofSilhouette(vol, dims, roof, zTop, basis, 0)
        .filter(p => p.s >= locMin - 0.5 && p.s <= locMax + 0.5)
        .map(p => ({ s: Math.max(locMin, Math.min(locMax, p.s)) + sOrigin, z: p.z }));
      const wallRoofPts = rawWallRoofPts.length >= 2
        ? rawWallRoofPts
        : [{ s: projMinLoc + sOrigin, z: zTop }, { s: projMaxLoc + sOrigin, z: zTop }];
      const rawCapPts = roof.overhang > 0.01
        ? buildProjectedRoofSilhouette(vol, dims, roof, zTop, basis, roof.overhang)
          .filter(p => p.s >= locMin - 0.5 && p.s <= locMax + 0.5)
          .map(p => ({ s: Math.max(locMin, Math.min(locMax, p.s)) + sOrigin, z: p.z }))
        : wallRoofPts;
      const roofCapPts = rawCapPts.length >= 2 ? rawCapPts : wallRoofPts;
      const zPeak = Math.max(zTop + apexRise, ...wallRoofPts.map(p => p.z));
      const sMinOut = projMinLoc + sOrigin;
      const sMaxOut = projMaxLoc + sOrigin;
      const sMid = (sMinOut + sMaxOut) * 0.5;
      const midPt = wallRoofPts.reduce((best, pt) => Math.abs(pt.s - sMid) < Math.abs(best.s - sMid) ? pt : best, wallRoofPts[0]);
      return {
        vol,
        roof,
        kind: 'projected',
        segIdx: seg.idx,
        sMin: sMinOut,
        sMax: sMaxOut,
        sRoofMin: roofCapPts[0].s,
        sRoofMax: roofCapPts[roofCapPts.length - 1].s,
        zBase,
        zTop,
        zPeak,
        zRoofMid: midPt ? midPt.z : zTop,
        wallRoofPts,
        roofCapPts,
        dims,
        earth,
        distBehind: Math.max(0, wallCut.minDepth),
        cutPolys: [],
        fillPolys: []
      };
    }

    const sMin = cMin + sOrigin;
    const sMax = cMax + sOrigin;

    // Cut roof cap span including overhang, clipped to active segment
    let cRoofMin = cMin, cRoofMax = cMax;
    if (roof.overhang > 0.01) {
      const capCut = intersectExpandedRectWithPlane(vol, dims.w + 2 * roof.overhang, dims.d + 2 * roof.overhang, basis);
      if (capCut.isCut) {
        cRoofMin = Math.max(Math.min(...capCut.cutS), locMin);
        cRoofMax = Math.min(Math.max(...capCut.cutS), locMax);
      }
    }
    const sRoofMin = cRoofMin + sOrigin;
    const sRoofMax = cRoofMax + sOrigin;

    // Parametric local coords along the cut line (depth === 0)
    const c = Math.cos(vol.rot || 0);
    const sR = Math.sin(vol.rot || 0);
    const dx0 = basis.cx - vol.x, dy0 = basis.cy - vol.y;
    const lx0 = dx0 * c + dy0 * sR;
    const ly0 = -dx0 * sR + dy0 * c;
    const dlx = basis.tx * c + basis.ty * sR;
    const dly = -basis.tx * sR + basis.ty * c;
    const hw = dims.w * 0.5, hd = dims.d * 0.5;

    const creaseBreaks = [];
    const addSolve = (a, b) => {
      if (Math.abs(a) > 1e-8) creaseBreaks.push(-b / a);
    };
    if (roof.type === 'gable') {
      if (roof.dir === 0 || roof.dir === 180) addSolve(dly, ly0);
      else addSolve(dlx, lx0);
    } else if (roof.type === 'hip') {
      const k = hw - hd;
      addSolve(dlx - dly, lx0 - ly0 - k);
      addSolve(dlx + dly, lx0 + ly0 - k);
      addSolve(dlx + dly, lx0 + ly0 + k);
      addSolve(dlx - dly, lx0 - ly0 + k);
    }

    const sampleSpan = (aS, bS) => {
      const ptsS = [aS, bS];
      for (const sb of creaseBreaks) {
        if (sb > aS + 1e-4 && sb < bS - 1e-4) ptsS.push(sb);
      }
      ptsS.sort((a, b) => a - b);
      const out = [];
      for (const sv of ptsS) {
        if (!out.length || sv - out[out.length - 1].s > 1e-4) {
          const z = zTop + getRoofRiseAtLocal(lx0 + sv * dlx, ly0 + sv * dly, dims.w, dims.d, roof);
          out.push({ s: sv + sOrigin, z });
        }
      }
      return out;
    };

    const wallRoofPts = sampleSpan(cMin, cMax);
    const roofCapPts = roof.overhang > 0.01 ? sampleSpan(cRoofMin, cRoofMax) : wallRoofPts;
    const cMid = (cMin + cMax) * 0.5;
    const zRoofMid = zTop + getRoofRiseAtLocal(lx0 + cMid * dlx, ly0 + cMid * dly, dims.w, dims.d, roof);
    const zPeak = Math.max(zTop, ...wallRoofPts.map(p => p.z));

    const segLen = cMax - cMin;
    const steps = Math.max(8, Math.min(80, Math.ceil(segLen / 0.15)));
    const samples = [];
    for (let i = 0; i <= steps; i++) {
      const ds = cMin + segLen * (i / steps);
      const wx = basis.cx + ds * basis.tx;
      const wy = basis.cy + ds * basis.ty;
      samples.push({ s: ds + sOrigin, gz: getGroundZ(wx, wy), mask: getEarthworkMaskAt(wx, wy, vol) });
    }

    // Build exact 2D polygons where terrain > zBase (Cut) and terrain < zBase (Fill), respecting overlap/post/slab masks
    const cutPolys = extractVerticalDiffPolys(samples, zBase, +1);
    const fillPolys = extractVerticalDiffPolys(samples, zBase, -1);

    return {
      vol,
      roof,
      kind: 'cut',
      segIdx: seg.idx,
      sMin,
      sMax,
      sRoofMin,
      sRoofMax,
      zBase,
      zTop,
      zPeak,
      zRoofMid,
      wallRoofPts,
      roofCapPts,
      dims,
      earth,
      distBehind: 0,
      cutPolys,
      fillPolys
    };
  }

  function sliceVolumeWithPlaneSegments(vol, plane, useGross, projDepth = 18) {
    const info = getPlaneSegments(plane);
    const out = [];
    for (const seg of info.segments) {
      const sl = _sliceVolumeOnSegment(vol, seg, useGross, projDepth);
      if (sl) out.push(sl);
    }
    return out;
  }

  function sliceVolumeWithPlane(vol, plane, useGross, projDepth = 18) {
    const arr = sliceVolumeWithPlaneSegments(vol, plane, useGross, projDepth);
    return arr[0] || null;
  }

  function extractVerticalDiffPolys(samples, zBase, sign) {
    // sign = +1 for gz > zBase (Cut), sign = -1 for gz < zBase (Fill)
    const polys = [];
    let current = null;

    const isMasked = (pt) => {
      if (!pt || !pt.mask) return false;
      if (pt.mask === 2) return true;
      return sign === -1 && pt.mask === 1;
    };

    for (let i = 0; i < samples.length; i++) {
      const a = samples[i];
      const maskedA = isMasked(a);
      const da = maskedA ? -1 : (a.gz - zBase) * sign;

      if (da > 1e-4) {
        if (!current) {
          current = [];
          if (i > 0 && !isMasked(samples[i - 1])) {
            const prev = samples[i - 1];
            const dp = (prev.gz - zBase) * sign;
            const denom = Math.abs(dp) + da;
            const sZero = denom > 1e-9 ? prev.s + (a.s - prev.s) * (Math.abs(dp) / denom) : a.s;
            current.push({ s: sZero, z: zBase });
          } else {
            current.push({ s: a.s, z: zBase });
          }
        }
        current.push({ s: a.s, z: a.gz });
      } else if (current) {
        const prev = samples[i - 1];
        if (maskedA) {
          current.push({ s: prev.s, z: zBase });
        } else {
          const dp = (prev.gz - zBase) * sign;
          const denom = dp + Math.abs(da);
          const sZero = denom > 1e-9 ? prev.s + (a.s - prev.s) * (dp / denom) : a.s;
          current.push({ s: sZero, z: zBase });
        }
        if (current.length >= 3) polys.push(current);
        current = null;
      }
    }

    if (current) {
      const last = samples[samples.length - 1];
      current.push({ s: last.s, z: zBase });
      if (current.length >= 3) polys.push(current);
    }

    return polys;
  }

  function sliceContextBuildingSegments(bldg, plane, projDepth = 20) {
    if (!bldg.fp || bldg.fp.length < 3) return [];
    const info = getPlaneSegments(plane);
    const out = [];
    for (const seg of info.segments) {
      const basis = seg.basis;
      const sOrigin = seg.sOrigin || 0;
      let minS = Infinity, maxS = -Infinity, minD = Infinity, maxD = -Infinity;
      for (const pt of bldg.fp) {
        const dx = pt[0] - basis.cx, dy = pt[1] - basis.cy;
        const s = dx * basis.tx + dy * basis.ty + sOrigin;
        const depth = dx * basis.vx + dy * basis.vy;
        if (s < minS) minS = s;
        if (s > maxS) maxS = s;
        if (depth < minD) minD = depth;
        if (depth > maxD) maxD = depth;
      }
      if (maxD < 0 || minD > projDepth) continue;
      const cMin = Math.max(minS, seg.sMin);
      const cMax = Math.min(maxS, seg.sMax);
      if (cMax - cMin < 0.2) continue;
      const isCut = minD <= 0 && maxD >= 0;
      out.push({
        sMin: cMin,
        sMax: cMax,
        minZ: bldg.minZ,
        maxZ: bldg.maxZ,
        isCut
      });
    }
    return out;
  }

  function sliceContextBuilding(bldg, plane, projDepth = 20) {
    const arr = sliceContextBuildingSegments(bldg, plane, projDepth);
    return arr[0] || null;
  }

  function getGeneratedContours(interval = 2) {
    if (_contourCache[interval]) return _contourCache[interval];
    const site = getSite();
    if (!site || !site.heightfield) return [];
    const zArr = getGradedHeightfieldZ();
    if (!zArr) return [];
    const hf = site.heightfield;
    const zMin = Math.ceil(site.meta.zMin / interval) * interval;
    const zMax = Math.floor(site.meta.zMax / interval) * interval;
    const segs = [];

    for (let level = zMin; level <= zMax + 1e-6; level += interval) {
      const lines = [];
      for (let iy = 0; iy < hf.ny - 1; iy++) {
        const y0 = hf.minY + iy * hf.cellSize;
        const y1 = y0 + hf.cellSize;
        const r0 = iy * hf.nx;
        const r1 = (iy + 1) * hf.nx;
        for (let ix = 0; ix < hf.nx - 1; ix++) {
          const x0 = hf.minX + ix * hf.cellSize;
          const x1 = x0 + hf.cellSize;
          const z0 = zArr[r0 + ix];
          const z1 = zArr[r0 + ix + 1];
          const z2 = zArr[r1 + ix + 1];
          const z3 = zArr[r1 + ix];
          const mask = (z0 >= level ? 1 : 0) | (z1 >= level ? 2 : 0) | (z2 >= level ? 4 : 0) | (z3 >= level ? 8 : 0);
          if (mask === 0 || mask === 15) continue;

          const edgePt = (e) => {
            if (e === 0) {
              const t = (level - z0) / ((z1 - z0) || 1e-9);
              return [x0 + t * (x1 - x0), y0];
            } else if (e === 1) {
              const t = (level - z1) / ((z2 - z1) || 1e-9);
              return [x1, y0 + t * (y1 - y0)];
            } else if (e === 2) {
              const t = (level - z3) / ((z2 - z3) || 1e-9);
              return [x0 + t * (x1 - x0), y1];
            } else {
              const t = (level - z0) / ((z3 - z0) || 1e-9);
              return [x0, y0 + t * (y1 - y0)];
            }
          };

          const table = {
            1: [[3, 0]], 2: [[0, 1]], 3: [[3, 1]], 4: [[1, 2]],
            5: [[3, 0], [1, 2]], 6: [[0, 2]], 7: [[3, 2]], 8: [[2, 3]],
            9: [[0, 2]], 10: [[0, 1], [2, 3]], 11: [[1, 2]], 12: [[1, 3]],
            13: [[0, 1]], 14: [[0, 3]]
          };
          const pairs = table[mask];
          if (pairs) {
            for (const [eA, eB] of pairs) {
              lines.push([edgePt(eA), edgePt(eB)]);
            }
          }
        }
      }
      segs.push({ z: Math.round(level * 100) / 100, isMajor: Math.abs(level % 5) < 1e-6, lines });
    }
    _contourCache[interval] = segs;
    return segs;
  }

  function pointInSiteBoundary(x, y) {
    const site = getSite();
    const poly = site && site.siteBoundary;
    if (!poly || poly.length < 3) return false;
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const xi = poly[i][0], yi = poly[i][1];
      const xj = poly[j][0], yj = poly[j][1];
      const intersect = ((yi > y) !== (yj > y)) &&
        (x < ((xj - xi) * (y - yi)) / ((yj - yi) || 1e-12) + xi);
      if (intersect) inside = !inside;
    }
    return inside;
  }

  function isBuildingInsidePlot(b) {
    if (!b) return false;
    if (typeof b._insidePlot === 'boolean') return b._insidePlot;
    const fp = b.fp;
    if (!fp || fp.length === 0) {
      b._insidePlot = false;
      return false;
    }
    let sx = 0, sy = 0;
    let inside = false;
    for (const pt of fp) {
      sx += pt[0];
      sy += pt[1];
      if (pointInSiteBoundary(pt[0], pt[1])) {
        inside = true;
        break;
      }
    }
    if (!inside) {
      inside = pointInSiteBoundary(sx / fp.length, sy / fp.length);
    }
    b._insidePlot = inside;
    return inside;
  }

  window.GROUNDWORK_ENGINE = {
    getGroundZ,
    getPadGroundZ,
    getOriginalGroundZ,
    setTerrainMods,
    setCircCutouts,
    setSceneVolumes,
    setSlabs,
    getActiveSlabs,
    getSupportSurfaceZ,
    getEarthworkMaskAt,
    getEarthworkContextVersion,
    getTerrainVersion,
    getPadHeightfieldZ,
    getActiveCircCutouts,
    getActiveTerrainMods,
    getGradedHeightfieldZ,
    getEffectiveDims,
    getRoofSpec,
    getRoofRiseAtLocal,
    getRoofApexRise,
    getFootprintCorners,
    pointInFootprint,
    pointInPolygon,
    distPointToPolygonEdge,
    distPointToSegment,
    polygonsOverlap,
    pointInSiteBoundary,
    isBuildingInsidePlot,
    minEdgeDistanceRects,
    computeEarthwork,
    computeTerraceLayout,
    evalTerrainModZ,
    getPlaneSegments,
    getPlaneBasis,
    worldToPlane,
    planeToWorld,
    sliceTerrainAlongPlane,
    sliceVolumeWithPlane,
    sliceVolumeWithPlaneSegments,
    sliceContextBuilding,
    sliceContextBuildingSegments,
    getGeneratedContours
  };
})();
