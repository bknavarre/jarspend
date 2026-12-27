'use strict';
const $ = s => document.querySelector(s);
const KEY = 'payday-buckets-v1';
const money = c => '$' + (c / 100).toLocaleString(undefined, { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 });
const uid = () => 'b' + Math.random().toString(36).slice(2, 9);
const L = window.BucketsLogic;

/* ---------- College presets: name, emoji, color, target$, weight%, due, rollover, why ----------
   Weights are shares of each payment until a bucket hits its target, then it
   drops out and the rest re-normalize. Targets are realistic monthly amounts
   for a student; onboarding scales them to stated income/rent. */
const PRESETS = {
  offcampus: { label: '🏠 Off-campus apartment', desc: 'Rent + roommates. Rent is the boss level — it fills first, then food and gas get more.',
    buckets: [
      ['Rent', '🏠', '#7c4dff', 650, 45, 1, true], ['Groceries', '🛒', '#00b894', 220, 15, null, false],
      ['Eating Out', '🍔', '#ff6b9d', 120, 8, null, false], ['Gas / Transport', '⛽', '#f39c12', 140, 9, null, false],
      ['Utilities + Wi-Fi', '💡', '#0984e3', 90, 7, 15, true], ['Phone', '📱', '#6c5ce7', 55, 4, 20, true],
      ['School / Books', '📚', '#e17055', 80, 4, null, true], ['Savings', '🐷', '#00cec9', 75, 5, null, true],
      ['Fun / Self', '🎉', '#fd79a8', null, 3, null, true]] },
  dorm: { label: '🛏️ Dorm + meal plan', desc: 'Housing and most food are covered, so pay goes to extras, school spikes, and savings.',
    buckets: [
      ['Snacks / Extras', '🍿', '#00b894', 120, 20, null, false], ['Eating Out', '🍔', '#ff6b9d', 100, 15, null, false],
      ['School / Books', '📚', '#e17055', 100, 15, null, true], ['Transport / Parking', '🚌', '#f39c12', 80, 10, null, false],
      ['Phone', '📱', '#6c5ce7', 55, 10, 20, true], ['Laundry / Toiletries', '🧺', '#0984e3', 50, 8, null, false],
      ['Savings', '🐷', '#00cec9', 75, 10, null, true], ['Fun / Self', '🎉', '#fd79a8', null, 12, null, true]] },
  home: { label: '🏡 Living at home', desc: 'No rent — this is the wealth-building setup. Savings gets the biggest slice.',
    buckets: [
      ['Savings', '🐷', '#00cec9', 200, 30, null, true], ['Gas / Transport', '⛽', '#f39c12', 140, 18, null, false],
      ['School / Books', '📚', '#e17055', 100, 14, null, true], ['Food / Eating Out', '🍔', '#ff6b9d', 120, 14, null, false],
      ['Phone', '📱', '#6c5ce7', 55, 8, 20, true], ['Fun / Self', '🎉', '#fd79a8', null, 16, null, true]] },
  greek: { label: '🏛️ Greek life / org dues', desc: 'Dues behave like rent: a fixed amount with a due date, so they fill early and heavy.',
    buckets: [
      ['Dues', '🏛️', '#7c4dff', 250, 32, 1, true], ['Groceries', '🛒', '#00b894', 180, 16, null, false],
      ['Eating Out / Social', '🍔', '#ff6b9d', 140, 13, null, false], ['Gas / Transport', '⛽', '#f39c12', 120, 10, null, false],
      ['Phone', '📱', '#6c5ce7', 55, 6, 20, true], ['School / Books', '📚', '#e17055', 80, 8, null, true],
      ['Savings', '🐷', '#00cec9', 60, 7, null, true], ['Fun / Self', '🎉', '#fd79a8', null, 8, null, true]] },
  simple: { label: '🪣 Keep it simple (4 buckets)', desc: "Brandon's original: rent, food, gas, self. Rent heavy until it's covered.",
    buckets: [
      ['Rent', '🏠', '#7c4dff', 650, 55, 1, true], ['Food', '🍔', '#00b894', 250, 18, null, false],
      ['Gas', '⛽', '#f39c12', 140, 12, null, false], ['Self', '🎉', '#fd79a8', null, 15, null, true]] },
};
const INCOME_TYPES = [['shift', '🕐 Shift'], ['check', '🧾 Paycheck'], ['tips', '💵 Tips'],
  ['gig', '🚗 Gig'], ['allowance', '🎁 Allowance'], ['family', '💛 Family help'], ['refund', '🏫 Aid refund'], ['other', '✨ Other']];

function presetBuckets(key, opts = {}) {
  const p = PRESETS[key];
  const income = opts.income || 0;
  const targetSum = p.buckets.reduce((s, b) => s + (b[3] || 0), 0);
  // Scale targets toward stated income (keep within 0.6x–1.3x so numbers stay sane)
  let scale = income > 0 && targetSum > 0 ? Math.min(1.3, Math.max(0.6, income / targetSum)) : 1;
  return p.buckets.map((b, i) => ({
    id: uid(), name: b[0], emoji: b[1], color: b[2],
    targetCents: b[3] == null ? null : Math.round((b[0] === 'Rent' && opts.rent ? opts.rent : b[3] * scale)) * 100,
    weight: b[4], dueDay: b[5], rollover: b[6], filledCents: 0, active: true, sortOrder: i,
    cover: { type: 'me', helperName: '', coverCents: null, coverPct: null, loanCents: null, trackBorrowed: false },
  }));
}

let state = load();
function load() {
  try { const s = JSON.parse(localStorage.getItem(KEY)); if (s && s.buckets) return s; } catch (e) {}
  return null;
}
function save() { localStorage.setItem(KEY, JSON.stringify(state)); }
function freshState(presetKey, opts) {
  return { version: 1, onboarded: true, preset: presetKey, mode: 'percentage',
    cycleType: 'monthly', resetDay: 1, semesterStart: '', cycleStart: cycleStartFor(new Date(), 'monthly', 1, ''),
    buckets: presetBuckets(presetKey, opts), history: [], incomeType: opts.incomeType || 'shift' };
}
function cycleStartFor(now, type, resetDay, semStart) {
  if (type === 'semester' && semStart) return semStart;
  const d = new Date(now.getFullYear(), now.getMonth(), Math.min(resetDay, 28));
  if (now < d) d.setMonth(d.getMonth() - 1);
  return d.toISOString().slice(0, 10);
}
function cycleEnd() {
  const start = new Date(state.cycleStart + 'T00:00:00');
  if (state.cycleType === 'semester') { const e = new Date(start); e.setDate(e.getDate() + 16 * 7); return e; }
  const e = new Date(start); e.setMonth(e.getMonth() + 1); return e;
}
function maybeRollover() {
  if (!state) return;
  if (new Date() >= cycleEnd()) {
    const r = L.rolloverCycle(state.buckets);
    state.buckets = r.buckets;
    state.cycleStart = cycleStartFor(new Date(), state.cycleType, state.resetDay, state.semesterStart);
    state.history = state.history.filter(h => new Date(h.date) >= new Date(state.cycleStart));
    save();
    toast(r.sweptCents > 0 ? `New cycle! ${money(r.sweptCents)} leftover swept to your open bucket.` : 'New cycle started 🎉');
  }
}

/* ---------- Render ---------- */
function render() {
  if (!state) return;
  const active = state.buckets.filter(b => b.active !== false).sort((a, b) => a.sortOrder - b.sortOrder);
  const filled = active.reduce((s, b) => s + b.filledCents, 0);
  const target = active.reduce((s, b) => s + (L.studentTarget(b) || 0), 0); // your part only; help comes off the top
  const income = state.history.reduce((s, h) => s + h.amountCents, 0);
  $('#totalFilled').textContent = money(filled);
  $('#totalTarget').textContent = money(target);
  $('#cycleIncome').textContent = money(income);
  const end = cycleEnd();
  $('#cycleLine').textContent = `${state.cycleType === 'semester' ? 'Semester' : 'Monthly'} cycle · resets ${end.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;
  renderPace(active, income);
  renderHelpBanner(active);
  const shares = Object.fromEntries(L.normalizeWeights(state.buckets).map(x => [x.id, x.pct]));
  $('#buckets').innerHTML = active.map(b => {
    const info = L.coverInfo(b);
    const gross = b.targetCents;
    const mine = info.studentTargetCents;
    const covered = info.coveredCents === Infinity ? (gross || 0) : info.coveredCents;
    const done = mine != null && mine > 0 && b.filledCents >= mine;
    const reserve = mine != null && b.filledCents > mine;
    const coverPct = gross ? Math.min(100, covered / gross * 100) : (info.fullyCovered ? 100 : 0);
    const minePct = gross ? Math.min(100 - coverPct, b.filledCents / gross * 100) : (info.fullyCovered ? 0 : 100);
    const totalPct = gross ? Math.round(Math.min(100, (covered + b.filledCents) / gross * 100)) : null;
    let amt, coverLine = '', badge = '';
    if (info.fullyCovered) {
      amt = gross ? `${money(gross)} total · your part $0` : 'your part $0';
      coverLine = info.type === 'loan'
        ? `🎓 Covered by loans — no cash needed`
        : `${info.icon} ${escapeHtml(info.sourceLabel)} covers ${gross ? 'all ' + money(gross) : 'it all'}`;
      badge = `<span class="badge ${info.type === 'loan' ? 'loan' : 'help'}">${info.icon} Covered ✓</span>`;
    } else if (covered > 0 && gross) {
      amt = `your part ${money(b.filledCents)} / ${money(mine)}${done ? '' : ` · gets ~${Math.round(shares[b.id] || 0)}% next`}`;
      coverLine = `${info.icon} ${escapeHtml(b.name)} ${money(gross)} — ${escapeHtml(info.sourceLabel)} covers ${money(covered)}, your part ${money(mine)}`;
      if (done) badge = `<span class="badge">${reserve ? 'Reserved ahead ✓' : 'Your part DONE 🎉'}</span>`;
    } else {
      amt = `${money(b.filledCents)}${gross ? ' / ' + money(gross) : ' · no cap'}${done ? '' : ` · gets ~${Math.round(shares[b.id] || 0)}% next`}`;
      if (done) badge = `<span class="badge">${reserve ? 'Reserved ahead ✓' : 'DONE 🎉'}</span>`;
    }
    return `<button class="bucket ${done || info.fullyCovered ? 'done' : ''}" data-id="${b.id}" aria-label="${escapeHtml(b.name)}, ${escapeHtml(amt)}${coverLine ? '. ' + escapeHtml(coverLine) : ''}">
      <span class="emoji">${b.emoji}</span>
      <div class="name">${escapeHtml(b.name)}</div>
      <div class="amt">${amt}</div>
      ${coverLine ? `<div class="cover-line">${coverLine}</div>` : ''}
      <div class="jar">${covered > 0 || info.fullyCovered ? `<div class="fill covered" style="height:${coverPct}%"></div>` : ''}<div class="fill mine" style="height:${minePct}%;bottom:${coverPct}%;background:${b.color}"></div><div class="pct">${totalPct != null ? totalPct + '%' : '∞'}</div></div>
      ${badge}
    </button>`;
  }).join('');
  document.querySelectorAll('.bucket').forEach(el => el.onclick = () => openBucket(el.dataset.id));
  $('#history').innerHTML = state.history.slice().reverse().slice(0, 12).map(h =>
    `<li><span>${labelFor(h.type)}<div class="when">${new Date(h.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</div></span><b>+${money(h.amountCents)}</b></li>`).join('');
  $('#historyEmpty').hidden = state.history.length > 0;
  $('#undoBtn').disabled = !state.history.length;
}
function renderHelpBanner(active) {
  const banner = $('#helpBanner');
  const covered = L.totalCoveredCents(active);
  const loan = L.loanCoveredCents(active);
  if (!covered && !loan) { banner.hidden = true; return; }
  const helpers = [...new Set(active.map(b => L.coverInfo(b)).filter(i => i.type !== 'me' && i.coveredCents > 0).map(i => i.sourceLabel))];
  let msg = `💛 ${helpers.join(' + ')} cover${helpers.length === 1 && !/s$/.test(helpers[0]) ? 's' : ''} ${money(covered)}/mo — your buckets only ask you for your part.`;
  if (loan > 0) msg += ` 🎓 Loans cover ${money(loan)}/mo (about ${money(loan * 4)} this semester) — just so you know, no shame in it.`;
  banner.hidden = false; banner.textContent = msg;
}
function renderPace(active, income) {
  const banner = $('#paceBanner');
  const rent = active.find(b => /rent|dues/i.test(b.name) && L.studentTarget(b) > 0 && b.filledCents < L.studentTarget(b));
  if (!rent) {
    const doneRent = active.find(b => /rent|dues/i.test(b.name) && L.studentTarget(b) != null && b.filledCents >= L.studentTarget(b));
    if (doneRent) { banner.hidden = false; banner.className = 'banner good'; banner.textContent = `🎉 ${doneRent.name} is covered! Now every dollar splits bigger into the other buckets.`; }
    else banner.hidden = true;
    return;
  }
  const now = new Date();
  let due = new Date(now.getFullYear(), now.getMonth(), rent.dueDay || 1);
  if (due < now) due.setMonth(due.getMonth() + 1);
  const days = Math.max(1, Math.ceil((due - now) / 864e5));
  const need = L.studentTarget(rent) - rent.filledCents; // only your part — help already came off
  const perDay = need / days;
  const cycleDays = Math.max(1, (now - new Date(state.cycleStart)) / 864e5);
  const pacePerDay = income / cycleDays;
  banner.hidden = false;
  if (days <= 10 && perDay > pacePerDay * 0.6) {
    banner.className = 'banner';
    banner.textContent = `⏰ ${rent.name} needs ${money(need)} more in ${days} day${days > 1 ? 's' : ''} (about ${money(Math.round(perDay))}/day). Extra shift money will mostly land here until it's covered.`;
  } else {
    banner.className = 'banner good';
    banner.textContent = `🏠 ${money(need)} to go on ${rent.name}, due in ${days} days. You're on pace.`;
  }
}
const labelFor = t => (INCOME_TYPES.find(x => x[0] === t) || ['', t])[1];
const escapeHtml = s => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let toastTimer;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 3600); }
function confetti() {
  const box = $('#confetti'); box.innerHTML = '';
  const bits = ['🎉', '🪣', '💸', '⭐', '🎊'];
  for (let i = 0; i < 36; i++) {
    const s = document.createElement('span');
    s.textContent = bits[i % bits.length];
    s.style.left = Math.random() * 100 + 'vw';
    s.style.animationDelay = (Math.random() * 0.7) + 's';
    box.appendChild(s);
  }
  setTimeout(() => box.innerHTML = '', 3600);
}

/* ---------- Sheets ---------- */
function openSheet(id) { $(id).hidden = false; const f = $(id).querySelector('input,button:not(.sheet-x)'); if (f) setTimeout(() => f.focus(), 60); }
function closeSheets() { document.querySelectorAll('.sheet-backdrop').forEach(s => s.hidden = true); }
document.querySelectorAll('[data-close]').forEach(b => b.onclick = closeSheets);
document.querySelectorAll('.sheet-backdrop').forEach(s => s.addEventListener('click', e => { if (e.target === s) closeSheets(); }));
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeSheets(); });

/* ---------- Got paid ---------- */
let incomeType = 'shift';
function buildIncomeChips() {
  $('#incomeTypes').innerHTML = INCOME_TYPES.map(([v, l]) =>
    `<button class="chip" role="radio" aria-checked="${v === incomeType}" data-v="${v}">${l}</button>`).join('');
  document.querySelectorAll('#incomeTypes .chip').forEach(c => c.onclick = () => { incomeType = c.dataset.v; buildIncomeChips(); preview(); });
}
function effectiveBuckets() {
  // Aid refund: scale targets by months so future months get reserved.
  if (incomeType !== 'refund') return state.buckets;
  const months = Math.max(1, Math.min(12, +$('#refundMonths').value || 4));
  return state.buckets.map(b => b.targetCents == null ? b : { ...b, targetCents: b.targetCents * months,
    cover: b.cover ? { ...b.cover, coverCents: b.cover.coverCents == null ? null : b.cover.coverCents * months } : b.cover });
}
function currentAllocations() {
  const cents = Math.round((parseFloat($('#paidAmount').value) || 0) * 100);
  if (cents <= 0) return { cents: 0, allocs: [] };
  let allocs = incomeType === 'family' && $('#familyDest').value
    ? L.allocateDirected(state.buckets, cents, $('#familyDest').value, state.mode)
    : L.allocate(effectiveBuckets(), cents, state.mode);
  // '__extra' -> first open bucket, or create Self on the fly at confirm time
  const extra = allocs.find(a => a.bucketId === '__extra');
  if (extra) {
    const open = state.buckets.find(b => b.targetCents == null && b.active !== false);
    if (open) {
      allocs = allocs.filter(a => a !== extra);
      const ex = allocs.find(a => a.bucketId === open.id);
      if (ex) ex.amountCents += extra.amountCents; else allocs.push({ bucketId: open.id, amountCents: extra.amountCents });
    }
  }
  return { cents, allocs };
}
function buildFamilyDest() {
  const sel = $('#familyDest');
  const cur = sel.value;
  sel.innerHTML = '<option value="">🪣 Split like pay (all buckets)</option>' +
    state.buckets.filter(b => b.active !== false).sort((a, b) => a.sortOrder - b.sortOrder)
      .map(b => `<option value="${b.id}">${b.emoji} Straight to ${escapeHtml(b.name)}${L.coverInfo(b).fullyCovered ? ' (already covered — will split)' : ''}</option>`).join('');
  if ([...sel.options].some(o => o.value === cur)) sel.value = cur;
}
function preview() {
  $('#refundBox').hidden = incomeType !== 'refund';
  $('#familyBox').hidden = incomeType !== 'family';
  if (incomeType === 'family') buildFamilyDest();
  const { cents, allocs } = currentAllocations();
  $('#confirmPaid').disabled = cents <= 0;
  if (!cents) { $('#splitPreview').innerHTML = '<p class="hint">Type an amount and watch the split.</p>'; return; }
  const byId = Object.fromEntries(state.buckets.map(b => [b.id, b]));
  $('#splitPreview').innerHTML = allocs.sort((a, b) => b.amountCents - a.amountCents).map(a => {
    const b = byId[a.bucketId] || { emoji: '🎉', name: 'Extra / Self', color: '#fd79a8' };
    const st = L.studentTarget(b); const willFinish = st > 0 && b.filledCents < st && b.filledCents + a.amountCents >= st;
    return `<div class="prow"><span>${b.emoji}</span><span style="min-width:96px"><b>${escapeHtml(b.name)}</b>${willFinish ? ' 🎉' : ''}</span>
      <span class="bar"><i style="width:${a.amountCents / cents * 100}%;background:${b.color}"></i></span>
      <span class="pamt">+${money(a.amountCents)}</span></div>`;
  }).join('') + (incomeType === 'refund' ? '<p class="hint">Targets scaled × months so this reserves future rent/bills instead of blowing out Fun.</p>' : '');
}
$('#gotPaidBtn').onclick = () => { incomeType = state.incomeType || 'shift'; buildIncomeChips(); $('#paidAmount').value = ''; preview(); openSheet('#paidSheet'); };
$('#paidAmount').addEventListener('input', preview);
$('#refundMonths').addEventListener('input', preview);
$('#familyDest').addEventListener('change', preview);
$('#confirmPaid').onclick = () => {
  const { cents, allocs } = currentAllocations();
  if (!cents) return;
  if (allocs.some(a => a.bucketId === '__extra')) {
    const self = { id: uid(), name: 'Extra / Self', emoji: '🎉', color: '#fd79a8', targetCents: null, weight: 10, dueDay: null, rollover: true, filledCents: 0, active: true, sortOrder: state.buckets.length, cover: { type: 'me' } };
    state.buckets.push(self);
    allocs.forEach(a => { if (a.bucketId === '__extra') a.bucketId = self.id; });
  }
  const before = Object.fromEntries(state.buckets.map(b => [b.id, b.filledCents]));
  state.buckets = L.applyAllocations(state.buckets, allocs);
  state.history.push({ id: uid(), date: new Date().toISOString(), type: incomeType, amountCents: cents, allocations: allocs });
  state.incomeType = incomeType;
  save(); closeSheets(); render();
  const finished = state.buckets.filter(b => { const st = L.studentTarget(b); return st > 0 && before[b.id] < st && b.filledCents >= st; });
  if (finished.length) { confetti(); toast(`🎉 ${finished.map(b => b.name).join(' + ')} DONE! The rest just got a bigger share.`); }
  else toast(incomeType === 'family' ? `💛 Family help added — ${money(cents)}` : `Split ${money(cents)} into ${allocs.length} buckets 🪣`);
};
$('#undoBtn').onclick = () => {
  const last = state.history.pop();
  if (!last) return;
  state.buckets = L.undoAllocations(state.buckets, last.allocations);
  save(); render(); toast(`Undid ${money(last.amountCents)}`);
};

/* ---------- Bucket edit ---------- */
let editingId = null;
function openBucket(id) {
  editingId = id;
  const b = state.buckets.find(x => x.id === id);
  $('#bucketTitle').textContent = `${b.emoji} ${b.name}`;
  $('#bName').value = b.name; $('#bEmoji').value = b.emoji; $('#bColor').value = b.color;
  $('#bTarget').value = b.targetCents == null ? '' : b.targetCents / 100;
  $('#bWeight').value = b.weight; $('#bDue').value = b.dueDay || '';
  $('#bRollover').checked = !!b.rollover; $('#bActive').checked = b.active !== false;
  $('#spendAmount').value = '';
  const cover = b.cover || { type: 'me' };
  $('#bCoverType').value = cover.type || 'me';
  $('#bHelper').value = cover.helperName || '';
  $('#bCoverMode').value = cover.coverPct != null ? 'pct' : 'amount';
  $('#bCoverAmt').value = cover.coverCents == null ? '' : cover.coverCents / 100;
  $('#bCoverPct').value = cover.coverPct == null ? '' : cover.coverPct;
  $('#bLoanAmt').value = cover.loanCents == null ? '' : cover.loanCents / 100;
  $('#bTrackBorrowed').checked = !!cover.trackBorrowed;
  updateCoverFields(); updateShareNote(); openSheet('#bucketSheet');
}
function readCoverFromForm() {
  const type = $('#bCoverType').value;
  if (type === 'me') return { type: 'me', helperName: '', coverCents: null, coverPct: null, loanCents: null, trackBorrowed: false };
  const pctMode = $('#bCoverMode').value === 'pct' && type !== 'family_all';
  return {
    type,
    helperName: $('#bHelper').value.trim(),
    coverCents: pctMode || type === 'family_all' || $('#bCoverAmt').value === '' ? null : Math.max(0, Math.round(+$('#bCoverAmt').value * 100)),
    coverPct: pctMode ? Math.min(100, Math.max(0, +$('#bCoverPct').value || 0)) : null,
    loanCents: type === 'split' && $('#bLoanAmt').value !== '' ? Math.max(0, Math.round(+$('#bLoanAmt').value * 100)) : null,
    trackBorrowed: (type === 'loan' || type === 'split') && $('#bTrackBorrowed').checked,
  };
}
function updateCoverFields() {
  const type = $('#bCoverType').value;
  $('#bCoverFields').hidden = type === 'me';
  const pctMode = $('#bCoverMode').value === 'pct';
  $('#bCoverAmtWrap').hidden = type === 'family_all' || pctMode;
  $('#bCoverPctWrap').hidden = type === 'family_all' || !pctMode;
  $('#bLoanAmtWrap').hidden = type !== 'split';
  $('#bTrackWrap').style.display = (type === 'loan' || type === 'split') ? '' : 'none';
  // Live preview against the target currently in the form
  const gross = $('#bTarget').value === '' ? null : Math.max(0, Math.round(+$('#bTarget').value * 100));
  const info = L.coverInfo({ targetCents: gross, filledCents: 0, cover: readCoverFromForm() });
  const name = $('#bName').value.trim() || 'This bucket';
  if (type === 'me') $('#bCoverNote').textContent = gross ? `You cover all ${money(gross)}.` : 'You cover it — no cap.';
  else if (info.fullyCovered) $('#bCoverNote').textContent = info.type === 'loan'
    ? `🎓 Covered by loans — no cash needed from your pay. This bucket sits out of splits.`
    : `${info.icon} ${info.sourceLabel} covers it all — your part is $0 and this bucket sits out of splits.`;
  else if (gross) $('#bCoverNote').textContent = `${info.icon} ${name} ${money(gross)} — ${info.sourceLabel} covers ${money(info.coveredCents)}, your part is ${money(info.studentTargetCents)}. Change or remove help anytime; your part recalculates.`;
  else $('#bCoverNote').textContent = 'Add a monthly target above so the covered amount can come off your part.';
}
['bCoverType','bCoverMode','bHelper','bCoverAmt','bCoverPct','bLoanAmt','bTarget','bName'].forEach(id =>
  document.getElementById(id).addEventListener('input', updateCoverFields));
function updateShareNote() {
  const w = +$('#bWeight').value || 0;
  const others = state.buckets.filter(b => b.id !== editingId && b.active !== false && (L.studentTarget(b) == null || b.filledCents < L.studentTarget(b)))
    .reduce((s, b) => s + (b.weight || 0), 0);
  $('#bShareNote').textContent = others + w > 0
    ? `Right now this bucket would get about ${Math.round(w / (others + w) * 100)}% of your next payment (weights re-normalize as buckets fill).` : '';
}
$('#bWeight').addEventListener('input', updateShareNote);
$('#addBucketBtn').onclick = () => {
  const ideas = [['Travel Home', '✈️', '#0984e3', 60, 6], ['Subscriptions', '🎧', '#6c5ce7', 30, 4],
    ['Giving', '💛', '#fdcb6e', 25, 4], ['Textbooks', '📖', '#e17055', 150, 8], ['Car / Repairs', '🚗', '#636e72', 80, 7],
    ['Emergency', '🛟', '#d63031', 100, 8], ['Coffee', '☕', '#a1887f', 40, 5], ['Insurance', '🛡️', '#0984e3', 120, 7]];
  const used = new Set(state.buckets.map(b => b.name));
  const idea = ideas.find(i => !used.has(i[0])) || ['New Bucket', '🪣', '#7c4dff', 50, 5];
  const b = { id: uid(), name: idea[0], emoji: idea[1], color: idea[2], targetCents: idea[3] * 100, weight: idea[4], dueDay: null, rollover: true, filledCents: 0, active: true, sortOrder: state.buckets.length, cover: { type: 'me' } };
  state.buckets.push(b); save(); render(); openBucket(b.id);
};
$('#bSave').onclick = () => {
  const b = state.buckets.find(x => x.id === editingId);
  b.name = $('#bName').value.trim() || b.name;
  b.emoji = $('#bEmoji').value.trim() || '🪣';
  b.color = $('#bColor').value;
  b.targetCents = $('#bTarget').value === '' ? null : Math.max(0, Math.round(+$('#bTarget').value * 100));
  b.weight = Math.max(0, +$('#bWeight').value || 0);
  b.dueDay = $('#bDue').value ? Math.min(31, Math.max(1, +$('#bDue').value)) : null;
  b.rollover = $('#bRollover').checked; b.active = $('#bActive').checked;
  b.cover = readCoverFromForm();
  save(); closeSheets(); render(); toast(L.coverInfo(b).fullyCovered ? `${b.name} covered — your part is $0 💛` : 'Bucket saved');
};
$('#bDelete').onclick = () => {
  const b = state.buckets.find(x => x.id === editingId);
  if (!confirm(`Delete ${b.name}? Money in it (${money(b.filledCents)}) moves to your open bucket.`)) return;
  const open = state.buckets.find(x => x.id !== editingId && x.targetCents == null);
  if (open) open.filledCents += b.filledCents;
  state.buckets = state.buckets.filter(x => x.id !== editingId);
  save(); closeSheets(); render();
};
function move(dir) {
  const sorted = state.buckets.slice().sort((a, b) => a.sortOrder - b.sortOrder);
  const i = sorted.findIndex(b => b.id === editingId), j = i + dir;
  if (j < 0 || j >= sorted.length) return;
  [sorted[i].sortOrder, sorted[j].sortOrder] = [sorted[j].sortOrder, sorted[i].sortOrder];
  save(); render(); toast('Moved — order matters most in Priority mode');
}
$('#bUp').onclick = () => move(-1);
$('#bDown').onclick = () => move(1);
$('#spendBtn').onclick = () => {
  const b = state.buckets.find(x => x.id === editingId);
  const cents = Math.round((parseFloat($('#spendAmount').value) || 0) * 100);
  if (cents <= 0) return;
  b.filledCents = Math.max(0, b.filledCents - cents);
  save(); closeSheets(); render(); toast(`Took ${money(cents)} out of ${b.name}`);
};

/* ---------- Plan ---------- */
function presetCards(container, onPick, selected) {
  container.innerHTML = Object.entries(PRESETS).map(([k, p]) =>
    `<button class="preset ${k === selected ? 'sel' : ''}" data-k="${k}"><b>${p.label}</b><p>${p.desc}</p>
     <p>${p.buckets.map(b => `${b[1]} ${b[0]} ${b[4]}%`).join(' · ')}</p></button>`).join('');
  container.querySelectorAll('.preset').forEach(el => el.onclick = () => onPick(el.dataset.k));
}
function helpLines() {
  return state.buckets.filter(b => b.active !== false)
    .map(b => ({ b, info: L.coverInfo(b) }))
    .filter(x => x.info.type !== 'me' && (x.info.coveredCents > 0 || x.info.fullyCovered));
}
function renderPlan() {
  const lines = helpLines();
  const loan = L.loanCoveredCents(state.buckets);
  $('#helpSummary').innerHTML = lines.length
    ? lines.map(({ b, info }) => `<div class="help-row"><span>${info.icon} <b>${escapeHtml(b.name)}</b> — ${escapeHtml(info.sourceLabel)} covers ${info.fullyCovered && b.targetCents ? 'all ' + money(b.targetCents) : money(info.coveredCents === Infinity ? 0 : info.coveredCents) + '/mo'}</span><span>your part <b>${money(info.studentTargetCents || 0)}</b></span></div>`).join('')
      + (loan > 0 ? `<p class="hint">🎓 Loans cover ${money(loan)}/mo — about ${money(loan * 4)} this semester. Awareness only; future-you says thanks for knowing.</p>` : '')
    : '<p class="hint">No help set up yet. Tap a bucket (Rent, Phone, Insurance…) and choose "Who covers this?" if family, loans, or a scholarship pay part of it.</p>';
  $('#modeChips').innerHTML = [['percentage', '⚖️ Percentage split'], ['priority', '🪜 Priority waterfall']]
    .map(([v, l]) => `<button class="chip ${state.mode === v ? 'sel' : ''}" data-v="${v}">${l}</button>`).join('');
  document.querySelectorAll('#modeChips .chip').forEach(c => c.onclick = () => { state.mode = c.dataset.v; save(); renderPlan(); render(); });
  $('#modeNote').textContent = state.mode === 'percentage'
    ? 'Every payment splits by weight. When a bucket hits its target it drops out and the rest get bigger shares automatically.'
    : 'Buckets fill one at a time in list order — rent completely first, then the next. Best if rent anxiety is the whole point.';
  $('#cycleType').value = state.cycleType;
  $('#resetDay').value = state.resetDay;
  $('#semesterStart').value = state.semesterStart || '';
  presetCards($('#presetList'), k => {
    if (!confirm(`Switch to "${PRESETS[k].label}"? Money in matching buckets is kept.`)) return;
    const old = Object.fromEntries(state.buckets.map(b => [b.name.toLowerCase(), b]));
    state.buckets = presetBuckets(k, {}).map(b => { const o = old[b.name.toLowerCase()];
      return o ? { ...b, filledCents: o.filledCents, cover: o.cover || b.cover } : b; });
    state.preset = k; save(); renderPlan(); render(); toast('Preset applied — tweak targets to your real numbers');
  }, state.preset);
}
$('#planBtn').onclick = () => { renderPlan(); openSheet('#planSheet'); };
$('#thankYouBtn').onclick = async () => {
  const lines = helpLines();
  const mine = state.buckets.filter(b => b.active !== false && L.studentTarget(b) > 0);
  const filledMine = mine.reduce((sum, b) => sum + Math.min(b.filledCents, L.studentTarget(b)), 0);
  const targetMine = mine.reduce((sum, b) => sum + L.studentTarget(b), 0);
  const text = lines.length
    ? `Hi! Quick BucketEasy update 💛\n` +
      lines.map(({ b, info }) => `${info.icon} ${b.name}: you cover ${info.fullyCovered && b.targetCents ? 'all ' + money(b.targetCents) : money(info.coveredCents === Infinity ? 0 : info.coveredCents)}, my part is ${money(info.studentTargetCents || 0)}.`).join('\n') +
      `\n🪣 My buckets: ${money(filledMine)} of my ${money(targetMine)} part filled this cycle.` +
      `\nThank you for helping — it really does make school easier.`
    : `Hi! Quick BucketEasy update 🪣 My buckets: ${money(filledMine)} of ${money(targetMine)} filled this cycle. Thank you for cheering me on!`;
  try { await navigator.clipboard.writeText(text); toast('💌 Thank-you snapshot copied — paste it in a text'); }
  catch (e) { prompt('Copy your thank-you snapshot:', text); }
};
$('#cycleType').onchange = e => { state.cycleType = e.target.value; state.cycleStart = cycleStartFor(new Date(), state.cycleType, state.resetDay, state.semesterStart); save(); render(); };
$('#resetDay').onchange = e => { state.resetDay = Math.min(28, Math.max(1, +e.target.value || 1)); save(); render(); };
$('#semesterStart').onchange = e => { state.semesterStart = e.target.value; if (state.cycleType === 'semester') state.cycleStart = e.target.value; save(); render(); };
$('#rolloverNow').onclick = () => {
  if (!confirm('Start a new cycle now? Leftovers sweep/roll per each bucket\'s setting.')) return;
  const r = L.rolloverCycle(state.buckets);
  state.buckets = r.buckets; state.cycleStart = new Date().toISOString().slice(0, 10); state.history = [];
  save(); closeSheets(); render(); toast('New cycle 🎉');
};
$('#exportBtn').onclick = () => {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
  a.download = 'bucketeasy-backup.json'; a.click(); URL.revokeObjectURL(a.href);
};
$('#importFile').onchange = e => {
  const f = e.target.files[0]; if (!f) return;
  f.text().then(t => { const s = JSON.parse(t); if (!s.buckets) throw 0; state = s; save(); closeSheets(); render(); toast('Backup imported'); })
    .catch(() => toast('That file did not look like a backup'));
};
$('#resetBtn').onclick = () => { if (confirm('Erase everything and start over?')) { localStorage.removeItem(KEY); location.reload(); } };

/* ---------- Onboarding ---------- */
let obPreset = 'offcampus', obIncome = 'shift';
function renderOnboard() {
  presetCards($('#obPresets'), k => { obPreset = k; renderOnboard(); }, obPreset);
  $('#obIncome').innerHTML = INCOME_TYPES.filter(([v]) => v !== 'refund' && v !== 'family').map(([v, l]) =>
    `<button class="chip ${v === obIncome ? 'sel' : ''}" data-v="${v}">${l}</button>`).join('');
  document.querySelectorAll('#obIncome .chip').forEach(c => c.onclick = () => { obIncome = c.dataset.v; renderOnboard(); });
  $('#obRentWrap').style.display = PRESETS[obPreset].buckets.some(b => b[0] === 'Rent') ? '' : 'none';
}
function applyOnboardingHelp(buckets) {
  const matchers = {
    rent: { re: /rent|dues/i, make: () => ['Rent', '🏠', '#7c4dff', 650, 45, 1, true] },
    phone: { re: /phone/i, make: () => ['Phone', '📱', '#6c5ce7', 55, 4, 20, true] },
    insurance: { re: /insurance/i, make: () => ['Insurance', '🛡️', '#0984e3', 120, 7, null, true] },
    car: { re: /gas|transport|car/i, make: () => ['Car / Gas', '🚗', '#f39c12', 140, 9, null, false] },
  };
  document.querySelectorAll('[data-help]').forEach(box => {
    if (!box.checked) return;
    const key = box.dataset.help;
    const amt = +document.querySelector(`[data-help-amt="${key}"]`).value || 0;
    let b = buckets.find(x => matchers[key].re.test(x.name));
    if (!b) {
      const m = matchers[key].make();
      b = { id: uid(), name: m[0], emoji: m[1], color: m[2], targetCents: (amt || m[3]) * 100,
        weight: m[4], dueDay: m[5], rollover: m[6], filledCents: 0, active: true, sortOrder: buckets.length };
      buckets.push(b);
    }
    // Blank $ or $ >= target = family covers it all; otherwise they cover part.
    b.cover = (!amt || (b.targetCents && amt * 100 >= b.targetCents))
      ? { type: 'family_all', helperName: 'Family', coverCents: null, coverPct: null, loanCents: null, trackBorrowed: false }
      : { type: 'family_part', helperName: 'Family', coverCents: amt * 100, coverPct: null, loanCents: null, trackBorrowed: false };
  });
  return buckets;
}
$('#obDone').onclick = () => {
  state = freshState(obPreset, { income: +$('#obIncomeAmt').value || 0, rent: +$('#obRent').value || 0, incomeType: obIncome });
  state.buckets = applyOnboardingHelp(state.buckets);
  save(); closeSheets(); render(); confetti();
  toast('Buckets ready! Tap "I got paid" after your next shift 💸');
};

/* ---------- Install / PWA ---------- */
let deferredPrompt = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredPrompt = e; $('#installBtn').hidden = false; });
$('#installBtn').onclick = async () => { if (deferredPrompt) { deferredPrompt.prompt(); deferredPrompt = null; $('#installBtn').hidden = true; } };
if (/iphone|ipad/i.test(navigator.userAgent) && !navigator.standalone)
  $('#installHint').textContent = 'On iPhone: tap Share ⎙ → "Add to Home Screen" to install.';
if ('serviceWorker' in navigator && location.protocol.startsWith('http'))
  navigator.serviceWorker.register('sw.js').catch(() => {});

/* ---------- Boot ---------- */
if (!state) { renderOnboard(); openSheet('#onboardSheet'); state = freshState('offcampus', {}); render(); }
else { maybeRollover(); render(); }
