// Cosmetic catalogue. Prices are in Bolts (earned in-game only - no real money).
// `slot` decides the attachment point on the player model and what can be equipped together.

export const SLOTS = ['hat', 'face', 'head', 'arms', 'back', 'effect'];

export const CATEGORIES = [
  { id: 'hat', label: 'HATS' },
  { id: 'face', label: 'FACE' },
  { id: 'head', label: 'HEAD' },
  { id: 'arms', label: 'ARMS' },
  { id: 'back', label: 'BACK' },
  { id: 'effect', label: 'EFFECTS' },
];

export const COSMETICS = [
  { id: 'hardhat',     name: 'HARD HAT',       slot: 'hat',    price: 60,   level: 1 },
  { id: 'minerlamp',   name: 'MINER HELMET',   slot: 'hat',    price: 220,  level: 3 },
  { id: 'beanie',      name: 'WOOL BEANIE',    slot: 'hat',    price: 90,   level: 1 },
  { id: 'tophat',      name: 'TOP HAT',        slot: 'hat',    price: 450,  level: 6 },
  { id: 'bucket',      name: 'RUSTY BUCKET',   slot: 'hat',    price: 140,  level: 2 },
  { id: 'crown',       name: 'BOLT CROWN',     slot: 'hat',    price: 1500, level: 15 },
  { id: 'goggles',     name: 'SAFETY GOGGLES', slot: 'face',   price: 80,   level: 1 },
  { id: 'shades',      name: 'DARK SHADES',    slot: 'face',   price: 160,  level: 2 },
  { id: 'roundspecs',  name: 'ROUND SPECS',    slot: 'face',   price: 120,  level: 1 },
  { id: 'gasmask',     name: 'GAS MASK',       slot: 'face',   price: 380,  level: 5 },
  { id: 'weldmask',    name: 'WELDING MASK',   slot: 'face',   price: 520,  level: 7 },
  { id: 'headphones',  name: 'EAR DEFENDERS',  slot: 'head',   price: 150,  level: 2 },
  { id: 'antenna',     name: 'RADIO ANTENNA',  slot: 'head',   price: 200,  level: 3 },
  { id: 'bandana',     name: 'RED BANDANA',    slot: 'head',   price: 110,  level: 1 },
  { id: 'wristbands',  name: 'WRIST WRAPS',    slot: 'arms',   price: 70,   level: 1 },
  { id: 'toolwatch',   name: 'TOOL WATCH',     slot: 'arms',   price: 260,  level: 4 },
  { id: 'gauntlets',   name: 'IRON GAUNTLETS', slot: 'arms',   price: 640,  level: 8 },
  { id: 'backpack',    name: 'FIELD PACK',     slot: 'back',   price: 240,  level: 3 },
  { id: 'oresack',     name: 'ORE SACK',       slot: 'back',   price: 180,  level: 2 },
  { id: 'o2tank',      name: 'OXYGEN TANK',    slot: 'back',   price: 420,  level: 6 },
  { id: 'sparks',      name: 'SPARK TRAIL',    slot: 'effect', price: 700,  level: 8 },
  { id: 'embers',      name: 'EMBER AURA',     slot: 'effect', price: 900,  level: 10 },
  { id: 'morkglow',    name: 'MORKITE GLOW',   slot: 'effect', price: 1200, level: 12 },
];

export const COSMETIC_BY_ID = Object.fromEntries(COSMETICS.map((c) => [c.id, c]));

export function sanitizeEquipped(equipped, owned) {
  const out = {};
  for (const slot of SLOTS) {
    const id = equipped && equipped[slot];
    const c = id && COSMETIC_BY_ID[id];
    if (c && c.slot === slot && owned.includes(id)) out[slot] = id;
  }
  return out;
}

export const HEX_RE = /^#[0-9a-fA-F]{6}$/;
