// Step 6C.3 — Offline Three.js PBR 3D Hardware Viewer
// Load priority: local .glb (GLTFLoader) -> local .webp showcase -> procedural PBR 3D hardware.
// Full WebGL resource disposal to prevent Android WebView context exhaustion.

import * as THREE from '../../vendor/three/three.module.js';
import { GLTFLoader } from '../../vendor/three/GLTFLoader.js';
import { RoomEnvironment } from '../../vendor/three/RoomEnvironment.js';
import { escapeHtml } from './fisFormat.js';

const ASSET_BASE = './assets/trophies';
const probeCache = new Map();

async function assetExists(url) {
  if (probeCache.has(url)) return probeCache.get(url);
  let ok = false;
  try {
    const res = await fetch(url, { method: 'HEAD' });
    ok = res.ok;
  } catch {
    ok = false;
  }
  probeCache.set(url, ok);
  return ok;
}

function getCandidateBasenames(item) {
  const names = [];
  const kind = item?.kind || 'globe_overall';
  const disc = String(item?.discipline || '').toLowerCase();
  const medal = String(item?.medal || '').toLowerCase();
  const tour = String(item?.tour || '').toLowerCase();

  if (kind === 'globe_overall') {
    names.push('globe_overall');
  } else if (kind === 'globe_discipline') {
    if (disc) names.push(`globe_${disc}`);
    names.push('globe_discipline', 'globe_overall');
  } else if (kind === 'medal_owg') {
    if (medal) names.push(`medal_owg_${medal}`);
    names.push('medal_owg');
  } else if (kind === 'medal_wsc') {
    if (medal) names.push(`medal_wsc_${medal}`);
    names.push('medal_wsc');
  } else if (kind === 'medal_jwsc') {
    if (medal) names.push(`medal_jwsc_${medal}`);
    names.push('medal_jwsc');
  } else if (kind === 'trophy_wc_win') {
    names.push('trophy_wc_win');
  } else if (kind === 'trophy_coc_overall') {
    if (tour) names.push(`trophy_coc_${tour}_overall`, `trophy_coc_${tour}`);
    names.push('trophy_coc_overall', 'trophy_coc');
  } else if (kind === 'trophy_coc_discipline') {
    if (tour && disc && disc !== 'overall') names.push(`trophy_coc_${tour}_${disc}`);
    if (tour) names.push(`trophy_coc_${tour}_discipline`, `trophy_coc_${tour}`);
    names.push('trophy_coc_discipline', 'trophy_coc');
  } else if (kind === 'trophy_coc') {
    if (tour) names.push(`trophy_coc_${tour}`);
    names.push('trophy_coc');
  }
  return names;
}

function applyLockedTint(root) {
  if (!root) return;
  root.traverse((obj) => {
    if (!obj.isMesh || !obj.material) return;
    const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
    for (const m of mats) {
      if (m.isMeshPhysicalMaterial) {
        m.transmission = 0;
        m.clearcoat = 0.22;
        m.transparent = true;
        m.opacity = 0.72;
      }
      if (m.color) m.color.setHex(0x475569);
      if (m.emissive) m.emissive.setHex(0x000000);
      m.roughness = Math.max(m.roughness ?? 0.45, 0.48);
      m.metalness = Math.min(m.metalness ?? 0.5, 0.52);
      m.needsUpdate = true;
    }
  });
}

function disposeObject3D(root) {
  if (!root) return;
  root.traverse((obj) => {
    if (obj.geometry) obj.geometry.dispose();
    if (obj.material) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        for (const k of Object.keys(m)) {
          if (m[k] && m[k].isTexture) m[k].dispose();
        }
        m.dispose();
      }
    }
  });
}

function buildProceduralHardware(item) {
  const group = new THREE.Group();
  const kind = item?.kind || 'globe_overall';
  const earned = Boolean(item?.earned);
  const medalRank = String(item?.medal || 'GOLD').toUpperCase();

  const baseMat = new THREE.MeshStandardMaterial({
    color: earned ? 0x162235 : 0x263142,
    roughness: 0.35,
    metalness: 0.45,
  });

  if (kind === 'globe_overall' || kind === 'globe_discipline') {
    const isBig = kind === 'globe_overall';
    const r = isBig ? 0.62 : 0.48;

    // Granite / slate plinth
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.56, 0.24, 36), baseMat);
    base.position.y = 0.12;
    group.add(base);

    // Metallic collar & engraved plaque ring
    const collarMat = new THREE.MeshStandardMaterial({
      color: isBig ? 0xeab308 : 0xcbd5e1,
      roughness: 0.18,
      metalness: 0.92,
    });
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.40, 0.11, 36), collarMat);
    collar.position.y = 0.295;
    group.add(collar);

    // Crystal glass globe (physical PBR refraction/clearcoat feel)
    const crystalMat = new THREE.MeshPhysicalMaterial({
      color: earned ? (isBig ? 0xdbeafe : 0xe0f2fe) : 0x64748b,
      roughness: earned ? 0.06 : 0.35,
      metalness: earned ? 0.08 : 0.25,
      transmission: earned ? 0.72 : 0.0,
      thickness: 0.9,
      ior: 1.52,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      transparent: !earned,
      opacity: earned ? 1.0 : 0.62,
    });
    const sphere = new THREE.Mesh(new THREE.SphereGeometry(r, 40, 32), crystalMat);
    sphere.position.y = 0.36 + r;
    group.add(sphere);

    // Etched FIS meridian & alpine latitude rings
    const ringMat = new THREE.MeshStandardMaterial({
      color: isBig ? 0xfacc15 : 0x94a3b8,
      roughness: 0.2,
      metalness: 0.9,
    });
    const ringA = new THREE.Mesh(new THREE.TorusGeometry(r * 1.015, 0.018, 12, 48), ringMat);
    ringA.position.y = sphere.position.y;
    ringA.rotation.x = Math.PI * 0.42;
    ringA.rotation.y = Math.PI * 0.15;
    group.add(ringA);

    const ringB = new THREE.Mesh(new THREE.TorusGeometry(r * 1.015, 0.014, 12, 48), ringMat);
    ringB.position.y = sphere.position.y;
    ringB.rotation.x = -Math.PI * 0.34;
    ringB.rotation.y = -Math.PI * 0.28;
    group.add(ringB);

    // Inner core glow for earned globes
    if (earned) {
      const core = new THREE.Mesh(
        new THREE.OctahedronGeometry(r * 0.32, 1),
        new THREE.MeshStandardMaterial({
          color: isBig ? 0xfde047 : 0x38bdf8,
          emissive: isBig ? 0x854d0e : 0x0369a1,
          emissiveIntensity: 0.55,
          roughness: 0.2,
          metalness: 0.8,
        })
      );
      core.position.y = sphere.position.y;
      group.add(core);
    }
  } else if (kind === 'medal_owg' || kind === 'medal_wsc' || kind === 'medal_jwsc') {
    const palette = {
      GOLD: { hex: 0xf5c542, emissive: 0x3b2a04 },
      SILVER: { hex: 0xdbe2ea, emissive: 0x1e293b },
      BRONZE: { hex: 0xcd7f32, emissive: 0x2b1606 },
    }[medalRank] || { hex: 0xf5c542, emissive: 0x3b2a04 };

    const metalMat = new THREE.MeshStandardMaterial({
      color: earned ? palette.hex : 0x475569,
      emissive: earned ? palette.emissive : 0x000000,
      emissiveIntensity: 0.25,
      roughness: earned ? 0.18 : 0.5,
      metalness: earned ? 0.94 : 0.55,
    });

    const isJwsc = kind === 'medal_jwsc';
    const discR = isJwsc ? 0.46 : 0.52;

    const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.44, 0.14, 32), baseMat);
    stand.position.y = 0.07;
    group.add(stand);

    const ribbonColor = kind === 'medal_owg' ? 0x0072ce : (isJwsc ? 0x0d9488 : 0xdc2626);
    const ribbonMat = new THREE.MeshStandardMaterial({
      color: earned ? ribbonColor : 0x334155,
      roughness: 0.65,
      metalness: 0.1,
    });
    const ribbon = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.72, 0.035), ribbonMat);
    ribbon.position.set(0, 1.24, -0.02);
    group.add(ribbon);

    const disc = new THREE.Mesh(new THREE.CylinderGeometry(discR, discR, 0.09, 48), metalMat);
    disc.rotation.x = Math.PI / 2;
    disc.position.y = 0.74;
    group.add(disc);

    const rim = new THREE.Mesh(new THREE.TorusGeometry(discR - 0.02, 0.042, 16, 48), metalMat);
    rim.position.y = 0.74;
    group.add(rim);

    const star = new THREE.Mesh(new THREE.OctahedronGeometry(isJwsc ? 0.15 : 0.18, 0), metalMat);
    star.scale.set(1, 1, 0.35);
    star.position.set(0, 0.74, 0.045);
    group.add(star);
  } else {
    // World Cup Win / Tour-specific Continental Cup chalice
    const tour = String(item?.tour || 'EC').toUpperCase();
    const isCocDisc = kind === 'trophy_coc_discipline';
    const tourColors = {
      EC: 0x38bdf8,
      NAC: 0xf43f5e,
      FEC: 0x10b981,
      SAC: 0xf59e0b,
      ANC: 0x6366f1,
    };
    const cupColor = kind === 'trophy_wc_win' ? 0xfacc15 : (tourColors[tour] || 0x38bdf8);
    const cupMat = new THREE.MeshStandardMaterial({
      color: earned ? cupColor : 0x475569,
      roughness: earned ? 0.16 : 0.45,
      metalness: earned ? 0.92 : 0.5,
    });

    const scaleCup = isCocDisc ? 0.86 : 1.0;
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.38 * scaleCup, 0.48 * scaleCup, 0.22, 32), baseMat);
    base.position.y = 0.11;
    group.add(base);

    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.10 * scaleCup, 0.17 * scaleCup, 0.48 * scaleCup, 24), cupMat);
    stem.position.y = 0.22 + 0.24 * scaleCup;
    group.add(stem);

    const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.46 * scaleCup, 0.20 * scaleCup, 0.62 * scaleCup, 36, 1, false), cupMat);
    bowl.position.y = 0.22 + 0.74 * scaleCup;
    group.add(bowl);

    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.46 * scaleCup, 0.032, 12, 36), cupMat);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.22 + 1.05 * scaleCup;
    group.add(rim);
  }

  return group;
}

function normalizeModelToPedestal(obj, targetHeight = 1.55) {
  const wrapper = new THREE.Group();
  wrapper.add(obj);
  wrapper.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(obj);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const maxDim = Math.max(size.x, size.y, size.z, 0.001);
  const scale = targetHeight / maxDim;
  obj.scale.multiplyScalar(scale);
  obj.position.set(
    -center.x * scale,
    -box.min.y * scale + 0.06,
    -center.z * scale
  );
  return wrapper;
}

// Single persistent WebGL stage reused across Player Trophy Room & all Rival Cabinets.
// Prevents Android/mobile WebView context-loss lockouts on repeated taps.
let SHARED_STAGE = null;

export class TrophyViewer3D {
  constructor(containerEl) {
    this.containerEl = containerEl;
    this.renderer = null;
    this.scene = null;
    this.camera = null;
    this.pmrem = null;
    this.envTex = null;
    this.turntable = null;
    this.activeModel = null;
    this.pedestal = null;
    this.keyLight = null;
    this.rimLight = null;
    this.loader = new GLTFLoader();

    this.rafId = null;
    this.resizeObserver = null;
    this.disposed = false;
    this.autoSpin = true;
    this.lightTheme = 'ice'; // 'ice' | 'gold'
    this.rotY = 0.45;
    this.rotX = 0.14;
    this.zoomDist = 3.2;
    this.dragging = false;
    this.lastPtr = { x: 0, y: 0 };
    this.loadToken = 0;
    this.sourceMode = 'procedural'; // 'glb' | 'webp' | 'procedural'
    this._canvasEl = null;
    this._boundEvents = [];
  }

  _ensureWebGL() {
    if (!this.containerEl) return false;
    if (this.renderer && SHARED_STAGE?.owner === this && !SHARED_STAGE.contextLost) {
      if (this._canvasEl && this._canvasEl.parentNode !== this.containerEl) {
        this.containerEl.innerHTML = '';
        this.containerEl.appendChild(this._canvasEl);
      }
      this._resize();
      this._startLoop();
      return true;
    }

    try {
      const w = Math.max(180, this.containerEl.clientWidth || 300);
      const h = Math.max(160, this.containerEl.clientHeight || 220);

      if (!SHARED_STAGE) {
        const renderer = new THREE.WebGLRenderer({
          antialias: true,
          alpha: true,
          powerPreference: 'default',
        });
        // Cap DPR at 1.5 to keep older mobile GPUs cool and responsive
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
        renderer.setSize(w, h, false);
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.15;
        renderer.domElement.className = 'tr6c-webgl-canvas';

        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(34, w / h, 0.1, 40);
        camera.position.set(0, 1.12, this.zoomDist);
        camera.lookAt(0, 0.82, 0);

        // Bake environment map once and immediately dispose PMREM FBOs to save GPU RAM
        const pmrem = new THREE.PMREMGenerator(renderer);
        const roomEnv = new RoomEnvironment();
        const envTex = pmrem.fromScene(roomEnv, 0.04).texture;
        roomEnv.dispose?.();
        pmrem.dispose();
        scene.environment = envTex;

        const hemi = new THREE.HemisphereLight(0xdbeafe, 0x0f172a, 0.85);
        scene.add(hemi);

        const keyLight = new THREE.DirectionalLight(0xffffff, 2.2);
        keyLight.position.set(2.8, 4.2, 3.0);
        scene.add(keyLight);

        const rimLight = new THREE.DirectionalLight(0x38bdf8, 1.4);
        rimLight.position.set(-3.0, 2.4, -2.6);
        scene.add(rimLight);

        const pedestal = new THREE.Mesh(
          new THREE.CylinderGeometry(0.82, 0.90, 0.06, 48),
          new THREE.MeshStandardMaterial({
            color: 0x0f1d33,
            roughness: 0.25,
            metalness: 0.72,
          })
        );
        pedestal.position.y = -0.03;
        scene.add(pedestal);

        const turntable = new THREE.Group();
        scene.add(turntable);

        SHARED_STAGE = {
          renderer,
          scene,
          camera,
          envTex,
          pedestal,
          turntable,
          keyLight,
          rimLight,
          owner: null,
          contextLost: false,
        };

        renderer.domElement.addEventListener('webglcontextlost', (e) => {
          e.preventDefault();
          if (SHARED_STAGE) SHARED_STAGE.contextLost = true;
        });
        renderer.domElement.addEventListener('webglcontextrestored', () => {
          if (SHARED_STAGE) {
            SHARED_STAGE.contextLost = false;
            SHARED_STAGE.owner?._resize?.();
            SHARED_STAGE.owner?._startLoop?.();
          }
        });
      }

      if (SHARED_STAGE.contextLost || SHARED_STAGE.renderer.getContext?.()?.isContextLost?.()) {
        return false;
      }

      // Cleanly detach any previous viewer instance without killing the WebGL context
      if (SHARED_STAGE.owner && SHARED_STAGE.owner !== this) {
        SHARED_STAGE.owner._teardownWebGLOnly();
      }
      SHARED_STAGE.owner = this;

      this.renderer = SHARED_STAGE.renderer;
      this.scene = SHARED_STAGE.scene;
      this.camera = SHARED_STAGE.camera;
      this.envTex = SHARED_STAGE.envTex;
      this.turntable = SHARED_STAGE.turntable;
      this.pedestal = SHARED_STAGE.pedestal;
      this.keyLight = SHARED_STAGE.keyLight;
      this.rimLight = SHARED_STAGE.rimLight;
      this._canvasEl = SHARED_STAGE.renderer.domElement;

      this.setLightTheme(this.lightTheme);

      if (this._canvasEl.parentNode !== this.containerEl) {
        this.containerEl.innerHTML = '';
        this.containerEl.appendChild(this._canvasEl);
      }

      if (this._boundEvents.length === 0) {
        this._bindPointerControls(this._canvasEl);
      }

      if (typeof ResizeObserver !== 'undefined' && !this.resizeObserver) {
        this.resizeObserver = new ResizeObserver(() => this._resize());
        this.resizeObserver.observe(this.containerEl);
      }

      this._resize();
      this._startLoop();
      return true;
    } catch (err) {
      console.warn('TrophyViewer3D WebGL unavailable:', err);
      return false;
    }
  }

  _bindPointerControls(el) {
    const onDown = (e) => {
      this.dragging = true;
      this.lastPtr = { x: e.clientX, y: e.clientY };
      el.setPointerCapture?.(e.pointerId);
    };
    const onMove = (e) => {
      if (!this.dragging) return;
      const dx = e.clientX - this.lastPtr.x;
      const dy = e.clientY - this.lastPtr.y;
      this.lastPtr = { x: e.clientX, y: e.clientY };
      this.rotY += dx * 0.011;
      this.rotX = Math.max(-0.42, Math.min(0.55, this.rotX + dy * 0.007));
    };
    const onUp = () => {
      this.dragging = false;
    };
    const onWheel = (e) => {
      e.preventDefault();
      this.zoomDist = Math.max(2.1, Math.min(4.8, this.zoomDist + e.deltaY * 0.0022));
    };

    const pairs = [
      ['pointerdown', onDown],
      ['pointermove', onMove],
      ['pointerup', onUp],
      ['pointercancel', onUp],
      ['wheel', onWheel, { passive: false }],
    ];
    for (const [ev, fn, opts] of pairs) {
      el.addEventListener(ev, fn, opts);
      this._boundEvents.push([el, ev, fn, opts]);
    }
  }

  _resize() {
    if (!this.renderer || !this.camera || !this.containerEl) return;
    const w = Math.max(160, this.containerEl.clientWidth || 300);
    const h = Math.max(140, this.containerEl.clientHeight || 220);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  _startLoop() {
    if (this.rafId) return;
    let prev = performance.now();
    const tick = (now) => {
      if (this.disposed) return;
      const dt = Math.min(0.05, (now - prev) / 1000);
      prev = now;

      if (this.autoSpin && !this.dragging) {
        this.rotY += dt * 0.55;
      }
      if (this.turntable) {
        this.turntable.rotation.y = this.rotY;
        this.turntable.rotation.x = this.rotX;
      }
      if (this.camera) {
        this.camera.position.set(0, 1.05 + this.rotX * 0.45, this.zoomDist);
        this.camera.lookAt(0, 0.80, 0);
      }
      if (this.renderer && this.scene && this.camera) {
        this.renderer.render(this.scene, this.camera);
      }
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  setAutoSpin(on) {
    this.autoSpin = Boolean(on);
  }

  setLightTheme(theme) {
    this.lightTheme = theme === 'gold' ? 'gold' : 'ice';
    if (this.keyLight && this.rimLight) {
      if (this.lightTheme === 'gold') {
        this.keyLight.color.setHex(0xfff1c9);
        this.rimLight.color.setHex(0xf59e0b);
      } else {
        this.keyLight.color.setHex(0xffffff);
        this.rimLight.color.setHex(0x38bdf8);
      }
    }
  }

  resetView() {
    this.rotY = 0.45;
    this.rotX = 0.14;
    this.zoomDist = 3.2;
  }

  async showItem(item, { onSourceResolved = null } = {}) {
    if (this.disposed || !this.containerEl) return;
    const token = ++this.loadToken;
    const candidates = getCandidateBasenames(item);

    // 1. Probe local .glb models first
    let glbUrl = null;
    for (const base of candidates) {
      const url = `${ASSET_BASE}/${base}.glb`;
      if (await assetExists(url)) {
        glbUrl = url;
        break;
      }
    }
    if (token !== this.loadToken || this.disposed) return;

    if (glbUrl) {
      const ok = this._ensureWebGL();
      if (ok) {
        try {
          const gltf = await this.loader.loadAsync(glbUrl);
          if (token !== this.loadToken || this.disposed) {
            disposeObject3D(gltf.scene);
            return;
          }
          if (!item?.earned) applyLockedTint(gltf.scene);
          this._swapModel(normalizeModelToPedestal(gltf.scene, 1.55));
          this.sourceMode = 'glb';
          onSourceResolved?.('glb', glbUrl);
          return;
        } catch (err) {
          console.warn('GLB load failed, falling back:', glbUrl, err);
        }
      }
    }

    // 2. Probe local .webp artwork second
    let webpUrl = null;
    for (const base of candidates) {
      const url = `${ASSET_BASE}/${base}.webp`;
      if (await assetExists(url)) {
        webpUrl = url;
        break;
      }
    }
    if (token !== this.loadToken || this.disposed) return;

    if (webpUrl) {
      this._teardownWebGLOnly();
      this.sourceMode = 'webp';
      this.containerEl.innerHTML = `
        <div class="tr6c-webp-stage ${item?.earned ? 'is-earned' : 'is-locked'}">
          <img src="${escapeHtml(webpUrl)}" alt="${escapeHtml(item?.title || 'Hardware')}" class="tr6c-webp-img" />
        </div>
      `;
      onSourceResolved?.('webp', webpUrl);
      return;
    }

    // 3. Built-in procedural Three.js PBR hardware fallback
    const ok = this._ensureWebGL();
    if (ok) {
      const meshGroup = buildProceduralHardware(item);
      this._swapModel(normalizeModelToPedestal(meshGroup, 1.48));
      this.sourceMode = 'procedural';
      onSourceResolved?.('procedural', null);
    } else {
      this.sourceMode = 'fallback2d';
      this.containerEl.innerHTML = `
        <div class="tr6c-fallback-2d">
          <div style="font-size:48px;">${item?.icon || '🏆'}</div>
          <div style="font-size:11px; opacity:0.8;">${escapeHtml(item?.title || 'Trophy')}</div>
        </div>
      `;
      onSourceResolved?.('fallback2d', null);
    }
  }

  _swapModel(newObj) {
    if (!this.turntable) return;
    if (this.activeModel) {
      this.turntable.remove(this.activeModel);
      disposeObject3D(this.activeModel);
      this.activeModel = null;
    }
    this.activeModel = newObj;
    this.turntable.add(newObj);
    this.resetView();
  }

  _teardownWebGLOnly() {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }
    for (const [el, ev, fn, opts] of this._boundEvents) {
      el.removeEventListener(ev, fn, opts);
    }
    this._boundEvents = [];

    if (this.activeModel) {
      this.turntable?.remove(this.activeModel);
      disposeObject3D(this.activeModel);
      this.activeModel = null;
    }

    // Pause and detach the shared canvas without destroying the WebGL context
    if (SHARED_STAGE && SHARED_STAGE.owner === this) {
      if (this._canvasEl && this._canvasEl.parentNode === this.containerEl) {
        this._canvasEl.remove();
      }
      SHARED_STAGE.owner = null;
    }

    this.renderer = null;
    this.scene = null;
    this.camera = null;
    this.turntable = null;
    this.pedestal = null;
    this.keyLight = null;
    this.rimLight = null;
    this._canvasEl = null;
  }

  dispose() {
    this.disposed = true;
    this.loadToken++;
    this._teardownWebGLOnly();
  }
}
