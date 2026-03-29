// ============================================
// SlitherClone – Authoritative Game Server
// ============================================

import express from 'express';
import { createServer } from 'http';
import { Server } from 'socket.io';
import {
  ARENA, SNAKE, FOOD, TICK_RATE, TICK_INTERVAL, COLORS,
} from '../shared/constants.js';

// ── Express + Socket.io setup ───────────────────────────────────────────

const app = express();
const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: { origin: '*' },
});

// ── Game State ──────────────────────────────────────────────────────────

const players = new Map();   // socketId → Snake
let foodItems = [];          // { id, x, y, color }
let nextFoodId = 0;

// ── Helpers ─────────────────────────────────────────────────────────────

function randomInArena(margin = 100) {
  return {
    x: margin + Math.random() * (ARENA.WIDTH - margin * 2),
    y: margin + Math.random() * (ARENA.HEIGHT - margin * 2),
  };
}

function pickColor() {
  return COLORS.SNAKES[Math.floor(Math.random() * COLORS.SNAKES.length)];
}

function pickFoodColor() {
  return COLORS.FOOD[Math.floor(Math.random() * COLORS.FOOD.length)];
}

function spawnFood(x, y) {
  const pos = (x !== undefined && y !== undefined) ? { x, y } : randomInArena(50);
  const food = { id: nextFoodId++, ...pos, color: pickFoodColor() };
  foodItems.push(food);
  return food;
}

// Populate initial food
for (let i = 0; i < FOOD.COUNT; i++) spawnFood();

// ── Snake factory ───────────────────────────────────────────────────────

function createSnake(id, name) {
  const pos = randomInArena(200);
  const angle = Math.random() * Math.PI * 2;
  const segments = [];
  for (let i = 0; i < SNAKE.INITIAL_LENGTH; i++) {
    segments.push({
      x: pos.x - Math.cos(angle) * i * SNAKE.SEGMENT_SPACING,
      y: pos.y - Math.sin(angle) * i * SNAKE.SEGMENT_SPACING,
    });
  }
  return {
    id,
    name: name || `Player ${id.slice(0, 4)}`,
    color: pickColor(),
    angle,
    targetAngle: angle,
    boosting: false,
    segments,
    alive: true,
    score: 0,
  };
}

// ── Physics: Smooth segment following ───────────────────────────────────
// Each segment lerps toward the previous one, maintaining SEGMENT_SPACING.
// This produces the signature "slinky" tail effect.

function moveSnake(snake) {
  if (!snake.alive) return;

  const speed = snake.boosting ? SNAKE.BOOST_SPEED : SNAKE.BASE_SPEED;

  // Smoothly rotate toward target angle
  let diff = snake.targetAngle - snake.angle;
  // Normalize to [-PI, PI]
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  snake.angle += Math.sign(diff) * Math.min(Math.abs(diff), SNAKE.TURN_RATE);

  // Move head
  const head = snake.segments[0];
  head.x += Math.cos(snake.angle) * speed;
  head.y += Math.sin(snake.angle) * speed;

  // Clamp head within arena
  head.x = Math.max(0, Math.min(ARENA.WIDTH, head.x));
  head.y = Math.max(0, Math.min(ARENA.HEIGHT, head.y));

  // Each subsequent segment follows the one in front of it
  for (let i = 1; i < snake.segments.length; i++) {
    const prev = snake.segments[i - 1];
    const cur = snake.segments[i];
    const dx = prev.x - cur.x;
    const dy = prev.y - cur.y;
    const dist = Math.sqrt(dx * dx + dy * dy);
    if (dist > SNAKE.SEGMENT_SPACING) {
      const ratio = SNAKE.SEGMENT_SPACING / dist;
      cur.x = prev.x - dx * ratio;
      cur.y = prev.y - dy * ratio;
    }
  }

  // Lose segments while boosting (trading length for speed)
  if (snake.boosting && snake.segments.length > SNAKE.INITIAL_LENGTH) {
    if (Math.random() < 0.3) {
      const tail = snake.segments.pop();
      spawnFood(tail.x, tail.y);
    }
  }
}

// ── Collision detection ─────────────────────────────────────────────────

function checkFoodCollisions(snake) {
  if (!snake.alive) return;
  const head = snake.segments[0];
  const eatRadius = SNAKE.HEAD_RADIUS + FOOD.RADIUS;

  for (let i = foodItems.length - 1; i >= 0; i--) {
    const f = foodItems[i];
    const dx = head.x - f.x;
    const dy = head.y - f.y;
    if (dx * dx + dy * dy < eatRadius * eatRadius) {
      foodItems.splice(i, 1);
      snake.score += 1;
      // Grow: add segments at the tail
      const tail = snake.segments[snake.segments.length - 1];
      for (let g = 0; g < SNAKE.GROWTH_PER_FOOD; g++) {
        snake.segments.push({ x: tail.x, y: tail.y });
      }
      // Replace the eaten food elsewhere
      spawnFood();
    }
  }
}

function checkSnakeCollisions() {
  const allSnakes = [...players.values()].filter(s => s.alive);

  for (const snake of allSnakes) {
    const head = snake.segments[0];

    // Check against every other snake's body
    for (const other of allSnakes) {
      if (other.id === snake.id) continue;
      // Start from segment index 1 to skip the other snake's head
      for (let i = 1; i < other.segments.length; i++) {
        const seg = other.segments[i];
        const dx = head.x - seg.x;
        const dy = head.y - seg.y;
        const hitDist = SNAKE.HEAD_RADIUS + SNAKE.BODY_RADIUS;
        if (dx * dx + dy * dy < hitDist * hitDist) {
          killSnake(snake);
          other.score += Math.floor(snake.segments.length / 2);
          break;
        }
      }
      if (!snake.alive) break;
    }

    // Arena boundary death
    if (head.x <= 0 || head.x >= ARENA.WIDTH || head.y <= 0 || head.y >= ARENA.HEIGHT) {
      killSnake(snake);
    }
  }
}

function killSnake(snake) {
  snake.alive = false;
  // Drop food along the body
  const dropCount = Math.floor(snake.segments.length * FOOD.DEATH_DROP_RATIO);
  for (let i = 0; i < dropCount; i++) {
    const seg = snake.segments[Math.floor(i * snake.segments.length / dropCount)];
    spawnFood(seg.x + (Math.random() - 0.5) * 10, seg.y + (Math.random() - 0.5) * 10);
  }
  // Notify the dead player
  io.to(snake.id).emit('dead', { killer: null, score: snake.score });
}

// ── Game Loop (authoritative, fixed timestep) ───────────────────────────

function tick() {
  for (const snake of players.values()) {
    moveSnake(snake);
    checkFoodCollisions(snake);
  }
  checkSnakeCollisions();

  // Build state snapshot
  const snakesData = [];
  for (const s of players.values()) {
    if (!s.alive) continue;
    snakesData.push({
      id: s.id,
      name: s.name,
      color: s.color,
      segments: s.segments,
      score: s.score,
    });
  }

  // Broadcast to all clients
  io.emit('state', {
    snakes: snakesData,
    food: foodItems,
  });
}

setInterval(tick, TICK_INTERVAL);

// ── Socket.io connection handling ───────────────────────────────────────

io.on('connection', (socket) => {
  console.log(`[+] Player connected: ${socket.id}`);

  socket.on('join', ({ name }) => {
    const snake = createSnake(socket.id, name);
    players.set(socket.id, snake);
    socket.emit('welcome', {
      id: socket.id,
      arena: ARENA,
      snake: SNAKE,
    });
    console.log(`[*] ${snake.name} joined the game`);
  });

  // Client sends the angle toward which the mouse is pointing
  socket.on('input', ({ angle, boosting }) => {
    const snake = players.get(socket.id);
    if (!snake || !snake.alive) return;
    snake.targetAngle = angle;
    snake.boosting = !!boosting;
  });

  // Player requests respawn after death
  socket.on('respawn', ({ name }) => {
    const snake = createSnake(socket.id, name);
    players.set(socket.id, snake);
    socket.emit('welcome', {
      id: socket.id,
      arena: ARENA,
      snake: SNAKE,
    });
  });

  socket.on('disconnect', () => {
    const snake = players.get(socket.id);
    if (snake && snake.alive) killSnake(snake);
    players.delete(socket.id);
    console.log(`[-] Player disconnected: ${socket.id}`);
  });
});

// ── Start ───────────────────────────────────────────────────────────────

const PORT = process.env.PORT || 3000;
httpServer.listen(PORT, () => {
  console.log(`SlitherClone server running on http://localhost:${PORT}`);
});
