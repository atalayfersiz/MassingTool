/* 3D Viewport: Real Kotagiri Terrain, XYZ Volume Editing, Cut & Fill Prisms, Rhino Clipping Plane & 3D Dimensions */
(function () {
  class View3D {
    constructor(container, labelLayer, api) {
      this.container = container;
      this.labelLayer = labelLayer;
      this.api = api;

      this.site = window.GROUNDWORK_SITE;
      this.zDatum = this.site.meta.zDatum;

      this.scene = new THREE.Scene();
      this.scene.background = new THREE.Color(0xf4f1ea);

      const w = Math.max(200, container.clientWidth);
      const h = Math.max(200, container.clientHeight);
      const aspect = w / h;
      this.perspCamera = new THREE.PerspectiveCamera(44, aspect, 0.5, 1600);
      this.orthoHalfH = 52;
      this.orthoCamera = new THREE.OrthographicCamera(
        -this.orthoHalfH * aspect,
        this.orthoHalfH * aspect,
        this.orthoHalfH,
        -this.orthoHalfH,
        -900,
        2400
      );
      this.projectionMode = 'perspective';
      this.camera = this.perspCamera;
      const sb = this.site.meta.siteBounds;
      const cx = (sb.minX + sb.maxX) * 0.5;
      const cy = (sb.minY + sb.maxY) * 0.5;
      const cz = (sb.minZ + sb.maxZ) * 0.5 - this.zDatum;
      this.camera.position.set(cx + 68, cz + 56, -cy + 78);

      this.renderer = new THREE.WebGLRenderer({
        antialias: true,
        preserveDrawingBuffer: true
      });
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      this.renderer.setSize(w, h);
      this.renderer.localClippingEnabled = true;
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      container.insertBefore(this.renderer.domElement, labelLayer);

      this.orbit = new THREE.OrbitControls(this.camera, this.renderer.domElement);
      this.orbit.enableDamping = true;
      this.orbit.dampingFactor = 0.08;
      this.orbit.target.set(cx, cz, -cy);
      this.orbit.maxPolarAngle = Math.PI * 0.495;
      this.orbit.mouseButtons = { LEFT: null, MIDDLE: THREE.MOUSE.PAN, RIGHT: THREE.MOUSE.ROTATE };
      this.orbit.update();

      this.transform = new THREE.TransformControls(this.camera, this.renderer.domElement);
      this.transform.setMode('translate');
      this.transform.setSize(0.85);
      this.scene.add(this.transform);

      this.clipPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 1e6);
      this.activeClipPlanes = [this.clipPlane];

      this.raycaster = new THREE.Raycaster();
      this.pointerNDC = new THREE.Vector2();
      this.isTransforming = false;
      this.transformOrig = null;
      this.dimDraft = null;
      this.pointerDownPos = null;
      this._selectionPivot = null;
      this._rmbOrbit = null;
      this._lastOrbitSelKey = '';
      this._lastPivotPos = null;
      this._syncedTerrainVersion = -1;
      this._altHeld = false;
      this._spaceHeld = false;
      this._panDrag = null;
      this._touchNav = null;
      this._wheelSession = { mode: null, lastTs: 0 };
      this.isolatedEdit = null;
      this._isoDrag = null;
      this.isoHandleMeshes = [];
      this.isoHandleGroup = new THREE.Group();
      this.boxSelectMode = false;
      this._boxDrag = null;

      this.volumeGroups = new Map();
      this.terrainModGroups = new Map();
      this.circGroups = new Map();
      this.placedTreeGroups = new Map();
      this.slabGroups = new Map();
      this.canopyGroups = new Map();
      this.terrainModPickers = [];
      this.circPickers = [];
      this.placedTreePickers = [];
      this.slabPickers = [];
      this.canopyPickers = [];
      this.activeCircLiftEnd = null;
      this.circEndProxy = new THREE.Object3D();
      this.earthworkGroup = new THREE.Group();
      this.volumePostsGroup = new THREE.Group();
      this.terrainCutPatchGroup = new THREE.Group();
      this.terrainModGroup = new THREE.Group();
      this.circulationGroup = new THREE.Group();
      this.slabsGroup = new THREE.Group();
      this.canopiesGroup = new THREE.Group();
      this.placedTreesGroup = new THREE.Group();
      this.snapGuideGroup = new THREE.Group();
      this.rainGroup = new THREE.Group();
      this.waterSystemGroup = new THREE.Group();
      this.clipCapGroup = new THREE.Group();
      this.sunGroup = new THREE.Group();
      this.dimGroup = new THREE.Group();
      this.labelEls = new Map();
      this.dimLabelEls = [];

      this._needsRender = true;
      this._lastCamSig = '';
      this._ewSig = '';
      this._postsSig = '';
      this._modSig = '';
      this._circSig = '';
      this._slabSig = '';
      this._canopySig = '';
      this._treeSig = '';
      this._rainSig = '';
      this._waterSig = '';
      this._clipCapSig = '';
      this._sunSig = '';
      this._dimSig = '';
      this._lastModTargets = new Map();
      this._lastCircTargets = new Map();
      this._lastSlabTargets = new Map();
      this._lastCanopyTargets = new Map();
      this._appliedRenderMode = null;

      this._setupLights();
      this._buildSiteEnvironment();
      this._buildClipFrame();
      this.scene.add(this.terrainCutPatchGroup);
      this.scene.add(this.terrainModGroup);
      this.scene.add(this.circulationGroup);
      this.scene.add(this.slabsGroup);
      this.scene.add(this.canopiesGroup);
      this.scene.add(this.placedTreesGroup);
      this.scene.add(this.clipCapGroup);
      this.scene.add(this.earthworkGroup);
      this.scene.add(this.volumePostsGroup);
      this.scene.add(this.snapGuideGroup);
      this.scene.add(this.rainGroup);
      this.scene.add(this.waterSystemGroup);
      this.scene.add(this.sunGroup);
      this.scene.add(this.dimGroup);
      this.scene.add(this.isoHandleGroup);
      this.scene.add(this.circEndProxy);

      this._bindEvents();
      this._animate();
    }

    toThree(x, y, z) {
      return new THREE.Vector3(x, z - this.zDatum, -y);
    }

    fromThree(v) {
      return { x: v.x, y: -v.z, z: v.y + this.zDatum };
    }

    _setupLights() {
      this.hemiLight = new THREE.HemisphereLight(0xfffdf8, 0x9b9588, 0.78);
      this.scene.add(this.hemiLight);

      this.dirLight = new THREE.DirectionalLight(0xfff8ed, 0.72);
      this.dirLight.position.set(110, 180, 95);
      this.dirLight.castShadow = true;
      this.dirLight.shadow.mapSize.set(2048, 2048);
      this.dirLight.shadow.camera.left = -150;
      this.dirLight.shadow.camera.right = 150;
      this.dirLight.shadow.camera.top = 150;
      this.dirLight.shadow.camera.bottom = -150;
      this.dirLight.shadow.camera.near = 20;
      this.dirLight.shadow.camera.far = 450;
      this.dirLight.shadow.bias = -0.0005;
      this.dirLight.shadow.normalBias = 0.03;
      this.scene.add(this.dirLight);
      this.scene.add(this.dirLight.target);

      this.fillLight = new THREE.DirectionalLight(0xeef3f7, 0.25);
      this.fillLight.position.set(-100, 80, -120);
      this.scene.add(this.fillLight);
    }

    _buildSiteEnvironment() {
      const hf = this.site.heightfield;
      const nx = hf.nx;
      const ny = hf.ny;
      const positions = new Float32Array(nx * ny * 3);
      const colors = new Float32Array(nx * ny * 3);
      const zMin = this.site.meta.zMin;
      const zSpan = Math.max(1, this.site.meta.zMax - zMin);

      for (let iy = 0; iy < ny; iy++) {
        const wy = hf.minY + iy * hf.cellSize;
        for (let ix = 0; ix < nx; ix++) {
          const wx = hf.minX + ix * hf.cellSize;
          const idx = iy * nx + ix;
          const wz = hf.z[idx];
          positions[idx * 3] = wx;
          positions[idx * 3 + 1] = wz - this.zDatum;
          positions[idx * 3 + 2] = -wy;

          // Subtle muted elevation gradient (valley moss-grey -> upper warm stone)
          const t = Math.max(0, Math.min(1, (wz - zMin) / zSpan));
          colors[idx * 3] = 0.76 + t * 0.14;
          colors[idx * 3 + 1] = 0.76 + t * 0.11;
          colors[idx * 3 + 2] = 0.69 + t * 0.11;
        }
      }

      this._baseTerrainIndices = this._buildAdaptiveTerrainIndices(hf.z, null);
      const geom = new THREE.BufferGeometry();
      geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      geom.setAttribute('color', new THREE.BufferAttribute(colors, 3));
      geom.setIndex(new THREE.Uint32BufferAttribute(this._baseTerrainIndices, 1));
      geom.computeVertexNormals();

      this.terrainMat = new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.92,
        metalness: 0.02,
        side: THREE.DoubleSide,
        transparent: false,
        opacity: 1.0,
        clippingPlanes: this.activeClipPlanes
      });
      this.terrainMesh = new THREE.Mesh(geom, this.terrainMat);
      this.terrainMesh.receiveShadow = true;
      this.scene.add(this.terrainMesh);

      // Contours in 3D
      this.contoursGroup = new THREE.Group();
      this.contourMat = new THREE.LineBasicMaterial({
        color: 0x7c7465,
        transparent: true,
        opacity: 0.55,
        clippingPlanes: this.activeClipPlanes
      });
      for (const c5 of (this.site.contours5m || [])) {
        const pts = c5.pts.map(p => this.toThree(p[0], p[1], p[2] + 0.08));
        if (c5.closed && pts.length > 1) pts.push(pts[0].clone());
        const g = new THREE.BufferGeometry().setFromPoints(pts);
        this.contoursGroup.add(new THREE.Line(g, this.contourMat));
      }
      this.scene.add(this.contoursGroup);

      // Site Boundary Projected onto Terrain (draped polyline + vertical visibility curtain)
      this.boundaryGroup = new THREE.Group();
      this.boundaryMat = new THREE.LineBasicMaterial({
        color: 0x22201d,
        clippingPlanes: this.activeClipPlanes
      });
      this.boundaryRibbonMat = new THREE.MeshBasicMaterial({
        color: 0x22201d,
        transparent: true,
        opacity: 0.36,
        side: THREE.DoubleSide,
        depthWrite: false,
        clippingPlanes: this.activeClipPlanes
      });
      this._rebuildProjectedBoundary();
      this.scene.add(this.boundaryGroup);

      // Roads & Waterways in 3D
      this.roadsGroup = new THREE.Group();
      this.roadMat = new THREE.LineBasicMaterial({
        color: 0x999080,
        clippingPlanes: this.activeClipPlanes
      });
      for (const ra of (this.site.roadAxes || [])) {
        const pts = ra.pts.map(p => {
          const gz = window.GROUNDWORK_ENGINE.getGroundZ(p[0], p[1]);
          return this.toThree(p[0], p[1], Math.max(p[2], gz) + 0.14);
        });
        this.roadsGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), this.roadMat));
      }
      this.scene.add(this.roadsGroup);

      this.waterwaysGroup = new THREE.Group();
      this.waterMat = new THREE.LineBasicMaterial({
        color: 0x6187a0,
        clippingPlanes: this.activeClipPlanes
      });
      for (const ww of (this.site.waterways || [])) {
        const pts = ww.pts.map(p => {
          const gz = window.GROUNDWORK_ENGINE.getGroundZ(p[0], p[1]);
          return this.toThree(p[0], p[1], Math.max(p[2], gz) + 0.18);
        });
        this.waterwaysGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), this.waterMat));
      }
      this.scene.add(this.waterwaysGroup);

      // Context Buildings (split outside vs inside plot boundary)
      this.buildingsGroup = new THREE.Group();
      this.plotBuildingsGroup = new THREE.Group();
      this.bldgMat = new THREE.MeshStandardMaterial({
        color: 0xd9d3c7,
        roughness: 0.88,
        metalness: 0.02,
        side: THREE.DoubleSide,
        clippingPlanes: this.activeClipPlanes
      });
      this.bldgEdgeMat = new THREE.LineBasicMaterial({
        color: 0x9c9587,
        transparent: true,
        opacity: 0.45,
        clippingPlanes: this.activeClipPlanes
      });
      for (const b of (this.site.buildings || [])) {
        if (!b.v || !b.i || !b.i.length) continue;
        const pos = new Float32Array(b.v.length);
        for (let k = 0; k < b.v.length; k += 3) {
          pos[k] = b.v[k];
          pos[k + 1] = b.v[k + 2] - this.zDatum;
          pos[k + 2] = -b.v[k + 1];
        }
        const bg = new THREE.BufferGeometry();
        bg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        bg.setIndex(b.i);
        bg.computeVertexNormals();
        const mesh = new THREE.Mesh(bg, this.bldgMat);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        const edges = new THREE.LineSegments(new THREE.EdgesGeometry(bg, 25), this.bldgEdgeMat);
        const targetGrp = window.GROUNDWORK_ENGINE.isBuildingInsidePlot(b)
          ? this.plotBuildingsGroup
          : this.buildingsGroup;
        targetGrp.add(mesh);
        targetGrp.add(edges);
      }
      this.scene.add(this.buildingsGroup);
      this.scene.add(this.plotBuildingsGroup);

      // Trees (InstancedMesh trunks + crowns)
      this.treesGroup = new THREE.Group();
      const trees = this.site.trees || [];
      if (trees.length > 0) {
        const crownGeom = new THREE.SphereGeometry(1, 8, 6);
        const crownMat = new THREE.MeshStandardMaterial({
          color: 0x7e9478,
          roughness: 0.9,
          transparent: true,
          opacity: 0.48,
          depthWrite: false,
          clippingPlanes: this.activeClipPlanes
        });
        this.treeCrownMat = crownMat;
        const inst = new THREE.InstancedMesh(crownGeom, crownMat, trees.length);
        this.siteTreeInst = inst;
        const dummy = new THREE.Object3D();
        trees.forEach((t, idx) => {
          const [tx, ty, tz, th, tr] = t;
          const r = Math.max(1.4, Math.min(6.5, tr));
          const h = Math.max(3.5, Math.min(22, th));
          dummy.position.set(tx, tz - this.zDatum + h * 0.55, -ty);
          dummy.scale.set(r, h * 0.45, r);
          dummy.updateMatrix();
          inst.setMatrixAt(idx, dummy.matrix);
        });
        inst.instanceMatrix.needsUpdate = true;
        this.treesGroup.add(inst);
      }
      this.scene.add(this.treesGroup);
    }

    _buildClipFrame() {
      this.clipFrameGroup = new THREE.Group();
      this.clipFillMat = new THREE.MeshBasicMaterial({
        color: 0x22201d,
        transparent: true,
        opacity: 0.06,
        side: THREE.DoubleSide,
        depthWrite: false
      });
      this.clipEdgeMat = new THREE.LineBasicMaterial({ color: 0x22201d, transparent: true, opacity: 0.6 });
      this._clipFrameSig = '';
      this._rebuildClipFrameGeometry(null, null);
      this.scene.add(this.clipFrameGroup);
    }

    _rebuildClipFrameGeometry(plane, basis) {
      const kind = (plane && plane.kind) || 'straight';
      const ptsW = (kind !== 'straight' && basis && Array.isArray(basis.polylineWorld) && basis.polylineWorld.length >= 2)
        ? basis.polylineWorld
        : null;
      const gzMid = basis ? window.GROUNDWORK_ENGINE.getGroundZ(basis.cx || 0, basis.cy || 0) : 1970;
      const yMid = gzMid - this.zDatum + 6;
      const sig = ptsW
        ? `${kind}|${yMid.toFixed(1)}|` + ptsW.map(p => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(';')
        : 'straight';
      if (this._clipFrameSig === sig) return;
      this._clipFrameSig = sig;

      while (this.clipFrameGroup.children.length) {
        const ch = this.clipFrameGroup.children.pop();
        if (ch.geometry) ch.geometry.dispose();
      }

      if (!ptsW) {
        const planeGeom = new THREE.PlaneGeometry(140, 56);
        this.clipFrameGroup.add(new THREE.Mesh(planeGeom, this.clipFillMat));
        this.clipFrameGroup.add(new THREE.LineSegments(new THREE.EdgesGeometry(planeGeom), this.clipEdgeMat));
        return;
      }

      const yBot = yMid - 28;
      const yTop = yMid + 28;
      const triVerts = [];
      const lineVerts = [];
      for (let i = 0; i < ptsW.length - 1; i++) {
        const a = ptsW[i], b = ptsW[i + 1];
        const x1 = a.x, z1 = -a.y;
        const x2 = b.x, z2 = -b.y;
        triVerts.push(
          x1, yBot, z1, x2, yBot, z2, x2, yTop, z2,
          x1, yBot, z1, x2, yTop, z2, x1, yTop, z1
        );
        lineVerts.push(
          x1, yTop, z1, x2, yTop, z2,
          x1, yBot, z1, x2, yBot, z2,
          x1, yBot, z1, x1, yTop, z1
        );
      }
      const last = ptsW[ptsW.length - 1];
      lineVerts.push(last.x, yBot, -last.y, last.x, yTop, -last.y);

      const ribbonGeom = new THREE.BufferGeometry();
      ribbonGeom.setAttribute('position', new THREE.Float32BufferAttribute(triVerts, 3));
      ribbonGeom.computeVertexNormals();
      this.clipFrameGroup.add(new THREE.Mesh(ribbonGeom, this.clipFillMat));

      const edgeGeom = new THREE.BufferGeometry();
      edgeGeom.setAttribute('position', new THREE.Float32BufferAttribute(lineVerts, 3));
      this.clipFrameGroup.add(new THREE.LineSegments(edgeGeom, this.clipEdgeMat));
    }

    _applyTheme(isDark, isArctic = false) {
      const themeKey = `${isDark ? 1 : 0}|${isArctic ? 1 : 0}`;
      if (this.currentTheme === themeKey) return;
      this.currentTheme = themeKey;

      if (isArctic) {
        this.scene.background.setHex(0xf4f6f9);
        this.scene.fog = new THREE.Fog(0xf4f6f9, 260, 720);
        if (this.terrainMat) {
          this.terrainMat.vertexColors = false;
          this.terrainMat.color.setHex(0xebedf0);
          this.terrainMat.roughness = 0.96;
          this.terrainMat.metalness = 0.0;
          this.terrainMat.needsUpdate = true;
        }
        if (this.contourMat) {
          this.contourMat.color.setHex(0xbec4cc);
          this.contourMat.opacity = 0.42;
        }
        if (this.boundaryMat) this.boundaryMat.color.setHex(0x555c66);
        if (this.boundaryRibbonMat) {
          this.boundaryRibbonMat.color.setHex(0x666e78);
          this.boundaryRibbonMat.opacity = 0.16;
        }
        if (this.roadMat) this.roadMat.color.setHex(0xd2d6dc);
        if (this.waterMat) this.waterMat.color.setHex(0x9aa9b8);
        if (this.bldgMat) {
          this.bldgMat.color.setHex(0xe2e5e9);
          this.bldgMat.roughness = 0.95;
          this.bldgMat.metalness = 0.0;
        }
        if (this.bldgEdgeMat) {
          this.bldgEdgeMat.color.setHex(0xb4bac4);
          this.bldgEdgeMat.opacity = 0.35;
        }
        if (this.treeCrownMat) {
          this.treeCrownMat.color.setHex(0xe5e8ed);
          this.treeCrownMat.roughness = 0.95;
          this.treeCrownMat.opacity = 0.72;
          this.treeCrownMat.depthWrite = true;
          this.treeCrownMat.needsUpdate = true;
        }
        if (this.siteTreeInst) {
          this.siteTreeInst.castShadow = true;
          this.siteTreeInst.receiveShadow = true;
        }
        if (this.clipFillMat) this.clipFillMat.color.setHex(0x3a4048);
        if (this.clipEdgeMat) this.clipEdgeMat.color.setHex(0x2a2f36);
        if (this.hemiLight) {
          this.hemiLight.color.setHex(0xffffff);
          this.hemiLight.groundColor.setHex(0xc8d0da);
          this.hemiLight.intensity = 0.92;
        }
        if (this.dirLight) {
          this.dirLight.color.setHex(0xffffff);
          this.dirLight.intensity = 0.78;
        }
        if (this.fillLight) {
          this.fillLight.color.setHex(0xe8eff8);
          this.fillLight.intensity = 0.34;
        }
        return;
      }

      this.scene.fog = null;
      this.scene.background.setHex(isDark ? 0x181715 : 0xf4f1ea);
      if (this.terrainMat) {
        this.terrainMat.vertexColors = true;
        this.terrainMat.color.setHex(isDark ? 0x4b4842 : 0xffffff);
        this.terrainMat.roughness = 0.92;
        this.terrainMat.metalness = 0.02;
        this.terrainMat.needsUpdate = true;
      }
      if (this.contourMat) {
        this.contourMat.color.setHex(isDark ? 0xa49c8d : 0x7c7465);
        this.contourMat.opacity = 0.55;
      }
      if (this.boundaryMat) this.boundaryMat.color.setHex(isDark ? 0xe6e1d6 : 0x22201d);
      if (this.boundaryRibbonMat) {
        this.boundaryRibbonMat.color.setHex(isDark ? 0xe6e1d6 : 0x22201d);
        this.boundaryRibbonMat.opacity = 0.36;
      }
      if (this.roadMat) this.roadMat.color.setHex(isDark ? 0x787166 : 0x999080);
      if (this.waterMat) this.waterMat.color.setHex(isDark ? 0x78a5c2 : 0x6187a0);
      if (this.bldgMat) {
        this.bldgMat.color.setHex(isDark ? 0x3d3b36 : 0xd9d3c7);
        this.bldgMat.roughness = 0.88;
        this.bldgMat.metalness = 0.02;
      }
      if (this.bldgEdgeMat) {
        this.bldgEdgeMat.color.setHex(isDark ? 0x6c675d : 0x9c9587);
        this.bldgEdgeMat.opacity = 0.45;
      }
      if (this.treeCrownMat) {
        this.treeCrownMat.color.setHex(0x7e9478);
        this.treeCrownMat.roughness = 0.9;
        this.treeCrownMat.opacity = 0.48;
        this.treeCrownMat.depthWrite = false;
        this.treeCrownMat.needsUpdate = true;
      }
      if (this.siteTreeInst) {
        this.siteTreeInst.castShadow = false;
        this.siteTreeInst.receiveShadow = false;
      }
      if (this.clipFillMat) this.clipFillMat.color.setHex(isDark ? 0xe6e1d6 : 0x22201d);
      if (this.clipEdgeMat) this.clipEdgeMat.color.setHex(isDark ? 0xdcd6ca : 0x22201d);
      if (this.hemiLight) {
        this.hemiLight.color.setHex(0xfffdf8);
        this.hemiLight.groundColor.setHex(0x9b9588);
        this.hemiLight.intensity = isDark ? 0.65 : 0.78;
      }
      if (this.dirLight) {
        this.dirLight.color.setHex(0xfff8ed);
        this.dirLight.intensity = isDark ? 0.68 : 0.72;
      }
      if (this.fillLight) {
        this.fillLight.color.setHex(0xeef3f7);
        this.fillLight.intensity = 0.25;
      }
    }

    _applyRenderMode(state) {
      const mode = (state && state.renderMode) || 'presentation';
      const isArctic = !!(state && state.view3dDisplayMode === 'arctic');
      const maxDpr = mode === 'performance' ? 1.25 : 2;
      const targetDpr = Math.min(window.devicePixelRatio || 1, maxDpr);
      if (Math.abs((this.renderer.getPixelRatio() || 1) - targetDpr) > 0.05) {
        this.renderer.setPixelRatio(targetDpr);
        const w = this.container.clientWidth;
        const h = this.container.clientHeight;
        if (w >= 4 && h >= 4) this.renderer.setSize(w, h);
        this._needsRender = true;
      }
      const wantShadows = isArctic || mode !== 'performance' || !!(state && state.layers && state.layers.sun);
      const wantSize = (isArctic || mode !== 'performance') ? 2048 : 1024;
      if (this.renderer.shadowMap.enabled !== wantShadows) {
        this.renderer.shadowMap.enabled = wantShadows;
        this.renderer.shadowMap.needsUpdate = true;
        this._needsRender = true;
      }
      if (this.dirLight && this.dirLight.shadow && this.dirLight.shadow.mapSize.x !== wantSize) {
        this.dirLight.shadow.mapSize.set(wantSize, wantSize);
        if (this.dirLight.shadow.map) {
          this.dirLight.shadow.map.dispose();
          this.dirLight.shadow.map = null;
        }
        this.dirLight.shadow.needsUpdate = true;
        this._needsRender = true;
      }
      this._appliedRenderMode = mode;
    }

    _buildAdaptiveTerrainIndices(zArr, cellMarked) {
      const hf = this.site.heightfield;
      const nx = hf.nx;
      const ny = hf.ny;
      const nCellsX = nx - 1;
      const nCellsY = ny - 1;
      const indices = [];
      for (let iy = 0; iy < nCellsY; iy++) {
        const cRow = iy * nCellsX;
        const vRow = iy * nx;
        const nRow = (iy + 1) * nx;
        for (let ix = 0; ix < nCellsX; ix++) {
          if (cellMarked && cellMarked[cRow + ix]) continue;
          const a = vRow + ix;
          const b = a + 1;
          const c = nRow + ix + 1;
          const d = nRow + ix;
          const diffAC = Math.abs(zArr[a] - zArr[c]);
          const diffBD = Math.abs(zArr[b] - zArr[d]);
          if (diffBD < diffAC) {
            indices.push(a, b, d, b, c, d);
          } else {
            indices.push(a, b, c, a, c, d);
          }
        }
      }
      return new Uint32Array(indices);
    }

    _rebuildProjectedBoundary() {
      if (!this.boundaryGroup) return;
      while (this.boundaryGroup.children.length) {
        const ch = this.boundaryGroup.children.pop();
        if (ch.geometry) ch.geometry.dispose();
      }
      const bnd = this.site.siteBoundary;
      if (!bnd || bnd.length < 3) return;
      const eng = window.GROUNDWORK_ENGINE;
      const dense = [];
      const n = bnd.length;
      for (let i = 0; i < n; i++) {
        const a = bnd[i];
        const b = bnd[(i + 1) % n];
        const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const steps = Math.max(1, Math.ceil(segLen / 1.0));
        for (let k = 0; k < steps; k++) {
          const t = k / steps;
          const wx = a[0] + (b[0] - a[0]) * t;
          const wy = a[1] + (b[1] - a[1]) * t;
          const gz = eng.getPadGroundZ ? eng.getPadGroundZ(wx, wy) : eng.getGroundZ(wx, wy);
          dense.push({ x: wx, y: wy, z: gz });
        }
      }
      if (dense.length < 3) return;
      dense.push({ ...dense[0] });

      const topPts = dense.map(p => this.toThree(p.x, p.y, p.z + 0.30));
      this.boundaryGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(topPts), this.boundaryMat));

      const ribPos = [];
      for (let i = 0; i < dense.length - 1; i++) {
        const p0 = dense[i], p1 = dense[i + 1];
        const yB0 = p0.z - this.zDatum - 0.12;
        const yT0 = p0.z - this.zDatum + 0.34;
        const yB1 = p1.z - this.zDatum - 0.12;
        const yT1 = p1.z - this.zDatum + 0.34;
        ribPos.push(
          p0.x, yB0, -p0.y, p1.x, yB1, -p1.y, p1.x, yT1, -p1.y,
          p0.x, yB0, -p0.y, p1.x, yT1, -p1.y, p0.x, yT0, -p0.y
        );
      }
      const rGeom = new THREE.BufferGeometry();
      rGeom.setAttribute('position', new THREE.Float32BufferAttribute(ribPos, 3));
      this.boundaryGroup.add(new THREE.Mesh(rGeom, this.boundaryRibbonMat));
    }

    _applyLayerColors(state, isDark, isArctic = false) {
      if (isArctic) return;
      if (!this.api.getLayerColor) return;
      const cContour = this.api.getLayerColor('contours');
      const cBoundary = this.api.getLayerColor('siteBoundary');
      const cRoads = this.api.getLayerColor('roads');
      const cWater = this.api.getLayerColor('waterways');
      const cBldg = this.api.getLayerColor('buildings');
      const cTrees = this.api.getLayerColor('trees');
      const cTerrain = this.api.getLayerColor('terrain');
      const cSec = this.api.getLayerColor('sectionLine');
      if (this.terrainMat && cTerrain) this.terrainMat.color.set(cTerrain);
      if (this.contourMat && cContour) this.contourMat.color.set(cContour);
      if (this.boundaryMat && cBoundary) this.boundaryMat.color.set(cBoundary);
      if (this.boundaryRibbonMat && cBoundary) this.boundaryRibbonMat.color.set(cBoundary);
      if (this.roadMat && cRoads) this.roadMat.color.set(cRoads);
      if (this.waterMat && cWater) this.waterMat.color.set(cWater);
      if (this.bldgMat && cBldg) this.bldgMat.color.set(cBldg);
      if (this.treeCrownMat && cTrees) this.treeCrownMat.color.set(cTrees);
      if (cSec) {
        if (this.clipFillMat) this.clipFillMat.color.set(cSec);
        if (this.clipEdgeMat) this.clipEdgeMat.color.set(cSec);
      }
    }

    _getObjOpacity(state) {
      if (state && Number.isFinite(Number(state.objectOpacity))) {
        return Math.max(0.15, Math.min(1.0, Number(state.objectOpacity)));
      }
      return (state && state.layers && state.layers.transparentBubbles === false) ? 1.0 : 0.72;
    }

    _hasMixedSelection(state) {
      if (!state) return false;
      const ms = state.multiSelected || {};
      const nVol = (state.selectedIds || []).length;
      const nT = (ms.terrain || []).length + (state.selectedItem && state.selectedItem.kind === 'terrain' && !(ms.terrain || []).includes(state.selectedItem.id) ? 1 : 0);
      const nC = (ms.circulation || []).length + (state.selectedItem && state.selectedItem.kind === 'circulation' && !(ms.circulation || []).includes(state.selectedItem.id) ? 1 : 0);
      const nSl = (ms.slab || []).length + (state.selectedItem && state.selectedItem.kind === 'slab' && !(ms.slab || []).includes(state.selectedItem.id) ? 1 : 0);
      const nCn = (ms.canopy || []).length + (state.selectedItem && state.selectedItem.kind === 'canopy' && !(ms.canopy || []).includes(state.selectedItem.id) ? 1 : 0);
      const total = nVol + nT + nC + nSl + nCn;
      if (total < 2) return false;
      const kinds = (nVol > 0 ? 1 : 0) + (nT > 0 ? 1 : 0) + (nC > 0 ? 1 : 0) + (nSl > 0 ? 1 : 0) + (nCn > 0 ? 1 : 0);
      return kinds >= 2 || nT > 1 || nC > 1 || nSl > 1 || nCn > 1;
    }

    _getSelectionPivot3D(state) {
      if (!state) return null;
      const eng = window.GROUNDWORK_ENGINE;
      const siteTools = window.GROUNDWORK_SITE_TOOLS;
      let minX = Infinity, maxX = -Infinity;
      let minY = Infinity, maxY = -Infinity;
      let minZ = Infinity, maxZ = -Infinity;
      let count = 0;
      let primaryLabel = '';

      const expandBox = (cx, cy, cz, hw, hh, hd) => {
        if (cx - hw < minX) minX = cx - hw;
        if (cx + hw > maxX) maxX = cx + hw;
        if (cy - hh < minY) minY = cy - hh;
        if (cy + hh > maxY) maxY = cy + hh;
        if (cz - hd < minZ) minZ = cz - hd;
        if (cz + hd > maxZ) maxZ = cz + hd;
        count++;
      };

      const ms = state.multiSelected || {};
      const volIds = (ms.volumes && ms.volumes.length) ? ms.volumes : (state.selectedIds || []);
      for (const id of volIds) {
        const vol = this.api.getVolume(id);
        if (!vol) continue;
        if (!primaryLabel) primaryLabel = `${vol.ref || vol.id} ${vol.short}`;
        const dims = eng.getEffectiveDims(vol, state.useGross);
        const roof = eng.getRoofSpec(vol);
        const totalH = dims.totalHeight + eng.getRoofApexRise(dims, roof);
        const c = Math.abs(Math.cos(vol.rot || 0));
        const s = Math.abs(Math.sin(vol.rot || 0));
        expandBox(
          vol.x, vol.zBase + totalH * 0.5 - this.zDatum, -vol.y,
          dims.w * 0.5 * c + dims.d * 0.5 * s, totalH * 0.5, dims.w * 0.5 * s + dims.d * 0.5 * c
        );
      }

      const sel = state.selectedItem;
      const padIds = (ms.terrain && ms.terrain.length) ? ms.terrain : (sel && sel.kind === 'terrain' ? [sel.id] : []);
      for (const id of padIds) {
        const mod = (state.terrainMods || []).find(m => m.id === id);
        if (!mod || !mod.pts || !mod.pts.length) continue;
        if (!primaryLabel) primaryLabel = mod.name || 'Terrain Pad';
        const ew = siteTools.computeTerrainModEarthwork(mod);
        const pz = mod.mode === 'offset' ? (ew.avgOrigZ + (mod.deltaZ || 0)) : mod.targetZ;
        expandBox(ew.cx, pz - this.zDatum, -ew.cy, (ew.maxX - ew.minX) * 0.5, 1.5, (ew.maxY - ew.minY) * 0.5);
      }

      const circIds = (ms.circulation && ms.circulation.length) ? ms.circulation : (sel && sel.kind === 'circulation' ? [sel.id] : []);
      for (const id of circIds) {
        const circ = (state.circulations || []).find(c => c.id === id);
        if (!circ) continue;
        if (!primaryLabel) primaryLabel = circ.name || circ.kind;
        const prof = siteTools.computeCirculationProfile(circ, state.volumes, state.useGross);
        expandBox(circ.x, (prof.minZ + prof.maxZ) * 0.5 - this.zDatum, -circ.y, circ.length * 0.5, 1.5, circ.width * 0.5);
      }

      const slabIds = (ms.slab && ms.slab.length) ? ms.slab : (sel && sel.kind === 'slab' ? [sel.id] : []);
      for (const id of slabIds) {
        const sl = (state.slabs || []).find(s => s.id === id);
        if (!sl || !sl.pts || !sl.pts.length) continue;
        if (!primaryLabel) primaryLabel = sl.name || 'Slab';
        const st = siteTools.getPolygonStats(sl.pts);
        expandBox(st.cx, sl.zTop - this.zDatum, -st.cy, (st.maxX - st.minX) * 0.5, 1.0, (st.maxY - st.minY) * 0.5);
      }

      const canopyIds = (ms.canopy && ms.canopy.length) ? ms.canopy : (sel && sel.kind === 'canopy' ? [sel.id] : []);
      for (const id of canopyIds) {
        const cn = (state.canopies || []).find(c => c.id === id);
        if (!cn || !cn.pts || !cn.pts.length) continue;
        if (!primaryLabel) primaryLabel = cn.name || 'Canopy';
        const info = siteTools.computeCanopyElevation(cn);
        const st = siteTools.getPolygonStats(cn.pts);
        expandBox(st.cx, info.zEave - this.zDatum, -st.cy, (st.maxX - st.minX) * 0.5, 1.5, (st.maxY - st.minY) * 0.5);
      }

      const treeIds = (ms.tree && ms.tree.length) ? ms.tree : (sel && sel.kind === 'tree' ? [sel.id] : []);
      for (const id of treeIds) {
        const tr = (state.placedTrees || []).find(t => t.id === id);
        if (!tr) continue;
        if (!primaryLabel) primaryLabel = tr.name || 'Tree';
        expandBox(tr.x, tr.z + tr.height * 0.4 - this.zDatum, -tr.y, tr.radius, tr.height * 0.4, tr.radius);
      }

      const wnIds = (ms.waternode && ms.waternode.length) ? ms.waternode : (sel && sel.kind === 'waternode' ? [sel.id] : []);
      for (const id of wnIds) {
        const wn = (state.waterNodes || []).find(n => n.id === id);
        if (!wn) continue;
        if (!primaryLabel) primaryLabel = wn.name || wn.kind;
        const gz = eng.getGroundZ(wn.x, wn.y);
        expandBox(wn.x, gz - this.zDatum + 0.6, -wn.y, 2, 1, 2);
      }

      if (count === 0) return null;
      return {
        pivot: new THREE.Vector3((minX + maxX) * 0.5, (minY + maxY) * 0.5, (minZ + maxZ) * 0.5),
        radius: Math.max(4, Math.hypot(maxX - minX, maxY - minY, maxZ - minZ) * 0.5),
        count,
        primaryLabel
      };
    }

    focusSelection(opts = {}) {
      const info = this._getSelectionPivot3D(this.api.getState());
      if (!info) return false;
      const offset = new THREE.Vector3().subVectors(this.camera.position, this.orbit.target);
      if (offset.lengthSq() < 1e-4) offset.set(36, 28, 42);
      if (opts.fitDistance) {
        offset.setLength(Math.max(22, info.radius * 3.0));
      }
      this.orbit.target.copy(info.pivot);
      this.camera.position.copy(info.pivot).add(offset);
      this.orbit.update();
      this._lastPivotPos = info.pivot.clone();
      this._needsRender = true;
      return true;
    }

    setBoxSelectMode(on) {
      this.boxSelectMode = !!on;
      if (this.renderer && this.renderer.domElement) {
        this.renderer.domElement.style.cursor = this.boxSelectMode ? 'crosshair' : 'default';
      }
      const boxEl = document.getElementById('marquee3dBox');
      if (boxEl && !this.boxSelectMode) boxEl.style.display = 'none';
    }

    _syncTerrainMesh() {
      const eng = window.GROUNDWORK_ENGINE;
      const ver = eng.getTerrainVersion ? eng.getTerrainVersion() : 0;
      if (this._syncedTerrainVersion === ver || !this.terrainMesh) return;
      this._syncedTerrainVersion = ver;
      const zArr = eng.getPadHeightfieldZ ? eng.getPadHeightfieldZ() : eng.getGradedHeightfieldZ();
      if (!zArr) return;
      const hf = this.site.heightfield;
      const posAttr = this.terrainMesh.geometry.attributes.position;
      const colAttr = this.terrainMesh.geometry.attributes.color;
      const posArr = posAttr.array;
      const colArr = colAttr.array;
      const zMin = this.site.meta.zMin;
      const zSpan = Math.max(1, this.site.meta.zMax - zMin);
      const nx = hf.nx;
      const ny = hf.ny;
      const total = nx * ny;
      for (let i = 0; i < total; i++) {
        const wz = zArr[i];
        posArr[i * 3 + 1] = wz - this.zDatum;
        const t = Math.max(0, Math.min(1, (wz - zMin) / zSpan));
        colArr[i * 3] = 0.76 + t * 0.14;
        colArr[i * 3 + 1] = 0.76 + t * 0.11;
        colArr[i * 3 + 2] = 0.69 + t * 0.11;
      }
      posAttr.needsUpdate = true;
      colAttr.needsUpdate = true;

      while (this.terrainCutPatchGroup.children.length) {
        const ch = this.terrainCutPatchGroup.children.pop();
        if (ch.geometry) ch.geometry.dispose();
      }

      const cutouts = eng.getActiveCircCutouts ? eng.getActiveCircCutouts() : [];
      const rawMods = eng.getActiveTerrainMods ? eng.getActiveTerrainMods() : [];

      // Prepare exact polygon descriptors for sharp terrain pads (batterSlope <= 0.15)
      const makeEdgePlanes = (polyArr) => {
        const planes = [];
        const m = polyArr.length;
        for (let i = 0; i < m; i++) {
          const a = polyArr[i];
          const b = polyArr[(i + 1) % m];
          const dx = b[0] - a[0];
          const dy = b[1] - a[1];
          const len = Math.hypot(dx, dy);
          if (len < 1e-6) continue;
          const nx = -dy / len;
          const ny = dx / len;
          planes.push((p) => (p[0] - a[0]) * nx + (p[1] - a[1]) * ny);
        }
        return planes;
      };
      const earClipCCW = (polyArr) => {
        const idx = polyArr.map((_, i) => i);
        const tris = [];
        const cross2 = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
        const ptInTri = (p, a, b, c) =>
          cross2(a, b, p) >= -1e-7 && cross2(b, c, p) >= -1e-7 && cross2(c, a, p) >= -1e-7;
        let guard = idx.length * idx.length + 10;
        while (idx.length > 3 && guard-- > 0) {
          let clipped = false;
          const m = idx.length;
          for (let i = 0; i < m; i++) {
            const iPrev = idx[(i - 1 + m) % m];
            const iCurr = idx[i];
            const iNext = idx[(i + 1) % m];
            const a = polyArr[iPrev], b = polyArr[iCurr], c = polyArr[iNext];
            if (cross2(a, b, c) <= 1e-7) continue;
            let anyIn = false;
            for (let j = 0; j < m; j++) {
              const k = idx[j];
              if (k === iPrev || k === iCurr || k === iNext) continue;
              if (ptInTri(polyArr[k], a, b, c)) { anyIn = true; break; }
            }
            if (!anyIn) {
              tris.push([a, b, c]);
              idx.splice(i, 1);
              clipped = true;
              break;
            }
          }
          if (!clipped) break;
        }
        if (idx.length === 3) {
          tris.push([polyArr[idx[0]], polyArr[idx[1]], polyArr[idx[2]]]);
        }
        return tris;
      };

      const sharpPads = [];
      const slopedPads = [];
      for (const mod of rawMods) {
        if (!mod || !mod.pts || mod.pts.length < 3) continue;
        if (mod.mode === 'terrace' || (Number(mod.batterSlope) || 0) > 0.15) {
          slopedPads.push(mod);
          continue;
        }
        // Clean duplicate consecutive vertices & ensure CCW winding
        const pts = [];
        for (const p of mod.pts) {
          if (!pts.length || Math.hypot(p.x - pts[pts.length - 1][0], p.y - pts[pts.length - 1][1]) > 1e-4) {
            pts.push([p.x, p.y]);
          }
        }
        if (pts.length >= 2 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) <= 1e-4) {
          pts.pop();
        }
        if (pts.length < 3) continue;
        let area2 = 0;
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
        for (let i = 0; i < pts.length; i++) {
          const a = pts[i], b = pts[(i + 1) % pts.length];
          area2 += a[0] * b[1] - b[0] * a[1];
          if (a[0] < minX) minX = a[0];
          if (a[0] > maxX) maxX = a[0];
          if (a[1] < minY) minY = a[1];
          if (a[1] > maxY) maxY = a[1];
        }
        if (Math.abs(area2) < 1e-5) continue;
        if (area2 < 0) pts.reverse();

        let isConvex = true;
        for (let i = 0; i < pts.length; i++) {
          const a = pts[i], b = pts[(i + 1) % pts.length], c = pts[(i + 2) % pts.length];
          if ((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) < -1e-6) {
            isConvex = false;
            break;
          }
        }
        const convexPlaneSets = isConvex
          ? [makeEdgePlanes(pts)]
          : earClipCCW(pts).map(tri => makeEdgePlanes(tri));

        sharpPads.push({
          mod,
          pts,
          ptsObj: pts.map(p => ({ x: p[0], y: p[1] })),
          bbox: { minX, maxX, minY, maxY },
          convexPlaneSets,
          hasWalls: mod.retainingWalls !== false,
          evalZ: (px, py, baseZ) => (mod.mode === 'offset' ? (baseZ + (Number(mod.deltaZ) || 0)) : Number(mod.targetZ))
        });
      }

      if (cutouts.length === 0 && sharpPads.length === 0 && slopedPads.length === 0) {
        const adaptive = this._buildAdaptiveTerrainIndices(zArr, null);
        this.terrainMesh.geometry.setIndex(new THREE.Uint32BufferAttribute(adaptive, 1));
        this._terrainIndexFiltered = true;
        this.terrainMesh.geometry.computeVertexNormals();
        this._rebuildProjectedBoundary();
        return;
      }

      // Skip heightfield cells overlapping cutouts OR straddling sharp pad boundaries and rebuild exact clipped sub-triangles
      const nCellsX = nx - 1;
      const nCellsY = ny - 1;
      const cellMarked = new Uint8Array(nCellsX * nCellsY);
      const cs = hf.cellSize;
      for (const c of cutouts) {
        const bb = c.bbox;
        if (!bb) continue;
        const ix0 = Math.max(0, Math.floor((bb.minX - 0.05 - hf.minX) / cs));
        const ix1 = Math.min(nCellsX - 1, Math.floor((bb.maxX + 0.05 - hf.minX) / cs));
        const iy0 = Math.max(0, Math.floor((bb.minY - 0.05 - hf.minY) / cs));
        const iy1 = Math.min(nCellsY - 1, Math.floor((bb.maxY + 0.05 - hf.minY) / cs));
        for (let iy = iy0; iy <= iy1; iy++) {
          const row = iy * nCellsX;
          for (let ix = ix0; ix <= ix1; ix++) {
            cellMarked[row + ix] = 1;
          }
        }
      }

      const segIntersectsCell = (ax, ay, bx, by, x0, y0, x1, y1) => {
        if (Math.max(ax, bx) < x0 - 1e-5 || Math.min(ax, bx) > x1 + 1e-5 ||
            Math.max(ay, by) < y0 - 1e-5 || Math.min(ay, by) > y1 + 1e-5) return false;
        let t0 = 0, t1 = 1;
        const dx = bx - ax, dy = by - ay;
        const checks = [
          [-dx, ax - x0], [dx, x1 - ax],
          [-dy, ay - y0], [dy, y1 - ay]
        ];
        for (let k = 0; k < 4; k++) {
          const p = checks[k][0], q = checks[k][1];
          if (Math.abs(p) < 1e-12) {
            if (q < -1e-6) return false;
          } else {
            const r = q / p;
            if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; }
            else { if (r < t0) return false; if (r < t1) t1 = r; }
          }
        }
        return t0 <= t1 + 1e-6;
      };

      for (const pad of sharpPads) {
        const bb = pad.bbox;
        const ix0 = Math.max(0, Math.floor((bb.minX - 0.05 - hf.minX) / cs));
        const ix1 = Math.min(nCellsX - 1, Math.floor((bb.maxX + 0.05 - hf.minX) / cs));
        const iy0 = Math.max(0, Math.floor((bb.minY - 0.05 - hf.minY) / cs));
        const iy1 = Math.min(nCellsY - 1, Math.floor((bb.maxY + 0.05 - hf.minY) / cs));
        const polyPts = pad.pts;
        const polyObj = pad.ptsObj;
        const nP = polyPts.length;
        for (let iy = iy0; iy <= iy1; iy++) {
          const y0 = hf.minY + iy * cs;
          const y1 = y0 + cs;
          const row = iy * nCellsX;
          for (let ix = ix0; ix <= ix1; ix++) {
            if (cellMarked[row + ix]) continue;
            const x0 = hf.minX + ix * cs;
            const x1 = x0 + cs;
            const c0 = eng.pointInPolygon(x0, y0, polyObj) ? 1 : 0;
            const c1 = eng.pointInPolygon(x1, y0, polyObj) ? 1 : 0;
            const c2 = eng.pointInPolygon(x1, y1, polyObj) ? 1 : 0;
            const c3 = eng.pointInPolygon(x0, y1, polyObj) ? 1 : 0;
            const inCount = c0 + c1 + c2 + c3;
            if (inCount > 0 && inCount < 4) {
              cellMarked[row + ix] = 1;
              continue;
            }
            for (let k = 0; k < nP; k++) {
              const a = polyPts[k], b = polyPts[(k + 1) % nP];
              if (segIntersectsCell(a[0], a[1], b[0], b[1], x0, y0, x1, y1)) {
                cellMarked[row + ix] = 1;
                break;
              }
            }
          }
        }
      }

      // Also mark cells in sloped pad batter aprons for smooth 3x3 sub-grid grading
      const slopedCellMarked = new Uint8Array(nCellsX * nCellsY);
      for (const sm of slopedPads) {
        if (!sm.pts || sm.pts.length < 3) continue;
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
        for (const p of sm.pts) {
          if (p.x < minX) minX = p.x;
          if (p.x > maxX) maxX = p.x;
          if (p.y < minY) minY = p.y;
          if (p.y > maxY) maxY = p.y;
        }
        const batter = Math.max(0.2, Number(sm.batterSlope) || 2.4);
        const padMargin = batter + cs * 1.1;
        const ix0 = Math.max(0, Math.floor((minX - padMargin - hf.minX) / cs));
        const ix1 = Math.min(nCellsX - 1, Math.floor((maxX + padMargin - hf.minX) / cs));
        const iy0 = Math.max(0, Math.floor((minY - padMargin - hf.minY) / cs));
        const iy1 = Math.min(nCellsY - 1, Math.floor((maxY + padMargin - hf.minY) / cs));
        for (let iy = iy0; iy <= iy1; iy++) {
          const cy = hf.minY + (iy + 0.5) * cs;
          const row = iy * nCellsX;
          for (let ix = ix0; ix <= ix1; ix++) {
            const cx = hf.minX + (ix + 0.5) * cs;
            if (eng.pointInPolygon(cx, cy, sm.pts) || eng.distPointToPolygonEdge(cx, cy, sm.pts) <= padMargin) {
              cellMarked[row + ix] = 1;
              slopedCellMarked[row + ix] = 1;
            }
          }
        }
      }

      const filteredIndices = this._buildAdaptiveTerrainIndices(zArr, cellMarked);
      this.terrainMesh.geometry.setIndex(new THREE.Uint32BufferAttribute(filteredIndices, 1));
      this._terrainIndexFiltered = true;
      this.terrainMesh.geometry.computeVertexNormals();
      this._rebuildProjectedBoundary();

      const clipHalfPlane = (poly, fn, sign) => {
        const out = [];
        const n = poly.length;
        if (n < 3) return out;
        const EPS = 1e-6;
        for (let i = 0; i < n; i++) {
          const a = poly[i];
          const b = poly[(i + 1) % n];
          const fa = fn(a) * sign;
          const fb = fn(b) * sign;
          const inA = fa >= -EPS;
          const inB = fb >= -EPS;
          if (inA && inB) {
            out.push(b);
          } else if (inA && !inB) {
            const denom = fa - fb;
            const t = Math.max(0, Math.min(1, Math.abs(denom) > 1e-9 ? fa / denom : 0.5));
            out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
          } else if (!inA && inB) {
            const denom = fa - fb;
            const t = Math.max(0, Math.min(1, Math.abs(denom) > 1e-9 ? fa / denom : 0.5));
            out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
            out.push(b);
          }
        }
        const clean = [];
        for (const p of out) {
          if (!clean.length || Math.hypot(p[0] - clean[clean.length - 1][0], p[1] - clean[clean.length - 1][1]) > 1e-4) {
            clean.push(p);
          }
        }
        if (clean.length >= 2 && Math.hypot(clean[0][0] - clean[clean.length - 1][0], clean[0][1] - clean[clean.length - 1][1]) <= 1e-4) {
          clean.pop();
        }
        return clean;
      };

      const splitConvexByPlanes = (poly, planes) => {
        let rem = poly;
        const outside = [];
        for (const fn of planes) {
          const pos = clipHalfPlane(rem, fn, +1);
          const neg = clipHalfPlane(rem, fn, -1);
          if (neg.length >= 3) outside.push(neg);
          rem = pos;
          if (rem.length < 3) break;
        }
        return { inside: rem.length >= 3 ? rem : null, outside };
      };

      const splitConvexByCutout = (poly, co) => {
        const planes = [
          (p) => co.halfL - ((p[0] - co.x) * co.cos + (p[1] - co.y) * co.sin),
          (p) => ((p[0] - co.x) * co.cos + (p[1] - co.y) * co.sin) + co.halfL,
          (p) => co.halfW - (-(p[0] - co.x) * co.sin + (p[1] - co.y) * co.cos),
          (p) => (-(p[0] - co.x) * co.sin + (p[1] - co.y) * co.cos) + co.halfW
        ];
        return splitConvexByPlanes(poly, planes);
      };

      const evalOutsideBaseZ = (px, py) => {
        let z = eng.getOriginalGroundZ(px, py);
        for (const sm of slopedPads) {
          if (eng.evalTerrainModZ && sm.mode === 'terrace') {
            z = eng.evalTerrainModZ(sm, px, py, z);
            continue;
          }
          const targetVal = sm.mode === 'offset' ? (z + (Number(sm.deltaZ) || 0)) : Number(sm.targetZ);
          if (!Number.isFinite(targetVal)) continue;
          if (eng.pointInPolygon(px, py, sm.pts)) {
            z = targetVal;
          } else {
            const batter = Math.max(0, Number(sm.batterSlope) || 0);
            const d = eng.distPointToPolygonEdge(px, py, sm.pts);
            if (d < batter) {
              const t = d / batter;
              const u = t * t * (3 - 2 * t);
              z = targetVal * (1 - u) + z * u;
            }
          }
        }
        return z;
      };

      const patchPos = [];
      const patchNorm = [];
      const patchCol = [];
      const smoothNormalAt = (px, py) => {
        const h = 0.35;
        const dzdx = (evalOutsideBaseZ(px + h, py) - evalOutsideBaseZ(px - h, py)) / (2 * h);
        const dzdy = (evalOutsideBaseZ(px, py + h) - evalOutsideBaseZ(px, py - h)) / (2 * h);
        const nx = -dzdx;
        const ny = 1.0;
        const nz = dzdy;
        const len = Math.hypot(nx, ny, nz) || 1;
        return [nx / len, ny / len, nz / len];
      };
      const pushTri = (ax, ay, az, bx, by, bz, cx3, cy3, cz3, darkFactor = 1.0, na = null, nb = null, nc = null) => {
        let fNx = 0, fNy = 1, fNz = 0;
        if (!na || !nb || !nc) {
          const ux = bx - ax, uy = by - ay, uz = -(bz - az);
          const vx = cx3 - ax, vy = cy3 - ay, vz = -(cz3 - az);
          fNx = uy * vz - uz * vy;
          fNy = uz * vx - ux * vz;
          fNz = ux * vy - uy * vx;
          const fl = Math.hypot(fNx, fNy, fNz) || 1;
          fNx /= fl; fNy /= fl; fNz /= fl;
        }
        const pushVert = (vx, wz, vy, nv) => {
          patchPos.push(vx, wz - this.zDatum, -vy);
          if (nv) patchNorm.push(nv[0], nv[1], nv[2]);
          else patchNorm.push(fNx, fNy, fNz);
          const t = Math.max(0, Math.min(1, (wz - zMin) / zSpan));
          patchCol.push((0.76 + t * 0.14) * darkFactor, (0.76 + t * 0.11) * darkFactor, (0.69 + t * 0.11) * darkFactor);
        };
        pushVert(ax, ay, az, na);
        pushVert(bx, by, bz, nb);
        pushVert(cx3, cy3, cz3, nc);
      };

      for (let iy = 0; iy < nCellsY; iy++) {
        const cRow = iy * nCellsX;
        for (let ix = 0; ix < nCellsX; ix++) {
          if (!cellMarked[cRow + ix]) continue;
          const x0 = hf.minX + ix * cs;
          const x1 = x0 + cs;
          const y0 = hf.minY + iy * cs;
          const y1 = y0 + cs;

          const hitPadIndices = [];
          for (let pi = 0; pi < sharpPads.length; pi++) {
            const bb = sharpPads[pi].bbox;
            if (x1 >= bb.minX - 0.05 && x0 <= bb.maxX + 0.05 && y1 >= bb.minY - 0.05 && y0 <= bb.maxY + 0.05) {
              hitPadIndices.push(pi);
            }
          }
          const hitIndices = [];
          for (let ci = 0; ci < cutouts.length; ci++) {
            const bb = cutouts[ci].bbox;
            if (x1 >= bb.minX - 0.05 && x0 <= bb.maxX + 0.05 && y1 >= bb.minY - 0.05 && y0 <= bb.maxY + 0.05) {
              hitIndices.push(ci);
            }
          }

          // Smooth 3x3 sub-grid for sloped batter-apron cells with no sharp pad/cutout clip
          if (slopedCellMarked[cRow + ix] && hitPadIndices.length === 0 && hitIndices.length === 0) {
            const sub = 3;
            const step = cs / sub;
            for (let sy = 0; sy < sub; sy++) {
              const py0 = y0 + sy * step;
              const py1 = py0 + step;
              for (let sx = 0; sx < sub; sx++) {
                const px0 = x0 + sx * step;
                const px1 = px0 + step;
                const z00 = evalOutsideBaseZ(px0, py0);
                const z10 = evalOutsideBaseZ(px1, py0);
                const z11 = evalOutsideBaseZ(px1, py1);
                const z01 = evalOutsideBaseZ(px0, py1);
                const n00 = smoothNormalAt(px0, py0);
                const n10 = smoothNormalAt(px1, py0);
                const n11 = smoothNormalAt(px1, py1);
                const n01 = smoothNormalAt(px0, py1);
                if (Math.abs(z10 - z01) < Math.abs(z00 - z11)) {
                  pushTri(px0, z00, py0, px1, z10, py0, px0, z01, py1, 1.0, n00, n10, n01);
                  pushTri(px1, z10, py0, px1, z11, py1, px0, z01, py1, 1.0, n10, n11, n01);
                } else {
                  pushTri(px0, z00, py0, px1, z10, py0, px1, z11, py1, 1.0, n00, n10, n11);
                  pushTri(px0, z00, py0, px1, z11, py1, px0, z01, py1, 1.0, n00, n11, n01);
                }
              }
            }
            continue;
          }

          let pieces = [{ poly: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], padIdx: -1, ciList: [] }];
          for (const pi of hitPadIndices) {
            const pad = sharpPads[pi];
            for (const planes of pad.convexPlaneSets) {
              const nextPieces = [];
              for (const pc of pieces) {
                const sp = splitConvexByPlanes(pc.poly, planes);
                for (const op of sp.outside) nextPieces.push({ poly: op, padIdx: pc.padIdx, ciList: pc.ciList });
                if (sp.inside) nextPieces.push({ poly: sp.inside, padIdx: pi, ciList: pc.ciList });
              }
              pieces = nextPieces;
            }
          }
          for (const ci of hitIndices) {
            const nextPieces = [];
            for (const pc of pieces) {
              const sp = splitConvexByCutout(pc.poly, cutouts[ci]);
              for (const op of sp.outside) nextPieces.push({ poly: op, padIdx: pc.padIdx, ciList: pc.ciList });
              if (sp.inside) nextPieces.push({ poly: sp.inside, padIdx: pc.padIdx, ciList: [...pc.ciList, ci] });
            }
            pieces = nextPieces;
          }

          for (const pc of pieces) {
            const poly = pc.poly;
            if (poly.length < 3) continue;
            const zList = poly.map(([px, py]) => {
              let z = evalOutsideBaseZ(px, py);
              if (pc.padIdx >= 0) {
                const pz = sharpPads[pc.padIdx].evalZ(px, py, z);
                if (Number.isFinite(pz)) z = pz;
              }
              for (const ci of pc.ciList) {
                const co = cutouts[ci];
                const u = (px - co.x) * co.cos + (py - co.y) * co.sin;
                const cutZ = co.soffitZAtU(u) - 0.04;
                if (cutZ < z) z = cutZ;
              }
              return z;
            });
            const nList = poly.map(([px, py]) => {
              if (pc.ciList.length > 0) return null;
              if (pc.padIdx >= 0 && sharpPads[pc.padIdx].mod.mode !== 'offset') return [0, 1, 0];
              return smoothNormalAt(px, py);
            });
            const shade = pc.ciList.length > 0 ? 0.88 : 1.0;
            for (let k = 1; k < poly.length - 1; k++) {
              pushTri(
                poly[0][0], zList[0], poly[0][1],
                poly[k][0], zList[k], poly[k][1],
                poly[k + 1][0], zList[k + 1], poly[k + 1][1],
                shade,
                nList[0], nList[k], nList[k + 1]
              );
            }
          }
        }
      }

      // Crisp vertical earth cut/fill bank skirts along sharp wall-less pad perimeters
      for (const pad of sharpPads) {
        if (pad.hasWalls) continue;
        const pts = pad.pts;
        const nP = pts.length;
        for (let i = 0; i < nP; i++) {
          const a = pts[i];
          const b = pts[(i + 1) % nP];
          const segLen = Math.hypot(b[0] - a[0], b[1] - a[1]);
          if (segLen < 1e-4) continue;
          const nSub = Math.max(2, Math.min(48, Math.ceil(segLen / 0.55)));
          for (let k = 0; k < nSub; k++) {
            const t0 = k / nSub;
            const t1 = (k + 1) / nSub;
            const ax = a[0] + (b[0] - a[0]) * t0;
            const ay = a[1] + (b[1] - a[1]) * t0;
            const bx = a[0] + (b[0] - a[0]) * t1;
            const by = a[1] + (b[1] - a[1]) * t1;
            const zOutA = evalOutsideBaseZ(ax, ay);
            const zOutB = evalOutsideBaseZ(bx, by);
            const zInA = pad.evalZ(ax, ay, zOutA);
            const zInB = pad.evalZ(bx, by, zOutB);
            if (!Number.isFinite(zInA) || !Number.isFinite(zInB)) continue;
            if (Math.abs(zOutA - zInA) < 0.015 && Math.abs(zOutB - zInB) < 0.015) continue;
            const zaBot = Math.min(zOutA, zInA), zaTop = Math.max(zOutA, zInA);
            const zbBot = Math.min(zOutB, zInB), zbTop = Math.max(zOutB, zInB);
            // Outward face for fill bank (in > out), inward face for cut bank (out > in); emit clean double-visible bank
            pushTri(ax, zaBot, ay, bx, zbBot, by, bx, zbTop, by, 0.84);
            pushTri(ax, zaBot, ay, bx, zbTop, by, ax, zaTop, ay, 0.84);
            pushTri(bx, zbBot, by, ax, zaBot, ay, ax, zaTop, ay, 0.84);
            pushTri(bx, zbBot, by, ax, zaTop, ay, bx, zbTop, by, 0.84);
          }
        }
      }

      // Vertical cut-bank skirts along each excavated cutout perimeter where padZ > soffitZ
      for (const co of cutouts) {
        const hl = co.halfL;
        const hw = co.halfW;
        const nU = Math.max(4, Math.ceil(co.length / 0.5));
        const nV = Math.max(2, Math.ceil(co.width / 0.5));
        const toW = (u, v) => ({ x: co.x + u * co.cos - v * co.sin, y: co.y + u * co.sin + v * co.cos });
        const addEdgeStrip = (samples) => {
          for (let k = 0; k < samples.length - 1; k++) {
            const a = samples[k], b = samples[k + 1];
            const wa = toW(a.u, a.v), wb = toW(b.u, b.v);
            const zTopA = eng.getPadGroundZ(wa.x, wa.y);
            const zTopB = eng.getPadGroundZ(wb.x, wb.y);
            const zBotA = co.soffitZAtU(a.u) - 0.04;
            const zBotB = co.soffitZAtU(b.u) - 0.04;
            if (zTopA <= zBotA + 0.02 && zTopB <= zBotB + 0.02) continue;
            const za0 = Math.min(zTopA, zBotA), zb0 = Math.min(zTopB, zBotB);
            pushTri(wa.x, za0, wa.y, wb.x, zb0, wb.y, wb.x, zTopB, wb.y, 0.82);
            pushTri(wa.x, za0, wa.y, wb.x, zTopB, wb.y, wa.x, zTopA, wa.y, 0.82);
          }
        };
        const sSide = [], nSide = [], wEnd = [], eEnd = [];
        for (let i = 0; i <= nU; i++) {
          const u = -hl + (2 * hl) * (i / nU);
          sSide.push({ u, v: -hw });
          nSide.push({ u, v: hw });
        }
        for (let i = 0; i <= nV; i++) {
          const v = -hw + (2 * hw) * (i / nV);
          wEnd.push({ u: -hl, v });
          eEnd.push({ u: hl, v });
        }
        addEdgeStrip(sSide);
        addEdgeStrip(nSide.reverse());
        addEdgeStrip(wEnd);
        addEdgeStrip(eEnd.reverse());
      }

      if (patchPos.length > 0) {
        const pGeom = new THREE.BufferGeometry();
        pGeom.setAttribute('position', new THREE.Float32BufferAttribute(patchPos, 3));
        pGeom.setAttribute('normal', new THREE.Float32BufferAttribute(patchNorm, 3));
        pGeom.setAttribute('color', new THREE.Float32BufferAttribute(patchCol, 3));
        const pMesh = new THREE.Mesh(pGeom, this.terrainMat);
        pMesh.receiveShadow = true;
        this.terrainCutPatchGroup.add(pMesh);
      }
    }

    fitSite() {
      const sb = this.site.meta.siteBounds;
      const cx = (sb.minX + sb.maxX) * 0.5;
      const cy = (sb.minY + sb.maxY) * 0.5;
      const cz = (sb.minZ + sb.maxZ) * 0.5 - this.zDatum;
      this._lastOrbitSelKey = '';
      this._lastPivotPos = null;
      this.orbit.target.set(cx, cz, -cy);
      this.camera.position.set(cx + 68, cz + 56, -cy + 78);
      if (this.projectionMode === 'parallel' && this.orthoCamera) {
        this.orthoCamera.zoom = 1;
        const w = Math.max(4, this.container.clientWidth);
        const h = Math.max(4, this.container.clientHeight);
        const asp = w / h;
        this.orthoHalfH = 52;
        this.orthoCamera.left = -this.orthoHalfH * asp;
        this.orthoCamera.right = this.orthoHalfH * asp;
        this.orthoCamera.top = this.orthoHalfH;
        this.orthoCamera.bottom = -this.orthoHalfH;
        this.orthoCamera.updateProjectionMatrix();
      }
      this.orbit.update();
      this._needsRender = true;
    }

    setProjectionMode(mode) {
      const targetMode = mode === 'parallel' ? 'parallel' : 'perspective';
      if (this.projectionMode === targetMode) return;
      const w = Math.max(4, this.container.clientWidth);
      const h = Math.max(4, this.container.clientHeight);
      const asp = w / h;
      const tgt = this.orbit.target.clone();
      const pos = this.camera.position.clone();
      const dir = new THREE.Vector3().subVectors(pos, tgt);
      const dist = Math.max(8, dir.length());

      if (targetMode === 'parallel') {
        const halfH = Math.max(4, dist * Math.tan((this.perspCamera.fov * Math.PI) / 360));
        this.orthoHalfH = halfH;
        this.orthoCamera.left = -halfH * asp;
        this.orthoCamera.right = halfH * asp;
        this.orthoCamera.top = halfH;
        this.orthoCamera.bottom = -halfH;
        this.orthoCamera.zoom = 1;
        this.orthoCamera.position.copy(pos);
        this.orthoCamera.up.copy(this.perspCamera.up);
        this.orthoCamera.lookAt(tgt);
        this.orthoCamera.updateProjectionMatrix();
        this.camera = this.orthoCamera;
      } else {
        const curHalfH = this.orthoHalfH / Math.max(0.05, this.orthoCamera.zoom || 1);
        const nextDist = Math.max(6, Math.min(650, curHalfH / Math.tan((this.perspCamera.fov * Math.PI) / 360)));
        if (dir.lengthSq() < 1e-6) dir.set(68, 56, 78);
        dir.setLength(nextDist);
        this.perspCamera.aspect = asp;
        this.perspCamera.position.copy(tgt).add(dir);
        this.perspCamera.up.copy(this.orthoCamera.up);
        this.perspCamera.lookAt(tgt);
        this.perspCamera.updateProjectionMatrix();
        this.camera = this.perspCamera;
      }

      this.projectionMode = targetMode;
      this.orbit.object = this.camera;
      this.orbit.update();
      this.transform.camera = this.camera;
      this._needsRender = true;
      this._updateProjectedLabels();
    }

    getCameraSnapshot() {
      return {
        pos: [
          Math.round(this.camera.position.x * 100) / 100,
          Math.round(this.camera.position.y * 100) / 100,
          Math.round(this.camera.position.z * 100) / 100
        ],
        target: [
          Math.round(this.orbit.target.x * 100) / 100,
          Math.round(this.orbit.target.y * 100) / 100,
          Math.round(this.orbit.target.z * 100) / 100
        ],
        projection: this.projectionMode,
        orthoHalfH: this.orthoHalfH,
        orthoZoom: this.orthoCamera ? this.orthoCamera.zoom : 1
      };
    }

    applyCameraSnapshot(snap) {
      if (!snap || !Array.isArray(snap.pos) || !Array.isArray(snap.target)) return;
      if (snap.projection) this.setProjectionMode(snap.projection);
      this.orbit.target.set(snap.target[0], snap.target[1], snap.target[2]);
      this.camera.position.set(snap.pos[0], snap.pos[1], snap.pos[2]);
      if (this.projectionMode === 'parallel' && this.orthoCamera) {
        const w = Math.max(4, this.container.clientWidth);
        const h = Math.max(4, this.container.clientHeight);
        const asp = w / h;
        if (Number.isFinite(Number(snap.orthoHalfH))) this.orthoHalfH = Number(snap.orthoHalfH);
        this.orthoCamera.left = -this.orthoHalfH * asp;
        this.orthoCamera.right = this.orthoHalfH * asp;
        this.orthoCamera.top = this.orthoHalfH;
        this.orthoCamera.bottom = -this.orthoHalfH;
        this.orthoCamera.zoom = Math.max(0.1, Number(snap.orthoZoom) || 1);
        this.orthoCamera.updateProjectionMatrix();
      }
      this.camera.lookAt(this.orbit.target);
      this.orbit.update();
      this._needsRender = true;
      this._updateProjectedLabels();
    }

    _classifyWheelGesture(e, imode) {
      if (e.ctrlKey) return 'pinch';
      if (imode === 'trackpad') return 'trackpad';
      if (imode === 'mouse') return 'mouse';
      const now = performance.now();
      const absX = Math.abs(e.deltaX || 0);
      // Mouse scroll wheel (vertical scroll with no horizontal deltaX) ALWAYS zooms in/out cleanly
      if (e.deltaMode !== 0 || absX < 1.5) {
        this._wheelSession = { mode: 'mouse', lastTs: now };
        return 'mouse';
      }
      this._wheelSession = { mode: 'trackpad', lastTs: now };
      return 'trackpad';
    }

    _bindEvents() {
      this.orbit.addEventListener('change', () => { this._needsRender = true; });
      this.transform.addEventListener('change', () => { this._needsRender = true; });
      window.addEventListener('keydown', (e) => {
        if (e.key === 'Alt') this._altHeld = true;
        const tag = document.activeElement ? document.activeElement.tagName : '';
        if (e.code === 'Space' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(tag)) {
          this._spaceHeld = true;
        }
      });
      window.addEventListener('keyup', (e) => {
        if (e.key === 'Alt') this._altHeld = false;
        if (e.code === 'Space') this._spaceHeld = false;
      });
      window.addEventListener('blur', () => {
        this._altHeld = false;
        this._spaceHeld = false;
      });

      this.transform.addEventListener('dragging-changed', (e) => {
        this.orbit.enabled = !e.value;
        this.isTransforming = e.value;
        if (e.value) {
          this.api.pushUndo();
          let state = this.api.getState();
          const obj = this.transform.object;
          // 3D Gumball always MOVES objects cleanly (never copies)
          const doAltCopy = false;

          if (obj && obj !== this.circEndProxy && this._hasMixedSelection(state) && this.api.captureGroupTransformOrigin) {
            let groupOrigin = this.api.captureGroupTransformOrigin();
            let altCopied = false;
            if (doAltCopy) {
              const dup = this.api.duplicateForAltCopy({ kind: 'group', skipUndo: true });
              if (dup && dup.groupOrigin) {
                groupOrigin = dup.groupOrigin;
                altCopied = true;
              }
            }
            this.transformOrig = groupOrigin ? {
              itemKind: 'group',
              groupOrigin,
              origPos: obj.position.clone(),
              altCopied
            } : null;
          } else if (obj && obj.userData.itemKind === 'slab') {
            let sl = (state.slabs || []).find(s => s.id === obj.userData.itemId);
            let altCopied = false;
            if (sl && doAltCopy) {
              const dup = this.api.duplicateForAltCopy({ kind: 'slab', id: sl.id, skipUndo: true });
              if (dup && dup.item) { sl = dup.item; altCopied = true; }
            }
            const obb = sl ? window.GROUNDWORK_SITE_TOOLS.getTerrainModOBB(sl) : null;
            this.transformOrig = sl ? {
              itemKind: 'slab',
              itemId: sl.id,
              origPos: obj.position.clone(),
              origPts: sl.pts.map(p => ({ x: p.x, y: p.y })),
              origOBB: obb,
              origZTop: sl.zTop,
              altCopied
            } : null;
          } else if (obj && obj.userData.itemKind === 'canopy') {
            let cn = (state.canopies || []).find(c => c.id === obj.userData.itemId);
            let altCopied = false;
            if (cn && doAltCopy) {
              const dup = this.api.duplicateForAltCopy({ kind: 'canopy', id: cn.id, skipUndo: true });
              if (dup && dup.item) { cn = dup.item; altCopied = true; }
            }
            const info = cn ? window.GROUNDWORK_SITE_TOOLS.computeCanopyElevation(cn) : null;
            this.transformOrig = (cn && info) ? {
              itemKind: 'canopy',
              itemId: cn.id,
              origPos: obj.position.clone(),
              origPts: cn.pts.map(p => ({ x: p.x, y: p.y })),
              origOBB: info.obb,
              origZEave: info.zEave,
              origAutoHeight: cn.autoHeight !== false,
              altCopied
            } : null;
          } else if (obj && obj.userData.itemKind === 'terrain') {
            let mod = (state.terrainMods || []).find(m => m.id === obj.userData.itemId);
            let altCopied = false;
            if (mod && doAltCopy) {
              const dup = this.api.duplicateForAltCopy({ kind: 'terrain', id: mod.id, skipUndo: true });
              if (dup && dup.item) { mod = dup.item; altCopied = true; }
            }
            const siteTools = window.GROUNDWORK_SITE_TOOLS;
            const ew = mod ? siteTools.computeTerrainModEarthwork(mod) : null;
            const obb = mod ? siteTools.getTerrainModOBB(mod) : null;
            const padZ = mod ? (mod.mode === 'terrace' ? (ew.avgOrigZ + (mod.zOffset || 0)) : (mod.mode === 'offset' ? (ew.avgOrigZ + (mod.deltaZ || 0)) : mod.targetZ)) : 1975;
            this.transformOrig = mod ? {
              itemKind: 'terrain',
              itemId: mod.id,
              origGrpX: obj.position.x,
              origGrpPosY: obj.position.y,
              origGrpY: -obj.position.z,
              origCx: ew.cx,
              origCy: ew.cy,
              origPadZ: padZ,
              origW: obb.w,
              origD: obb.d,
              origRot: obb.rot,
              origPts: mod.pts.map(p => ({ x: p.x, y: p.y })),
              origTargetZ: mod.targetZ,
              origDeltaZ: mod.deltaZ || 0,
              origZOffset: mod.zOffset || 0,
              mode: mod.mode,
              altCopied
            } : null;
          } else if (obj === this.circEndProxy && this.activeCircLiftEnd) {
            const circ = (state.circulations || []).find(c => c.id === this.activeCircLiftEnd.circId);
            const prof = circ ? window.GROUNDWORK_SITE_TOOLS.computeCirculationProfile(circ, state.volumes, state.useGross) : null;
            this.transformOrig = (circ && prof) ? {
              itemKind: 'circ-end-lift',
              circId: circ.id,
              end: this.activeCircLiftEnd.end,
              origProxyY: obj.position.y,
              origZ: this.activeCircLiftEnd.end === 'start' ? prof.zStart : prof.zEnd,
              baseZ: this.activeCircLiftEnd.end === 'start' ? prof.baseStartZ : prof.baseEndZ,
              endPt: this.activeCircLiftEnd.end === 'start' ? prof.startPt : prof.endPt,
              autoTerrainZ: circ.autoTerrainZ
            } : null;
          } else if (obj && obj.userData.itemKind === 'tree') {
            let tr = (state.placedTrees || []).find(t => t.id === obj.userData.itemId);
            let altCopied = false;
            if (tr && doAltCopy) {
              const dup = this.api.duplicateForAltCopy({ kind: 'tree', id: tr.id, skipUndo: true });
              if (dup && dup.item) { tr = dup.item; altCopied = true; }
            }
            this.transformOrig = tr ? {
              itemKind: 'tree',
              itemId: tr.id,
              origX: tr.x,
              origY: tr.y,
              origZ: tr.z,
              origPosX: obj.position.x,
              origPosY: obj.position.y,
              origPosZ: obj.position.z,
              altCopied
            } : null;
          } else if (obj && obj.userData.itemKind === 'circulation') {
            let circ = (state.circulations || []).find(c => c.id === obj.userData.itemId);
            let altCopied = false;
            if (circ && doAltCopy) {
              const dup = this.api.duplicateForAltCopy({ kind: 'circulation', id: circ.id, skipUndo: true });
              if (dup && dup.item) { circ = dup.item; altCopied = true; }
            }
            this.transformOrig = circ ? {
              itemKind: 'circulation',
              itemId: circ.id,
              origX: circ.x,
              origY: circ.y,
              origPosY: obj.position.y,
              origZStart: circ.zStart,
              origZEnd: circ.zEnd,
              altCopied
            } : null;
          } else {
            const primary = obj ? obj.userData.volId : null;
            let pVol = primary ? this.api.getVolume(primary) : null;
            let dragIds = state.selectedIds.slice();
            let altCopied = false;
            if (pVol && doAltCopy) {
              const dup = this.api.duplicateForAltCopy({ kind: 'volume', ids: dragIds, skipUndo: true });
              if (dup && dup.ids && dup.ids.length) {
                dragIds = dup.ids;
                pVol = this.api.getVolume(dup.primaryId);
                altCopied = true;
              }
            }
            const origins = {};
            for (const id of dragIds) {
              const v = this.api.getVolume(id);
              if (v) origins[id] = { x: v.x, y: v.y, zBase: v.zBase };
            }
            this.transformOrig = pVol ? {
              itemKind: 'volume',
              primaryId: pVol.id,
              origX: pVol.x,
              origY: pVol.y,
              origZBase: pVol.zBase,
              origPos: obj.position.clone(),
              origins,
              altCopied
            } : null;
          }
        } else {
          const wasAltCopied = !!(this.transformOrig && this.transformOrig.altCopied);
          this.transformOrig = null;
          this._clearSnapGuides();
          if (wasAltCopied) {
            this._modSig = '';
            this._circSig = '';
            this._slabSig = '';
            this._canopySig = '';
            this._treeSig = '';
          }
          this.syncFromState();
        }
      });

      this.transform.addEventListener('objectChange', () => {
        if (!this.transform.object || !this.transformOrig) return;
        const grp = this.transform.object;
        const state = this.api.getState();
        const eng = window.GROUNDWORK_ENGINE;
        const siteTools = window.GROUNDWORK_SITE_TOOLS;
        const activeAxis = this.transform.axis || 'XYZ';
        const allowSnap = state.layers.snap !== false;

        if (this.transformOrig.itemKind === 'group' && this.api.applyGroupTransform) {
          let dx = grp.position.x - this.transformOrig.origPos.x;
          let dy = -(grp.position.z - this.transformOrig.origPos.z);
          let dz = grp.position.y - this.transformOrig.origPos.y;
          const go = this.transformOrig.groupOrigin;
          if (allowSnap && go && go.volumes && go.volumes.length) {
            const v0 = go.volumes[0];
            const volObj = this.api.getVolume(v0.id);
            const dims = volObj ? eng.getEffectiveDims(volObj, state.useGross) : { w: 4, d: 4, totalHeight: 3 };
            const dragSet = new Set([
              ...go.volumes.map(x => x.id), ...go.terrain.map(x => x.id),
              ...go.slab.map(x => x.id), ...go.canopy.map(x => x.id), ...go.circulation.map(x => x.id)
            ]);
            const snap = this._compute3DSnap({
              id: v0.id, x: v0.x + dx, y: v0.y + dy, w: dims.w, d: dims.d,
              rot: v0.rot || 0, zBase: v0.zBase + dz, totalHeight: dims.totalHeight
            }, dragSet, state, true, activeAxis);
            dx += snap.dxSnap;
            dy += snap.dySnap;
            if (activeAxis.includes('Y')) dz = snap.snappedZBase - v0.zBase;
          } else {
            this._clearSnapGuides();
          }
          this.api.applyGroupTransform(this.transformOrig.groupOrigin, dx, dy, 0, dz, {
            silentUndo: true,
            skip3DTransformSync: true,
            sourceView: '3d',
            adaptToHill: Math.abs(dz) < 0.05
          });
          return;
        }

        if (this.transformOrig.itemKind === 'slab') {
          let dx = grp.position.x - this.transformOrig.origPos.x;
          let dy = -(grp.position.z - this.transformOrig.origPos.z);
          let dz = grp.position.y - this.transformOrig.origPos.y;
          if (allowSnap && this.transformOrig.origOBB) {
            const obb = this.transformOrig.origOBB;
            const snap = this._compute3DSnap({
              id: this.transformOrig.itemId, x: obb.cx + dx, y: obb.cy + dy,
              w: obb.w, d: obb.d, rot: obb.rot || 0, zBase: this.transformOrig.origZTop + dz, totalHeight: 0.35
            }, new Set([this.transformOrig.itemId]), state, true, activeAxis);
            dx += snap.dxSnap;
            dy += snap.dySnap;
            if (activeAxis.includes('Y')) dz = snap.snappedZBase - this.transformOrig.origZTop;
            grp.position.set(this.transformOrig.origPos.x + dx, this.transformOrig.origPos.y + dz, this.transformOrig.origPos.z - dy);
          } else {
            this._clearSnapGuides();
          }
          const pts = this.transformOrig.origPts.map(p => ({ x: p.x + dx, y: p.y + dy }));
          this.api.updateSlab(this.transformOrig.itemId, {
            pts,
            zTop: Math.round((this.transformOrig.origZTop + dz) * 100) / 100
          }, { silentUndo: true, skip3DTransformSync: true, sourceView: '3d' });
          return;
        }

        if (this.transformOrig.itemKind === 'canopy') {
          let dx = grp.position.x - this.transformOrig.origPos.x;
          let dy = -(grp.position.z - this.transformOrig.origPos.z);
          let dz = grp.position.y - this.transformOrig.origPos.y;
          if (allowSnap && this.transformOrig.origOBB) {
            const obb = this.transformOrig.origOBB;
            const snap = this._compute3DSnap({
              id: this.transformOrig.itemId, x: obb.cx + dx, y: obb.cy + dy,
              w: obb.w, d: obb.d, rot: obb.rot || 0, zBase: this.transformOrig.origZEave + dz, totalHeight: 0.4
            }, new Set([this.transformOrig.itemId]), state, true, activeAxis);
            dx += snap.dxSnap;
            dy += snap.dySnap;
            if (activeAxis.includes('Y')) dz = snap.snappedZBase - this.transformOrig.origZEave;
            grp.position.set(this.transformOrig.origPos.x + dx, this.transformOrig.origPos.y + dz, this.transformOrig.origPos.z - dy);
          } else {
            this._clearSnapGuides();
          }
          const pts = this.transformOrig.origPts.map(p => ({ x: p.x + dx, y: p.y + dy }));
          const patch = { pts };
          if (Math.abs(dz) > 0.02 || !this.transformOrig.origAutoHeight) {
            patch.autoHeight = false;
            patch.zEave = Math.round((this.transformOrig.origZEave + dz) * 100) / 100;
          }
          this.api.updateCanopy(this.transformOrig.itemId, patch, { silentUndo: true, skip3DTransformSync: true, sourceView: '3d' });
          return;
        }

        if (this.transformOrig.itemKind === 'tree') {
          const wp = this.fromThree(grp.position);
          const supZ = eng.getSupportSurfaceZ
            ? eng.getSupportSurfaceZ(wp.x, wp.y)
            : (eng.getPadGroundZ ? eng.getPadGroundZ(wp.x, wp.y) : eng.getGroundZ(wp.x, wp.y));
          let nextZ = supZ;
          if (activeAxis === 'Y') {
            nextZ = Math.abs(wp.z - supZ) <= 0.55 ? supZ : wp.z;
          }
          grp.position.y = nextZ - this.zDatum;
          this.api.updatePlacedTree(this.transformOrig.itemId, {
            x: Math.round(wp.x * 100) / 100,
            y: Math.round(wp.y * 100) / 100,
            z: Math.round(nextZ * 100) / 100
          }, { silentUndo: true, skip3DTransformSync: true, sourceView: '3d' });
          return;
        }

        if (this.transformOrig.itemKind === 'circ-end-lift') {
          const dy = grp.position.y - this.transformOrig.origProxyY;
          let newZ = this.transformOrig.origZ + dy;
          if (allowSnap) {
            const tolZ = 0.55;
            let bestZ = null;
            let bestErr = tolZ;
            const tryTarget = (tz, xRef, yRef) => {
              const err = Math.abs(newZ - tz);
              if (err < bestErr) { bestErr = err; bestZ = { z: tz, x: xRef, y: yRef }; }
            };
            const ep = this.transformOrig.endPt;
            tryTarget(this.transformOrig.baseZ, ep.x, ep.y);
            for (const v of state.volumes) {
              const d = eng.getEffectiveDims(v, state.useGross);
              tryTarget(v.zBase, v.x, v.y);
              tryTarget(v.zBase + d.totalHeight, v.x, v.y);
            }
            for (const m of (state.terrainMods || [])) {
              const st = siteTools.getPolygonStats(m.pts);
              const pz = m.mode === 'offset' ? st.avgOrigZ + (m.deltaZ || 0) : m.targetZ;
              tryTarget(pz, st.cx, st.cy);
            }
            for (const sl of (state.slabs || [])) {
              const st = siteTools.getPolygonStats(sl.pts);
              tryTarget(sl.zTop, st.cx, st.cy);
            }
            this._clearSnapGuides();
            if (bestZ) {
              newZ = Math.round(bestZ.z * 100) / 100;
              grp.position.y = newZ - this.zDatum;
              const mat = new THREE.LineBasicMaterial({ color: state.theme === 'dark' ? 0xe07b5f : 0xb85d43 });
              const pts = [
                this.toThree(ep.x, ep.y, newZ),
                this.toThree(bestZ.x === ep.x && bestZ.y === ep.y ? ep.x + 4 : bestZ.x, bestZ.x === ep.x && bestZ.y === ep.y ? ep.y : bestZ.y, newZ)
              ];
              this.snapGuideGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), mat));
            }
          } else {
            this._clearSnapGuides();
          }
          const lift = Math.round((newZ - this.transformOrig.baseZ) * 100) / 100;
          const patch = this.transformOrig.end === 'start'
            ? (this.transformOrig.autoTerrainZ ? { startLift: lift } : { startLift: lift, zStart: Math.round(newZ * 100) / 100 })
            : (this.transformOrig.autoTerrainZ ? { endLift: lift } : { endLift: lift, zEnd: Math.round(newZ * 100) / 100 });
          this.api.updateCirculation(this.transformOrig.circId, patch, { silentUndo: true, skip3DTransformSync: true, sourceView: '3d' });
          return;
        }

        if (this.transformOrig.itemKind === 'terrain') {
          let dx = grp.position.x - this.transformOrig.origGrpX;
          let dy = (-grp.position.z) - this.transformOrig.origGrpY;
          let dz = grp.position.y - this.transformOrig.origGrpPosY;
          const rawCx = this.transformOrig.origCx + dx;
          const rawCy = this.transformOrig.origCy + dy;
          let newPadZ = this.transformOrig.origPadZ + dz;

          if (allowSnap) {
            const shiftedTmp = this.transformOrig.origPts.map(p => ({ x: p.x + dx, y: p.y + dy }));
            const avgTmp = siteTools.getPolygonStats(shiftedTmp).avgOrigZ;
            const snap = this._compute3DSnap({
              id: this.transformOrig.itemId,
              x: rawCx,
              y: rawCy,
              w: this.transformOrig.origW,
              d: this.transformOrig.origD,
              rot: this.transformOrig.origRot,
              zBase: newPadZ,
              groundRefZ: avgTmp
            }, new Set([this.transformOrig.itemId]), state, true, activeAxis);
            dx += snap.dxSnap;
            dy += snap.dySnap;
            newPadZ = snap.snappedZBase;
            dz = newPadZ - this.transformOrig.origPadZ;
            grp.position.set(
              this.transformOrig.origGrpX + dx,
              this.transformOrig.origGrpPosY + dz,
              -(this.transformOrig.origGrpY + dy)
            );
          } else {
            this._clearSnapGuides();
          }

          const pts = this.transformOrig.origPts.map(p => ({ x: p.x + dx, y: p.y + dy }));
          const patch = { pts };
          if (this.transformOrig.mode === 'terrace') {
            patch.zOffset = Math.round(((this.transformOrig.origZOffset || 0) + dz) * 100) / 100;
          } else if (this.transformOrig.mode === 'offset') {
            const newAvgOrig = siteTools.getPolygonStats(pts).avgOrigZ;
            patch.deltaZ = Math.round((newPadZ - newAvgOrig) * 100) / 100;
          } else {
            patch.targetZ = Math.round((this.transformOrig.origTargetZ + dz) * 100) / 100;
          }
          this.api.updateTerrainMod(this.transformOrig.itemId, patch, { silentUndo: true, skip3DTransformSync: true, sourceView: '3d' });
          return;
        }

        if (this.transformOrig.itemKind === 'circulation') {
          const wp = this.fromThree(grp.position);
          let dx = wp.x - this.transformOrig.origX;
          let dy = wp.y - this.transformOrig.origY;
          const dz = grp.position.y - this.transformOrig.origPosY;
          const circ = (state.circulations || []).find(c => c.id === this.transformOrig.itemId);
          if (circ && allowSnap) {
            const snap = this._compute3DSnap({
              id: circ.id,
              x: this.transformOrig.origX + dx,
              y: this.transformOrig.origY + dy,
              w: circ.length,
              d: circ.width,
              rot: circ.rot || 0,
              zBase: grp.position.y + this.zDatum
            }, new Set([circ.id]), state, false, activeAxis);
            dx += snap.dxSnap;
            dy += snap.dySnap;
            grp.position.x = this.transformOrig.origX + dx;
            grp.position.z = -(this.transformOrig.origY + dy);
          } else {
            this._clearSnapGuides();
          }
          const patch = { x: this.transformOrig.origX + dx, y: this.transformOrig.origY + dy };
          if (circ && !circ.autoTerrainZ) {
            patch.zStart = Math.round((this.transformOrig.origZStart + dz) * 100) / 100;
            patch.zEnd = Math.round((this.transformOrig.origZEnd + dz) * 100) / 100;
          }
          this.api.updateCirculation(this.transformOrig.itemId, patch, { silentUndo: true, skip3DTransformSync: true, sourceView: '3d' });
          return;
        }

        const vol = this.api.getVolume(this.transformOrig.primaryId);
        if (!vol) return;
        const dims = eng.getEffectiveDims(vol, state.useGross);
        const worldPos = this.fromThree(grp.position);
        let nx = worldPos.x;
        let ny = worldPos.y;
        let newZBase = worldPos.z - dims.totalHeight * 0.5;

        if (allowSnap) {
          const dragIds = new Set(Object.keys(this.transformOrig.origins));
          const snap = this._compute3DSnap({
            id: vol.id,
            x: nx,
            y: ny,
            w: dims.w,
            d: dims.d,
            rot: vol.rot || 0,
            zBase: newZBase,
            totalHeight: dims.totalHeight
          }, dragIds, state, true, activeAxis);
          nx += snap.dxSnap;
          ny += snap.dySnap;
          newZBase = snap.snappedZBase;
          grp.position.set(nx, newZBase + dims.totalHeight * 0.5 - this.zDatum, -ny);
        } else {
          this._clearSnapGuides();
        }

        const dx = nx - this.transformOrig.origX;
        const dy = ny - this.transformOrig.origY;
        const dz = newZBase - this.transformOrig.origZBase;

        const updates = [];
        for (const [id, orig] of Object.entries(this.transformOrig.origins)) {
          updates.push({
            id,
            x: orig.x + dx,
            y: orig.y + dy,
            zBase: Math.round((orig.zBase + dz) * 100) / 100
          });
        }
        this.api.updateVolumesBatch(updates, { silentUndo: true, skip3DTransformSync: true, sourceView: '3d' });
      });

      const dom = this.renderer.domElement;
      const boxEl = document.getElementById('marquee3dBox');
      dom.addEventListener('contextmenu', (e) => e.preventDefault());

      const applyRigidOrbitDelta = (pivot, yawDelta, pitchDelta) => {
        const camOff = new THREE.Vector3().subVectors(this.camera.position, pivot);
        const tgtOff = new THREE.Vector3().subVectors(this.orbit.target, pivot);
        const viewDir = new THREE.Vector3().subVectors(this.orbit.target, this.camera.position).normalize();
        const rightVec = new THREE.Vector3().crossVectors(viewDir, new THREE.Vector3(0, 1, 0));
        if (rightVec.lengthSq() < 1e-6) rightVec.set(1, 0, 0);
        else rightVec.normalize();
        const curElev = Math.atan2(camOff.y, Math.max(0.1, Math.hypot(camOff.x, camOff.z)));
        const maxUp = Math.min(Math.PI * 0.47, 1.46);
        const minDown = 0.05;
        const clampedNext = Math.max(minDown, Math.min(maxUp, curElev - pitchDelta));
        const effPitch = curElev - clampedNext;
        const qYaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yawDelta);
        const qPitch = new THREE.Quaternion().setFromAxisAngle(rightVec, effPitch);
        const q = qYaw.multiply(qPitch);
        this.camera.position.copy(pivot).add(camOff.applyQuaternion(q));
        this.orbit.target.copy(pivot).add(tgtOff.applyQuaternion(q));
        this.camera.lookAt(this.orbit.target);
        this._needsRender = true;
      };

      const applyPanPixels = (dxPx, dyPx) => {
        const h = Math.max(100, dom.clientHeight || 500);
        let worldPerPx;
        if (this.projectionMode === 'parallel' && this.orthoCamera) {
          worldPerPx = (2 * this.orthoHalfH / Math.max(0.05, this.orthoCamera.zoom || 1)) / h;
        } else {
          const dist = Math.max(6, this.camera.position.distanceTo(this.orbit.target));
          const fovRad = (this.perspCamera.fov * Math.PI) / 180;
          worldPerPx = (2 * dist * Math.tan(fovRad * 0.5)) / h;
        }
        const rightVec = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0).normalize();
        const upVec = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 1).normalize();
        const shift = new THREE.Vector3()
          .addScaledVector(rightVec, -dxPx * worldPerPx)
          .addScaledVector(upVec, dyPx * worldPerPx);
        this.camera.position.add(shift);
        this.orbit.target.add(shift);
        this.camera.lookAt(this.orbit.target);
        this._needsRender = true;
      };

      const applyDollyZoom = (scaleFactor) => {
        if (this.projectionMode === 'parallel' && this.orthoCamera) {
          this.orthoCamera.zoom = Math.max(0.12, Math.min(24, (this.orthoCamera.zoom || 1) / Math.max(0.2, scaleFactor)));
          this.orthoCamera.updateProjectionMatrix();
          this._needsRender = true;
          return;
        }
        const offset = new THREE.Vector3().subVectors(this.camera.position, this.orbit.target);
        const curLen = offset.length();
        const nextLen = Math.max(4, Math.min(680, curLen * scaleFactor));
        offset.setLength(nextLen);
        this.camera.position.copy(this.orbit.target).add(offset);
        this.camera.lookAt(this.orbit.target);
        this._needsRender = true;
      };

      // Capture-phase Mouse Wheel + Touchpad gesture handler (reliable mouse zoom in Persp & Parallel)
      dom.addEventListener('wheel', (e) => {
        if (this.isTransforming || this._isoDrag) return;
        const state = this.api.getState();
        const imode = (state && state.inputMode) || 'auto';
        const gesture = this._classifyWheelGesture(e, imode);
        if (gesture === 'pinch') {
          e.preventDefault();
          e.stopPropagation();
          const dy = Math.max(-90, Math.min(90, e.deltaY));
          applyDollyZoom(Math.exp(dy * 0.0085));
          return;
        }
        if (gesture === 'trackpad') {
          e.preventDefault();
          e.stopPropagation();
          if (e.shiftKey) {
            applyPanPixels(-e.deltaX, -e.deltaY);
          } else {
            const pivot = (this._selectionPivot || this.orbit.target).clone();
            applyRigidOrbitDelta(pivot, -e.deltaX * 0.0055, -e.deltaY * 0.0055);
          }
          return;
        }
        // Physical mouse wheel zoom (works smoothly in both Perspective and Parallel projections!)
        e.preventDefault();
        e.stopPropagation();
        const zoomStep = e.deltaY > 0 ? 1.12 : (1 / 1.12);
        applyDollyZoom(zoomStep);
      }, { capture: true, passive: false });

      // Native 2-finger touchscreen support (pinch zoom + 2-finger orbit)
      dom.addEventListener('touchstart', (e) => {
        if (e.touches && e.touches.length === 2) {
          e.preventDefault();
          const t0 = e.touches[0], t1 = e.touches[1];
          this._touchNav = {
            dist: Math.max(10, Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY)),
            mx: (t0.clientX + t1.clientX) * 0.5,
            my: (t0.clientY + t1.clientY) * 0.5
          };
          this.orbit.enabled = false;
        }
      }, { capture: true, passive: false });

      dom.addEventListener('touchmove', (e) => {
        if (this._touchNav && e.touches && e.touches.length === 2) {
          e.preventDefault();
          const t0 = e.touches[0], t1 = e.touches[1];
          const dist = Math.max(10, Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY));
          const mx = (t0.clientX + t1.clientX) * 0.5;
          const my = (t0.clientY + t1.clientY) * 0.5;
          const dmx = mx - this._touchNav.mx;
          const dmy = my - this._touchNav.my;
          const scale = this._touchNav.dist / dist;
          if (Math.abs(scale - 1) > 0.004) applyDollyZoom(scale);
          if (Math.hypot(dmx, dmy) > 0.5) {
            const pivot = (this._selectionPivot || this.orbit.target).clone();
            applyRigidOrbitDelta(pivot, -dmx * 0.006, -dmy * 0.006);
          }
          this._touchNav.dist = dist;
          this._touchNav.mx = mx;
          this._touchNav.my = my;
        }
      }, { capture: true, passive: false });

      dom.addEventListener('touchend', () => {
        if (this._touchNav) {
          this._touchNav = null;
          this.orbit.enabled = true;
        }
      }, { capture: true });

      // Capture-phase: Isolated Edit 3D handles -> RMB/Alt+LMB pivot orbit -> Space+LMB pan -> LMB Select/Box
      dom.addEventListener('pointerdown', (e) => {
        const state = this.api.getState();
        // 0. Direct 3D Isolated Edit Handles (Stretch, Rotate, Lift, Vertex)
        if (e.button === 0 && this.isolatedEdit && this.isoHandleMeshes.length > 0) {
          const rect = dom.getBoundingClientRect();
          this.pointerNDC.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
          this.pointerNDC.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
          this.raycaster.setFromCamera(this.pointerNDC, this.camera);
          const hHits = this.raycaster.intersectObjects(this.isoHandleMeshes, false);
          if (hHits.length > 0) {
            e.stopPropagation();
            this._beginIsoHandleDrag(hHits[0].object, e);
            return;
          }
        }
        if (
          !this.isTransforming &&
          !this._isoDrag &&
          !this.transform.axis &&
          (e.button === 1 || (e.button === 0 && this._spaceHeld) || (e.button === 2 && e.shiftKey))
        ) {
          e.preventDefault();
          e.stopPropagation();
          this._panDrag = { lastX: e.clientX, lastY: e.clientY };
          this.orbit.enabled = false;
          return;
        }
        const wantPivotOrbit = (e.button === 2 && !e.shiftKey && this._selectionPivot) || (e.button === 0 && e.altKey);
        if (wantPivotOrbit && !this.isTransforming && !this.transform.axis) {
          e.stopPropagation();
          const pivot = (this._selectionPivot || this.orbit.target).clone();
          const camOff = new THREE.Vector3().subVectors(this.camera.position, pivot);
          const tgtOff = new THREE.Vector3().subVectors(this.orbit.target, pivot);
          const viewDir = new THREE.Vector3().subVectors(this.orbit.target, this.camera.position).normalize();
          const rightVec = new THREE.Vector3().crossVectors(viewDir, new THREE.Vector3(0, 1, 0));
          if (rightVec.lengthSq() < 1e-6) rightVec.set(1, 0, 0);
          else rightVec.normalize();
          this._rmbOrbit = {
            startX: e.clientX,
            startY: e.clientY,
            pivot,
            camOff,
            tgtOff,
            rightVec
          };
          this.orbit.enabled = false;
          return;
        }
        if (
          e.button === 0 &&
          !e.altKey &&
          !this._spaceHeld &&
          !this.isTransforming &&
          !this.transform.axis &&
          state.tool === 'select'
        ) {
          this._boxDrag = {
            startX: e.clientX,
            startY: e.clientY,
            currX: e.clientX,
            currY: e.clientY,
            shiftKey: !!e.shiftKey,
            moved: false
          };
          this.pointerDownPos = { x: e.clientX, y: e.clientY, button: e.button };
          this.orbit.enabled = false;
        }
      }, { capture: true });

      window.addEventListener('pointermove', (e) => {
        if (this._isoDrag) {
          e.stopPropagation();
          this._updateIsoHandleDrag(e);
          return;
        }
        if (this._panDrag) {
          e.stopPropagation();
          applyPanPixels(e.clientX - this._panDrag.lastX, e.clientY - this._panDrag.lastY);
          this._panDrag.lastX = e.clientX;
          this._panDrag.lastY = e.clientY;
          return;
        }
        if (this._rmbOrbit) {
          e.stopPropagation();
          const dx = e.clientX - this._rmbOrbit.startX;
          const dy = e.clientY - this._rmbOrbit.startY;
          const yaw = -dx * 0.0065;
          const rawPitch = -dy * 0.0065;
          const c0 = this._rmbOrbit.camOff;
          const curElev = Math.atan2(c0.y, Math.max(0.1, Math.hypot(c0.x, c0.z)));
          const maxUp = Math.min(Math.PI * 0.47, 1.46);
          const minDown = 0.06;
          const clampedNext = Math.max(minDown, Math.min(maxUp, curElev - rawPitch));
          const pitchDelta = curElev - clampedNext;
          const qYaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
          const qPitch = new THREE.Quaternion().setFromAxisAngle(this._rmbOrbit.rightVec, pitchDelta);
          const q = qYaw.multiply(qPitch);
          this.camera.position.copy(this._rmbOrbit.pivot).add(c0.clone().applyQuaternion(q));
          this.orbit.target.copy(this._rmbOrbit.pivot).add(this._rmbOrbit.tgtOff.clone().applyQuaternion(q));
          this.camera.lookAt(this.orbit.target);
          this._needsRender = true;
          return;
        }
        if (this._boxDrag) {
          const dist = Math.hypot(e.clientX - this._boxDrag.startX, e.clientY - this._boxDrag.startY);
          this._boxDrag.currX = e.clientX;
          this._boxDrag.currY = e.clientY;
          if (dist > 5) {
            this._boxDrag.moved = true;
            e.stopPropagation();
            if (boxEl) {
              const cr = this.container.getBoundingClientRect();
              const x1 = this._boxDrag.startX - cr.left;
              const y1 = this._boxDrag.startY - cr.top;
              const x2 = this._boxDrag.currX - cr.left;
              const y2 = this._boxDrag.currY - cr.top;
              const isWindow = x2 >= x1;
              boxEl.style.display = 'block';
              boxEl.style.left = Math.min(x1, x2) + 'px';
              boxEl.style.top = Math.min(y1, y2) + 'px';
              boxEl.style.width = Math.abs(x2 - x1) + 'px';
              boxEl.style.height = Math.abs(y2 - y1) + 'px';
              boxEl.className = 'marquee-3d-box ' + (isWindow ? 'window' : 'crossing');
              boxEl.dataset.mode = isWindow ? 'Window' : 'Crossing';
            }
          }
        }
      }, { capture: true });

      const endCustom3DDrag = (e) => {
        if (this._isoDrag) {
          this._isoDrag = null;
          this.orbit.enabled = true;
          this._clearSnapGuides();
          this.syncFromState();
          if (e) e.stopPropagation();
          return;
        }
        if (this._panDrag) {
          this._panDrag = null;
          this.orbit.enabled = true;
          if (e) e.stopPropagation();
          return;
        }
        if (this._rmbOrbit) {
          this._rmbOrbit = null;
          this.orbit.enabled = true;
          if (e) e.stopPropagation();
          this._needsRender = true;
          return;
        }
        if (!this._boxDrag) return;
        const drag = this._boxDrag;
        this._boxDrag = null;
        this.orbit.enabled = true;
        if (boxEl) boxEl.style.display = 'none';
        if (drag.moved) {
          if (e) e.stopPropagation();
          this.pointerDownPos = null;
          this._apply3DBoxSelect(drag);
        }
      };
      window.addEventListener('pointerup', endCustom3DDrag, { capture: true });
      window.addEventListener('pointercancel', endCustom3DDrag, { capture: true });
      window.addEventListener('blur', () => endCustom3DDrag(null));

      // Double-click in 3D -> enter Isolated Focused Edit mode (stretch, rotate, lift directly in 3D!)
      dom.addEventListener('dblclick', (e) => {
        const state = this.api.getState();
        if (state.tool !== 'select') return;
        const rect = dom.getBoundingClientRect();
        this.pointerNDC.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        this.pointerNDC.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        this.raycaster.setFromCamera(this.pointerNDC, this.camera);

        const meshes = [];
        for (const grp of this.volumeGroups.values()) {
          if (grp.userData.pickMeshes) meshes.push(...grp.userData.pickMeshes);
          else if (grp.userData.boxMesh) meshes.push(grp.userData.boxMesh);
        }
        if (this.slabPickers.length) meshes.push(...this.slabPickers);
        if (this.canopyPickers.length) meshes.push(...this.canopyPickers);
        if (this.terrainModPickers.length) meshes.push(...this.terrainModPickers);
        if (this.circPickers.length) meshes.push(...this.circPickers);

        const hits = this.raycaster.intersectObjects(meshes, false);
        if (hits.length > 0) {
          const obj = hits[0].object;
          if (obj.userData.volId) {
            this.enterIsolatedEdit('volume', obj.userData.volId);
          } else if (['terrain', 'slab', 'canopy', 'circulation'].includes(obj.userData.itemKind)) {
            this.enterIsolatedEdit(obj.userData.itemKind, obj.userData.itemId);
          }
        } else if (this.isolatedEdit) {
          this.exitIsolatedEdit();
        }
      });

      dom.addEventListener('pointerdown', (e) => {
        this.pointerDownPos = { x: e.clientX, y: e.clientY, button: e.button };
      });

      dom.addEventListener('pointermove', (e) => {
        const state = this.api.getState();
        const pt = this._raycastSiteOrVolume(e);
        if (pt) {
          this.api.updateCursorReadout(pt);
          if (state.tool === 'dimension' && this.dimDraft) {
            this.dimDraft.p2 = pt;
            this._rebuildDimensions();
          }
        }
      });

      dom.addEventListener('pointerup', (e) => {
        if (e.button !== 0 || this.isTransforming || !this.pointerDownPos) return;
        const moveDist = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);
        this.pointerDownPos = null;
        if (moveDist > 5) return;

        const state = this.api.getState();
        if (state.tool === 'tree') {
          const rect = dom.getBoundingClientRect();
          this.pointerNDC.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
          this.pointerNDC.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
          this.raycaster.setFromCamera(this.pointerNDC, this.camera);
          const treeSurfaces = [this.terrainMesh, ...(this.slabPickers || [])];
          const hitsT = this.raycaster.intersectObjects(treeSurfaces, false);
          if (hitsT.length > 0) {
            const wp = this.fromThree(hitsT[0].point);
            this.api.addPlacedTree({
              kind: state.treeDrawKind || 'canopy',
              radius: state.treeDrawRadius || 3.4,
              x: wp.x,
              y: wp.y,
              z: wp.z
            });
          }
          return;
        }
        if (state.tool === 'dimension') {
          const pt = this._raycastSiteOrVolume(e);
          if (!pt) return;
          if (!this.dimDraft) {
            this.dimDraft = { p1: pt, p2: pt };
          } else {
            this.api.addDimension('3d', this.dimDraft.p1, pt);
            this.dimDraft = null;
          }
          this._rebuildDimensions();
          return;
        }

        // Raycast volumes, circulations, slabs, canopies, terrain pads, and placed trees (NO camera focus jump!)
        const rect = dom.getBoundingClientRect();
        this.pointerNDC.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        this.pointerNDC.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
        this.raycaster.setFromCamera(this.pointerNDC, this.camera);

        const meshes = [];
        for (const grp of this.volumeGroups.values()) {
          if (grp.userData.pickMeshes) meshes.push(...grp.userData.pickMeshes);
          else if (grp.userData.boxMesh) meshes.push(grp.userData.boxMesh);
        }
        if (this.circPickers.length) meshes.push(...this.circPickers);
        if (this.slabPickers.length) meshes.push(...this.slabPickers);
        if (this.canopyPickers.length) meshes.push(...this.canopyPickers);
        if (this.terrainModPickers.length) meshes.push(...this.terrainModPickers);
        if (this.placedTreePickers.length) meshes.push(...this.placedTreePickers);

        const hits = this.raycaster.intersectObjects(meshes, false);
        if (hits.length > 0) {
          const obj = hits[0].object;
          if (obj.userData.volId) {
            this.activeCircLiftEnd = null;
            const volId = obj.userData.volId;
            if (e.shiftKey) this.api.toggleSelect(volId);
            else this.api.selectVolume(volId, e.detail < 2);
          } else if (obj.userData.itemKind === 'circ-end-lift') {
            this.activeCircLiftEnd = { circId: obj.userData.itemId, end: obj.userData.end };
            this.api.selectItem('circulation', obj.userData.itemId);
            this.syncFromState();
          } else if (['circulation', 'terrain', 'slab', 'canopy', 'tree'].includes(obj.userData.itemKind)) {
            this.activeCircLiftEnd = null;
            if (e.shiftKey && this.api.toggleSelectItem) {
              this.api.toggleSelectItem(obj.userData.itemKind, obj.userData.itemId);
            } else {
              this.api.selectItem(obj.userData.itemKind, obj.userData.itemId);
            }
          }
        } else if (!e.shiftKey) {
          this.activeCircLiftEnd = null;
          this.api.clearSelection();
        }
      });
    }

    _raycastSiteOrVolume(e) {
      const dom = this.renderer.domElement;
      const rect = dom.getBoundingClientRect();
      this.pointerNDC.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointerNDC.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      this.raycaster.setFromCamera(this.pointerNDC, this.camera);

      const targets = [this.terrainMesh];
      for (const grp of this.volumeGroups.values()) {
        if (grp.userData.pickMeshes) targets.push(...grp.userData.pickMeshes);
        else if (grp.userData.boxMesh) targets.push(grp.userData.boxMesh);
      }
      const hits = this.raycaster.intersectObjects(targets, false);
      if (hits.length === 0) return null;
      return this.fromThree(hits[0].point);
    }

    resize() {
      const w = this.container.clientWidth;
      const h = this.container.clientHeight;
      if (w < 4 || h < 4) return;
      const asp = w / h;
      this.perspCamera.aspect = asp;
      this.perspCamera.updateProjectionMatrix();
      if (this.orthoCamera) {
        this.orthoCamera.left = -this.orthoHalfH * asp;
        this.orthoCamera.right = this.orthoHalfH * asp;
        this.orthoCamera.top = this.orthoHalfH;
        this.orthoCamera.bottom = -this.orthoHalfH;
        this.orthoCamera.updateProjectionMatrix();
      }
      this.renderer.setSize(w, h);
      this._needsRender = true;
    }

    syncFromState(opts = {}) {
      const state = this.api.getState();
      if (state.view3dProjection && state.view3dProjection !== this.projectionMode) {
        this.setProjectionMode(state.view3dProjection);
      }
      const eng = window.GROUNDWORK_ENGINE;
      const prog = window.GROUNDWORK_PROGRAM;
      const isDark = state.theme === 'dark';
      const isArctic = state.view3dDisplayMode === 'arctic';
      this._applyTheme(isDark, isArctic);
      this._applyRenderMode(state);
      this._applyLayerColors(state, isDark, isArctic);
      this._syncTerrainMesh();

      // 1. Layers visibility & terrain translucency
      this.contoursGroup.visible = state.layers.contours;
      this.boundaryGroup.visible = state.layers.siteBoundary;
      this.roadsGroup.visible = state.layers.roads;
      this.waterwaysGroup.visible = state.layers.waterways;
      this.buildingsGroup.visible = state.layers.buildings;
      this.plotBuildingsGroup.visible = state.layers.buildings && !!state.layers.plotBuildings;
      this.treesGroup.visible = state.layers.trees;
      this.placedTreesGroup.visible = state.layers.trees !== false;
      this.slabsGroup.visible = state.layers.slabs !== false;
      this.canopiesGroup.visible = state.layers.canopies !== false;
      this.earthworkGroup.visible = state.layers.cutFill;
      this.rainGroup.visible = !!state.layers.rainwater;
      this.waterSystemGroup.visible = state.layers.waterSystem !== false || !!state.layers.rainwater || state.tool === 'water';
      this.sunGroup.visible = !!state.layers.sun;

      if (this.terrainMat.transparent !== state.layers.translucentTerrain) {
        this.terrainMat.transparent = state.layers.translucentTerrain;
        this.terrainMat.opacity = state.layers.translucentTerrain ? 0.56 : 1.0;
        this.terrainMat.depthWrite = !state.layers.translucentTerrain;
        this.terrainMat.needsUpdate = true;
      }

      // 2. Clipping Plane sync (Rhino-style, keep array length 1 to avoid shader recompiles)
      const plane = this.api.getActivePlane();
      if (plane) {
        const basis = eng.getPlaneBasis(plane);
        if (plane.enabled) {
          const n3 = new THREE.Vector3(basis.vx, 0, -basis.vy).normalize();
          const c = -(basis.vx * basis.cx + basis.vy * basis.cy);
          this.clipPlane.normal.copy(n3);
          this.clipPlane.constant = c;
        } else {
          this.clipPlane.set(new THREE.Vector3(0, 1, 0), 1e6);
        }

        this._rebuildClipFrameGeometry(plane, basis);
        if (basis.kind === 'offset' || basis.kind === 'aligned') {
          this.clipFrameGroup.position.set(0, 0, 0);
          this.clipFrameGroup.rotation.set(0, 0, 0);
        } else {
          const gzMid = eng.getGroundZ(basis.cx, basis.cy);
          this.clipFrameGroup.position.set(basis.cx, gzMid - this.zDatum + 6, -basis.cy);
          this.clipFrameGroup.rotation.set(0, basis.rad, 0);
        }
        this.clipFrameGroup.visible = plane.enabled || state.tool === 'section';
      }

      // 3. Space Volumes sync
      const seenIds = new Set();
      for (const vol of state.volumes) {
        seenIds.add(vol.id);
        const dims = eng.getEffectiveDims(vol, state.useGross);
        const roof = eng.getRoofSpec(vol);
        const cat = prog.getSpaceStyle(vol);
        const isSelected = state.selectedIds.includes(vol.id);

        const objOp = this._getObjOpacity(state);
        const isFullOpaque = isArctic || objOp >= 0.995;
        let grp = this.volumeGroups.get(vol.id);
        const sig = `${dims.w.toFixed(3)}|${dims.d.toFixed(3)}|${dims.totalHeight.toFixed(3)}|${dims.floors}|${cat.color}|${roof.type}|${roof.angle}|${roof.dir}|${roof.overhang.toFixed(2)}|${objOp.toFixed(2)}|${isArctic ? 1 : 0}`;
        if (!grp) {
          grp = new THREE.Group();
          grp.userData.volId = vol.id;
          this.scene.add(grp);
          this.volumeGroups.set(vol.id, grp);
        }

        if (grp.userData.sig !== sig || grp.userData.sel !== isSelected || grp.userData.theme !== isDark) {
          while (grp.children.length) {
            const ch = grp.children.pop();
            if (ch.geometry) ch.geometry.dispose();
            if (ch.material) ch.material.dispose();
          }

          const boxGeom = new THREE.BoxGeometry(dims.w, dims.totalHeight, dims.d);
          const boxMat = new THREE.MeshStandardMaterial({
            color: new THREE.Color(isArctic ? (isSelected ? 0xedf2f8 : 0xf7f8fa) : cat.color),
            roughness: isArctic ? 0.94 : 0.72,
            metalness: isArctic ? 0.0 : 0.04,
            transparent: !isFullOpaque,
            opacity: isFullOpaque ? 1.0 : Math.min(0.98, isSelected ? objOp + 0.10 : objOp),
            depthWrite: true,
            clippingPlanes: this.activeClipPlanes
          });
          const boxMesh = new THREE.Mesh(boxGeom, boxMat);
          boxMesh.castShadow = true;
          boxMesh.receiveShadow = true;
          boxMesh.userData.volId = vol.id;
          grp.add(boxMesh);
          grp.userData.boxMesh = boxMesh;
          grp.userData.pickMeshes = [boxMesh];

          const selEdgeColor = isArctic ? 0x1e293b : (isDark ? 0xf2eee6 : 0x11100e);
          const normEdgeColor = isArctic ? 0x9aa2ae : (isDark ? 0xc5bfb2 : 0x3b3832);
          const edgeMat = new THREE.LineBasicMaterial({
            color: isSelected ? selEdgeColor : normEdgeColor,
            clippingPlanes: this.activeClipPlanes
          });
          const edges = new THREE.LineSegments(new THREE.EdgesGeometry(boxGeom), edgeMat);
          grp.add(edges);

          if (roof.type !== 'flat' || roof.overhang > 0.01) {
            const roofColor = isArctic
              ? new THREE.Color(isSelected ? 0xe5ecf5 : 0xeff1f4)
              : new THREE.Color(cat.color).multiplyScalar(isDark ? 0.82 : 0.72);
            const roofMat = new THREE.MeshStandardMaterial({
              color: roofColor,
              roughness: isArctic ? 0.94 : 0.78,
              metalness: isArctic ? 0.0 : 0.05,
              transparent: !isFullOpaque,
              opacity: isFullOpaque ? 1.0 : Math.min(0.98, objOp + 0.12),
              depthWrite: true,
              clippingPlanes: this.activeClipPlanes
            });
            const roofBuilt = this._buildRoofMeshes(vol.id, dims, roof, boxMat, roofMat, edgeMat);
            for (const obj of roofBuilt.objects) grp.add(obj);
            grp.userData.pickMeshes.push(...roofBuilt.pickMeshes);
          }

          // Subtle floor plate divider lines when multi-floor
          if (dims.floors > 1) {
            const linePts = [];
            for (let f = 1; f < dims.floors; f++) {
              const fy = -dims.totalHeight * 0.5 + f * dims.floorHeight;
              const hw = dims.w * 0.5 + 0.02;
              const hd = dims.d * 0.5 + 0.02;
              linePts.push(
                new THREE.Vector3(-hw, fy, -hd), new THREE.Vector3(hw, fy, -hd),
                new THREE.Vector3(hw, fy, -hd), new THREE.Vector3(hw, fy, hd),
                new THREE.Vector3(hw, fy, hd), new THREE.Vector3(-hw, fy, hd),
                new THREE.Vector3(-hw, fy, hd), new THREE.Vector3(-hw, fy, -hd)
              );
            }
            const flGeom = new THREE.BufferGeometry().setFromPoints(linePts);
            const flMat = new THREE.LineBasicMaterial({
              color: isArctic ? 0xb8bec8 : (isDark ? 0xece8df : 0x22201d),
              transparent: true,
              opacity: 0.55,
              clippingPlanes: this.activeClipPlanes
            });
            grp.add(new THREE.LineSegments(flGeom, flMat));
          }

          grp.userData.sig = sig;
          grp.userData.sel = isSelected;
          grp.userData.theme = isDark;
        }

        if (!(opts.skip3DTransformSync && this.transform.object === grp)) {
          grp.position.set(vol.x, vol.zBase + dims.totalHeight * 0.5 - this.zDatum, -vol.y);
          grp.rotation.set(0, vol.rot || 0, 0);
        }
      }

      // Remove deleted volumes
      for (const [id, grp] of this.volumeGroups.entries()) {
        if (!seenIds.has(id)) {
          if (this.transform.object === grp) this.transform.detach();
          this.scene.remove(grp);
          this.volumeGroups.delete(id);
        }
      }

      // 3b. Rebuild Terrain Pads + Retaining Walls, Ramps/Stairs, Cantilever Slabs, Canopies, and Placed Trees
      const modTargets = this._rebuildTerrainModMeshes(state, isDark, opts);
      const circTargets = this._rebuildCirculationMeshes(state, isDark, opts);
      const slabTargets = this._rebuildSlabMeshes(state, isDark, opts);
      const canopyTargets = this._rebuildCanopyMeshes(state, isDark, opts);
      const treeTargets = this._rebuildPlacedTreeMeshes(state, isDark, opts);

      if (
        this.activeCircLiftEnd &&
        (!state.selectedItem || state.selectedItem.kind !== 'circulation' || state.selectedItem.id !== this.activeCircLiftEnd.circId)
      ) {
        this.activeCircLiftEnd = null;
      }

      // Attach TransformControls to primary selected volume, slab, canopy, circulation (or endpoint lift pin), tree, or terrain pad
      if (!this.isTransforming) {
        if (state.selectedIds.length > 0 && state.tool === 'select') {
          const targetGrp = this.volumeGroups.get(state.selectedIds[0]);
          if (targetGrp) {
            this.transform.showX = true; this.transform.showY = true; this.transform.showZ = true;
            if (this.transform.object !== targetGrp) this.transform.attach(targetGrp);
          } else {
            this.transform.detach();
          }
        } else if (state.selectedItem && state.selectedItem.kind === 'slab' && slabTargets.has(state.selectedItem.id)) {
          const slGrp = slabTargets.get(state.selectedItem.id);
          if (!(opts.skip3DTransformSync && this.transform.object === slGrp)) {
            this.transform.showX = true; this.transform.showY = true; this.transform.showZ = true;
            if (this.transform.object !== slGrp) this.transform.attach(slGrp);
          }
        } else if (state.selectedItem && state.selectedItem.kind === 'canopy' && canopyTargets.has(state.selectedItem.id)) {
          const cnGrp = canopyTargets.get(state.selectedItem.id);
          if (!(opts.skip3DTransformSync && this.transform.object === cnGrp)) {
            this.transform.showX = true; this.transform.showY = true; this.transform.showZ = true;
            if (this.transform.object !== cnGrp) this.transform.attach(cnGrp);
          }
        } else if (state.selectedItem && state.selectedItem.kind === 'terrain' && modTargets.has(state.selectedItem.id)) {
          const tGrp = modTargets.get(state.selectedItem.id);
          if (!(opts.skip3DTransformSync && this.transform.object === tGrp)) {
            this.transform.showX = true; this.transform.showY = true; this.transform.showZ = true;
            if (this.transform.object !== tGrp) this.transform.attach(tGrp);
          }
        } else if (state.selectedItem && state.selectedItem.kind === 'tree' && treeTargets.has(state.selectedItem.id)) {
          const trGrp = treeTargets.get(state.selectedItem.id);
          if (!(opts.skip3DTransformSync && this.transform.object === trGrp)) {
            this.transform.showX = true; this.transform.showY = true; this.transform.showZ = true;
            if (this.transform.object !== trGrp) this.transform.attach(trGrp);
          }
        } else if (state.selectedItem && state.selectedItem.kind === 'circulation' && circTargets.has(state.selectedItem.id)) {
          if (this.activeCircLiftEnd && this.activeCircLiftEnd.circId === state.selectedItem.id) {
            const circ = (state.circulations || []).find(c => c.id === state.selectedItem.id);
            const prof = circ ? window.GROUNDWORK_SITE_TOOLS.computeCirculationProfile(circ, state.volumes, state.useGross) : null;
            if (prof) {
              const ep = this.activeCircLiftEnd.end === 'start' ? prof.startPt : prof.endPt;
              const ez = this.activeCircLiftEnd.end === 'start' ? prof.zStart : prof.zEnd;
              if (!(opts.skip3DTransformSync && this.transform.object === this.circEndProxy)) {
                this.circEndProxy.position.set(ep.x, ez - this.zDatum, -ep.y);
              }
              this.transform.showX = false; this.transform.showY = true; this.transform.showZ = false;
              if (this.transform.object !== this.circEndProxy) this.transform.attach(this.circEndProxy);
            }
          } else {
            const cGrp = circTargets.get(state.selectedItem.id);
            if (!(opts.skip3DTransformSync && this.transform.object === cGrp)) {
              this.transform.showX = true; this.transform.showY = true; this.transform.showZ = true;
              if (this.transform.object !== cGrp) this.transform.attach(cGrp);
            }
          }
        } else {
          this.transform.detach();
        }
      }

      // Revit-style non-jumping orbit pivot store around selected object(s)
      const selInfo = this._getSelectionPivot3D(state);
      this._selectionPivot = selInfo ? selInfo.pivot.clone() : null;
      const hintEl = document.getElementById('vp3dOrbitHint');
      if (hintEl) {
        if (!selInfo) {
          hintEl.textContent = 'RMB / 2-Finger Orbit · MMB / Shift+Swipe Pan · Pinch Zoom';
        } else if (selInfo.count === 1 && selInfo.primaryLabel) {
          hintEl.textContent = `RMB Orbit Pivot: ${selInfo.primaryLabel} · 2F Orbit · Space Pan`;
        } else {
          hintEl.textContent = `RMB Orbit Pivot: ${selInfo.count} selected · 2F Orbit`;
        }
      }

      // 4. Rebuild Cut & Fill Soil Meshes + Lifted Mass Posts + Clipping Caps + Rainwater + Water System + Sun Dome
      this._rebuildEarthworkMeshes(state);
      this._rebuildVolumeSupportPosts(state, isDark);
      this._rebuildClipCaps(state, isDark);
      this._rebuildRainwaterMeshes(state, isDark);
      this._rebuildWaterSystemMeshes(state, isDark, opts);
      this._syncSun3D(state, isDark);

      // 5. Rebuild 3D Dimensions
      this._rebuildDimensions();

      // 6. Sync clean HTML 3D labels (Name + Area ONLY, NO keywords) + Isolated Focused Edit ghosting & handles
      this._syncLabelElements(state);
      this._applyIsolationVisuals(state, isDark);
      this._needsRender = true;
    }

    _rebuildEarthworkMeshes(state) {
      const eng = window.GROUNDWORK_ENGINE;
      const isArctic = !!(state && state.view3dDisplayMode === 'arctic');
      const cutHex = isArctic ? '#cbd1d9' : ((this.api.getLayerColor && this.api.getLayerColor('cut')) || '#b85d43');
      const fillHex = isArctic ? '#e0e4ea' : ((this.api.getLayerColor && this.api.getLayerColor('fill')) || '#c9a252');
      const on = !!state.layers.cutFill;
      const tVer = eng.getTerrainVersion ? eng.getTerrainVersion() : 0;
      const ewVer = eng.getEarthworkContextVersion ? eng.getEarthworkContextVersion() : 0;
      const sig = on
        ? `${tVer}|${ewVer}|${state.useGross}|${state.renderMode || 'presentation'}|${isArctic ? 1 : 0}|${cutHex}|${fillHex}|${state.volumes.map(v => `${v.id}:${v.x.toFixed(2)},${v.y.toFixed(2)},${v.zBase.toFixed(2)},${v.w.toFixed(2)},${v.d.toFixed(2)},${(v.rot || 0).toFixed(3)},${v.foundationMode || 'fill'}`).join(';')}`
        : 'off';
      if (this._ewSig === sig) return;
      this._ewSig = sig;

      while (this.earthworkGroup.children.length) {
        const ch = this.earthworkGroup.children.pop();
        if (ch.geometry) ch.geometry.dispose();
        if (ch.material) ch.material.dispose();
      }
      if (!on) return;

      const cutPos = [];
      const fillPos = [];
      const maxSamples = state.renderMode === 'performance' ? 12 : 20;

      const pushTri3 = (arr, ax, ay, az, bx, by, bz, cx, cy, cz) => {
        arr.push(ax, ay, az, bx, by, bz, cx, cy, cz);
      };

      // Exact linear-interpolated clipping of a triangle against d = gz - zB = 0
      const lerpV = (a, b) => {
        const denom = a.d - b.d;
        const t = Math.abs(denom) > 1e-9 ? Math.max(0, Math.min(1, a.d / denom)) : 0.5;
        return {
          x: a.x + (b.x - a.x) * t,
          z: a.z + (b.z - a.z) * t,
          gz: a.gz + (b.gz - a.gz) * t,
          d: 0
        };
      };
      const clipTriByZero = (v0, v1, v2, keepPos) => {
        const sgn = keepPos ? 1 : -1;
        const inp = [v0, v1, v2];
        const out = [];
        for (let i = 0; i < 3; i++) {
          const a = inp[i];
          const b = inp[(i + 1) % 3];
          const inA = a.d * sgn >= -1e-6;
          const inB = b.d * sgn >= -1e-6;
          if (inA && inB) {
            out.push(b);
          } else if (inA && !inB) {
            out.push(lerpV(a, b));
          } else if (!inA && inB) {
            out.push(lerpV(a, b));
            out.push(b);
          }
        }
        return out;
      };

      // Emit exact zero-crossing-clipped outward vertical skirt along CCW perimeter segment A -> B
      const pushClippedSkirt = (arr, a, b, zB, isCut) => {
        const sgn = isCut ? 1 : -1;
        const inA = a.d * sgn > 1e-5;
        const inB = b.d * sgn > 1e-5;
        if (!inA && !inB) return;
        let p0 = a;
        let p1 = b;
        if (inA && !inB) {
          p1 = lerpV(a, b);
        } else if (!inA && inB) {
          p0 = lerpV(a, b);
        }
        if (Math.hypot(p1.x - p0.x, p1.z - p0.z) < 1e-4) return;
        const y0Bot = isCut ? zB : p0.gz;
        const y0Top = isCut ? (p0.gz + 0.012) : (zB - 0.006);
        const y1Bot = isCut ? zB : p1.gz;
        const y1Top = isCut ? (p1.gz + 0.012) : (zB - 0.006);
        if (y0Top - y0Bot > 1e-4 || y1Top - y1Bot > 1e-4) {
          if (y0Top - y0Bot <= 1e-4) {
            pushTri3(arr, p0.x, y0Bot, p0.z, p1.x, y1Bot, p1.z, p1.x, y1Top, p1.z);
          } else if (y1Top - y1Bot <= 1e-4) {
            pushTri3(arr, p0.x, y0Bot, p0.z, p1.x, y1Bot, p1.z, p0.x, y0Top, p0.z);
          } else {
            pushTri3(arr, p0.x, y0Bot, p0.z, p1.x, y1Bot, p1.z, p1.x, y1Top, p1.z);
            pushTri3(arr, p0.x, y0Bot, p0.z, p1.x, y1Top, p1.z, p0.x, y0Top, p0.z);
          }
        }
      };

      const emitClippedPrismPoly = (arr, poly, zB, isCut) => {
        if (poly.length < 3) return;
        for (let k = 1; k < poly.length - 1; k++) {
          const p0 = poly[0], p1 = poly[k], p2 = poly[k + 1];
          const maxDepth = isCut
            ? Math.max(p0.d, p1.d, p2.d)
            : Math.max(-p0.d, -p1.d, -p2.d);
          if (maxDepth < 0.005) continue;
          if (isCut) {
            // Top terrain-hugging slope (+Y normal) + flat base (-Y normal)
            pushTri3(arr, p0.x, p0.gz + 0.012, p0.z, p1.x, p1.gz + 0.012, p1.z, p2.x, p2.gz + 0.012, p2.z);
            pushTri3(arr, p0.x, zB, p0.z, p2.x, zB, p2.z, p1.x, zB, p1.z);
          } else {
            // Flat top pad under mass (+Y normal) + terrain-hugging bottom contact (-Y normal)
            pushTri3(arr, p0.x, zB - 0.006, p0.z, p1.x, zB - 0.006, p1.z, p2.x, zB - 0.006, p2.z);
            pushTri3(arr, p0.x, p0.gz, p0.z, p2.x, p2.gz, p2.z, p1.x, p1.gz, p1.z);
          }
        }
      };

      for (const vol of state.volumes) {
        const ew = eng.computeEarthwork(vol, state.useGross, maxSamples);
        const stride = ew.nx + 1;
        const zB = ew.zBase - this.zDatum;
        const getMask = (ix, iy) => {
          if (ix < 0 || ix >= ew.nx || iy < 0 || iy >= ew.ny) return 2;
          return ew.cellMask ? ew.cellMask[iy * ew.nx + ix] : 0;
        };

        for (let iy = 0; iy < ew.ny; iy++) {
          for (let ix = 0; ix < ew.nx; ix++) {
            const mask = getMask(ix, iy);
            if (mask === 2) continue;

            const i00 = iy * stride + ix;
            const i10 = i00 + 1;
            const i01 = i00 + stride;
            const i11 = i01 + 1;

            const gz00 = ew.cornerGZ[i00] - this.zDatum;
            const gz10 = ew.cornerGZ[i10] - this.zDatum;
            const gz11 = ew.cornerGZ[i11] - this.zDatum;
            const gz01 = ew.cornerGZ[i01] - this.zDatum;

            const v00 = { x: ew.cornerX[i00], z: -ew.cornerY[i00], gz: gz00, d: gz00 - zB };
            const v10 = { x: ew.cornerX[i10], z: -ew.cornerY[i10], gz: gz10, d: gz10 - zB };
            const v11 = { x: ew.cornerX[i11], z: -ew.cornerY[i11], gz: gz11, d: gz11 - zB };
            const v01 = { x: ew.cornerX[i01], z: -ew.cornerY[i01], gz: gz01, d: gz01 - zB };

            const maxD = Math.max(v00.d, v10.d, v11.d, v01.d);
            const minD = Math.min(v00.d, v10.d, v11.d, v01.d);

            // Cut prism (ground above zBase) clipped along exact gz === zBase contour
            if (maxD > 0.008) {
              emitClippedPrismPoly(cutPos, clipTriByZero(v00, v10, v11, true), zB, true);
              emitClippedPrismPoly(cutPos, clipTriByZero(v00, v11, v01, true), zB, true);
              if (getMask(ix, iy - 1) === 2) pushClippedSkirt(cutPos, v00, v10, zB, true);
              if (getMask(ix + 1, iy) === 2) pushClippedSkirt(cutPos, v10, v11, zB, true);
              if (getMask(ix, iy + 1) === 2) pushClippedSkirt(cutPos, v11, v01, zB, true);
              if (getMask(ix - 1, iy) === 2) pushClippedSkirt(cutPos, v01, v00, zB, true);
            }

            // Fill prism (ground below zBase) clipped along exact gz === zBase contour
            if (mask === 0 && minD < -0.008) {
              emitClippedPrismPoly(fillPos, clipTriByZero(v00, v10, v11, false), zB, false);
              emitClippedPrismPoly(fillPos, clipTriByZero(v00, v11, v01, false), zB, false);
              if (getMask(ix, iy - 1) !== 0) pushClippedSkirt(fillPos, v00, v10, zB, false);
              if (getMask(ix + 1, iy) !== 0) pushClippedSkirt(fillPos, v10, v11, zB, false);
              if (getMask(ix, iy + 1) !== 0) pushClippedSkirt(fillPos, v11, v01, zB, false);
              if (getMask(ix - 1, iy) !== 0) pushClippedSkirt(fillPos, v01, v00, zB, false);
            }
          }
        }
      }

      if (cutPos.length > 0) {
        const gCut = new THREE.BufferGeometry();
        gCut.setAttribute('position', new THREE.Float32BufferAttribute(cutPos, 3));
        gCut.computeVertexNormals();
        const mCut = new THREE.MeshStandardMaterial({
          color: new THREE.Color(cutHex),
          roughness: isArctic ? 0.95 : 0.85,
          transparent: true,
          opacity: isArctic ? 0.85 : 0.62,
          side: THREE.FrontSide,
          depthWrite: true,
          polygonOffset: true,
          polygonOffsetFactor: -1,
          clippingPlanes: this.activeClipPlanes
        });
        this.earthworkGroup.add(new THREE.Mesh(gCut, mCut));
      }

      if (fillPos.length > 0) {
        const gFill = new THREE.BufferGeometry();
        gFill.setAttribute('position', new THREE.Float32BufferAttribute(fillPos, 3));
        gFill.computeVertexNormals();
        const mFill = new THREE.MeshStandardMaterial({
          color: new THREE.Color(fillHex),
          roughness: isArctic ? 0.95 : 0.85,
          transparent: true,
          opacity: isArctic ? 0.85 : 0.78,
          side: THREE.FrontSide,
          depthWrite: true,
          polygonOffset: true,
          polygonOffsetFactor: -1,
          clippingPlanes: this.activeClipPlanes
        });
        this.earthworkGroup.add(new THREE.Mesh(gFill, mFill));
      }
    }

    _rebuildVolumeSupportPosts(state, isDark) {
      const eng = window.GROUNDWORK_ENGINE;
      const isArctic = !!(state && state.view3dDisplayMode === 'arctic');
      const lifted = (state.volumes || []).filter(v => v.foundationMode === 'posts');
      const tVer = eng.getTerrainVersion ? eng.getTerrainVersion() : 0;
      const ewVer = eng.getEarthworkContextVersion ? eng.getEarthworkContextVersion() : 0;
      const sig = lifted.length
        ? `${isDark}|${isArctic ? 1 : 0}|${tVer}|${ewVer}|${state.useGross}|${lifted.map(v => `${v.id}:${v.x.toFixed(2)},${v.y.toFixed(2)},${v.zBase.toFixed(2)},${v.w.toFixed(2)},${v.d.toFixed(2)},${(v.rot || 0).toFixed(3)},${v.postSpacing || 3.5}`).join(';')}`
        : 'none';
      if (this._postsSig === sig) return;
      this._postsSig = sig;
      this._disposeGroup(this.volumePostsGroup);
      if (!lifted.length) return;

      const postMat = new THREE.MeshStandardMaterial({
        color: isArctic ? 0xd4d8de : (isDark ? 0x8f887d : 0x565047),
        roughness: isArctic ? 0.92 : 0.72,
        metalness: isArctic ? 0.0 : 0.18,
        clippingPlanes: this.activeClipPlanes
      });
      const footingMat = new THREE.MeshStandardMaterial({
        color: isArctic ? 0xc8cdd4 : (isDark ? 0x676158 : 0x7d7669),
        roughness: 0.9,
        clippingPlanes: this.activeClipPlanes
      });

      for (const vol of lifted) {
        const dims = eng.getEffectiveDims(vol, state.useGross);
        const hw = Math.max(0.4, dims.w * 0.5 - 0.35);
        const hd = Math.max(0.4, dims.d * 0.5 - 0.35);
        const sp = Math.max(1.8, Math.min(8.0, Number(vol.postSpacing) || 3.5));
        const nx = Math.max(2, Math.round((hw * 2) / sp) + 1);
        const ny = Math.max(2, Math.round((hd * 2) / sp) + 1);
        const c = Math.cos(vol.rot || 0);
        const s = Math.sin(vol.rot || 0);

        // Under-floor structural bearer plinth frame
        const bearerG = new THREE.BoxGeometry(dims.w - 0.12, 0.24, dims.d - 0.12);
        const bearerM = new THREE.Mesh(bearerG, postMat);
        bearerM.position.set(vol.x, vol.zBase - 0.12 - this.zDatum, -vol.y);
        bearerM.rotation.y = vol.rot || 0;
        bearerM.castShadow = true;
        bearerM.receiveShadow = true;
        this.volumePostsGroup.add(bearerM);

        // Grid of structural columns down to live terrain / pad / slab surface
        for (let iy = 0; iy < ny; iy++) {
          const lv = -hd + (2 * hd) * (iy / (ny - 1));
          for (let ix = 0; ix < nx; ix++) {
            const lu = -hw + (2 * hw) * (ix / (nx - 1));
            const wx = vol.x + lu * c - lv * s;
            const wy = vol.y + lu * s + lv * c;
            const supZ = eng.getSupportSurfaceZ
              ? eng.getSupportSurfaceZ(wx, wy, { maxZ: vol.zBase + 0.05 })
              : eng.getGroundZ(wx, wy);
            const hCol = vol.zBase - 0.20 - supZ;
            if (hCol <= 0.12) continue;
            const colG = new THREE.BoxGeometry(0.28, hCol + 0.25, 0.28);
            const colM = new THREE.Mesh(colG, postMat);
            colM.position.set(wx, supZ + (hCol - 0.05) * 0.5 - this.zDatum, -wy);
            colM.rotation.y = vol.rot || 0;
            colM.castShadow = true;
            colM.receiveShadow = true;
            this.volumePostsGroup.add(colM);

            const footG = new THREE.BoxGeometry(0.62, 0.22, 0.62);
            const footM = new THREE.Mesh(footG, footingMat);
            footM.position.set(wx, supZ + 0.04 - this.zDatum, -wy);
            footM.rotation.y = vol.rot || 0;
            this.volumePostsGroup.add(footM);
          }
        }
      }
    }

    _rebuildDimensions() {
      const state = this.api.getState();
      const isDark = state.theme === 'dark';
      const dims = state.dimensions.filter(d => d.view === '3d');
      const all = this.dimDraft ? [...dims, { ...this.dimDraft, draft: true }] : dims;
      const dSig = `${isDark}|${all.map(d => `${d.id || 'draft'}:${d.p1.x.toFixed(2)},${d.p1.y.toFixed(2)},${d.p1.z.toFixed(2)}:${d.p2.x.toFixed(2)},${d.p2.y.toFixed(2)},${d.p2.z.toFixed(2)}`).join(';')}`;
      if (this._dimSig === dSig) return;
      this._dimSig = dSig;
      this._needsRender = true;

      while (this.dimGroup.children.length) {
        const ch = this.dimGroup.children.pop();
        if (ch.geometry) ch.geometry.dispose();
        if (ch.material) ch.material.dispose();
      }
      for (const dl of this.dimLabelEls) {
        if (dl && dl.el && dl.el.remove) dl.el.remove();
      }
      this.dimLabelEls = [];

      for (const d of all) {
        const a = this.toThree(d.p1.x, d.p1.y, d.p1.z + 0.15);
        const b = this.toThree(d.p2.x, d.p2.y, d.p2.z + 0.15);
        const geom = new THREE.BufferGeometry().setFromPoints([a, b]);
        const lineCol = d.draft ? (isDark ? 0xa49d91 : 0x6d685f) : (isDark ? 0xece8df : 0x22201d);
        const mat = new THREE.LineBasicMaterial({ color: lineCol });
        this.dimGroup.add(new THREE.Line(geom, mat));

        const el = document.createElement('div');
        el.className = 'label-3d';
        const dist3d = Math.hypot(d.p2.x - d.p1.x, d.p2.y - d.p1.y, d.p2.z - d.p1.z);
        const dHoriz = Math.hypot(d.p2.x - d.p1.x, d.p2.y - d.p1.y);
        const dz = d.p2.z - d.p1.z;
        el.textContent = `${dist3d.toFixed(2)} m (H ${dHoriz.toFixed(1)} · ΔZ ${dz >= 0 ? '+' : ''}${dz.toFixed(1)}m)`;
        this.labelLayer.appendChild(el);
        this.dimLabelEls.push({
          el,
          pos: new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5),
          a: a.clone(),
          b: b.clone(),
          isDraft: !!d.draft
        });
      }
    }

    _syncLabelElements(state) {
      const seen = new Set();
      const showVolNames = state.layers.labels3d !== false;
      for (const vol of state.volumes) {
        seen.add(vol.id);
        const dims = window.GROUNDWORK_ENGINE.getEffectiveDims(vol, state.useGross);
        let el = this.labelEls.get(vol.id);
        if (!el) {
          el = document.createElement('div');
          el.className = 'label-3d';
          this.labelLayer.appendChild(el);
          this.labelEls.set(vol.id, el);
        }
        el.classList.toggle('selected', state.selectedIds.includes(vol.id));
        if (!showVolNames) el.style.display = 'none';
        // Strictly NO keywords in 3D view — Name & Area only!
        const areaText = dims.floors > 1
          ? `${dims.totalArea.toFixed(0)} m² (${dims.floors}F)`
          : `${dims.totalArea.toFixed(0)} m²`;
        el.innerHTML = `${this._esc(vol.ref + ' ' + vol.short)}<span class="label-3d-area">${areaText}</span>`;
      }

      for (const [id, el] of this.labelEls.entries()) {
        if (!seen.has(id)) {
          el.remove();
          this.labelEls.delete(id);
        }
      }
      if (showVolNames) this._updateProjectedLabels();
    }

    _updateProjectedLabels() {
      const state = this.api.getState();
      const w = this.container.clientWidth;
      const h = this.container.clientHeight;
      if (w < 4 || h < 4) return;
      const plane = this.api.getActivePlane();
      const eng = window.GROUNDWORK_ENGINE;
      const tmp = new THREE.Vector3();
      const tmpA = new THREE.Vector3();
      const tmpB = new THREE.Vector3();

      const showVolNames = state.layers.labels3d !== false;
      for (const vol of state.volumes) {
        const el = this.labelEls.get(vol.id);
        if (!el) continue;
        if (!showVolNames) {
          el.style.display = 'none';
          continue;
        }
        const dims = eng.getEffectiveDims(vol, state.useGross);
        const roof = eng.getRoofSpec(vol);
        const apexRise = eng.getRoofApexRise(dims, roof);
        tmp.set(vol.x, vol.zBase + dims.totalHeight + apexRise + 0.55 - this.zDatum, -vol.y);

        // Hide if clipped away by active clipping plane
        if (plane && plane.enabled && this.clipPlane.distanceToPoint(tmp) < -0.5) {
          el.style.display = 'none';
          continue;
        }

        tmp.project(this.camera);
        if (tmp.z > 1 || tmp.z < -1) {
          el.style.display = 'none';
          continue;
        }
        const sx = (tmp.x * 0.5 + 0.5) * w;
        const sy = (-tmp.y * 0.5 + 0.5) * h;
        if (sx < -40 || sx > w + 40 || sy < -20 || sy > h + 20) {
          el.style.display = 'none';
          continue;
        }
        el.style.display = 'block';
        el.style.left = sx.toFixed(1) + 'px';
        el.style.top = sy.toFixed(1) + 'px';
      }

      for (const dl of this.dimLabelEls) {
        if (!dl || !dl.el) continue;
        if (!dl.isDraft && dl.a && dl.b) {
          tmpA.copy(dl.a).project(this.camera);
          tmpB.copy(dl.b).project(this.camera);
          const sDist = Math.hypot((tmpA.x - tmpB.x) * 0.5 * w, (tmpA.y - tmpB.y) * 0.5 * h);
          if (sDist < 54) {
            dl.el.style.display = 'none';
            continue;
          }
        }
        tmp.copy(dl.pos).project(this.camera);
        if (tmp.z > 1 || tmp.z < -1) {
          dl.el.style.display = 'none';
          continue;
        }
        dl.el.style.display = 'block';
        dl.el.style.left = ((tmp.x * 0.5 + 0.5) * w).toFixed(1) + 'px';
        dl.el.style.top = ((-tmp.y * 0.5 + 0.5) * h).toFixed(1) + 'px';
      }
    }

    _animate() {
      requestAnimationFrame(() => this._animate());
      if (this.container.offsetParent === null) return; // hidden viewport
      const orbitChanged = this.orbit.update();
      const cp = this.camera.position;
      const ct = this.orbit.target;
      const camSig = `${cp.x.toFixed(3)},${cp.y.toFixed(3)},${cp.z.toFixed(3)}|${ct.x.toFixed(3)},${ct.y.toFixed(3)},${ct.z.toFixed(3)}`;
      if (!orbitChanged && camSig === this._lastCamSig && !this._needsRender) return;
      this._lastCamSig = camSig;
      this._needsRender = false;
      this.renderer.render(this.scene, this.camera);
      this._updateProjectedLabels();
    }

    captureImageDataURL() {
      this.renderer.render(this.scene, this.camera);
      return this.renderer.domElement.toDataURL('image/png');
    }

    _buildRoofMeshes(volId, dims, roof, boxMat, roofMat, edgeMat) {
      const eng = window.GROUNDWORK_ENGINE;
      const hw = dims.w * 0.5;
      const hd = dims.d * 0.5;
      const ov = roof.overhang || 0;
      const ehw = hw + ov;
      const ehd = hd + ov;
      const yEave = dims.totalHeight * 0.5;
      const thick = 0.16;

      const riseAt = (lx, ly) => eng.getRoofRiseAtLocal(lx, ly, dims.w, dims.d, roof);
      const pt = (lx, ly, extraY = 0) => [lx, yEave + riseAt(lx, ly) + extraY, -ly];
      const basePt = (lx, ly) => [lx, yEave, -ly];

      const pushTri = (arr, a, b, c, ox, oy, oz) => {
        const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
        const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
        const nx = uy * vz - uz * vy;
        const ny = uz * vx - ux * vz;
        const nz = ux * vy - uy * vx;
        if (nx * ox + ny * oy + nz * oz >= 0) {
          arr.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
        } else {
          arr.push(a[0], a[1], a[2], c[0], c[1], c[2], b[0], b[1], b[2]);
        }
      };
      const pushQuad = (arr, a, b, c, d, ox, oy, oz) => {
        pushTri(arr, a, b, c, ox, oy, oz);
        pushTri(arr, a, c, d, ox, oy, oz);
      };

      const objects = [];
      const pickMeshes = [];

      // 1. Under-roof wall infill (gable ends / skillion high wall & cheeks)
      const underPos = [];
      if (roof.type === 'skillion') {
        const ring = [[-hw, -hd, 0, 1], [hw, -hd, 1, 0], [hw, hd, 0, -1], [-hw, hd, -1, 0]];
        for (let i = 0; i < 4; i++) {
          const [ax, ay, ox, oz] = ring[i];
          const [bx, by] = ring[(i + 1) % 4];
          const ha = riseAt(ax, ay), hb = riseAt(bx, by);
          if (ha > 0.005 || hb > 0.005) {
            pushQuad(underPos, basePt(ax, ay), basePt(bx, by), pt(bx, by), pt(ax, ay), ox, 0, oz);
          }
        }
        pushQuad(underPos, pt(-hw, -hd), pt(hw, -hd), pt(hw, hd), pt(-hw, hd), 0, 1, 0);
      } else if (roof.type === 'gable') {
        if (roof.dir === 0 || roof.dir === 180) {
          pushTri(underPos, basePt(-hw, -hd), basePt(-hw, hd), pt(-hw, 0), -1, 0, 0);
          pushTri(underPos, basePt(hw, -hd), basePt(hw, hd), pt(hw, 0), 1, 0, 0);
          pushQuad(underPos, pt(-hw, -hd), pt(hw, -hd), pt(hw, 0), pt(-hw, 0), 0, 1, 0);
          pushQuad(underPos, pt(-hw, 0), pt(hw, 0), pt(hw, hd), pt(-hw, hd), 0, 1, 0);
        } else {
          pushTri(underPos, basePt(-hw, -hd), basePt(hw, -hd), pt(0, -hd), 0, 0, 1);
          pushTri(underPos, basePt(-hw, hd), basePt(hw, hd), pt(0, hd), 0, 0, -1);
          pushQuad(underPos, pt(-hw, -hd), pt(0, -hd), pt(0, hd), pt(-hw, hd), 0, 1, 0);
          pushQuad(underPos, pt(0, -hd), pt(hw, -hd), pt(hw, hd), pt(0, hd), 0, 1, 0);
        }
      }

      if (underPos.length > 0) {
        const uGeom = new THREE.BufferGeometry();
        uGeom.setAttribute('position', new THREE.Float32BufferAttribute(underPos, 3));
        uGeom.computeVertexNormals();
        const uMesh = new THREE.Mesh(uGeom, boxMat);
        uMesh.castShadow = true;
        uMesh.receiveShadow = true;
        uMesh.userData.volId = volId;
        objects.push(uMesh);
        pickMeshes.push(uMesh);
        objects.push(new THREE.LineSegments(new THREE.EdgesGeometry(uGeom, 14), edgeMat));
      }

      // 2. Overhanging roof cap slab
      const capPos = [];
      const addCapQuad = (c0, c1, c2, c3) => {
        pushQuad(capPos, pt(c0[0], c0[1], thick), pt(c1[0], c1[1], thick), pt(c2[0], c2[1], thick), pt(c3[0], c3[1], thick), 0, 1, 0);
        pushQuad(capPos, pt(c0[0], c0[1], 0), pt(c1[0], c1[1], 0), pt(c2[0], c2[1], 0), pt(c3[0], c3[1], 0), 0, -1, 0);
      };
      const addCapTri = (c0, c1, c2) => {
        pushTri(capPos, pt(c0[0], c0[1], thick), pt(c1[0], c1[1], thick), pt(c2[0], c2[1], thick), 0, 1, 0);
        pushTri(capPos, pt(c0[0], c0[1], 0), pt(c1[0], c1[1], 0), pt(c2[0], c2[1], 0), 0, -1, 0);
      };
      const addFasciaSeg = (ax, ay, bx, by, ox, oz) => {
        pushQuad(capPos, pt(ax, ay, 0), pt(bx, by, 0), pt(bx, by, thick), pt(ax, ay, thick), ox, 0, oz);
      };

      if (roof.type === 'flat' || roof.type === 'skillion') {
        addCapQuad([-ehw, -ehd], [ehw, -ehd], [ehw, ehd], [-ehw, ehd]);
        addFasciaSeg(-ehw, -ehd, ehw, -ehd, 0, 1);
        addFasciaSeg(ehw, -ehd, ehw, ehd, 1, 0);
        addFasciaSeg(ehw, ehd, -ehw, ehd, 0, -1);
        addFasciaSeg(-ehw, ehd, -ehw, -ehd, -1, 0);
      } else if (roof.type === 'gable') {
        if (roof.dir === 0 || roof.dir === 180) {
          addCapQuad([-ehw, -ehd], [ehw, -ehd], [ehw, 0], [-ehw, 0]);
          addCapQuad([-ehw, 0], [ehw, 0], [ehw, ehd], [-ehw, ehd]);
          addFasciaSeg(-ehw, -ehd, ehw, -ehd, 0, 1);
          addFasciaSeg(ehw, ehd, -ehw, ehd, 0, -1);
          addFasciaSeg(ehw, -ehd, ehw, 0, 1, 0);
          addFasciaSeg(ehw, 0, ehw, ehd, 1, 0);
          addFasciaSeg(-ehw, ehd, -ehw, 0, -1, 0);
          addFasciaSeg(-ehw, 0, -ehw, -ehd, -1, 0);
        } else {
          addCapQuad([-ehw, -ehd], [0, -ehd], [0, ehd], [-ehw, ehd]);
          addCapQuad([0, -ehd], [ehw, -ehd], [ehw, ehd], [0, ehd]);
          addFasciaSeg(ehw, -ehd, ehw, ehd, 1, 0);
          addFasciaSeg(-ehw, ehd, -ehw, -ehd, -1, 0);
          addFasciaSeg(-ehw, -ehd, 0, -ehd, 0, 1);
          addFasciaSeg(0, -ehd, ehw, -ehd, 0, 1);
          addFasciaSeg(ehw, ehd, 0, ehd, 0, -1);
          addFasciaSeg(0, ehd, -ehw, ehd, 0, -1);
        }
      } else {
        // hip (note ehw - ehd === hw - hd)
        if (hw >= hd) {
          const rx = hw - hd;
          if (rx > 0.02) {
            addCapQuad([-ehw, -ehd], [ehw, -ehd], [rx, 0], [-rx, 0]);
            addCapQuad([-rx, 0], [rx, 0], [ehw, ehd], [-ehw, ehd]);
          } else {
            addCapTri([-ehw, -ehd], [ehw, -ehd], [0, 0]);
            addCapTri([-ehw, ehd], [ehw, ehd], [0, 0]);
          }
          addCapTri([-ehw, -ehd], [-ehw, ehd], [-rx, 0]);
          addCapTri([ehw, -ehd], [ehw, ehd], [rx, 0]);
        } else {
          const ry = hd - hw;
          if (ry > 0.02) {
            addCapQuad([-ehw, -ehd], [0, -ry], [0, ry], [-ehw, ehd]);
            addCapQuad([0, -ry], [ehw, -ehd], [ehw, ehd], [0, ry]);
          } else {
            addCapTri([-ehw, -ehd], [-ehw, ehd], [0, 0]);
            addCapTri([ehw, -ehd], [ehw, ehd], [0, 0]);
          }
          addCapTri([-ehw, -ehd], [ehw, -ehd], [0, -ry]);
          addCapTri([-ehw, ehd], [ehw, ehd], [0, ry]);
        }
        addFasciaSeg(-ehw, -ehd, ehw, -ehd, 0, 1);
        addFasciaSeg(ehw, -ehd, ehw, ehd, 1, 0);
        addFasciaSeg(ehw, ehd, -ehw, ehd, 0, -1);
        addFasciaSeg(-ehw, ehd, -ehw, -ehd, -1, 0);
      }

      if (capPos.length > 0) {
        const cGeom = new THREE.BufferGeometry();
        cGeom.setAttribute('position', new THREE.Float32BufferAttribute(capPos, 3));
        cGeom.computeVertexNormals();
        const cMesh = new THREE.Mesh(cGeom, roofMat);
        cMesh.castShadow = true;
        cMesh.receiveShadow = true;
        cMesh.userData.volId = volId;
        objects.push(cMesh);
        pickMeshes.push(cMesh);
        objects.push(new THREE.LineSegments(new THREE.EdgesGeometry(cGeom, 12), edgeMat));
      }

      return { objects, pickMeshes };
    }

    _clearSnapGuides() {
      if (!this.snapGuideGroup) return;
      while (this.snapGuideGroup.children.length) {
        const ch = this.snapGuideGroup.children.pop();
        if (ch.geometry) ch.geometry.dispose();
        if (ch.material) ch.material.dispose();
      }
    }

    _compute3DSnap(item, dragIds, state, snapZ, activeAxis = 'XYZ') {
      const eng = window.GROUNDWORK_ENGINE;
      const siteTools = window.GROUNDWORK_SITE_TOOLS;
      // Camera-distance adaptive tolerances so 3D snapping catches reliably both up close and zoomed out
      const camDist = this.projectionMode === 'parallel'
        ? (this.orthoHalfH / Math.max(0.05, this.orthoCamera.zoom || 1)) * 2.2
        : Math.max(8, this.camera.position.distanceTo(this.orbit.target));
      const xyTol = Math.max(0.85, Math.min(2.2, camDist * 0.014));
      const zTol = Math.max(0.50, Math.min(1.15, camDist * 0.008));
      const isDark = state.theme === 'dark';
      const axStr = String(activeAxis || 'XYZ').toUpperCase();
      const snapXY = axStr === 'XYZ' || axStr.includes('X') || axStr.includes('Z');
      const allowZ = !!snapZ && (axStr === 'XYZ' || axStr.includes('Y'));

      const targets = [];
      for (const v of state.volumes) {
        if (!dragIds.has(v.id)) {
          const d = eng.getEffectiveDims(v, state.useGross);
          targets.push({ id: v.id, x: v.x, y: v.y, w: d.w, d: d.d, rot: v.rot || 0, zBase: v.zBase, zTop: v.zBase + d.totalHeight });
        }
      }
      for (const c of (state.circulations || [])) {
        if (!dragIds.has(c.id)) {
          const prof = siteTools.computeCirculationProfile(c, state.volumes, state.useGross);
          targets.push({ id: c.id, x: c.x, y: c.y, w: c.length, d: c.width, rot: c.rot || 0, zBase: prof.zStart, zTop: prof.zEnd });
        }
      }
      for (const m of (state.terrainMods || [])) {
        if (dragIds.has(m.id)) continue;
        if (m.pts && m.pts.length >= 3) {
          const obb = siteTools.getTerrainModOBB(m);
          const st = siteTools.getPolygonStats(m.pts);
          const padZ = m.mode === 'offset' ? st.avgOrigZ + (m.deltaZ || 0) : m.targetZ;
          targets.push({ id: m.id, x: obb.cx, y: obb.cy, w: obb.w, d: obb.d, rot: obb.rot, zBase: padZ, zTop: padZ });
        }
      }
      for (const sl of (state.slabs || [])) {
        if (dragIds.has(sl.id)) continue;
        if (sl.pts && sl.pts.length >= 3) {
          const obb = siteTools.getTerrainModOBB(sl);
          targets.push({ id: sl.id, x: obb.cx, y: obb.cy, w: obb.w, d: obb.d, rot: obb.rot, zBase: sl.zTop - (sl.thickness || 0.35), zTop: sl.zTop });
        }
      }
      for (const cn of (state.canopies || [])) {
        if (dragIds.has(cn.id)) continue;
        if (cn.pts && cn.pts.length >= 3) {
          const info = siteTools.computeCanopyElevation(cn);
          const obb = info.obb;
          targets.push({ id: cn.id, x: obb.cx, y: obb.cy, w: obb.w, d: obb.d, rot: obb.rot, zBase: info.zEave, zTop: info.zPeak });
        }
      }

      let bestU = null;
      let bestV = null;
      if (snapXY) {
        for (const B of targets) {
          const rotB = B.rot || 0;
          const cB = Math.cos(rotB), sB = Math.sin(rotB);
          const rx = (item.x - B.x) * cB + (item.y - B.y) * sB;
          const ry = -(item.x - B.x) * sB + (item.y - B.y) * cB;
          const rel = (item.rot || 0) - rotB;
          const ca = Math.abs(Math.cos(rel)), sa = Math.abs(Math.sin(rel));
          const hAx = (item.w * ca + item.d * sa) * 0.5;
          const hAy = (item.w * sa + item.d * ca) * 0.5;
          const hBx = B.w * 0.5, hBy = B.d * 0.5;
          if (Math.abs(rx) > hAx + hBx + 28 || Math.abs(ry) > hAy + hBy + 28) continue;

          const nearY = Math.abs(ry) <= hAy + hBy + xyTol * 1.6;
          const nearX = Math.abs(rx) <= hAx + hBx + xyTol * 1.6;
          const distV = Math.max(0, Math.abs(ry) - (hAy + hBy));
          const distU = Math.max(0, Math.abs(rx) - (hAx + hBx));
          const uCands = [
            { val: 0, isCenter: true },
            { val: -hBx + hAx, isCenter: false },
            { val: hBx - hAx, isCenter: false }
          ];
          if (nearY) uCands.push({ val: -(hBx + hAx), isCenter: false }, { val: hBx + hAx, isCenter: false });
          for (const uc of uCands) {
            const err = Math.abs(rx - uc.val);
            const score = err + distV * 0.025 + (uc.isCenter ? 0.16 : 0);
            if (err < xyTol && (!bestU || score < bestU.score)) {
              bestU = { err, score, B, cB, sB, targetRx: uc.val, hBx, hBy, hAx, hAy };
            }
          }
          const vCands = [
            { val: 0, isCenter: true },
            { val: -hBy + hAy, isCenter: false },
            { val: hBy - hAy, isCenter: false }
          ];
          if (nearX) vCands.push({ val: -(hBy + hAy), isCenter: false }, { val: hBy + hAy, isCenter: false });
          for (const vc of vCands) {
            const err = Math.abs(ry - vc.val);
            const score = err + distU * 0.025 + (vc.isCenter ? 0.16 : 0);
            if (err < xyTol && (!bestV || score < bestV.score)) {
              bestV = { err, score, B, cB, sB, targetRy: vc.val, hBx, hBy, hAx, hAy };
            }
          }
        }
      }

      let snapX = item.x;
      let snapY = item.y;
      if (bestU && bestV) {
        const n1x = bestU.cB, n1y = bestU.sB;
        const rhs1 = bestU.B.x * n1x + bestU.B.y * n1y + bestU.targetRx;
        const n2x = -bestV.sB, n2y = bestV.cB;
        const rhs2 = bestV.B.x * n2x + bestV.B.y * n2y + bestV.targetRy;
        const det = n1x * n2y - n1y * n2x;
        if (Math.abs(det) > 0.05) {
          snapX = (rhs1 * n2y - n1y * rhs2) / det;
          snapY = (n1x * rhs2 - rhs1 * n2x) / det;
        }
      } else if (bestU) {
        const cur = (item.x - bestU.B.x) * bestU.cB + (item.y - bestU.B.y) * bestU.sB;
        const sh = bestU.targetRx - cur;
        snapX += sh * bestU.cB;
        snapY += sh * bestU.sB;
      } else if (bestV) {
        const cur = -(item.x - bestV.B.x) * bestV.sB + (item.y - bestV.B.y) * bestV.cB;
        const sh = bestV.targetRy - cur;
        snapX += sh * (-bestV.sB);
        snapY += sh * bestV.cB;
      }

      // If single-axis drag (X only or Z only), keep non-dragged axis pinned cleanly!
      if (axStr === 'X') snapY = item.y;
      else if (axStr === 'Z') snapX = item.x;

      let snappedZBase = item.zBase;
      let bestZLine = null;
      if (allowZ) {
        let bestZErr = zTol;
        const supZ = item.groundRefZ !== undefined
          ? item.groundRefZ
          : (eng.getSupportSurfaceZ ? eng.getSupportSurfaceZ(snapX, snapY, { maxZ: item.zBase + zTol }) : eng.getGroundZ(snapX, snapY));
        if (Math.abs(item.zBase - supZ) < bestZErr) {
          bestZErr = Math.abs(item.zBase - supZ);
          snappedZBase = Math.round(supZ * 100) / 100;
          bestZLine = { x: snapX, y: snapY, z: snappedZBase };
        }
        const itemH = Number(item.totalHeight) || 0;
        for (const B of targets) {
          // Prioritize nearby targets (within 32m) so faraway masses don't randomly hijack Z
          const distXY = Math.hypot(snapX - B.x, snapY - B.y);
          const reach = (Math.max(item.w || 4, item.d || 4) + Math.max(B.w || 4, B.d || 4)) * 0.5 + 26;
          if (distXY > reach) continue;
          const zCandidates = [
            { cur: item.zBase, target: B.zBase, outZBase: B.zBase },
            { cur: item.zBase, target: B.zTop, outZBase: B.zTop }
          ];
          if (itemH > 0.2) {
            zCandidates.push(
              { cur: item.zBase + itemH, target: B.zTop, outZBase: B.zTop - itemH },
              { cur: item.zBase + itemH, target: B.zBase, outZBase: B.zBase - itemH }
            );
          }
          for (const zc of zCandidates) {
            const err = Math.abs(zc.cur - zc.target);
            if (err < bestZErr) {
              bestZErr = err;
              snappedZBase = Math.round(zc.outZBase * 100) / 100;
              bestZLine = { x: B.x, y: B.y, z: zc.target };
            }
          }
        }
      }

      // Draw crisp 3D guide lines in snapGuideGroup
      this._clearSnapGuides();
      const guideCol = isDark ? 0xe07b5f : 0xb85d43;
      const mat = new THREE.LineBasicMaterial({ color: guideCol });
      if (bestU) {
        const pts = [
          this.toThree(snapX - (-bestU.sB) * 16, snapY - bestU.cB * 16, snappedZBase + 0.18),
          this.toThree(snapX + (-bestU.sB) * 16, snapY + bestU.cB * 16, snappedZBase + 0.18)
        ];
        this.snapGuideGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), mat));
      }
      if (bestV) {
        const pts = [
          this.toThree(snapX - bestV.cB * 16, snapY - bestV.sB * 16, snappedZBase + 0.18),
          this.toThree(snapX + bestV.cB * 16, snapY + bestV.sB * 16, snappedZBase + 0.18)
        ];
        this.snapGuideGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), mat));
      }
      if (bestZLine) {
        const pts = [
          this.toThree(snapX, snapY, bestZLine.z),
          this.toThree(bestZLine.x, bestZLine.y, bestZLine.z)
        ];
        this.snapGuideGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), mat));
      }

      return { dxSnap: snapX - item.x, dySnap: snapY - item.y, snappedZBase, hadSnap: !!(bestU || bestV || bestZLine) };
    }

    _apply3DBoxSelect(drag) {
      const cr = this.container.getBoundingClientRect();
      const x1 = drag.startX - cr.left;
      const y1 = drag.startY - cr.top;
      const x2 = drag.currX - cr.left;
      const y2 = drag.currY - cr.top;
      const minX = Math.min(x1, x2), maxX = Math.max(x1, x2);
      const minY = Math.min(y1, y2), maxY = Math.max(y1, y2);
      const isWindow = x2 >= x1;
      if (maxX - minX < 3 && maxY - minY < 3) return;

      const state = this.api.getState();
      const eng = window.GROUNDWORK_ENGINE;
      const siteTools = window.GROUNDWORK_SITE_TOOLS;
      const edges = [
        [0, 1], [1, 2], [2, 3], [3, 0],
        [4, 5], [5, 6], [6, 7], [7, 4],
        [0, 4], [1, 5], [2, 6], [3, 7]
      ];
      const tmp = new THREE.Vector3();
      const hits = { volumes: [], terrain: [], circulation: [], slab: [], canopy: [], tree: [], waterway: [], waternode: [] };
      const testProjectedPts = (pts3, edgePairs) => {
        if (!pts3 || !pts3.length) return false;
        const proj = pts3.map(p3 => {
          tmp.copy(p3).project(this.camera);
          return {
            sx: (tmp.x * 0.5 + 0.5) * cr.width,
            sy: (-tmp.y * 0.5 + 0.5) * cr.height,
            inFront: tmp.z >= -1 && tmp.z <= 1
          };
        });
        if (isWindow) {
          return proj.every(p => p.inFront && p.sx >= minX && p.sx <= maxX && p.sy >= minY && p.sy <= maxY);
        }
        if (proj.some(p => p.inFront && p.sx >= minX && p.sx <= maxX && p.sy >= minY && p.sy <= maxY)) return true;
        if (edgePairs) {
          for (const [ia, ib] of edgePairs) {
            const pa = proj[ia], pb = proj[ib];
            if (pa && pb && (pa.inFront || pb.inFront) && siteTools.rectIntersectsSegment(pa.sx, pa.sy, pb.sx, pb.sy, minX, maxX, minY, maxY)) {
              return true;
            }
          }
        }
        return false;
      };

      for (const vol of state.volumes) {
        const dims = eng.getEffectiveDims(vol, state.useGross);
        const roof = eng.getRoofSpec(vol);
        const totalH = dims.totalHeight + eng.getRoofApexRise(dims, roof);
        const hw = dims.w * 0.5, hd = dims.d * 0.5;
        const c = Math.cos(vol.rot || 0), s = Math.sin(vol.rot || 0);
        const baseCorners = [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]];
        const pts3 = [];
        for (const zLevel of [vol.zBase, vol.zBase + totalH]) {
          for (const [lu, lv] of baseCorners) {
            pts3.push(new THREE.Vector3(vol.x + lu * c - lv * s, zLevel - this.zDatum, -(vol.y + lu * s + lv * c)));
          }
        }
        if (testProjectedPts(pts3, edges)) hits.volumes.push(vol.id);
      }

      for (const mod of (state.terrainMods || [])) {
        if (!mod.pts || mod.pts.length < 3) continue;
        const ew = siteTools.computeTerrainModEarthwork(mod);
        const pz = mod.mode === 'offset' ? (ew.avgOrigZ + (mod.deltaZ || 0)) : mod.targetZ;
        const pts3 = mod.pts.map(p => new THREE.Vector3(p.x, pz - this.zDatum, -p.y));
        const modEdges = mod.pts.map((_, i) => [i, (i + 1) % mod.pts.length]);
        if (testProjectedPts(pts3, modEdges)) hits.terrain.push(mod.id);
      }

      for (const circ of (state.circulations || [])) {
        const prof = siteTools.computeCirculationProfile(circ, state.volumes, state.useGross);
        const cc = siteTools.getCirculationCorners(circ);
        const zm = (prof.minZ + prof.maxZ) * 0.5;
        const pts3 = cc.map(p => new THREE.Vector3(p.x, zm - this.zDatum, -p.y));
        const cEdges = cc.map((_, i) => [i, (i + 1) % cc.length]);
        if (testProjectedPts(pts3, cEdges)) hits.circulation.push(circ.id);
      }

      for (const sl of (state.slabs || [])) {
        if (!sl.pts || sl.pts.length < 3) continue;
        const pts3 = sl.pts.map(p => new THREE.Vector3(p.x, sl.zTop - this.zDatum, -p.y));
        const slEdges = sl.pts.map((_, i) => [i, (i + 1) % sl.pts.length]);
        if (testProjectedPts(pts3, slEdges)) hits.slab.push(sl.id);
      }

      for (const cn of (state.canopies || [])) {
        if (!cn.pts || cn.pts.length < 3) continue;
        const info = siteTools.computeCanopyElevation(cn);
        const pts3 = cn.pts.map(p => new THREE.Vector3(p.x, info.zEave - this.zDatum, -p.y));
        const cnEdges = cn.pts.map((_, i) => [i, (i + 1) % cn.pts.length]);
        if (testProjectedPts(pts3, cnEdges)) hits.canopy.push(cn.id);
      }

      for (const tr of (state.placedTrees || [])) {
        const pts3 = [
          new THREE.Vector3(tr.x, tr.z - this.zDatum, -tr.y),
          new THREE.Vector3(tr.x, tr.z + tr.height * 0.7 - this.zDatum, -tr.y)
        ];
        if (testProjectedPts(pts3, [[0, 1]])) hits.tree.push(tr.id);
      }

      for (const ww of (state.waterways || [])) {
        if (!ww.pts || ww.pts.length < 2) continue;
        const pts3 = ww.pts.map(p => new THREE.Vector3(p.x, eng.getGroundZ(p.x, p.y) - this.zDatum + 0.2, -p.y));
        const wEdges = [];
        for (let i = 0; i < pts3.length - 1; i++) wEdges.push([i, i + 1]);
        if (testProjectedPts(pts3, wEdges)) hits.waterway.push(ww.id);
      }

      for (const wn of (state.waterNodes || [])) {
        const gz = eng.getGroundZ(wn.x, wn.y);
        if (testProjectedPts([new THREE.Vector3(wn.x, gz - this.zDatum + 0.5, -wn.y)], null)) hits.waternode.push(wn.id);
      }

      this.api.setMultiSelection(hits, !!(drag.shiftKey && !this.boxSelectMode));
    }

    _rebuildTerrainModMeshes(state, isDark, opts = {}) {
      const mods = state.terrainMods || [];
      const isArctic = !!(state && state.view3dDisplayMode === 'arctic');
      const siteTools = window.GROUNDWORK_SITE_TOOLS;
      const wallHex = isArctic ? '#e2e5ea' : ((this.api.getLayerColor && this.api.getLayerColor('padWall')) || (isDark ? '#6c665d' : '#7c7466'));
      const selId = state.selectedItem && state.selectedItem.kind === 'terrain' ? state.selectedItem.id : '';
      const msT = (state.multiSelected && state.multiSelected.terrain ? state.multiSelected.terrain : []).join(',');
      const modSig = `${isDark}|${isArctic ? 1 : 0}|${wallHex}|${selId}|${msT}|${mods.map(m => `${m.id}:${m.mode}:${m.wallAlign || 'center'}:${m.wallThickness || 0.35}:${m.retainingWalls !== false}:${m.parapetHeight}:${m.planted ? 1 : 0}:${m.plantStyle || 'terrace'}:${m.terraceMode || ''}:${m.stepCount || 0}:${(Number(m.maxRiserH) || 0).toFixed(2)}:${m.stepDir || ''}:${m.riserStyle || ''}:${(Number(m.zOffset) || 0).toFixed(2)}:${m.targetZ}:${m.deltaZ || 0}:${(m.pts || []).map(p => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(',')}`).join(';')}`;
      if (this._modSig === modSig && !opts.skip3DTransformSync) {
        return this._lastModTargets;
      }
      this._modSig = modSig;

      this.terrainModPickers = [];
      const targetMap = new Map();
      const seenIds = new Set();

      const wallCol = new THREE.Color(wallHex);
      const wallEdgeCol = isArctic ? 0x8f97a3 : (isDark ? 0xa49d91 : 0x3b3832);

      for (const mod of mods) {
        if (!mod.pts || mod.pts.length < 3) continue;
        seenIds.add(mod.id);
        const ew = siteTools.computeTerrainModEarthwork(mod);
        const isSel = !!(state.selectedItem && state.selectedItem.kind === 'terrain' && state.selectedItem.id === mod.id) ||
          !!(this.api.isItemMultiSelected && this.api.isItemMultiSelected('terrain', mod.id));
        const padZ = mod.mode === 'terrace'
          ? (ew.avgOrigZ + (mod.zOffset || 0))
          : (mod.mode === 'offset' ? (ew.avgOrigZ + (mod.deltaZ || 0)) : mod.targetZ);

        let grp = this.terrainModGroups.get(mod.id);
        if (!grp) {
          grp = new THREE.Group();
          grp.userData.itemKind = 'terrain';
          grp.userData.itemId = mod.id;
          this.terrainModGroup.add(grp);
          this.terrainModGroups.set(mod.id, grp);
        }

        while (grp.children.length) {
          const ch = grp.children.pop();
          ch.traverse(obj => {
            if (obj.geometry) obj.geometry.dispose();
            if (obj.material) obj.material.dispose();
          });
        }

        const isHeldByGizmo = !!(opts.skip3DTransformSync && this.transform.object === grp);
        if (!isHeldByGizmo) {
          grp.position.set(ew.cx, padZ - this.zDatum, -ew.cy);
        }
        const visualSub = new THREE.Group();
        if (isHeldByGizmo) {
          visualSub.position.set(
            ew.cx - grp.position.x,
            (padZ - this.zDatum) - grp.position.y,
            (-ew.cy) - grp.position.z
          );
        }
        grp.add(visualSub);

        // Horizontal graded surface cap (or Stepped Terrace multi-bench caps + risers) relative to centroid
        if (mod.mode === 'terrace') {
          try {
            const eng = window.GROUNDWORK_ENGINE;
            const tl = eng && eng.computeTerraceLayout ? eng.computeTerraceLayout(mod) : null;
            if (tl && tl.tiers && tl.tiers.length) {
              const shrubGeom = new THREE.SphereGeometry(0.32, 6, 5);
              const foliageMat = new THREE.MeshStandardMaterial({
                color: isArctic ? 0xdce0e6 : (isDark ? 0x6ba05e : 0x56824b),
                roughness: isArctic ? 0.94 : 0.88,
                clippingPlanes: this.activeClipPlanes
              });
              const edgeLineCol = isArctic ? (isSel ? 0x1e293b : 0x9aa2ae) : (isSel ? 0xf2eee6 : (isDark ? 0x89b87a : 0x496346));
              const riserLineMat = new THREE.LineBasicMaterial({ color: edgeLineCol, clippingPlanes: this.activeClipPlanes });

              for (let ti = 0; ti < tl.tiers.length; ti++) {
                const tier = tl.tiers[ti];
                if (!tier.poly || tier.poly.length < 3) continue;
                const sh = new THREE.Shape();
                tier.poly.forEach((p, idx) => {
                  const lx = p.x - ew.cx, ly = p.y - ew.cy;
                  if (idx === 0) sh.moveTo(lx, ly);
                  else sh.lineTo(lx, ly);
                });
                sh.closePath();
                const tGeom = new THREE.ShapeGeometry(sh);
                tGeom.rotateX(-Math.PI * 0.5);
                const even = ti % 2 === 0;
                const benchCol = isArctic
                  ? (isSel ? 0xd8e2ee : (even ? 0xedeff2 : 0xe5e8ec))
                  : (isSel ? 0xb85d43 : (isDark ? (even ? 0x4b6e44 : 0x3e5d38) : (even ? 0x769a68 : 0x678a5a)));
                const tMat = new THREE.MeshStandardMaterial({
                  color: benchCol,
                  roughness: isArctic ? 0.95 : 0.9,
                  transparent: true,
                  opacity: isArctic ? 0.96 : (isSel ? 0.86 : 0.78),
                  side: THREE.DoubleSide,
                  depthWrite: true,
                  polygonOffset: true,
                  polygonOffsetFactor: -1,
                  clippingPlanes: this.activeClipPlanes
                });
                const tMesh = new THREE.Mesh(tGeom, tMat);
                tMesh.position.y = (tier.z - padZ) + 0.035;
                tMesh.receiveShadow = true;
                tMesh.userData.itemKind = 'terrain';
                tMesh.userData.itemId = mod.id;
                visualSub.add(tMesh);
                this.terrainModPickers.push(tMesh);

                // Bench crop row accents seated at each tier's exact height
                const nCols = Math.max(1, Math.min(5, Math.floor(Math.sqrt(tier.area) / 2.2)));
                const pxA = -tl.dy, pyA = tl.dx;
                for (let ci = 0; ci < nCols; ci++) {
                  const off = (ci - (nCols - 1) * 0.5) * 1.9;
                  const sx = tier.cx + pxA * off, sy = tier.cy + pyA * off;
                  if (!eng.pointInPolygon(sx, sy, tier.poly)) continue;
                  const sm = new THREE.Mesh(shrubGeom, foliageMat);
                  sm.scale.set(1.1, 0.55, 1.1);
                  sm.position.set(sx - ew.cx, (tier.z - padZ) + 0.2, -(sy - ew.cy));
                  if (isArctic) sm.castShadow = true;
                  visualSub.add(sm);
                }

                // Step riser face (dry-stone wall OR vegetated riser batter strip)
                if (tier.edgeA && tier.edgeB && ti + 1 < tl.tiers.length) {
                  const nextTier = tl.tiers[ti + 1];
                  const zA = tier.z - padZ + 0.035;
                  const zB = nextTier.z - padZ + 0.035;
                  const halfT = mod.riserStyle === 'stone' ? 0.11 : Math.min(0.45, tl.riserW * 0.45);
                  const ax = tier.edgeA.x - ew.cx, ay = -(tier.edgeA.y - ew.cy);
                  const bx = tier.edgeB.x - ew.cx, by = -(tier.edgeB.y - ew.cy);
                  const dx3 = tl.dx, dy3 = -tl.dy;
                  const p0 = [ax - dx3 * halfT, zA, ay - dy3 * halfT];
                  const p1 = [bx - dx3 * halfT, zA, by - dy3 * halfT];
                  const p2 = [bx + dx3 * halfT, zB, by + dy3 * halfT];
                  const p3 = [ax + dx3 * halfT, zB, ay + dy3 * halfT];
                  const rPos = [
                    ...p0, ...p1, ...p2,
                    ...p0, ...p2, ...p3
                  ];
                  const rGeom = new THREE.BufferGeometry();
                  rGeom.setAttribute('position', new THREE.Float32BufferAttribute(rPos, 3));
                  rGeom.computeVertexNormals();
                  const rMat = new THREE.MeshStandardMaterial({
                    color: isArctic
                      ? (mod.riserStyle === 'stone' ? 0xd2d7de : 0xdde1e7)
                      : (mod.riserStyle === 'stone' ? (isDark ? 0x8d8374 : 0x7b7264) : (isDark ? 0x3b5935 : 0x557549)),
                    roughness: 0.92,
                    side: THREE.DoubleSide,
                    clippingPlanes: this.activeClipPlanes
                  });
                  const rMesh = new THREE.Mesh(rGeom, rMat);
                  rMesh.userData.itemKind = 'terrain';
                  rMesh.userData.itemId = mod.id;
                  visualSub.add(rMesh);
                  this.terrainModPickers.push(rMesh);

                  const lineGeom = new THREE.BufferGeometry().setFromPoints([
                    new THREE.Vector3(ax, zA + 0.02, ay),
                    new THREE.Vector3(bx, zA + 0.02, by)
                  ]);
                  visualSub.add(new THREE.Line(lineGeom, riserLineMat));
                }
              }
            }
          } catch (_) {}
        } else {
        try {
          const shape = new THREE.Shape();
          mod.pts.forEach((p, idx) => {
            const lx = p.x - ew.cx;
            const ly = p.y - ew.cy;
            if (idx === 0) shape.moveTo(lx, ly);
            else shape.lineTo(lx, ly);
          });
          shape.closePath();
          const capGeom = new THREE.ShapeGeometry(shape);
          capGeom.rotateX(-Math.PI * 0.5);
          const capCol = isArctic
            ? (isSel ? 0xd8e2ee : 0xeaecef)
            : (mod.planted
              ? (isDark ? 0x4b6e44 : 0x769a68)
              : (isSel ? 0xb85d43 : (isDark ? 0x575249 : 0xcbc3b4)));
          const capMat = new THREE.MeshStandardMaterial({
            color: capCol,
            roughness: isArctic ? 0.94 : 0.9,
            transparent: !(isArctic || mod.planted),
            opacity: isArctic ? 0.9 : (mod.planted ? 0.92 : (isSel ? 0.42 : 0.25)),
            side: THREE.DoubleSide,
            depthWrite: isArctic || !!mod.planted,
            polygonOffset: true,
            polygonOffsetFactor: -1,
            clippingPlanes: this.activeClipPlanes
          });
          const capMesh = new THREE.Mesh(capGeom, capMat);
          capMesh.position.y = 0.025;
          capMesh.receiveShadow = true;
          capMesh.userData.itemKind = 'terrain';
          capMesh.userData.itemId = mod.id;
          visualSub.add(capMesh);
          this.terrainModPickers.push(capMesh);

          // Abstract 3D plantation foliage when mod.planted is active
          if (mod.planted) {
            const foliageMat = new THREE.MeshStandardMaterial({
              color: isArctic ? 0xdce0e6 : (isDark ? 0x6ba05e : 0x56824b),
              roughness: isArctic ? 0.94 : 0.88,
              clippingPlanes: this.activeClipPlanes
            });
            const eng = window.GROUNDWORK_ENGINE;
            const obb = siteTools.getTerrainModOBB(mod);
            const rot = (obb && obb.rot) || 0;
            const cO = Math.cos(rot), sO = Math.sin(rot);
            const halfSpan = Math.max(obb.w, obb.d, 8) * 0.55;
            const stepM = mod.plantStyle === 'orchard' ? 4.5 : (mod.plantStyle === 'meadow' ? 3.4 : 2.8);
            const shrubGeom = new THREE.SphereGeometry(mod.plantStyle === 'orchard' ? 0.95 : 0.42, 6, 5);
            for (let v = -halfSpan; v <= halfSpan; v += stepM) {
              for (let u = -halfSpan; u <= halfSpan; u += stepM) {
                const jx = Math.sin(u * 2.9 + v * 1.3) * 0.45;
                const jy = Math.cos(u * 1.7 - v * 3.1) * 0.45;
                const wx = ew.cx + (u + jx) * cO - (v + jy) * sO;
                const wy = ew.cy + (u + jx) * sO + (v + jy) * cO;
                if (!eng.pointInPolygon(wx, wy, mod.pts)) continue;
                const m = new THREE.Mesh(shrubGeom, foliageMat);
                const sy = mod.plantStyle === 'orchard' ? 1.1 : (mod.plantStyle === 'terrace' ? 0.55 : 0.4);
                m.scale.set(1, sy, 1);
                m.position.set(wx - ew.cx, 0.25 + sy * 0.25, -(wy - ew.cy));
                if (isArctic) m.castShadow = true;
                visualSub.add(m);
              }
            }
          }
        } catch (_) {}
        }

        // Single monolithic retaining wall ribbon with sharp mitered corners (only for pad mode)
        if (mod.mode !== 'terrace' && mod.retainingWalls !== false) {
          const wallData = siteTools.buildMonolithicRetainingWallData(mod);
          if (wallData && wallData.positions.length > 0) {
            const wallMat = new THREE.MeshStandardMaterial({
              color: isArctic ? (isSel ? 0xcfd9e6 : wallCol) : (isSel ? 0x9b5a46 : wallCol),
              roughness: isArctic ? 0.94 : 0.85,
              metalness: isArctic ? 0.0 : 0.04,
              side: THREE.DoubleSide,
              clippingPlanes: this.activeClipPlanes
            });
            const wallEdgeMat = new THREE.LineBasicMaterial({ color: isSel ? (isArctic ? 0x1e293b : 0xf2eee6) : wallEdgeCol, clippingPlanes: this.activeClipPlanes });
            const wallGeom = new THREE.BufferGeometry();
            wallGeom.setAttribute('position', new THREE.Float32BufferAttribute(wallData.positions, 3));
            wallGeom.computeVertexNormals();
            const wallMesh = new THREE.Mesh(wallGeom, wallMat);
            wallMesh.castShadow = true;
            wallMesh.receiveShadow = true;
            wallMesh.userData = { itemKind: 'terrain', itemId: mod.id, part: 'retainingWall' };
            visualSub.add(wallMesh);
            this.terrainModPickers.push(wallMesh);
            visualSub.add(new THREE.LineSegments(new THREE.EdgesGeometry(wallGeom, 20), wallEdgeMat));
          }
        }

        targetMap.set(mod.id, grp);
      }

      for (const [id, grp] of this.terrainModGroups.entries()) {
        if (!seenIds.has(id)) {
          if (this.transform.object === grp) this.transform.detach();
          grp.traverse(obj => {
            if (obj.geometry) obj.geometry.dispose();
            if (obj.material) obj.material.dispose();
          });
          this.terrainModGroup.remove(grp);
          this.terrainModGroups.delete(id);
        }
      }
      this._lastModTargets = targetMap;
      return targetMap;
    }

    _rebuildCirculationMeshes(state, isDark, opts = {}) {
      const list = state.circulations || [];
      const isArctic = !!(state && state.view3dDisplayMode === 'arctic');
      const eng = window.GROUNDWORK_ENGINE;
      const siteTools = window.GROUNDWORK_SITE_TOOLS;
      const selId = state.selectedItem && state.selectedItem.kind === 'circulation' ? state.selectedItem.id : '';
      const msC = (state.multiSelected && state.multiSelected.circulation ? state.multiSelected.circulation : []).join(',');
      const objOp = this._getObjOpacity(state);
      const isFullOpaque = isArctic || objOp >= 0.995;
      const liftKey = this.activeCircLiftEnd ? `${this.activeCircLiftEnd.circId}:${this.activeCircLiftEnd.end}` : '';
      const tVer = eng.getTerrainVersion ? eng.getTerrainVersion() : 0;
      const ewVer = eng.getEarthworkContextVersion ? eng.getEarthworkContextVersion() : 0;
      const volKey = state.volumes.map(v => `${v.id}:${v.x.toFixed(2)},${v.y.toFixed(2)},${v.zBase.toFixed(2)}`).join(';');
      const circSig = `${isDark}|${isArctic ? 1 : 0}|${tVer}|${ewVer}|${state.useGross}|${objOp.toFixed(2)}|${selId}|${msC}|${liftKey}|${list.map(c => `${c.id}:${c.kind}:${c.x.toFixed(2)},${c.y.toFixed(2)},${c.length},${c.width},${(c.rot || 0).toFixed(3)},${c.zStart},${c.zEnd},${c.startLift || 0},${c.endLift || 0},${c.autoTerrainZ},${c.slabThickness},${c.landingMode || ''},${c.stepCount || ''}`).join(';')}|${volKey}`;
      if (this._circSig === circSig && !opts.skip3DTransformSync) {
        return this._lastCircTargets;
      }
      this._circSig = circSig;

      this.circPickers = [];
      const targetMap = new Map();
      const seenIds = new Set();

      const endLiftPins = [];
      const bodyMeshes = [];

      for (const circ of list) {
        seenIds.add(circ.id);
        const prof = siteTools.computeCirculationProfile(circ, state.volumes, state.useGross);
        const isSel = !!(state.selectedItem && state.selectedItem.kind === 'circulation' && state.selectedItem.id === circ.id) ||
          !!(this.api.isItemMultiSelected && this.api.isItemMultiSelected('circulation', circ.id));
        const zMid = (prof.minZ + prof.maxZ) * 0.5;

        let grp = this.circGroups.get(circ.id);
        if (!grp) {
          grp = new THREE.Group();
          grp.userData.itemKind = 'circulation';
          grp.userData.itemId = circ.id;
          this.circulationGroup.add(grp);
          this.circGroups.set(circ.id, grp);
        }

        while (grp.children.length) {
          const ch = grp.children.pop();
          ch.traverse(obj => {
            if (obj.geometry) obj.geometry.dispose();
            if (obj.material) obj.material.dispose();
          });
        }

        const isHeldByGizmo = !!(opts.skip3DTransformSync && this.transform.object === grp);
        if (!isHeldByGizmo) {
          grp.position.set(circ.x, zMid - this.zDatum, -circ.y);
          grp.rotation.y = circ.rot || 0;
        }
        const visualSub = new THREE.Group();
        if (isHeldByGizmo) {
          visualSub.position.set(0, (zMid - this.zDatum) - grp.position.y, 0);
        }
        grp.add(visualSub);

        const slabCol = isArctic
          ? (isSel ? 0xe7eef6 : 0xf3f4f6)
          : (circ.kind === 'stair' ? (isDark ? 0x6f8796 : 0xb8c5cf) : (isDark ? 0x8f7954 : 0xd4c2a1));
        const mat = new THREE.MeshStandardMaterial({
          color: slabCol,
          roughness: isArctic ? 0.94 : 0.78,
          metalness: isArctic ? 0.0 : 0.05,
          transparent: !isFullOpaque,
          opacity: isFullOpaque ? 1.0 : Math.min(0.98, isSel ? objOp + 0.12 : objOp),
          depthWrite: true,
          side: THREE.DoubleSide,
          clippingPlanes: this.activeClipPlanes
        });
        const edgeMat = new THREE.LineBasicMaterial({
          color: isArctic ? (isSel ? 0x1e293b : 0x8f97a3) : (isSel ? (isDark ? 0xf2eee6 : 0x11100e) : (isDark ? 0xaca496 : 0x4a453c)),
          clippingPlanes: this.activeClipPlanes
        });

        const thick = circ.slabThickness || 0.25;
        const hw = circ.width * 0.5;

        if (circ.kind === 'stair' && prof.steps && prof.steps.length) {
          for (const st of prof.steps) {
            const len = Math.max(0.08, st.u1 - st.u0);
            const cu = (st.u0 + st.u1) * 0.5;
            const zBot = Math.min(st.zTop - thick, st.isLanding ? st.zTop - thick : Math.min(st.zStartStep || st.zTop, st.zEndStep || st.zTop) - thick);
            const hStep = Math.max(thick, st.zTop - zBot);
            const sg = new THREE.BoxGeometry(len + 0.01, hStep, circ.width);
            const sm = new THREE.Mesh(sg, mat);
            sm.castShadow = true;
            sm.receiveShadow = true;
            sm.position.set(cu, (zBot + hStep * 0.5) - zMid, 0);
            sm.userData.itemKind = 'circulation';
            sm.userData.itemId = circ.id;
            visualSub.add(sm);
            bodyMeshes.push(sm);
            const se = new THREE.LineSegments(new THREE.EdgesGeometry(sg, 22), edgeMat);
            se.position.copy(sm.position);
            visualSub.add(se);
          }
        } else if (prof.segments) {
          const pos = [];
          const pushQuad = (a, b, cPt, dPt) => {
            pos.push(a[0], a[1], a[2], b[0], b[1], b[2], cPt[0], cPt[1], cPt[2]);
            pos.push(a[0], a[1], a[2], cPt[0], cPt[1], cPt[2], dPt[0], dPt[1], dPt[2]);
          };
          for (const seg of prof.segments) {
            const u0 = seg.u0, u1 = seg.u1;
            const y0 = seg.z0 - zMid, y1 = seg.z1 - zMid;
            const yb0 = y0 - thick, yb1 = y1 - thick;
            pushQuad([u0, y0, hw], [u1, y1, hw], [u1, y1, -hw], [u0, y0, -hw]); // top
            pushQuad([u0, yb0, -hw], [u1, yb1, -hw], [u1, yb1, hw], [u0, yb0, hw]); // bottom
            pushQuad([u0, yb0, hw], [u1, yb1, hw], [u1, y1, hw], [u0, y0, hw]); // south cheek
            pushQuad([u1, yb1, -hw], [u0, yb0, -hw], [u0, y0, -hw], [u1, y1, -hw]); // north cheek
            pushQuad([u0, yb0, -hw], [u0, yb0, hw], [u0, y0, hw], [u0, y0, -hw]);
            pushQuad([u1, yb1, hw], [u1, yb1, -hw], [u1, y1, -hw], [u1, y1, hw]);
          }
          const rg = new THREE.BufferGeometry();
          rg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
          rg.computeVertexNormals();
          const rm = new THREE.Mesh(rg, mat);
          rm.castShadow = true;
          rm.receiveShadow = true;
          rm.userData.itemKind = 'circulation';
          rm.userData.itemId = circ.id;
          visualSub.add(rm);
          bodyMeshes.push(rm);
          visualSub.add(new THREE.LineSegments(new THREE.EdgesGeometry(rg, 18), edgeMat));
        }

        // Handrails (1.0m above surface)
        if (circ.railing !== false) {
          const ptsL = [], ptsR = [];
          const nR = 16;
          for (let i = 0; i <= nR; i++) {
            const u = -circ.length * 0.5 + circ.length * (i / nR);
            const yr = prof.surfaceZAtU(u) - zMid + 1.0;
            ptsL.push(new THREE.Vector3(u, yr, -hw + 0.06));
            ptsR.push(new THREE.Vector3(u, yr, hw - 0.06));
          }
          visualSub.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(ptsL), edgeMat));
          visualSub.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(ptsR), edgeMat));
          for (const uPost of [-circ.length * 0.5, 0, circ.length * 0.5]) {
            const yb = prof.surfaceZAtU(uPost) - zMid;
            for (const zSide of [-hw + 0.06, hw - 0.06]) {
              const pg = new THREE.BufferGeometry().setFromPoints([
                new THREE.Vector3(uPost, yb, zSide),
                new THREE.Vector3(uPost, yb + 1.0, zSide)
              ]);
              visualSub.add(new THREE.Line(pg, edgeMat));
            }
          }
        }

        // Side cheek retaining/support skirts sampling live pad grade at each station
        if (circ.sideWalls !== false) {
          const underMat = new THREE.MeshStandardMaterial({
            color: isArctic ? 0xdfe3e8 : (isDark ? 0x575249 : 0x9c9587),
            roughness: isArctic ? 0.94 : 0.9,
            side: THREE.DoubleSide,
            clippingPlanes: this.activeClipPlanes
          });
          const cRot = Math.cos(circ.rot || 0);
          const sRot = Math.sin(circ.rot || 0);
          const nStep = 12;
          for (const vSide of [-hw + 0.06, hw - 0.06]) {
            const swPos = [];
            for (let i = 0; i < nStep; i++) {
              const u0 = -circ.length * 0.5 + circ.length * (i / nStep);
              const u1 = -circ.length * 0.5 + circ.length * ((i + 1) / nStep);
              const wx0 = circ.x + u0 * cRot - (-vSide) * sRot;
              const wy0 = circ.y + u0 * sRot + (-vSide) * cRot;
              const wx1 = circ.x + u1 * cRot - (-vSide) * sRot;
              const wy1 = circ.y + u1 * sRot + (-vSide) * cRot;
              const gz0 = eng.getPadGroundZ(wx0, wy0);
              const gz1 = eng.getPadGroundZ(wx1, wy1);
              const soff0 = prof.soffitZAtU ? prof.soffitZAtU(u0) : prof.surfaceZAtU(u0) - thick;
              const soff1 = prof.soffitZAtU ? prof.soffitZAtU(u1) : prof.surfaceZAtU(u1) - thick;
              const top0 = Math.max(prof.surfaceZAtU(u0) + 0.04, gz0 > soff0 ? gz0 + 0.04 : soff0) - zMid;
              const top1 = Math.max(prof.surfaceZAtU(u1) + 0.04, gz1 > soff1 ? gz1 + 0.04 : soff1) - zMid;
              const bot0 = Math.min(gz0, soff0) - 0.25 - zMid;
              const bot1 = Math.min(gz1, soff1) - 0.25 - zMid;
              swPos.push(u0, bot0, vSide, u1, bot1, vSide, u1, top1, vSide, u0, bot0, vSide, u1, top1, vSide, u0, top0, vSide);
            }
            const sg = new THREE.BufferGeometry();
            sg.setAttribute('position', new THREE.Float32BufferAttribute(swPos, 3));
            sg.computeVertexNormals();
            visualSub.add(new THREE.Mesh(sg, underMat));
          }
        }

        // Start / End Lift pins when selected in 3D
        if (isSel) {
          for (const endInfo of [
            { key: 'start', u: -circ.length * 0.5, zVal: prof.zStart },
            { key: 'end', u: circ.length * 0.5, zVal: prof.zEnd }
          ]) {
            const isEndActive = !!(this.activeCircLiftEnd && this.activeCircLiftEnd.circId === circ.id && this.activeCircLiftEnd.end === endInfo.key);
            const pinMat = new THREE.MeshStandardMaterial({
              color: isEndActive ? 0xd96b43 : (endInfo.key === 'start' ? 0x4f7d99 : 0xc98a3b),
              roughness: 0.4,
              metalness: 0.1
            });
            const pinGeom = new THREE.ConeGeometry(0.28, 0.72, 12);
            const pinMesh = new THREE.Mesh(pinGeom, pinMat);
            const surfY = endInfo.zVal - zMid;
            pinMesh.position.set(endInfo.u, surfY + 1.35, 0);
            pinMesh.userData = { itemKind: 'circ-end-lift', itemId: circ.id, end: endInfo.key };
            visualSub.add(pinMesh);
            endLiftPins.push(pinMesh);

            const stemG = new THREE.BufferGeometry().setFromPoints([
              new THREE.Vector3(endInfo.u, surfY, 0),
              new THREE.Vector3(endInfo.u, surfY + 1.15, 0)
            ]);
            visualSub.add(new THREE.Line(stemG, new THREE.LineBasicMaterial({ color: isEndActive ? 0xd96b43 : 0xb85d43 })));
          }
        }

        targetMap.set(circ.id, grp);
      }

      this.circPickers.push(...endLiftPins, ...bodyMeshes);

      for (const [id, grp] of this.circGroups.entries()) {
        if (!seenIds.has(id)) {
          if (this.transform.object === grp) this.transform.detach();
          grp.traverse(obj => {
            if (obj.geometry) obj.geometry.dispose();
            if (obj.material) obj.material.dispose();
          });
          this.circulationGroup.remove(grp);
          this.circGroups.delete(id);
        }
      }
      this._lastCircTargets = targetMap;
      return targetMap;
    }

    _rebuildRainwaterMeshes(state, isDark) {
      const eng = window.GROUNDWORK_ENGINE;
      const on = !!state.layers.rainwater;
      const rainHex = (this.api.getLayerColor && this.api.getLayerColor('rainwater')) || (isDark ? '#69b3e7' : '#2c76a8');
      const rc = state.rainConfig || { intensityMmHr: 50, durationHr: 1, annualMm: 1550 };
      const tVer = eng.getTerrainVersion ? eng.getTerrainVersion() : 0;
      const sig = on
        ? `${tVer}|${isDark}|${rainHex}|${rc.intensityMmHr}|${rc.durationHr}|${(state.waterways || []).length}|${(state.waterNodes || []).length}|${state.volumes.length}`
        : 'off';
      if (this._rainSig === sig) return;
      this._rainSig = sig;

      while (this.rainGroup.children.length) {
        const ch = this.rainGroup.children.pop();
        if (ch.geometry) ch.geometry.dispose();
        if (ch.material) ch.material.dispose();
      }
      if (!on) return;
      const rain = this.api.getRainwaterAnalysis ? this.api.getRainwaterAnalysis() : null;
      if (!rain) return;

      const streamCol = new THREE.Color(rainHex);
      const streamMat = new THREE.LineBasicMaterial({ color: streamCol, transparent: true, opacity: 0.85, clippingPlanes: this.activeClipPlanes });
      for (const sl of rain.streamlines) {
        if (!sl.pts || sl.pts.length < 2) continue;
        const pts3 = sl.pts.map(p => this.toThree(p.x, p.y, p.z + 0.25));
        this.rainGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts3), streamMat));
      }

      const ringMat = new THREE.MeshBasicMaterial({ color: streamCol, transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false, clippingPlanes: this.activeClipPlanes });
      for (const c of rain.collections) {
        const rad = Math.max(1.8, Math.min(4.8, Math.sqrt(c.catchmentM2) * 0.14));
        const cg = new THREE.CircleGeometry(rad, 24);
        cg.rotateX(-Math.PI * 0.5);
        const cm = new THREE.Mesh(cg, ringMat);
        cm.position.set(c.x, c.z - this.zDatum + 0.3, -c.y);
        this.rainGroup.add(cm);
      }
    }

    _disposeGroup(grp) {
      while (grp.children.length) {
        const ch = grp.children.pop();
        ch.traverse(obj => {
          if (obj.geometry) obj.geometry.dispose();
          if (obj.material) obj.material.dispose();
        });
      }
    }

    _rebuildClipCaps(state, isDark) {
      const plane = this.api.getActivePlane();
      const enabled = !!(plane && plane.enabled && state.layers.clipFillCap !== false);
      const isArctic = !!(state && state.view3dDisplayMode === 'arctic');
      const eng = window.GROUNDWORK_ENGINE;
      const siteTools = window.GROUNDWORK_SITE_TOOLS;
      const prog = window.GROUNDWORK_PROGRAM;
      const wallHex = isArctic ? '#626973' : ((this.api.getLayerColor && this.api.getLayerColor('padWall')) || (isDark ? '#6c665d' : '#7c7466'));
      const bldgHex = isArctic ? '#b8bfc9' : ((this.api.getLayerColor && this.api.getLayerColor('buildings')) || (isDark ? '#3d3b36' : '#c9c2b4'));
      const tVer = eng.getTerrainVersion ? eng.getTerrainVersion() : 0;
      const objOp = this._getObjOpacity(state);
      const sig = enabled
        ? `${plane.id}:${(plane.cx || 0).toFixed(2)}:${(plane.cy || 0).toFixed(2)}:${(plane.angleDeg || 0).toFixed(2)}|${tVer}|${state.useGross}|${state.layers.buildings}|${state.layers.plotBuildings}|${objOp.toFixed(2)}|${wallHex}|${bldgHex}|${isDark}|${isArctic ? 1 : 0}|${state.volumes.map(v => `${v.id}:${v.x.toFixed(2)},${v.y.toFixed(2)},${v.zBase.toFixed(2)},${v.w.toFixed(2)},${v.d.toFixed(2)},${v.floors},${v.floorHeight},${(v.rot || 0).toFixed(3)},${v.roofType || ''},${v.roofAngle || ''},${v.color || ''}`).join(';')}|${(state.terrainMods || []).map(m => `${m.id}:${m.wallAlign}:${m.wallThickness}:${m.targetZ}:${m.deltaZ || 0}:${m.retainingWalls !== false}:${(m.pts || []).map(p => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(',')}`).join(';')}|${(state.circulations || []).map(c => `${c.id}:${c.x.toFixed(2)},${c.y.toFixed(2)},${c.zStart},${c.zEnd},${c.startLift || 0},${c.endLift || 0}`).join(';')}|${(state.slabs || []).map(s => `${s.id}:${s.zTop}:${s.thickness}:${(s.pts || []).map(p => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(',')}`).join(';')}`
        : 'off';

      if (this._clipCapSig === sig) return;
      this._clipCapSig = sig;
      this._disposeGroup(this.clipCapGroup);
      if (!enabled) return;

      const basis = eng.getPlaneBasis(plane);
      const addCap = (ptsSZ, colorVal, opacity = 1.0, offsetDepth = 0.03, outlineCol = null) => {
        const clean = [];
        for (const pt of ptsSZ) {
          if (!pt || !Number.isFinite(pt.s) || !Number.isFinite(pt.z)) continue;
          const prev = clean[clean.length - 1];
          if (!prev || Math.hypot(pt.s - prev.s, pt.z - prev.z) > 1e-3) clean.push(pt);
        }
        if (clean.length < 3) return;
        const first = clean[0], last = clean[clean.length - 1];
        if (Math.hypot(first.s - last.s, first.z - last.z) < 1e-3) clean.pop();
        if (clean.length < 3) return;

        const shape = new THREE.Shape();
        shape.moveTo(clean[0].s, clean[0].z - this.zDatum);
        for (let i = 1; i < clean.length; i++) {
          shape.lineTo(clean[i].s, clean[i].z - this.zDatum);
        }
        shape.closePath();

        const geom = new THREE.ShapeGeometry(shape);
        const pos = geom.attributes.position;
        if (!pos || pos.count < 3) {
          geom.dispose();
          return;
        }
        for (let i = 0; i < pos.count; i++) {
          const wp = eng.planeToWorld(pos.getX(i), offsetDepth, basis);
          pos.setXYZ(i, wp.x, pos.getY(i), -wp.y);
        }
        pos.needsUpdate = true;
        geom.computeVertexNormals();
        geom.computeBoundingSphere();

        const mat = new THREE.MeshBasicMaterial({
          color: colorVal,
          side: THREE.DoubleSide,
          transparent: opacity < 0.999,
          opacity,
          polygonOffset: true,
          polygonOffsetFactor: -1,
          clippingPlanes: []
        });
        this.clipCapGroup.add(new THREE.Mesh(geom, mat));

        if (outlineCol) {
          const linePts = clean.map(p => {
            const wp = eng.planeToWorld(p.s, offsetDepth + 0.008, basis);
            return new THREE.Vector3(wp.x, p.z - this.zDatum, -wp.y);
          });
          linePts.push(linePts[0].clone());
          const lg = new THREE.BufferGeometry().setFromPoints(linePts);
          const lm = new THREE.LineBasicMaterial({ color: outlineCol, clippingPlanes: [] });
          this.clipCapGroup.add(new THREE.Line(lg, lm));
        }
      };

      // 1. Cut Terrain Earth Cross-Section Skirt (clipped strictly to terrain heightfield domain)
      const hf = this.site.heightfield;
      const hfMaxX = hf.minX + (hf.nx - 1) * hf.cellSize;
      const hfMaxY = hf.minY + (hf.ny - 1) * hf.cellSize;
      const terrPts = [];
      const sSpan = 90;
      const sStep = 1.5;
      for (let s = -sSpan; s <= sSpan + 1e-6; s += sStep) {
        const wp = eng.planeToWorld(s, 0, basis);
        if (wp.x < hf.minX || wp.x > hfMaxX || wp.y < hf.minY || wp.y > hfMaxY) continue;
        const zSurf = eng.getPadGroundZ ? eng.getPadGroundZ(wp.x, wp.y) : eng.getGroundZ(wp.x, wp.y);
        terrPts.push({ s, z: zSurf });
      }
      if (terrPts.length >= 2) {
        const zBot = this.site.meta.zMin - 1.5;
        terrPts.push({ s: terrPts[terrPts.length - 1].s, z: zBot }, { s: terrPts[0].s, z: zBot });
        addCap(terrPts, isArctic ? '#a8b1bd' : (isDark ? '#3a352e' : '#7a7062'), 1.0, 0.025, isArctic ? '#49505a' : (isDark ? '#a49d91' : '#3b3832'));
      }

      // 2. Cut Space Volumes (including pitched roof profile)
      const volOpaque = isArctic || objOp >= 0.995;
      for (const vol of state.volumes) {
        const sl = eng.sliceVolumeWithPlane(vol, plane, state.useGross);
        if (!sl || sl.kind !== 'cut') continue;
        const topPts = (sl.wallRoofPts && sl.wallRoofPts.length >= 2)
          ? sl.wallRoofPts
          : [{ s: sl.sMin, z: sl.zTop }, { s: sl.sMax, z: sl.zTop }];
        const poly = [{ s: sl.sMin, z: sl.zBase }, { s: sl.sMax, z: sl.zBase }, ...topPts.slice().reverse()];
        const cat = prog.getSpaceStyle(vol);
        const capCol = isArctic
          ? new THREE.Color(0x3d434c)
          : new THREE.Color(cat.color).lerp(new THREE.Color(isDark ? 0xffffff : 0x22201d), 0.14);
        addCap(poly, capCol, volOpaque ? 1.0 : Math.max(0.45, objOp), 0.04, isArctic ? '#1c2026' : (isDark ? '#ece8df' : '#1b1a17'));
      }

      // 2b. Cut Cantilever Slabs
      for (const slab of (state.slabs || [])) {
        const sls = siteTools.sliceSlabWithPlane ? siteTools.sliceSlabWithPlane(slab, plane) : null;
        if (!sls || sls.kind !== 'cut') continue;
        for (const sp of sls.spans) {
          addCap([
            { s: sp.sMin, z: sls.zBot },
            { s: sp.sMax, z: sls.zBot },
            { s: sp.sMax, z: sls.zTop },
            { s: sp.sMin, z: sls.zTop }
          ], isArctic ? '#555c66' : (slab.color || '#b8afa2'), volOpaque ? 1.0 : Math.max(0.5, objOp), 0.045, isArctic ? '#1c2026' : (isDark ? '#ece8df' : '#22201d'));
        }
      }

      // 3. Cut Pad Retaining Walls
      for (const mod of (state.terrainMods || [])) {
        if (mod.retainingWalls === false) continue;
        const slm = siteTools.sliceTerrainModWithPlane(mod, plane);
        if (!slm || !slm.wallStations) continue;
        for (const ws of slm.wallStations) {
          const s0 = ws.sLeft !== undefined ? ws.sLeft : (ws.s - (ws.thickness || 0.35) * 0.5);
          const s1 = ws.sRight !== undefined ? ws.sRight : (ws.s + (ws.thickness || 0.35) * 0.5);
          if (Math.abs(s1 - s0) > 0.03 && ws.zHigh > ws.zLow + 0.03) {
            addCap([
              { s: s0, z: ws.zLow },
              { s: s1, z: ws.zLow },
              { s: s1, z: ws.zHigh },
              { s: s0, z: ws.zHigh }
            ], wallHex, 1.0, 0.045, isArctic ? '#2c3138' : (isDark ? '#a49d91' : '#3b3832'));
          }
        }
      }

      // 4. Cut Ramps & Stairs
      for (const circ of (state.circulations || [])) {
        const prof = siteTools.computeCirculationProfile(circ, state.volumes, state.useGross);
        const slc = siteTools.sliceCirculationWithPlane(circ, prof, plane);
        if (!slc || slc.kind !== 'cut' || !slc.topPts || slc.topPts.length < 2) continue;
        const poly = [...slc.topPts, ...slc.bottomPts.slice().reverse()];
        const cCol = isArctic ? '#555c66' : (circ.kind === 'stair' ? (isDark ? '#7d98a8' : '#8ea3b2') : (isDark ? '#a68c62' : '#baa37d'));
        addCap(poly, cCol, 1.0, 0.045, isArctic ? '#1c2026' : (isDark ? '#e6e1d6' : '#33302b'));
      }

      // 5. Cut Context Buildings
      if (state.layers.buildings) {
        for (const b of (this.site.buildings || [])) {
          if (eng.isBuildingInsidePlot(b) && !state.layers.plotBuildings) continue;
          if (!b.fp || b.fp.length < 3 || !b.v || b.v.length < 3) continue;
          let bzMin = Infinity, bzMax = -Infinity;
          for (let k = 2; k < b.v.length; k += 3) {
            if (b.v[k] < bzMin) bzMin = b.v[k];
            if (b.v[k] > bzMax) bzMax = b.v[k];
          }
          if (!Number.isFinite(bzMin) || bzMax <= bzMin + 0.1) continue;
          const lp = b.fp.map(pt => eng.worldToPlane(pt[0], pt[1], basis));
          const crossS = [];
          for (let i = 0; i < lp.length; i++) {
            const a = lp[i], q = lp[(i + 1) % lp.length];
            if ((a.depth >= 0 && q.depth < 0) || (q.depth >= 0 && a.depth < 0)) {
              const t = a.depth / (a.depth - q.depth);
              crossS.push(a.s + t * (q.s - a.s));
            }
          }
          crossS.sort((a, b2) => a - b2);
          for (let i = 0; i + 1 < crossS.length; i += 2) {
            const sA = crossS[i], sB = crossS[i + 1];
            if (sB - sA > 0.08) {
              addCap([
                { s: sA, z: bzMin },
                { s: sB, z: bzMin },
                { s: sB, z: bzMax },
                { s: sA, z: bzMax }
              ], bldgHex, 1.0, 0.04, isArctic ? '#6e7580' : (isDark ? '#8c8578' : '#575249'));
            }
          }
        }
      }
    }

    _syncSun3D(state, isDark) {
      const sc = state.sunConfig || { dayOfYear: 355, hour: 10.5 };
      const isArctic = !!(state && state.view3dDisplayMode === 'arctic');
      const on = !!(state.layers && state.layers.sun);
      const sunSig = `${on ? 1 : 0}|${sc.dayOfYear}|${sc.hour}|${isDark}|${isArctic ? 1 : 0}`;
      if (this._sunSig === sunSig) return;
      this._sunSig = sunSig;
      this._disposeGroup(this.sunGroup);

      const sb = this.site.meta.siteBounds;
      const cx = (sb.minX + sb.maxX) * 0.5;
      const cy = (sb.minY + sb.maxY) * 0.5;
      const zMid = (sb.minZ + sb.maxZ) * 0.5;
      const cz = zMid - this.zDatum;

      if (!on) {
        if (this.dirLight) {
          this.dirLight.position.set(110, 180, 95);
          this.dirLight.target.position.set(0, 0, 0);
          this.dirLight.target.updateMatrixWorld();
          this.dirLight.intensity = isArctic ? 0.78 : (isDark ? 0.68 : 0.72);
          this.dirLight.color.setHex(isArctic ? 0xffffff : 0xfff8ed);
        }
        return;
      }

      const sun = this.api.getSunAnalysis ? this.api.getSunAnalysis() : null;
      if (!sun || !sun.solar) return;
      const s = sun.solar;

      if (this.dirLight) {
        if (s.isDaylight && s.altDeg > 1.5) {
          const v = new THREE.Vector3(s.dir.x, s.dir.z, -s.dir.y).normalize();
          this.dirLight.position.set(cx + v.x * 165, cz + v.y * 165, -cy + v.z * 165);
          this.dirLight.target.position.set(cx, cz, -cy);
          this.dirLight.target.updateMatrixWorld();
          if (isArctic) {
            this.dirLight.intensity = s.altDeg < 15 ? 0.65 : 0.95;
            this.dirLight.color.setHex(0xffffff);
          } else {
            this.dirLight.intensity = s.altDeg < 15 ? 0.62 : (isDark ? 0.94 : 1.08);
            this.dirLight.color.setHex(s.altDeg < 15 ? 0xffcf96 : 0xfff8e6);
          }
        } else {
          this.dirLight.intensity = 0.08;
        }
      }

      // Horizon compass ring around site
      const R = 68;
      const ringPts = [];
      for (let i = 0; i <= 64; i++) {
        const a = (i / 64) * Math.PI * 2;
        ringPts.push(this.toThree(cx + Math.cos(a) * R, cy + Math.sin(a) * R, zMid + 2));
      }
      const ringMat = new THREE.LineBasicMaterial({ color: 0xd99a32, transparent: true, opacity: 0.45, clippingPlanes: [] });
      this.sunGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(ringPts), ringMat));

      // Sunrise -> Sunset Sky Arc
      const arcPts = (s.dayArc || []).filter(p => p.altDeg >= 0).map(p =>
        this.toThree(cx + p.dir.x * R, cy + p.dir.y * R, zMid + 2 + p.dir.z * R)
      );
      if (arcPts.length >= 2) {
        const arcMat = new THREE.LineBasicMaterial({ color: 0xf2b742, transparent: true, opacity: 0.85, clippingPlanes: [] });
        this.sunGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(arcPts), arcMat));
      }

      // Current Sun Sphere & Solar Ray Vector
      if (s.isDaylight && s.altDeg > 0) {
        const sunPos = this.toThree(cx + s.dir.x * R, cy + s.dir.y * R, zMid + 2 + s.dir.z * R);
        const sunMesh = new THREE.Mesh(
          new THREE.SphereGeometry(2.6, 16, 12),
          new THREE.MeshBasicMaterial({ color: 0xffc84d, clippingPlanes: [] })
        );
        sunMesh.position.copy(sunPos);
        this.sunGroup.add(sunMesh);

        const rayMat = new THREE.LineDashedMaterial({ color: 0xf2b742, dashSize: 2.2, gapSize: 1.4, transparent: true, opacity: 0.72, clippingPlanes: [] });
        const rayGeom = new THREE.BufferGeometry().setFromPoints([sunPos, this.toThree(cx, cy, zMid)]);
        const rayLine = new THREE.Line(rayGeom, rayMat);
        rayLine.computeLineDistances();
        this.sunGroup.add(rayLine);
      }
    }

    _rebuildWaterSystemMeshes(state, isDark, opts = {}) {
      if (opts.silentUndo && this._waterSig && this._waterSig !== 'off') return;
      const eng = window.GROUNDWORK_ENGINE;
      const isArctic = !!(state && state.view3dDisplayMode === 'arctic');
      const on = state.layers.waterSystem !== false || !!state.layers.rainwater || state.tool === 'water';
      const rainHex = isArctic ? '#b2beca' : ((this.api.getLayerColor && this.api.getLayerColor('rainwater')) || (isDark ? '#69b3e7' : '#2c76a8'));
      const tVer = eng.getTerrainVersion ? eng.getTerrainVersion() : 0;
      const sig = on
        ? `${tVer}|${isDark}|${isArctic ? 1 : 0}|${rainHex}|${(state.waterways || []).map(w => `${w.id}:${w.kind}:${w.width}:${(w.pts || []).map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(',')}`).join(';')}|${(state.waterNodes || []).map(n => `${n.id}:${n.kind}:${n.x.toFixed(1)},${n.y.toFixed(1)},${n.capacityM3},${n.areaM2}`).join(';')}|${state.volumes.map(v => `${v.id}:${v.x.toFixed(1)},${v.y.toFixed(1)},${v.waterTargetId || ''}`).join(';')}`
        : 'off';
      if (this._waterSig === sig) return;
      this._waterSig = sig;
      this._disposeGroup(this.waterSystemGroup);
      if (!on) return;

      const sel = state.selectedItem;
      const kindCols = isArctic
        ? { swale: '#b2beca', interceptor: '#b2beca', channel: '#b2beca', pipe: '#b2beca', greywater: '#b2beca' }
        : {
          swale: rainHex,
          interceptor: isDark ? '#7ecaa0' : '#2f7a56',
          channel: rainHex,
          pipe: isDark ? '#aea3dc' : '#584b8a',
          greywater: isDark ? '#83ba72' : '#537e45'
        };

      // 1. Waterways / Swales / Pipes draped on terrain
      for (const ww of (state.waterways || [])) {
        if (!ww.pts || ww.pts.length < 2) continue;
        const pts3 = [];
        for (let i = 0; i < ww.pts.length - 1; i++) {
          const a = ww.pts[i], b = ww.pts[i + 1];
          const segL = Math.hypot(b.x - a.x, b.y - a.y);
          const steps = Math.max(2, Math.ceil(segL / 2.2));
          for (let s = (i === 0 ? 0 : 1); s <= steps; s++) {
            const t = s / steps;
            const wx = a.x + (b.x - a.x) * t;
            const wy = a.y + (b.y - a.y) * t;
            const gz = eng.getPadGroundZ ? eng.getPadGroundZ(wx, wy) : eng.getGroundZ(wx, wy);
            pts3.push(this.toThree(wx, wy, gz + 0.24));
          }
        }
        if (pts3.length < 2) continue;
        const isSel = !!(sel && sel.kind === 'waterway' && sel.id === ww.id);
        const col = isSel ? (isArctic ? '#1e293b' : (isDark ? '#f2eee6' : '#22201d')) : (kindCols[ww.kind] || rainHex);
        const rad = (ww.kind === 'pipe' || ww.kind === 'greywater') ? 0.14 : Math.max(0.18, Math.min(0.45, (ww.width || 1.0) * 0.24));
        const curve = new THREE.CatmullRomCurve3(pts3);
        const tGeom = new THREE.TubeGeometry(curve, Math.max(12, pts3.length * 2), rad, 6, false);
        const tMat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(col),
          roughness: isArctic ? 0.9 : 0.55,
          clippingPlanes: this.activeClipPlanes
        });
        this.waterSystemGroup.add(new THREE.Mesh(tGeom, tMat));
      }

      // 2. Water Infrastructure Nodes
      for (const wn of (state.waterNodes || [])) {
        const gz = eng.getPadGroundZ ? eng.getPadGroundZ(wn.x, wn.y) : eng.getGroundZ(wn.x, wn.y);
        const baseZ = wn.z || gz;
        const isSel = !!(sel && sel.kind === 'waternode' && sel.id === wn.id);
        let mesh;
        if (wn.kind === 'cistern') {
          const r = Math.max(1.2, Math.min(3.5, Math.sqrt((wn.capacityM3 || 30) / 8)));
          const g = new THREE.CylinderGeometry(r, r, 1.8, 18);
          mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: new THREE.Color(isSel ? (isArctic ? '#1e293b' : '#ffffff') : rainHex), roughness: isArctic ? 0.9 : 0.45, transparent: !isArctic, opacity: isArctic ? 1.0 : 0.85, clippingPlanes: this.activeClipPlanes }));
          mesh.position.set(wn.x, (baseZ - this.zDatum) + 0.9, -wn.y);
        } else if (wn.kind === 'reed-bed') {
          const side = Math.max(2.0, Math.min(6.0, Math.sqrt(wn.areaM2 || 15)));
          const g = new THREE.BoxGeometry(side * 1.25, 0.55, side * 0.85);
          mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: new THREE.Color(isArctic ? (isSel ? '#1e293b' : '#b2beca') : (isSel ? '#a3d98c' : '#5c8c4e')), roughness: isArctic ? 0.9 : 0.85, clippingPlanes: this.activeClipPlanes }));
          mesh.position.set(wn.x, (baseZ - this.zDatum) + 0.28, -wn.y);
        } else if (wn.kind === 'first-flush') {
          const g = new THREE.CylinderGeometry(0.45, 0.45, 1.4, 10);
          mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: new THREE.Color(isArctic ? (isSel ? '#1e293b' : '#b2beca') : '#d09a43'), roughness: isArctic ? 0.9 : 0.5, clippingPlanes: this.activeClipPlanes }));
          mesh.position.set(wn.x, (baseZ - this.zDatum) + 0.7, -wn.y);
        } else {
          const col = isArctic ? (isSel ? '#1e293b' : '#b2beca') : (wn.kind === 'outfall' ? '#28648f' : '#3b82a0');
          const g = new THREE.BoxGeometry(1.4, 0.5, 1.4);
          mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: new THREE.Color(col), roughness: isArctic ? 0.9 : 0.75, clippingPlanes: this.activeClipPlanes }));
          mesh.position.set(wn.x, (baseZ - this.zDatum) + 0.25, -wn.y);
        }
        this.waterSystemGroup.add(mesh);
      }

      // 3. Functional routing connectors
      const rain = this.api.getRainwaterAnalysis ? this.api.getRainwaterAnalysis() : null;
      const routes = rain && rain.waterSystem ? rain.waterSystem.routes : [];
      for (const r of routes) {
        if (!r.fromPt || !r.toPt) continue;
        const gzA = eng.getPadGroundZ ? eng.getPadGroundZ(r.fromPt.x, r.fromPt.y) : eng.getGroundZ(r.fromPt.x, r.fromPt.y);
        const gzB = eng.getPadGroundZ ? eng.getPadGroundZ(r.toPt.x, r.toPt.y) : eng.getGroundZ(r.toPt.x, r.toPt.y);
        const col = r.uphillWarn ? 0xb85d43 : (r.kind === 'greywater' || r.kind === 'irrigation' ? 0x5c8c4e : new THREE.Color(rainHex).getHex());
        const lGeom = new THREE.BufferGeometry().setFromPoints([
          this.toThree(r.fromPt.x, r.fromPt.y, gzA + 0.6),
          this.toThree(r.toPt.x, r.toPt.y, gzB + 0.45)
        ]);
        const lMat = new THREE.LineDashedMaterial({ color: col, dashSize: 1.2, gapSize: 0.7, transparent: true, opacity: 0.78, clippingPlanes: this.activeClipPlanes });
        const line = new THREE.Line(lGeom, lMat);
        line.computeLineDistances();
        this.waterSystemGroup.add(line);
      }
    }

    _rebuildSlabMeshes(state, isDark, opts = {}) {
      const list = state.slabs || [];
      const isArctic = !!(state && state.view3dDisplayMode === 'arctic');
      const eng = window.GROUNDWORK_ENGINE;
      const siteTools = window.GROUNDWORK_SITE_TOOLS;
      const selId = state.selectedItem && state.selectedItem.kind === 'slab' ? state.selectedItem.id : '';
      const msS = (state.multiSelected && state.multiSelected.slab ? state.multiSelected.slab : []).join(',');
      const objOp = this._getObjOpacity(state);
      const isFullOpaque = isArctic || objOp >= 0.995;
      const tVer = eng.getTerrainVersion ? eng.getTerrainVersion() : 0;
      const sig = `${isDark}|${isArctic ? 1 : 0}|${tVer}|${objOp.toFixed(2)}|${selId}|${msS}|${list.map(s => `${s.id}:${s.zTop}:${s.thickness}:${s.supportMode}:${s.railing !== false}:${s.color}:${(s.pts || []).map(p => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(',')}`).join(';')}`;
      if (this._slabSig === sig && !opts.skip3DTransformSync) {
        return this._lastSlabTargets;
      }
      this._slabSig = sig;
      this.slabPickers = [];
      const targetMap = new Map();
      const seenIds = new Set();

      for (const slab of list) {
        if (!slab.pts || slab.pts.length < 3) continue;
        seenIds.add(slab.id);
        const st = siteTools.getPolygonStats(slab.pts);
        const isSel = selId === slab.id || !!(this.api.isItemMultiSelected && this.api.isItemMultiSelected('slab', slab.id));
        const thick = Math.max(0.15, Number(slab.thickness) || 0.35);

        let grp = this.slabGroups.get(slab.id);
        if (!grp) {
          grp = new THREE.Group();
          grp.userData.itemKind = 'slab';
          grp.userData.itemId = slab.id;
          this.slabsGroup.add(grp);
          this.slabGroups.set(slab.id, grp);
        }
        while (grp.children.length) {
          const ch = grp.children.pop();
          ch.traverse(obj => {
            if (obj.geometry) obj.geometry.dispose();
            if (obj.material) obj.material.dispose();
          });
        }
        const isHeld = !!(opts.skip3DTransformSync && this.transform.object === grp);
        if (!isHeld) {
          grp.position.set(st.cx, slab.zTop - this.zDatum, -st.cy);
        }
        const visualSub = new THREE.Group();
        if (isHeld) {
          visualSub.position.set(st.cx - grp.position.x, (slab.zTop - this.zDatum) - grp.position.y, (-st.cy) - grp.position.z);
        }
        grp.add(visualSub);

        try {
          const shape = new THREE.Shape();
          slab.pts.forEach((p, idx) => {
            const lx = p.x - st.cx;
            const ly = p.y - st.cy;
            if (idx === 0) shape.moveTo(lx, ly);
            else shape.lineTo(lx, ly);
          });
          shape.closePath();
          const deckGeom = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false });
          deckGeom.rotateX(-Math.PI * 0.5);
          deckGeom.translate(0, -thick, 0);
          const deckMat = new THREE.MeshStandardMaterial({
            color: new THREE.Color(isArctic ? (isSel ? '#e7eef6' : '#f4f5f7') : (slab.color || '#c4bcb0')),
            roughness: isArctic ? 0.94 : 0.76,
            metalness: isArctic ? 0.0 : 0.06,
            transparent: !isFullOpaque,
            opacity: isFullOpaque ? 1.0 : Math.min(0.98, isSel ? objOp + 0.14 : objOp + 0.06),
            depthWrite: true,
            clippingPlanes: this.activeClipPlanes
          });
          const deckMesh = new THREE.Mesh(deckGeom, deckMat);
          deckMesh.castShadow = true;
          deckMesh.receiveShadow = true;
          deckMesh.userData = { itemKind: 'slab', itemId: slab.id };
          visualSub.add(deckMesh);
          this.slabPickers.push(deckMesh);

          const edgeMat = new THREE.LineBasicMaterial({
            color: isArctic ? (isSel ? 0x1e293b : 0x8f97a3) : (isSel ? (isDark ? 0xf2eee6 : 0x11100e) : (isDark ? 0xaca496 : 0x454038)),
            clippingPlanes: this.activeClipPlanes
          });
          visualSub.add(new THREE.LineSegments(new THREE.EdgesGeometry(deckGeom, 18), edgeMat));

          // Structural support system beneath slab (columns / wall-core / cantilever anchor core)
          const supMat = new THREE.MeshStandardMaterial({
            color: isArctic ? 0xd8dce2 : (isDark ? 0x6f695f : 0x7e7669),
            roughness: isArctic ? 0.94 : 0.85,
            metalness: isArctic ? 0.0 : 0.08,
            clippingPlanes: this.activeClipPlanes
          });
          const zBot = slab.zTop - thick;
          if (slab.supportMode === 'columns') {
            for (const p of slab.pts) {
              const ix = st.cx + (p.x - st.cx) * 0.84;
              const iy = st.cy + (p.y - st.cy) * 0.84;
              const gz = eng.getPadGroundZ ? eng.getPadGroundZ(ix, iy) : eng.getGroundZ(ix, iy);
              const hCol = zBot - gz;
              if (hCol > 0.15) {
                const cGeom = new THREE.BoxGeometry(0.32, hCol + 0.25, 0.32);
                const cMesh = new THREE.Mesh(cGeom, supMat);
                cMesh.position.set(ix - st.cx, -(thick + hCol * 0.5), -(iy - st.cy));
                cMesh.castShadow = true;
                cMesh.receiveShadow = true;
                cMesh.userData = { itemKind: 'slab', itemId: slab.id };
                visualSub.add(cMesh);
                this.slabPickers.push(cMesh);
              }
            }
          } else {
            // Cantilever anchor core (offset slightly uphill) or central wall-core
            const obb = siteTools.getTerrainModOBB(slab);
            let coreX = st.cx, coreY = st.cy;
            if (slab.supportMode === 'cantilever') {
              let bestZ = -Infinity;
              for (const p of slab.pts) {
                const gz = eng.getPadGroundZ ? eng.getPadGroundZ(p.x, p.y) : eng.getGroundZ(p.x, p.y);
                if (gz > bestZ) { bestZ = gz; coreX = st.cx + (p.x - st.cx) * 0.42; coreY = st.cy + (p.y - st.cy) * 0.42; }
              }
            }
            const coreGZ = eng.getPadGroundZ ? eng.getPadGroundZ(coreX, coreY) : eng.getGroundZ(coreX, coreY);
            const hCore = zBot - coreGZ;
            if (hCore > 0.15) {
              const cw = Math.max(0.8, Math.min(obb.w * (slab.supportMode === 'wall-core' ? 0.62 : 0.36), 4.5));
              const cd = Math.max(0.45, Math.min(obb.d * (slab.supportMode === 'wall-core' ? 0.50 : 0.32), 3.6));
              const coreG = new THREE.BoxGeometry(cw, hCore + 0.35, cd);
              const coreM = new THREE.Mesh(coreG, supMat);
              coreM.position.set(coreX - st.cx, -(thick + hCore * 0.5), -(coreY - st.cy));
              coreM.rotation.y = obb.rot || 0;
              coreM.castShadow = true;
              coreM.receiveShadow = true;
              coreM.userData = { itemKind: 'slab', itemId: slab.id };
              visualSub.add(coreM);
              this.slabPickers.push(coreM);
            }
          }

          // Perimeter guardrail where drop > 0.55m
          if (slab.railing !== false) {
            const railPts = [];
            const postPts = [];
            for (let i = 0; i < slab.pts.length; i++) {
              const a = slab.pts[i], b = slab.pts[(i + 1) % slab.pts.length];
              const mX = (a.x + b.x) * 0.5, mY = (a.y + b.y) * 0.5;
              const gzM = eng.getPadGroundZ ? eng.getPadGroundZ(mX, mY) : eng.getGroundZ(mX, mY);
              if (slab.zTop - gzM > 0.55) {
                const pA = new THREE.Vector3(a.x - st.cx, 1.05, -(a.y - st.cy));
                const pB = new THREE.Vector3(b.x - st.cx, 1.05, -(b.y - st.cy));
                railPts.push(pA, pB);
                postPts.push(
                  new THREE.Vector3(a.x - st.cx, 0, -(a.y - st.cy)),
                  pA.clone(),
                  new THREE.Vector3(b.x - st.cx, 0, -(b.y - st.cy)),
                  pB.clone()
                );
              }
            }
            if (railPts.length) {
              visualSub.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(railPts), edgeMat));
              visualSub.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(postPts), edgeMat));
            }
          }
        } catch (_) {}

        targetMap.set(slab.id, grp);
      }

      for (const [id, grp] of this.slabGroups.entries()) {
        if (!seenIds.has(id)) {
          if (this.transform.object === grp) this.transform.detach();
          this._disposeGroup(grp);
          this.slabsGroup.remove(grp);
          this.slabGroups.delete(id);
        }
      }
      this._lastSlabTargets = targetMap;
      return targetMap;
    }

    _rebuildCanopyMeshes(state, isDark, opts = {}) {
      const list = state.canopies || [];
      const isArctic = !!(state && state.view3dDisplayMode === 'arctic');
      const eng = window.GROUNDWORK_ENGINE;
      const siteTools = window.GROUNDWORK_SITE_TOOLS;
      const selId = state.selectedItem && state.selectedItem.kind === 'canopy' ? state.selectedItem.id : '';
      const msC = (state.multiSelected && state.multiSelected.canopy ? state.multiSelected.canopy : []).join(',');
      const objOp = this._getObjOpacity(state);
      const isFullOpaque = isArctic || objOp >= 0.995;
      const tVer = eng.getTerrainVersion ? eng.getTerrainVersion() : 0;
      const ewVer = eng.getEarthworkContextVersion ? eng.getEarthworkContextVersion() : 0;
      const sig = `${isDark}|${isArctic ? 1 : 0}|${tVer}|${ewVer}|${objOp.toFixed(2)}|${selId}|${msC}|${list.map(c => `${c.id}:${c.autoHeight !== false}:${c.clearHeight}:${c.zEave}:${c.roofType}:${c.pitchDeg}:${c.dirDeg}:${c.style}:${c.hasPosts !== false}:${c.color}:${(c.pts || []).map(p => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(',')}`).join(';')}`;
      if (this._canopySig === sig && !opts.skip3DTransformSync) {
        return this._lastCanopyTargets;
      }
      this._canopySig = sig;
      this.canopyPickers = [];
      const targetMap = new Map();
      const seenIds = new Set();

      for (const cn of list) {
        if (!cn.pts || cn.pts.length < 3) continue;
        seenIds.add(cn.id);
        const info = siteTools.computeCanopyElevation(cn);
        const obb = info.obb;
        const isSel = selId === cn.id || !!(this.api.isItemMultiSelected && this.api.isItemMultiSelected('canopy', cn.id));

        let grp = this.canopyGroups.get(cn.id);
        if (!grp) {
          grp = new THREE.Group();
          grp.userData.itemKind = 'canopy';
          grp.userData.itemId = cn.id;
          this.canopiesGroup.add(grp);
          this.canopyGroups.set(cn.id, grp);
        }
        while (grp.children.length) {
          const ch = grp.children.pop();
          ch.traverse(obj => {
            if (obj.geometry) obj.geometry.dispose();
            if (obj.material) obj.material.dispose();
          });
        }
        const isHeld = !!(opts.skip3DTransformSync && this.transform.object === grp);
        if (!isHeld) {
          grp.position.set(obb.cx, info.zEave - this.zDatum, -obb.cy);
        }
        const visualSub = new THREE.Group();
        if (isHeld) {
          visualSub.position.set(obb.cx - grp.position.x, (info.zEave - this.zDatum) - grp.position.y, (-obb.cy) - grp.position.z);
        }
        grp.add(visualSub);

        const cRot = Math.cos(obb.rot || 0);
        const sRot = Math.sin(obb.rot || 0);
        const riseAtWorld = (wx, wy) => (siteTools.getCanopyRiseAtWorld
          ? siteTools.getCanopyRiseAtWorld(cn, wx, wy, info)
          : 0);

        const roofMat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(isArctic ? (isSel ? '#e7eef6' : '#f2f4f7') : (cn.color || '#9b8266')),
          roughness: isArctic ? 0.94 : 0.72,
          metalness: isArctic ? 0.0 : 0.08,
          side: THREE.DoubleSide,
          transparent: !isFullOpaque && cn.style === 'solid',
          opacity: cn.style === 'solid' ? (isFullOpaque ? 1.0 : Math.min(0.95, objOp + 0.05)) : 1.0,
          clippingPlanes: this.activeClipPlanes
        });
        const frameMat = new THREE.MeshStandardMaterial({
          color: isArctic ? (isSel ? 0x3b6ea5 : 0xd2d7de) : (isSel ? 0xd97555 : (isDark ? 0x6f685d : 0x4f4940)),
          roughness: isArctic ? 0.92 : 0.65,
          metalness: isArctic ? 0.0 : 0.25,
          clippingPlanes: this.activeClipPlanes
        });

        // Build solid roof plate OR louvre/pergola slats + perimeter fascia frame
        if (cn.style === 'solid') {
          try {
            const shape = new THREE.Shape();
            cn.pts.forEach((p, i) => {
              const lx = p.x - obb.cx, ly = p.y - obb.cy;
              if (i === 0) shape.moveTo(lx, ly);
              else shape.lineTo(lx, ly);
            });
            shape.closePath();
            const g = new THREE.ShapeGeometry(shape);
            g.rotateX(-Math.PI * 0.5);
            const pos = g.attributes.position;
            for (let i = 0; i < pos.count; i++) {
              const wx = obb.cx + pos.getX(i);
              const wy = obb.cy - pos.getZ(i);
              pos.setY(i, riseAtWorld(wx, wy));
            }
            pos.needsUpdate = true;
            g.computeVertexNormals();
            const mesh = new THREE.Mesh(g, roofMat);
            mesh.castShadow = true;
            mesh.receiveShadow = true;
            mesh.userData = { itemKind: 'canopy', itemId: cn.id };
            visualSub.add(mesh);
            this.canopyPickers.push(mesh);
          } catch (_) {}
        } else {
          // Solid louvre / pergola rafters & purlins aligned strictly to exact riseAtWorld endpoints (never inverted!)
          const slatSpacing = cn.style === 'pergola' ? 0.85 : 0.45;
          const slatWidth = cn.style === 'pergola' ? 0.14 : 0.22;
          const slatHeight = cn.style === 'pergola' ? 0.18 : 0.06;
          const dir = ((Math.round((Number(cn.dirDeg) || 0) / 90) * 90) % 360 + 360) % 360;
          const slopeAlongU = (dir === 90 || dir === 270);
          const spanSlope = slopeAlongU ? obb.w : obb.d;
          const spanCross = slopeAlongU ? obb.d : obb.w;
          const nSlats = Math.max(3, Math.min(40, Math.floor(spanCross / slatSpacing)));
          const slatGrp = new THREE.Group();
          const localToWorldPt = (lu, lv) => {
            const wx = obb.cx + lu * cRot - lv * sRot;
            const wy = obb.cy + lu * sRot + lv * cRot;
            return new THREE.Vector3(wx - obb.cx, riseAtWorld(wx, wy), -(wy - obb.cy));
          };
          const addBeam = (pA, pB, bw, bh, mat, addPicker = false) => {
            const len = pA.distanceTo(pB);
            if (len < 0.05) return;
            const g = new THREE.BoxGeometry(bw, bh, len);
            const m = new THREE.Mesh(g, mat);
            m.position.copy(pA).add(pB).multiplyScalar(0.5);
            m.lookAt(pB);
            m.castShadow = true;
            m.receiveShadow = true;
            m.userData = { itemKind: 'canopy', itemId: cn.id };
            slatGrp.add(m);
            if (addPicker) this.canopyPickers.push(m);
          };

          for (let i = 0; i <= nSlats; i++) {
            const crossPos = -spanCross * 0.5 + spanCross * (i / nSlats);
            const isPick = (i === 0 || i === nSlats || i === Math.floor(nSlats / 2));
            const ptAt = (slopePos) => slopeAlongU
              ? localToWorldPt(slopePos, crossPos)
              : localToWorldPt(crossPos, slopePos);
            if (cn.roofType === 'gable') {
              const pNeg = ptAt(-spanSlope * 0.5);
              const pMid = ptAt(0);
              const pPos = ptAt(spanSlope * 0.5);
              addBeam(pNeg, pMid, slatWidth, slatHeight, roofMat, isPick);
              addBeam(pMid, pPos, slatWidth, slatHeight, roofMat, isPick);
            } else {
              addBeam(ptAt(-spanSlope * 0.5), ptAt(spanSlope * 0.5), slatWidth, slatHeight, roofMat, isPick);
            }
          }
          // Cross purlins aligned cleanly under the sloped rafters
          for (const f of [-0.48, 0, 0.48]) {
            const sp = spanSlope * f;
            const pA = slopeAlongU ? localToWorldPt(sp, -spanCross * 0.5) : localToWorldPt(-spanCross * 0.5, sp);
            const pB = slopeAlongU ? localToWorldPt(sp, spanCross * 0.5) : localToWorldPt(spanCross * 0.5, sp);
            pA.y -= 0.08;
            pB.y -= 0.08;
            addBeam(pA, pB, 0.14, 0.14, frameMat, true);
          }
          visualSub.add(slatGrp);
        }

        // Perimeter fascia beam ring
        const fasciaPts = [];
        for (let i = 0; i < cn.pts.length; i++) {
          const p = cn.pts[i];
          fasciaPts.push(new THREE.Vector3(p.x - obb.cx, riseAtWorld(p.x, p.y), -(p.y - obb.cy)));
        }
        fasciaPts.push(fasciaPts[0].clone());
        visualSub.add(new THREE.Line(
          new THREE.BufferGeometry().setFromPoints(fasciaPts),
          new THREE.LineBasicMaterial({ color: isArctic ? (isSel ? 0x1e293b : 0x8f97a3) : (isSel ? (isDark ? 0xf2eee6 : 0x11100e) : (isDark ? 0xc2b6a3 : 0x5c4f41)), clippingPlanes: this.activeClipPlanes })
        ));

        // Slender structural perimeter posts dropping down to live terrain / pad / slab surface
        if (cn.hasPosts !== false) {
          for (const p of cn.pts) {
            const topZ = info.zEave + riseAtWorld(p.x, p.y);
            const supZ = eng.getSupportSurfaceZ
              ? eng.getSupportSurfaceZ(p.x, p.y, { maxZ: topZ - 0.5 })
              : eng.getGroundZ(p.x, p.y);
            const hPost = topZ - supZ;
            if (hPost > 0.3) {
              const pGeom = new THREE.CylinderGeometry(0.09, 0.10, hPost, 8);
              const pMesh = new THREE.Mesh(pGeom, frameMat);
              pMesh.position.set(p.x - obb.cx, riseAtWorld(p.x, p.y) - hPost * 0.5, -(p.y - obb.cy));
              pMesh.castShadow = true;
              pMesh.userData = { itemKind: 'canopy', itemId: cn.id };
              visualSub.add(pMesh);
              this.canopyPickers.push(pMesh);
            }
          }
        }

        targetMap.set(cn.id, grp);
      }

      for (const [id, grp] of this.canopyGroups.entries()) {
        if (!seenIds.has(id)) {
          if (this.transform.object === grp) this.transform.detach();
          this._disposeGroup(grp);
          this.canopiesGroup.remove(grp);
          this.canopyGroups.delete(id);
        }
      }
      this._lastCanopyTargets = targetMap;
      return targetMap;
    }

    _rebuildPlacedTreeMeshes(state, isDark, opts = {}) {
      const list = state.placedTrees || [];
      const isArctic = !!(state && state.view3dDisplayMode === 'arctic');
      const selId = state.selectedItem && state.selectedItem.kind === 'tree' ? state.selectedItem.id : '';
      const msT = (state.multiSelected && state.multiSelected.tree ? state.multiSelected.tree : []).join(',');
      const objOp = this._getObjOpacity(state);
      const isFullOpaque = isArctic || objOp >= 0.995;
      const sig = `${isDark}|${isArctic ? 1 : 0}|${objOp.toFixed(2)}|${selId}|${msT}|${list.map(t => `${t.id}:${t.kind}:${t.x.toFixed(2)},${t.y.toFixed(2)},${t.z.toFixed(2)}:${t.radius}:${t.height}:${t.color}`).join(';')}`;
      if (this._treeSig === sig && !opts.skip3DTransformSync && this._lastTreeTargets) {
        return this._lastTreeTargets;
      }
      this._treeSig = sig;
      this.placedTreePickers = [];
      const targetMap = new Map();
      const seenIds = new Set();

      for (const tr of list) {
        seenIds.add(tr.id);
        const isSel = selId === tr.id || !!(this.api.isItemMultiSelected && this.api.isItemMultiSelected('tree', tr.id));
        let grp = this.placedTreeGroups.get(tr.id);
        if (!grp) {
          grp = new THREE.Group();
          grp.userData.itemKind = 'tree';
          grp.userData.itemId = tr.id;
          this.placedTreesGroup.add(grp);
          this.placedTreeGroups.set(tr.id, grp);
        }
        while (grp.children.length) {
          const ch = grp.children.pop();
          ch.traverse(obj => {
            if (obj.geometry) obj.geometry.dispose();
            if (obj.material) obj.material.dispose();
          });
        }
        const isHeld = !!(opts.skip3DTransformSync && this.transform.object === grp);
        if (!isHeld) {
          grp.position.set(tr.x, tr.z - this.zDatum, -tr.y);
        }

        const r = Math.max(0.6, tr.radius || 3.4);
        const h = Math.max(1.0, tr.height || 8.5);
        const crownMat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(isArctic ? (isSel ? '#d0ddea' : '#e8ebef') : (isSel ? '#a3d98c' : (tr.color || '#6c8a62'))),
          roughness: isArctic ? 0.94 : 0.86,
          transparent: !isFullOpaque,
          opacity: isFullOpaque ? 1.0 : Math.min(0.95, objOp + 0.12),
          clippingPlanes: this.activeClipPlanes
        });
        const trunkMat = new THREE.MeshStandardMaterial({
          color: isArctic ? 0xd0d4da : (isDark ? 0x705c49 : 0x5c4b3a),
          roughness: 0.9,
          clippingPlanes: this.activeClipPlanes
        });

        let crownMesh;
        if (tr.kind === 'conifer') {
          const trunkH = h * 0.25;
          const tMesh = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.08, r * 0.13, trunkH, 8), trunkMat);
          tMesh.position.y = trunkH * 0.5;
          grp.add(tMesh);
          crownMesh = new THREE.Mesh(new THREE.ConeGeometry(r, h * 0.78, 10), crownMat);
          crownMesh.position.y = trunkH + h * 0.36;
        } else if (tr.kind === 'shrub') {
          crownMesh = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 7), crownMat);
          crownMesh.scale.set(1, h / Math.max(0.5, r * 2), 1);
          crownMesh.position.y = h * 0.45;
        } else {
          const trunkH = tr.kind === 'palm' ? h * 0.75 : h * 0.42;
          const tMesh = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.08, r * 0.12, trunkH, 8), trunkMat);
          tMesh.position.y = trunkH * 0.5;
          grp.add(tMesh);
          const crownR = r;
          const crownG = tr.kind === 'palm' ? new THREE.ConeGeometry(crownR, h * 0.22, 8) : new THREE.SphereGeometry(crownR, 12, 8);
          crownMesh = new THREE.Mesh(crownG, crownMat);
          if (tr.kind === 'palm') {
            crownMesh.rotation.x = Math.PI;
            crownMesh.position.y = trunkH + h * 0.12;
          } else {
            crownMesh.scale.set(1, (h * 0.55) / Math.max(0.5, crownR * 2), 1);
            crownMesh.position.y = trunkH + (h * 0.27);
          }
        }
        crownMesh.castShadow = true;
        crownMesh.receiveShadow = true;
        crownMesh.userData = { itemKind: 'tree', itemId: tr.id };
        grp.add(crownMesh);
        this.placedTreePickers.push(crownMesh);
        targetMap.set(tr.id, grp);
      }

      for (const [id, grp] of this.placedTreeGroups.entries()) {
        if (!seenIds.has(id)) {
          if (this.transform.object === grp) this.transform.detach();
          grp.traverse(obj => {
            if (obj.geometry) obj.geometry.dispose();
            if (obj.material) obj.material.dispose();
          });
          this.placedTreesGroup.remove(grp);
          this.placedTreeGroups.delete(id);
        }
      }
      this._lastTreeTargets = targetMap;
      return targetMap;
    }

    // ==================== DOUBLE-CLICK ISOLATED FOCUSED 3D EDIT MODE ====================
    enterIsolatedEdit(kind, id) {
      if (!kind || !id) return false;
      const state = this.api.getState();
      if (kind === 'volume') {
        const v = this.api.getVolume(id);
        if (!v) return false;
        this.api.selectVolume(id, false);
      } else {
        this.api.selectItem(kind, id, false);
      }
      this.isolatedEdit = { kind, id };
      const banner = document.getElementById('vp3dIsoBanner');
      const titleEl = document.getElementById('vp3dIsoTitle');
      if (banner) banner.style.display = 'inline-flex';
      if (titleEl) {
        let lbl = `${kind} ${id}`;
        if (kind === 'volume') {
          const v = this.api.getVolume(id);
          if (v) lbl = `${v.ref || v.id} ${v.short || v.name}`;
        } else if (kind === 'terrain') {
          const m = (state.terrainMods || []).find(x => x.id === id);
          if (m) lbl = m.name || 'Terrain Pad';
        } else if (kind === 'slab') {
          const s = (state.slabs || []).find(x => x.id === id);
          if (s) lbl = s.name || 'Slab';
        } else if (kind === 'canopy') {
          const c = (state.canopies || []).find(x => x.id === id);
          if (c) lbl = c.name || 'Canopy';
        } else if (kind === 'circulation') {
          const c = (state.circulations || []).find(x => x.id === id);
          if (c) lbl = c.name || c.kind;
        }
        titleEl.textContent = `Focused Edit: ${lbl}`;
      }
      this.syncFromState();
      this.focusSelection({ fitDistance: true });
      return true;
    }

    exitIsolatedEdit() {
      if (!this.isolatedEdit) return;
      this.isolatedEdit = null;
      this._isoDrag = null;
      this._disposeGroup(this.isoHandleGroup);
      this.isoHandleMeshes = [];
      const banner = document.getElementById('vp3dIsoBanner');
      if (banner) banner.style.display = 'none';
      // Force restore all normal material opacities
      for (const grp of this.volumeGroups.values()) grp.userData.sig = '';
      this._modSig = '';
      this._circSig = '';
      this._slabSig = '';
      this._canopySig = '';
      this._treeSig = '';
      if (this.bldgMat) {
        this.bldgMat.transparent = false;
        this.bldgMat.opacity = 1.0;
        this.bldgMat.needsUpdate = true;
      }
      if (this.treeCrownMat) {
        this.treeCrownMat.opacity = 0.48;
        this.treeCrownMat.needsUpdate = true;
      }
      this.syncFromState();
    }

    _applyIsolationVisuals(state, isDark) {
      const iso = this.isolatedEdit;
      if (!iso) {
        if (this.isoHandleGroup.children.length) {
          this._disposeGroup(this.isoHandleGroup);
          this.isoHandleMeshes = [];
        }
        return;
      }
      // Verify target still exists
      const exists = (iso.kind === 'volume' && !!this.api.getVolume(iso.id)) ||
        (iso.kind === 'terrain' && (state.terrainMods || []).some(m => m.id === iso.id)) ||
        (iso.kind === 'slab' && (state.slabs || []).some(s => s.id === iso.id)) ||
        (iso.kind === 'canopy' && (state.canopies || []).some(c => c.id === iso.id)) ||
        (iso.kind === 'circulation' && (state.circulations || []).some(c => c.id === iso.id));
      if (!exists) {
        this.exitIsolatedEdit();
        return;
      }

      const ghostGroup = (grp, isFocused) => {
        if (!grp) return;
        grp.traverse(obj => {
          if (!obj.material) return;
          const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
          for (const m of mats) {
            if (isFocused) {
              if (obj.isMesh) {
                m.transparent = false;
                m.opacity = 1.0;
                m.depthWrite = true;
              }
            } else {
              m.transparent = true;
              m.opacity = obj.isLine ? 0.28 : 0.24;
              m.depthWrite = false;
            }
            m.needsUpdate = true;
          }
        });
      };

      for (const [id, grp] of this.volumeGroups.entries()) {
        ghostGroup(grp, iso.kind === 'volume' && id === iso.id);
      }
      for (const [id, grp] of this.terrainModGroups.entries()) {
        ghostGroup(grp, iso.kind === 'terrain' && id === iso.id);
      }
      for (const [id, grp] of this.slabGroups.entries()) {
        ghostGroup(grp, iso.kind === 'slab' && id === iso.id);
      }
      for (const [id, grp] of this.canopyGroups.entries()) {
        ghostGroup(grp, iso.kind === 'canopy' && id === iso.id);
      }
      for (const [id, grp] of this.circGroups.entries()) {
        ghostGroup(grp, iso.kind === 'circulation' && id === iso.id);
      }
      for (const grp of this.placedTreeGroups.values()) {
        ghostGroup(grp, false);
      }
      if (this.bldgMat) {
        this.bldgMat.transparent = true;
        this.bldgMat.opacity = 0.22;
        this.bldgMat.needsUpdate = true;
      }
      if (this.treeCrownMat) {
        this.treeCrownMat.opacity = 0.16;
        this.treeCrownMat.needsUpdate = true;
      }

      this._rebuildIsoHandles(state, isDark);
    }

    _rebuildIsoHandles(state, isDark) {
      this._disposeGroup(this.isoHandleGroup);
      this.isoHandleMeshes = [];
      const iso = this.isolatedEdit;
      if (!iso) return;
      const eng = window.GROUNDWORK_ENGINE;
      const siteTools = window.GROUNDWORK_SITE_TOOLS;

      const edgeMat = new THREE.MeshBasicMaterial({ color: 0xd96b43, depthTest: false });
      const cornerMat = new THREE.MeshBasicMaterial({ color: isDark ? 0xf2eee6 : 0x22201d, depthTest: false });
      const rotMat = new THREE.MeshBasicMaterial({ color: 0x2f7a56, depthTest: false });
      const liftMat = new THREE.MeshBasicMaterial({ color: 0x3a7ca5, depthTest: false });
      const ringMat = new THREE.LineBasicMaterial({ color: 0x2f7a56, transparent: true, opacity: 0.78, depthTest: false });

      const addHandle = (geom, mat, pos3, rotY, userData) => {
        const mesh = new THREE.Mesh(geom, mat);
        mesh.position.copy(pos3);
        mesh.rotation.y = rotY || 0;
        mesh.renderOrder = 25;
        mesh.userData = userData;
        this.isoHandleGroup.add(mesh);
        this.isoHandleMeshes.push(mesh);
        return mesh;
      };

      const addRotRing = (cx, cy, zWorld, rad) => {
        const pts = [];
        for (let i = 0; i <= 48; i++) {
          const a = (i / 48) * Math.PI * 2;
          pts.push(this.toThree(cx + Math.cos(a) * rad, cy + Math.sin(a) * rad, zWorld));
        }
        const ln = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), ringMat);
        ln.renderOrder = 24;
        this.isoHandleGroup.add(ln);
      };

      if (iso.kind === 'volume') {
        const vol = this.api.getVolume(iso.id);
        if (!vol) return;
        const dims = eng.getEffectiveDims(vol, state.useGross);
        const hw = dims.w * 0.5, hd = dims.d * 0.5;
        const c = Math.cos(vol.rot || 0), s = Math.sin(vol.rot || 0);
        const toW = (u, v, zW) => this.toThree(vol.x + u * c - v * s, vol.y + u * s + v * c, zW);
        const zMid = vol.zBase + dims.totalHeight * 0.5;
        const tabSz = Math.max(0.45, Math.min(0.95, Math.min(dims.w, dims.d) * 0.12));

        // 4 Edge stretch tabs (e, w, n, s) + 4 Corner cubes (ne, nw, se, sw)
        const edgeSpecs = [
          { h: 'e', u: hw, v: 0, sx: tabSz * 0.7, sz: tabSz * 1.4 },
          { h: 'w', u: -hw, v: 0, sx: tabSz * 0.7, sz: tabSz * 1.4 },
          { h: 'n', u: 0, v: hd, sx: tabSz * 1.4, sz: tabSz * 0.7 },
          { h: 's', u: 0, v: -hd, sx: tabSz * 1.4, sz: tabSz * 0.7 }
        ];
        for (const es of edgeSpecs) {
          addHandle(new THREE.BoxGeometry(es.sx, tabSz * 0.85, es.sz), edgeMat, toW(es.u, es.v, zMid), vol.rot || 0, {
            isoKind: 'volume', isoId: vol.id, handle: es.h, planeZ: zMid
          });
        }
        for (const cs of [{ h: 'ne', u: hw, v: hd }, { h: 'nw', u: -hw, v: hd }, { h: 'se', u: hw, v: -hd }, { h: 'sw', u: -hw, v: -hd }]) {
          addHandle(new THREE.BoxGeometry(tabSz * 0.85, tabSz * 0.85, tabSz * 0.85), cornerMat, toW(cs.u, cs.v, zMid), vol.rot || 0, {
            isoKind: 'volume', isoId: vol.id, handle: cs.h, planeZ: zMid
          });
        }
        // Top Height stretch handle
        const roofRise = eng.getRoofApexRise(dims, eng.getRoofSpec(vol));
        const zTop = vol.zBase + dims.totalHeight + roofRise + 0.85;
        addHandle(new THREE.ConeGeometry(tabSz * 0.65, tabSz * 1.35, 12), liftMat, toW(0, 0, zTop), 0, {
          isoKind: 'volume', isoId: vol.id, handle: 'top-h', planeZ: zTop
        });
        // Rotate Ring + Knob
        const rotR = Math.hypot(hw, hd) + 1.8;
        addRotRing(vol.x, vol.y, vol.zBase + 0.15, rotR);
        addHandle(new THREE.SphereGeometry(tabSz * 0.62, 12, 10), rotMat, toW(0, rotR, vol.zBase + 0.15), 0, {
          isoKind: 'volume', isoId: vol.id, handle: 'rot', planeZ: vol.zBase + 0.15
        });
        return;
      }

      if (iso.kind === 'terrain' || iso.kind === 'slab' || iso.kind === 'canopy') {
        const list = iso.kind === 'terrain' ? (state.terrainMods || []) : (iso.kind === 'slab' ? (state.slabs || []) : (state.canopies || []));
        const item = list.find(x => x.id === iso.id);
        if (!item || !item.pts || item.pts.length < 3) return;
        const obb = siteTools.getTerrainModOBB(item);
        const zPlane = iso.kind === 'slab'
          ? item.zTop
          : (iso.kind === 'canopy'
            ? siteTools.computeCanopyElevation(item).zEave
            : (item.mode === 'offset' ? siteTools.getPolygonStats(item.pts).avgOrigZ + (item.deltaZ || 0) : item.targetZ));
        const n = item.pts.length;
        for (let i = 0; i < n; i++) {
          const p = item.pts[i];
          const q = item.pts[(i + 1) % n];
          addHandle(new THREE.BoxGeometry(0.65, 0.65, 0.65), cornerMat, this.toThree(p.x, p.y, zPlane + 0.2), 0, {
            isoKind: iso.kind, isoId: item.id, handle: 'vertex', idx: i, planeZ: zPlane
          });
          const mx = (p.x + q.x) * 0.5, my = (p.y + q.y) * 0.5;
          addHandle(new THREE.BoxGeometry(0.55, 0.55, 0.55), edgeMat, this.toThree(mx, my, zPlane + 0.2), obb.rot || 0, {
            isoKind: iso.kind, isoId: item.id, handle: 'edge', aIdx: i, bIdx: (i + 1) % n, planeZ: zPlane
          });
        }
        // Vertical Z handle + Rotate ring/knob
        addHandle(new THREE.ConeGeometry(0.5, 1.1, 12), liftMat, this.toThree(obb.cx, obb.cy, zPlane + 1.4), 0, {
          isoKind: iso.kind, isoId: item.id, handle: 'elev', planeZ: zPlane
        });
        const rotR = Math.hypot(obb.w * 0.5, obb.d * 0.5) + 1.8;
        addRotRing(obb.cx, obb.cy, zPlane + 0.15, rotR);
        const c = Math.cos(obb.rot || 0), s = Math.sin(obb.rot || 0);
        addHandle(new THREE.SphereGeometry(0.5, 12, 10), rotMat, this.toThree(obb.cx - rotR * s, obb.cy + rotR * c, zPlane + 0.15), 0, {
          isoKind: iso.kind, isoId: item.id, handle: 'rot', planeZ: zPlane
        });
        return;
      }

      if (iso.kind === 'circulation') {
        const circ = (state.circulations || []).find(c => c.id === iso.id);
        if (!circ) return;
        const prof = siteTools.computeCirculationProfile(circ, state.volumes, state.useGross);
        const zMid = (prof.minZ + prof.maxZ) * 0.5 + 0.3;
        const hl = circ.length * 0.5, hw = circ.width * 0.5;
        const c = Math.cos(circ.rot || 0), s = Math.sin(circ.rot || 0);
        const toW = (u, v) => this.toThree(circ.x + u * c - v * s, circ.y + u * s + v * c, zMid);
        for (const es of [{ h: 'e', u: hl, v: 0 }, { h: 'w', u: -hl, v: 0 }, { h: 'n', u: 0, v: hw }, { h: 's', u: 0, v: -hw }]) {
          addHandle(new THREE.BoxGeometry(0.55, 0.55, 0.55), edgeMat, toW(es.u, es.v), circ.rot || 0, {
            isoKind: 'circulation', isoId: circ.id, handle: es.h, planeZ: zMid
          });
        }
        const rotR = Math.hypot(hl, hw) + 1.6;
        addRotRing(circ.x, circ.y, zMid, rotR);
        addHandle(new THREE.SphereGeometry(0.45, 12, 10), rotMat, toW(0, rotR), 0, {
          isoKind: 'circulation', isoId: circ.id, handle: 'rot', planeZ: zMid
        });
      }
    }

    _raycastHorizPlane(e, zWorld) {
      const dom = this.renderer.domElement;
      const rect = dom.getBoundingClientRect();
      this.pointerNDC.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointerNDC.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      this.raycaster.setFromCamera(this.pointerNDC, this.camera);
      const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(zWorld - this.zDatum));
      const hit = new THREE.Vector3();
      if (!this.raycaster.ray.intersectPlane(plane, hit)) return null;
      return this.fromThree(hit);
    }

    _raycastVertPlane(e, anchorThree) {
      const dom = this.renderer.domElement;
      const rect = dom.getBoundingClientRect();
      this.pointerNDC.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointerNDC.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      this.raycaster.setFromCamera(this.pointerNDC, this.camera);
      const camDir = new THREE.Vector3();
      this.camera.getWorldDirection(camDir);
      camDir.y = 0;
      if (camDir.lengthSq() < 1e-5) camDir.set(0, 0, 1);
      else camDir.normalize();
      const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(camDir, anchorThree);
      const hit = new THREE.Vector3();
      if (!this.raycaster.ray.intersectPlane(plane, hit)) return null;
      return hit.y + this.zDatum;
    }

    _beginIsoHandleDrag(mesh, e) {
      const ud = mesh.userData;
      const state = this.api.getState();
      const siteTools = window.GROUNDWORK_SITE_TOOLS;
      this.api.pushUndo();
      this.orbit.enabled = false;
      const anchorThree = mesh.position.clone();
      const startW = this._raycastHorizPlane(e, ud.planeZ || 1975);
      const startZ = this._raycastVertPlane(e, anchorThree);

      if (ud.isoKind === 'volume') {
        const vol = this.api.getVolume(ud.isoId);
        if (!vol) return;
        this._isoDrag = {
          ...ud,
          origVol: { ...vol },
          origGz: window.GROUNDWORK_ENGINE.getGroundZ(vol.x, vol.y),
          anchorThree,
          startW,
          startZ,
          startAng: startW ? Math.atan2(startW.y - vol.y, startW.x - vol.x) : 0,
          altStart: !!e.altKey
        };
      } else if (ud.isoKind === 'terrain' || ud.isoKind === 'slab' || ud.isoKind === 'canopy') {
        const list = ud.isoKind === 'terrain' ? (state.terrainMods || []) : (ud.isoKind === 'slab' ? (state.slabs || []) : (state.canopies || []));
        const item = list.find(x => x.id === ud.isoId);
        if (!item) return;
        const obb = siteTools.getTerrainModOBB(item);
        const pA = ud.aIdx !== undefined ? item.pts[ud.aIdx] : null;
        const pB = ud.bIdx !== undefined ? item.pts[ud.bIdx] : null;
        let nx = 0, ny = 0;
        if (pA && pB) {
          const ex = pB.x - pA.x, ey = pB.y - pA.y;
          const el = Math.max(1e-6, Math.hypot(ex, ey));
          nx = ey / el; ny = -ex / el;
          const mx = (pA.x + pB.x) * 0.5, my = (pA.y + pB.y) * 0.5;
          if ((mx - obb.cx) * nx + (my - obb.cy) * ny < 0) { nx = -nx; ny = -ny; }
        }
        this._isoDrag = {
          ...ud,
          origItem: JSON.parse(JSON.stringify(item)),
          origOBB: obb,
          nx, ny,
          anchorThree,
          startW,
          startZ,
          startAng: startW ? Math.atan2(startW.y - obb.cy, startW.x - obb.cx) : 0,
          origZEave: ud.isoKind === 'canopy' ? siteTools.computeCanopyElevation(item).zEave : 0
        };
      } else if (ud.isoKind === 'circulation') {
        const circ = (state.circulations || []).find(c => c.id === ud.isoId);
        if (!circ) return;
        this._isoDrag = {
          ...ud,
          origCirc: { ...circ },
          anchorThree,
          startW,
          startAng: startW ? Math.atan2(startW.y - circ.y, startW.x - circ.x) : 0,
          altStart: !!e.altKey
        };
      }
    }

    _updateIsoHandleDrag(e) {
      const d = this._isoDrag;
      if (!d) return;
      const state = this.api.getState();
      const eng = window.GROUNDWORK_ENGINE;
      const siteTools = window.GROUNDWORK_SITE_TOOLS;

      // 1. Volume Isolated Editing (Stretch edges/corners, Lift Height, Rotate — with 3D snapping!)
      if (d.isoKind === 'volume') {
        const orig = d.origVol;
        if (d.handle === 'top-h') {
          const curZ = this._raycastVertPlane(e, d.anchorThree);
          if (curZ === null || d.startZ === null) return;
          const origDims = eng.getEffectiveDims(orig, state.useGross);
          let newTotalH = Math.max(1.5, Math.min(24, origDims.totalHeight + (curZ - d.startZ)));
          if (state.layers.snap !== false) {
            let bestErr = 0.45, bestTop = null;
            const rawTop = orig.zBase + newTotalH;
            for (const v of state.volumes) {
              if (v.id === orig.id) continue;
              const vd = eng.getEffectiveDims(v, state.useGross);
              for (const tz of [v.zBase, v.zBase + vd.totalHeight]) {
                const err = Math.abs(rawTop - tz);
                if (err < bestErr) { bestErr = err; bestTop = tz; }
              }
            }
            if (bestTop !== null) newTotalH = Math.max(1.5, bestTop - orig.zBase);
          }
          const floors = Math.max(1, orig.floors || 1);
          const newFH = Math.max(1.2, Math.round((newTotalH / floors) * 10) / 10);
          this.api.updateVolume(orig.id, { floorHeight: newFH }, { silentUndo: true, sourceView: '3d' });
          return;
        }
        const wp = this._raycastHorizPlane(e, d.planeZ);
        if (!wp) return;
        if (d.handle === 'rot') {
          const curAng = Math.atan2(wp.y - orig.y, wp.x - orig.x);
          let nextRot = (orig.rot || 0) + (curAng - d.startAng);
          if (e.shiftKey) {
            const step = Math.PI / 12;
            nextRot = Math.round(nextRot / step) * step;
          } else if (state.layers.snap !== false) {
            for (const v of state.volumes) {
              if (v.id === orig.id) continue;
              const diff = Math.atan2(Math.sin(nextRot - (v.rot || 0)), Math.cos(nextRot - (v.rot || 0)));
              const snap90 = Math.round(diff / (Math.PI * 0.5)) * (Math.PI * 0.5);
              if (Math.abs(diff - snap90) < 0.09) { nextRot = (v.rot || 0) + snap90; break; }
            }
          }
          this.api.updateVolume(orig.id, { rot: nextRot }, { silentUndo: true, sourceView: '3d' });
          return;
        }
        // Single-sided or Alt-symmetric edge/corner stretch (matching Plan view exact math!)
        const origDims = eng.getEffectiveDims(orig, state.useGross);
        const lin = Math.sqrt(origDims.grossFactor);
        const floors = Math.max(1, orig.floors || 1);
        const footprintArea = orig.area / floors;
        const locked = window.GROUNDWORK_PROGRAM.isAreaLocked(orig);
        const h = d.handle;
        const symmetric = !!(e.altKey || d.altStart);
        const dx = wp.x - orig.x, dy = wp.y - orig.y;
        const c = Math.cos(orig.rot || 0), s = Math.sin(orig.rot || 0);
        let lx = dx * c + dy * s;
        let ly = -dx * s + dy * c;

        // Magnetic face snapping against neighbor masses/pads/slabs while stretching in 3D!
        if (state.layers.snap !== false) {
          const tol = 0.85;
          for (const v of state.volumes) {
            if (v.id === orig.id) continue;
            const vd = eng.getEffectiveDims(v, state.useGross);
            const rx = (v.x - orig.x) * c + (v.y - orig.y) * s;
            const ry = -(v.x - orig.x) * s + (v.y - orig.y) * c;
            const rel = (v.rot || 0) - (orig.rot || 0);
            const ca = Math.abs(Math.cos(rel)), sa = Math.abs(Math.sin(rel));
            const hBx = (vd.w * ca + vd.d * sa) * 0.5;
            const hBy = (vd.w * sa + vd.d * ca) * 0.5;
            if (h.includes('e') || h.includes('w')) {
              for (const tx of [rx - hBx, rx + hBx]) {
                if (Math.abs(lx - tx) < tol) { lx = tx; break; }
              }
            }
            if (h.includes('n') || h.includes('s')) {
              for (const ty of [ry - hBy, ry + hBy]) {
                if (Math.abs(ly - ty) < tol) { ly = ty; break; }
              }
            }
          }
        }

        const uW0 = -origDims.w * 0.5, uE0 = origDims.w * 0.5;
        const vS0 = -origDims.d * 0.5, vN0 = origDims.d * 0.5;
        let rawEffW = origDims.w, rawEffD = origDims.d;
        if (symmetric) {
          if (h.includes('e') || h.includes('w')) rawEffW = Math.abs(lx) * 2;
          if (h.includes('n') || h.includes('s')) rawEffD = Math.abs(ly) * 2;
        } else {
          if (h.includes('e')) rawEffW = lx - uW0;
          else if (h.includes('w')) rawEffW = uE0 - lx;
          if (h.includes('n')) rawEffD = ly - vS0;
          else if (h.includes('s')) rawEffD = vN0 - ly;
        }
        let newW = orig.w, newD = orig.d;
        if (!locked) {
          if (h.includes('e') || h.includes('w')) newW = Math.max(0.8, rawEffW / lin);
          if (h.includes('n') || h.includes('s')) newD = Math.max(0.8, rawEffD / lin);
        } else {
          const minSide = Math.min(1.5, Math.max(0.5, Math.sqrt(footprintArea) * 0.5));
          const maxSide = footprintArea / minSide;
          const hasU = h.includes('e') || h.includes('w');
          const hasV = h.includes('n') || h.includes('s');
          const driveU = hasU && (!hasV || Math.abs(rawEffW - origDims.w) >= Math.abs(rawEffD - origDims.d));
          if (driveU) {
            newW = Math.max(minSide, Math.min(maxSide, rawEffW / lin));
            newD = footprintArea / newW;
          } else {
            newD = Math.max(minSide, Math.min(maxSide, rawEffD / lin));
            newW = footprintArea / newD;
          }
        }
        const finalEffW = newW * lin, finalEffD = newD * lin;
        let cu = 0, cv = 0;
        if (!symmetric) {
          if (h.includes('e')) cu = uW0 + finalEffW * 0.5;
          else if (h.includes('w')) cu = uE0 - finalEffW * 0.5;
          if (h.includes('n')) cv = vS0 + finalEffD * 0.5;
          else if (h.includes('s')) cv = vN0 - finalEffD * 0.5;
        }
        const nx = orig.x + cu * c - cv * s;
        const ny = orig.y + cu * s + cv * c;
        const patch = { x: nx, y: ny, w: newW, d: newD };
        if (!locked) patch.area = Math.round(newW * newD * floors * 10) / 10;
        this.api.updateVolume(orig.id, patch, { silentUndo: true, sourceView: '3d' });
        return;
      }

      // 2. Pad / Slab / Canopy Isolated Editing (Vertex, Edge stretch, Elevation, Rotate)
      if (d.isoKind === 'terrain' || d.isoKind === 'slab' || d.isoKind === 'canopy') {
        const upd = d.isoKind === 'terrain' ? this.api.updateTerrainMod : (d.isoKind === 'slab' ? this.api.updateSlab : this.api.updateCanopy);
        const orig = d.origItem;
        if (d.handle === 'elev') {
          const curZ = this._raycastVertPlane(e, d.anchorThree);
          if (curZ === null || d.startZ === null) return;
          const dz = curZ - d.startZ;
          if (d.isoKind === 'slab') {
            upd(orig.id, { zTop: Math.round((orig.zTop + dz) * 100) / 100 }, { silentUndo: true, sourceView: '3d' });
          } else if (d.isoKind === 'canopy') {
            upd(orig.id, { autoHeight: false, zEave: Math.round((d.origZEave + dz) * 100) / 100 }, { silentUndo: true, sourceView: '3d' });
          } else {
            const p = orig.mode === 'offset'
              ? { deltaZ: Math.round(((orig.deltaZ || 0) + dz) * 100) / 100 }
              : { targetZ: Math.round((orig.targetZ + dz) * 100) / 100 };
            upd(orig.id, p, { silentUndo: true, sourceView: '3d' });
          }
          return;
        }
        const wp = this._raycastHorizPlane(e, d.planeZ);
        if (!wp || !d.startW) return;
        if (d.handle === 'rot') {
          const curAng = Math.atan2(wp.y - d.origOBB.cy, wp.x - d.origOBB.cx);
          let dRot = curAng - d.startAng;
          if (e.shiftKey) dRot = Math.round(dRot / (Math.PI / 12)) * (Math.PI / 12);
          const cR = Math.cos(dRot), sR = Math.sin(dRot);
          const pts = orig.pts.map(p => {
            const rx = p.x - d.origOBB.cx, ry = p.y - d.origOBB.cy;
            return { x: Math.round((d.origOBB.cx + rx * cR - ry * sR) * 100) / 100, y: Math.round((d.origOBB.cy + rx * sR + ry * cR) * 100) / 100 };
          });
          upd(orig.id, { pts, rotDeg: Math.round(((orig.rotDeg || 0) + (dRot * 180) / Math.PI) * 10) / 10 }, { silentUndo: true, sourceView: '3d' });
          return;
        }
        if (d.handle === 'vertex') {
          const pts = orig.pts.map((p, i) => i === d.idx ? { x: Math.round(wp.x * 100) / 100, y: Math.round(wp.y * 100) / 100 } : { x: p.x, y: p.y });
          upd(orig.id, { shape: 'poly', pts }, { silentUndo: true, sourceView: '3d' });
          return;
        }
        if (d.handle === 'edge') {
          const shift = (wp.x - d.startW.x) * d.nx + (wp.y - d.startW.y) * d.ny;
          const pts = orig.pts.map((p, i) => (i === d.aIdx || i === d.bIdx)
            ? { x: Math.round((p.x + d.nx * shift) * 100) / 100, y: Math.round((p.y + d.ny * shift) * 100) / 100 }
            : { x: p.x, y: p.y });
          upd(orig.id, { pts }, { silentUndo: true, sourceView: '3d' });
          return;
        }
      }

      // 3. Circulation (Ramp/Stair) Isolated Editing
      if (d.isoKind === 'circulation') {
        const orig = d.origCirc;
        const wp = this._raycastHorizPlane(e, d.planeZ);
        if (!wp) return;
        if (d.handle === 'rot') {
          const curAng = Math.atan2(wp.y - orig.y, wp.x - orig.x);
          let nextRot = (orig.rot || 0) + (curAng - d.startAng);
          if (e.shiftKey) nextRot = Math.round(nextRot / (Math.PI / 12)) * (Math.PI / 12);
          this.api.updateCirculation(orig.id, { rot: nextRot }, { silentUndo: true, sourceView: '3d' });
          return;
        }
        const c = Math.cos(orig.rot || 0), s = Math.sin(orig.rot || 0);
        const lx = (wp.x - orig.x) * c + (wp.y - orig.y) * s;
        const ly = -(wp.x - orig.x) * s + (wp.y - orig.y) * c;
        let newL = orig.length, newW = orig.width, cu = 0, cv = 0;
        const uW0 = -orig.length * 0.5, uE0 = orig.length * 0.5;
        const vS0 = -orig.width * 0.5, vN0 = orig.width * 0.5;
        if (d.handle === 'e') { newL = Math.max(1.2, lx - uW0); cu = uW0 + newL * 0.5; }
        else if (d.handle === 'w') { newL = Math.max(1.2, uE0 - lx); cu = uE0 - newL * 0.5; }
        else if (d.handle === 'n') { newW = Math.max(0.9, ly - vS0); cv = vS0 + newW * 0.5; }
        else if (d.handle === 's') { newW = Math.max(0.9, vN0 - ly); cv = vN0 - newW * 0.5; }
        this.api.updateCirculation(orig.id, {
          x: orig.x + cu * c - cv * s,
          y: orig.y + cu * s + cv * c,
          length: Math.round(newL * 100) / 100,
          width: Math.round(newW * 100) / 100
        }, { silentUndo: true, sourceView: '3d' });
      }
    }

    _esc(str) {
      return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }
  }

  window.GroundworkView3D = View3D;
})();
