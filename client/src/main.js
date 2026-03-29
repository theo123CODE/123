// ============================================
// SlitherClone – Client Renderer & Input
// ============================================

import { io } from 'socket.io-client';
import { ARENA, SNAKE, COLORS } from '../../shared/constants.js';

// ── DOM refs ────────────────────────────────────────────────────────────

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const minimapCanvas = document.getElementById('minimap');
const minimapCtx = minimapCanvas.getContext('2d');

const joinScreen = document.getElementById('join-screen');
const deathScreen = document.getElementById('death-screen');
const nameInput = document.getElementById('name-input');
const playBtn = document.getElementById('play-btn');
const respawnBtn = document.getElementById('respawn-btn');
const scoreEl = document.getElementById('score');
const lengthEl = document.getElementById('length');
const deathScoreEl = document.getElementById('death-score');
const lbList = document.getElementById('lb-list');

// ── State ───────────────────────────────────────────────────────────────

let socket = null;
let myId = null;
let gameState = { snakes: [], food: [] };
let prevState = null;
let stateTimestamp = 0;
let prevStateTimestamp = 0;
let mouseAngle = 0;
let boosting = false;

// Camera follows the player's head with smooth lerp
const camera = { x: ARENA.WIDTH / 2, y: ARENA.HEIGHT / 2 };

// ── Canvas resize ───────────────────────────────────────────────────────

function resize() {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
}
window.addEventListener('resize', resize);
resize();

// ── Socket connection ───────────────────────────────────────────────────

function connect() {
  socket = io(window.location.origin.replace(':5173', ':3000'));

  socket.on('welcome', ({ id }) => {
    myId = id;
    joinScreen.style.display = 'none';
    deathScreen.style.display = 'none';
  });

  socket.on('state', (state) => {
    prevState = gameState;
    prevStateTimestamp = stateTimestamp;
    gameState = state;
    stateTimestamp = performance.now();
  });

  socket.on('dead', ({ score }) => {
    deathScoreEl.textContent = score;
    deathScreen.style.display = 'flex';
  });
}

// ── Input ───────────────────────────────────────────────────────────────

canvas.addEventListener('mousemove', (e) => {
  const cx = canvas.width / 2;
  const cy = canvas.height / 2;
  mouseAngle = Math.atan2(e.clientY - cy, e.clientX - cx);
});

canvas.addEventListener('mousedown', () => { boosting = true; });
canvas.addEventListener('mouseup', () => { boosting = false; });

// Touch support
canvas.addEventListener('touchmove', (e) => {
  e.preventDefault();
  const touch = e.touches[0];
  const cx = canvas.width / 2;
  const cy = canvas.height / 2;
  mouseAngle = Math.atan2(touch.clientY - cy, touch.clientX - cx);
}, { passive: false });
canvas.addEventListener('touchstart', () => { boosting = true; });
canvas.addEventListener('touchend', () => { boosting = false; });

// Send input to server at ~30Hz
setInterval(() => {
  if (socket && myId) {
    socket.emit('input', { angle: mouseAngle, boosting });
  }
}, 33);

// ── Join / Respawn ──────────────────────────────────────────────────────

function join() {
  const name = nameInput.value.trim() || 'Player';
  if (!socket) connect();
  socket.emit('join', { name });
}

playBtn.addEventListener('click', join);
nameInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') join(); });
respawnBtn.addEventListener('click', () => {
  const name = nameInput.value.trim() || 'Player';
  socket.emit('respawn', { name });
});

// ── Interpolation helper ────────────────────────────────────────────────
// Lerps between the previous server state and the current one based on
// elapsed time, producing smooth motion between network ticks.

function lerpPos(prev, curr, t) {
  if (!prev) return curr;
  return {
    x: prev.x + (curr.x - prev.x) * t,
    y: prev.y + (curr.y - prev.y) * t,
  };
}

function getInterpolatedSnakes() {
  if (!prevState || prevStateTimestamp === stateTimestamp) return gameState.snakes;

  const elapsed = performance.now() - stateTimestamp;
  const frameDuration = stateTimestamp - prevStateTimestamp;
  const t = Math.min(elapsed / frameDuration, 1);

  return gameState.snakes.map((snake) => {
    const prevSnake = prevState.snakes.find(s => s.id === snake.id);
    if (!prevSnake) return snake;
    return {
      ...snake,
      segments: snake.segments.map((seg, i) => {
        const prevSeg = prevSnake.segments[i];
        return lerpPos(prevSeg, seg, t);
      }),
    };
  });
}

// ── Rendering ───────────────────────────────────────────────────────────

function drawGrid() {
  const gridSize = 50;
  ctx.strokeStyle = COLORS.GRID;
  ctx.lineWidth = 1;

  const startX = -camera.x % gridSize;
  const startY = -camera.y % gridSize;

  for (let x = startX; x < canvas.width; x += gridSize) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, canvas.height);
    ctx.stroke();
  }
  for (let y = startY; y < canvas.height; y += gridSize) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(canvas.width, y);
    ctx.stroke();
  }
}

function drawArenaBorder() {
  ctx.strokeStyle = '#FF4136';
  ctx.lineWidth = 4;
  ctx.strokeRect(
    -camera.x + canvas.width / 2,
    -camera.y + canvas.height / 2,
    ARENA.WIDTH,
    ARENA.HEIGHT,
  );
}

function drawFood(food) {
  const offsetX = canvas.width / 2 - camera.x;
  const offsetY = canvas.height / 2 - camera.y;

  for (const f of food) {
    const sx = f.x + offsetX;
    const sy = f.y + offsetY;
    // Cull off-screen food
    if (sx < -20 || sx > canvas.width + 20 || sy < -20 || sy > canvas.height + 20) continue;

    ctx.beginPath();
    ctx.arc(sx, sy, 6, 0, Math.PI * 2);
    ctx.fillStyle = f.color;
    ctx.fill();
    // Glow effect
    ctx.shadowColor = f.color;
    ctx.shadowBlur = 10;
    ctx.fill();
    ctx.shadowBlur = 0;
  }
}

function drawSnake(snake) {
  const offsetX = canvas.width / 2 - camera.x;
  const offsetY = canvas.height / 2 - camera.y;
  const segs = snake.segments;
  if (!segs || segs.length === 0) return;

  // Draw body segments from tail to head so head renders on top
  for (let i = segs.length - 1; i >= 0; i--) {
    const seg = segs[i];
    const sx = seg.x + offsetX;
    const sy = seg.y + offsetY;

    const isHead = i === 0;
    const radius = isHead ? SNAKE.HEAD_RADIUS : SNAKE.BODY_RADIUS;

    // Alternating segment brightness for a striped look
    const bright = i % 2 === 0;
    ctx.beginPath();
    ctx.arc(sx, sy, radius, 0, Math.PI * 2);
    ctx.fillStyle = bright ? snake.color : darkenColor(snake.color, 0.7);
    ctx.fill();

    // Outline
    ctx.strokeStyle = 'rgba(0,0,0,0.3)';
    ctx.lineWidth = 1.5;
    ctx.stroke();

    // Eyes on head
    if (isHead && segs.length > 1) {
      const angle = Math.atan2(segs[0].y - segs[1].y, segs[0].x - segs[1].x);
      const eyeOffset = radius * 0.5;
      for (const side of [-1, 1]) {
        const ex = sx + Math.cos(angle + side * 0.5) * eyeOffset;
        const ey = sy + Math.sin(angle + side * 0.5) * eyeOffset;
        ctx.beginPath();
        ctx.arc(ex, ey, 4, 0, Math.PI * 2);
        ctx.fillStyle = '#fff';
        ctx.fill();
        ctx.beginPath();
        ctx.arc(ex + Math.cos(angle) * 1.5, ey + Math.sin(angle) * 1.5, 2, 0, Math.PI * 2);
        ctx.fillStyle = '#000';
        ctx.fill();
      }
    }
  }

  // Name label above head
  const head = segs[0];
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 13px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(snake.name, head.x + offsetX, head.y + offsetY - SNAKE.HEAD_RADIUS - 8);
}

function darkenColor(hex, factor) {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  return `rgb(${Math.floor(r * factor)},${Math.floor(g * factor)},${Math.floor(b * factor)})`;
}

function drawMinimap(snakes) {
  const mw = minimapCanvas.width;
  const mh = minimapCanvas.height;
  minimapCtx.clearRect(0, 0, mw, mh);
  minimapCtx.fillStyle = 'rgba(10,10,46,0.8)';
  minimapCtx.fillRect(0, 0, mw, mh);

  // Draw food as tiny dots
  for (const f of gameState.food) {
    const mx = (f.x / ARENA.WIDTH) * mw;
    const my = (f.y / ARENA.HEIGHT) * mh;
    minimapCtx.fillStyle = 'rgba(255,255,255,0.15)';
    minimapCtx.fillRect(mx, my, 1, 1);
  }

  // Draw snakes
  for (const s of snakes) {
    const head = s.segments[0];
    const mx = (head.x / ARENA.WIDTH) * mw;
    const my = (head.y / ARENA.HEIGHT) * mh;
    minimapCtx.beginPath();
    minimapCtx.arc(mx, my, s.id === myId ? 4 : 2, 0, Math.PI * 2);
    minimapCtx.fillStyle = s.color;
    minimapCtx.fill();
  }

  // Viewport indicator
  minimapCtx.strokeStyle = 'rgba(255,255,255,0.4)';
  minimapCtx.lineWidth = 1;
  const vx = ((camera.x - canvas.width / 2) / ARENA.WIDTH) * mw;
  const vy = ((camera.y - canvas.height / 2) / ARENA.HEIGHT) * mh;
  const vw = (canvas.width / ARENA.WIDTH) * mw;
  const vh = (canvas.height / ARENA.HEIGHT) * mh;
  minimapCtx.strokeRect(vx, vy, vw, vh);
}

function updateHUD(snakes) {
  const me = snakes.find(s => s.id === myId);
  if (me) {
    scoreEl.textContent = me.score;
    lengthEl.textContent = me.segments.length;
  }

  // Leaderboard: top 5 by score
  const sorted = [...snakes].sort((a, b) => b.score - a.score).slice(0, 5);
  lbList.innerHTML = sorted
    .map((s, i) => `<div style="color:${s.color}">${i + 1}. ${s.name}: ${s.score}</div>`)
    .join('');
}

// ── Main render loop ────────────────────────────────────────────────────

function render() {
  requestAnimationFrame(render);

  const snakes = getInterpolatedSnakes();

  // Update camera to follow our snake
  const me = snakes.find(s => s.id === myId);
  if (me && me.segments.length > 0) {
    const head = me.segments[0];
    camera.x += (head.x - camera.x) * 0.1;
    camera.y += (head.y - camera.y) * 0.1;
  }

  // Clear
  ctx.fillStyle = COLORS.BACKGROUND;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  drawGrid();
  drawArenaBorder();
  drawFood(gameState.food);

  // Draw other snakes first, then the player on top
  for (const s of snakes) {
    if (s.id !== myId) drawSnake(s);
  }
  if (me) drawSnake(me);

  drawMinimap(snakes);
  updateHUD(snakes);
}

requestAnimationFrame(render);
