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

// 20. I spent money: decrement, remaining/to-go, overspend goes negative.
buckets = [B('food', 20000, 20, 8500), B('fun', null, 10, 3000)];
let sp = L.spendFromBucket(buckets, 'food', 2345);
eq('spend decrements', sp.afterCents, 6155);
eq('spend to-go', sp.toGoCents, 13845);
eq('spend not over', sp.overByCents, 0);
sp = L.spendFromBucket(buckets, 'food', 10000);
eq('overspend negative', sp.afterCents, -1500);
eq('overspend over-by', sp.overByCents, 1500);
eq('overspend buckets updated', sp.buckets[0].filledCents, -1500);
eq('spend invalid amount', L.spendFromBucket(buckets, 'food', 0), null);
eq('spend unknown bucket', L.spendFromBucket(buckets, 'nope', 100), null);
eq('spend inactive bucket', L.spendFromBucket([B('x', null, 1, 100, { active: false })], 'x', 50), null);

// 21. Undo spend restores exactly, including out of negative.
eq('undo spend restores', L.undoSpend(sp.buckets, sp).map(b => b.filledCents), [8500, 3000]);

// 22. Next income refills overspent bucket first, then splits the rest.
buckets = [B('rent', 65000, 60, 0, { sortOrder: 0 }), B('food', 20000, 20, -1500, { sortOrder: 1 }), B('self', null, 20, 0, { sortOrder: 2 })];
a = L.allocate(buckets, 11500); // $15 refills food, $100 splits 60/20/20
eq('income refills over first', byId(a), { food: 3500, rent: 6000, self: 2000 });
eq('income refill sums', sum(a), 11500);
eq('small income all to deficit', byId(L.allocate(buckets, 1000)), { food: 1000 });
eq('priority mode deficit first', byId(L.allocate(buckets, 11500, 'priority')), { food: 1500, rent: 10000 });
// Multiple deficits refill in list order.
buckets = [B('a', 10000, 50, -1000, { sortOrder: 1 }), B('b', 10000, 50, -1000, { sortOrder: 0 }), B('c', null, 10, 0, { sortOrder: 2 })];
eq('multiple deficits order', byId(L.allocate(buckets, 1500)), { b: 1000, a: 500 });
// Undoing income that refilled a deficit restores the negative.
buckets = [B('food', 20000, 100, -1500)];
a = L.allocate(buckets, 2000);
eq('undo income restores negative', L.undoAllocations(L.applyAllocations(buckets, a), a)[0].filledCents, -1500);

// 23. Rollover: overspent debt carries, is not swept/forgiven.
buckets = [B('eat', 10000, 10, -2000, { rollover: false }), B('groc', 20000, 20, 5000, { rollover: false }), B('self', null, 10, 1000)];
const r3 = L.rolloverCycle(buckets);
eq('rollover debt carries', r3.buckets.map(b => b.filledCents), [-2000, 0, 6000]);

// 24. Starting balance split: same waterfall, caps, covered excluded.
buckets = [
  B('rent', 65000, 45, 9999, { sortOrder: 0 }), B('food', 20000, 20, 0, { sortOrder: 1 }),
  B('phone', 5500, 10, 0, { sortOrder: 2, cover: { type: 'family_all', helperName: 'Grandma' } }),
  B('self', null, 25, 0, { sortOrder: 3 }),
];
let start = L.startingSplit(buckets, 64000);
eq('starting split sums to balance', L.bucketsTotal(start.buckets), 64000);
eq('starting split ignores old fills', start.buckets[0].filledCents <= 65000, true);
eq('starting split covered gets 0', start.buckets[2].filledCents, 0);
eq('starting split zero', L.bucketsTotal(L.startingSplit(buckets, 0).buckets), 0);
eq('starting negative to open bucket', L.startingSplit(buckets, -5000).buckets[3].filledCents, -5000);

// 25. Buffer: apply later splits on top, refills red first.
buckets = [B('food', 20000, 50, -1000, { sortOrder: 0 }), B('self', null, 50, 2000, { sortOrder: 1 })];
let bufApplied = L.applyBuffer(buckets, 11000);
eq('apply buffer total', L.bucketsTotal(bufApplied.buckets), 12000); // 1000 existing + 11000
eq('apply buffer refills red first', bufApplied.buckets[0].filledCents, 5000);
eq('apply zero buffer no-op', L.bucketsTotal(L.applyBuffer(buckets, 0).buckets), 1000);

// 26. Reconcile: adjust open bucket up/down; re-split from zero.
buckets = [B('rent', 65000, 60, 40000, { sortOrder: 0 }), B('food', 20000, 20, -1500, { sortOrder: 1 }), B('fun', null, 20, 5000, { sortOrder: 2 })];
let rec = L.reconcile(buckets, 50000, 'open');
eq('reconcile diff', rec.diffCents, 6500);
eq('reconcile open adjusts fun', rec.buckets[2].filledCents, 11500);
eq('reconcile open total matches', rec.totalAfterCents, 50000);
rec = L.reconcile(buckets, 30000, 'open');
eq('reconcile down fun negative', rec.buckets[2].filledCents, -8500);
eq('reconcile down total matches', rec.totalAfterCents, 30000);
rec = L.reconcile(buckets, 50000, 'resplit');
eq('reconcile resplit total', rec.totalAfterCents, 50000);
eq('reconcile resplit clears red', rec.buckets.every(b => b.filledCents >= 0), true);
eq('reconcile resplit caps', rec.buckets[0].filledCents <= 65000, true);
// With a buffer cushion, buckets target actual - buffer.
rec = L.reconcile(buckets, 50000, 'open', 'percentage', 10000);
eq('reconcile with buffer diff', rec.diffCents, -3500);
eq('reconcile with buffer buckets target', rec.totalAfterCents, 40000);
eq('reconcile already matches with buffer', L.reconcile(rec.buckets, 50000, 'open', 'percentage', 10000).diffCents, 0);
rec = L.reconcile(buckets, 50000, 'resplit', 'percentage', 10000);
eq('resplit with buffer keeps cushion out', rec.totalAfterCents, 40000);

// 27. Receipt parsing: printed restaurant receipt, no tip written.
let parsed = L.parseReceiptText(
  'TACO JOINT\n123 Main St\n09/14/2026 7:42 PM\n2 Tacos 12.00\nDrink 3.50\nSubtotal 15.50\nTax 1.28\nTotal 16.78\nVisa 16.78');
eq('receipt merchant', parsed.merchant, 'TACO JOINT');
eq('receipt date', parsed.date, '2026-09-14');
eq('receipt subtotal', parsed.subtotalCents, 1550);
eq('receipt tax', parsed.taxCents, 128);
eq('receipt total amount', parsed.amountCents, 1678);
eq('receipt no tip', parsed.tipCents, null);

// 28. Handwritten tip + handwritten total.
parsed = L.parseReceiptText(
  'Burger Barn\nSubtotal 20.00\nTax 1.65\nTotal 21.65\nTip 5.00\nTotal 26.65');
eq('handwritten tip parsed', parsed.tipCents, 500);
eq('handwritten total amount', parsed.amountCents, 2665);
eq('handwritten tip included', parsed.tipIncluded, true);

// 29. Handwritten tip only (printed total before tip): add tip on top.
parsed = L.parseReceiptText('Cafe Luna\nSubtotal $18.00\nSales Tax $1.49\nTotal $19.49\nGratuity $4.00');
eq('tip-only amount adds tip', parsed.amountCents, 2349);
eq('tip-only tip', parsed.tipCents, 400);

// 30. Suggested-tip guide ignored; blank tip line ignored.
parsed = L.parseReceiptText(
  'Pizza Place\nSubtotal 24.00\nTax 1.98\nTotal 25.98\nSuggested tip:\n15% 3.60\n18% 4.32\n20% 4.80\nTip ______');
eq('suggested tip ignored', parsed.tipCents, null);
eq('suggested tip amount is total', parsed.amountCents, 2598);

// 31. Second total without tip label = handwritten total, diff is tip.
parsed = L.parseReceiptText('Diner\nSubtotal 30.00\nTax 2.48\nTotal 32.48\nTotal 38.48');
eq('second total tip inferred', parsed.tipCents, 600);
eq('second total amount', parsed.amountCents, 3848);

// 32. Grocery + gas receipts; cash/change ignored; bucket suggestions.
const shopBuckets = [B('groceries', 22000, 15, 0), B('eating', 12000, 8, 0), B('gas', 14000, 9, 0)];
shopBuckets[0].name = 'Groceries'; shopBuckets[1].name = 'Eating Out'; shopBuckets[2].name = 'Gas / Transport';
parsed = L.parseReceiptText('KROGER\n2026-09-10\nMilk 4.29\nEggs 3.99\nSubtotal 8.28\nTax 0.68\nTotal 8.96\nCash 20.00\nChange 11.04');
eq('grocery amount ignores cash/change', parsed.amountCents, 896);
eq('grocery bucket suggested', L.suggestBucketForReceipt(parsed, 'KROGER', shopBuckets), 'groceries');
parsed = L.parseReceiptText('SHELL\nUnleaded 10.2 gal\nTotal $38.50');
eq('gas bucket suggested', L.suggestBucketForReceipt(parsed, 'SHELL gas', shopBuckets), 'gas');
parsed = L.parseReceiptText('TACO JOINT\nTotal 16.78');
eq('restaurant bucket suggested', L.suggestBucketForReceipt(parsed, 'TACO JOINT restaurant', shopBuckets), 'eating');

// 33. OCR failure / garbage: no amount, caller falls back to manual.
parsed = L.parseReceiptText('blurry smudge ~~~');
eq('garbage receipt no amount', parsed.amountCents, null);
eq('empty receipt no amount', L.parseReceiptText('').amountCents, null);


// 34. Location guess: Lubbock / Texas Tech coords -> low tier defaults.
let guess = L.guessFromCoords(33.58, -101.85);
eq('lubbock guessed', [guess.city, guess.state, guess.school], ['Lubbock', 'TX', 'Texas Tech']);
eq('lubbock low tier rent guess', guess.defaults.rent, 550);
eq('lubbock confidence high', guess.confidence, 'high');
guess = L.guessFromCoords(30.27, -97.74);
eq('austin high tier', [guess.city, guess.tier, guess.defaults.rent], ['Austin', 'high', 1050]);
guess = L.guessFromCoords(40.71, -74.01);
eq('nyc veryhigh tier', guess.tier, 'veryhigh');
// Middle of nowhere: no place claimed, medium defaults, never blocks.
guess = L.guessFromCoords(0, 0);
eq('far away no city claim', [guess.city, guess.tier, guess.confidence], [null, 'medium', 'low']);
eq('bad coords null', L.guessFromCoords(NaN, null), null);
eq('tier defaults fallback medium', L.locationDefaults('bogus').rent, 750);

// 35. Reverse-geocode parsing (BigDataCloud + Nominatim shapes).
guess = L.parseReverseGeocode({ city: 'Lubbock', locality: 'Lubbock', principalSubdivisionCode: 'US-TX' });
eq('reverse geocode lubbock', [guess.city, guess.state, guess.tier], ['Lubbock', 'TX', 'low']);
guess = L.parseReverseGeocode({ address: { town: 'College Station', state: 'Texas', state_code: 'TX' } });
eq('reverse geocode college station', [guess.city, guess.tier, guess.defaults.rent], ['College Station', 'medium', 750]);
guess = L.parseReverseGeocode({ city: 'Somewhereville', principalSubdivisionCode: 'US-CA' });
eq('unknown city uses state tier', [guess.city, guess.tier], ['Somewhereville', 'high']);
eq('empty geocode null', L.parseReverseGeocode({}), null);
eq('null geocode null', L.parseReverseGeocode(null), null);

// 36. Outgoing: one tap, no bucket choice — Fun/Self pays.
buckets = [B('rent', 65000, 45, 40000, { sortOrder: 0 }), B('food', 20000, 20, 9000, { sortOrder: 1 }),
           B('fun', null, 10, 3000, { sortOrder: 2 })];
buckets[2].name = 'Fun / Self';
eq('outgoing picks fun/self', L.outgoingBucket(buckets).id, 'fun');
let out = L.spendOutgoing(buckets, 1250);
eq('outgoing deducts fun', [out.bucketId, out.afterCents, out.outgoing], ['fun', 1750, true]);
eq('outgoing undo restores', L.undoSpend(out.buckets, out)[2].filledCents, 3000);
out = L.spendOutgoing(buckets, 5000);
eq('outgoing overspend red', [out.afterCents, out.overByCents], [-2000, 2000]);
// No open bucket: fullest everyday bucket; covered buckets never.
buckets = [B('rent', 65000, 45, 40000, { sortOrder: 0, cover: { type: 'family_all' } }),
           B('food', 20000, 20, 9000, { sortOrder: 1 }), B('gas', 14000, 9, 2000, { sortOrder: 2 })];
eq('outgoing skips covered, picks fullest', L.outgoingBucket(buckets).id, 'food');
eq('outgoing none when all covered',
  L.spendOutgoing([B('rent', 65000, 45, 0, { cover: { type: 'loan' } })], 100), null);
eq('outgoing invalid amount', L.spendOutgoing(buckets, 0), null);

// 37. Glance: "am I okay?" in one headline.
buckets = [B('rent', 65000, 45, 65000, { sortOrder: 0 }), B('fun', null, 10, 2000, { sortOrder: 1 })];
buckets[0].name = 'Rent';
let g = L.glanceStatus(buckets);
eq('glance rent covered okay', [g.status, g.rentDone, g.pct, g.toGoCents], ['okay', true, 100, 0]);
buckets = [B('rent', 65000, 45, 10000, { sortOrder: 0 }), B('food', 20000, 20, -1500, { sortOrder: 1 })];
buckets[0].name = 'Rent';
g = L.glanceStatus(buckets);
eq('glance over is careful', [g.status, g.overCount], ['careful', 1]);
buckets = [B('rent', 65000, 45, 0), B('fun', null, 10, 0)];
buckets[0].name = 'Rent';
eq('glance empty', L.glanceStatus(buckets).status, 'empty');
buckets = [B('rent', 65000, 45, 50000), B('food', 20000, 20, 15000)];
buckets[0].name = 'Rent';
g = L.glanceStatus(buckets);
eq('glance mostly full okay', [g.status, g.pct], ['okay', 76]);
// Family-covered rent does not count against the student.
buckets = [B('rent', 65000, 45, 25000, { cover: { type: 'family_part', helperName: 'Mom', coverCents: 40000 } })];
buckets[0].name = 'Rent';
g = L.glanceStatus(buckets);
eq('glance covered rent student part done', [g.status, g.pct, g.toGoCents], ['okay', 100, 0]);

// 38. Spend requires a bucket: choose one or make a new one (no generic outgoing).
buckets = [B('rent', 65000, 45, 40000, { sortOrder: 0 }), B('food', 20000, 20, 9000, { sortOrder: 1 }),
           B('covered', 5500, 4, 0, { sortOrder: 2, cover: { type: 'family_all' } }),
           B('off', null, 5, 1000, { sortOrder: 3, active: false })];
eq('spend confirm needs bucket', L.canConfirmSpend(buckets, null, 1250), false);
eq('spend confirm needs amount', L.canConfirmSpend(buckets, 'food', 0), false);
eq('spend confirm chosen bucket', L.canConfirmSpend(buckets, 'food', 1250), true);
eq('spend confirm rejects covered', L.canConfirmSpend(buckets, 'covered', 1250), false);
eq('spend confirm rejects inactive/unknown',
  [L.canConfirmSpend(buckets, 'off', 100), L.canConfirmSpend(buckets, 'nope', 100)], [false, false]);
let nb = L.makeSpendBucket(buckets, { id: 'concerts', name: ' Concerts ', emoji: '🎉', targetCents: 8000 });
eq('new bucket normalized', [nb.id, nb.name, nb.emoji, nb.targetCents, nb.filledCents, nb.active, nb.sortOrder],
  ['concerts', 'Concerts', '🎉', 8000, 0, true, 4]);
eq('new bucket spendable once added', L.canConfirmSpend(buckets.concat(nb), 'concerts', 2500), true);
nb = L.makeSpendBucket(buckets, { name: 'Coffee' });
eq('new bucket defaults no cap', [nb.emoji, nb.targetCents, nb.weight], ['🫙', null, 5]);
eq('new bucket blank name null', L.makeSpendBucket(buckets, { name: '  ' }), null);
eq('new bucket zero target no cap', L.makeSpendBucket(buckets, { name: 'X', targetCents: 0 }).targetCents, null);

// 39. I'm at… place guess: type inference + jar suggestion.
eq('place fuel is gas', L.inferPlaceType({ amenity: 'fuel', name: 'Shell' }), 'gas');
eq('place cafe is coffee', L.inferPlaceType({ amenity: 'cafe' }), 'coffee');
eq('place restaurant', L.inferPlaceType({ amenity: 'fast_food' }), 'restaurant');
eq('place supermarket grocery', L.inferPlaceType({ shop: 'supermarket' }), 'grocery');
eq('place shop is store', L.inferPlaceType({ shop: 'clothes' }), 'store');
eq('place name coffee', L.inferPlaceType({}, 'Starbucks'), 'coffee');
eq('place name gas', L.inferPlaceType({}, 'QuikTrip'), 'gas');
eq('place unknown null', L.inferPlaceType({}, 'Mystery Hut'), null);
buckets = [B('eat', 12000, 8, 6000), B('gas', 14000, 9, 8000), B('groc', 22000, 15, 9000), B('fun', null, 3, 3000)];
buckets[0].name = 'Eating Out'; buckets[1].name = 'Gas / Transport';
buckets[2].name = 'Groceries'; buckets[3].name = 'Fun / Self';
eq('place restaurant picks eating', L.suggestBucketForPlaceType('restaurant', buckets), 'eat');
eq('place gas picks gas', L.suggestBucketForPlaceType('gas', buckets), 'gas');
eq('place grocery picks groceries', L.suggestBucketForPlaceType('grocery', buckets), 'groc');
eq('place coffee falls to eating', L.suggestBucketForPlaceType('coffee', buckets), 'eat');
eq('place coffee prefers coffee jar',
  L.suggestBucketForPlaceType('coffee', buckets.concat([Object.assign(B('cof', 4000, 5, 1000), { name: 'Coffee' })])), 'cof');
eq('place store picks fun', L.suggestBucketForPlaceType('store', buckets), 'fun');
eq('place other no pick', L.suggestBucketForPlaceType('other', buckets), null);
eq('nearby parse first typed', L.parseNearbyPlaces({ elements: [
  { tags: { name: 'Somewhere' } }, { tags: { amenity: 'fuel', name: 'Shell' } }] }),
  { name: 'Shell', type: 'gas' });
eq('nearby parse empty null', L.parseNearbyPlaces({ elements: [] }), null);
eq('nearby query has coords+fuel', /fuel/.test(L.nearbyPlacesQuery(33.58, -101.85)) &&
  L.nearbyPlacesQuery(33.58, -101.85).includes('33.58,-101.85'), true);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
