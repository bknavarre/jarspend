/* JarSpend allocation logic — shared by app + tests. Money = integer cents. */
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
   * the other open jars so no money vanishes. A fully covered bucket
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
  // waterfall used for pay. Negative balance lands in the open jar.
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
   *   No open jar -> remainder reported as bucketId '__extra' in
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
   * refills first). Negative buffer comes out of the open jar.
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


  /**
   * "I'm at…" place guess for spend (Brandon): location guesses the
   * restaurant / gas station / grocery / coffee shop you're at, which
   * picks the jar. Pure helpers here; app does consent + geolocation +
   * a no-key OpenStreetMap nearby-places lookup. Coords never stored.
   */
  const PLACE_TYPES = {
    restaurant: { label: 'Restaurant', emoji: '🍔', bucketRe: /eating|restaurant|food/i },
    gas: { label: 'Gas station', emoji: '⛽', bucketRe: /gas|transport|car/i },
    grocery: { label: 'Grocery', emoji: '🛒', bucketRe: /grocer/i },
    coffee: { label: 'Coffee', emoji: '☕', bucketRe: /coffee|eating|food/i },
    store: { label: 'Store', emoji: '🛍️', bucketRe: /shopping|store|fun|self/i },
    other: { label: 'Other', emoji: '📍', bucketRe: null },
  };
  // OSM tags (amenity/shop) or a place name -> place type, or null.
  function inferPlaceType(tags, name) {
    const t = tags || {};
    const amenity = String(t.amenity || '').toLowerCase();
    const shop = String(t.shop || '').toLowerCase();
    if (amenity === 'fuel') return 'gas';
    if (amenity === 'cafe') return 'coffee';
    if (['restaurant', 'fast_food', 'bar', 'pub', 'biergarten', 'food_court', 'ice_cream'].includes(amenity)) return 'restaurant';
    if (['supermarket', 'grocery', 'convenience', 'wholesale'].includes(shop)) return 'grocery';
    if (shop) return 'store';
    const hay = String(name || t.name || t.brand || '').toLowerCase();
    if (!hay) return null;
    if (/starbucks|coffee|cafe|café|dunkin|espresso/.test(hay)) return 'coffee';
    if (/shell|chevron|exxon|mobil|texaco|valero|quiktrip|racetrac|gas|fuel|petrol/.test(hay)) return 'gas';
    if (/kroger|aldi|h-e-b|heb\b|trader joe|safeway|publix|whole foods|grocery|supermarket|market/.test(hay)) return 'grocery';
    if (/pizza|burger|taco|grill|kitchen|diner|restaurant|chipotle|mcdonald|wendy|subway|panera|sushi|bbq|bakery|deli/.test(hay)) return 'restaurant';
    if (/walmart|target|store|shop|mall/.test(hay)) return 'store';
    return null;
  }
  function suggestBucketForPlaceType(type, buckets) {
    const info = PLACE_TYPES[type];
    if (!info || !info.bucketRe) return null;
    const usable = (buckets || []).filter(b => b.active !== false && !coverInfo(b).fullyCovered);
    // Coffee prefers a Coffee jar, then Eating Out (regex order handles it
    // only if Coffee sorts first — so try exact-ish first).
    if (type === 'coffee') {
      const c = usable.find(b => /coffee/i.test(b.name));
      if (c) return c.id;
    }
    const hit = usable.find(b => info.bucketRe.test(b.name));
    return hit ? hit.id : null;
  }
  // Parse an Overpass nearby-places response: first named element whose
  // tags infer a type. Returns {name, type} or null.
  function parseNearbyPlaces(json) {
    const els = json && Array.isArray(json.elements) ? json.elements : [];
    for (const el of els) {
      const tags = (el && el.tags) || {};
      const name = tags.name || tags.brand || null;
      const type = inferPlaceType(tags, name);
      if (type) return { name: name || PLACE_TYPES[type].label, type };
    }
    return null;
  }
  // Overpass QL: named food/fuel/grocery/coffee/shop places within ~180m.
  function nearbyPlacesQuery(lat, lon) {
    const r = 180, at = `(around:${r},${lat},${lon})`;
    return `[out:json][timeout:8];(` +
      `node["amenity"~"^(restaurant|fast_food|cafe|bar|pub|fuel|food_court|ice_cream)$"]${at};` +
      `way["amenity"~"^(restaurant|fast_food|cafe|bar|pub|fuel|food_court|ice_cream)$"]${at};` +
      `node["shop"]${at};way["shop"]${at};);out center tags 20;`;
  }

  /**
   * Location guess (optional, never blocks onboarding). College towns
   * with a rough cost tier; defaults are starting guesses only and
   * everything stays editable in Plan. Coordinates are used in the
   * moment to find the nearest town — the app stores only the city /
   * tier guess, never the coordinates.
   */
  const TIER_DEFAULTS = {
    low:      { label: 'lower-cost town', rent: 550, groceries: 200, eatingOut: 100, gas: 140, utilities: 80,  phone: 55, school: 80, savings: 75 },
    medium:   { label: 'mid-cost town',   rent: 750, groceries: 240, eatingOut: 130, gas: 150, utilities: 95,  phone: 55, school: 80, savings: 75 },
    high:     { label: 'higher-cost city', rent: 1050, groceries: 300, eatingOut: 170, gas: 160, utilities: 110, phone: 60, school: 90, savings: 75 },
    veryhigh: { label: 'very high-cost city', rent: 1350, groceries: 340, eatingOut: 200, gas: 120, utilities: 120, phone: 60, school: 90, savings: 75 },
  };
  // [city, state, lat, lon, tier, school hint]
  const COLLEGE_TOWNS = [
    ['Lubbock','TX',33.58,-101.85,'low','Texas Tech'],['College Station','TX',30.63,-96.33,'medium','Texas A&M'],
    ['Austin','TX',30.27,-97.74,'high','UT Austin'],['Houston','TX',29.76,-95.37,'medium','Houston'],
    ['Dallas','TX',32.78,-96.80,'high','Dallas'],['Fort Worth','TX',32.76,-97.33,'medium','TCU'],
    ['San Marcos','TX',29.76,-97.99,'medium','Texas State'],['Denton','TX',33.21,-97.13,'medium','UNT'],
    ['Waco','TX',31.55,-97.15,'medium','Baylor'],['El Paso','TX',31.76,-106.49,'low','UTEP'],
    ['San Antonio','TX',29.42,-98.49,'medium','UTSA'],['Corpus Christi','TX',27.80,-97.40,'low','Texas A&M–Corpus'],
    ['Tyler','TX',32.35,-95.30,'low','UT Tyler'],['Nacogdoches','TX',31.60,-94.65,'low','SFA'],
    ['Huntsville','TX',30.72,-95.55,'low','Sam Houston'],['Canyon','TX',34.98,-101.92,'low','West Texas A&M'],
    ['Abilene','TX',32.45,-99.73,'low','Abilene'],['San Angelo','TX',31.46,-100.44,'low','Angelo State'],
    ['Laredo','TX',27.51,-99.51,'low','Texas A&M Intl'],['Edinburg','TX',26.30,-98.16,'low','UTRGV'],
    ['Beaumont','TX',30.08,-94.13,'low','Lamar'],['Stephenville','TX',32.22,-98.20,'low','Tarleton'],
    ['Kingsville','TX',27.52,-97.86,'low','Texas A&M–Kingsville'],['Commerce','TX',33.25,-95.90,'low','East Texas A&M'],
    ['Norman','OK',35.22,-97.44,'medium','OU'],['Stillwater','OK',36.12,-97.06,'low','Oklahoma State'],
    ['Fayetteville','AR',36.06,-94.16,'medium','Arkansas'],['Baton Rouge','LA',30.45,-91.15,'medium','LSU'],
    ['Oxford','MS',34.37,-89.52,'low','Ole Miss'],['Starkville','MS',33.45,-88.82,'low','Mississippi State'],
    ['Tuscaloosa','AL',33.21,-87.53,'low','Alabama'],['Auburn','AL',32.61,-85.48,'medium','Auburn'],
    ['Athens','GA',33.96,-83.36,'medium','UGA'],['Gainesville','FL',29.65,-82.32,'medium','Florida'],
    ['Tallahassee','FL',30.44,-84.28,'medium','Florida State'],['Columbia','SC',34.00,-81.03,'medium','South Carolina'],
    ['Clemson','SC',34.68,-82.84,'medium','Clemson'],['Knoxville','TN',35.96,-83.92,'medium','Tennessee'],
    ['Lexington','KY',38.04,-84.50,'medium','Kentucky'],['Columbus','OH',39.96,-83.00,'medium','Ohio State'],
    ['Ann Arbor','MI',42.28,-83.74,'high','Michigan'],['East Lansing','MI',42.74,-84.55,'medium','Michigan State'],
    ['Madison','WI',43.07,-89.40,'medium','Wisconsin'],['Iowa City','IA',41.66,-91.53,'medium','Iowa'],
    ['Lincoln','NE',40.81,-96.70,'medium','Nebraska'],['Lawrence','KS',38.97,-95.24,'medium','Kansas'],
    ['Manhattan','KS',39.18,-96.57,'low','Kansas State'],['Boulder','CO',40.01,-105.27,'high','CU Boulder'],
    ['Fort Collins','CO',40.59,-105.08,'medium','Colorado State'],['Tempe','AZ',33.42,-111.94,'high','Arizona State'],
    ['Tucson','AZ',32.22,-110.97,'medium','Arizona'],['Salt Lake City','UT',40.76,-111.89,'medium','Utah'],
    ['Boise','ID',43.62,-116.21,'medium','Boise State'],['Eugene','OR',44.05,-123.09,'medium','Oregon'],
    ['Corvallis','OR',44.56,-123.26,'medium','Oregon State'],['Seattle','WA',47.61,-122.33,'high','Washington'],
    ['Portland','OR',45.52,-122.68,'high','Portland State'],['Berkeley','CA',37.87,-122.27,'veryhigh','UC Berkeley'],
    ['Los Angeles','CA',34.05,-118.24,'veryhigh','UCLA / USC'],['San Diego','CA',32.72,-117.16,'veryhigh','San Diego'],
    ['Davis','CA',38.54,-121.74,'high','UC Davis'],['Santa Barbara','CA',34.42,-119.70,'veryhigh','UCSB'],
    ['Chicago','IL',41.88,-87.63,'high','Chicago'],['Boston','MA',42.36,-71.06,'veryhigh','Boston'],
    ['New York','NY',40.71,-74.01,'veryhigh','NYC'],['Philadelphia','PA',39.95,-75.17,'high','Philadelphia'],
    ['Pittsburgh','PA',40.44,-79.99,'medium','Pitt'],['State College','PA',40.79,-77.86,'medium','Penn State'],
    ['Charlottesville','VA',38.03,-78.48,'high','UVA'],['Blacksburg','VA',37.23,-80.41,'medium','Virginia Tech'],
    ['Chapel Hill','NC',35.91,-79.05,'medium','UNC'],['Durham','NC',36.00,-78.90,'medium','Duke'],
    ['Raleigh','NC',35.78,-78.64,'medium','NC State'],['Bloomington','IN',39.17,-86.53,'medium','Indiana'],
    ['West Lafayette','IN',40.43,-86.91,'medium','Purdue'],['Champaign','IL',40.12,-88.24,'medium','Illinois'],
    ['Minneapolis','MN',44.98,-93.27,'medium','Minnesota'],['Atlanta','GA',33.75,-84.39,'high','Georgia Tech'],
    ['Nashville','TN',36.16,-86.78,'high','Vanderbilt'],['Denver','CO',39.74,-104.99,'high','Denver'],
    ['Phoenix','AZ',33.45,-112.07,'high','Phoenix'],['Las Vegas','NV',36.17,-115.14,'medium','UNLV'],
    ['Albuquerque','NM',35.08,-106.65,'medium','New Mexico'],['Oklahoma City','OK',35.47,-97.52,'medium','Oklahoma City'],
    ['Kansas City','MO',39.10,-94.58,'medium','Kansas City'],['Columbia','MO',38.95,-92.33,'low','Missouri'],
    ['Ames','IA',42.03,-93.61,'low','Iowa State'],['Morgantown','WV',39.63,-79.96,'low','West Virginia'],
    ['Burlington','VT',44.48,-73.21,'high','Vermont'],['Amherst','MA',42.37,-72.52,'high','UMass'],
    ['Providence','RI',41.82,-71.41,'high','Brown'],['New Haven','CT',41.31,-72.93,'high','Yale'],
    ['Ithaca','NY',42.44,-76.50,'medium','Cornell'],['Syracuse','NY',43.05,-76.15,'medium','Syracuse'],
    ['Buffalo','NY',42.89,-78.88,'medium','Buffalo'],['Richmond','VA',37.54,-77.44,'medium','VCU'],
  ];
  const STATE_TIER = { CA:'high', NY:'high', MA:'high', WA:'high', CO:'medium', TX:'medium', FL:'medium', IL:'medium', GA:'medium', NC:'medium', AZ:'medium', OR:'medium', VA:'medium', PA:'medium', OH:'medium', MI:'medium', MN:'medium', WI:'medium', TN:'medium', SC:'medium', AL:'low', MS:'low', AR:'low', OK:'low', KS:'low', NE:'low', IA:'low', MO:'low', KY:'low', WV:'low', NM:'low', ID:'low', UT:'medium', NV:'medium', LA:'medium', IN:'medium' };
  function haversineKm(lat1, lon1, lat2, lon2) {
    const r = Math.PI / 180, R = 6371;
    const dLat = (lat2 - lat1) * r, dLon = (lon2 - lon1) * r;
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * r) * Math.cos(lat2 * r) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(a));
  }
  function locationDefaults(tier) {
    return { ...(TIER_DEFAULTS[tier] || TIER_DEFAULTS.medium), tier: TIER_DEFAULTS[tier] ? tier : 'medium' };
  }
  // Nearest known college town to coords. Far away = no place claim,
  // just mid-cost defaults so onboarding never blocks.
  function guessFromCoords(lat, lon) {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    let best = null;
    for (const [city, state, la, lo, tier, school] of COLLEGE_TOWNS) {
      const km = haversineKm(lat, lon, la, lo);
      if (!best || km < best.distanceKm) best = { city, state, tier, school, distanceKm: Math.round(km) };
    }
    if (!best || best.distanceKm > 160) {
      return { city: null, state: null, school: null, tier: 'medium', distanceKm: best ? best.distanceKm : null,
        confidence: 'low', defaults: locationDefaults('medium') };
    }
    return { ...best, confidence: best.distanceKm <= 40 ? 'high' : 'medium', defaults: locationDefaults(best.tier) };
  }
  function tierForCityState(city, state) {
    const c = String(city || '').trim().toLowerCase(), st = String(state || '').trim().toUpperCase();
    const hit = COLLEGE_TOWNS.find(t => t[0].toLowerCase() === c && (!st || t[1] === st));
    if (hit) return { city: hit[0], state: hit[1], tier: hit[4], school: hit[5], confidence: 'high', defaults: locationDefaults(hit[4]) };
    const tier = STATE_TIER[st] || 'medium';
    return { city: city || null, state: st || null, tier, school: null, confidence: city ? 'medium' : 'low', defaults: locationDefaults(tier) };
  }
  // Parse a free reverse-geocode response (BigDataCloud client shape,
  // with Nominatim-ish fallbacks). Returns a tier guess or null.
  function parseReverseGeocode(json) {
    if (!json || typeof json !== 'object') return null;
    const city = json.city || json.locality || (json.address && (json.address.city || json.address.town || json.address.village)) || null;
    const rawState = json.principalSubdivisionCode || json.principalSubdivision ||
      (json.address && (json.address.state_code || json.address.state)) || '';
    const state = String(rawState).split('-').pop().trim();
    if (!city && !state) return null;
    return tierForCityState(city, state.length === 2 ? state : '');
  }

  /**
   * Spend requires a bucket (Brandon): choose an existing jar or make a
   * new one inline. canConfirmSpend is the gate — amount > 0 AND a real,
   * active, not-fully-covered bucket chosen. No generic outgoing.
   */
  function canConfirmSpend(buckets, bucketId, amountCents) {
    if (!bucketId || !(amountCents > 0)) return false;
    const b = buckets.find(x => x.id === bucketId);
    return !!b && b.active !== false && !coverInfo(b).fullyCovered;
  }
  // Build a bucket from the inline "+ New jar" form. Name required
  // (null if blank); emoji defaults 🫙; target optional (null = no cap);
  // small default weight so it joins future splits gently.
  function makeSpendBucket(buckets, opts) {
    const name = String((opts && opts.name) || '').trim().slice(0, 28);
    if (!name) return null;
    const target = opts && opts.targetCents != null && opts.targetCents > 0
      ? Math.round(opts.targetCents) : null;
    return {
      id: (opts && opts.id) || null, name,
      emoji: String((opts && opts.emoji) || '').trim().slice(0, 4) || '🫙',
      color: (opts && opts.color) || '#7c4dff',
      targetCents: target, weight: 5, dueDay: null, rollover: true,
      filledCents: 0, active: true,
      sortOrder: buckets.reduce((m, b) => Math.max(m, (b.sortOrder ?? -1) + 1), 0),
      cover: { type: 'me', helperName: '', coverCents: null, coverPct: null, loanCents: null, trackBorrowed: false },
    };
  }

  /**
   * Legacy one-tap "Outgoing" (no longer used by the UI — spend now
   * requires choosing a bucket). Kept for old saves/tests compat. Money comes out of
   * the open-ended Fun/Self bucket (that's what it's for); if there is
   * none, the fullest everyday bucket; fully covered buckets never.
   */
  function outgoingBucket(buckets) {
    const usable = buckets.filter(b => b.active !== false && !coverInfo(b).fullyCovered)
      .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
    if (!usable.length) return null;
    return usable.find(b => studentTarget(b) == null && /fun|self|extra|outgoing/i.test(b.name))
      || usable.find(b => studentTarget(b) == null)
      || usable.slice().sort((a, b) => b.filledCents - a.filledCents)[0];
  }
  function spendOutgoing(buckets, amountCents) {
    const target = outgoingBucket(buckets);
    if (!target) return null;
    const r = spendFromBucket(buckets, target.id, amountCents);
    return r ? { ...r, outgoing: true } : null;
  }

  /**
   * The glance: one answer to "am I okay?" Big jars + % full + $ to go
   * on the home screen; this picks the headline. Student's part only —
   * family/loan-covered money never counts against them.
   */
  function glanceStatus(buckets) {
    const active = buckets.filter(b => b.active !== false);
    const filledCents = active.reduce((s, b) => s + b.filledCents, 0);
    const targetCents = active.reduce((s, b) => s + (studentTarget(b) || 0), 0);
    const over = active.filter(b => b.filledCents < 0);
    const pct = targetCents > 0 ? Math.max(0, Math.min(100, Math.round(
      active.reduce((s, b) => s + Math.max(0, Math.min(b.filledCents, studentTarget(b) || 0)), 0) / targetCents * 100))) : null;
    const toGoCents = Math.max(0, targetCents - active.reduce((s, b) =>
      s + Math.max(0, Math.min(b.filledCents, studentTarget(b) || 0)), 0));
    const rent = active.find(b => /rent|dues/i.test(b.name) && studentTarget(b) > 0);
    const rentDone = !!rent && rent.filledCents >= studentTarget(rent);
    let status, headline, subline;
    if (over.length) {
      status = 'careful';
      headline = '⚠️ Careful — one jar is over';
      subline = `${over.map(b => b.name).join(' + ')} over by ${over.reduce((s, b) => s - b.filledCents, 0) / 100 >= 1 ? '$' + Math.round(over.reduce((s, b) => s - b.filledCents, 0) / 100) : 'a little'}. Next pay refills it first.`;
    } else if (rentDone) {
      status = 'okay'; headline = `✅ You're okay — ${rent.name} is covered`;
      subline = 'Everything else just gets a bigger share now.';
    } else if (pct != null && pct >= 70) {
      status = 'okay'; headline = "✅ You're okay";
      subline = `Jars are ${pct}% full. Keep doing what you're doing.`;
    } else if (pct != null && pct >= 35) {
      status = 'getting-there'; headline = '🫙 Getting there';
      subline = `Jars are ${pct}% full${rent ? ` · $${Math.max(0, Math.round((studentTarget(rent) - rent.filledCents) / 100))} to go on ${rent.name}` : ''}.`;
    } else if (filledCents > 0) {
      status = 'starting'; headline = '🌱 Just getting started';
      subline = rent ? `$${Math.max(0, Math.round((studentTarget(rent) - rent.filledCents) / 100))} to go on ${rent.name} — it fills first.` : 'Next pay fills the jars.';
    } else {
      status = 'empty'; headline = '🫙 Ready when you are';
      subline = 'Tap “I got paid” and watch the jars fill.';
    }
    return { status, headline, subline, filledCents, targetCents, pct, toGoCents,
      overCount: over.length, rentDone };
  }

  function normalizeWeights(buckets) {
    const pool = buckets.filter(eligible);
    const total = pool.reduce((s, b) => s + Math.max(0, b.weight || 0), 0);
    return pool.map(b => ({ id: b.id, pct: total > 0 ? (b.weight || 0) / total * 100 : 100 / pool.length }));
  }

  return { allocate, allocateDirected, applyAllocations, undoAllocations, spendFromBucket, undoSpend, bucketsTotal, openBucket, startingSplit, reconcile, applyBuffer, parseReceiptText, suggestBucketForReceipt, rolloverCycle, normalizeWeights, splitByWeights, coverInfo, studentTarget, loanCoveredCents, totalCoveredCents, guessFromCoords, tierForCityState, parseReverseGeocode, locationDefaults, outgoingBucket, spendOutgoing, canConfirmSpend, makeSpendBucket, inferPlaceType, suggestBucketForPlaceType, parseNearbyPlaces, nearbyPlacesQuery, PLACE_TYPES, glanceStatus, COLLEGE_TOWNS, TIER_DEFAULTS };
});
