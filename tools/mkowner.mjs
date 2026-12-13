// Dev helper: create an account in the given DB and print its id + token (for local owner testing).
import { Store } from '../server/db.js';
const s = new Store(process.argv[2]);
const { token, account } = s.createAccount(process.argv[3] || 'DEVOWNER');
console.log(JSON.stringify({ id: account.id, token }));
