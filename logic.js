/* Payday Buckets allocation logic — shared by app + tests. Money = integer cents. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.BucketsLogic = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function eligible(b) {
    return b.active !== false && (b.targetCents == null || b.filledCents < b.targetCents);
  }
  function room(b) {
    return b.targetCents == null ? Infinity : Math.max(0, b.targetCents - b.filledCents);
  }

  // Largest-remainder split of `cents` across weights; sums exactly to cents.
  function splitByWeights(cents, items) {
    const totalW = items.reduce((s, i) => s + Math.max(0, i.weight || 0), 0);
    if (!items.length || cents <= 0) return items.map(() => 0);
    if (totalW <= 0) { // equal split fallback
      const base = Math.floor(cents / items.length);
      const out = items.map(() => base);
      for (let i = 0; i < cents - base * items.length; i++) out[i]++;
      return out;
    }
    const raw = items.map(i => cents * Math.max(0, i.weight || 0) / totalW);
    const out = raw.map(Math.floor);
    let left = cents - out.reduce((s, v) => s + v, 0);
    const order = raw.map((r, i) => [r - out[i], i]).sort((a, b) => b[0] - a[0]);
    for (let k = 0; left > 0; k = (k + 1) % order.length) { out[order[k][1]]++; left--; }
    return out;
  }

  /**
   * allocate(buckets, amountCents, mode)
   * mode 'percentage': normalize weights among under-target buckets, cap at
   *   target room, re-run overflow with full buckets removed (waterfall).
   * mode 'priority': fill buckets in priority order (sortOrder) to target
   *   before the next gets anything; open-ended buckets last by order.
   * Returns [{bucketId, amountCents}] summing exactly to amountCents
   * (unless amount<=0). If every bucket is full and none is open-ended,
   * remainder goes to bucketId '__extra' so money never vanishes.
   */
  function allocate(buckets, amountCents, mode) {
    const amount = Math.round(amountCents);
    if (!(amount > 0)) return [];
    const work = buckets.map(b => ({ ...b }));
    const got = new Map();
    const add = (id, cents) => { if (cents > 0) got.set(id, (got.get(id) || 0) + cents); };

    if (mode === 'priority') {
      let left = amount;
      const sorted = work.filter(eligible).sort((a, b) =>
        ((a.targetCents == null) - (b.targetCents == null)) ||
        ((a.sortOrder ?? 0) - (b.sortOrder ?? 0)));
      for (const b of sorted) {
        if (left <= 0) break;
        const give = Math.min(left, room(b));
        add(b.id, give); b.filledCents += give; left -= give;
      }
      if (left > 0) add('__extra', left);
    } else {
      let left = amount;
      let guard = 0;
      while (left > 0 && guard++ < 100) {
        const pool = work.filter(eligible);
        if (!pool.length) { add('__extra', left); left = 0; break; }
        const shares = splitByWeights(left, pool);
        let excess = 0;
        pool.forEach((b, i) => {
          const give = Math.min(shares[i], room(b));
          add(b.id, give); b.filledCents += give;
          excess += shares[i] - give;
        });
        if (excess === 0) { left = 0; break; }
        // If only open-ended buckets remain they absorb everything next pass;
        // if shares rounded to 0 for capped buckets, excess still progresses
        // because capped buckets are now full and leave the pool.
        left = excess;
      }
      if (left > 0) add('__extra', left);
    }
    return [...got.entries()].map(([bucketId, amountCents]) => ({ bucketId, amountCents }));
  }

  // Apply allocations to buckets (mutates copies, returns new array).
  function applyAllocations(buckets, allocations) {
    const map = new Map(allocations.map(a => [a.bucketId, a.amountCents]));
    return buckets.map(b => map.has(b.id)
      ? { ...b, filledCents: b.filledCents + map.get(b.id) } : { ...b });
  }
  function undoAllocations(buckets, allocations) {
    const map = new Map(allocations.map(a => [a.bucketId, a.amountCents]));
    return buckets.map(b => map.has(b.id)
      ? { ...b, filledCents: Math.max(0, b.filledCents - map.get(b.id)) } : { ...b });
  }

  /**
   * Cycle rollover. For each bucket: if rollover on, carry filled forward
   * (capped at target for targeted buckets; surplus above target sweeps to
   * the first open-ended bucket). If off, targeted buckets reset to 0 and
   * their leftover sweeps to the first open-ended bucket (or is reported
   * as sweptCents with nowhere to go). Open-ended buckets always keep
   * their balance (that's your fun/savings money).
   */
  function rolloverCycle(buckets) {
    const open = buckets.find(b => b.targetCents == null && b.active !== false);
    let sweep = 0;
    const next = buckets.map(b => {
      if (b.targetCents == null) return { ...b };
      if (b.rollover) {
        // Carry everything, including reserves above target (e.g. a
        // financial-aid refund pre-funding future months of rent).
        return { ...b, filledCents: b.filledCents };
      }
      sweep += b.filledCents;
      return { ...b, filledCents: 0 };
    });
    if (open && sweep > 0) {
      const i = next.findIndex(b => b.id === open.id);
      next[i] = { ...next[i], filledCents: next[i].filledCents + sweep };
      return { buckets: next, sweptCents: sweep, sweptToId: open.id };
    }
    return { buckets: next, sweptCents: sweep, sweptToId: null };
  }

  function normalizeWeights(buckets) {
    const pool = buckets.filter(eligible);
    const total = pool.reduce((s, b) => s + Math.max(0, b.weight || 0), 0);
    return pool.map(b => ({ id: b.id, pct: total > 0 ? (b.weight || 0) / total * 100 : 100 / pool.length }));
  }

  return { allocate, applyAllocations, undoAllocations, rolloverCycle, normalizeWeights, splitByWeights };
});
