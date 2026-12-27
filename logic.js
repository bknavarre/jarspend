/* BucketEasy allocation logic — shared by app + tests. Money = integer cents. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.BucketsLogic = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /**
   * Help from family / loans / scholarships.
   * bucket.cover = { type, helperName, coverCents, coverPct, trackBorrowed }
   * type: 'me' | 'family_all' | 'family_part' | 'loan' | 'scholarship' | 'split'
   * targetCents is always the TOTAL cost. The covered portion reduces only
   * the student's own target, so editing/removing help recalculates cleanly
   * and filledCents always means "the student's part filled so far".
   * For loan/scholarship, coverCents blank/null means "covers it all";
   * a value means it covers that much. 'split' = a custom covered total
   * from more than one source (helperName describes who, e.g. "Mom + loans").
   */
  function coverInfo(b) {
    const cover = b.cover || {};
    const type = cover.type || 'me';
    const gross = b.targetCents == null ? null : Math.max(0, b.targetCents);
    let covered = 0;
    if (type === 'family_all') covered = gross == null ? Infinity : gross;
    else if (type === 'family_part' || type === 'split') {
      covered = cover.coverPct != null && gross != null
        ? Math.round(gross * Math.min(100, Math.max(0, cover.coverPct)) / 100)
        : Math.max(0, cover.coverCents || 0);
    } else if (type === 'loan' || type === 'scholarship') {
      covered = cover.coverCents == null
        ? (gross == null ? Infinity : gross)
        : Math.max(0, cover.coverCents);
    }
    if (gross != null) covered = Math.min(covered, gross);
    const studentTarget = gross == null
      ? (covered === Infinity ? 0 : null)
      : Math.max(0, gross - covered);
    const helper = (cover.helperName || '').trim();
    const sourceLabel =
      type === 'family_all' || type === 'family_part' ? (helper || 'Family') :
      type === 'loan' ? 'Student loans' :
      type === 'scholarship' ? (helper || 'Scholarship') :
      type === 'split' ? (helper || 'Family + aid') : 'Me';
    return {
      type, coveredCents: covered, studentTargetCents: studentTarget,
      fullyCovered: type !== 'me' && studentTarget === 0,
      sourceLabel,
      icon: type === 'loan' ? '🎓' : type === 'scholarship' ? '🌟' : type === 'me' ? '' : '💛',
      trackBorrowed: !!cover.trackBorrowed,
    };
  }
  function studentTarget(b) { return coverInfo(b).studentTargetCents; }
  function eligible(b) {
    const t = studentTarget(b);
    return b.active !== false && (t == null || b.filledCents < t);
  }
  function room(b) {
    const t = studentTarget(b);
    return t == null ? Infinity : Math.max(0, t - b.filledCents);
  }
  // Monthly amount covered by loans (for gentle borrowed-awareness totals).
  function loanCoveredCents(buckets) {
    return buckets.filter(b => b.active !== false).reduce((s, b) => {
      const info = coverInfo(b);
      if (!info.trackBorrowed) return s;
      if (info.type === 'loan') return s + (info.coveredCents === Infinity ? 0 : info.coveredCents);
      if (info.type === 'split' && b.cover && b.cover.loanCents) return s + Math.max(0, b.cover.loanCents);
      return s;
    }, 0);
  }
  function totalCoveredCents(buckets) {
    return buckets.filter(b => b.active !== false).reduce((s, b) => {
      const c = coverInfo(b).coveredCents;
      return s + (c === Infinity ? 0 : c);
    }, 0);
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

  /**
   * Family-help income: either split normally (bucketId null) or go
   * straight to one named bucket. Directed help fills the student's part
   * of that bucket first; anything beyond its room splits normally among
   * the other open buckets so no money vanishes. A fully covered bucket
   * has no room, so directed help to it simply splits normally.
   */
  function allocateDirected(buckets, amountCents, bucketId, mode) {
    const amount = Math.round(amountCents);
    if (!(amount > 0)) return [];
    const target = buckets.find(b => b.id === bucketId && b.active !== false);
    if (!target) return allocate(buckets, amount, mode);
    const give = Math.min(amount, room(target));
    const out = [];
    if (give > 0) out.push({ bucketId: target.id, amountCents: give });
    const left = amount - give;
    if (left > 0) {
      const rest = allocate(applyAllocations(buckets, out), left, mode);
      for (const a of rest) {
        const ex = out.find(x => x.bucketId === a.bucketId);
        if (ex) ex.amountCents += a.amountCents; else out.push(a);
      }
    }
    return out;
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
    const open = buckets.find(b => studentTarget(b) == null && b.active !== false);
    let sweep = 0;
    const next = buckets.map(b => {
      if (studentTarget(b) == null) return { ...b };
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

  return { allocate, allocateDirected, applyAllocations, undoAllocations, rolloverCycle, normalizeWeights, splitByWeights, coverInfo, studentTarget, loanCoveredCents, totalCoveredCents };
});
