import express from 'express';
import http from 'http';
import { Server } from 'socket.io';

const app = express();
const server = http.createServer(app);
const io = new Server(server);

const PORT = process.env.PORT || 3000;

// --- Serve static files ---
app.use(express.static('public'));

// --- Board state (100x100), hex colors like "#FFFFFF" ---
const WIDTH = 100;
const HEIGHT = 100;
const PIXELS = WIDTH * HEIGHT;
const DEFAULT_COLOR = '#FFFFFF';
const board = new Array(PIXELS).fill(DEFAULT_COLOR);

// --- Cooldown management ---
const COOLDOWN_MS = 10_000;
const lastPlacement = new Map(); // key: clientId, value: timestamp ms

// --- Helpers ---
const isValidColor = (c) => /^#[0-9a-fA-F]{6}$/.test(c);
const inBounds = (x, y) =>
  Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < WIDTH && y < HEIGHT;

io.on('connection', (socket) => {
  // Expect clientId in auth (from localStorage); fallback to socket.id if absent
  const clientId =
    (socket.handshake.auth && socket.handshake.auth.clientId) || socket.id;

  // Send initial board snapshot
  socket.emit('init', {
    width: WIDTH,
    height: HEIGHT,
    board, // array of hex strings
    cooldownMs: COOLDOWN_MS,
    now: Date.now(),
    lastPlacement: lastPlacement.get(clientId) || 0
  });

  socket.on('place_pixel', ({ x, y, color }) => {
    try {
      if (!inBounds(x, y)) {
        socket.emit('error_msg', 'Out of bounds.');
        return;
      }
      if (!isValidColor(color)) {
        socket.emit('error_msg', 'Invalid color format. Use #RRGGBB.');
        return;
      }

      const now = Date.now();
      const last = lastPlacement.get(clientId) || 0;
      const remaining = COOLDOWN_MS - (now - last);

      if (remaining > 0) {
        socket.emit('cooldown', { remainingMs: remaining });
        return;
      }

      const idx = y * WIDTH + x;
      board[idx] = color;
      lastPlacement.set(clientId, now);

      // Broadcast to everyone
      io.emit('pixel_placed', { x, y, color, ts: now });

      // Inform the placer about new cooldown
      socket.emit('cooldown', { remainingMs: COOLDOWN_MS });
    } catch (e) {
      socket.emit('error_msg', 'Internal error placing pixel.');
    }
  });
});

server.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});

