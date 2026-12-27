import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const L = require('./logic.js');
let pass = 0, fail = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ` got=${JSON.stringify(got)} want=${JSON.stringify(want)}`}`);
  ok ? pass++ : fail++;
};
const sum = a => a.reduce((s, x) => s + x.amountCents, 0);
const byId = a => Object.fromEntries(a.map(x => [x.bucketId, x.amountCents]));
const B = (id, targetCents, weight, filledCents = 0, extra = {}) =>
  ({ id, name: id, targetCents, weight, filledCents, sortOrder: 0, ...extra });

// 1. Brandon's example normalized: 60/20/20/10 (=110) on $110 -> 60/20/20/10 dollars
let buckets = [B('rent', 65000, 60), B('food', 20000, 20), B('gas', 20000, 20), B('self', null, 10)];
eq('normalize 110% weights', byId(L.allocate(buckets, 11000)), { rent: 6000, food: 2000, gas: 2000, self: 1000 });

// 2. Rent fills mid-split: rent needs $50, $200 check, weights 60/20/20/10.
//    Pass1 shares of 200: rent capped 50, excess re-split 20/20/10.
buckets = [B('rent', 65000, 60, 60000), B('food', 30000, 20), B('gas', 30000, 20), B('self', null, 10)];
let a = L.allocate(buckets, 20000);
eq('rent fills mid-split sums', sum(a), 20000);
eq('rent capped at room', byId(a).rent, 5000);
console.log('  mid-split detail', byId(a));

// 3. After rent full, weights renormalize 20/20/10 -> 40/40/20
buckets = [B('rent', 65000, 60, 65000), B('food', 30000, 20), B('gas', 30000, 20), B('self', null, 10)];
eq('post-rent renormalize', byId(L.allocate(buckets, 10000)), { food: 4000, gas: 4000, self: 2000 });

// 4. Rounding: $10.01 across 3 equal buckets sums exactly, largest remainder
buckets = [B('a', null, 1), B('b', null, 1), B('c', null, 1)];
a = L.allocate(buckets, 1001);
eq('rounding sums', sum(a), 1001);
eq('rounding spread <=1c', Math.max(...a.map(x => x.amountCents)) - Math.min(...a.map(x => x.amountCents)) <= 1, true);

// 5. All targeted full, no open bucket -> __extra catches remainder
buckets = [B('rent', 10000, 50, 10000), B('food', 5000, 50, 4000)];
a = L.allocate(buckets, 3000);
eq('extra catches overflow', byId(a), { food: 1000, __extra: 2000 });

// 6. Priority mode fills in order
buckets = [B('rent', 65000, 10, 60000, { sortOrder: 0 }), B('food', 20000, 90, 0, { sortOrder: 1 }), B('self', null, 5, 0, { sortOrder: 2 })];
eq('priority waterfall', byId(L.allocate(buckets, 20000, 'priority')), { rent: 5000, food: 15000 });

// 7. Undo restores filled amounts
buckets = [B('rent', 65000, 60), B('self', null, 40)];
a = L.allocate(buckets, 12345);
const applied = L.applyAllocations(buckets, a);
eq('undo restores', L.undoAllocations(applied, a).map(b => b.filledCents), [0, 0]);

// 8. Rollover: rollover bucket carries (capped), non-rollover sweeps to open bucket
buckets = [
  B('groceries', 20000, 20, 15000, { rollover: true }),
  B('eating', 10000, 10, 8000, { rollover: false }),
  B('rent', 65000, 60, 70000, { rollover: true }),
  B('self', null, 10, 3000),
];
const r = L.rolloverCycle(buckets);
eq('rollover carry+sweep', r.buckets.map(b => b.filledCents), [15000, 0, 70000, 3000 + 8000]);
eq('rollover swept total', r.sweptCents, 8000);

// 9. Zero/negative income -> no allocations
eq('zero income', L.allocate(buckets, 0), []);

// 10. Big refund check $2,500 into off-campus-ish plan sums + caps respected
buckets = [B('rent', 65000, 45), B('groc', 22000, 15), B('eat', 12000, 8), B('gas', 14000, 9),
           B('util', 9000, 7), B('phone', 5500, 4), B('school', 8000, 4), B('save', 7500, 5), B('fun', null, 3)];
a = L.allocate(buckets, 250000);
eq('refund sums', sum(a), 250000);
const after = L.applyAllocations(buckets, a);
eq('refund caps respected', after.every(b => b.targetCents == null || b.filledCents <= b.targetCents), true);
console.log('  refund detail', byId(a));

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
