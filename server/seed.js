/**
 * Seed a demo account so the app shows real data the moment it starts.
 *
 * Run directly:  node server/seed.js
 * Idempotent: if the demo user already exists, it leaves the database alone.
 */
import {
  db,
  transaction,
  publicUser,
  findUserByEmail,
  getHoldings,
  credit,
  addHolding,
  logTransaction,
  toPaise,
} from './db.js';
import { generateSalt, hashPassword } from './auth.js';

export const DEMO_EMAIL = 'demo@algotrade.test';
export const DEMO_PASSWORD = 'demo1234';

const USD_TO_INR = Number(process.env.VITE_USD_TO_INR_RATE) || 83;

/** Static prices for seeding only; live prices come from CoinGecko at runtime. */
const SEED_PRICES = {
  bitcoin: 61000,
  ethereum: 3000,
  solana: 145,
};

export function seedDemoUser() {
  const existing = findUserByEmail(DEMO_EMAIL);
  if (existing) {
    return { user: publicUser(existing), holdings: getHoldings(existing.id), created: false };
  }

  const userId = transaction(() => {
    const salt = generateSalt();
    const inserted = db
      .prepare('INSERT INTO users (name, email, initials, salt, password_hash, wallet_address) VALUES (?, ?, ?, ?, ?, ?)')
      .run('Demo Trader', DEMO_EMAIL, 'DT', salt, hashPassword(DEMO_PASSWORD, salt), '0x' + 'a'.repeat(40));
    const id = Number(inserted.lastInsertRowid);

    // Fund the wallet, then a few buys and one partial sell so the
    // Analytics page has realized and unrealized P&L to show.
    credit(id, toPaise(25000));
    logTransaction({ userId: id, type: 'upi', coinId: 'INR', coinAmount: 0, inrPaise: toPaise(25000), note: 'demo@ybl' });

    for (const [coinId, usd] of Object.entries(SEED_PRICES)) {
      const spendInr = coinId === 'bitcoin' ? 6000 : coinId === 'ethereum' ? 4000 : 2500;
      const units = Number(((spendInr / (usd * USD_TO_INR)).toFixed(10)));
      credit(id, -toPaise(spendInr));
      addHolding(id, coinId, units);
      logTransaction({ userId: id, type: 'buy', coinId, coinAmount: units, inrPaise: toPaise(spendInr), priceUsd: usd });
    }

    // Sell a quarter of the SOL holding to create a realized P&L row.
    const solUnits = Number(((2500 / (SEED_PRICES.solana * USD_TO_INR)).toFixed(10)));
    const soldUnits = Number((solUnits * 0.25).toFixed(10));
    db.prepare('UPDATE holdings SET amount = MAX(0, amount - ?) WHERE user_id = ? AND coin_id = ?').run(soldUnits, id, 'solana');
    credit(id, toPaise(700));
    logTransaction({ userId: id, type: 'sell', coinId: 'solana', coinAmount: soldUnits, inrPaise: toPaise(700), priceUsd: SEED_PRICES.solana });

    return id;
  });

  const user = publicUser(db.prepare('SELECT * FROM users WHERE id = ?').get(userId));
  return { user, holdings: getHoldings(userId), created: true };
}

// Run directly (node server/seed.js)
if (process.argv[1] && process.argv[1].endsWith('seed.js')) {
  const { user, holdings, created } = seedDemoUser();
  console.log(created ? 'Demo account created.' : 'Demo account already present.');
  console.log(`  email:    ${user.email}`);
  console.log(`  password: ${DEMO_PASSWORD}`);
  console.log(`  balance:  ₹${user.inrBalance.toLocaleString('en-IN')}`);
  console.log('  holdings:', holdings);
}
