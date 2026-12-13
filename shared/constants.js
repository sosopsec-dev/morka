// Shared constants used by both the client and the authoritative server.
// Anything that affects validation lives here so both sides agree.

export const PROTOCOL_VERSION = 3;

export const TICK_RATE = 20;                 // server simulation + snapshot rate (Hz)
export const CLIENT_SEND_RATE = 20;          // client pose upload rate (Hz)
export const INTERP_DELAY_MS = 110;          // remote entity interpolation buffer

export const ROOM = {
  DEFAULT_CAPACITY: 10,
  MIN_CAPACITY: 2,
  MAX_CAPACITY: 16,
  CODE_LENGTH: 5,
  RECONNECT_GRACE_MS: 30000,
};

// Locomotion tuning (Gorilla-style). Values are in metres at scale 1.
export const LOCO = {
  HEAD_RADIUS: 0.17,
  HAND_RADIUS: 0.05,
  MAX_ARM_LENGTH: 1.5,
  UNSTICK_DISTANCE: 1.0,
  VELOCITY_HISTORY: 4,
  JUMP_MULTIPLIER: 1.5,
  VELOCITY_LIMIT: 0.25,       // minimum release speed that becomes a jump
  MAX_JUMP_SPEED: 8.5,        // hard cap on release velocity (anti speed exploit)
  MAX_HAND_SPEED: 12,         // cap on body speed while pushing with hands
  GRAVITY: -9.81,
  AIR_DRAG: 0.08,
  SURFACE_FRICTION: 0.97,
  // Server-side validation ceiling for any non-owner, non-teleported movement.
  SERVER_MAX_SPEED: 15.0,
};

export const BODY_SCALES = { TINY: 0.1, MINI: 0.25, SMALL: 0.5, SHORT: 0.75, NORMAL: 1, BIG: 1.5, GIANT: 2 };
export const MIN_SCALE = 0.1;
export const MAX_SCALE = 3;

// Monster definitions shared between AI (server) and visuals (client).
export const MONSTERS = {
  crawler: {
    label: 'THE CRAWLER',
    walkSpeed: 2.1, runSpeed: 5.6, turnRate: 7.0, accel: 14,
    hearing: 1.35, sightRange: 11, sightFov: 1.9, catchRange: 1.1,
    searchTime: 14, idleTime: [1, 3.5], loseSightTime: 3.0, canClimb: true,
    eyeHeight: 0.75, armScale: 1.25, speedScale: 1.12, viewScale: 0.7,
  },
  brute: {
    label: 'THE BRUTE',
    walkSpeed: 1.25, runSpeed: 3.6, turnRate: 2.2, accel: 4.5,
    hearing: 0.85, sightRange: 18, sightFov: 1.4, catchRange: 1.7,
    searchTime: 20, idleTime: [3, 7], loseSightTime: 5.0, canClimb: false,
    eyeHeight: 2.2, armScale: 1.35, speedScale: 0.85, viewScale: 1.3,
  },
  shifter: {
    label: 'THE SHIFTER',
    walkSpeed: 2.0, runSpeed: 4.8, turnRate: 5.0, accel: 10,
    hearing: 1.0, sightRange: 14, sightFov: 1.6, catchRange: 1.0,
    searchTime: 12, idleTime: [1, 3], loseSightTime: 3.0, canClimb: true,
    eyeHeight: 2.05, armScale: 1.45, speedScale: 1.12, viewScale: 1.35,
  },
};

export const ORES = {
  coal:    { label: 'COAL',    hp: 6,  chunks: 3, bolts: 2,  xp: 4,  color: 0x2a2a2e, glow: 0x000000, respawn: 70 },
  iron:    { label: 'IRON',    hp: 9,  chunks: 3, bolts: 4,  xp: 7,  color: 0x9a6a4a, glow: 0x000000, respawn: 90 },
  copper:  { label: 'COPPER',  hp: 10, chunks: 3, bolts: 6,  xp: 9,  color: 0xc8743a, glow: 0x000000, respawn: 110 },
  morkite: { label: 'MORKITE', hp: 16, chunks: 2, bolts: 18, xp: 22, color: 0x8a4cff, glow: 0x6a2cff, respawn: 180 },
};

export const MOD_PERMS = ['viewPlayers', 'mute', 'warn', 'kick', 'viewReports', 'spectate', 'viewHistory'];
export const DEFAULT_MOD_PERMS = { viewPlayers: true, mute: true, warn: true, kick: false, viewReports: true, spectate: false, viewHistory: true };

export const ROUND = {
  PREP_SECONDS: 15,
  DEFAULT_ROUND_SECONDS: 300,
  MIN_ROUND_SECONDS: 60,
  MAX_ROUND_SECONDS: 900,
  MIN_PLAYERS: 2,
  RESULTS_SECONDS: 10,
};

export const WARNINGS = [
  'PLEASE BE RESPECTFUL',
  'STOP SPAMMING VOICE CHAT',
  'NO GRIEFING OTHER PLAYERS',
  'INAPPROPRIATE NAME - CHANGE IT',
  'FINAL WARNING BEFORE KICK',
];

export const TEMP_BAN_DURATIONS = [
  { label: '10 MIN', ms: 10 * 60e3 },
  { label: '1 HOUR', ms: 60 * 60e3 },
  { label: '1 DAY', ms: 24 * 60 * 60e3 },
  { label: '7 DAYS', ms: 7 * 24 * 60 * 60e3 },
];

export function xpForLevel(level) { return 100 + (level - 1) * 60; }

export const COLOR_PRESETS = [
  '#2b2b30', '#8a1f1f', '#1f3f8a', '#1f7a2a', '#6a3a8a', '#b8862a',
  '#5a5a62', '#c45a1a', '#1a7a7a', '#d8d8d8', '#3a2a1a', '#a02a6a',
];

export const NAME_RULE = /^[A-Z0-9_]{3,12}$/;
