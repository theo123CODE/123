// ============================================
// SlitherClone - Shared Constants
// Used by both server and client
// ============================================

export const ARENA = {
  WIDTH: 4000,
  HEIGHT: 4000,
};

export const SNAKE = {
  INITIAL_LENGTH: 10,
  SEGMENT_SPACING: 12,
  HEAD_RADIUS: 14,
  BODY_RADIUS: 12,
  BASE_SPEED: 3.5,
  BOOST_SPEED: 6,
  TURN_RATE: 0.12,          // radians per frame – how fast the snake can turn
  GROWTH_PER_FOOD: 2,       // segments gained per food eaten
};

export const FOOD = {
  RADIUS: 6,
  COUNT: 500,               // number of food orbs on the map at any time
  DEATH_DROP_RATIO: 0.6,    // fraction of segments converted to food on death
};

export const TICK_RATE = 60;                    // server ticks per second
export const TICK_INTERVAL = 1000 / TICK_RATE;  // ~16.67 ms

export const COLORS = {
  SNAKES: [
    '#FF4136', '#FF851B', '#FFDC00', '#2ECC40',
    '#0074D9', '#B10DC9', '#F012BE', '#01FF70',
    '#7FDBFF', '#39CCCC', '#3D9970', '#FF6347',
  ],
  FOOD: [
    '#FF6B6B', '#C0392B', '#F39C12', '#F1C40F',
    '#2ECC71', '#1ABC9C', '#3498DB', '#9B59B6',
    '#E91E63', '#00BCD4',
  ],
  BACKGROUND: '#0a0a2e',
  GRID: '#151545',
};
