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
    // Overspent (negative) buckets refill first: next income brings them
    // back to $0, in list order, before the rest splits normally.
    const deficits = buckets
      .filter(b => b.active !== false && b.filledCents < 0)
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
    if (deficits.length) {
      const out = [];
      let left = amount;
      for (const b of deficits) {
        if (left <= 0) break;
        const give = Math.min(left, -b.filledCents);
        out.push({ bucketId: b.id, amountCents: give });
        left -= give;
      }
      if (left > 0) {
        for (const a of allocate(applyAllocations(buckets, out), left, mode)) {
          const ex = out.find(x => x.bucketId === a.bucketId);
          if (ex) ex.amountCents += a.amountCents; else out.push(a);
        }
      }
      return out;
    }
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
    // No clamp at 0: undoing income that refilled an overspent bucket
    // must restore the negative balance exactly.
    return buckets.map(b => map.has(b.id)
      ? { ...b, filledCents: b.filledCents - map.get(b.id) } : { ...b });
  }

  /**
   * Spending: one tap out of a bucket, no ledger. Overspending is allowed
   * and simple — the bucket goes negative ("over by $X") and the next
   * income refills it to $0 first (see allocate). Returns null for an
   * unknown/inactive bucket or a non-positive amount.
   */
  function spendFromBucket(buckets, bucketId, amountCents) {
    const amount = Math.round(amountCents);
    const target = buckets.find(b => b.id === bucketId && b.active !== false);
    if (!target || !(amount > 0)) return null;
    const beforeCents = target.filledCents;
    const afterCents = beforeCents - amount;
    const mine = studentTarget(target);
    return {
      buckets: buckets.map(b => b.id === bucketId ? { ...b, filledCents: afterCents } : { ...b }),
      bucketId, amountCents: amount, beforeCents, afterCents,
      overByCents: Math.max(0, -afterCents),
      leftCents: afterCents,
      toGoCents: mine == null ? null : Math.max(0, mine - afterCents),
    };
  }
  function undoSpend(buckets, spend) {
    if (!spend || !(spend.amountCents > 0)) return buckets.map(b => ({ ...b }));
    return buckets.map(b => b.id === spend.bucketId
      ? { ...b, filledCents: b.filledCents + spend.amountCents } : { ...b });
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
      // Overspent debt carries into the new cycle — it is not swept away
      // or forgiven; next income still refills it first.
      if (b.filledCents < 0) return { ...b };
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

  /**
   * Starting balance + reconcile to a real account balance.
   * bucketsTotal counts active buckets only (matches the home total),
   * including negative overspent buckets.
   */
  function bucketsTotal(buckets) {
    return buckets.filter(b => b.active !== false)
      .reduce((s, b) => s + b.filledCents, 0);
  }
  function openBucket(buckets) {
    return buckets.filter(b => b.active !== false && studentTarget(b) == null)
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))[0] || null;
  }
  // Split a starting balance into fresh (zeroed) buckets with the same
  // waterfall used for pay. Negative balance lands in the open bucket.
  function startingSplit(buckets, amountCents, mode) {
    const amount = Math.round(amountCents);
    const zeroed = buckets.map(b => ({ ...b, filledCents: 0 }));
    if (amount === 0) return { buckets: zeroed, allocations: [] };
    if (amount < 0) {
      const open = openBucket(zeroed);
      if (!open) return { buckets: zeroed, allocations: [{ bucketId: '__extra', amountCents: amount }] };
      return {
        buckets: zeroed.map(b => b.id === open.id ? { ...b, filledCents: amount } : b),
        allocations: [{ bucketId: open.id, amountCents: amount }],
      };
    }
    const allocations = allocate(zeroed, amount, mode);
    return { buckets: applyAllocations(zeroed, allocations), allocations };
  }
  /**
   * reconcile(buckets, actualCents, method, mode)
   * method 'open': difference (actual - buckets total) is added to /
   *   removed from the open-ended Fun/Self bucket (it may go negative).
   *   No open bucket -> remainder reported as bucketId '__extra' in
   *   openBucketId so the caller can create one.
   * method 'resplit': ignore current fills, re-split the actual balance
   *   from zero with the waterfall (clears overspend red).
   * Inactive buckets are left alone by 'open' and zeroed by 'resplit'
   * so reactivating one cannot resurrect phantom money.
   */
  function reconcile(buckets, actualCents, method, mode, bufferCents) {
    const actual = Math.round(actualCents);
    const buffer = Math.round(bufferCents || 0);
    // A remembered buffer cushion is account money deliberately NOT in
    // buckets, so buckets should add up to actual - buffer.
    const targetTotalCents = actual - buffer;
    const totalBeforeCents = bucketsTotal(buckets);
    const diffCents = targetTotalCents - totalBeforeCents;
    if (method === 'resplit') {
      const split = startingSplit(buckets, targetTotalCents, mode);
      const next = split.buckets.map(b => b.active === false ? { ...b, filledCents: 0 } : b);
      const open = openBucket(next);
      return { buckets: next, actualCents: actual, bufferCents: buffer, targetTotalCents,
        totalBeforeCents, diffCents,
        totalAfterCents: bucketsTotal(next), method,
        openBucketId: open ? open.id : '__extra', allocations: split.allocations };
    }
    const open = openBucket(buckets);
    if (!open) {
      return { buckets: buckets.map(b => ({ ...b })), actualCents: actual,
        bufferCents: buffer, targetTotalCents,
        totalBeforeCents, diffCents, totalAfterCents: totalBeforeCents,
        method: 'open', openBucketId: '__extra', allocations: [] };
    }
    const next = buckets.map(b => b.id === open.id
      ? { ...b, filledCents: b.filledCents + diffCents } : { ...b });
    return { buckets: next, actualCents: actual, bufferCents: buffer, targetTotalCents,
      totalBeforeCents, diffCents,
      totalAfterCents: bucketsTotal(next), method: 'open',
      openBucketId: open.id, allocations: [{ bucketId: open.id, amountCents: diffCents }] };
  }
  /**
   * Apply a remembered buffer cushion into the buckets later: split it
   * with the normal waterfall on top of current fills (overspent red
   * refills first). Negative buffer comes out of the open bucket.
   */
  function applyBuffer(buckets, bufferCents, mode) {
    const amount = Math.round(bufferCents || 0);
    if (amount === 0) return { buckets: buckets.map(b => ({ ...b })), allocations: [] };
    if (amount < 0) {
      const open = openBucket(buckets);
      if (!open) return { buckets: buckets.map(b => ({ ...b })), allocations: [{ bucketId: '__extra', amountCents: amount }] };
      return { buckets: buckets.map(b => b.id === open.id ? { ...b, filledCents: b.filledCents + amount } : { ...b }),
        allocations: [{ bucketId: open.id, amountCents: amount }] };
    }
    const allocations = allocate(buckets, amount, mode);
    return { buckets: applyAllocations(buckets, allocations), allocations };
  }

  /**
   * Receipt OCR text parsing (pure, testable). Best-effort: printed
   * subtotal/tax/total, handwritten Tip/Gratuity + Total lines, and
   * merchant/date. Suggested-tip guides (15% $x) are ignored — only a
   * tip the customer actually wrote counts. Caller must show an
   * editable confirm screen; never auto-save from OCR.
   */
  function receiptAmount(line) {
    const m = String(line).replace(/,/g, '').match(/\$?\s*(\d{1,6})[.\s](\d{2})\b/);
    return m ? (+m[1]) * 100 + (+m[2]) : null;
  }
  function parseReceiptText(text) {
    const lines = String(text || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    const notes = [];
    let merchant = null, date = null;
    let subtotal = null, tax = null, tip = null;
    const totals = [];
    for (const line of lines.slice(0, 6)) {
      if (!merchant && /[A-Za-z]{3,}/.test(line) &&
          !/receipt|invoice|order|table|server|guest|check|cashier|welcome|thank/i.test(line) &&
          receiptAmount(line) == null) merchant = line.replace(/\s+/g, ' ').slice(0, 40);
    }
    const dateMatch = String(text || '').match(
      /\b(\d{4})-(\d{1,2})-(\d{1,2})\b|\b(\d{1,2})\/(\d{1,2})\/(\d{2,4})\b|\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})\b/i);
    if (dateMatch) {
      if (dateMatch[1]) date = `${dateMatch[1]}-${String(dateMatch[2]).padStart(2, '0')}-${String(dateMatch[3]).padStart(2, '0')}`;
      else if (dateMatch[4]) {
        const y = dateMatch[6].length === 2 ? '20' + dateMatch[6] : dateMatch[6];
        date = `${y}-${String(dateMatch[4]).padStart(2, '0')}-${String(dateMatch[5]).padStart(2, '0')}`;
      } else {
        const months = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
        date = `${dateMatch[9]}-${String(months[dateMatch[7].slice(0, 3).toLowerCase()]).padStart(2, '0')}-${String(dateMatch[8]).padStart(2, '0')}`;
      }
    }
    lines.forEach((line, i) => {
      const low = line.toLowerCase();
      let amt = receiptAmount(line);
      // Handwritten amount may OCR onto the next line by itself.
      if (amt == null && /tip|gratuity|total/.test(low) && i + 1 < lines.length &&
          /^[$\d.\s]+$/.test(lines[i + 1])) amt = receiptAmount(lines[i + 1]);
      if (amt == null) return;
      if (/suggested|guide|15\s*%|18\s*%|20\s*%|22\s*%|25\s*%/.test(low)) return;
      if (/change|cash\s*(tender|paid)|tendered|savings|you saved|discount/.test(low)) return;
      if (/sub\s*-?\s*total/.test(low)) { subtotal = amt; return; }
      if (/\btax\b/.test(low) && !/total/.test(low)) { tax = amt; return; }
      if (/\btip\b|gratuity/.test(low)) { tip = amt; return; }
      if (/grand\s*total|amount\s*due|balance\s*due|total\s*due|^\s*total\b|\btotal\s*[:$]/.test(low)) {
        totals.push(amt); return;
      }
      if (/visa|mastercard|amex|discover|debit|credit|payment|paid/.test(low)) totals.push(amt);
    });
    // Two different totals usually = printed total + handwritten total
    // after adding a tip.
    const uniqTotals = [...new Set(totals)].sort((a, b) => a - b);
    let total = uniqTotals.length ? uniqTotals[uniqTotals.length - 1] : null;
    let printedTotal = uniqTotals.length > 1 ? uniqTotals[0] : total;
    let amount = null, tipIncluded = false;
    if (tip != null && printedTotal != null) {
      const withTip = printedTotal + tip;
      if (total != null && Math.abs(total - withTip) <= 2) {
        amount = total; tipIncluded = true; notes.push('Handwritten tip + total matched.');
      } else if (total === printedTotal) {
        amount = withTip; tipIncluded = true;
        notes.push('Tip added on top of the printed total — check it.');
      } else { amount = total; tipIncluded = true; }
    } else if (tip == null && uniqTotals.length > 1 && subtotal != null) {
      const diff = total - printedTotal;
      if (diff > 0 && diff <= printedTotal * 0.5) {
        tip = diff; amount = total; tipIncluded = true;
        notes.push('Second total looks like a handwritten total — difference treated as tip. Check it.');
      }
    }
    if (amount == null) amount = total;
    if (amount == null && subtotal != null) {
      amount = subtotal + (tax || 0) + (tip || 0);
      tipIncluded = tip != null;
      notes.push('No total found — added subtotal + tax + tip. Check it.');
    }
    if (amount == null) notes.push('Could not find a total — type the amount yourself.');
    return {
      merchant, date, subtotalCents: subtotal, taxCents: tax, tipCents: tip,
      totalCents: total, printedTotalCents: printedTotal,
      amountCents: amount, tipIncluded, notes,
    };
  }
  function suggestBucketForReceipt(parsed, text, buckets) {
    const hay = `${(parsed && parsed.merchant) || ''} ${text || ''}`.toLowerCase();
    const rules = [
      [/grocery|groceries|supermarket|market|kroger|aldi|heb\b|h-e-b|trader joe|safeway|publix|whole foods|food lion|walmart|target/, /grocer/i],
      [/gas|fuel|shell|chevron|exxon|mobil|\bbp\b|texaco|valero|qt\b|quiktrip|racetrac|station|petrol/, /gas|transport|car/i],
      [/restaurant|cafe|coffee|pizza|burger|taco|grill|kitchen|diner|bakery|starbucks|chipotle|mcdonald|wendy|subway|panera|chick|bbq|sushi|ramen|bar\b|brew|eatery|deli/, /eating|food|restaurant/i],
      [/pharmacy|cvs|walgreens|clinic/, /health|school|fun|self/i],
      [/bookstore|textbook|campus store/, /school|book/i],
    ];
    const usable = (buckets || []).filter(b => b.active !== false && !coverInfo(b).fullyCovered);
    for (const [kw, bucketRe] of rules) {
      if (!kw.test(hay)) continue;
      const hit = usable.find(b => bucketRe.test(b.name));
      if (hit) return hit.id;
    }
    return null;
  }

  function normalizeWeights(buckets) {
    const pool = buckets.filter(eligible);
    const total = pool.reduce((s, b) => s + Math.max(0, b.weight || 0), 0);
    return pool.map(b => ({ id: b.id, pct: total > 0 ? (b.weight || 0) / total * 100 : 100 / pool.length }));
  }

  return { allocate, allocateDirected, applyAllocations, undoAllocations, spendFromBucket, undoSpend, bucketsTotal, openBucket, startingSplit, reconcile, applyBuffer, parseReceiptText, suggestBucketForReceipt, rolloverCycle, normalizeWeights, splitByWeights, coverInfo, studentTarget, loanCoveredCents, totalCoveredCents };
});
