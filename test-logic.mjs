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

// 11. Family covers part: Rent $650, Mom covers $400 -> student target $250,
//     waterfall caps rent at $250 and overflow re-splits.
buckets = [
  B('rent', 65000, 60, 0, { cover: { type: 'family_part', helperName: 'Mom', coverCents: 40000 } }),
  B('food', 30000, 20), B('self', null, 20),
];
eq('partial cover student target', L.coverInfo(buckets[0]).studentTargetCents, 25000);
eq('partial cover covered amount', L.coverInfo(buckets[0]).coveredCents, 40000);
a = L.allocate(buckets, 100000);
eq('partial cover rent capped at student part', byId(a).rent, 25000);
eq('partial cover sums', sum(a), 100000);

// 12. Family covers part by percent: 50% of $650 -> student owes $325.
buckets = [B('rent', 65000, 100, 0, { cover: { type: 'family_part', coverPct: 50 } })];
eq('percent cover student target', L.studentTarget(buckets[0]), 32500);

// 13. Family covers all: bucket excluded from waterfall entirely.
buckets = [
  B('rent', 65000, 60, 0, { cover: { type: 'family_all', helperName: 'Grandma' } }),
  B('food', 30000, 20), B('gas', 30000, 20),
];
eq('full cover excluded', byId(L.allocate(buckets, 10000)), { food: 5000, gas: 5000 });
eq('full cover fullyCovered flag', L.coverInfo(buckets[0]).fullyCovered, true);

// 14. Loan-covered (all): excluded, no cash needed; borrowed tracking total.
buckets = [
  B('rent', 65000, 60, 0, { cover: { type: 'loan', trackBorrowed: true } }),
  B('food', null, 40),
];
eq('loan-covered excluded', byId(L.allocate(buckets, 10000)), { food: 10000 });
eq('loan borrowed monthly total', L.loanCoveredCents(buckets), 65000);

// 15. Loan covers part ($300 of $650 rent): student target $350.
buckets = [B('rent', 65000, 100, 0, { cover: { type: 'loan', coverCents: 30000, trackBorrowed: true } })];
eq('loan partial student target', L.studentTarget(buckets[0]), 35000);
eq('loan partial borrowed total', L.loanCoveredCents(buckets), 30000);

// 16. Scholarship + split sources reduce target the same way.
buckets = [
  B('school', 20000, 50, 0, { cover: { type: 'scholarship', helperName: 'Merit scholarship', coverCents: 15000 } }),
  B('rent', 65000, 50, 0, { cover: { type: 'split', helperName: 'Mom + loans', coverCents: 50000, loanCents: 20000, trackBorrowed: true } }),
];
eq('scholarship student target', L.studentTarget(buckets[0]), 5000);
eq('split student target', L.studentTarget(buckets[1]), 15000);
eq('split loan portion tracked', L.loanCoveredCents(buckets), 20000);
eq('total covered', L.totalCoveredCents(buckets), 65000);

// 17. Family-help income straight to a named bucket; overflow splits normally.
buckets = [
  B('rent', 65000, 60, 20000, { cover: { type: 'family_part', helperName: 'Mom', coverCents: 40000 } }),
  B('food', 30000, 20), B('self', null, 20),
];
// Student rent part is $250, $200 filled -> $50 room. $150 help: $50 rent, $100 split food/self 50/50.
a = L.allocateDirected(buckets, 15000, 'rent');
eq('family help directed + overflow', byId(a), { rent: 5000, food: 5000, self: 5000 });
eq('family help directed sums', sum(a), 15000);
// Directed at a fully covered bucket: everything splits normally instead.
buckets[0] = B('rent', 65000, 60, 0, { cover: { type: 'family_all' } });
eq('family help to covered bucket splits', byId(L.allocateDirected(buckets, 10000, 'rent')), { food: 5000, self: 5000 });
// No destination: splits normally (rent covered, so food/self).
eq('family help no destination splits', byId(L.allocateDirected(buckets, 10000, null)), { food: 5000, self: 5000 });

// 18. Help stops: removing cover restores the full student target,
//     money already filled still counts.
buckets = [B('rent', 65000, 100, 25000, { cover: { type: 'me' } })];
eq('help removed restores target', L.studentTarget(buckets[0]), 65000);
eq('help removed room', byId(L.allocate(buckets, 50000)), { rent: 40000, __extra: 10000 });

// 19. Rollover with cover: non-rollover covered bucket sweeps student leftovers;
//     fully covered open bucket does not catch the sweep.
buckets = [
  B('rent', 65000, 60, 10000, { rollover: false, cover: { type: 'family_part', coverCents: 40000 } }),
  B('fun', null, 20, 5000, { rollover: true, cover: { type: 'family_all' } }),
  B('self', null, 20, 1000),
];
const r2 = L.rolloverCycle(buckets);
eq('rollover covered sweep to real open bucket', r2.buckets.map(b => b.filledCents), [0, 5000, 11000]);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
