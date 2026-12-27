import { DEG_TO_RAD, RAD_TO_DEG, SNOW_SURFACES } from './constants.js';

const DEFAULT_STEP_M = 2;

function clamp(val, min, max) {
  return val < min ? min : val > max ? max : val;
}

/**
 * Unwraps compass headings (degrees) so turns across 0/360 interpolate smoothly.
 */
function unwrapAnglesDeg(angles) {
  const out = new Array(angles.length);
  out[0] = angles[0];
  for (let i = 1; i < angles.length; i += 1) {
    let delta = ((angles[i] - angles[i - 1] + 540) % 360) - 180;
    if (delta < -180) delta += 360;
    out[i] = out[i - 1] + delta;
  }
  return out;
}

/**
 * Builds a Fritsch-Carlson Monotone Cubic Hermite (PCHIP) spline.
 * Prevents artificial uphill overshoots between waypoints while keeping smooth derivatives.
 */
function buildPchip(xs, ys) {
  const n = xs.length;
  const h = new Array(n - 1);
  const delta = new Array(n - 1);

  for (let i = 0; i < n - 1; i += 1) {
    h[i] = xs[i + 1] - xs[i];
    if (h[i] <= 0) {
      throw new Error(`Terrain waypoints must have strictly increasing s (index ${i})`);
    }
    delta[i] = (ys[i + 1] - ys[i]) / h[i];
  }

  const m = new Array(n).fill(0);
  if (n === 2) {
    m[0] = delta[0];
    m[1] = delta[0];
  } else {
    for (let i = 1; i < n - 1; i += 1) {
      if (delta[i - 1] * delta[i] > 0) {
        const w1 = 2 * h[i] + h[i - 1];
        const w2 = h[i] + 2 * h[i - 1];
        m[i] = (w1 + w2) / (w1 / delta[i - 1] + w2 / delta[i]);
      } else {
        m[i] = 0;
      }
    }

    // One-sided shape-preserving endpoint slopes
    let m0 = ((2 * h[0] + h[1]) * delta[0] - h[0] * delta[1]) / (h[0] + h[1]);
    if (Math.sign(m0) !== Math.sign(delta[0])) m0 = 0;
    else if (Math.sign(delta[0]) !== Math.sign(delta[1]) && Math.abs(m0) > 3 * Math.abs(delta[0])) {
      m0 = 3 * delta[0];
    }
    m[0] = m0;

    let mn =
      ((2 * h[n - 2] + h[n - 3]) * delta[n - 2] - h[n - 2] * delta[n - 3]) /
      (h[n - 2] + h[n - 3]);
    if (Math.sign(mn) !== Math.sign(delta[n - 2])) mn = 0;
    else if (
      Math.sign(delta[n - 2]) !== Math.sign(delta[n - 3]) &&
      Math.abs(mn) > 3 * Math.abs(delta[n - 2])
    ) {
      mn = 3 * delta[n - 2];
    }
    m[n - 1] = mn;
  }

  return function evalSpline(x) {
    if (x <= xs[0]) return { value: ys[0], deriv: m[0] };
    if (x >= xs[n - 1]) return { value: ys[n - 1], deriv: m[n - 1] };

    // Binary search for segment
    let lo = 0;
    let hi = n - 2;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (x < xs[mid]) hi = mid - 1;
      else if (x > xs[mid + 1]) lo = mid + 1;
      else {
        lo = mid;
        break;
      }
    }
    const i = lo;
    const dx = h[i];
    const t = (x - xs[i]) / dx;
    const t2 = t * t;
    const t3 = t2 * t;

    const h00 = 2 * t3 - 3 * t2 + 1;
    const h10 = t3 - 2 * t2 + t;
    const h01 = -2 * t3 + 3 * t2;
    const h11 = t3 - t2;

    const value = h00 * ys[i] + h10 * dx * m[i] + h01 * ys[i + 1] + h11 * dx * m[i + 1];

    const dh00 = (6 * t2 - 6 * t) / dx;
    const dh10 = 3 * t2 - 4 * t + 1;
    const dh01 = (-6 * t2 + 6 * t) / dx;
    const dh11 = 3 * t2 - 2 * t;

    const deriv = dh00 * ys[i] + dh10 * m[i] + dh01 * ys[i + 1] + dh11 * m[i + 1];
    return { value, deriv };
  };
}

/**
 * Evaluates smooth raised-cosine terrain features (jumps, rollers, compressions).
 * Positive heightM = convex crest/jump; negative heightM = concave dip/compression.
 */
function evalFeatureOffset(features, s) {
  let dz = 0;
  let dzDs = 0;
  let active = null;

  for (let i = 0; i < features.length; i += 1) {
    const f = features[i];
    const halfLen = f.lengthM * 0.5;
    const u = s - f.centerS;
    if (Math.abs(u) <= halfLen) {
      const phase = (Math.PI * u) / halfLen;
      dz += 0.5 * f.heightM * (1 + Math.cos(phase));
      dzDs += -0.5 * f.heightM * (Math.PI / halfLen) * Math.sin(phase);
      if (!active) active = f;
    }
  }
  return { dz, dzDs, active };
}

/**
 * Builds the exact right-handed orthonormal frame (T, R, N) from heading (psi),
 * downhill pitch (alpha), and lateral off-camber (beta).
 * - T: downhill along centerline
 * - R: skier's right across snow surface (+d direction)
 * - N: upward out of snow surface (R x T = N)
 */
function buildFrame(headingRad, pitchRad, camberRad) {
  const sinPsi = Math.sin(headingRad);
  const cosPsi = Math.cos(headingRad);
  const sinA = Math.sin(pitchRad);
  const cosA = Math.cos(pitchRad);
  const sinB = Math.sin(camberRad);
  const cosB = Math.cos(camberRad);

  const tangent = {
    x: cosA * sinPsi,
    y: cosA * cosPsi,
    z: -sinA,
  };

  // Un-cambered horizontal right vector r0 = (cosPsi, -sinPsi, 0)
  // Un-cambered upward normal n0 = (sinA*sinPsi, sinA*cosPsi, cosA)
  const right = {
    x: cosB * cosPsi - sinB * sinA * sinPsi,
    y: -cosB * sinPsi - sinB * sinA * cosPsi,
    z: -sinB * cosA,
  };

  const normal = {
    x: sinB * cosPsi + cosB * sinA * sinPsi,
    y: -sinB * sinPsi + cosB * sinA * cosPsi,
    z: cosB * cosA,
  };

  return { tangent, right, normal };
}

/**
 * Validates a Unified Tier-1 Course definition.
 */
export function validateCourseData(course) {
  if (!course || typeof course !== 'object') {
    throw new Error('Course data must be an object');
  }
  if (!Array.isArray(course.waypoints) || course.waypoints.length < 2) {
    throw new Error(`Course "${course.id}" requires at least 2 waypoints`);
  }
  const wps = course.waypoints;
  if (wps[0].s !== 0) {
    throw new Error(`Course "${course.id}" first waypoint must start at s = 0`);
  }
  for (let i = 1; i < wps.length; i += 1) {
    const ds = wps[i].s - wps[i - 1].s;
    const dz = Math.abs(wps[i].elevationM - wps[i - 1].elevationM);
    if (ds <= 0) {
      throw new Error(`Course "${course.id}" waypoint ${i} must have s > previous s`);
    }
    if (dz >= ds) {
      throw new Error(
        `Course "${course.id}" impossible vertical drop (${dz}m) over arc length (${ds}m) at waypoint ${i}`
      );
    }
  }
}

/**
 * Loads a Unified Tier-1 Venue Terrain course into an O(1)-queryable physics terrain object.
 * @param {object} venueJson - Full venue JSON containing metadata and courses[]
 * @param {string} [courseId] - Course ID to load (defaults to venueJson.courses[0])
 * @param {number} [stepM=2] - Pre-sampling resolution along centerline (meters)
 */
export function loadCourseTerrain(venueJson, courseId, stepM = DEFAULT_STEP_M) {
  const courses = venueJson.courses || [];
  const course = courseId
    ? courses.find((c) => c.id === courseId)
    : courses[0];

  if (!course) {
    throw new Error(`Course "${courseId}" not found in venue "${venueJson.id}"`);
  }
  validateCourseData(course);

  const wps = course.waypoints;
  const lengthM = wps[wps.length - 1].s;

  const ss = wps.map((w) => w.s);
  const elevs = wps.map((w) => w.elevationM);
  const headings = unwrapAnglesDeg(wps.map((w) => w.headingDeg));
  const wLefts = wps.map((w) => w.widthLeftM);
  const wRights = wps.map((w) => w.widthRightM);
  const cambers = wps.map((w) => w.camberDeg ?? 0);

  const elevSpline = buildPchip(ss, elevs);
  const headingSpline = buildPchip(ss, headings);
  const wLeftSpline = buildPchip(ss, wLefts);
  const wRightSpline = buildPchip(ss, wRights);
  const camberSpline = buildPchip(ss, cambers);

  const features = course.features || [];
  const sectors = course.sectors || [];
  const snowZones = course.snowZones || [];
  const defaultSurface = SNOW_SURFACES[course.defaultSurface]
    ? course.defaultSurface
    : 'hard_packed';

  // Build dense uniform centerline sample table (with exact final point at lengthM)
  const sampleCount = Math.ceil(lengthM / stepM) + 1;
  const stations = new Array(sampleCount);

  let cx = 0;
  let cy = 0;

  for (let i = 0; i < sampleCount; i += 1) {
    const s = Math.min(lengthM, i * stepM);
    const eRes = elevSpline(s);
    const fRes = evalFeatureOffset(features, s);
    const hRes = headingSpline(s);
    const cRes = camberSpline(s);

    const z = eRes.value + fRes.dz;
    const rawSlope = clamp(-(eRes.deriv + fRes.dzDs), -0.95, 0.95); // sin(alpha) = -dz/ds
    const pitchRad = Math.asin(rawSlope);
    const headingRad = hRes.value * DEG_TO_RAD;
    const camberRad = cRes.value * DEG_TO_RAD;
    const curvatureH = hRes.deriv * DEG_TO_RAD;

    if (i > 0) {
      const prev = stations[i - 1];
      const ds = s - prev.s;
      // Midpoint trapezoidal integration of horizontal centerline (x, y)
      const tx0 = Math.cos(prev.pitchRad) * Math.sin(prev.headingRad);
      const ty0 = Math.cos(prev.pitchRad) * Math.cos(prev.headingRad);
      const tx1 = Math.cos(pitchRad) * Math.sin(headingRad);
      const ty1 = Math.cos(pitchRad) * Math.cos(headingRad);
      cx += 0.5 * (tx0 + tx1) * ds;
      cy += 0.5 * (ty0 + ty1) * ds;
    }

    stations[i] = {
      s,
      x: cx,
      y: cy,
      z,
      pitchRad,
      headingRad,
      camberRad,
      curvatureH,
      curvatureV: 0, // populated in pass 2 via central difference of pitchRad
      widthLeftM: Math.max(4, wLeftSpline(s).value),
      widthRightM: Math.max(4, wRightSpline(s).value),
    };
  }

  // Pass 2: smooth vertical curvature kappa_v = d(alpha)/ds
  // Positive curvatureV = convex crest/jump lip (unloads skis -> ballistic launch)
  // Negative curvatureV = concave compression (increases G-load)
  for (let i = 0; i < sampleCount; i += 1) {
    const i0 = Math.max(0, i - 1);
    const i1 = Math.min(sampleCount - 1, i + 1);
    const ds = stations[i1].s - stations[i0].s;
    stations[i].curvatureV = ds > 1e-6 ? (stations[i1].pitchRad - stations[i0].pitchRad) / ds : 0;
  }

  function findSector(s) {
    for (let i = 0; i < sectors.length; i += 1) {
      if (s >= sectors[i].startS && s <= sectors[i].endS) return sectors[i];
    }
    return null;
  }

  function findSnowZone(s) {
    for (let i = 0; i < snowZones.length; i += 1) {
      if (s >= snowZones[i].startS && s <= snowZones[i].endS) return snowZones[i];
    }
    return null;
  }

  function findFeature(s) {
    for (let i = 0; i < features.length; i += 1) {
      if (Math.abs(s - features[i].centerS) <= features[i].lengthM * 0.5) {
        return features[i];
      }
    }
    return null;
  }

  /**
   * Samples exact terrain geometry, surface frame, curvature, width, and snow zone at (s, d).
   * d > 0 = skier's right, d < 0 = skier's left.
   */
  function sample(sRaw, d = 0) {
    const s = clamp(sRaw, 0, lengthM);
    const exactIdx = Math.min(sampleCount - 1, s / stepM);
    const i0 = Math.min(sampleCount - 2, Math.floor(exactIdx));
    const i1 = i0 + 1;
    const st0 = stations[i0];
    const st1 = stations[i1];
    const ds = st1.s - st0.s;
    const t = ds > 1e-9 ? clamp((s - st0.s) / ds, 0, 1) : 0;

    const centerX = st0.x + (st1.x - st0.x) * t;
    const centerY = st0.y + (st1.y - st0.y) * t;
    const centerZ = st0.z + (st1.z - st0.z) * t;

    const pitchRad = st0.pitchRad + (st1.pitchRad - st0.pitchRad) * t;
    const headingRad = st0.headingRad + (st1.headingRad - st0.headingRad) * t;
    const camberRad = st0.camberRad + (st1.camberRad - st0.camberRad) * t;
    const curvatureV = st0.curvatureV + (st1.curvatureV - st0.curvatureV) * t;
    const curvatureH = st0.curvatureH + (st1.curvatureH - st0.curvatureH) * t;
    const widthLeftM = st0.widthLeftM + (st1.widthLeftM - st0.widthLeftM) * t;
    const widthRightM = st0.widthRightM + (st1.widthRightM - st0.widthRightM) * t;

    const { tangent, right, normal } = buildFrame(headingRad, pitchRad, camberRad);

    const x = centerX + d * right.x;
    const y = centerY + d * right.y;
    const z = centerZ + d * right.z;

    const zone = findSnowZone(s);
    const surface = zone && SNOW_SURFACES[zone.surface] ? zone.surface : defaultSurface;
    const roughness = zone?.roughness ?? 0.15;

    const normalizedHeadingDeg = (((headingRad * RAD_TO_DEG) % 360) + 360) % 360;

    return {
      s,
      d,
      x,
      y,
      z,
      centerX,
      centerY,
      centerZ,
      pitchRad,
      pitchDeg: pitchRad * RAD_TO_DEG,
      gradientPct: Math.tan(pitchRad) * 100,
      camberRad,
      camberDeg: camberRad * RAD_TO_DEG,
      headingRad,
      headingDeg: normalizedHeadingDeg,
      curvatureV,
      curvatureH,
      widthLeftM,
      widthRightM,
      totalWidthM: widthLeftM + widthRightM,
      inBounds: d >= -widthLeftM && d <= widthRightM,
      tangent,
      right,
      normal,
      surface,
      roughness,
      sector: findSector(s),
      feature: findFeature(s),
    };
  }

  /**
   * Converts track curvilinear coordinates (s, d) to 3D world coordinates (x, y, z).
   */
  function trackToWorld(s, d = 0) {
    const pt = sample(s, d);
    return { x: pt.x, y: pt.y, z: pt.z };
  }

  /**
   * Converts horizontal world coordinates (x, y) back to exact curvilinear (s, d).
   * Pass hintS during the 50 Hz loop for O(1) local window search.
   */
  function worldToTrack(x, y, hintS = null) {
    let startIdx = 0;
    let endIdx = sampleCount - 2;

    if (hintS !== null && Number.isFinite(hintS)) {
      const centerIdx = Math.floor(clamp(hintS, 0, lengthM) / stepM);
      const radius = Math.ceil(80 / stepM);
      startIdx = Math.max(0, centerIdx - radius);
      endIdx = Math.min(sampleCount - 2, centerIdx + radius);
    }

    let bestDistSq = Infinity;
    let bestS = 0;

    for (let i = startIdx; i <= endIdx; i += 1) {
      const a = stations[i];
      const b = stations[i + 1];
      const vx = b.x - a.x;
      const vy = b.y - a.y;
      const segLenSq = vx * vx + vy * vy;
      let t = 0;
      if (segLenSq > 1e-12) {
        t = clamp(((x - a.x) * vx + (y - a.y) * vy) / segLenSq, 0, 1);
      }
      const px = a.x + t * vx;
      const py = a.y + t * vy;
      const dx = x - px;
      const dy = y - py;
      const distSq = dx * dx + dy * dy;
      if (distSq < bestDistSq) {
        bestDistSq = distSq;
        bestS = a.s + t * (b.s - a.s);
      }
    }

    // Exact 2-iteration Newton refinement accounting for off-camber horizontal shear
    let s = bestS;
    let d = 0;
    for (let iter = 0; iter < 3; iter += 1) {
      const pt = sample(s, 0);
      const dx = x - pt.centerX;
      const dy = y - pt.centerY;
      const tx = pt.tangent.x;
      const ty = pt.tangent.y;
      const rx = pt.right.x;
      const ry = pt.right.y;
      const det = tx * ry - ty * rx;
      if (Math.abs(det) < 1e-9) break;
      const dsStep = (dx * ry - dy * rx) / det;
      d = (tx * dy - ty * dx) / det;
      s = clamp(s + dsStep, 0, lengthM);
      if (Math.abs(dsStep) < 1e-5) break;
    }

    const finalPt = sample(s, d);
    return {
      s,
      d,
      z: finalPt.z,
      inBounds: finalPt.inBounds,
    };
  }

  const startAltitudeM = stations[0].z;
  const finishAltitudeM = stations[sampleCount - 1].z;
  const verticalDropM = startAltitudeM - finishAltitudeM;

  let maxPitchDeg = 0;
  let maxCamberDeg = 0;
  let maxConvexCurvature = 0;
  for (let i = 0; i < sampleCount; i += 1) {
    const pDeg = stations[i].pitchRad * RAD_TO_DEG;
    const cDeg = Math.abs(stations[i].camberRad * RAD_TO_DEG);
    if (pDeg > maxPitchDeg) maxPitchDeg = pDeg;
    if (cDeg > maxCamberDeg) maxCamberDeg = cDeg;
    if (stations[i].curvatureV > maxConvexCurvature) {
      maxConvexCurvature = stations[i].curvatureV;
    }
  }

  return {
    venue: {
      id: venueJson.id,
      name: venueJson.name,
      country: venueJson.country,
      climate: venueJson.climate,
    },
    course: {
      id: course.id,
      name: course.name,
      disciplines: course.disciplines,
      gender: course.gender,
      homologationTier: course.homologationTier,
      lengthM,
      startAltitudeM,
      finishAltitudeM,
      verticalDropM,
      avgPitchDeg: Math.asin(verticalDropM / lengthM) * RAD_TO_DEG,
      maxPitchDeg,
      maxCamberDeg,
      maxConvexCurvature,
      defaultSurface,
      waypoints: course.waypoints || [],
      sectors,
      features,
      snowZones,
    },
    stepM,
    stationCount: sampleCount,
    stations,
    sample,
    trackToWorld,
    worldToTrack,
  };
}
