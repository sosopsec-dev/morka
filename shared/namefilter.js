// Player-name validation + basic profanity filtering (leetspeak normalised).
// Deliberately conservative: unknown names pass, matches are rejected outright.
import { NAME_RULE } from './constants.js';

const BLOCKED = [
  'fuck', 'shit', 'bitch', 'cunt', 'nigg', 'nigga', 'fag', 'retard', 'whore', 'slut', 'rape', 'nazi', 'hitler',
  'penis', 'vagina', 'porn', 'sex', 'dick', 'cock', 'pussy', 'kys', 'killyourself', 'admin', 'owner', 'moderator', 'morkastaff',
];
const LEET = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '8': 'b', '9': 'g', '@': 'a', '$': 's', '_': '' };

export function normaliseName(raw) {
  return String(raw || '').toUpperCase().replace(/[^A-Z0-9_]/g, '').slice(0, 12);
}

export function checkName(raw) {
  const name = normaliseName(raw);
  if (!NAME_RULE.test(name)) return { ok: false, reason: 'NAME MUST BE 3-12 LETTERS/NUMBERS' };
  const flat = name.toLowerCase().split('').map((c) => LEET[c] ?? c).join('').replace(/(.)\1+/g, '$1');
  for (const w of BLOCKED) if (flat.includes(w.replace(/(.)\1+/g, '$1'))) return { ok: false, reason: 'NAME NOT ALLOWED' };
  return { ok: true, name };
}
