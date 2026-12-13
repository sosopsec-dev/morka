// Grabbable object definitions (physics proxy radius, mass, behaviour flags).
export const OBJECT_TYPES = {
  pickaxe: { radius: 0.12, mass: 1.4, tool: true, grabOffset: 0.0, label: 'PICKAXE' },
  ore:     { radius: 0.13, mass: 0.9, label: 'ORE' },
  fuse:    { radius: 0.08, mass: 0.3, label: 'FUSE' },
  supply:  { radius: 0.32, mass: 6.0, heavy: true, label: 'SUPPLY CRATE' },
  barrel:  { radius: 0.36, mass: 12.0, heavy: true, label: 'BARREL' },
  can:     { radius: 0.06, mass: 0.2, label: 'CAN' },
};

// Max release speed scales down with mass (heavy things can't be hurled across the map).
export function maxThrowSpeed(type) {
  const m = OBJECT_TYPES[type]?.mass ?? 1;
  return Math.min(14, 9 / Math.sqrt(Math.max(0.2, m)) + 2);
}

// Pickaxe head offset in the object's local frame (handle along -Y, head at +Y).
export const PICKAXE_HEAD = [0, 0.36, 0];
