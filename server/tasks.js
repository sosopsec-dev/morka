// Facility task + economy definitions (server side).
export const TASK_DEFS = {
  power:   { label: 'RESTORE POWER',     desc: 'FLIP ALL 3 BREAKERS IN MAINTENANCE',        xp: 40, bolts: 15, where: 'maintenance' },
  crusher: { label: 'START THE CRUSHER', desc: 'PULL THE CRUSHER LEVER IN PROCESSING',      xp: 20, bolts: 6,  where: 'processing' },
  deliver: { label: 'DELIVER ORE',       desc: 'MINE ORE AND DROP 5 IN THE ORE INTAKE',      xp: 60, bolts: 25, where: 'mining', goal: 5 },
  fuse:    { label: 'REPLACE FUSE',      desc: 'CARRY A FUSE FROM STORAGE TO THE FUSE BOX',  xp: 50, bolts: 20, where: 'storage' },
  supply:  { label: 'SHIP SUPPLIES',     desc: 'CARRY A SUPPLY CRATE TO THE PROCESSING DOCK', xp: 50, bolts: 20, where: 'storage' },
  vents:   { label: 'PURGE VENTS',       desc: 'TURN THE VENT VALVE IN MAINTENANCE 2 TIMES',  xp: 30, bolts: 10, where: 'maintenance', goal: 720 },
  morkite: { label: 'RARE FIND',         desc: 'PROCESS 1 PURPLE MORKITE ORE',              xp: 80, bolts: 40, where: 'mining', goal: 1 },
};

export const ACHIEVEMENTS = {
  firstOre:   { label: 'FIRST ORE',        bolts: 25 },
  firstTask:  { label: 'TEAM PLAYER',      bolts: 25 },
  survivor:   { label: 'SURVIVOR',         bolts: 50 },
  hunter:     { label: 'HUNTER',           bolts: 50 },
  escaped:    { label: 'GOING UP',         bolts: 40 },
  level5:     { label: 'LEVEL 5',          bolts: 100 },
  level10:    { label: 'LEVEL 10',         bolts: 250 },
  morkite:    { label: 'PURPLE HAZE',      bolts: 60 },
};
