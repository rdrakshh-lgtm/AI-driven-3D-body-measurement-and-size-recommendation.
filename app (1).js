
// src/app.js
import { Voice } from './audioGuide.js';
import { showStep, setStatus } from './ui.js';
import * as ScanEngine from './scanEngine.js';

const heightEl = document.getElementById('height');
const genderEl = document.getElementById('gender');
const categoryEl = document.getElementById('category');
const itemEl = document.getElementById('item');
const brandEl = document.getElementById('brand');

const getStartedBtn = document.getElementById('getStartedBtn');
const nextToCameraBtn = document.getElementById('nextToCamera');
const cancelScanBtn = document.getElementById('cancelScan');
const scanAgainBtn = document.getElementById('scanAgain');
const goHomeBtn = document.getElementById('goHome');

const cameraEl = document.getElementById('camera');
const overlay = document.getElementById('overlay');
const overlayCtx = overlay.getContext('2d');

const resBrand = document.getElementById('resBrand');
const resItem = document.getElementById('resItem');
const resSize = document.getElementById('resSize');
const resFit = document.getElementById('resFit');
const measSummary = document.getElementById('measSummary');

/* Clothing maps (unchanged lists for items) */
const CLOTHES = {
  topwear: {
    male: ["shirt","t-shirt","polo shirt","henley shirt","sweatshirt","hoodie","rugby shirt"],
    female: ["shirt","t-shirt","polo shirt","tank top","crop top","tube top","peplum top","off-shoulder top","camisole","tunic","wrap top","sweatshirt","hoodie"]
  },
  bottomwear: {
    male: ["jeans","trousers","chinos","joggers","shorts","cargo pants","track pants","sweatpants"],
    female: ["jeans","trousers","palazzo pants","leggings","culottes","skirts","shorts","harem pants","capri pants"]
  },
  ethnic: {
    male: ["kurta","sherwani","dhoti pants","nehru jacket","pathani suit","achkan","bandhgala","jodhpuri suit"],
    female: ["lehenga choli","salwar kameez","anarkali suit","ghagra choli","kurti"]
  },
  formal: {
    male: ["suits","tuxedos","blazers","formal shirts","waistcoats"],
    female: ["dresses","pant suits","blazers","pencil skirts","formal trousers"]
  },
  sportswear: {
    male: ["activewear","tracksuits","joggers","gym wear","swimwear"],
    female: ["activewear","tracksuits","joggers","gym wear","swimwear"]
  },
  outerwear: {
    male: ["jackets","coats","raincoats","parkas","bombers","windbreakers"],
    female: ["puffer jacket","wool coat","faux fur coat","parka","cardigan","turtleneck","sweater","thermal leggings"]
  }
};

function normalizeItem(raw) {
  if (!raw) return 'shirt';
  return raw.toLowerCase().replace(/\s+/g,' ').trim();
}

/* Populate item dropdown based on category & gender */
function loadItems() {
  itemEl.innerHTML = '<option value="">What to size?</option>';
  const cat = categoryEl.value;
  const gen = genderEl.value;
  if (!cat || !gen) return;
  (CLOTHES[cat][gen] || []).forEach(it=>{
    const o = document.createElement('option');
    o.value = it.toLowerCase();
    o.textContent = it;
    itemEl.appendChild(o);
  });
}

/* Fetch all brands from backend */
async function fetchAllBrands() {
  try {
    const resp = await fetch('http://localhost:3000/api/brands');
    if (!resp.ok) return [];
    const json = await resp.json();
    return Array.isArray(json) ? json : (json.brands || []);
  } catch (e) {
    console.warn('fetchAllBrands error', e);
    return [];
  }
}

/* Fetch filtered brands */
async function fetchFilteredBrands(gender, category, item) {
  try {
    const params = new URLSearchParams();
    if (gender) params.set('gender', gender);
    if (category) params.set('category', category);
    if (item) params.set('item', item);

    const resp = await fetch('http://localhost:3000/api/brands?' + params.toString());
    if (!resp.ok) return [];

    const json = await resp.json();
    return Array.isArray(json) ? json : (json.brands || []);
  } catch (e) {
    console.warn('fetchFilteredBrands error', e);
    return [];
  }
}

/* Populate brand dropdown */
async function populateBrandDropdown(brands) {
  brandEl.innerHTML = '<option value="">Select brand</option>';
  (brands || []).forEach(b=>{
    const o = document.createElement('option');
    o.value = b;
    o.textContent = b;
    brandEl.appendChild(o);
  });
}

/* initial population */
(async function initBrands() {
  const all = await fetchAllBrands();
  await populateBrandDropdown(all);
})();

/* when category or gender or item changes -> update items + brands */
genderEl.addEventListener('change', async ()=>{
  loadItems();
  const filtered = await fetchFilteredBrands(genderEl.value, categoryEl.value, itemEl.value);
  await populateBrandDropdown(filtered);
});

categoryEl.addEventListener('change', async ()=>{
  loadItems();
  const filtered = await fetchFilteredBrands(genderEl.value, categoryEl.value, itemEl.value);
  await populateBrandDropdown(filtered);
});

itemEl.addEventListener('change', async ()=>{
  const filtered = await fetchFilteredBrands(genderEl.value, categoryEl.value, itemEl.value);
  await populateBrandDropdown(filtered);
});

/* Continue -> camera */
nextToCameraBtn.addEventListener('click', async ()=>{
  if (!genderEl.value || !categoryEl.value || !itemEl.value || !brandEl.value) {
    alert('Please choose gender, category, item and brand.');
    return;
  }
  showStep(2);
  await ScanEngine.initScan();
  await ScanEngine.startCamera(cameraEl, overlayCtx, onCaptureReady);
});

cancelScanBtn.addEventListener('click', ()=>{
  ScanEngine.stopCamera(cameraEl);
  showStep(1);
});

scanAgainBtn.addEventListener('click', async ()=>{
  ScanEngine.stopCamera(cameraEl);
  showStep(2);
  await ScanEngine.initScan();
  await ScanEngine.startCamera(cameraEl, overlayCtx, onCaptureReady);
});

goHomeBtn.addEventListener('click', ()=>{
  ScanEngine.stopCamera(cameraEl);
  showStep(1);
});

async function onCaptureReady(payload) {
  try {
    setStatus('Sending data for measurement', 'Please wait...');
    Voice.speak('Sending data for measurement');

    const body = {
      image: payload.image,
      landmarks: payload.landmarks,
      height: parseFloat(heightEl.value) || null,
      gender: genderEl.value,
      item: normalizeItem(itemEl.value),
      brand: brandEl.value
    };

    const resp = await fetch('http://localhost:3000/api/measure', {
      method: 'POST',
      headers: {'Content-Type':'application/json'},
      body: JSON.stringify(body)
    });

    if (!resp.ok) {
      const txt = await resp.text();
      console.error('measure backend error', txt);
      alert('Measurement backend error. See console.');
      showStep(1);
      return;
    }

    const json = await resp.json();
    if (!json || !json.ok) {
      alert('Measurement failed. Try again with better lighting and full body in frame.');
      showStep(1);
      return;
    }

    const measures = json.measures || {};
    const size = json.size || {};

    resBrand.textContent = brandEl.value || '—';
    resItem.textContent = itemEl.options[itemEl.selectedIndex]?.text || '—';
    resSize.textContent = (size.numeric ? ${size.numeric} — ${size.alpha} : (size.alpha || '—'));
    resFit.textContent = ${size.fit || 'Recommended'} • Est. Height: ${measures.heightCm || '—'} cm;
    measSummary.textContent = 
      Shoulder: ${measures.shoulderCm || '—'} cm • Chest: ${measures.chestCm || '—'} cm • Waist: ${measures.waistCm || '—'} cm • Hip: ${measures.hipCm || '—'} cm;

    Voice.speak(Scan complete. Recommended size ${size.alpha || size.numeric || 'M'});
    showStep(3);
  } catch (err) {
    console.error('onCaptureReady error', err);
    alert('Server error. Make sure the measurement backend is running and reachable.');
    showStep(1);
  }
}

/* warm up */
(async function warmUp() {
  try { await ScanEngine.initScan(); } catch(e) { console.warn('warmup fail', e); }
})();

/* ===========================
   FIXED SIGN IN / SIGN UP LOGIC
   =========================== */

const authScreen = document.getElementById('authScreen');
const signupScreen = document.getElementById('signupScreen');

const signInBtn = document.getElementById('signInBtn');
const showSignup = document.getElementById('showSignup');
const signupBtn = document.getElementById('signupBtn');
const backToLogin = document.getElementById('backToLogin');

/* OVERRIDE Get Started → SHOW LOGIN FIRST */
getStartedBtn.onclick = () => {
  const welcome = document.getElementById('welcomeScreen');
  welcome.classList.add('hide');

  setTimeout(() => {
    welcome.style.display = 'none';
    authScreen.style.display = 'flex';   // <-- ONLY show login screen
  }, 550);
};

/* Switch from sign-in → sign-up */
showSignup.onclick = (e) => {
  e.preventDefault();
  authScreen.style.display = "none";
  signupScreen.style.display = "flex";
};

/* Switch back sign-up → sign-in */
backToLogin.onclick = (e) => {
  e.preventDefault();
  signupScreen.style.display = "none";
  authScreen.style.display = "flex";
};

/* Successful Sign In → show original Step 1 */
signInBtn.onclick = () => {
  authScreen.style.display = "none";
  document.getElementById('appCard').classList.add('show');
  showStep(1);
};

/* Successful Sign Up → auto-login */
signupBtn.onclick = () => {
  signupScreen.style.display = "none";
  document.getElementById('appCard').classList.add('show');
  showStep(1);
};