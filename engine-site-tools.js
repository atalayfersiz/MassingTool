/* Site Engineering Tools: Terrain Grading Pads & Retaining Walls, Parametric Ramps & Stairs,
   CAD Window/Crossing Box Selection, and D8 Rainwater Flow & Collection Analysis */
(function () {
  function eng() {
    return window.GROUNDWORK_ENGINE;
  }

  /* ============================================================
     1. CAD Window (L->R) & Crossing (R->L) Box Selection Helpers
     ============================================================ */
  function _ptXY(pt) {
    return Array.isArray(pt) ? { x: pt[0], y: pt[1] } : { x: pt.x, y: pt.y };
  }

  function rectContainsAllPoints(pts, minX, maxX, minY, maxY) {
    if (!pts || pts.length === 0) return false;
    for (const raw of pts) {
      const p = _ptXY(raw);
      if (p.x < minX || p.x > maxX || p.y < minY || p.y > maxY) return false;
    }
    return true;
  }

  function rectIntersectsSegment(ax, ay, bx, by, minX, maxX, minY, maxY) {
    let t0 = 0;
    let t1 = 1;
    const dx = bx - ax;
    const dy = by - ay;
    const clip = (p, q) => {
      if (Math.abs(p) < 1e-9) return q >= 0;
      const r = q / p;
      if (p < 0) {
        if (r > t1) return false;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return false;
        if (r < t1) t1 = r;
      }
      return true;
    };
    return (
      clip(-dx, ax - minX) &&
      clip(dx, maxX - ax) &&
      clip(-dy, ay - minY) &&
      clip(dy, maxY - ay) &&
      t0 <= t1
    );
  }

  function rectIntersectsPolygon(pts, minX, maxX, minY, maxY) {
    if (!pts || pts.length === 0) return false;
    const norm = pts.map(_ptXY);
    for (const p of norm) {
      if (p.x >= minX && p.x <= maxX && p.y >= minY && p.y <= maxY) return true;
    }
    const e = eng();
    const boxCorners = [
      [minX, minY],
      [maxX, minY],
      [maxX, maxY],
      [minX, maxY]
    ];
    for (const [bx, by] of boxCorners) {
      if (e.pointInPolygon(bx, by, norm)) return true;
    }
    for (let i = 0; i < norm.length; i++) {
      const a = norm[i];
      const b = norm[(i + 1) % norm.length];
      if (rectIntersectsSegment(a.x, a.y, b.x, b.y, minX, maxX, minY, maxY)) return true;
    }
    return false;
  }

  /* ============================================================
     2. Terrain Grading Pads (Flatten / Lift / Dig) & Retaining Walls
     ============================================================ */
  function getPolygonStats(pts) {
    if (!pts || pts.length < 3) {
      return {
        padArea: 0,
        cx: 0,
        cy: 0,
        minX: 0,
        maxX: 0,
        minY: 0,
        maxY: 0,
        wallLength: 0,
        avgOrigZ: 1975,
        minOrigZ: 1975,
        maxOrigZ: 1975
      };
    }
    const norm = pts.map(_ptXY);
    let signed2 = 0;
    let cxAcc = 0;
    let cyAcc = 0;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    let perim = 0;
    for (let i = 0; i < norm.length; i++) {
      const a = norm[i];
      const b = norm[(i + 1) % norm.length];
      const cr = a.x * b.y - b.x * a.y;
      signed2 += cr;
      cxAcc += (a.x + b.x) * cr;
      cyAcc += (a.y + b.y) * cr;
      if (a.x < minX) minX = a.x;
      if (a.x > maxX) maxX = a.x;
      if (a.y < minY) minY = a.y;
      if (a.y > maxY) maxY = a.y;
      perim += Math.hypot(b.x - a.x, b.y - a.y);
    }
    const area = Math.abs(signed2) * 0.5;
    let cx = 0;
    let cy = 0;
    if (Math.abs(signed2) > 1e-5) {
      cx = cxAcc / (3 * signed2);
      cy = cyAcc / (3 * signed2);
    } else {
      cx = (minX + maxX) * 0.5;
      cy = (minY + maxY) * 0.5;
    }

    const e = eng();
    const spanX = Math.max(0.5, maxX - minX);
    const spanY = Math.max(0.5, maxY - minY);
    const step = Math.max(0.5, Math.min(2.0, Math.max(spanX, spanY) / 14));
    let sumZ = 0, cnt = 0, minZ = Infinity, maxZ = -Infinity;
    for (let y = minY + step * 0.5; y <= maxY; y += step) {
      for (let x = minX + step * 0.5; x <= maxX; x += step) {
        if (!e.pointInPolygon(x, y, norm)) continue;
        const gz = e.getOriginalGroundZ(x, y);
        sumZ += gz;
        if (gz < minZ) minZ = gz;
        if (gz > maxZ) maxZ = gz;
        cnt++;
      }
    }
    if (cnt === 0) {
      const gz = e.getOriginalGroundZ(cx, cy);
      sumZ = gz; minZ = gz; maxZ = gz; cnt = 1;
    }
    return {
      padArea: area,
      cx,
      cy,
      minX,
      maxX,
      minY,
      maxY,
      wallLength: perim,
      avgOrigZ: sumZ / cnt,
      minOrigZ: minZ,
      maxOrigZ: maxZ
    };
  }

  function _normDeg180(deg) {
    let d = Number(deg) || 0;
    while (d > 180) d -= 360;
    while (d < -180) d += 360;
    return Math.round(d * 100) / 100;
  }

  const _modEwCache = new Map();

  function _cleanWallAlign(val) {
    return (val === 'inward' || val === 'outward') ? val : 'center';
  }

  function normalizeTerrainMod(raw) {
    const pts = Array.isArray(raw && raw.pts) ? raw.pts.map(p => ({ x: Number(_ptXY(p).x) || 0, y: Number(_ptXY(p).y) || 0 })) : [];
    const stats = getPolygonStats(pts);
    const mode = raw && ['terrace', 'offset', 'flatten'].includes(raw.mode) ? raw.mode : 'flatten';
    const targetZ = raw && Number.isFinite(Number(raw.targetZ)) ? Number(raw.targetZ) : Math.round(stats.avgOrigZ * 100) / 100;
    const deltaZ = raw && Number.isFinite(Number(raw.deltaZ)) ? Number(raw.deltaZ) : 0;
    let rotDeg = 0;
    if (raw && Number.isFinite(Number(raw.rotDeg))) {
      rotDeg = _normDeg180(Number(raw.rotDeg));
    } else if ((!raw || raw.shape !== 'poly') && pts.length === 4) {
      rotDeg = _normDeg180(Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x) * 180 / Math.PI);
    }
    const isTerrace = mode === 'terrace';
    const retainingWalls = isTerrace
      ? false
      : (raw && raw.retainingWalls !== undefined ? !!raw.retainingWalls : false);
    const defaultBatter = isTerrace ? 1.8 : (retainingWalls ? 0 : 2.4);
    return {
      id: (raw && raw.id) || ('pad-' + Date.now() + '-' + Math.random().toString(36).slice(2, 5)),
      name: (raw && raw.name) || (isTerrace ? 'Stepped Terrace' : 'Terrain Pad'),
      shape: raw && raw.shape === 'poly' ? 'poly' : 'rect',
      pts,
      rotDeg,
      mode,
      targetZ,
      deltaZ,
      retainingWalls,
      wallAlign: _cleanWallAlign(raw && raw.wallAlign),
      wallThickness: raw && Number.isFinite(Number(raw.wallThickness)) ? Math.max(0.15, Math.min(1.5, Number(raw.wallThickness))) : 0.35,
      parapetHeight: (raw && raw.parapetHeight !== undefined && raw.parapetHeight !== '' && Number.isFinite(Number(raw.parapetHeight))) ? Math.max(0, Math.min(2.5, Number(raw.parapetHeight))) : 0.25,
      batterSlope: (raw && raw.batterSlope !== undefined && raw.batterSlope !== '' && Number.isFinite(Number(raw.batterSlope))) ? Math.max(0, Math.min(12, Number(raw.batterSlope))) : defaultBatter,
      planted: isTerrace ? (raw && raw.planted !== undefined ? !!raw.planted : true) : !!(raw && raw.planted),
      plantStyle: (raw && ['terrace', 'meadow', 'orchard'].includes(raw.plantStyle)) ? raw.plantStyle : 'terrace',
      terraceMode: (raw && raw.terraceMode === 'count') ? 'count' : 'auto-riser',
      stepCount: (raw && Number.isFinite(Number(raw.stepCount))) ? Math.max(2, Math.min(16, Math.round(Number(raw.stepCount)))) : 5,
      maxRiserH: (raw && Number.isFinite(Number(raw.maxRiserH))) ? Math.max(0.3, Math.min(2.0, Number(raw.maxRiserH))) : 0.85,
      stepDir: (raw && ['auto', 'contour', 'along-w', 'along-d'].includes(raw.stepDir)) ? raw.stepDir : 'auto',
      riserStyle: (raw && raw.riserStyle === 'stone') ? 'stone' : 'vegetated',
      zOffset: (raw && Number.isFinite(Number(raw.zOffset))) ? Math.max(-6, Math.min(6, Number(raw.zOffset))) : 0,
      programRef: (raw && raw.programRef) ? String(raw.programRef) : null,
      groupId: (raw && raw.groupId) ? String(raw.groupId) : null
    };
  }

  function _cleanAndCCWPoly(pts) {
    const cleaned = [];
    for (const raw of (pts || [])) {
      const p = { x: Number(_ptXY(raw).x) || 0, y: Number(_ptXY(raw).y) || 0 };
      if (!cleaned.length || Math.hypot(p.x - cleaned[cleaned.length - 1].x, p.y - cleaned[cleaned.length - 1].y) >= 0.05) {
        cleaned.push(p);
      }
    }
    if (cleaned.length >= 2 && Math.hypot(cleaned[0].x - cleaned[cleaned.length - 1].x, cleaned[0].y - cleaned[cleaned.length - 1].y) < 0.05) {
      cleaned.pop();
    }
    if (cleaned.length < 3) return cleaned;
    let signed2 = 0;
    for (let i = 0; i < cleaned.length; i++) {
      const a = cleaned[i];
      const b = cleaned[(i + 1) % cleaned.length];
      signed2 += a.x * b.y - b.x * a.y;
    }
    return signed2 < 0 ? cleaned.slice().reverse() : cleaned;
  }

  function getTerrainModOBB(mod) {
    const pts = (mod && mod.pts) || [];
    if (pts.length < 3) {
      return { cx: 0, cy: 0, w: 1, d: 1, rot: 0, corners: [], edges: [] };
    }
    let signed2 = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i], b = pts[(i + 1) % pts.length];
      signed2 += a.x * b.y - b.x * a.y;
    }
    const ccwSign = signed2 >= 0 ? 1 : -1;
    const edges = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      if (len < 1e-6) continue;
      const tx = (b.x - a.x) / len;
      const ty = (b.y - a.y) / len;
      // Outward normal in world XY
      const nx = ccwSign > 0 ? ty : -ty;
      const ny = ccwSign > 0 ? -tx : tx;
      edges.push({ a, b, nx, ny, len, mid: { x: (a.x + b.x) * 0.5, y: (a.y + b.y) * 0.5 } });
    }

    let isRect = false;
    if (pts.length === 4) {
      const p0 = pts[0], p1 = pts[1], p2 = pts[2], p3 = pts[3];
      const v0x = p1.x - p0.x, v0y = p1.y - p0.y;
      const v1x = p2.x - p1.x, v1y = p2.y - p1.y;
      const v2x = p3.x - p2.x, v2y = p3.y - p2.y;
      const l0 = Math.hypot(v0x, v0y), l1 = Math.hypot(v1x, v1y), l2 = Math.hypot(v2x, v2y);
      if (l0 > 0.1 && l1 > 0.1 && l2 > 0.1) {
        const dot01 = Math.abs((v0x * v1x + v0y * v1y) / (l0 * l1));
        const dot12 = Math.abs((v1x * v2x + v1y * v2y) / (l1 * l2));
        if (dot01 < 0.08 && dot12 < 0.08 && Math.abs(l0 - l2) < 0.15) {
          isRect = true;
          const cx = (p0.x + p1.x + p2.x + p3.x) * 0.25;
          const cy = (p0.y + p1.y + p2.y + p3.y) * 0.25;
          const rot = Math.atan2(v0y, v0x);
          const c = Math.cos(rot), s = Math.sin(rot);
          const hw = l0 * 0.5, hd = l1 * 0.5;
          const corners = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([u, v]) => ({
            x: cx + u * c - v * s,
            y: cy + u * s + v * c
          }));
          return { cx, cy, w: l0, d: l1, rot, corners, edges, isRect };
        }
      }
    }

    const rot = ((mod.rotDeg || 0) * Math.PI) / 180;
    const c = Math.cos(rot), s = Math.sin(rot);
    let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
    for (const p of pts) {
      const u = p.x * c + p.y * s;
      const v = -p.x * s + p.y * c;
      if (u < minU) minU = u;
      if (u > maxU) maxU = u;
      if (v < minV) minV = v;
      if (v > maxV) maxV = v;
    }
    const cu = (minU + maxU) * 0.5, cv = (minV + maxV) * 0.5;
    const cx = cu * c - cv * s;
    const cy = cu * s + cv * c;
    const w = Math.max(0.5, maxU - minU);
    const d = Math.max(0.5, maxV - minV);
    const hw = w * 0.5, hd = d * 0.5;
    const corners = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([u, v]) => ({
      x: cx + u * c - v * s,
      y: cy + u * s + v * c
    }));
    return { cx, cy, w, d, rot, corners, edges, isRect };
  }

  function buildMonolithicRetainingWallData(mod) {
    const pts = _cleanAndCCWPoly(mod && mod.pts);
    if (pts.length < 3) return null;
    const e = eng();
    const stats = getPolygonStats(pts);
    const cx = stats.cx;
    const cy = stats.cy;
    const padZ = mod.mode === 'offset' ? (stats.avgOrigZ + (mod.deltaZ || 0)) : mod.targetZ;
    const n = pts.length;
    const thick = Math.max(0.15, mod.wallThickness || 0.35);
    const align = _cleanWallAlign(mod.wallAlign);
    const outOff = align === 'outward' ? thick : (align === 'inward' ? 0 : thick * 0.5);
    const inOff = align === 'outward' ? 0 : (align === 'inward' ? -thick : -thick * 0.5);
    const parapet = Number.isFinite(Number(mod.parapetHeight)) ? Math.max(0, Number(mod.parapetHeight)) : 0.25;

    // Outward unit normals N_i for CCW polygon: right-hand of T_i = (ty, -tx)
    const tangents = [];
    const normals = [];
    const lengths = [];
    for (let i = 0; i < n; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % n];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const len = Math.max(1e-6, Math.hypot(dx, dy));
      const tx = dx / len;
      const ty = dy / len;
      tangents.push({ x: tx, y: ty });
      normals.push({ x: ty, y: -tx });
      lengths.push(len);
    }

    // Exact mitered inner & outer rings for razor-sharp joints with zero gaps
    const innerPts = [];
    const outerPts = [];
    for (let i = 0; i < n; i++) {
      const nPrev = normals[(i - 1 + n) % n];
      const nCurr = normals[i];
      let mx = nPrev.x + nCurr.x;
      let my = nPrev.y + nCurr.y;
      const mLen = Math.hypot(mx, my);
      if (mLen < 1e-6) {
        mx = nCurr.x;
        my = nCurr.y;
      } else {
        mx /= mLen;
        my /= mLen;
      }
      const denom = Math.max(0.35, mx * nCurr.x + my * nCurr.y);
      const scaleOut = outOff / denom;
      const scaleIn = inOff / denom;
      outerPts.push({ x: pts[i].x + mx * scaleOut, y: pts[i].y + my * scaleOut });
      innerPts.push({ x: pts[i].x + mx * scaleIn, y: pts[i].y + my * scaleIn });
    }

    const positions = [];
    const toLocal = (wx, wy, z) => [wx - cx, z - padZ, -(wy - cy)];
    const pushQuad = (a, b, cPt, dPt) => {
      positions.push(
        a[0], a[1], a[2], b[0], b[1], b[2], cPt[0], cPt[1], cPt[2],
        a[0], a[1], a[2], cPt[0], cPt[1], cPt[2], dPt[0], dPt[1], dPt[2]
      );
    };

    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const len = lengths[i];
      const nSeg = Math.max(2, Math.min(36, Math.ceil(len / 0.6)));
      const aC = pts[i], bC = pts[j];
      const aOut = outerPts[i], bOut = outerPts[j];
      const aIn = innerPts[i], bIn = innerPts[j];
      const copingLift = parapet < 0.01 ? 0.018 : 0;

      const zLows = [];
      const zHighs = [];
      for (let k = 0; k <= nSeg; k++) {
        const t = k / nSeg;
        const wx = aC.x + (bC.x - aC.x) * t;
        const wy = aC.y + (bC.y - aC.y) * t;
        const ox = aOut.x + (bOut.x - aOut.x) * t;
        const oy = aOut.y + (bOut.y - aOut.y) * t;
        const ix = aIn.x + (bIn.x - aIn.x) * t;
        const iy = aIn.y + (bIn.y - aIn.y) * t;
        const origC = e.getOriginalGroundZ(wx, wy);
        const origOut = e.getOriginalGroundZ(ox, oy);
        const origIn = e.getOriginalGroundZ(ix, iy);
        const origMin = Math.min(origC, origOut, origIn);
        const origMax = Math.max(origC, origOut, origIn);
        const modZ = mod.mode === 'offset' ? (origC + (mod.deltaZ || 0)) : mod.targetZ;
        zLows.push(Math.min(origMin, modZ) - 0.65);
        zHighs.push(Math.max(origMax, modZ) + parapet + copingLift);
      }

      for (let k = 0; k < nSeg; k++) {
        const t0 = k / nSeg;
        const t1 = (k + 1) / nSeg;
        const ox0 = aOut.x + (bOut.x - aOut.x) * t0;
        const oy0 = aOut.y + (bOut.y - aOut.y) * t0;
        const ox1 = aOut.x + (bOut.x - aOut.x) * t1;
        const oy1 = aOut.y + (bOut.y - aOut.y) * t1;

        const ix0 = aIn.x + (bIn.x - aIn.x) * t0;
        const iy0 = aIn.y + (bIn.y - aIn.y) * t0;
        const ix1 = aIn.x + (bIn.x - aIn.x) * t1;
        const iy1 = aIn.y + (bIn.y - aIn.y) * t1;

        const outA_bot = toLocal(ox0, oy0, zLows[k]);
        const outB_bot = toLocal(ox1, oy1, zLows[k + 1]);
        const outB_top = toLocal(ox1, oy1, zHighs[k + 1]);
        const outA_top = toLocal(ox0, oy0, zHighs[k]);

        const inA_bot = toLocal(ix0, iy0, zLows[k]);
        const inB_bot = toLocal(ix1, iy1, zLows[k + 1]);
        const inB_top = toLocal(ix1, iy1, zHighs[k + 1]);
        const inA_top = toLocal(ix0, iy0, zHighs[k]);

        // Continuous outward-facing right-handed quads across the entire wall ribbon
        pushQuad(outA_bot, outB_bot, outB_top, outA_top); // Outer face
        pushQuad(inB_bot, inA_bot, inA_top, inB_top);     // Inner face
        pushQuad(outA_top, outB_top, inB_top, inA_top);   // Top coping
        pushQuad(inA_bot, inB_bot, outB_bot, outA_bot);   // Bottom footing
      }
    }

    return { positions, innerPts, outerPts, pts, cx, cy, padZ, wallAlign: align };
  }

  function computeTerrainModEarthwork(mod) {
    if (!mod || !mod.pts || mod.pts.length < 3) {
      return { ...getPolygonStats(mod && mod.pts), cutVol: 0, fillVol: 0, netVol: 0, maxCutDepth: 0, maxFillHeight: 0, maxWallHeight: 0, wallArea: 0 };
    }
    const e = eng();
    const ver = e.getTerrainVersion ? e.getTerrainVersion() : 0;
    const ewKey = `${ver}|${mod.mode}|${(Number(mod.targetZ) || 0).toFixed(3)}|${(Number(mod.deltaZ) || 0).toFixed(3)}|${mod.retainingWalls !== false}|${(Number(mod.parapetHeight) || 0).toFixed(3)}|${mod.terraceMode || ''}|${mod.stepCount || 0}|${(Number(mod.maxRiserH) || 0).toFixed(3)}|${mod.stepDir || ''}|${mod.riserStyle || ''}|${(Number(mod.zOffset) || 0).toFixed(3)}|${mod.pts.map(p => (Number(p.x) || 0).toFixed(2) + ',' + (Number(p.y) || 0).toFixed(2)).join(';')}`;
    const cached = _modEwCache.get(ewKey);
    if (cached) return cached;

    const stats = getPolygonStats(mod.pts);
    const span = Math.max(stats.maxX - stats.minX, stats.maxY - stats.minY, 1);
    const step = mod.mode === 'terrace'
      ? Math.max(0.35, Math.min(0.85, span / 26))
      : Math.max(0.45, Math.min(1.2, span / 22));
    const dA = step * step;

    let cutVol = 0;
    let fillVol = 0;
    let maxCutDepth = 0;
    let maxFillHeight = 0;

    for (let y = stats.minY + step * 0.5; y <= stats.maxY; y += step) {
      for (let x = stats.minX + step * 0.5; x <= stats.maxX; x += step) {
        if (!e.pointInPolygon(x, y, mod.pts)) continue;
        const origZ = e.getOriginalGroundZ(x, y);
        const modZ = (e.evalTerrainModZ && mod.mode === 'terrace')
          ? e.evalTerrainModZ(mod, x, y, origZ)
          : (mod.mode === 'offset' ? (origZ + (mod.deltaZ || 0)) : mod.targetZ);
        const diff = origZ - modZ;
        if (diff > 0) {
          cutVol += diff * dA;
          if (diff > maxCutDepth) maxCutDepth = diff;
        } else if (diff < 0) {
          const fh = -diff;
          fillVol += fh * dA;
          if (fh > maxFillHeight) maxFillHeight = fh;
        }
      }
    }

    let maxWallHeight = 0;
    let wallArea = 0;
    let terraceMeta = {};
    if (mod.mode === 'terrace' && e.computeTerraceLayout) {
      const tl = e.computeTerraceLayout(mod);
      if (tl) {
        terraceMeta = {
          stepCount: tl.stepCount,
          avgRiserH: tl.avgRiserH,
          maxRiserH: tl.maxRiserH,
          treadWidth: tl.treadWidth
        };
        if (mod.riserStyle === 'stone') {
          maxWallHeight = tl.maxRiserH || 0;
          for (let i = 0; i < tl.tiers.length - 1; i++) {
            const tCur = tl.tiers[i];
            const tNext = tl.tiers[i + 1];
            if (tCur.edgeA && tCur.edgeB) {
              const eLen = Math.hypot(tCur.edgeB.x - tCur.edgeA.x, tCur.edgeB.y - tCur.edgeA.y);
              wallArea += eLen * Math.abs(tCur.z - tNext.z);
            }
          }
        }
      }
    } else if (mod.retainingWalls !== false) {
      const parapet = mod.parapetHeight || 0;
      for (let i = 0; i < mod.pts.length; i++) {
        const a = mod.pts[i];
        const b = mod.pts[(i + 1) % mod.pts.length];
        const segLen = Math.hypot(b.x - a.x, b.y - a.y);
        if (segLen < 0.05) continue;
        const nSeg = Math.max(1, Math.ceil(segLen / 0.6));
        const ds = segLen / nSeg;
        for (let k = 0; k < nSeg; k++) {
          const t = (k + 0.5) / nSeg;
          const wx = a.x + (b.x - a.x) * t;
          const wy = a.y + (b.y - a.y) * t;
          const origZ = e.getOriginalGroundZ(wx, wy);
          const modZ = mod.mode === 'offset' ? (origZ + (mod.deltaZ || 0)) : mod.targetZ;
          const hStep = Math.abs(modZ - origZ);
          if (hStep > maxWallHeight) maxWallHeight = hStep;
          if (hStep > 0.05 || parapet > 0.01) {
            wallArea += (hStep + parapet) * ds;
          }
        }
      }
    }

    const ewRes = {
      ...stats,
      ...terraceMeta,
      cutVol,
      fillVol,
      netVol: cutVol - fillVol,
      maxCutDepth,
      maxFillHeight,
      maxWallHeight,
      wallArea
    };
    if (_modEwCache.size > 120) _modEwCache.clear();
    _modEwCache.set(ewKey, ewRes);
    return ewRes;
  }

  function _extractDiffPolysFromSamples(samples, sign) {
    const polys = [];
    let cur = null;
    for (let i = 0; i < samples.length; i++) {
      const a = samples[i];
      const da = (a.origZ - a.modZ) * sign;
      if (da > 1e-4) {
        if (!cur) {
          cur = [];
          if (i > 0) {
            const prev = samples[i - 1];
            const dp = (prev.origZ - prev.modZ) * sign;
            const denom = Math.abs(dp) + da;
            const t = denom > 1e-9 ? Math.abs(dp) / denom : 0.5;
            cur.push({ s: prev.s + (a.s - prev.s) * t, z: prev.modZ + (a.modZ - prev.modZ) * t });
          } else {
            cur.push({ s: a.s, z: a.modZ });
          }
        }
        cur.push({ s: a.s, z: a.origZ });
      } else if (cur) {
        const prev = samples[i - 1];
        const dp = (prev.origZ - prev.modZ) * sign;
        const denom = dp + Math.abs(da);
        const t = denom > 1e-9 ? dp / denom : 0.5;
        cur.push({ s: prev.s + (a.s - prev.s) * t, z: prev.modZ + (a.modZ - prev.modZ) * t });
        if (cur.length >= 3) polys.push(cur);
        cur = null;
      }
    }
    if (cur) {
      const last = samples[samples.length - 1];
      cur.push({ s: last.s, z: last.modZ });
      if (cur.length >= 3) polys.push(cur);
    }
    // Close bottom along modZ profile
    return polys.map((topPoly) => {
      const sStart = topPoly[0].s;
      const sEnd = topPoly[topPoly.length - 1].s;
      const extra = [];
      for (let i = samples.length - 1; i >= 0; i--) {
        if (samples[i].s > sStart + 1e-3 && samples[i].s < sEnd - 1e-3) {
          extra.push({ s: samples[i].s, z: samples[i].modZ });
        }
      }
      return topPoly.concat(extra);
    });
  }

  function sliceTerrainModWithPlane(mod, plane) {
    if (!mod || !mod.pts || mod.pts.length < 3 || !plane) return null;
    const e = eng();
    const info = e.getPlaneSegments ? e.getPlaneSegments(plane) : { segments: [{ idx: 0, sMin: -Infinity, sMax: Infinity, sOrigin: 0, basis: e.getPlaneBasis(plane) }] };
    const spans = [];
    const wallStations = [];
    const riserMarks = [];
    const cutPolys = [];
    const fillPolys = [];

    for (const seg of info.segments) {
      const basis = seg.basis;
      const sOrigin = seg.sOrigin || 0;
      const locPts = mod.pts.map(p => {
        const dx = p.x - basis.cx, dy = p.y - basis.cy;
        return { s: dx * basis.tx + dy * basis.ty + sOrigin, depth: dx * basis.vx + dy * basis.vy };
      });
      const hitS = [];
      for (let i = 0; i < locPts.length; i++) {
        const a = locPts[i];
        const b = locPts[(i + 1) % locPts.length];
        if ((a.depth >= 0 && b.depth <= 0) || (a.depth <= 0 && b.depth >= 0)) {
          const denom = a.depth - b.depth;
          if (Math.abs(denom) < 1e-9) {
            if (Math.abs(a.depth) < 1e-6) hitS.push(a.s, b.s);
          } else {
            const t = a.depth / denom;
            if (t >= -1e-6 && t <= 1 + 1e-6) hitS.push(a.s + t * (b.s - a.s));
          }
        }
      }
      if (hitS.length < 2) continue;
      hitS.sort((a, b) => a - b);
      const uniq = [];
      for (const sVal of hitS) {
        if (!uniq.length || sVal - uniq[uniq.length - 1] > 1e-3) uniq.push(sVal);
      }

      for (let i = 0; i < uniq.length - 1; i++) {
        const sA = Math.max(uniq[i], seg.sMin);
        const sB = Math.min(uniq[i + 1], seg.sMax);
        if (sB - sA < 0.08) continue;
        const midDs = (sA + sB) * 0.5 - sOrigin;
        const wpMid = { x: basis.cx + midDs * basis.tx, y: basis.cy + midDs * basis.ty };
        if (!e.pointInPolygon(wpMid.x, wpMid.y, mod.pts)) continue;
        const steps = mod.mode === 'terrace'
          ? Math.max(12, Math.min(120, Math.ceil((sB - sA) / 0.14)))
          : Math.max(4, Math.min(60, Math.ceil((sB - sA) / 0.25)));
        const samples = [];
        for (let k = 0; k <= steps; k++) {
          const sv = sA + (sB - sA) * (k / steps);
          const ds = sv - sOrigin;
          const wp = { x: basis.cx + ds * basis.tx, y: basis.cy + ds * basis.ty };
          const origZ = e.getOriginalGroundZ(wp.x, wp.y);
          const modZ = (e.evalTerrainModZ && mod.mode === 'terrace')
            ? e.evalTerrainModZ(mod, wp.x, wp.y, origZ)
            : (mod.mode === 'offset' ? (origZ + (mod.deltaZ || 0)) : mod.targetZ);
          samples.push({ s: sv, origZ, modZ });
        }
        spans.push({ sMin: sA, sMax: sB, samples });
        cutPolys.push(..._extractDiffPolysFromSamples(samples, +1));
        fillPolys.push(..._extractDiffPolysFromSamples(samples, -1));

        if (mod.mode === 'terrace' && mod.riserStyle === 'stone') {
          for (let k = 1; k < samples.length; k++) {
            const dz = Math.abs(samples[k].modZ - samples[k - 1].modZ);
            if (dz > 0.08) {
              const zLow = Math.min(samples[k].modZ, samples[k - 1].modZ) - 0.15;
              const zHigh = Math.max(samples[k].modZ, samples[k - 1].modZ) + 0.05;
              if (!riserMarks.length || Math.abs(samples[k].s - riserMarks[riserMarks.length - 1].s) > 0.35) {
                riserMarks.push({ s: (samples[k].s + samples[k - 1].s) * 0.5, zLow, zHigh });
              }
            }
          }
        }

        if (mod.mode !== 'terrace' && mod.retainingWalls !== false) {
          const align = _cleanWallAlign(mod.wallAlign);
          const thick = mod.wallThickness || 0.35;
          const outOff = align === 'outward' ? thick : (align === 'inward' ? 0 : thick * 0.5);
          const inOff = align === 'outward' ? 0 : (align === 'inward' ? -thick : -thick * 0.5);
          for (const wsInfo of [{ ws: sA, side: -1 }, { ws: sB, side: 1 }]) {
            const ws = wsInfo.ws;
            const ds = ws - sOrigin;
            const wp = { x: basis.cx + ds * basis.tx, y: basis.cy + ds * basis.ty };
            const origZ = e.getOriginalGroundZ(wp.x, wp.y);
            const modZ = mod.mode === 'offset' ? (origZ + (mod.deltaZ || 0)) : mod.targetZ;
            const zLow = Math.min(origZ, modZ) - 0.35;
            const zHigh = Math.max(origZ, modZ) + (mod.parapetHeight || 0);
            if (zHigh - zLow > 0.2) {
              const sLeft = wsInfo.side < 0 ? (ws - outOff) : (ws + inOff);
              const sRight = wsInfo.side < 0 ? (ws - inOff) : (ws + outOff);
              wallStations.push({ s: ws, sLeft, sRight, zLow, zHigh, thickness: thick, wallAlign: align });
            }
          }
        }
      }
    }
    if (spans.length === 0) return null;
    return { mod, spans, cutPolys, fillPolys, wallStations, riserMarks };
  }

  /* ============================================================
     3. Parametric Ramps & Stairs
     ============================================================ */
  function normalizeCirculation(raw) {
    const kind = raw && raw.kind === 'stair' ? 'stair' : 'ramp';
    const defWidth = kind === 'stair' ? 2.0 : 1.8;
    const defLength = kind === 'stair' ? 6.0 : 12.0;
    return {
      id: (raw && raw.id) || ((kind === 'stair' ? 'stair-' : 'ramp-') + Date.now() + '-' + Math.random().toString(36).slice(2, 5)),
      kind,
      name: (raw && raw.name) || (kind === 'stair' ? 'Exterior Stair' : 'Access Ramp'),
      x: raw && Number.isFinite(Number(raw.x)) ? Number(raw.x) : 0,
      y: raw && Number.isFinite(Number(raw.y)) ? Number(raw.y) : 0,
      length: raw && Number.isFinite(Number(raw.length)) ? Math.max(1.2, Number(raw.length)) : defLength,
      width: raw && Number.isFinite(Number(raw.width)) ? Math.max(0.9, Number(raw.width)) : defWidth,
      rot: raw && Number.isFinite(Number(raw.rot)) ? Number(raw.rot) : 0,
      autoTerrainZ: raw && raw.autoTerrainZ !== undefined ? !!raw.autoTerrainZ : true,
      startLift: raw && Number.isFinite(Number(raw.startLift)) ? Math.max(-10, Math.min(15, Number(raw.startLift))) : 0,
      endLift: raw && Number.isFinite(Number(raw.endLift)) ? Math.max(-10, Math.min(15, Number(raw.endLift))) : 0,
      cutSoil: raw && raw.cutSoil !== undefined ? !!raw.cutSoil : true,
      zStart: raw && Number.isFinite(Number(raw.zStart)) ? Number(raw.zStart) : 1975,
      zEnd: raw && Number.isFinite(Number(raw.zEnd)) ? Number(raw.zEnd) : 1977,
      riserHeight: raw && Number.isFinite(Number(raw.riserHeight)) ? Math.max(0.10, Math.min(0.24, Number(raw.riserHeight))) : 0.165,
      treadDepth: raw && Number.isFinite(Number(raw.treadDepth)) ? Math.max(0.22, Math.min(0.55, Number(raw.treadDepth))) : 0.30,
      landingInterval: raw && Number.isFinite(Number(raw.landingInterval)) ? Math.max(0, Math.round(Number(raw.landingInterval))) : 12,
      landingLength: raw && Number.isFinite(Number(raw.landingLength)) ? Math.max(0.9, Math.min(3.5, Number(raw.landingLength))) : 1.4,
      targetSlopePct: raw && Number.isFinite(Number(raw.targetSlopePct)) ? Math.max(1, Math.min(25, Number(raw.targetSlopePct))) : 8.0,
      maxRunBeforeLanding: raw && Number.isFinite(Number(raw.maxRunBeforeLanding)) ? Math.max(0, Math.min(30, Number(raw.maxRunBeforeLanding))) : 9.0,
      slabThickness: raw && Number.isFinite(Number(raw.slabThickness)) ? Math.max(0.12, Math.min(0.8, Number(raw.slabThickness))) : 0.25,
      railing: raw && raw.railing !== undefined ? !!raw.railing : true,
      sideWalls: raw && raw.sideWalls !== undefined ? !!raw.sideWalls : true,
      groupId: (raw && raw.groupId) ? String(raw.groupId) : null
    };
  }

  function getCirculationCorners(circ) {
    const hl = circ.length * 0.5;
    const hw = circ.width * 0.5;
    const c = Math.cos(circ.rot || 0);
    const s = Math.sin(circ.rot || 0);
    return [[-hl, -hw], [hl, -hw], [hl, hw], [-hl, hw]].map(([u, v]) => ({
      x: circ.x + u * c - v * s,
      y: circ.y + u * s + v * c
    }));
  }

  function pointInCirculation(px, py, circ) {
    const dx = px - circ.x;
    const dy = py - circ.y;
    const c = Math.cos(circ.rot || 0);
    const s = Math.sin(circ.rot || 0);
    const u = dx * c + dy * s;
    const v = -dx * s + dy * c;
    return Math.abs(u) <= circ.length * 0.5 && Math.abs(v) <= circ.width * 0.5;
  }

  function findAdjacentSupportZ(x, y, volumes, useGross, slabs) {
    const e = eng();
    const slabList = Array.isArray(slabs) ? slabs : (e && e.getActiveSlabs ? e.getActiveSlabs() : []);
    let bestZ = null;
    let bestDist = 1.25;
    for (const v of (volumes || [])) {
      const corners = e.getFootprintCorners(v, useGross);
      if (e.pointInPolygon(x, y, corners)) {
        return v.zBase;
      }
      const d = e.distPointToPolygonEdge(x, y, corners);
      if (d < bestDist) {
        bestDist = d;
        bestZ = v.zBase;
      }
    }
    for (const sl of slabList) {
      if (!sl || !sl.pts || sl.pts.length < 3) continue;
      if (e.pointInPolygon(x, y, sl.pts)) {
        return sl.zTop;
      }
      const d = e.distPointToPolygonEdge(x, y, sl.pts);
      if (d < bestDist) {
        bestDist = d;
        bestZ = sl.zTop;
      }
    }
    return bestZ;
  }

  function computeCirculationProfile(circ, volumes, useGross) {
    const e = eng();
    const L = Math.max(1.0, circ.length || 6);
    const c = Math.cos(circ.rot || 0);
    const s = Math.sin(circ.rot || 0);
    const sx = circ.x - L * 0.5 * c;
    const sy = circ.y - L * 0.5 * s;
    const ex = circ.x + L * 0.5 * c;
    const ey = circ.y + L * 0.5 * s;

    const adjS = findAdjacentSupportZ(sx, sy, volumes, useGross);
    const adjE = findAdjacentSupportZ(ex, ey, volumes, useGross);
    const baseStartZ = adjS !== null ? adjS : e.getPadGroundZ(sx, sy);
    const baseEndZ = adjE !== null ? adjE : e.getPadGroundZ(ex, ey);

    let zStart = circ.zStart;
    let zEnd = circ.zEnd;
    if (circ.autoTerrainZ) {
      zStart = Math.round((baseStartZ + (circ.startLift || 0)) * 100) / 100;
      zEnd = Math.round((baseEndZ + (circ.endLift || 0)) * 100) / 100;
    }
    const effectiveStartLift = Math.round((zStart - baseStartZ) * 100) / 100;
    const effectiveEndLift = Math.round((zEnd - baseEndZ) * 100) / 100;

    const dz = zEnd - zStart;
    const absDZ = Math.abs(dz);
    const segments = [];
    const steps = [];
    const thick = circ.slabThickness || 0.25;

    if (circ.kind === 'ramp') {
      const lLen = Math.min(L * 0.25, Math.max(0.9, circ.landingLength || 1.4));
      const maxRun = circ.maxRunBeforeLanding || 0;
      let numLandings = 0;
      if (maxRun > 1.0 && L > maxRun + lLen + 1.0) {
        numLandings = Math.max(1, Math.min(5, Math.floor((L - lLen) / maxRun)));
      }
      const totalLandingLen = numLandings * lLen;
      const effectiveRun = Math.max(0.6, L - totalLandingLen);
      const slopePct = effectiveRun > 0.01 ? (absDZ / effectiveRun) * 100 : 0;
      const ratio = absDZ > 0.01 ? effectiveRun / absDZ : Infinity;
      const numFlights = numLandings + 1;
      const flightLen = effectiveRun / numFlights;
      const flightDZ = dz / numFlights;

      let curU = -L * 0.5;
      let curZ = zStart;
      for (let f = 0; f < numFlights; f++) {
        segments.push({ u0: curU, u1: curU + flightLen, z0: curZ, z1: curZ + flightDZ, isLanding: false });
        curU += flightLen;
        curZ += flightDZ;
        if (f < numLandings) {
          segments.push({ u0: curU, u1: curU + lLen, z0: curZ, z1: curZ, isLanding: true });
          curU += lLen;
        }
      }

      const compliance = slopePct <= 5.05 ? 'Gentle (<=5%)' : (slopePct <= 8.35 ? 'Accessible (<=8.3%)' : (slopePct <= 12.1 ? 'Steep (<=12%)' : 'Too Steep (>12%)'));
      const targetPct = Math.max(1, circ.targetSlopePct || 8.0);
      const reqRun = absDZ > 0.01 ? absDZ / (targetPct / 100) : L;
      const reqLandings = maxRun > 1.0 && reqRun > maxRun ? Math.floor(reqRun / maxRun) : 0;
      const recommendedLength = Math.round((reqRun + reqLandings * lLen) * 10) / 10;

      const surfaceZAtU = (u) => {
        for (const seg of segments) {
          if (u >= seg.u0 - 1e-6 && u <= seg.u1 + 1e-6) {
            const span = seg.u1 - seg.u0;
            const t = span > 1e-6 ? Math.max(0, Math.min(1, (u - seg.u0) / span)) : 0;
            return seg.z0 + (seg.z1 - seg.z0) * t;
          }
        }
        return u <= 0 ? zStart : zEnd;
      };
      const soffitZAtU = (u) => surfaceZAtU(u) - thick;

      return {
        kind: 'ramp',
        zStart,
        zEnd,
        baseStartZ,
        baseEndZ,
        effectiveStartLift,
        effectiveEndLift,
        dz,
        absDZ,
        length: L,
        effectiveRun,
        slopePct,
        ratio,
        numLandings,
        compliance,
        recommendedLength,
        segments,
        steps,
        surfaceZAtU,
        soffitZAtU,
        minZ: Math.min(zStart, zEnd),
        maxZ: Math.max(zStart, zEnd),
        startPt: { x: sx, y: sy },
        endPt: { x: ex, y: ey }
      };
    } else {
      // Stair calculation
      const prefRiser = Math.max(0.10, circ.riserHeight || 0.165);
      const riserCount = Math.max(1, Math.round(absDZ / prefRiser));
      const actualRiser = absDZ / riserCount;
      const interval = circ.landingInterval || 0;
      const numLandings = interval >= 2 && riserCount > interval ? Math.floor((riserCount - 1) / interval) : 0;
      const lLen = numLandings > 0 ? Math.min(L * 0.35 / numLandings, Math.max(0.9, circ.landingLength || 1.4)) : 0;
      const treadRunTotal = Math.max(0.5, L - numLandings * lLen);
      const actualTread = treadRunTotal / riserCount;
      const blondel = 2 * actualRiser + actualTread;
      const blondelOk = blondel >= 0.58 && blondel <= 0.67 && actualRiser <= 0.20;
      const compliance = blondelOk ? 'Comfortable (Blondel OK)' : (actualRiser > 0.20 ? 'Riser > 20cm' : (actualTread < 0.24 ? 'Short Treads' : 'Check Proportion'));
      const recommendedLength = Math.round((riserCount * (circ.treadDepth || 0.30) + numLandings * (circ.landingLength || 1.4)) * 10) / 10;

      const stepSign = dz >= 0 ? 1 : -1;
      let curU = -L * 0.5;
      let curZ = zStart;
      for (let r = 0; r < riserCount; r++) {
        if (interval >= 2 && r > 0 && r % interval === 0) {
          steps.push({ u0: curU, u1: curU + lLen, zTop: curZ, isLanding: true });
          segments.push({ u0: curU, u1: curU + lLen, z0: curZ, z1: curZ, isLanding: true });
          curU += lLen;
        }
        const nextZ = curZ + stepSign * actualRiser;
        const treadTop = stepSign > 0 ? nextZ : curZ;
        steps.push({ u0: curU, u1: curU + actualTread, zTop: treadTop, zStartStep: curZ, zEndStep: nextZ, isLanding: false });
        segments.push({ u0: curU, u1: curU + actualTread, z0: curZ, z1: nextZ, isLanding: false });
        curU += actualTread;
        curZ = nextZ;
      }

      const surfaceZAtU = (u) => {
        for (const st of steps) {
          if (u >= st.u0 - 1e-6 && u <= st.u1 + 1e-6) return st.zTop;
        }
        return u <= 0 ? zStart : zEnd;
      };
      const soffitZAtU = (u) => {
        for (const st of steps) {
          if (u >= st.u0 - 1e-6 && u <= st.u1 + 1e-6) {
            const zLow = st.isLanding
              ? st.zTop
              : Math.min(st.zTop, st.zStartStep !== undefined ? st.zStartStep : st.zTop, st.zEndStep !== undefined ? st.zEndStep : st.zTop);
            return zLow - thick;
          }
        }
        return surfaceZAtU(u) - thick;
      };

      return {
        kind: 'stair',
        zStart,
        zEnd,
        baseStartZ,
        baseEndZ,
        effectiveStartLift,
        effectiveEndLift,
        dz,
        absDZ,
        length: L,
        riserCount,
        actualRiser,
        actualTread,
        numLandings,
        blondel,
        compliance,
        recommendedLength,
        slopePct: L > 0.01 ? (absDZ / L) * 100 : 0,
        segments,
        steps,
        surfaceZAtU,
        soffitZAtU,
        minZ: Math.min(zStart, zEnd),
        maxZ: Math.max(zStart, zEnd),
        startPt: { x: sx, y: sy },
        endPt: { x: ex, y: ey }
      };
    }
  }

  function computeCirculationEarthwork(circ, profile) {
    const e = eng();
    const L = Math.max(1.0, circ.length || 6);
    const W = Math.max(0.8, circ.width || 1.8);
    const nu = Math.max(6, Math.min(28, Math.ceil(L / 0.5)));
    const nv = Math.max(2, Math.min(8, Math.ceil(W / 0.5)));
    const du = L / nu;
    const dv = W / nv;
    const dA = du * dv;
    const c = Math.cos(circ.rot || 0);
    const s = Math.sin(circ.rot || 0);
    const soffitOff = circ.slabThickness || 0.25;

    let cutVol = 0, fillVol = 0, maxCutDepth = 0, maxFillHeight = 0;
    for (let iu = 0; iu < nu; iu++) {
      const lu = -L * 0.5 + (iu + 0.5) * du;
      const zPad = profile.soffitZAtU ? profile.soffitZAtU(lu) : (profile.surfaceZAtU(lu) - soffitOff);
      for (let iv = 0; iv < nv; iv++) {
        const lv = -W * 0.5 + (iv + 0.5) * dv;
        const wx = circ.x + lu * c - lv * s;
        const wy = circ.y + lu * s + lv * c;
        const gz = e.getPadGroundZ(wx, wy);
        const diff = gz - zPad;
        if (diff > 0) {
          cutVol += diff * dA;
          if (diff > maxCutDepth) maxCutDepth = diff;
        } else if (diff < 0) {
          const fh = -diff;
          fillVol += fh * dA;
          if (fh > maxFillHeight) maxFillHeight = fh;
        }
      }
    }
    return { cutVol, fillVol, netVol: cutVol - fillVol, maxCutDepth, maxFillHeight };
  }

  function sliceCirculationWithPlane(circ, profile, plane, projDepth = 18) {
    if (!circ || !profile || !plane) return null;
    const e = eng();
    const info = e.getPlaneSegments ? e.getPlaneSegments(plane) : { segments: [{ idx: 0, sMin: -Infinity, sMax: Infinity, sOrigin: 0, basis: e.getPlaneBasis(plane) }] };
    const corners = getCirculationCorners(circ);
    const c = Math.cos(circ.rot || 0);
    const sRot = Math.sin(circ.rot || 0);
    const earth = computeCirculationEarthwork(circ, profile);
    const thick = circ.slabThickness || 0.25;
    const L = Math.max(1.0, circ.length || 6);
    let bestRes = null;

    for (const seg of info.segments) {
      const basis = seg.basis;
      const sOrigin = seg.sOrigin || 0;
      const locMin = seg.sMin === -Infinity ? -Infinity : (seg.sMin - sOrigin);
      const locMax = seg.sMax === Infinity ? Infinity : (seg.sMax - sOrigin);
      const localPts = corners.map(p => {
        const dx = p.x - basis.cx, dy = p.y - basis.cy;
        return { s: dx * basis.tx + dy * basis.ty, depth: dx * basis.vx + dy * basis.vy };
      });
      const cutS = [];
      let minD = Infinity, maxD = -Infinity, minSAll = Infinity, maxSAll = -Infinity;
      for (let i = 0; i < localPts.length; i++) {
        const a = localPts[i], b = localPts[(i + 1) % localPts.length];
        if (a.depth < minD) minD = a.depth;
        if (a.depth > maxD) maxD = a.depth;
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
      let isCut = false, cMin = 0, cMax = 0;
      if (cutS.length >= 2 && (Math.max(...cutS) - Math.min(...cutS)) > 0.05) {
        cMin = Math.max(Math.min(...cutS), locMin);
        cMax = Math.min(Math.max(...cutS), locMax);
        if (cMax - cMin > 0.08) isCut = true;
      }
      const pMin = Math.max(minSAll, locMin), pMax = Math.min(maxSAll, locMax);
      const isProj = !isCut && maxD > 0 && minD <= projDepth && (pMax - pMin) > 0.25;
      if (!isCut && !isProj) continue;

      const sMin = (isCut ? cMin : pMin) + sOrigin;
      const sMax = (isCut ? cMax : pMax) + sOrigin;
      const topPts = [];
      const bottomPts = [];
      if (isCut) {
        const steps = Math.max(10, Math.min(48, Math.ceil((cMax - cMin) / 0.22)));
        for (let i = 0; i <= steps; i++) {
          const ds = cMin + (cMax - cMin) * (i / steps);
          const wp = { x: basis.cx + ds * basis.tx, y: basis.cy + ds * basis.ty };
          const lu = Math.max(-L * 0.5, Math.min(L * 0.5, (wp.x - circ.x) * c + (wp.y - circ.y) * sRot));
          const zTop = profile.surfaceZAtU(lu);
          topPts.push({ s: ds + sOrigin, z: zTop });
          bottomPts.push({ s: ds + sOrigin, z: zTop - thick });
        }
      } else {
        const nSample = circ.kind === 'stair' ? Math.max(12, (profile.steps ? profile.steps.length * 2 : 16)) : 12;
        for (let i = 0; i <= nSample; i++) {
          const lu = -L * 0.5 + L * (i / nSample);
          const zTop = profile.surfaceZAtU(lu);
          const wx = circ.x + lu * c, wy = circ.y + lu * sRot;
          const sLoc = (wx - basis.cx) * basis.tx + (wy - basis.cy) * basis.ty;
          const sv = Math.max(locMin, Math.min(locMax, sLoc)) + sOrigin;
          topPts.push({ s: sv, z: zTop });
          bottomPts.push({ s: sv, z: zTop - thick });
        }
      }
      const cand = {
        circ,
        profile,
        kind: isCut ? 'cut' : 'projected',
        sMin,
        sMax,
        zMin: profile.minZ - thick,
        zMax: profile.maxZ,
        topPts,
        bottomPts,
        earth
      };
      if (!bestRes || (cand.kind === 'cut' && bestRes.kind !== 'cut') || (cand.kind === bestRes.kind && (cand.sMax - cand.sMin) > (bestRes.sMax - bestRes.sMin))) {
        bestRes = cand;
      }
    }
    return bestRes;
  }

  /* ============================================================
     4. Kotagiri Water Collection, Routing & D8 Runoff System
     ============================================================ */
  function normalizeWaterway(raw) {
    const valid = ['swale', 'interceptor', 'channel', 'pipe', 'greywater'];
    const kind = (raw && valid.includes(raw.kind)) ? raw.kind : 'swale';
    const defW = kind === 'swale' ? 1.0 : (kind === 'pipe' || kind === 'greywater' ? 0.25 : 0.6);
    const defNames = {
      swale: 'Contour Swale',
      interceptor: 'Interceptor Drain',
      channel: 'Stone Channel',
      pipe: 'Roof Drain Pipe',
      greywater: 'Greywater Pipe'
    };
    const pts = Array.isArray(raw && raw.pts)
      ? raw.pts.map(p => ({ x: Number(_ptXY(p).x) || 0, y: Number(_ptXY(p).y) || 0 }))
      : [];
    return {
      id: (raw && raw.id) || ('ww-' + Date.now() + '-' + Math.random().toString(36).slice(2, 5)),
      kind,
      name: (raw && raw.name) || defNames[kind],
      width: raw && Number.isFinite(Number(raw.width)) ? Math.max(0.15, Math.min(4.0, Number(raw.width))) : defW,
      depth: raw && Number.isFinite(Number(raw.depth)) ? Math.max(0.1, Math.min(1.5, Number(raw.depth))) : 0.35,
      pts,
      targetNodeId: (raw && raw.targetNodeId) || null
    };
  }

  function normalizeWaterNode(raw) {
    const valid = ['first-flush', 'check-soak', 'cistern', 'reed-bed', 'outfall'];
    const kind = (raw && valid.includes(raw.kind)) ? raw.kind : 'cistern';
    const defNames = {
      'first-flush': 'First-Flush Diverter',
      'check-soak': 'Check / Soak Basin',
      cistern: 'Rainwater Cistern',
      'reed-bed': 'Greywater Reed-Bed',
      outfall: 'Stream Outfall'
    };
    const defCap = kind === 'cistern' ? 25 : (kind === 'check-soak' ? 4 : (kind === 'first-flush' ? 1 : 0));
    const defArea = kind === 'reed-bed' ? 16 : 0;
    return {
      id: (raw && raw.id) || ('wn-' + Date.now() + '-' + Math.random().toString(36).slice(2, 5)),
      kind,
      name: (raw && raw.name) || defNames[kind],
      x: raw && Number.isFinite(Number(raw.x)) ? Number(raw.x) : 0,
      y: raw && Number.isFinite(Number(raw.y)) ? Number(raw.y) : 0,
      capacityM3: raw && Number.isFinite(Number(raw.capacityM3)) ? Math.max(0, Math.min(500, Number(raw.capacityM3))) : defCap,
      areaM2: raw && Number.isFinite(Number(raw.areaM2)) ? Math.max(0, Math.min(500, Number(raw.areaM2))) : defArea,
      linkedVolId: (raw && raw.linkedVolId) || null
    };
  }

  function closestPointOnPolyline(x, y, rawPts) {
    const pts = (rawPts || []).map(_ptXY);
    if (pts.length === 0) return { x, y, dist: Infinity, segIdx: 0, t: 0, totalT: 0, tx: 1, ty: 0 };
    if (pts.length === 1) {
      return { x: pts[0].x, y: pts[0].y, dist: Math.hypot(x - pts[0].x, y - pts[0].y), segIdx: 0, t: 0, totalT: 0, tx: 1, ty: 0 };
    }
    let bestD = Infinity;
    let best = null;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      const dx = b.x - a.x, dy = b.y - a.y;
      const len2 = dx * dx + dy * dy;
      const len = Math.sqrt(len2);
      const t = len2 > 1e-8 ? Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / len2)) : 0;
      const px = a.x + dx * t, py = a.y + dy * t;
      const d = Math.hypot(x - px, y - py);
      if (d < bestD) {
        bestD = d;
        best = {
          x: px,
          y: py,
          dist: d,
          segIdx: i,
          t,
          totalT: (i + t) / Math.max(1, pts.length - 1),
          tx: len > 1e-6 ? dx / len : 1,
          ty: len > 1e-6 ? dy / len : 0
        };
      }
    }
    return best;
  }

  function computeWaterwayProfile(ww) {
    const pts = (ww && ww.pts) || [];
    if (pts.length < 2) {
      return { length: 0, startZ: 1975, endZ: 1975, drop: 0, avgSlopePct: 0, maxSegSlopePct: 0, uphillSegs: 0, erosionWarn: false, flatWarn: false, midPt: pts[0] || { x: 0, y: 0 }, vertZ: [] };
    }
    const e = eng();
    const vertZ = pts.map(p => e.getGroundZ(p.x, p.y));
    let totalLen = 0;
    let maxSegSlopePct = 0;
    let uphillSegs = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const len = Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
      totalLen += len;
      if (len > 0.2) {
        const dz = vertZ[i] - vertZ[i + 1]; // positive = downhill
        const slPct = (Math.abs(dz) / len) * 100;
        if (slPct > maxSegSlopePct) maxSegSlopePct = slPct;
        if (dz < -0.12) uphillSegs++;
      }
    }
    const startZ = vertZ[0];
    const endZ = vertZ[vertZ.length - 1];
    const drop = startZ - endZ;
    const avgSlopePct = totalLen > 0.2 ? (drop / totalLen) * 100 : 0;
    const erosionWarn = (ww.kind === 'swale' || ww.kind === 'channel') && maxSegSlopePct > 8.5;
    const flatWarn = totalLen > 5 && avgSlopePct >= 0 && avgSlopePct < 0.5;
    // Midpoint along polyline
    let half = totalLen * 0.5, acc = 0, midPt = { x: pts[0].x, y: pts[0].y };
    for (let i = 0; i < pts.length - 1; i++) {
      const len = Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].y - pts[i].y);
      if (acc + len >= half && len > 1e-6) {
        const f = (half - acc) / len;
        midPt = { x: pts[i].x + (pts[i + 1].x - pts[i].x) * f, y: pts[i].y + (pts[i + 1].y - pts[i].y) * f };
        break;
      }
      acc += len;
    }
    return {
      length: Math.round(totalLen * 10) / 10,
      startZ: Math.round(startZ * 100) / 100,
      endZ: Math.round(endZ * 100) / 100,
      drop: Math.round(drop * 100) / 100,
      avgSlopePct: Math.round(avgSlopePct * 10) / 10,
      maxSegSlopePct: Math.round(maxSegSlopePct * 10) / 10,
      uphillSegs,
      erosionWarn,
      flatWarn,
      midPt,
      vertZ
    };
  }

  function getVolBaseRef(vol) {
    if (!vol) return '';
    return vol.baseRef || String(vol.ref || '').split('.')[0];
  }

  function isWetSpace(vol) {
    if (!vol) return false;
    const bRef = getVolBaseRef(vol);
    if (['A1', 'A2', 'A3', 'B3', 'B5', 'B6'].includes(bRef)) return true;
    const kws = vol.keywords || [];
    return kws.includes('wet-plumbing') || kws.includes('kitchen') || kws.includes('sanitary');
  }

  function getWetSpaceDailyL(vol) {
    const map = { A1: 120, A2: 120, A3: 150, B3: 350, B5: 250, B6: 140 };
    const bRef = getVolBaseRef(vol);
    const baseL = (vol && map[bRef]) || 120;
    if (vol && vol.splitRootId && window.GROUNDWORK_PROGRAM && Array.isArray(window.GROUNDWORK_PROGRAM.PROGRAM_TEMPLATES)) {
      const tpl = window.GROUNDWORK_PROGRAM.PROGRAM_TEMPLATES.find(t => t.ref === bRef);
      if (tpl && tpl.area > 0 && Number.isFinite(Number(vol.area))) {
        return Math.max(30, Math.round(baseL * (Number(vol.area) / tpl.area)));
      }
    }
    return baseL;
  }

  function computeRainwaterAnalysis(state, opts = {}) {
    const e = eng();
    const site = window.GROUNDWORK_SITE;
    const cfg = Object.assign({ intensityMmHr: 50, durationHr: 1.0, annualMm: 1600 }, state && state.rainConfig, opts);
    const intensity = Math.max(5, Math.min(250, Number(cfg.intensityMmHr) || 50));
    const duration = Math.max(0.2, Math.min(24, Number(cfg.durationHr) || 1.0));
    const annualMm = Math.max(100, Math.min(6000, Number(cfg.annualMm) || 1600));

    const step = 2.0;
    const minX = -64, maxX = 62;
    const minY = -98, maxY = 48;
    const nx = Math.floor((maxX - minX) / step) + 1;
    const ny = Math.floor((maxY - minY) / step) + 1;
    const total = nx * ny;
    const cellArea = step * step;

    const zArr = new Float32Array(total);
    const hFlow = new Float32Array(total);
    const cArr = new Float32Array(total);
    const inSite = new Uint8Array(total);

    const volumes = (state && state.volumes) || [];
    const mods = (state && state.terrainMods) || [];
    const circs = (state && state.circulations) || [];
    const userWaterways = ((state && state.waterways) || []).filter(w => w && w.pts && w.pts.length >= 2);
    const openChannels = userWaterways.filter(w => w.kind === 'swale' || w.kind === 'interceptor' || w.kind === 'channel');
    const userNodes = (state && state.waterNodes) || [];
    const useGross = !!(state && state.useGross);

    for (let iy = 0; iy < ny; iy++) {
      const wy = minY + iy * step;
      const row = iy * nx;
      for (let ix = 0; ix < nx; ix++) {
        const wx = minX + ix * step;
        const idx = row + ix;
        const gz = e.getGroundZ(wx, wy);
        zArr[idx] = gz;
        let wallBump = 0;
        let swaleCut = 0;
        let coeff = 0.30; // natural vegetated slope
        for (const m of mods) {
          if (e.pointInPolygon(wx, wy, m.pts)) {
            coeff = Math.max(coeff, m.mode === 'terrace' ? 0.38 : 0.72);
          } else if (m.mode !== 'terrace' && m.retainingWalls !== false && e.distPointToPolygonEdge(wx, wy, m.pts) < 1.15) {
            wallBump = Math.max(wallBump, 0.35 + (m.parapetHeight || 0) * 0.4);
          }
        }
        for (const cItem of circs) {
          if (pointInCirculation(wx, wy, cItem)) coeff = Math.max(coeff, 0.78);
        }
        for (const v of volumes) {
          if (e.pointInFootprint(wx, wy, v, useGross)) {
            const bRef = getVolBaseRef(v);
            coeff = bRef === 'D1' ? 0.38 : (bRef === 'D10' ? 0.78 : 0.85);
            break;
          }
        }
        for (const ww of openChannels) {
          const cp = closestPointOnPolyline(wx, wy, ww.pts);
          if (cp.dist <= Math.max(1.3, (ww.width || 0.8) * 1.1)) {
            swaleCut = Math.max(swaleCut, 0.42);
            wallBump = 0;
          }
        }
        hFlow[idx] = gz + wallBump - swaleCut;
        cArr[idx] = coeff;
        inSite[idx] = e.pointInSiteBoundary(wx, wy) ? 1 : 0;
      }
    }

    // D8 flow receiver + explicit downhill channel guidance
    const down = new Int32Array(total).fill(-1);
    const offsets = [
      [-1, 0, 1], [1, 0, 1], [0, -1, 1], [0, 1, 1],
      [-1, -1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [1, 1, Math.SQRT2]
    ];
    for (let iy = 1; iy < ny - 1; iy++) {
      for (let ix = 1; ix < nx - 1; ix++) {
        const idx = iy * nx + ix;
        const h0 = hFlow[idx];
        let bestSlope = 0.0015;
        let bestNb = -1;
        for (const [ox, oy, df] of offsets) {
          const nb = (iy + oy) * nx + (ix + ox);
          const slope = (h0 - hFlow[nb]) / (step * df);
          if (slope > bestSlope) {
            bestSlope = slope;
            bestNb = nb;
          }
        }
        down[idx] = bestNb;
      }
    }

    // Guide cells sitting right on downhill user-drawn swales/interceptors
    const wwProfiles = new Map();
    for (const ww of userWaterways) {
      wwProfiles.set(ww.id, computeWaterwayProfile(ww));
    }
    for (const ww of openChannels) {
      const prof = wwProfiles.get(ww.id);
      if (!prof || prof.drop < -0.2) continue;
      for (let i = 0; i < ww.pts.length - 1; i++) {
        const a = ww.pts[i], b = ww.pts[i + 1];
        const segLen = Math.hypot(b.x - a.x, b.y - a.y);
        const nSt = Math.max(2, Math.ceil(segLen / 1.5));
        const ux = (b.x - a.x) / Math.max(1e-6, segLen);
        const uy = (b.y - a.y) / Math.max(1e-6, segLen);
        for (let k = 0; k < nSt; k++) {
          const wx = a.x + (b.x - a.x) * (k / nSt);
          const wy = a.y + (b.y - a.y) * (k / nSt);
          const ix = Math.round((wx - minX) / step);
          const iy = Math.round((wy - minY) / step);
          const nxCell = Math.round(((wx + ux * step * 1.1) - minX) / step);
          const nyCell = Math.round(((wy + uy * step * 1.1) - minY) / step);
          if (ix > 0 && ix < nx - 1 && iy > 0 && iy < ny - 1 && nxCell > 0 && nxCell < nx - 1 && nyCell > 0 && nyCell < ny - 1) {
            const idx0 = iy * nx + ix;
            const idx1 = nyCell * nx + nxCell;
            if (idx1 !== idx0 && zArr[idx1] <= zArr[idx0] + 0.35) {
              down[idx0] = idx1;
            }
          }
        }
      }
    }

    // Sort descending by hFlow to accumulate upstream area & weighted runoff
    const order = new Int32Array(total);
    for (let i = 0; i < total; i++) order[i] = i;
    order.sort((a, b) => hFlow[b] - hFlow[a]);

    const accArea = new Float32Array(total);
    const accRunoff = new Float32Array(total);
    for (let i = 0; i < total; i++) {
      if (inSite[i]) {
        accArea[i] = cellArea;
        accRunoff[i] = cellArea * cArr[i];
      }
    }
    for (let k = 0; k < total; k++) {
      const idx = order[k];
      const nb = down[idx];
      if (nb >= 0 && accArea[nb] < siteAreaUpperCap()) {
        accArea[nb] += accArea[idx];
        accRunoff[nb] += accRunoff[idx];
      }
    }
    function siteAreaUpperCap() { return 12000; }

    const sampleGridAcc = (wx, wy) => {
      const ix = Math.max(0, Math.min(nx - 1, Math.round((wx - minX) / step)));
      const iy = Math.max(0, Math.min(ny - 1, Math.round((wy - minY) / step)));
      return accArea[iy * nx + ix];
    };

    const sampleFlowGrad = (wx, wy) => {
      const eps = 1.2;
      const gx = (e.getGroundZ(wx + eps, wy) - e.getGroundZ(wx - eps, wy)) / (2 * eps);
      const gy = (e.getGroundZ(wx, wy + eps) - e.getGroundZ(wx, wy - eps)) / (2 * eps);
      return { dx: -gx, dy: -gy, mag: Math.hypot(gx, gy) };
    };

    // Trace downhill continuous streamlines (routed into drawn open channels when intercepted!)
    const streamlines = [];
    for (let y0 = minY + 6; y0 <= maxY - 6; y0 += 9) {
      for (let x0 = minX + 6; x0 <= maxX - 6; x0 += 9) {
        if (!e.pointInSiteBoundary(x0, y0)) continue;
        const pts = [];
        let cx = x0, cy = y0;
        let maxAccSeen = sampleGridAcc(cx, cy);
        for (let sIdx = 0; sIdx < 42; sIdx++) {
          const cz = e.getGroundZ(cx, cy);
          const accHere = sampleGridAcc(cx, cy);
          if (accHere > maxAccSeen) maxAccSeen = accHere;
          pts.push({ x: cx, y: cy, z: cz, acc: accHere });

          let dirX = 0, dirY = 0, inChannel = false;
          for (const ww of openChannels) {
            const prof = wwProfiles.get(ww.id);
            if (!prof || prof.drop < 0) continue;
            const cp = closestPointOnPolyline(cx, cy, ww.pts);
            if (cp.dist <= 1.75 && cp.totalT < 0.96) {
              dirX = cp.tx + (cp.x - cx) * 0.35;
              dirY = cp.ty + (cp.y - cy) * 0.35;
              const dLen = Math.hypot(dirX, dirY);
              if (dLen > 1e-4) { dirX /= dLen; dirY /= dLen; inChannel = true; }
              break;
            }
          }
          if (!inChannel) {
            const g = sampleFlowGrad(cx, cy);
            if (g.mag < 0.008) break;
            dirX = g.dx / g.mag;
            dirY = g.dy / g.mag;
          }
          const stepLen = 1.6;
          const nxPt = cx + dirX * stepLen;
          const nyPt = cy + dirY * stepLen;
          if (nxPt < minX + 2 || nxPt > maxX - 2 || nyPt < minY + 2 || nyPt > maxY - 2) break;
          const nzPt = e.getGroundZ(nxPt, nyPt);
          if (!inChannel && nzPt > cz + 0.06) break;
          let blocked = false;
          if (!inChannel) {
            for (const m of mods) {
              if (m.retainingWalls !== false && m.mode === 'flatten' && e.distPointToPolygonEdge(nxPt, nyPt, m.pts) < 0.7 && nzPt > cz) {
                blocked = true;
                break;
              }
            }
          }
          if (blocked) break;
          cx = nxPt;
          cy = nyPt;
        }
        if (pts.length >= 3) {
          streamlines.push({ pts, maxAcc: maxAccSeen });
        }
      }
    }

    // Collect candidate ponding sinks (down[i] === -1) & high-accumulation site outlets
    const candidates = [];
    for (let iy = 1; iy < ny - 1; iy++) {
      const wy = minY + iy * step;
      for (let ix = 1; ix < nx - 1; ix++) {
        const wx = minX + ix * step;
        const idx = iy * nx + ix;
        if (!inSite[idx] || accArea[idx] < 60) continue;
        const isSink = down[idx] === -1;
        const isEdgeOutlet = !isSink && (!inSite[down[idx]] || down[idx] < 0);
        if (isSink || isEdgeOutlet) {
          const score = accRunoff[idx] * (isSink ? 2.2 : 1.0);
          candidates.push({
            ix, iy, x: wx, y: wy, z: zArr[idx],
            catchmentM2: accArea[idx], effAreaM2: accRunoff[idx],
            isSink, score
          });
        }
      }
    }
    candidates.sort((a, b) => b.score - a.score);
    const collections = [];
    for (const cnd of candidates) {
      if (collections.some(col => Math.hypot(col.x - cnd.x, col.y - cnd.y) < 12)) continue;
      collections.push({
        id: 'R' + (collections.length + 1),
        x: cnd.x, y: cnd.y, z: cnd.z,
        catchmentM2: Math.round(cnd.catchmentM2),
        peakLs: Math.round(((cnd.effAreaM2 * intensity) / 3600) * 10) / 10,
        stormM3: Math.round((cnd.effAreaM2 * (intensity * duration / 1000)) * 10) / 10,
        kind: cnd.isSink ? 'Ponding Basin' : 'Site Outlet'
      });
      if (collections.length >= 4) break;
    }

    // Building & pad totals and drainage risk flags
    let roofAreaM2 = 0;
    const riskVolumes = [];
    for (const v of volumes) {
      const dims = e.getEffectiveDims(v, useGross);
      const bRef = getVolBaseRef(v);
      if (bRef !== 'D1' && bRef !== 'D10') {
        roofAreaM2 += dims.footprintArea;
      }
      const vAcc = sampleGridAcc(v.x, v.y);
      const ix = Math.max(0, Math.min(nx - 1, Math.round((v.x - minX) / step)));
      const iy = Math.max(0, Math.min(ny - 1, Math.round((v.y - minY) / step)));
      const atSink = down[iy * nx + ix] === -1 && vAcc >= 40;
      if (vAcc >= 140 || atSink) {
        riskVolumes.push({
          id: v.id,
          ref: v.ref || v.id,
          short: v.short || v.name,
          accAreaM2: Math.round(vAcc),
          reason: atSink ? 'Local Ponding Pocket' : 'High Runoff Channel'
        });
      }
    }

    let siteAreaSampled = 0;
    let siteWeightedC = 0;
    for (let i = 0; i < total; i++) {
      if (inSite[i]) {
        siteAreaSampled += cellArea;
        siteWeightedC += cellArea * cArr[i];
      }
    }
    const roofStormM3 = roofAreaM2 * 0.85 * ((intensity * duration) / 1000);
    const roofAnnualM3 = roofAreaM2 * 0.85 * (annualMm / 1000);
    const suggestedCisternM3 = roofAreaM2 > 0 ? Math.max(10, Math.round(roofStormM3 * 1.15)) : 0;
    const peakRunoffLs = (siteWeightedC * intensity) / 3600;
    const totalStormM3 = siteWeightedC * ((intensity * duration) / 1000);

    // Full Kotagiri Water Collection & Greywater Routing System
    const d7Vol = volumes.find(v => getVolBaseRef(v) === 'D7');
    const d1Vol = volumes.find(v => getVolBaseRef(v) === 'D1');
    const d1Terraces = mods.filter(m => m.programRef === 'D1');
    const d1PrimaryMod = d1Terraces[0] || mods.find(m => m.mode === 'terrace') || null;
    const d1Target = d1Vol
      ? { x: d1Vol.x, y: d1Vol.y, zBase: d1Vol.zBase, area: e.getEffectiveDims(d1Vol, useGross).footprintArea }
      : (d1PrimaryMod ? (() => {
          const st1 = getPolygonStats(d1PrimaryMod.pts);
          const sumA = d1Terraces.length
            ? d1Terraces.reduce((s, m) => s + getPolygonStats(m.pts).padArea, 0)
            : st1.padArea;
          return { x: st1.cx, y: st1.cy, zBase: st1.avgOrigZ + (Number(d1PrimaryMod.zOffset) || 0), area: sumA };
        })() : null);
    const d6Vol = volumes.find(v => getVolBaseRef(v) === 'D6');

    const effectiveNodes = userNodes.map(n => ({ ...n, z: e.getGroundZ(n.x, n.y), virtual: false }));
    if (d7Vol) {
      if (!effectiveNodes.some(n => n.kind === 'cistern')) {
        effectiveNodes.push({
          id: 'virtual-d7-cistern',
          kind: 'cistern',
          name: 'D7 Cistern (Auto)',
          x: d7Vol.x - 1.2,
          y: d7Vol.y,
          z: d7Vol.zBase,
          capacityM3: Math.max(15, suggestedCisternM3 || 20),
          areaM2: 0,
          linkedVolId: d7Vol.id,
          virtual: true
        });
      }
      if (!effectiveNodes.some(n => n.kind === 'reed-bed')) {
        effectiveNodes.push({
          id: 'virtual-d7-reedbed',
          kind: 'reed-bed',
          name: 'D7 Reed-Bed (Auto)',
          x: d7Vol.x + 1.5,
          y: d7Vol.y,
          z: d7Vol.zBase,
          capacityM3: 0,
          areaM2: Math.max(12, Math.round((d7Vol.area || 30) * 0.45)),
          linkedVolId: d7Vol.id,
          virtual: true
        });
      }
    }

    const nearestStreamPt = (px, py) => {
      let best = { x: 48, y: -10, dist: Infinity };
      for (const sw of (site && site.waterways ? site.waterways : [])) {
        if (!sw.pts || sw.pts.length < 2) continue;
        const cp = closestPointOnPolyline(px, py, sw.pts);
        if (cp.dist < best.dist) best = { x: cp.x, y: cp.y, dist: cp.dist };
      }
      return best.dist < Infinity ? best : null;
    };

    const routes = [];
    const roofAssignments = [];
    let capturedRoofStormM3 = 0;

    // 1. Route roofed buildings -> waterways or waterNodes
    const roofCaptureTargetsWW = userWaterways.filter(w => w.kind === 'pipe' || w.kind === 'swale' || w.kind === 'channel' || w.kind === 'interceptor');
    const roofCaptureNodes = effectiveNodes.filter(n => n.kind === 'first-flush' || n.kind === 'check-soak' || n.kind === 'cistern');

    for (const v of volumes) {
      const bRef = getVolBaseRef(v);
      if (bRef === 'D1' || bRef === 'D10') continue;
      const dims = e.getEffectiveDims(v, useGross);
      const vStorm = dims.footprintArea * 0.85 * ((intensity * duration) / 1000);
      const wr = v.waterRoute || { mode: 'auto', targetId: null };

      let targetPt = null;
      let targetLabel = 'Unrouted';
      let targetId = null;
      let uphillWarn = false;

      if (wr.mode !== 'none') {
        if (wr.mode === 'manual' && wr.targetId) {
          const tgtW = userWaterways.find(w => w.id === wr.targetId);
          const tgtN = effectiveNodes.find(n => n.id === wr.targetId);
          if (tgtW && tgtW.pts.length >= 2) {
            const cp = closestPointOnPolyline(v.x, v.y, tgtW.pts);
            targetPt = { x: cp.x, y: cp.y };
            targetId = tgtW.id;
            targetLabel = tgtW.name;
            uphillWarn = e.getGroundZ(cp.x, cp.y) > v.zBase + dims.totalHeight;
          } else if (tgtN) {
            targetPt = { x: tgtN.x, y: tgtN.y };
            targetId = tgtN.id;
            targetLabel = tgtN.name;
            uphillWarn = tgtN.z > v.zBase + dims.totalHeight;
          }
        }
        if (!targetPt && wr.mode !== 'none') {
          let bestScore = Infinity;
          for (const ww of roofCaptureTargetsWW) {
            const cp = closestPointOnPolyline(v.x, v.y, ww.pts);
            if (cp.dist > 55) continue;
            const zT = e.getGroundZ(cp.x, cp.y);
            if (zT > v.zBase + dims.totalHeight + 1.0) continue;
            const bonus = ww.kind === 'pipe' ? 0.72 : (ww.kind === 'swale' ? 0.85 : 1.0);
            const sc = cp.dist * bonus;
            if (sc < bestScore) {
              bestScore = sc;
              targetPt = { x: cp.x, y: cp.y };
              targetId = ww.id;
              targetLabel = ww.name;
              uphillWarn = zT > v.zBase + 1.2;
            }
          }
          for (const nd of roofCaptureNodes) {
            const d = Math.hypot(nd.x - v.x, nd.y - v.y);
            if (d > 55 || nd.z > v.zBase + dims.totalHeight + 1.0) continue;
            const bonus = nd.kind === 'first-flush' ? 0.68 : (nd.kind === 'cistern' ? 0.88 : 1.0);
            const sc = d * bonus;
            if (sc < bestScore) {
              bestScore = sc;
              targetPt = { x: nd.x, y: nd.y };
              targetId = nd.id;
              targetLabel = nd.name;
              uphillWarn = nd.z > v.zBase + 1.2;
            }
          }
        }
      }

      if (targetPt) {
        capturedRoofStormM3 += vStorm;
        routes.push({
          fromPt: { x: v.x, y: v.y },
          toPt: targetPt,
          kind: 'roof',
          flowM3: Math.round(vStorm * 10) / 10,
          label: `${v.ref || v.id} → ${targetLabel}`,
          uphillWarn
        });
      }
      roofAssignments.push({
        volId: v.id,
        ref: v.ref || v.id,
        short: v.short || v.name,
        routed: !!targetPt,
        targetId,
        targetLabel,
        stormM3: Math.round(vStorm * 10) / 10,
        uphillWarn
      });
    }

    // 2. Connect waterways downstream -> nearest downstream node or stream outfall
    for (const ww of userWaterways) {
      if (ww.pts.length < 2) continue;
      const last = ww.pts[ww.pts.length - 1];
      const lastZ = e.getGroundZ(last.x, last.y);
      let linked = null;
      if (ww.targetNodeId) {
        linked = effectiveNodes.find(n => n.id === ww.targetNodeId) || null;
      }
      if (!linked) {
        const prefKinds = ww.kind === 'greywater'
          ? ['reed-bed']
          : ['cistern', 'check-soak', 'first-flush', 'outfall'];
        let bestD = 38;
        for (const nd of effectiveNodes) {
          if (!prefKinds.includes(nd.kind)) continue;
          const d = Math.hypot(nd.x - last.x, nd.y - last.y);
          if (d < bestD && nd.z <= lastZ + 1.0) {
            bestD = d;
            linked = nd;
          }
        }
      }
      if (linked) {
        routes.push({
          fromPt: last,
          toPt: { x: linked.x, y: linked.y },
          kind: ww.kind === 'greywater' ? 'greywater' : 'waterway-link',
          label: `${ww.name} → ${linked.name}`,
          uphillWarn: linked.z > lastZ + 0.5
        });
      }
    }

    // 3. Cistern capacity, overflow & scour-safe outfall link
    const cisterns = effectiveNodes.filter(n => n.kind === 'cistern');
    const totalCisternCapM3 = cisterns.reduce((s, n) => s + (n.capacityM3 || 0), 0);
    const cisternFillPct = totalCisternCapM3 > 0 ? Math.min(100, Math.round((capturedRoofStormM3 / totalCisternCapM3) * 100)) : 0;
    const overflowM3 = Math.max(0, capturedRoofStormM3 - totalCisternCapM3);
    const outfalls = effectiveNodes.filter(n => n.kind === 'outfall');
    for (const cNode of cisterns) {
      let bestTarget = null;
      let bestD = 50;
      for (const ofNode of outfalls) {
        const d = Math.hypot(ofNode.x - cNode.x, ofNode.y - cNode.y);
        if (d < bestD) { bestD = d; bestTarget = { x: ofNode.x, y: ofNode.y, lbl: ofNode.name }; }
      }
      if (!bestTarget) {
        const sp = nearestStreamPt(cNode.x, cNode.y);
        if (sp && sp.dist < 85) bestTarget = { x: sp.x, y: sp.y, lbl: 'Natural Stream' };
      }
      if (bestTarget) {
        routes.push({
          fromPt: { x: cNode.x, y: cNode.y },
          toPt: { x: bestTarget.x, y: bestTarget.y },
          kind: 'overflow',
          label: `Overflow → ${bestTarget.lbl}`,
          uphillWarn: false
        });
      }
    }

    // 4. Greywater branch: Wet spaces -> Reed-bed (D7) -> Vegetable terraces (D1)
    const wetVolumes = volumes.filter(isWetSpace);
    const greywaterDailyL = wetVolumes.reduce((s, v) => s + getWetSpaceDailyL(v), 0);
    const reedBeds = effectiveNodes.filter(n => n.kind === 'reed-bed');
    const reedBedAreaM2 = reedBeds.reduce((s, n) => s + (n.areaM2 || 0), 0);
    const recommendedReedBedM2 = greywaterDailyL > 0 ? Math.max(4, Math.ceil(greywaterDailyL / 100)) : 0;
    const greyPipes = userWaterways.filter(w => w.kind === 'greywater');

    for (const wv of wetVolumes) {
      let bestTarget = null;
      let bestD = 60;
      for (const gp of greyPipes) {
        const cp = closestPointOnPolyline(wv.x, wv.y, gp.pts);
        if (cp.dist < bestD) { bestD = cp.dist; bestTarget = { x: cp.x, y: cp.y, lbl: gp.name }; }
      }
      if (!bestTarget) {
        for (const rb of reedBeds) {
          const d = Math.hypot(rb.x - wv.x, rb.y - wv.y);
          if (d < bestD) { bestD = d; bestTarget = { x: rb.x, y: rb.y, lbl: rb.name }; }
        }
      }
      if (bestTarget) {
        routes.push({
          fromPt: { x: wv.x, y: wv.y },
          toPt: { x: bestTarget.x, y: bestTarget.y },
          kind: 'greywater',
          label: `${wv.ref} greywater → ${bestTarget.lbl}`,
          uphillWarn: false
        });
      }
    }

    if (d1Target && reedBeds.length > 0) {
      const rb0 = reedBeds[0];
      routes.push({
        fromPt: { x: rb0.x, y: rb0.y },
        toPt: { x: d1Target.x, y: d1Target.y },
        kind: 'irrigation',
        label: `${rb0.name} → D1 Terraces`,
        uphillWarn: d1Target.zBase > rb0.z + 1.0
      });
    }
    const d1AreaM2 = d1Target ? d1Target.area : 200;
    const terraceDemandDailyL = Math.round(d1AreaM2 * 4);
    const irrigationCoveragePct = terraceDemandDailyL > 0 ? Math.min(100, Math.round((greywaterDailyL / terraceDemandDailyL) * 100)) : 0;

    // 5. Retaining wall interceptor drainage compliance check
    const padDrainWarnings = [];
    for (const m of mods) {
      if (m.retainingWalls === false || !m.pts || m.pts.length < 3) continue;
      const ew = computeTerrainModEarthwork(m);
      if (ew.maxWallHeight > 2.0) {
        const hasInterceptor = userWaterways.some(w =>
          (w.kind === 'interceptor' || w.kind === 'swale' || w.kind === 'channel') &&
          closestPointOnPolyline(ew.cx, ew.cy, w.pts).dist <= Math.max(12, Math.hypot(ew.maxX - ew.minX, ew.maxY - ew.minY) * 0.75)
        );
        if (!hasInterceptor) {
          padDrainWarnings.push({
            padId: m.id,
            padName: m.name,
            maxWallH: Math.round(ew.maxWallHeight * 100) / 100
          });
        }
      }
    }

    const hasFirstFlush = effectiveNodes.some(n => n.kind === 'first-flush');
    const hasSwale = userWaterways.some(w => w.kind === 'swale' || w.kind === 'interceptor' || w.kind === 'channel');
    const hasCheckSoak = effectiveNodes.some(n => n.kind === 'check-soak');
    const hasCistern = totalCisternCapM3 > 0;
    const hasOutfall = outfalls.length > 0 || (hasCistern && routes.some(r => r.kind === 'overflow'));
    const hasGreywater = reedBeds.length > 0 && wetVolumes.length > 0;

    const chainSteps = [
      { id: 'roof', label: '1. Roof Catchment', ok: roofAreaM2 > 0, detail: `${Math.round(roofAreaM2)} m² (${roofAssignments.filter(a => a.routed).length}/${roofAssignments.length} routed)` },
      { id: 'first-flush', label: '2. First-Flush Diverter', ok: hasFirstFlush, detail: hasFirstFlush ? 'Contaminants diverted before storage' : 'Place First-Flush node or generate chain' },
      { id: 'swale', label: '3. Swales & Interceptor Drains', ok: hasSwale, detail: hasSwale ? `${userWaterways.length} channel(s) drawn` : 'Draw contour swale / interceptor drain' },
      { id: 'check-soak', label: '4. Check / Soak Basin', ok: hasCheckSoak, detail: hasCheckSoak ? 'Surge slowed safely on slope' : 'Optional check-dam slows peak storm flow' },
      { id: 'cistern', label: '5. Reservoir / Cistern (D7)', ok: hasCistern && totalCisternCapM3 >= Math.min(10, capturedRoofStormM3), detail: hasCistern ? `${totalCisternCapM3} m³ storage (${cisternFillPct}% full)` : 'Place D7 or Cistern node' },
      { id: 'outfall', label: '6. Scour-Safe Stream Outfall', ok: hasOutfall, detail: hasOutfall ? `Clean overflow (${overflowM3.toFixed(1)} m³) to stream` : 'Add outfall before natural stream' },
      { id: 'greywater', label: '7. Greywater Reed-Bed → D1', ok: hasGreywater && (!recommendedReedBedM2 || reedBedAreaM2 >= recommendedReedBedM2 * 0.8), detail: `${greywaterDailyL} L/d → ${reedBedAreaM2} m² bed (req ~${recommendedReedBedM2} m²)` }
    ];

    const waterSystem = {
      waterwayStats: userWaterways.map(ww => ({ ww, prof: wwProfiles.get(ww.id) })),
      effectiveNodes,
      routes,
      roofAssignments,
      capturedRoofStormM3: Math.round(capturedRoofStormM3 * 10) / 10,
      capturedRoofPct: roofStormM3 > 0.05 ? Math.round((capturedRoofStormM3 / roofStormM3) * 100) : 0,
      totalCisternCapM3: Math.round(totalCisternCapM3 * 10) / 10,
      cisternFillPct,
      overflowM3: Math.round(overflowM3 * 10) / 10,
      greywaterDailyL,
      reedBedAreaM2: Math.round(reedBedAreaM2 * 10) / 10,
      recommendedReedBedM2,
      terraceDemandDailyL,
      irrigationCoveragePct,
      padDrainWarnings,
      d6LeachateNote: d6Vol ? 'D6 Compost Yard: Keep covered & lined with leachate capture!' : null,
      chainSteps
    };

    return {
      intensityMmHr: intensity,
      durationHr: duration,
      annualMm,
      siteAreaSampled: Math.round(siteAreaSampled),
      roofAreaM2: Math.round(roofAreaM2),
      roofStormM3: Math.round(roofStormM3 * 10) / 10,
      roofAnnualM3: Math.round(roofAnnualM3),
      suggestedCisternM3,
      peakRunoffLs: Math.round(peakRunoffLs * 10) / 10,
      totalStormM3: Math.round(totalStormM3 * 10) / 10,
      streamlines,
      collections,
      riskVolumes,
      waterSystem
    };
  }

  function generateSuggestedWaterChain(state) {
    const e = eng();
    const volumes = (state && state.volumes) || [];
    const mods = (state && state.terrainMods) || [];
    const site = window.GROUNDWORK_SITE;

    // Identify key anchors: D7 Water/Services, D1 Terraces, upper volumes, natural stream outlet
    const d7 = volumes.find(v => getVolBaseRef(v) === 'D7');
    const d1Mod = mods.find(m => m.programRef === 'D1') || mods.find(m => m.mode === 'terrace');
    const d1 = volumes.find(v => getVolBaseRef(v) === 'D1') || (d1Mod ? (() => {
      const st1 = getPolygonStats(d1Mod.pts);
      return { x: st1.cx, y: st1.cy, zBase: st1.avgOrigZ };
    })() : null);
    const sortedByZ = volumes.slice().sort((a, b) => (b.zBase || 0) - (a.zBase || 0));
    const upperRef = sortedByZ[0] || { x: -24, y: -12, zBase: 1984 };
    const midRef = d7 || sortedByZ[Math.floor(sortedByZ.length * 0.65)] || { x: 10, y: -4, zBase: 1973 };

    const ffPt = { x: midRef.x - 5.5, y: midRef.y + 1.5 };
    const cisternPt = d7 ? { x: d7.x - 1.5, y: d7.y - 1.5 } : { x: midRef.x, y: midRef.y };
    const reedPt = d7 ? { x: d7.x + 2.5, y: d7.y + 1.5 } : { x: midRef.x + 4, y: midRef.y + 3 };

    // Find closest stream point east/downslope of cistern for scour-safe outfall
    let outfallPt = { x: Math.min(46, cisternPt.x + 18), y: cisternPt.y + 2 };
    let minD = Infinity;
    for (const sw of (site && site.waterways ? site.waterways : [])) {
      const cp = closestPointOnPolyline(cisternPt.x + 6, cisternPt.y, sw.pts);
      if (cp.dist < minD) {
        minD = cp.dist;
        outfallPt = { x: cp.x - cp.tx * 1.0 - 2.0, y: cp.y };
      }
    }

    // Check basin uphill from outfall / downstream of contour swale
    const checkPt = { x: (ffPt.x + upperRef.x) * 0.5, y: (ffPt.y + upperRef.y) * 0.5 };
    const swaleMid = { x: (checkPt.x + ffPt.x) * 0.5 + 1.5, y: (checkPt.y + ffPt.y) * 0.5 - 3.0 };

    const waterways = [];
    // 1. Upslope interceptor drain behind highest pad or upper studios
    const highPad = mods.length > 0 ? mods[0] : null;
    if (highPad && highPad.pts && highPad.pts.length >= 3) {
      const st = getPolygonStats(highPad.pts);
      waterways.push(normalizeWaterway({
        kind: 'interceptor',
        name: 'Pad Interceptor Drain',
        pts: [
          { x: st.minX - 2.5, y: st.maxY + 2.0 },
          { x: st.minX - 2.5, y: st.minY - 2.0 },
          { x: (st.minX + st.maxX) * 0.5, y: st.minY - 3.5 }
        ]
      }));
    } else {
      waterways.push(normalizeWaterway({
        kind: 'interceptor',
        name: 'Upper Slope Interceptor',
        pts: [
          { x: upperRef.x - 4, y: upperRef.y + 14 },
          { x: upperRef.x - 3, y: upperRef.y - 2 },
          { x: checkPt.x, y: checkPt.y }
        ]
      }));
    }

    // 2. Main contour swale: check/soak -> first-flush -> cistern
    waterways.push(normalizeWaterway({
      kind: 'swale',
      name: 'Main Collection Swale',
      width: 1.1,
      pts: [
        checkPt,
        swaleMid,
        ffPt,
        cisternPt
      ]
    }));

    // 3. Greywater pipe: mid wet cluster -> Reed-bed (D7)
    const wetList = volumes.filter(isWetSpace);
    const wetAnchor = wetList.find(v => {
      const br = getVolBaseRef(v);
      return br === 'B3' || br === 'B5';
    }) || wetList[0] || { x: cisternPt.x - 14, y: cisternPt.y - 16 };
    waterways.push(normalizeWaterway({
      kind: 'greywater',
      name: 'Greywater Trunk Line',
      pts: [
        { x: wetAnchor.x, y: wetAnchor.y },
        { x: (wetAnchor.x + reedPt.x) * 0.5, y: (wetAnchor.y + reedPt.y) * 0.5 },
        reedPt
      ]
    }));

    // 4. Clean cistern overflow stone channel -> Outfall
    waterways.push(normalizeWaterway({
      kind: 'channel',
      name: 'Clean Overflow Channel',
      pts: [
        cisternPt,
        { x: (cisternPt.x + outfallPt.x) * 0.5, y: (cisternPt.y + outfallPt.y) * 0.5 },
        outfallPt
      ]
    }));

    // Estimate suggested cistern capacity & reed-bed sizing
    let roofArea = 0;
    for (const v of volumes) {
      const bRef = getVolBaseRef(v);
      if (bRef !== 'D1' && bRef !== 'D10') roofArea += e.getEffectiveDims(v, state.useGross).footprintArea;
    }
    const cfg = (state && state.rainConfig) || { intensityMmHr: 50, durationHr: 1.0 };
    const stormVol = roofArea * 0.85 * ((cfg.intensityMmHr || 50) * (cfg.durationHr || 1.0) / 1000);
    const cisternCap = Math.max(15, Math.round(stormVol * 1.15));
    const greyDaily = wetList.reduce((s, v) => s + getWetSpaceDailyL(v), 0);
    const reedArea = Math.max(12, Math.ceil(greyDaily / 100));

    const waterNodes = [
      normalizeWaterNode({ kind: 'check-soak', name: 'Upper Check / Soak', x: checkPt.x, y: checkPt.y, capacityM3: 6 }),
      normalizeWaterNode({ kind: 'first-flush', name: 'D7 First-Flush Diverter', x: ffPt.x, y: ffPt.y, capacityM3: 1.5 }),
      normalizeWaterNode({ kind: 'cistern', name: 'D7 Rainwater Cistern', x: cisternPt.x, y: cisternPt.y, capacityM3: cisternCap }),
      normalizeWaterNode({ kind: 'reed-bed', name: 'D7 Greywater Reed-Bed', x: reedPt.x, y: reedPt.y, areaM2: reedArea }),
      normalizeWaterNode({ kind: 'outfall', name: 'Scour-Safe Stream Outfall', x: outfallPt.x, y: outfallPt.y })
    ];

    // If D1 is placed and downslope of reed-bed, add gentle irrigation distribution channel
    if (d1) {
      waterways.push(normalizeWaterway({
        kind: 'channel',
        name: 'Terrace Irrigation Feed',
        pts: [reedPt, { x: d1.x, y: d1.y }]
      }));
    }

    return { waterways, waterNodes };
  }

  /* ============================================================
     5. Kotagiri Astronomical Sun Position & Exposure Analysis
     ============================================================ */
  const KOTAGIRI_LOC = {
    name: 'Kotagiri, Nilgiris, TN',
    lat: 11.4218,
    lon: 76.8617,
    tzOffset: 5.5,
    elevM: 1950
  };

  function formatDayOfYear(doy) {
    const d = Math.max(1, Math.min(365, Math.round(Number(doy) || 1)));
    const dt = new Date(Date.UTC(2025, 0, d));
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return `${months[dt.getUTCMonth()]} ${dt.getUTCDate()}`;
  }

  function formatHourIST(hr) {
    const clamped = Math.max(0, Math.min(23.99, Number(hr) || 0));
    const hh = Math.floor(clamped);
    const mm = Math.round((clamped - hh) * 60) % 60;
    return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')} IST`;
  }

  function computeSolarPosition(dayOfYear, hourIST, loc = KOTAGIRI_LOC) {
    const doy = Math.max(1, Math.min(365, Number(dayOfYear) || 355));
    const hr = Math.max(0, Math.min(24, Number(hourIST) || 10.5));
    const latRad = (loc.lat * Math.PI) / 180;

    const evalAt = (hVal) => {
      const gamma = ((2 * Math.PI) / 365) * (doy - 1 + (hVal - 12) / 24);
      const eot = 229.18 * (
        0.000075 +
        0.001868 * Math.cos(gamma) -
        0.032077 * Math.sin(gamma) -
        0.014615 * Math.cos(2 * gamma) -
        0.040849 * Math.sin(2 * gamma)
      );
      const decl = (
        0.006918 -
        0.399912 * Math.cos(gamma) +
        0.070257 * Math.sin(gamma) -
        0.006758 * Math.cos(2 * gamma) +
        0.000907 * Math.sin(2 * gamma) -
        0.002697 * Math.cos(3 * gamma) +
        0.00148 * Math.sin(3 * gamma)
      );
      const tst = (((hVal * 60 + eot + 4 * loc.lon - 60 * loc.tzOffset) % 1440) + 1440) % 1440;
      const haDeg = tst / 4 - 180;
      const haRad = (haDeg * Math.PI) / 180;
      const sinAlt = Math.max(-1, Math.min(1, Math.sin(latRad) * Math.sin(decl) + Math.cos(latRad) * Math.cos(decl) * Math.cos(haRad)));
      const altRad = Math.asin(sinAlt);
      const cosAlt = Math.cos(altRad);
      let azRad = 0;
      if (cosAlt > 1e-5) {
        const cosAz = Math.max(-1, Math.min(1, (Math.sin(decl) - Math.sin(latRad) * sinAlt) / (Math.cos(latRad) * cosAlt)));
        const baseAz = Math.acos(cosAz);
        azRad = haDeg >= 0 ? (2 * Math.PI - baseAz) : baseAz;
      }
      const dir = {
        x: Math.cos(altRad) * Math.sin(azRad),
        y: Math.cos(altRad) * Math.cos(azRad),
        z: Math.sin(altRad)
      };
      return {
        altRad,
        azRad,
        altDeg: (altRad * 180) / Math.PI,
        azDeg: (azRad * 180) / Math.PI,
        decl,
        eot,
        dir
      };
    };

    const cur = evalAt(hr);
    const noon = evalAt(12);
    const cosH0 = Math.max(-1, Math.min(1, -Math.tan(latRad) * Math.tan(noon.decl)));
    const h0Deg = (Math.acos(cosH0) * 180) / Math.PI;
    const solarNoonMin = 720 - 4 * loc.lon - noon.eot + 60 * loc.tzOffset;
    const sunriseHr = (solarNoonMin - h0Deg * 4) / 60;
    const sunsetHr = (solarNoonMin + h0Deg * 4) / 60;

    const dayArc = [];
    for (let i = 0; i <= 24; i++) {
      const hStep = sunriseHr + (sunsetHr - sunriseHr) * (i / 24);
      const pos = evalAt(hStep);
      dayArc.push({ hour: hStep, altDeg: pos.altDeg, azDeg: pos.azDeg, dir: pos.dir });
    }

    return {
      ...cur,
      isDaylight: cur.altDeg > 0.5,
      sunriseHr,
      sunsetHr,
      dayArc
    };
  }

  function computeSunAnalysis(state) {
    const e = eng();
    const sc = Object.assign({ dayOfYear: 355, hour: 10.5, preset: 'winter' }, state && state.sunConfig);
    const solar = computeSolarPosition(sc.dayOfYear, sc.hour, KOTAGIRI_LOC);
    const volumes = (state && state.volumes) || [];
    const useGross = !!(state && state.useGross);

    const volMeta = volumes.map(v => {
      const dims = e.getEffectiveDims(v, useGross);
      const roof = e.getRoofSpec(v);
      return { vol: v, dims, topZ: v.zBase + dims.totalHeight + e.getRoofApexRise(dims, roof), testZ: v.zBase + dims.totalHeight * 0.65 };
    });

    const isLitAtSolar = (m, solPos) => {
      if (!solPos || solPos.altDeg <= 2.5) return false;
      const dx = solPos.dir.x, dy = solPos.dir.y, dz = Math.max(0.02, solPos.dir.z);
      const steps = [6, 13, 22, 34, 48];
      for (const dist of steps) {
        const rx = m.vol.x + dx * dist;
        const ry = m.vol.y + dy * dist;
        const rz = m.testZ + dz * dist;
        if (e.getGroundZ(rx, ry) > rz + 0.35) return false;
        for (const other of volMeta) {
          if (other.vol.id === m.vol.id) continue;
          if (other.topZ > rz + 0.25 && e.pointInFootprint(rx, ry, other.vol, useGross)) {
            return false;
          }
        }
      }
      return true;
    };

    const sampleHours = [];
    for (let h = 6.5; h <= 17.5 + 1e-6; h += 1.0) {
      sampleHours.push(computeSolarPosition(sc.dayOfYear, h, KOTAGIRI_LOC));
    }

    const volResults = [];
    let sumSun = 0;
    let shadedCount = 0;
    let warnCount = 0;

    for (const m of volMeta) {
      let sunHours = 0;
      let morningHrs = 0;
      let afternoonHrs = 0;
      for (let i = 0; i < sampleHours.length; i++) {
        const sp = sampleHours[i];
        if (sp.altDeg > 3.0 && isLitAtSolar(m, sp)) {
          sunHours += 1;
          if (i < 6) morningHrs += 1;
          else afternoonHrs += 1;
        }
      }
      const instantLit = isLitAtSolar(m, solar);
      if (!instantLit) shadedCount++;
      sumSun += sunHours;

      const kws = m.vol.keywords || [];
      const bRef = getVolBaseRef(m.vol);
      let briefFit = 'good';
      let fitNote = 'Balanced daylight';
      if (bRef === 'C2' || kws.includes('dark-stable')) {
        if (sunHours > 6.5) { briefFit = 'warn'; fitNote = 'High sun — add earth-shelter/shade for Seedbank'; warnCount++; }
        else fitNote = 'Low-gain sheltered exposure (good for Seedbank)';
      } else if (bRef === 'D1' || kws.includes('daylit')) {
        if (sunHours < 4.5) { briefFit = 'warn'; fitNote = 'Shaded (< 4.5h) — needs more direct daylight/sun'; warnCount++; }
        else fitNote = bRef === 'D1' ? 'Strong terrace crop sun exposure' : 'Well daylit';
      } else if (bRef === 'C1' || kws.includes('indirect-daylight')) {
        if (afternoonHrs >= 4) { briefFit = 'info'; fitNote = 'Strong afternoon sun — consider N/E glazing'; }
        else fitNote = 'Controlled indirect morning light';
      }

      volResults.push({
        id: m.vol.id,
        ref: m.vol.ref || m.vol.id,
        short: m.vol.short || m.vol.name,
        sunHours,
        morningHrs,
        afternoonHrs,
        instantLit,
        briefFit,
        fitNote
      });
    }

    return {
      location: KOTAGIRI_LOC,
      dayOfYear: sc.dayOfYear,
      hour: sc.hour,
      solar,
      volumes: volResults,
      avgSunHours: volResults.length ? Math.round((sumSun / volResults.length) * 10) / 10 : 0,
      shadedCount,
      warnCount
    };
  }

  function normalizePlacedTree(raw) {
    const validKinds = ['canopy', 'conifer', 'palm', 'shrub'];
    const kind = (raw && validKinds.includes(raw.kind)) ? raw.kind : 'canopy';
    const defR = kind === 'shrub' ? 1.4 : (kind === 'conifer' ? 2.4 : (kind === 'palm' ? 2.0 : 3.4));
    const defH = kind === 'shrub' ? 1.8 : (kind === 'palm' ? 9.0 : (kind === 'conifer' ? 11.0 : 8.5));
    const defCol = kind === 'conifer' ? '#587854' : (kind === 'palm' ? '#7a965c' : (kind === 'shrub' ? '#859c6a' : '#6c8a62'));
    const x = Number(raw && raw.x) || 0;
    const y = Number(raw && raw.y) || 0;
    const e = eng();
    const gz = (e && e.getSupportSurfaceZ) ? e.getSupportSurfaceZ(x, y) : ((e && e.getPadGroundZ) ? e.getPadGroundZ(x, y) : (e ? e.getGroundZ(x, y) : 1975));
    return {
      id: (raw && raw.id) || ('tree-' + Date.now() + '-' + Math.random().toString(36).slice(2, 5)),
      name: (raw && raw.name) || (kind === 'shrub' ? 'Shrub Cluster' : 'Tree'),
      kind,
      x: Math.round(x * 100) / 100,
      y: Math.round(y * 100) / 100,
      z: raw && Number.isFinite(Number(raw.z)) ? Number(raw.z) : Math.round(gz * 100) / 100,
      radius: raw && Number.isFinite(Number(raw.radius)) ? Math.max(0.5, Math.min(12, Number(raw.radius))) : defR,
      height: raw && Number.isFinite(Number(raw.height)) ? Math.max(0.8, Math.min(28, Number(raw.height))) : defH,
      color: (raw && raw.color) || defCol
    };
  }

  // ==================== CANTILEVER / LIFTED SLAB TERRACES ====================
  function normalizeSlab(raw) {
    const pts = Array.isArray(raw && raw.pts) ? raw.pts.map(p => ({ x: Number(_ptXY(p).x) || 0, y: Number(_ptXY(p).y) || 0 })) : [];
    const e = eng();
    let maxGZ = -Infinity;
    let avgGZ = 0;
    let cnt = 0;
    for (const p of pts) {
      const gz = e && e.getPadGroundZ ? e.getPadGroundZ(p.x, p.y) : 1975;
      if (gz > maxGZ) maxGZ = gz;
      avgGZ += gz;
      cnt++;
    }
    if (!cnt) { maxGZ = 1975; avgGZ = 1975; }
    else avgGZ /= cnt;
    const defZTop = Math.round((maxGZ + 0.35) * 100) / 100;
    let rotDeg = 0;
    if (raw && Number.isFinite(Number(raw.rotDeg))) {
      rotDeg = _normDeg180(Number(raw.rotDeg));
    } else if ((!raw || raw.shape !== 'poly') && pts.length === 4) {
      rotDeg = _normDeg180(Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x) * 180 / Math.PI);
    }
    const validModes = ['cantilever', 'columns', 'wall-core'];
    return {
      id: (raw && raw.id) || ('slab-' + Date.now() + '-' + Math.random().toString(36).slice(2, 5)),
      name: (raw && raw.name) || 'Cantilever Slab',
      shape: raw && raw.shape === 'poly' ? 'poly' : 'rect',
      pts,
      rotDeg,
      zTop: raw && Number.isFinite(Number(raw.zTop)) ? Math.round(Number(raw.zTop) * 100) / 100 : defZTop,
      thickness: raw && Number.isFinite(Number(raw.thickness)) ? Math.max(0.15, Math.min(1.5, Number(raw.thickness))) : 0.35,
      supportMode: (raw && validModes.includes(raw.supportMode)) ? raw.supportMode : 'cantilever',
      railing: raw && raw.railing !== undefined ? !!raw.railing : true,
      color: (raw && raw.color) || '#c4bcb0',
      groupId: (raw && raw.groupId) ? String(raw.groupId) : null
    };
  }

  function _slicePolySpansWithPlane(pts, plane, projDepth = 18) {
    if (!pts || pts.length < 3 || !plane) return null;
    const e = eng();
    const info = e.getPlaneSegments ? e.getPlaneSegments(plane) : { segments: [{ idx: 0, sMin: -Infinity, sMax: Infinity, sOrigin: 0, basis: e.getPlaneBasis(plane) }] };
    const cutSpans = [];
    const projSpans = [];

    for (const seg of info.segments) {
      const basis = seg.basis;
      const sOrigin = seg.sOrigin || 0;
      const local = pts.map(p => {
        const dx = p.x - basis.cx, dy = p.y - basis.cy;
        return { s: dx * basis.tx + dy * basis.ty + sOrigin, depth: dx * basis.vx + dy * basis.vy };
      });
      const cutS = [];
      let minD = Infinity, maxD = -Infinity, minSAll = Infinity, maxSAll = -Infinity;
      for (let i = 0; i < local.length; i++) {
        const a = local[i], b = local[(i + 1) % local.length];
        if (a.depth < minD) minD = a.depth;
        if (a.depth > maxD) maxD = a.depth;
        if (a.s < minSAll) minSAll = a.s;
        if (a.s > maxSAll) maxSAll = a.s;
        if ((a.depth >= 0 && b.depth <= 0) || (a.depth <= 0 && b.depth >= 0)) {
          const den = a.depth - b.depth;
          if (Math.abs(den) < 1e-9) {
            if (Math.abs(a.depth) < 1e-6) cutS.push(a.s, b.s);
          } else {
            const t = a.depth / den;
            if (t >= -1e-6 && t <= 1 + 1e-6) cutS.push(a.s + t * (b.s - a.s));
          }
        }
      }
      cutS.sort((a, b) => a - b);
      let segHadCut = false;
      for (let i = 0; i + 1 < cutS.length; i += 2) {
        const s0 = Math.max(cutS[i], seg.sMin), s1 = Math.min(cutS[i + 1], seg.sMax);
        if (s1 - s0 > 0.08) {
          cutSpans.push({ sMin: s0, sMax: s1 });
          segHadCut = true;
        }
      }
      if (!segHadCut && maxD > 0 && minD <= projDepth) {
        const p0 = Math.max(minSAll, seg.sMin), p1 = Math.min(maxSAll, seg.sMax);
        if (p1 - p0 > 0.15) projSpans.push({ sMin: p0, sMax: p1 });
      }
    }
    if (cutSpans.length > 0) {
      cutSpans.sort((a, b) => a.sMin - b.sMin);
      return { kind: 'cut', spans: cutSpans, sMin: cutSpans[0].sMin, sMax: cutSpans[cutSpans.length - 1].sMax, basis: info.baseBasis || e.getPlaneBasis(plane) };
    }
    if (projSpans.length > 0) {
      projSpans.sort((a, b) => a.sMin - b.sMin);
      return { kind: 'projected', spans: projSpans, sMin: projSpans[0].sMin, sMax: projSpans[projSpans.length - 1].sMax, basis: info.baseBasis || e.getPlaneBasis(plane) };
    }
    return null;
  }

  function sliceSlabWithPlane(slab, plane, projDepth = 18) {
    const sl = _slicePolySpansWithPlane(slab && slab.pts, plane, projDepth);
    if (!sl) return null;
    const zTop = Number(slab.zTop) || 1975;
    const thick = Number(slab.thickness) || 0.35;
    return {
      slab,
      kind: sl.kind,
      spans: sl.spans,
      sMin: sl.sMin,
      sMax: sl.sMax,
      zTop,
      zBot: zTop - thick
    };
  }

  // ==================== SEMI-OPEN SHADED CANOPIES ====================
  function normalizeCanopy(raw) {
    const pts = Array.isArray(raw && raw.pts) ? raw.pts.map(p => ({ x: Number(_ptXY(p).x) || 0, y: Number(_ptXY(p).y) || 0 })) : [];
    let rotDeg = 0;
    if (raw && Number.isFinite(Number(raw.rotDeg))) {
      rotDeg = _normDeg180(Number(raw.rotDeg));
    } else if ((!raw || raw.shape !== 'poly') && pts.length === 4) {
      rotDeg = _normDeg180(Math.atan2(pts[1].y - pts[0].y, pts[1].x - pts[0].x) * 180 / Math.PI);
    }
    const validRoofs = ['flat', 'skillion', 'gable'];
    const validStyles = ['solid', 'louvre', 'pergola'];
    const clearHeight = raw && Number.isFinite(Number(raw.clearHeight)) ? Math.max(1.8, Math.min(10, Number(raw.clearHeight))) : 3.2;
    const autoHeight = raw && raw.autoHeight !== undefined ? !!raw.autoHeight : true;
    const e = eng();
    const stats = getPolygonStats(pts);
    let maxSup = e && e.getSupportSurfaceZ ? e.getSupportSurfaceZ(stats.cx, stats.cy) : stats.maxOrigZ;
    for (const p of pts) {
      const sz = e && e.getSupportSurfaceZ ? e.getSupportSurfaceZ(p.x, p.y) : stats.maxOrigZ;
      if (sz > maxSup) maxSup = sz;
    }
    const zEave = raw && Number.isFinite(Number(raw.zEave))
      ? Math.round(Number(raw.zEave) * 100) / 100
      : Math.round((maxSup + clearHeight) * 100) / 100;
    return {
      id: (raw && raw.id) || ('canopy-' + Date.now() + '-' + Math.random().toString(36).slice(2, 5)),
      name: (raw && raw.name) || 'Shade Canopy',
      shape: raw && raw.shape === 'poly' ? 'poly' : 'rect',
      pts,
      rotDeg,
      clearHeight,
      autoHeight,
      zEave,
      roofType: (raw && validRoofs.includes(raw.roofType)) ? raw.roofType : 'skillion',
      pitchDeg: raw && Number.isFinite(Number(raw.pitchDeg)) ? Math.max(0, Math.min(35, Number(raw.pitchDeg))) : 10,
      dirDeg: raw && Number.isFinite(Number(raw.dirDeg)) ? Number(raw.dirDeg) : 0,
      style: (raw && validStyles.includes(raw.style)) ? raw.style : 'louvre',
      hasPosts: raw && raw.hasPosts !== undefined ? !!raw.hasPosts : true,
      color: (raw && raw.color) || '#9b8266',
      groupId: (raw && raw.groupId) ? String(raw.groupId) : null
    };
  }

  function computeCanopyElevation(canopy) {
    const e = eng();
    const obb = getTerrainModOBB(canopy);
    let maxSup = -Infinity;
    let minSup = Infinity;
    for (const p of (canopy.pts || [])) {
      const sz = e && e.getSupportSurfaceZ ? e.getSupportSurfaceZ(p.x, p.y) : 1975;
      if (sz > maxSup) maxSup = sz;
      if (sz < minSup) minSup = sz;
    }
    const cSz = e && e.getSupportSurfaceZ ? e.getSupportSurfaceZ(obb.cx, obb.cy) : 1975;
    if (cSz > maxSup) maxSup = cSz;
    if (cSz < minSup) minSup = cSz;
    if (!Number.isFinite(maxSup)) { maxSup = 1975; minSup = 1975; }
    const zEave = canopy.autoHeight !== false ? (maxSup + (canopy.clearHeight || 3.2)) : (Number(canopy.zEave) || (maxSup + 3.2));
    const t = Math.tan(((canopy.pitchDeg || 0) * Math.PI) / 180);
    const span = (canopy.dirDeg === 90 || canopy.dirDeg === 270) ? obb.w : obb.d;
    const rise = canopy.roofType === 'flat' ? 0 : (canopy.roofType === 'gable' ? span * 0.5 * t : span * t);
    return { baseZ: maxSup, minSupportZ: minSup, zEave, zPeak: zEave + rise, rise, obb };
  }

  function getCanopyRiseAtWorld(canopy, wx, wy, preInfo = null) {
    if (!canopy || canopy.roofType === 'flat') return 0;
    const info = preInfo || computeCanopyElevation(canopy);
    if (!info || info.rise <= 0.005) return 0;
    const obb = info.obb;
    const cRot = Math.cos(obb.rot || 0);
    const sRot = Math.sin(obb.rot || 0);
    const lu = (wx - obb.cx) * cRot + (wy - obb.cy) * sRot;
    const lv = -(wx - obb.cx) * sRot + (wy - obb.cy) * cRot;
    const dir = ((Math.round((Number(canopy.dirDeg) || 0) / 90) * 90) % 360 + 360) % 360;
    const useU = (dir === 90 || dir === 270);
    const coord = useU ? lu : lv;
    const span = Math.max(0.5, useU ? obb.w : obb.d);
    if (canopy.roofType === 'gable') {
      return Math.max(0, (1 - Math.abs(coord) / (span * 0.5)) * info.rise);
    }
    // Skillion matches Building Mass roof slope-down direction convention:
    // 0 -> drops toward +lv (Back); 180 -> drops toward -lv (Front);
    // 90 -> drops toward +lu (Right); 270 -> drops toward -lu (Left)
    const frac = Math.max(0, Math.min(1, (coord + span * 0.5) / span));
    return (dir === 0 || dir === 90) ? (1 - frac) * info.rise : frac * info.rise;
  }

  function sliceCanopyWithPlane(canopy, plane, projDepth = 18) {
    const sl = _slicePolySpansWithPlane(canopy && canopy.pts, plane, projDepth);
    if (!sl) return null;
    const info = computeCanopyElevation(canopy);
    return {
      canopy,
      kind: sl.kind,
      spans: sl.spans,
      sMin: sl.sMin,
      sMax: sl.sMax,
      zEave: info.zEave,
      zPeak: info.zPeak,
      rise: info.rise,
      obb: info.obb,
      info
    };
  }

  window.GROUNDWORK_SITE_TOOLS = {
    rectContainsAllPoints,
    rectIntersectsSegment,
    rectIntersectsPolygon,
    getPolygonStats,
    normalizeTerrainMod,
    getTerrainModOBB,
    buildMonolithicRetainingWallData,
    computeTerrainModEarthwork,
    sliceTerrainModWithPlane,
    normalizeCirculation,
    getCirculationCorners,
    pointInCirculation,
    findAdjacentSupportZ,
    computeCirculationProfile,
    computeCirculationEarthwork,
    sliceCirculationWithPlane,
    normalizeWaterway,
    normalizeWaterNode,
    closestPointOnPolyline,
    computeWaterwayProfile,
    isWetSpace,
    getWetSpaceDailyL,
    computeRainwaterAnalysis,
    generateSuggestedWaterChain,
    KOTAGIRI_LOC,
    formatDayOfYear,
    formatHourIST,
    computeSolarPosition,
    computeSunAnalysis,
    normalizePlacedTree,
    normalizeSlab,
    sliceSlabWithPlane,
    normalizeCanopy,
    computeCanopyElevation,
    getCanopyRiseAtWorld,
    sliceCanopyWithPlane
  };
})();
