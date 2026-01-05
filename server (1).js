
// server/server.js
import express from 'express';
import cors from 'cors';
import fs from 'fs';
import path from 'path';
import bodyParser from 'body-parser';

const __dirname = path.resolve();
const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(bodyParser.json({ limit: '50mb' }));

// Serve frontend (project root) statically
app.use('/', express.static(path.join(__dirname)));

// load sizes db
let SIZES_DB = {};
try {
  const p = path.join(__dirname, 'server', 'sizes_db.json');
  SIZES_DB = JSON.parse(fs.readFileSync(p, 'utf8'));
  console.log('Loaded sizes DB entries');
} catch (e) {
  console.warn('Could not load sizes_db.json', e);
}

// utility functions (pixelDist, estimateMeasures) - unchanged from your original server
function pixelDist(a,b,w,h) {
  const dx = (a.x - b.x) * w;
  const dy = (a.y - b.y) * h;
  return Math.hypot(dx, dy);
}

function estimateMeasures(landmarks, width=720, height=1280, userHeight=null) {
  if (!landmarks || landmarks.length < 29) return null;
  const p = i => landmarks[i] || { x:0.5, y:0.5, visibility:0 };

  const nose = p(0), ls = p(11), rs = p(12), lh = p(23), rh = p(24), la = p(27), ra = p(28);

  const shoulderPx = pixelDist(ls, rs, width, height);
  const hipPx = pixelDist(lh, rh, width, height);
  const ankleY = Math.max(la.y * height, ra.y * height);
  const pixelHeight = Math.max(5, ankleY - (nose.y * height));

  const avgShoulderMale = 43.5;
  const avgShoulderFemale = 38.5;

  const hipsWider = hipPx > (shoulderPx * 1.04);
  const chosenShoulder = hipsWider ? avgShoulderFemale : avgShoulderMale;

  const shoulderScale = (shoulderPx > 6) ? (chosenShoulder / shoulderPx) : null;
  const torsoPx = Math.max(5, ((lh.y + rh.y)/2 * height) - (nose.y * height));
  const torsoFraction = 0.52;
  const torsoScale = (torsoPx > 10) ? ((170.0 * torsoFraction) / torsoPx) : null;

  let autoScales = [];
  if (shoulderScale) autoScales.push(shoulderScale);
  if (torsoScale) autoScales.push(torsoScale);
  const autoScale = autoScales.length ? (autoScales.reduce((a,b)=>a+b,0)/autoScales.length) : (170.0 / pixelHeight);

  let pxToCm;
  if (userHeight && userHeight >= 120 && userHeight <= 250) {
    const userScale = userHeight / pixelHeight;
    pxToCm = 0.75 * userScale + 0.25 * autoScale;
  } else {
    pxToCm = autoScale;
  }

  const shoulderCm = Math.max(20, Math.round(shoulderPx * pxToCm));
  const hipCm = Math.max(60, Math.round(hipPx * pxToCm));
  const chestCm = Math.max(70, Math.round(shoulderCm * 1.45));
  const waistCm = Math.max(60, Math.round(hipCm * 0.95));
  const heightCm = Math.round(pixelHeight * pxToCm);

  return { shoulderCm, chestCm, waistCm, hipCm, heightCm };
}

/* -------- brand lookup helpers (new) -------- */

function normalizeKey(s) {
  if (!s) return '';
  return s.toString().toLowerCase().replace(/['"‘’“”\(\)\,]/g,'').replace(/&/g,'and').replace(/[^a-z0-9]+/g,' ').trim();
}

function findBrand(brandName) {
  if (!brandName || !SIZES_DB) return null;
  const brandsRoot = SIZES_DB.brands || SIZES_DB;
  const key = normalizeKey(brandName);
  for (const b in brandsRoot) {
    if (normalizeKey(b) === key) return brandsRoot[b];
  }
  return null;
}

/** Check if brandObj has the given item (gender + category + item) */
function brandHasItem(brandObj, genderKey, categoryKey, itemKey) {
  if (!brandObj) return false;
  const genderSection = brandObj[genderKey] || brandObj[genderKey === 'male' ? 'male' : 'female'] || null;
  if (!genderSection) return false;

  const target = itemKey; // normalized incoming
  // scan all keys under genderSection
  for (const cat of Object.keys(genderSection)) {
    const catVal = genderSection[cat];
    if (!catVal) continue;

    // case: direct { items: [...], sizes: [...] }
    if (Array.isArray(catVal.items) && catVal.items.length) {
      const itemsArr = catVal.items.map(i => normalizeKey(i));
      if (itemsArr.includes(target) || itemsArr.some(it => it.includes(target) || target.includes(it))) return true;
    }

    // case: nested grouping
    for (const subKey of Object.keys(catVal || {})) {
      const subVal = catVal[subKey];
      if (!subVal) continue;
      if (Array.isArray(subVal.items) && subVal.items.length) {
        const itemsArr = subVal.items.map(i => normalizeKey(i));
        if (itemsArr.includes(target) || itemsArr.some(it => it.includes(target) || target.includes(it))) return true;
      }
    }

    // case: catVal itself is array of size objects (no items array) — can't detect item reliably
  }
  return false;
}

/* GET /api/brands
   Query params (optional):
     - gender (male|female)
     - category (topwear|bottomwear|ethnic|formal|sportswear|outerwear)
     - item (kurti|jeans|t-shirt|...)
   Returns: JSON array of brand names that contain the requested item (or all brands if none)
*/
app.get('/api/brands', (req, res) => {
  try {
    const qGender = (req.query.gender || '').toString().toLowerCase();
    const qCategory = (req.query.category || '').toString().toLowerCase();
    const qItem = normalizeKey(req.query.item || '');

    const brandsRoot = SIZES_DB.brands || SIZES_DB;
    const brandNames = Object.keys(brandsRoot || {});

    if (!qGender && !qCategory && !qItem) {
      // return all brand names
      return res.json(brandNames);
    }

    const filtered = [];
    for (const bname of brandNames) {
      const bobj = brandsRoot[bname];
      // prefer gender+category+item check if we have item
      if (qItem) {
        if (brandHasItem(bobj, qGender || 'male', qCategory, qItem)) {
          filtered.push(bname);
        }
      } else if (qCategory) {
        // if only category provided, consider brand has any items under category (best effort)
        // check if any subkeys mention the category key or have items
        const gsec = bobj[qGender] || bobj['male'] || bobj['female'] || {};
        const keys = Object.keys(gsec || {});
        // crude check: if any key name includes category string OR its items exist, consider it present
        let ok = false;
        for (const k of keys) {
          if (k.toLowerCase().includes(qCategory)) { ok = true; break; }
          const val = gsec[k];
          if (val && Array.isArray(val.items) && val.items.length) { ok = true; break; }
        }
        if (ok) filtered.push(bname);
      } else {
        // only gender provided — include brands that have that gender section
        if (bobj[qGender]) filtered.push(bname);
      }
    }

    return res.json(filtered);
  } catch (e) {
    console.error('brands endpoint error', e);
    return res.status(500).json([]);
  }
});

/* ---------- existing matchSize logic (unchanged aside from using helper functions) ---------- */

function scoreSizeEntry(entry, measures) {
  let score = 0;
  let weightSum = 0;

  const addDiff = (measKey, weight) => {
    let spec = entry[measKey];
    if (spec === undefined || spec === null) return;
    let target = null;
    if (Array.isArray(spec) && spec.length >= 2) {
      target = (spec[0] + spec[1]) / 2;
    } else if (typeof spec === 'object' && spec.min !== undefined && spec.max !== undefined) {
      target = (spec.min + spec.max) / 2;
    } else if (typeof spec === 'number') {
      target = spec;
    }
    if (target !== null) {
      const measVal = measures[measKey === 'waist' ? 'waistCm' : (measKey === 'hip' ? 'hipCm' : 'chestCm')] || 0;
      score += Math.abs(target - measVal) * weight;
      weightSum += weight;
    }
  };

  addDiff('chest', 1.3);
  addDiff('waist', 1.1);
  addDiff('hip', 1.0);

  if (weightSum === 0) {
    if (entry.numeric) {
      const meas = measures.waistCm || measures.chestCm || 0;
      score = Math.abs((entry.numeric || 0) - (meas/2));
    } else {
      score = 9999;
    }
  }

  if (weightSum > 0) score = score / weightSum;
  return score;
}

function tryMatchBrandTable(brandObj, genderKey, itemKey, measures) {
  if (!brandObj) return null;
  const gtab = brandObj[genderKey] || brandObj[genderKey === 'male' ? 'male' : 'female'] || null;
  if (!gtab) return null;

  let best = null;
  let bestScore = Number.POSITIVE_INFINITY;

  for (const catKey of Object.keys(gtab)) {
    const catVal = gtab[catKey];
    if (!catVal) continue;

    if (catVal.items && (catVal.sizes || catVal.items)) {
      const itemsArr = Array.isArray(catVal.items) ? catVal.items.map(it => normalizeKey(it)) : [];
      if (itemsArr.includes(itemKey) || itemsArr.some(it => it.includes(itemKey) || itemKey.includes(it))) {
        const sizesArr = Array.isArray(catVal.sizes) ? catVal.sizes : (Array.isArray(catVal) ? catVal : []);
        if (sizesArr && sizesArr.length) {
          for (const s of sizesArr) {
            const sc = scoreSizeEntry(s, measures);
            if (sc < bestScore) {
              bestScore = sc;
              best = s;
            }
          }
        }
      }
    } else {
      for (const subKey of Object.keys(catVal || {})) {
        const subVal = catVal[subKey];
        if (!subVal) continue;
        let itemsArr = [];
        if (subVal.items) itemsArr = Array.isArray(subVal.items) ? subVal.items.map(it => normalizeKey(it)) : [];
        if (itemsArr.length && (itemsArr.includes(itemKey) || itemsArr.some(it => it.includes(itemKey) || itemKey.includes(it)))) {
          if (subVal.sizes && Array.isArray(subVal.sizes)) {
            for (const s of subVal.sizes) {
              const sc = scoreSizeEntry(s, measures);
              if (sc < bestScore) {
                bestScore = sc;
                best = s;
              }
            }
          } else if (subVal.sizes && typeof subVal.sizes === 'object') {
            for (const sizeName of Object.keys(subVal.sizes)) {
              const spec = subVal.sizes[sizeName];
              const entry = Object.assign({}, spec);
              entry.alpha = sizeName;
              const sc = scoreSizeEntry(entry, measures);
              if (sc < bestScore) {
                bestScore = sc;
                best = entry;
                best.alpha = sizeName;
              }
            }
          } else if (Array.isArray(catVal)) {
            for (const s of catVal) {
              const sc = scoreSizeEntry(s, measures);
              if (sc < bestScore) {
                bestScore = sc;
                best = s;
              }
            }
          }
        }
      }
    }
  }

  if (best) {
    return {
      alpha: best.alpha || (best.alpha === undefined ? null : best.alpha),
      numeric: best.numeric || null,
      fit: 'Brand-match',
      score: bestScore
    };
  }
  return null;
}

function matchSize(measures, gender='male', item='shirt', brand='') {
  gender = (gender||'male').toLowerCase();
  item = normalizeKey(item || 'shirt');
  brand = (brand||'').toString();

  try {
    if (brand && SIZES_DB) {
      const brandObj = findBrand(brand);
      if (brandObj) {
        const bm = tryMatchBrandTable(brandObj, gender, item, measures);
        if (bm) return bm;
      }
    }

    if (SIZES_DB && SIZES_DB.brands) {
      for (const bname of Object.keys(SIZES_DB.brands)) {
        const brandObj = SIZES_DB.brands[bname];
        const bm = tryMatchBrandTable(brandObj, gender, item, measures);
        if (bm) return Object.assign({ alpha: bm.alpha, numeric: bm.numeric, fit: 'Brand-similarity', score: bm.score });
      }
    }
  } catch (e) {
    console.warn('matchSize brand lookup error', e);
  }

  const c = measures.chestCm || 96;
  if (gender === 'female') {
    if (c < 82) return { alpha:'XS', numeric:32, fit:'Slim', score: Math.abs(c-78) };
    if (c < 90) return { alpha:'S', numeric:34, fit:'Slim', score: Math.abs(c-86) };
    if (c < 98) return { alpha:'M', numeric:36, fit:'Regular', score: Math.abs(c-94) };
    if (c < 106) return { alpha:'L', numeric:38, fit:'Relaxed', score: Math.abs(c-102) };
    return { alpha:'XL', numeric:40, fit:'Loose', score: Math.abs(c-110) };
  } else {
    if (c < 88) return { alpha:'XS', numeric:34, fit:'Slim', score: Math.abs(c-84) };
    if (c < 96) return { alpha:'S', numeric:36, fit:'Slim', score: Math.abs(c-92) };
    if (c < 104) return { alpha:'M', numeric:38, fit:'Regular', score: Math.abs(c-100) };
    if (c < 112) return { alpha:'L', numeric:40, fit:'Relaxed', score: Math.abs(c-108) };
    return { alpha:'XL', numeric:42, fit:'Loose', score: Math.abs(c-116) };
  }
}

/* API measure endpoint (unchanged) */
app.post('/api/measure', (req, res) => {
  try {
    const body = req.body || {};
    const landmarks = body.landmarks || null;
    const height = body.height || null;
    const gender = body.gender || 'male';
    const item = body.item || 'shirt';
    const brand = (body.brand || '').toLowerCase();

    if (!landmarks || !Array.isArray(landmarks)) {
      return res.status(400).json({ ok:false, error: 'landmarks required (array)' });
    }

    const measures = estimateMeasures(landmarks, 720, 1280, height);
    if (!measures) return res.status(500).json({ ok:false, error:'failed to estimate measures' });

    const size = matchSize(measures, gender, item, brand);

    return res.json({ ok:true, measures, size });
  } catch (e) {
    console.error('server /api/measure error', e);
    return res.status(500).json({ ok:false, error: e.toString() });
  }
});

app.listen(PORT, ()=> console.log(SmartFit server running at http://localhost:${PORT}));