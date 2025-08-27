// --- Client identity (for cooldown enforcement server-side) ---
function getOrCreateClientId() {
  const key = 'pixelplace.clientId';
  let id = localStorage.getItem(key);
  if (!id) {
    id = crypto.randomUUID ? crypto.randomUUID() : (Date.now().toString(36) + Math.random().toString(36).slice(2, 10));
    localStorage.setItem(key, id);
  }
  return id;
}

const clientId = getOrCreateClientId();
const colorPicker = document.getElementById('colorPicker');
const cooldownEl = document.getElementById('cooldown');
const canvas = document.getElementById('board');
const ctx = canvas.getContext('2d', { willReadFrequently: true });
ctx.imageSmoothingEnabled = false;

let width = 100, height = 100;
let cooldownMs = 10_000;
let lastPlacement = 0;
let serverNowAtInit = 0;
let localNowAtInit = 0;

const socket = io({
  auth: { clientId }
});

document.getElementById('clearLocal').addEventListener('click', () => {
  localStorage.removeItem('pixelplace.clientId');
  location.reload();
});

// --- Drawing helpers ---
function hexToRgb(hex) {
  const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(hex);
  if (!m) return [255, 255, 255];
  return [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)];
}

function drawBoard(boardArr) {
  const imageData = ctx.createImageData(width, height);
  const data = imageData.data;
  for (let i = 0; i < boardArr.length; i++) {
    const [r, g, b] = hexToRgb(boardArr[i]);
    const idx = i * 4;
    data[idx] = r;
    data[idx + 1] = g;
    data[idx + 2] = b;
    data[idx + 3] = 255;
  }
  ctx.putImageData(imageData, 0, 0);
}

function setPixel(x, y, color) {
  ctx.fillStyle = color;
  ctx.fillRect(x, y, 1, 1);
}

// --- Cooldown UI ---
function getServerSyncedNow() {
  // Approximate server time using offset captured at init
  const delta = Date.now() - localNowAtInit;
  return serverNowAtInit + delta;
}

function nextAvailableAt() {
  return (lastPlacement || 0) + cooldownMs;
}

function updateCooldownUI() {
  const now = getServerSyncedNow();
  const remaining = Math.max(0, nextAvailableAt() - now);
  if (remaining <= 0) {
    cooldownEl.textContent = 'Ready';
    cooldownEl.style.color = '#8aff8a';
  } else {
    const s = Math.ceil(remaining / 1000);
    cooldownEl.textContent = `Cooldown: ${s}s`;
    cooldownEl.style.color = '#9aa0a6';
  }
}

setInterval(updateCooldownUI, 200);

// --- Socket events ---
socket.on('init', (payload) => {
  width = payload.width;
  height = payload.height;
  cooldownMs = payload.cooldownMs;
  lastPlacement = payload.lastPlacement || 0;
  serverNowAtInit = payload.now;
  localNowAtInit = Date.now();
  drawBoard(payload.board);
  updateCooldownUI();
});

socket.on('pixel_placed', ({ x, y, color, ts }) => {
  setPixel(x, y, color);
  // If this pixel was placed by us, ts is the server time of placement
  // but we can't be sure, so we only update lastPlacement when server sends cooldown event.
});

socket.on('cooldown', ({ remainingMs }) => {
  // Remaining from now; set lastPlacement so that nextAvailableAt matches server
  const now = getServerSyncedNow();
  lastPlacement = now + remainingMs - cooldownMs;
  updateCooldownUI();
});

socket.on('error_msg', (msg) => {
  // Brief UI nudge
  cooldownEl.textContent = msg;
  cooldownEl.style.color = '#ff6b6b';
  setTimeout(updateCooldownUI, 1500);
});

// --- Click to place ---
canvas.addEventListener('click', (e) => {
  const rect = canvas.getBoundingClientRect();
  const scaleX = canvas.width / rect.width;
  const scaleY = canvas.height / rect.height;

  const cx = Math.floor((e.clientX - rect.left) * scaleX);
  const cy = Math.floor((e.clientY - rect.top) * scaleY);

  const now = getServerSyncedNow();
  if (now < nextAvailableAt()) {
    // Let server enforce, but avoid spam
    updateCooldownUI();
    return;
  }

  const color = colorPicker.value || '#000000';
  socket.emit('place_pixel', { x: cx, y: cy, color });
});
