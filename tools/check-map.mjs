import { getFacility } from '../shared/map.js';
const t0 = performance.now();
const F = getFacility();
console.log('build ms', (performance.now()-t0).toFixed(1), 'boxes', F.boxes.length, 'props', F.props.length, 'lights', F.lights.length);
let bad = 0;
for (const e of F.nav.edges) {
  const a = F.nav.nodes[e.a].pos, b = F.nav.nodes[e.b].pos;
  if (e.kind === 'climb') continue;
  for (const h of [0.6, 1.2]) {
    // check along segment with small steps for floor continuity and LOS
    const p0=[a[0],a[1]+h,a[2]], p1=[b[0],b[1]+h,b[2]];
    const hit = F.world.raycast(p0,p1);
    if (hit && !(hit.box.id && hit.box.id.startsWith('door'))) { if (h===1.2){bad++; console.log('NAV LOS fail', e.a, e.b, 'h', h, 't', hit.t.toFixed(2), hit.box.min, hit.box.max);} }
  }
}
for (const o of F.objectSpawns) { if (F.world.pointInside(o.pos, 0.01)) { bad++; console.log('object in solid', o.id, o.type, o.pos); } }
for (const s of F.spawns.lobby) { const p=[s[0],s[1]+1.5,s[2]]; if (F.world.pointInside(p)) { bad++; console.log('spawn in solid', s);} }
for (const t of F.teleports) { const p=[t.pos[0],t.pos[1]+1.4,t.pos[2]]; if (F.world.pointInside(p)) { bad++; console.log('tp in solid', t.id);} const f = F.world.raycast([p[0],p[1],p[2]],[p[0],p[1]-3,p[2]]); console.log('tp', t.id, 'ground below', f? (p[1]-3*f.t).toFixed(2): 'NONE'); }
console.log('bad', bad);
