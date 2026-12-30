/**
 * alpine-sim — Stride 2: Headless Termux 3D CAD Trophy & Medal Foundry
 * Compiles 26 spec-compliant binary .glb PBR hardware models into www/assets/trophies/
 * using vendored Three.js geometry builders + pure-JS PNG/glTF-2.0 packer (node:zlib).
 * Zero external npm dependencies.
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import * as THREE from '../www/vendor/three/three.module.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.resolve(__dirname, '..', 'www', 'assets', 'trophies');

// ─────────────────────────────────────────────────────────────────────────────
// 1. Minimal Pure-JS PNG Encoder (RGBA 8-bit, zero deps)
// ─────────────────────────────────────────────────────────────────────────────

const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function encodePngRgba(width, height, rgba) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter None
    Buffer.from(rgba.buffer, rgba.byteOffset + y * stride, stride).copy(raw, y * (stride + 1) + 1);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', idat), pngChunk('IEND', Buffer.alloc(0))]);
}

function hexToRgb(hex) {
  return [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
}

function hash2d(x, y, seed = 1337) {
  let h = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

// 5x7 crisp bitmap font for engraved trophy plaques
const FONT_5X7 = {
  ' ': ['00000','00000','00000','00000','00000','00000','00000'],
  'A': ['01110','10001','10001','11111','10001','10001','10001'],
  'B': ['11110','10001','10001','11110','10001','10001','11110'],
  'C': ['01110','10001','10000','10000','10000','10001','01110'],
  'D': ['11100','10010','10001','10001','10001','10010','11100'],
  'E': ['11111','10000','10000','11110','10000','10000','11111'],
  'F': ['11111','10000','10000','11110','10000','10000','10000'],
  'G': ['01110','10001','10000','10111','10001','10001','01110'],
  'H': ['10001','10001','10001','11111','10001','10001','10001'],
  'I': ['01110','00100','00100','00100','00100','00100','01110'],
  'J': ['00111','00010','00010','00010','10010','10010','01100'],
  'K': ['10001','10010','10100','11000','10100','10010','10001'],
  'L': ['10000','10000','10000','10000','10000','10000','11111'],
  'M': ['10001','11011','10101','10101','10001','10001','10001'],
  'N': ['10001','11001','10101','10011','10001','10001','10001'],
  'O': ['01110','10001','10001','10001','10001','10001','01110'],
  'P': ['11110','10001','10001','11110','10000','10000','10000'],
  'R': ['11110','10001','10001','11110','10100','10010','10001'],
  'S': ['01111','10000','10000','01110','00001','00001','11110'],
  'T': ['11111','00100','00100','00100','00100','00100','00100'],
  'U': ['10001','10001','10001','10001','10001','10001','01110'],
  'V': ['10001','10001','10001','10001','10001','01010','00100'],
  'W': ['10001','10001','10001','10101','10101','11011','10001'],
  'Z': ['11111','00001','00010','00100','01000','10000','11111'],
  '/': ['00001','00010','00010','00100','01000','01000','10000'],
  '-': ['00000','00000','00000','11111','00000','00000','00000'],
  '.': ['00000','00000','00000','00000','00000','01100','01100'],
};

function drawText(rgba, w, h, text, cx, cy, scale, rgb) {
  const s = String(text || '').toUpperCase();
  const charW = 5 * scale;
  const gap = scale;
  const totalW = s.length * charW + Math.max(0, s.length - 1) * gap;
  let ox = Math.round(cx - totalW / 2);
  const oy = Math.round(cy - (7 * scale) / 2);
  for (const ch of s) {
    const glyph = FONT_5X7[ch] || FONT_5X7[' '];
    for (let gy = 0; gy < 7; gy++) {
      for (let gx = 0; gx < 5; gx++) {
        if (glyph[gy][gx] !== '1') continue;
        for (let sy = 0; sy < scale; sy++) {
          for (let sx = 0; sx < scale; sx++) {
            const px = ox + gx * scale + sx;
            const py = oy + gy * scale + sy;
            if (px < 0 || py < 0 || px >= w || py >= h) continue;
            const idx = (py * w + px) * 4;
            rgba[idx] = rgb[0];
            rgba[idx + 1] = rgb[1];
            rgba[idx + 2] = rgb[2];
            rgba[idx + 3] = 255;
          }
        }
      }
    }
    ox += charW + gap;
  }
}

// Procedural PNG textures
function makeGranitePng(baseHex = 0x111722, fleckHex = 0x3b485e, size = 128, seed = 7) {
  const rgba = new Uint8Array(size * size * 4);
  const br = hexToRgb(baseHex);
  const fr = hexToRgb(fleckHex);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const n1 = hash2d(x, y, seed);
      const n2 = hash2d(x >> 1, y >> 1, seed + 19);
      const mix = n1 > 0.86 ? 0.85 : (n2 > 0.68 ? 0.30 : n1 * 0.14);
      const idx = (y * size + x) * 4;
      rgba[idx] = Math.min(255, Math.round(br[0] * (1 - mix) + fr[0] * mix));
      rgba[idx + 1] = Math.min(255, Math.round(br[1] * (1 - mix) + fr[1] * mix));
      rgba[idx + 2] = Math.min(255, Math.round(br[2] * (1 - mix) + fr[2] * mix));
      rgba[idx + 3] = 255;
    }
  }
  return encodePngRgba(size, size, rgba);
}

function makePlaquePng(topLine, bottomLine, bgHex = 0xd4a63a, textHex = 0x1c1406, borderHex = 0x5f420a) {
  const w = 256;
  const h = 96;
  const rgba = new Uint8Array(w * h * 4);
  const bg = hexToRgb(bgHex);
  const tx = hexToRgb(textHex);
  const bd = hexToRgb(borderHex);
  for (let y = 0; y < h; y++) {
    const brush = (hash2d(0, y, 91) - 0.5) * 14;
    const vGrad = (1 - Math.abs((y / h) - 0.45) * 0.25);
    for (let x = 0; x < w; x++) {
      const isBorder = x < 6 || x >= w - 6 || y < 6 || y >= h - 6;
      const isInnerLine = (x === 10 || x === w - 11 || y === 10 || y === h - 11) && x >= 10 && x <= w - 11 && y >= 10 && y <= h - 11;
      const micro = (hash2d(x, y, 41) - 0.5) * 6;
      const idx = (y * w + x) * 4;
      if (isBorder || isInnerLine) {
        rgba[idx] = Math.max(0, Math.min(255, Math.round(bd[0] + micro)));
        rgba[idx + 1] = Math.max(0, Math.min(255, Math.round(bd[1] + micro)));
        rgba[idx + 2] = Math.max(0, Math.min(255, Math.round(bd[2] + micro)));
      } else {
        rgba[idx] = Math.max(0, Math.min(255, Math.round(bg[0] * vGrad + brush + micro)));
        rgba[idx + 1] = Math.max(0, Math.min(255, Math.round(bg[1] * vGrad + brush + micro)));
        rgba[idx + 2] = Math.max(0, Math.min(255, Math.round(bg[2] * vGrad + brush + micro)));
      }
      rgba[idx + 3] = 255;
    }
  }
  // Corner rivets
  for (const [rx, ry] of [[18, 18], [w - 19, 18], [18, h - 19], [w - 19, h - 19]]) {
    for (let dy = -3; dy <= 3; dy++) {
      for (let dx = -3; dx <= 3; dx++) {
        if (dx * dx + dy * dy <= 9) {
          const idx = ((ry + dy) * w + (rx + dx)) * 4;
          rgba[idx] = bd[0];
          rgba[idx + 1] = bd[1];
          rgba[idx + 2] = bd[2];
        }
      }
    }
  }
  if (bottomLine) {
    drawText(rgba, w, h, topLine, w / 2, 34, 4, tx);
    drawText(rgba, w, h, bottomLine, w / 2, 66, 3, bd);
  } else {
    drawText(rgba, w, h, topLine, w / 2, h / 2, 5, tx);
  }
  return encodePngRgba(w, h, rgba);
}

function makeRibbonPng(primaryHex, stripeHex, edgeHex, diagonal = false) {
  const w = 128;
  const h = 128;
  const rgba = new Uint8Array(w * h * 4);
  const c1 = hexToRgb(primaryHex);
  const c2 = hexToRgb(stripeHex);
  const c3 = hexToRgb(edgeHex);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const weave = ((x + y) & 1 ? 6 : -6) + ((y % 4 === 0) ? -5 : 4);
      let col = c1;
      if (diagonal) {
        const d = (x + y * 0.7) % 64;
        if (x < 10 || x >= w - 10) col = c3;
        else if (d < 12) col = c2;
        else if (d >= 12 && d < 18) col = c3;
      } else {
        const nx = x / w;
        if (nx < 0.08 || nx > 0.92) col = c3;
        else if ((nx > 0.16 && nx < 0.24) || (nx > 0.76 && nx < 0.84)) col = c2;
        else if (nx > 0.45 && nx < 0.55) col = c2;
      }
      const idx = (y * w + x) * 4;
      rgba[idx] = Math.max(0, Math.min(255, col[0] + weave));
      rgba[idx + 1] = Math.max(0, Math.min(255, col[1] + weave));
      rgba[idx + 2] = Math.max(0, Math.min(255, col[2] + weave));
      rgba[idx + 3] = 255;
    }
  }
  return encodePngRgba(w, h, rgba);
}

// Procedural etched world-continents frosted crystal alpha texture for FIS Crystal Globes
function makeEtchedGlobePng(tintHex = 0xeaf4ff) {
  const w = 256;
  const h = 128;
  const rgba = new Uint8Array(w * h * 4);
  const rgb = hexToRgb(tintHex);
  // Stylized world landmass ellipses (lon 0..1, lat 0..1)
  const blobs = [
    [0.21, 0.28, 0.10, 0.14], // North America
    [0.29, 0.62, 0.055, 0.15], // South America
    [0.52, 0.26, 0.075, 0.09], // Europe / Alps
    [0.53, 0.52, 0.075, 0.16], // Africa
    [0.69, 0.29, 0.14, 0.13], // Asia
    [0.83, 0.68, 0.06, 0.07], // Australia
  ];
  for (let y = 0; y < h; y++) {
    const v = y / h;
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const latGrid = (y % 16 === 0) || (y % 16 === 1 && y === 64);
      const lonGrid = (x % 24 === 0);
      let inLand = false;
      for (const [bu, bv, rx, ry] of blobs) {
        const dx = (u - bu) / rx;
        const dy = (v - bv) / ry;
        const jitter = (Math.sin(u * 29 + v * 17) + Math.cos(u * 13 - v * 23)) * 0.12;
        if (dx * dx + dy * dy + jitter < 0.85) {
          inLand = true;
          break;
        }
      }
      const alpha = inLand ? 150 : ((latGrid || lonGrid) ? 88 : 12);
      const idx = (y * w + x) * 4;
      rgba[idx] = rgb[0];
      rgba[idx + 1] = rgb[1];
      rgba[idx + 2] = rgb[2];
      rgba[idx + 3] = alpha;
    }
  }
  return encodePngRgba(w, h, rgba);
}

// ─────────────────────────────────────────────────────────────────────────────
// 2. Pure-JS glTF 2.0 Binary (.glb) Serializer
// ─────────────────────────────────────────────────────────────────────────────

function createTexDesc(pngBytes, clamp = false) {
  return { pngBytes, clamp };
}

function attachTex(material, texDesc) {
  material.userData.__baseColorTex = texDesc;
  return material;
}

function exportGroupToGlb(rootGroup) {
  rootGroup.updateMatrixWorld(true);

  const chunks = [];
  let byteOffset = 0;
  const bufferViews = [];
  const accessors = [];
  const images = [];
  const samplers = [];
  const textures = [];
  const materials = [];
  const meshes = [];
  const nodes = [];
  const extensionsUsed = new Set();

  const matMap = new Map();
  const texMap = new Map();
  const samplerMap = new Map();
  const geomMap = new Map();

  function appendAligned(rawBuf, target = undefined) {
    const pad = (4 - (byteOffset % 4)) % 4;
    if (pad > 0) {
      chunks.push(Buffer.alloc(pad));
      byteOffset += pad;
    }
    const offset = byteOffset;
    chunks.push(rawBuf);
    byteOffset += rawBuf.length;
    const bv = { buffer: 0, byteOffset: offset, byteLength: rawBuf.length };
    if (target !== undefined) bv.target = target;
    bufferViews.push(bv);
    return bufferViews.length - 1;
  }

  function registerTex(texDesc) {
    if (texMap.has(texDesc)) return texMap.get(texDesc);
    const imgBv = appendAligned(texDesc.pngBytes);
    const imgIdx = images.length;
    images.push({ bufferView: imgBv, mimeType: 'image/png' });

    const wrap = texDesc.clamp ? 33071 : 10497;
    let sampIdx;
    if (samplerMap.has(wrap)) {
      sampIdx = samplerMap.get(wrap);
    } else {
      sampIdx = samplers.length;
      samplers.push({ magFilter: 9729, minFilter: 9987, wrapS: wrap, wrapT: wrap });
      samplerMap.set(wrap, sampIdx);
    }

    const tIdx = textures.length;
    textures.push({ sampler: sampIdx, source: imgIdx });
    texMap.set(texDesc, tIdx);
    return tIdx;
  }

  function registerMat(mat) {
    if (matMap.has(mat)) return matMap.get(mat);
    const c = mat.color || new THREE.Color(0xffffff);
    const isTransmissive = Boolean(mat.isMeshPhysicalMaterial && (mat.transmission || 0) > 0.01);
    const alpha = isTransmissive ? 1.0 : (mat.transparent ? Math.max(0, Math.min(1, mat.opacity ?? 1)) : 1.0);
    const pbr = {
      baseColorFactor: [
        +c.r.toFixed(4),
        +c.g.toFixed(4),
        +c.b.toFixed(4),
        +alpha.toFixed(4),
      ],
      metallicFactor: +(mat.metalness ?? 0.0).toFixed(4),
      roughnessFactor: +(mat.roughness ?? 0.5).toFixed(4),
    };
    const texDesc = mat.userData?.__baseColorTex;
    if (texDesc) {
      pbr.baseColorTexture = { index: registerTex(texDesc) };
    }

    const gltfMat = { pbrMetallicRoughness: pbr };
    if (mat.emissive && (mat.emissiveIntensity ?? 0) > 0) {
      const ei = Math.min(1.0, mat.emissiveIntensity);
      const er = +(mat.emissive.r * ei).toFixed(4);
      const eg = +(mat.emissive.g * ei).toFixed(4);
      const eb = +(mat.emissive.b * ei).toFixed(4);
      if (er > 0 || eg > 0 || eb > 0) gltfMat.emissiveFactor = [er, eg, eb];
    }
    if (mat.side === THREE.DoubleSide) gltfMat.doubleSided = true;
    if (!isTransmissive && (mat.transparent || alpha < 0.999)) {
      gltfMat.alphaMode = 'BLEND';
    }

    const ext = {};
    if (isTransmissive) {
      extensionsUsed.add('KHR_materials_transmission');
      ext.KHR_materials_transmission = { transmissionFactor: +Math.min(1, mat.transmission).toFixed(4) };
      if ((mat.thickness || 0) > 0) {
        extensionsUsed.add('KHR_materials_volume');
        ext.KHR_materials_volume = { thicknessFactor: +mat.thickness.toFixed(4) };
      }
      if (mat.ior && Math.abs(mat.ior - 1.5) > 0.005) {
        extensionsUsed.add('KHR_materials_ior');
        ext.KHR_materials_ior = { ior: +mat.ior.toFixed(4) };
      }
    }
    if (mat.isMeshPhysicalMaterial && (mat.clearcoat || 0) > 0.01) {
      extensionsUsed.add('KHR_materials_clearcoat');
      ext.KHR_materials_clearcoat = {
        clearcoatFactor: +mat.clearcoat.toFixed(4),
        clearcoatRoughnessFactor: +(mat.clearcoatRoughness ?? 0.04).toFixed(4),
      };
    }
    if (Object.keys(ext).length > 0) gltfMat.extensions = ext;

    const idx = materials.length;
    materials.push(gltfMat);
    matMap.set(mat, idx);
    return idx;
  }

  function registerGeom(geom, needsUv) {
    const key = `${geom.uuid}:${needsUv ? 1 : 0}`;
    if (geomMap.has(key)) return geomMap.get(key);
    if (!geom.attributes.normal) geom.computeVertexNormals();

    const posAttr = geom.attributes.position;
    const normAttr = geom.attributes.normal;
    const uvAttr = needsUv ? geom.attributes.uv : null;
    const count = posAttr.count;

    const posArr = new Float32Array(count * 3);
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < count; i++) {
      const x = posAttr.getX(i);
      const y = posAttr.getY(i);
      const z = posAttr.getZ(i);
      posArr[i * 3] = x;
      posArr[i * 3 + 1] = y;
      posArr[i * 3 + 2] = z;
      if (x < min[0]) min[0] = x;
      if (y < min[1]) min[1] = y;
      if (z < min[2]) min[2] = z;
      if (x > max[0]) max[0] = x;
      if (y > max[1]) max[1] = y;
      if (z > max[2]) max[2] = z;
    }
    const posBv = appendAligned(Buffer.from(posArr.buffer), 34962);
    const posAcc = accessors.length;
    accessors.push({ bufferView: posBv, componentType: 5126, count, type: 'VEC3', min, max });

    const normArr = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      normArr[i * 3] = normAttr.getX(i);
      normArr[i * 3 + 1] = normAttr.getY(i);
      normArr[i * 3 + 2] = normAttr.getZ(i);
    }
    const normBv = appendAligned(Buffer.from(normArr.buffer), 34962);
    const normAcc = accessors.length;
    accessors.push({ bufferView: normBv, componentType: 5126, count, type: 'VEC3' });

    const attributes = { POSITION: posAcc, NORMAL: normAcc };
    if (uvAttr) {
      const uvArr = new Float32Array(count * 2);
      for (let i = 0; i < count; i++) {
        uvArr[i * 2] = uvAttr.getX(i);
        uvArr[i * 2 + 1] = 1.0 - uvAttr.getY(i); // glTF top-left origin
      }
      const uvBv = appendAligned(Buffer.from(uvArr.buffer), 34962);
      const uvAcc = accessors.length;
      accessors.push({ bufferView: uvBv, componentType: 5126, count, type: 'VEC2' });
      attributes.TEXCOORD_0 = uvAcc;
    }

    let indicesAcc = undefined;
    let triCount = Math.floor(count / 3);
    if (geom.index) {
      const idxSrc = geom.index;
      const use32 = count > 65535;
      const idxArr = use32 ? new Uint32Array(idxSrc.count) : new Uint16Array(idxSrc.count);
      for (let i = 0; i < idxSrc.count; i++) idxArr[i] = idxSrc.getX(i);
      const idxBv = appendAligned(Buffer.from(idxArr.buffer), 34963);
      indicesAcc = accessors.length;
      accessors.push({
        bufferView: idxBv,
        componentType: use32 ? 5125 : 5123,
        count: idxSrc.count,
        type: 'SCALAR',
      });
      triCount = Math.floor(idxSrc.count / 3);
    }

    const res = { attributes, indicesAcc, triCount };
    geomMap.set(key, res);
    return res;
  }

  let totalTris = 0;
  function visit(obj) {
    const node = {};
    if (obj.name) node.name = obj.name;
    const p = obj.position;
    const q = obj.quaternion;
    const s = obj.scale;
    if (p.x !== 0 || p.y !== 0 || p.z !== 0) node.translation = [+p.x.toFixed(5), +p.y.toFixed(5), +p.z.toFixed(5)];
    if (q.x !== 0 || q.y !== 0 || q.z !== 0 || Math.abs(q.w - 1) > 1e-6) {
      node.rotation = [+q.x.toFixed(5), +q.y.toFixed(5), +q.z.toFixed(5), +q.w.toFixed(5)];
    }
    if (s.x !== 1 || s.y !== 1 || s.z !== 1) node.scale = [+s.x.toFixed(5), +s.y.toFixed(5), +s.z.toFixed(5)];

    if (obj.isMesh && obj.geometry && obj.material) {
      const mIdx = registerMat(obj.material);
      const needsUv = Boolean(obj.material.userData?.__baseColorTex);
      const g = registerGeom(obj.geometry, needsUv);
      const prim = { attributes: g.attributes, material: mIdx };
      if (g.indicesAcc !== undefined) prim.indices = g.indicesAcc;
      const meshIdx = meshes.length;
      meshes.push({ primitives: [prim] });
      node.mesh = meshIdx;
      totalTris += g.triCount;
    }

    if (obj.children && obj.children.length > 0) {
      const childIds = [];
      for (const ch of obj.children) childIds.push(visit(ch));
      if (childIds.length > 0) node.children = childIds;
    }

    const idx = nodes.length;
    nodes.push(node);
    return idx;
  }

  const rootIdx = visit(rootGroup);

  // Pad BIN chunk to 4 bytes
  const binPad = (4 - (byteOffset % 4)) % 4;
  if (binPad > 0) {
    chunks.push(Buffer.alloc(binPad));
    byteOffset += binPad;
  }
  const binBuf = Buffer.concat(chunks);

  const gltf = {
    asset: { version: '2.0', generator: 'alpine-sim-cad-foundry' },
    scene: 0,
    scenes: [{ nodes: [rootIdx] }],
    nodes,
    meshes,
    materials,
    accessors,
    bufferViews,
    buffers: [{ byteLength: binBuf.length }],
  };
  if (images.length) gltf.images = images;
  if (samplers.length) gltf.samplers = samplers;
  if (textures.length) gltf.textures = textures;
  if (extensionsUsed.size) gltf.extensionsUsed = [...extensionsUsed];

  let jsonBuf = Buffer.from(JSON.stringify(gltf), 'utf8');
  const jsonPad = (4 - (jsonBuf.length % 4)) % 4;
  if (jsonPad > 0) jsonBuf = Buffer.concat([jsonBuf, Buffer.alloc(jsonPad, 0x20)]);

  const totalLen = 12 + 8 + jsonBuf.length + 8 + binBuf.length;
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0); // 'glTF'
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(totalLen, 8);

  const jsonHead = Buffer.alloc(8);
  jsonHead.writeUInt32LE(jsonBuf.length, 0);
  jsonHead.writeUInt32LE(0x4e4f534a, 4); // 'JSON'

  const binHead = Buffer.alloc(8);
  binHead.writeUInt32LE(binBuf.length, 0);
  binHead.writeUInt32LE(0x004e4942, 4); // 'BIN\0'

  return { glb: Buffer.concat([header, jsonHead, jsonBuf, binHead, binBuf]), tris: totalTris };
}

// ─────────────────────────────────────────────────────────────────────────────
// 3. Shared CAD Primitives & Material Presets
// ─────────────────────────────────────────────────────────────────────────────

const GRANITE_DARK = createTexDesc(makeGranitePng(0x101722, 0x3b495f, 128, 11));
const GRANITE_BASALT = createTexDesc(makeGranitePng(0x1c1714, 0x57483d, 128, 29));
const GLOBE_MAP_TEX = createTexDesc(makeEtchedGlobePng(0xebf5ff));
const RIBBON_OWG_TEX = createTexDesc(makeRibbonPng(0x0d3b66, 0x60a5fa, 0xe0f2fe, true), true);
const RIBBON_WSC_TEX = createTexDesc(makeRibbonPng(0x991b1b, 0xf8fafc, 0x0f172a, false), true);
const RIBBON_JWSC_TEX = createTexDesc(makeRibbonPng(0x0f766e, 0xe2e8f0, 0x1e293b, true), true);

function stdMat(color, metalness = 0.9, roughness = 0.2, extra = {}) {
  return new THREE.MeshStandardMaterial({ color, metalness, roughness, ...extra });
}

function physCrystal(color = 0xeaf4ff, transmission = 0.78, ior = 1.54, thickness = 1.0) {
  return new THREE.MeshPhysicalMaterial({
    color,
    metalness: 0.04,
    roughness: 0.04,
    transmission,
    thickness,
    ior,
    clearcoat: 1.0,
    clearcoatRoughness: 0.03,
  });
}

function graniteMat(tex = GRANITE_DARK, tint = 0xffffff) {
  return attachTex(stdMat(tint, 0.28, 0.42), tex);
}

function addBeveledPlaque(parent, topText, subText, y, z, tiltX, w, h, bgHex, txtHex, borderHex, frameHex) {
  const frame = new THREE.Mesh(
    new THREE.BoxGeometry(w + 0.035, h + 0.032, 0.022),
    stdMat(frameHex, 0.92, 0.22)
  );
  frame.position.set(0, y, z);
  frame.rotation.x = tiltX;
  parent.add(frame);

  const faceTex = createTexDesc(makePlaquePng(topText, subText, bgHex, txtHex, borderHex), true);
  const face = new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    attachTex(stdMat(0xffffff, 0.65, 0.28), faceTex)
  );
  face.position.set(0, 0, 0.013);
  frame.add(face);
}

function makeMedalPalette(rank) {
  if (rank === 'SILVER') {
    return { main: 0xdbe2ea, brushed: 0xc2ccd6, dark: 0x64748b, rim: 0xf1f5f9, emissive: 0x0f172a, plaqueBg: 0xcfd8e3, plaqueTxt: 0x1e293b, plaqueBd: 0x475569 };
  }
  if (rank === 'BRONZE') {
    return { main: 0xcd7f32, brushed: 0xb16a29, dark: 0x5c3210, rim: 0xe39e54, emissive: 0x1f0d03, plaqueBg: 0xc77d36, plaqueTxt: 0x261204, plaqueBd: 0x5c3210 };
  }
  return { main: 0xf5c542, brushed: 0xdcae30, dark: 0x6b4b08, rim: 0xffe07d, emissive: 0x291a02, plaqueBg: 0xe7b93c, plaqueTxt: 0x241602, plaqueBd: 0x6b4b08 };
}

function buildDrapedRibbon(texDesc, topY, attachZ = -0.025, width = 0.28, height = 0.72) {
  const grp = new THREE.Group();
  const mat = attachTex(stdMat(0xffffff, 0.06, 0.72, { side: THREE.DoubleSide }), texDesc);

  // Two angled V-neck ribbon straps meeting behind the top bail
  for (const dir of [-1, 1]) {
    const shape = new THREE.Shape();
    shape.moveTo(-width * 0.44, 0);
    shape.lineTo(width * 0.44, 0);
    shape.lineTo(width * 0.56, height);
    shape.lineTo(-width * 0.36, height);
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.018, bevelEnabled: false });
    // Normalize UVs smoothly across strap
    const pos = geo.attributes.position;
    const uv = geo.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      uv.setXY(i, (pos.getX(i) + width * 0.56) / (width * 1.12), pos.getY(i) / height);
    }
    const strap = new THREE.Mesh(geo, mat);
    strap.position.set(dir * 0.01, topY, attachZ + (dir === 1 ? 0.008 : -0.008));
    strap.rotation.z = dir * -0.17;
    strap.rotation.y = dir * 0.09;
    grp.add(strap);
  }
  return grp;
}

// ─────────────────────────────────────────────────────────────────────────────
// 4. CAD Builders
// ─────────────────────────────────────────────────────────────────────────────

// 4A. FIS World Cup Crystal Globes (Big Overall + 5 Discipline Variants)
function buildCrystalGlobe({ isBig, discCode, plaqueTop, plaqueSub, coreHex, accentHex, ringHex }) {
  const g = new THREE.Group();
  const r = isBig ? 0.54 : 0.42;
  const plinthScale = isBig ? 1.0 : 0.84;

  // Stepped dark alpine granite plinth (LatheGeometry ascending y)
  const plinthPts = [
    new THREE.Vector2(0.005, 0),
    new THREE.Vector2(0.54 * plinthScale, 0),
    new THREE.Vector2(0.54 * plinthScale, 0.06),
    new THREE.Vector2(0.49 * plinthScale, 0.09),
    new THREE.Vector2(0.47 * plinthScale, 0.22),
    new THREE.Vector2(0.43 * plinthScale, 0.26),
    new THREE.Vector2(0.005, 0.26),
  ];
  g.add(new THREE.Mesh(new THREE.LatheGeometry(plinthPts, 48), graniteMat(GRANITE_DARK)));

  // Lower metallic molding ring on plinth
  const trim = new THREE.Mesh(
    new THREE.TorusGeometry(0.48 * plinthScale, 0.018, 12, 48),
    stdMat(ringHex, 0.94, 0.16)
  );
  trim.rotation.x = Math.PI / 2;
  trim.position.y = 0.088;
  g.add(trim);

  // Sculpted fluted JOSKA-style pedestal stem
  const stemH = isBig ? 0.26 : 0.30;
  const stemPts = [
    new THREE.Vector2(0.005, 0.26),
    new THREE.Vector2(0.36 * plinthScale, 0.26),
    new THREE.Vector2(0.28 * plinthScale, 0.30),
    new THREE.Vector2(0.19 * plinthScale, 0.26 + stemH * 0.45),
    new THREE.Vector2(0.26 * plinthScale, 0.26 + stemH * 0.82),
    new THREE.Vector2(0.33 * plinthScale, 0.26 + stemH),
    new THREE.Vector2(0.005, 0.26 + stemH),
  ];
  g.add(new THREE.Mesh(new THREE.LatheGeometry(stemPts, 40), stdMat(ringHex, 0.94, 0.18)));

  // Engraved metallic collar cradling the crystal sphere
  const collarY = 0.26 + stemH;
  const collar = new THREE.Mesh(
    new THREE.TorusGeometry(0.30 * plinthScale, 0.028, 16, 44),
    stdMat(accentHex, 0.95, 0.14)
  );
  collar.rotation.x = Math.PI / 2;
  collar.position.y = collarY;
  g.add(collar);

  const cy = collarY + r * 0.94;

  // Inner frosted world-continents crystal shell (visible through refractive outer sphere!)
  const innerGlobe = new THREE.Mesh(
    new THREE.SphereGeometry(r * 0.90, 40, 28),
    attachTex(
      stdMat(0xffffff, 0.12, 0.35, { transparent: true, opacity: 0.72, side: THREE.FrontSide }),
      GLOBE_MAP_TEX
    )
  );
  innerGlobe.position.y = cy;
  innerGlobe.rotation.y = -0.35;
  g.add(innerGlobe);

  // Inner faceted discipline/champion crystal star core
  const core = new THREE.Mesh(
    new THREE.OctahedronGeometry(r * 0.24, 1),
    stdMat(coreHex, 0.82, 0.16, { emissive: coreHex, emissiveIntensity: 0.45 })
  );
  core.position.y = cy;
  core.rotation.set(0.3, 0.5, 0.2);
  g.add(core);

  // Outer refractive JOSKA lead-crystal sphere
  const outerSphere = new THREE.Mesh(
    new THREE.SphereGeometry(r, 48, 36),
    physCrystal(isBig ? 0xf0f7ff : 0xe6f4ff, 0.78, 1.54, isBig ? 1.1 : 0.85)
  );
  outerSphere.position.y = cy;
  g.add(outerSphere);

  // Precision 3D metallic meridian & discipline latitude hoops
  const ringMat = stdMat(ringHex, 0.95, 0.16);
  const ringA = new THREE.Mesh(new THREE.TorusGeometry(r * 1.018, 0.014, 12, 56), ringMat);
  ringA.position.y = cy;
  ringA.rotation.set(Math.PI * 0.41, 0.24, 0.1);
  g.add(ringA);

  const ringB = new THREE.Mesh(new THREE.TorusGeometry(r * 1.018, 0.011, 12, 56), ringMat);
  ringB.position.y = cy;
  ringB.rotation.set(-Math.PI * 0.35, -0.32, 0);
  g.add(ringB);

  // Subtle third diamond-cut equatorial accent on Big Globe or SL/GS/SG/DH variation
  if (isBig || discCode === 'GS' || discCode === 'SL') {
    const eq = new THREE.Mesh(new THREE.TorusGeometry(r * 1.015, 0.009, 10, 56), stdMat(accentHex, 0.92, 0.2));
    eq.position.y = cy;
    eq.rotation.x = discCode === 'SL' ? Math.PI * 0.5 : (discCode === 'GS' ? Math.PI * 0.22 : Math.PI * 0.5);
    g.add(eq);
  }

  // Sweeping vertical cradle fins around base of globe (4 on Big, 3 on Small)
  const finCount = isBig ? 4 : 3;
  for (let i = 0; i < finCount; i++) {
    const a = (i / finCount) * Math.PI * 2 + Math.PI / finCount;
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(Math.cos(a) * 0.28 * plinthScale, 0.29, Math.sin(a) * 0.28 * plinthScale),
      new THREE.Vector3(Math.cos(a) * 0.42 * plinthScale, collarY + 0.05, Math.sin(a) * 0.42 * plinthScale),
      new THREE.Vector3(Math.cos(a) * r * 0.97, cy - r * 0.25, Math.sin(a) * r * 0.97),
    ]);
    const fin = new THREE.Mesh(new THREE.TubeGeometry(curve, 14, 0.016, 8, false), ringMat);
    g.add(fin);
  }

  // Front engraved plaque
  addBeveledPlaque(
    g,
    plaqueTop,
    plaqueSub,
    0.155,
    0.465 * plinthScale,
    -0.12,
    isBig ? 0.36 : 0.30,
    isBig ? 0.125 : 0.105,
    isBig ? 0xe7b93c : 0xd0d9e4,
    isBig ? 0x1e1402 : 0x172130,
    isBig ? 0x6b4b08 : 0x475569,
    ringHex
  );

  return g;
}

// 4B. Milano Cortina 2026 Split-Face Olympic Winter Games Medal
function buildOlympicMedal(rank) {
  const g = new THREE.Group();
  const pal = makeMedalPalette(rank);
  const mirrorMat = stdMat(pal.main, 0.97, 0.10, { emissive: pal.emissive, emissiveIntensity: 0.20 });
  const brushedMat = stdMat(pal.brushed, 0.88, 0.36, { emissive: pal.emissive, emissiveIntensity: 0.14 });
  const rimMat = stdMat(pal.rim, 0.96, 0.14);

  // Curved museum acrylic easel stand
  const standBase = new THREE.Mesh(
    new THREE.CylinderGeometry(0.35, 0.42, 0.06, 40),
    graniteMat(GRANITE_DARK)
  );
  standBase.position.y = 0.03;
  g.add(standBase);

  const standLip = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.08, 0.05), stdMat(0x1f2937, 0.5, 0.35));
  standLip.position.set(0, 0.09, 0.12);
  g.add(standLip);

  const backProp = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.46, 0.03), stdMat(0x1e293b, 0.4, 0.4));
  backProp.position.set(0, 0.28, -0.14);
  backProp.rotation.x = 0.22;
  g.add(backProp);

  // Medal assembly tilted slightly back for crisp display lighting
  const medal = new THREE.Group();
  const r = 0.49;
  medal.position.set(0, 0.62, 0.02);
  medal.rotation.x = -0.10;
  g.add(medal);

  // Outer chamfered rim ring (LatheGeometry rotated to face +Z)
  const rimPts = [
    new THREE.Vector2(r - 0.06, -0.048),
    new THREE.Vector2(r - 0.015, -0.052),
    new THREE.Vector2(r, -0.028),
    new THREE.Vector2(r, 0.028),
    new THREE.Vector2(r - 0.015, 0.052),
    new THREE.Vector2(r - 0.06, 0.048),
    new THREE.Vector2(r - 0.06, -0.048),
  ];
  const outerRing = new THREE.Mesh(new THREE.LatheGeometry(rimPts, 60), rimMat);
  outerRing.rotation.x = Math.PI / 2;
  medal.add(outerRing);

  // Split-face two halves (Milano Cortina matte brushed vs mirror contrast!)
  const leftGeo = new THREE.CylinderGeometry(r - 0.04, r - 0.04, 0.088, 32, 1, false, Math.PI, Math.PI);
  leftGeo.rotateX(Math.PI / 2);
  medal.add(new THREE.Mesh(leftGeo, brushedMat));

  const rightGeo = new THREE.CylinderGeometry(r - 0.04, r - 0.04, 0.088, 32, 1, false, 0, Math.PI);
  rightGeo.rotateX(Math.PI / 2);
  medal.add(new THREE.Mesh(rightGeo, mirrorMat));

  // Center split seam groove bar
  const seam = new THREE.Mesh(new THREE.BoxGeometry(0.016, (r - 0.05) * 2, 0.095), stdMat(pal.dark, 0.85, 0.45));
  medal.add(seam);

  // Authentic 5 Interlocking 3D Olympic Rings on FRONT (+Z)
  const ringR = 0.084;
  const tubeR = 0.0135;
  const olympicRings = [
    [-0.188, 0.042, 0.049],
    [0.0, 0.042, 0.060],
    [0.188, 0.042, 0.049],
    [-0.094, -0.042, 0.055],
    [0.094, -0.042, 0.055],
  ];
  const oRingMat = stdMat(pal.rim, 0.98, 0.09);
  for (const [rx, ry, rz] of olympicRings) {
    const oRing = new THREE.Mesh(new THREE.TorusGeometry(ringR, tubeR, 14, 36), oRingMat);
    oRing.position.set(rx, ry, rz);
    medal.add(oRing);
  }

  // Engraved Alpine Peaks emblem on BACK (-Z) so 360 spin is rewarded
  const peakShape = new THREE.Shape();
  peakShape.moveTo(-0.26, -0.10);
  peakShape.lineTo(-0.11, 0.14);
  peakShape.lineTo(-0.02, 0.02);
  peakShape.lineTo(0.08, 0.21);
  peakShape.lineTo(0.26, -0.10);
  peakShape.closePath();
  const peakMesh = new THREE.Mesh(
    new THREE.ExtrudeGeometry(peakShape, { depth: 0.022, bevelEnabled: true, bevelSize: 0.006, bevelThickness: 0.006, bevelSegments: 2 }),
    oRingMat
  );
  peakMesh.rotation.y = Math.PI;
  peakMesh.position.set(0, -0.02, -0.045);
  medal.add(peakMesh);

  // Sculpted top lug & cast oval bail loop
  const lug = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.09, 0.07), rimMat);
  lug.position.set(0, r + 0.02, 0);
  medal.add(lug);

  const bail = new THREE.Mesh(new THREE.TorusGeometry(0.072, 0.017, 12, 24), rimMat);
  bail.position.set(0, r + 0.10, 0);
  bail.scale.set(1.2, 0.9, 1.0);
  medal.add(bail);

  // Draped Milano icy-blue striped woven ribbon
  medal.add(buildDrapedRibbon(RIBBON_OWG_TEX, r + 0.09, -0.02, 0.28, 0.72));

  return g;
}

// 4C. FIS World Ski Championships (WSC) Medal
function buildWscMedal(rank) {
  const g = new THREE.Group();
  const pal = makeMedalPalette(rank);
  const metalMat = stdMat(pal.main, 0.95, 0.17, { emissive: pal.emissive, emissiveIntensity: 0.20 });
  const matteMat = stdMat(pal.brushed, 0.85, 0.38);
  const accentMat = stdMat(pal.rim, 0.97, 0.12);

  // Dark slate wedge stand
  const base = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.12, 0.42), graniteMat(GRANITE_DARK));
  base.position.y = 0.06;
  g.add(base);
  const strip = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.02, 0.425), accentMat);
  strip.position.y = 0.12;
  g.add(strip);

  const medal = new THREE.Group();
  const r = 0.48;
  medal.position.set(0, 0.61, 0.01);
  medal.rotation.x = -0.08;
  g.add(medal);

  // Thick round medal disc
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.086, 48), matteMat);
  disc.rotation.x = Math.PI / 2;
  medal.add(disc);

  // 12-tooth faceted snowflake bezel ring around circumference
  const outerRim = new THREE.Mesh(new THREE.TorusGeometry(r - 0.015, 0.036, 14, 48), metalMat);
  medal.add(outerRim);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const tab = new THREE.Mesh(new THREE.OctahedronGeometry(0.055, 0), accentMat);
    tab.position.set(Math.cos(a) * (r + 0.01), Math.sin(a) * (r + 0.01), 0);
    tab.rotation.z = a;
    tab.scale.set(0.7, 1.15, 0.7);
    medal.add(tab);
  }

  // Front raised twin-peak alpine massif + carved slalom track arcs
  const mountain = new THREE.Shape();
  mountain.moveTo(-0.30, -0.14);
  mountain.lineTo(-0.15, 0.11);
  mountain.lineTo(-0.05, -0.02);
  mountain.lineTo(0.07, 0.24);
  mountain.lineTo(0.29, -0.14);
  mountain.closePath();
  const mMesh = new THREE.Mesh(
    new THREE.ExtrudeGeometry(mountain, { depth: 0.028, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: 2 }),
    accentMat
  );
  mMesh.position.set(0, -0.01, 0.038);
  medal.add(mMesh);

  // Flanking laurel wreath arcs
  for (const dir of [-1, 1]) {
    const laurel = new THREE.Mesh(
      new THREE.TorusGeometry(r * 0.72, 0.016, 10, 24, Math.PI * 0.65),
      accentMat
    );
    laurel.position.set(0, 0, 0.048);
    laurel.rotation.z = dir === 1 ? -Math.PI * 0.32 : Math.PI * 0.68;
    medal.add(laurel);
  }

  // Small crisp WSC embossed crest bar on back
  const backRing = new THREE.Mesh(new THREE.TorusGeometry(r * 0.65, 0.018, 10, 32), accentMat);
  backRing.position.set(0, 0, -0.045);
  medal.add(backRing);
  const backStar = new THREE.Mesh(new THREE.OctahedronGeometry(0.14, 0), accentMat);
  backStar.position.set(0, 0, -0.048);
  backStar.scale.set(1, 1, 0.32);
  medal.add(backStar);

  // Bail & crimson/white/navy championship ribbon
  const bail = new THREE.Mesh(new THREE.TorusGeometry(0.068, 0.016, 12, 24), accentMat);
  bail.position.set(0, r + 0.08, 0);
  medal.add(bail);

  medal.add(buildDrapedRibbon(RIBBON_WSC_TEX, r + 0.07, -0.02, 0.27, 0.68));
  return g;
}

// 4D. FIS Junior World Ski Championships (JWSC) Hexagon Youth Medal
function buildJwscMedal(rank) {
  const g = new THREE.Group();
  const pal = makeMedalPalette(rank);
  const metalMat = stdMat(pal.main, 0.94, 0.18, { emissive: pal.emissive, emissiveIntensity: 0.18 });
  const rimMat = stdMat(pal.rim, 0.96, 0.12);

  // Compact circular puck stand
  const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.38, 0.11, 32), graniteMat(GRANITE_DARK));
  stand.position.y = 0.055;
  g.add(stand);

  const medal = new THREE.Group();
  const r = 0.44;
  medal.position.set(0, 0.56, 0.01);
  medal.rotation.x = -0.08;
  g.add(medal);

  // Rounded-hexagon beveled medallion (immediately distinct from OWG/WSC!)
  const hex = new THREE.Shape();
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
    const px = Math.cos(a) * r;
    const py = Math.sin(a) * r;
    if (i === 0) hex.moveTo(px, py);
    else hex.lineTo(px, py);
  }
  hex.closePath();
  const hexGeo = new THREE.ExtrudeGeometry(hex, {
    depth: 0.068,
    bevelEnabled: true,
    bevelSize: 0.028,
    bevelThickness: 0.018,
    bevelSegments: 3,
  });
  hexGeo.translate(0, 0, -0.034);
  medal.add(new THREE.Mesh(hexGeo, metalMat));

  // Inner concentric hex bezel
  const innerRing = new THREE.Mesh(new THREE.TorusGeometry(r * 0.68, 0.018, 12, 6), rimMat);
  innerRing.position.z = 0.052;
  innerRing.rotation.z = Math.PI / 6;
  medal.add(innerRing);

  // Rising triple-chevron Next-Gen Alpine emblem
  for (let k = 0; k < 3; k++) {
    const yOff = -0.10 + k * 0.095;
    const chev = new THREE.Shape();
    chev.moveTo(-0.16, yOff);
    chev.lineTo(0, yOff + 0.12);
    chev.lineTo(0.16, yOff);
    chev.lineTo(0.12, yOff - 0.04);
    chev.lineTo(0, yOff + 0.055);
    chev.lineTo(-0.12, yOff - 0.04);
    chev.closePath();
    const cm = new THREE.Mesh(
      new THREE.ExtrudeGeometry(chev, { depth: 0.018, bevelEnabled: false }),
      rimMat
    );
    cm.position.z = 0.05;
    medal.add(cm);
  }

  // Bail & alpine teal ribbon
  const bail = new THREE.Mesh(new THREE.TorusGeometry(0.062, 0.015, 12, 24), rimMat);
  bail.position.set(0, r + 0.06, 0);
  medal.add(bail);
  medal.add(buildDrapedRibbon(RIBBON_JWSC_TEX, r + 0.06, -0.02, 0.25, 0.65));

  return g;
}

// 4E. World Cup Race Victory Trophy (Sculpted Gold Chalice + C-Scroll Handles)
function buildWcWinTrophy() {
  const g = new THREE.Group();
  const goldMat = stdMat(0xf4c430, 0.96, 0.14);
  const brightGold = stdMat(0xffe066, 0.97, 0.10);

  // Heavy stepped obsidian plinth
  const plinthPts = [
    new THREE.Vector2(0.005, 0),
    new THREE.Vector2(0.45, 0),
    new THREE.Vector2(0.45, 0.08),
    new THREE.Vector2(0.39, 0.11),
    new THREE.Vector2(0.37, 0.27),
    new THREE.Vector2(0.33, 0.30),
    new THREE.Vector2(0.005, 0.30),
  ];
  g.add(new THREE.Mesh(new THREE.LatheGeometry(plinthPts, 44), graniteMat(GRANITE_DARK)));

  // Lathed sweeping championship chalice profile
  const cupPts = [
    new THREE.Vector2(0.005, 0.30),
    new THREE.Vector2(0.28, 0.30),
    new THREE.Vector2(0.24, 0.35),
    new THREE.Vector2(0.11, 0.44),
    new THREE.Vector2(0.10, 0.56),
    new THREE.Vector2(0.16, 0.63), // mid-knop collar
    new THREE.Vector2(0.10, 0.70),
    new THREE.Vector2(0.18, 0.78),
    new THREE.Vector2(0.32, 0.96),
    new THREE.Vector2(0.39, 1.24),
    new THREE.Vector2(0.43, 1.38),
    new THREE.Vector2(0.38, 1.40),
    new THREE.Vector2(0.34, 1.25),
    new THREE.Vector2(0.24, 0.98),
    new THREE.Vector2(0.005, 0.85),
  ];
  g.add(new THREE.Mesh(new THREE.LatheGeometry(cupPts, 48), goldMat));

  // Decorative collar band & rolled rim
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.41, 0.025, 14, 48), brightGold);
  rim.rotation.x = Math.PI / 2;
  rim.position.y = 1.385;
  g.add(rim);

  const knopRing = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.018, 12, 32), brightGold);
  knopRing.rotation.x = Math.PI / 2;
  knopRing.position.y = 0.63;
  g.add(knopRing);

  // Twin C-scroll handles (TubeGeometry)
  for (const dir of [-1, 1]) {
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(dir * 0.39, 1.32, 0),
      new THREE.Vector3(dir * 0.57, 1.28, 0),
      new THREE.Vector3(dir * 0.56, 1.00, 0),
      new THREE.Vector3(dir * 0.33, 0.87, 0),
    ]);
    g.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 20, 0.026, 10, false), brightGold));
  }

  // Front gold plaque
  addBeveledPlaque(g, 'WC WIN', 'FIS', 0.175, 0.38, -0.06, 0.30, 0.115, 0xe7b93c, 0x1c1404, 0x6b4b08, 0xffe066);
  return g;
}

// 4F. Tour-Specific Continental Cup Hardware (5 Unique Silhouettes × Overall + Discipline)
function buildCocTrophy(tour, isOverall) {
  const g = new THREE.Group();
  const subTxt = isOverall ? 'OVERALL' : 'DISC';
  const s = isOverall ? 1.0 : 0.86;

  if (tour === 'EC') {
    // Europa Cup: Classic royal-cobalt & gold/silver fluted urn chalice
    const mainMat = stdMat(isOverall ? 0xdbe2ea : 0x94a3b8, 0.94, 0.16);
    const accentMat = stdMat(isOverall ? 0xf0c040 : 0x38bdf8, 0.92, 0.18);
    const cobaltMat = physCrystal(0x2563eb, 0.62, 1.52, 0.4);

    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.36 * s, 0.43 * s, 0.24, 36), graniteMat(GRANITE_DARK));
    plinth.position.y = 0.12;
    g.add(plinth);

    const urnPts = isOverall
      ? [
          new THREE.Vector2(0.005, 0.24),
          new THREE.Vector2(0.26, 0.24),
          new THREE.Vector2(0.11, 0.40),
          new THREE.Vector2(0.14, 0.56),
          new THREE.Vector2(0.34, 0.82),
          new THREE.Vector2(0.39, 1.15),
          new THREE.Vector2(0.30, 1.32),
          new THREE.Vector2(0.34, 1.36),
          new THREE.Vector2(0.24, 1.24),
          new THREE.Vector2(0.005, 0.90),
        ]
      : [
          new THREE.Vector2(0.005, 0.24),
          new THREE.Vector2(0.22, 0.24),
          new THREE.Vector2(0.12, 0.44),
          new THREE.Vector2(0.22, 0.98),
          new THREE.Vector2(0.27, 1.22),
          new THREE.Vector2(0.22, 1.22),
          new THREE.Vector2(0.005, 0.80),
        ];
    g.add(new THREE.Mesh(new THREE.LatheGeometry(urnPts, 40), mainMat));

    const belt = new THREE.Mesh(new THREE.TorusGeometry(isOverall ? 0.37 : 0.23, 0.032, 14, 40), cobaltMat);
    belt.rotation.x = Math.PI / 2;
    belt.position.y = isOverall ? 1.00 : 1.02;
    g.add(belt);

    const rim = new THREE.Mesh(new THREE.TorusGeometry(isOverall ? 0.32 : 0.25, 0.022, 12, 36), accentMat);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = isOverall ? 1.35 : 1.22;
    g.add(rim);

    if (isOverall) {
      for (const dir of [-1, 1]) {
        const handle = new THREE.CatmullRomCurve3([
          new THREE.Vector3(dir * 0.33, 1.28, 0),
          new THREE.Vector3(dir * 0.50, 1.18, 0),
          new THREE.Vector3(dir * 0.48, 0.88, 0),
          new THREE.Vector3(dir * 0.26, 0.72, 0),
        ]);
        g.add(new THREE.Mesh(new THREE.TubeGeometry(handle, 16, 0.022, 10, false), accentMat));
      }
    }
    addBeveledPlaque(g, 'EC CUP', subTxt, 0.125, 0.39 * s, -0.10, 0.29 * s, 0.11, isOverall ? 0xe7b93c : 0xcad6e3, 0x101828, 0x1d4ed8, isOverall ? 0xf0c040 : 0x38bdf8);
  } else if (tour === 'NAC') {
    // Nor-Am Cup: Broad crimson & brushed-pewter stepped championship bowl
    const pewter = stdMat(0xc4cbd4, 0.92, 0.24);
    const crimson = stdMat(0xbe123c, 0.55, 0.22);

    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(0.39 * s, 0.47 * s, 0.26, 8), graniteMat(GRANITE_DARK));
    plinth.position.y = 0.13;
    plinth.rotation.y = Math.PI / 8;
    g.add(plinth);

    const bowlPts = isOverall
      ? [
          new THREE.Vector2(0.005, 0.26),
          new THREE.Vector2(0.28, 0.26),
          new THREE.Vector2(0.14, 0.44),
          new THREE.Vector2(0.14, 0.58),
          new THREE.Vector2(0.46, 0.84),
          new THREE.Vector2(0.49, 1.10),
          new THREE.Vector2(0.44, 1.12),
          new THREE.Vector2(0.36, 0.86),
          new THREE.Vector2(0.005, 0.72),
        ]
      : [
          new THREE.Vector2(0.005, 0.26),
          new THREE.Vector2(0.23, 0.26),
          new THREE.Vector2(0.20, 0.65),
          new THREE.Vector2(0.32, 1.10),
          new THREE.Vector2(0.28, 1.11),
          new THREE.Vector2(0.005, 0.72),
        ];
    g.add(new THREE.Mesh(new THREE.LatheGeometry(bowlPts, 40), pewter));

    const enamel = new THREE.Mesh(
      new THREE.TorusGeometry(isOverall ? 0.475 : 0.275, 0.036, 14, 40),
      crimson
    );
    enamel.rotation.x = Math.PI / 2;
    enamel.position.y = isOverall ? 0.96 : 0.88;
    g.add(enamel);

    if (isOverall) {
      // Sculpted North American wing handles
      for (const dir of [-1, 1]) {
        const wing = new THREE.Shape();
        wing.moveTo(0, 0);
        wing.lineTo(dir * 0.16, 0.12);
        wing.lineTo(dir * 0.14, 0.30);
        wing.lineTo(dir * 0.02, 0.22);
        wing.closePath();
        const wm = new THREE.Mesh(new THREE.ExtrudeGeometry(wing, { depth: 0.04, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.008 }), pewter);
        wm.position.set(dir * 0.44, 0.84, -0.02);
        g.add(wm);
      }
    }
    addBeveledPlaque(g, 'NOR-AM', subTxt, 0.135, 0.415 * s, -0.10, 0.31 * s, 0.115, 0xcbd5e1, 0x1a1a1a, 0xbe123c, 0xbe123c);
  } else if (tour === 'FEC') {
    // Far East Cup: Architectural tapered champagne-gold obelisk & jade crystal ring
    const champGold = stdMat(0xe5c97a, 0.94, 0.18);
    const jade = physCrystal(0x10b981, 0.68, 1.56, 0.5);

    const base = new THREE.Mesh(new THREE.BoxGeometry(0.66 * s, 0.20, 0.50 * s), graniteMat(GRANITE_DARK));
    base.position.y = 0.10;
    g.add(base);

    if (isOverall) {
      const pillar = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.25, 1.12, 4), champGold);
      pillar.position.y = 0.76;
      pillar.rotation.y = Math.PI / 4;
      g.add(pillar);

      const jadeDisc = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.055, 18, 44), jade);
      jadeDisc.position.y = 1.18;
      g.add(jadeDisc);

      const jewel = new THREE.Mesh(new THREE.OctahedronGeometry(0.14, 0), champGold);
      jewel.position.y = 1.18;
      g.add(jewel);
    } else {
      // Sleek twin-fin jade & champagne-gold cylinder
      const core = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.19, 0.94, 32), jade);
      core.position.y = 0.67;
      g.add(core);
      for (const dir of [-1, 1]) {
        const fin = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.98, 0.28), champGold);
        fin.position.set(dir * 0.20, 0.69, 0);
        g.add(fin);
      }
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.20, 0.06, 32), champGold);
      cap.position.y = 1.16;
      g.add(cap);
    }
    addBeveledPlaque(g, 'FEC CUP', subTxt, 0.105, 0.265 * s, -0.06, 0.30 * s, 0.105, 0xe5c97a, 0x062c22, 0x047857, 0x047857);
  } else if (tour === 'SAC') {
    // South American Cup: Dark basalt & hammered-amber Andes sunburst goblet
    const amber = stdMat(0xd97706, 0.92, 0.22);
    const brightBronze = stdMat(0xfbbf24, 0.95, 0.15);

    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.38 * s, 0.45 * s, 0.24, 12), graniteMat(GRANITE_BASALT));
    base.position.y = 0.12;
    g.add(base);

    const gobletPts = [
      new THREE.Vector2(0.005, 0.24),
      new THREE.Vector2(0.24 * s, 0.24),
      new THREE.Vector2(0.11 * s, 0.46),
      new THREE.Vector2(0.15 * s, 0.64),
      new THREE.Vector2(0.38 * s, 0.98),
      new THREE.Vector2(0.33 * s, 1.28 * (isOverall ? 1 : 0.95)),
      new THREE.Vector2(0.28 * s, 1.28 * (isOverall ? 1 : 0.95)),
      new THREE.Vector2(0.005, 0.85),
    ];
    g.add(new THREE.Mesh(new THREE.LatheGeometry(gobletPts, 32), amber));

    // Andes sunburst collar rays
    const rayCount = isOverall ? 12 : 8;
    const sunY = isOverall ? 1.00 : 0.94;
    for (let i = 0; i < rayCount; i++) {
      const a = (i / rayCount) * Math.PI * 2;
      const ray = new THREE.Mesh(new THREE.OctahedronGeometry(isOverall ? 0.075 : 0.055, 0), brightBronze);
      ray.position.set(Math.cos(a) * (0.40 * s), sunY, Math.sin(a) * (0.40 * s));
      ray.rotation.z = -a;
      ray.scale.set(1.4, 0.55, 0.55);
      g.add(ray);
    }
    addBeveledPlaque(g, 'SAC CUP', subTxt, 0.125, 0.41 * s, -0.09, 0.30 * s, 0.11, 0xf59e0b, 0x261202, 0x78350f, 0xfbbf24);
  } else {
    // Australia / NZ Cup (ANC): Modern twisted titanium sail blades + indigo crystal disc
    const titanium = stdMat(0xcbd5e1, 0.96, 0.15);
    const indigo = physCrystal(0x4f46e5, 0.72, 1.54, 0.48);

    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.36 * s, 0.42 * s, 0.22, 36), graniteMat(GRANITE_DARK));
    base.position.y = 0.11;
    g.add(base);

    const bladeCount = isOverall ? 2 : 1;
    for (let i = 0; i < bladeCount; i++) {
      const dir = bladeCount === 1 ? 0 : (i === 0 ? -1 : 1);
      const sail = new THREE.Shape();
      sail.moveTo(-0.08, 0);
      sail.lineTo(0.08, 0);
      sail.quadraticCurveTo(0.18, 0.55, 0.02, isOverall ? 1.18 : 1.04);
      sail.quadraticCurveTo(-0.14, 0.55, -0.08, 0);
      const sg = new THREE.ExtrudeGeometry(sail, { depth: 0.036, bevelEnabled: true, bevelSize: 0.008, bevelThickness: 0.008, bevelSegments: 2 });
      sg.translate(0, 0, -0.018);
      const mesh = new THREE.Mesh(sg, titanium);
      mesh.position.set(dir * 0.24, 0.22, 0);
      mesh.rotation.z = dir * -0.14;
      mesh.rotation.y = dir * 0.25;
      g.add(mesh);
    }

    const disc = new THREE.Mesh(
      new THREE.CylinderGeometry(isOverall ? 0.24 : 0.20, isOverall ? 0.24 : 0.20, 0.08, 36),
      indigo
    );
    disc.rotation.x = Math.PI / 2;
    disc.position.set(isOverall ? 0 : 0.11, isOverall ? 0.90 : 0.80, 0);
    g.add(disc);

    const rim = new THREE.Mesh(new THREE.TorusGeometry(isOverall ? 0.245 : 0.205, 0.018, 12, 36), titanium);
    rim.position.copy(disc.position);
    g.add(rim);

    addBeveledPlaque(g, 'ANC CUP', subTxt, 0.11, 0.385 * s, -0.08, 0.30 * s, 0.105, 0xcbd5e1, 0x1e1b4b, 0x4338ca, 0x6366f1);
  }

  return g;
}

// ─────────────────────────────────────────────────────────────────────────────
// 5. Build Manifest (26 Binary .glb Assets) & Validator
// ─────────────────────────────────────────────────────────────────────────────

const ASSETS = [
  // Crystal Globes (6)
  ['globe_overall', () => buildCrystalGlobe({ isBig: true, discCode: 'OVR', plaqueTop: 'OVERALL', plaqueSub: 'FIS WC', coreHex: 0xfde047, accentHex: 0xf5c542, ringHex: 0xeab308 })],
  ['globe_discipline', () => buildCrystalGlobe({ isBig: false, discCode: 'DISC', plaqueTop: 'DISC', plaqueSub: 'FIS WC', coreHex: 0x38bdf8, accentHex: 0xe2e8f0, ringHex: 0xcbd5e1 })],
  ['globe_dh', () => buildCrystalGlobe({ isBig: false, discCode: 'DH', plaqueTop: 'DH', plaqueSub: 'FIS WC', coreHex: 0x2563eb, accentHex: 0x93c5fd, ringHex: 0xcbd5e1 })],
  ['globe_sg', () => buildCrystalGlobe({ isBig: false, discCode: 'SG', plaqueTop: 'SG', plaqueSub: 'FIS WC', coreHex: 0xf59e0b, accentHex: 0xfde68a, ringHex: 0xd4d4d8 })],
  ['globe_gs', () => buildCrystalGlobe({ isBig: false, discCode: 'GS', plaqueTop: 'GS', plaqueSub: 'FIS WC', coreHex: 0x10b981, accentHex: 0x6ee7b7, ringHex: 0xcbd5e1 })],
  ['globe_sl', () => buildCrystalGlobe({ isBig: false, discCode: 'SL', plaqueTop: 'SL', plaqueSub: 'FIS WC', coreHex: 0xe11d48, accentHex: 0xfda4af, ringHex: 0xe2e8f0 })],

  // OWG Olympic Winter Games Medals (3)
  ['medal_owg_gold', () => buildOlympicMedal('GOLD')],
  ['medal_owg_silver', () => buildOlympicMedal('SILVER')],
  ['medal_owg_bronze', () => buildOlympicMedal('BRONZE')],

  // WSC Senior World Ski Championships Medals (3)
  ['medal_wsc_gold', () => buildWscMedal('GOLD')],
  ['medal_wsc_silver', () => buildWscMedal('SILVER')],
  ['medal_wsc_bronze', () => buildWscMedal('BRONZE')],

  // JWSC Junior World Ski Championships Medals (3)
  ['medal_jwsc_gold', () => buildJwscMedal('GOLD')],
  ['medal_jwsc_silver', () => buildJwscMedal('SILVER')],
  ['medal_jwsc_bronze', () => buildJwscMedal('BRONZE')],

  // World Cup Victory Trophy (1)
  ['trophy_wc_win', () => buildWcWinTrophy()],

  // Tour-specific Continental Cup Overall + Discipline (10)
  ...['EC', 'NAC', 'FEC', 'SAC', 'ANC'].flatMap((tour) => [
    [`trophy_coc_${tour.toLowerCase()}_overall`, () => buildCocTrophy(tour, true)],
    [`trophy_coc_${tour.toLowerCase()}_discipline`, () => buildCocTrophy(tour, false)],
  ]),
];

function validateGlb(buf, name) {
  if (buf.length < 28) throw new Error(`${name}: too small`);
  if (buf.readUInt32LE(0) !== 0x46546c67) throw new Error(`${name}: bad magic`);
  if (buf.readUInt32LE(4) !== 2) throw new Error(`${name}: bad glTF version`);
  if (buf.readUInt32LE(8) !== buf.length) throw new Error(`${name}: header length mismatch`);

  const jsonLen = buf.readUInt32LE(12);
  if (buf.readUInt32LE(16) !== 0x4e4f534a) throw new Error(`${name}: bad JSON chunk type`);
  const json = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8'));

  const binStart = 20 + jsonLen;
  const binLen = buf.readUInt32LE(binStart);
  if (buf.readUInt32LE(binStart + 4) !== 0x004e4942) throw new Error(`${name}: bad BIN chunk type`);
  if (binLen !== json.buffers[0].byteLength) throw new Error(`${name}: BIN length mismatch`);

  for (const bv of json.bufferViews || []) {
    if (bv.byteOffset % 4 !== 0) throw new Error(`${name}: unaligned bufferView offset ${bv.byteOffset}`);
    if (bv.byteOffset + bv.byteLength > binLen) throw new Error(`${name}: bufferView out of bounds`);
  }
  for (const acc of json.accessors || []) {
    if (acc.type === 'VEC3' && acc.min && acc.max && acc.min.length !== 3) {
      throw new Error(`${name}: bad accessor min/max`);
    }
  }
}

fs.mkdirSync(OUT_DIR, { recursive: true });
let totalBytes = 0;
for (const [name, builder] of ASSETS) {
  const group = builder();
  const { glb, tris } = exportGroupToGlb(group);
  validateGlb(glb, name);
  const outPath = path.join(OUT_DIR, `${name}.glb`);
  fs.writeFileSync(outPath, glb);
  totalBytes += glb.length;
  console.log(`✅ ${name}.glb  |  ${(glb.length / 1024).toFixed(1).padStart(6)} KB  |  ${String(tris).padStart(5)} tris`);
}

console.log(`\n🏆 Compiled & validated ${ASSETS.length} binary .glb assets (${(totalBytes / 1024 / 1024).toFixed(2)} MB total) -> www/assets/trophies/`);
