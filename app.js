'use strict';
const $ = s => document.querySelector(s);
const KEY = 'payday-buckets-v1';
const money = c => (c < 0 ? '-$' : '$') + (Math.abs(c) / 100).toLocaleString(undefined, { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 });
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
  simple: { label: '🫙 Keep it simple (4 jars)', desc: "Brandon's original: rent, food, gas, self. Rent heavy until it's covered.",
    buckets: [
      ['Rent', '🏠', '#7c4dff', 650, 55, 1, true], ['Food', '🍔', '#00b894', 250, 18, null, false],
      ['Gas', '⛽', '#f39c12', 140, 12, null, false], ['Self', '🎉', '#fd79a8', null, 15, null, true]] },
};
const INCOME_TYPES = [['pay', '💸 Pay'], ['shift', '🕐 Shift'], ['check', '🧾 Paycheck'], ['tips', '💵 Tips'],
  ['gig', '🚗 Gig'], ['allowance', '🎁 Allowance'], ['family', '💛 Family help'], ['refund', '🏫 Aid refund'], ['other', '✨ Other']];

function presetBuckets(key, opts = {}) {
  const p = PRESETS[key];
  const income = opts.income || 0;
  const targetSum = p.buckets.reduce((s, b) => s + (b[3] || 0), 0);
  // Scale targets toward stated income (keep within 0.6x–1.3x so numbers stay sane)
  let scale = income > 0 && targetSum > 0 ? Math.min(1.3, Math.max(0.6, income / targetSum)) : 1;
  const d = opts.defaults || {};
  const guessFor = name => /rent/i.test(name) ? d.rent : /grocer/i.test(name) ? d.groceries
    : /eating|food/i.test(name) ? d.eatingOut : /gas|transport/i.test(name) ? d.gas
    : /utilit/i.test(name) ? d.utilities : /phone/i.test(name) ? d.phone
    : /school|book/i.test(name) ? d.school : /saving/i.test(name) ? d.savings : null;
  return p.buckets.map((b, i) => ({
    id: uid(), name: b[0], emoji: b[1], color: b[2],
    targetCents: b[3] == null ? null : Math.round((b[0] === 'Rent' && opts.rent ? opts.rent
      : (guessFor(b[0]) != null && !income ? guessFor(b[0]) : b[3] * scale))) * 100,
    weight: b[4], dueDay: b[5], rollover: b[6], filledCents: 0, active: true, sortOrder: i,
    cover: { type: 'me', helperName: '', coverCents: null, coverPct: null, loanCents: null, trackBorrowed: false },
  }));
}

let state = load();
function load() {
  try { const s = JSON.parse(localStorage.getItem(KEY)); if (s && s.buckets) return ensureState(s); } catch (e) {}
  return null;
}
// Older saves / backups predate spends — fill defaults in place.
function ensureState(s) {
  if (!Array.isArray(s.spends)) s.spends = [];
  if (!Array.isArray(s.history)) s.history = [];
  if (s.lastSpendBucketId === undefined) s.lastSpendBucketId = null;
  if (typeof s.bufferCents !== 'number') s.bufferCents = 0;
  if (s.locationGuess === undefined) s.locationGuess = null;
  return s;
}
function save() { localStorage.setItem(KEY, JSON.stringify(state)); }
function freshState(presetKey, opts) {
  return { version: 1, onboarded: true, preset: presetKey, mode: 'percentage',
    cycleType: 'monthly', resetDay: 1, semesterStart: '', cycleStart: cycleStartFor(new Date(), 'monthly', 1, ''),
    buckets: presetBuckets(presetKey, opts), history: [], spends: [], lastSpendBucketId: null,
    bufferCents: 0, incomeType: opts.incomeType || 'pay', locationGuess: opts.locationGuess || null, living: presetKey };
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
    state.spends = (state.spends || []).filter(h => new Date(h.date) >= new Date(state.cycleStart));
    save();
    toast(r.sweptCents > 0 ? `New cycle! ${money(r.sweptCents)} leftover swept to your open jar.` : 'New cycle started 🎉');
  }
}

/* ---------- Render ---------- */
function render() {
  if (!state) return;
  const active = state.buckets.filter(b => b.active !== false).sort((a, b) => a.sortOrder - b.sortOrder);
  const filled = active.reduce((s, b) => s + b.filledCents, 0);
  const target = active.reduce((s, b) => s + (L.studentTarget(b) || 0), 0); // your part only; help comes off the top
  const income = state.history.reduce((s, h) => s + h.amountCents, 0);
  const glance = L.glanceStatus(state.buckets);
  $('#glanceHeadline').textContent = glance.headline;
  $('#glanceSub').textContent = glance.subline;
  $('#glanceAnswer').className = 'glance ' + glance.status;
  $('#totalFilled').textContent = money(filled);
  $('#glancePct').textContent = glance.pct == null ? '—' : glance.pct + '%';
  $('#totalTarget').textContent = money(glance.toGoCents);
  $('#cycleLine').textContent = 'Not a ledger — a jar-glancing app';
  renderPace(active, income);
  renderHelpBanner(active);
  const buffer = state.bufferCents || 0;
  $('#bufferBox').hidden = !buffer;
  if (buffer) $('#bufferText').textContent =
    `🛟 Buffer cushion: ${money(buffer)} — in your account, not in jars. It's your safety cushion; apply it to jars anytime, or leave it alone.`;
  const shares = Object.fromEntries(L.normalizeWeights(state.buckets).map(x => [x.id, x.pct]));
  const anyOver = active.some(b => b.filledCents < 0);
  $('#buckets').innerHTML = active.map(b => {
    const info = L.coverInfo(b);
    const gross = b.targetCents;
    const mine = info.studentTargetCents;
    const covered = info.coveredCents === Infinity ? (gross || 0) : info.coveredCents;
    const done = mine != null && mine > 0 && b.filledCents >= mine;
    const reserve = mine != null && b.filledCents > mine;
    const over = b.filledCents < 0;
    const coverPct = gross ? Math.min(100, covered / gross * 100) : (info.fullyCovered ? 100 : 0);
    const minePct = gross ? Math.max(0, Math.min(100 - coverPct, b.filledCents / gross * 100)) : (info.fullyCovered || over ? 0 : 100);
    const totalPct = gross ? Math.round(Math.max(0, Math.min(100, (covered + b.filledCents) / gross * 100))) : null;
    const gets = '';
    let amt, coverLine = '', badge = '';
    if (info.fullyCovered) {
      amt = gross ? `${money(gross)} total · your part $0` : 'your part $0';
      coverLine = info.type === 'loan'
        ? `🎓 Covered by loans — no cash needed`
        : `${info.icon} ${escapeHtml(info.sourceLabel)} covers ${gross ? 'all ' + money(gross) : 'it all'}`;
      badge = `<span class="badge ${info.type === 'loan' ? 'loan' : 'help'}">${info.icon} Covered ✓</span>`;
    } else if (covered > 0 && gross) {
      amt = done ? `${money(b.filledCents)} in · covered ✓` : `${money(Math.max(0, mine - b.filledCents))} to go · ${money(b.filledCents)} in`;
      coverLine = `${info.icon} ${escapeHtml(b.name)} ${money(gross)} — ${escapeHtml(info.sourceLabel)} covers ${money(covered)}, your part ${money(mine)}`;
      if (done) badge = `<span class="badge">${reserve ? 'Reserved ahead ✓' : 'Your part DONE 🎉'}</span>`;
    } else {
      amt = gross ? (done ? `${money(b.filledCents)} in · covered ✓` : `${money(Math.max(0, gross - b.filledCents))} to go · ${money(b.filledCents)} in`) : `${money(b.filledCents)} in`;
      if (done) badge = `<span class="badge">${reserve ? 'Reserved ahead ✓' : 'DONE 🎉'}</span>`;
    }
    if (over) badge = `<span class="badge over">⚠️ Over by ${money(-b.filledCents)} — next pay fills this first</span>`;
    return `<button class="bucket ${done || info.fullyCovered ? 'done' : ''} ${over ? 'over' : ''}" data-id="${b.id}" aria-label="${escapeHtml(b.name)}, ${escapeHtml(amt)}${coverLine ? '. ' + escapeHtml(coverLine) : ''}${over ? `. Over by ${money(-b.filledCents)}, next pay fills this first` : ''}">
      <span class="emoji">${b.emoji}</span>
      <div class="name">${escapeHtml(b.name)}</div>
      <div class="amt">${amt}</div>
      ${coverLine ? `<div class="cover-line">${coverLine}</div>` : ''}
      <div class="jar">${covered > 0 || info.fullyCovered ? `<div class="fill covered" style="height:${coverPct}%"></div>` : ''}<div class="fill mine" style="height:${minePct}%;bottom:${coverPct}%;background:${b.color}"></div><div class="pct">${over ? money(b.filledCents) : totalPct != null ? totalPct + '%' : '∞'}</div></div>
      ${badge}
    </button>`;
  }).join('');
  document.querySelectorAll('.bucket').forEach(el => el.onclick = () => openBucket(el.dataset.id));
  $('#history').innerHTML = state.history.slice().reverse().slice(0, 5).map(h =>
    `<li><span>${labelFor(h.type)}</span><b>+${money(h.amountCents)}</b></li>`).join('');
  $('#historyEmpty').hidden = state.history.length > 0;
  $('#undoBtn').disabled = !state.history.length;
  const spends = state.spends || [];
  $('#spendsSection').hidden = !spends.length;
  $('#spends').innerHTML = spends.slice().reverse().slice(0, 5).map(s => {
    const b = state.buckets.find(x => x.id === s.bucketId);
    const label = s.note ? escapeHtml(s.note) : escapeHtml(b ? b.name : 'Jar');
    return `<li class="spend"><span>${b ? b.emoji : '🧾'} ${label}</span><b>-${money(s.amountCents)}</b></li>`;
  }).join('');
  $('#undoSpendBtn').disabled = !spends.length;
}
function renderHelpBanner(active) {
  const banner = $('#helpBanner');
  const covered = L.totalCoveredCents(active);
  const loan = L.loanCoveredCents(active);
  if (!covered && !loan) { banner.hidden = true; return; }
  const helpers = [...new Set(active.map(b => L.coverInfo(b)).filter(i => i.type !== 'me' && i.coveredCents > 0).map(i => i.sourceLabel))];
  let msg = `💛 ${helpers.join(' + ')} cover${helpers.length === 1 && !/s$/.test(helpers[0]) ? 's' : ''} ${money(covered)}/mo — your jars only ask you for your part.`;
  if (loan > 0) msg += ` 🎓 Loans cover ${money(loan)}/mo (about ${money(loan * 4)} this semester) — just so you know, no shame in it.`;
  banner.hidden = false; banner.textContent = msg;
}
function renderPace(active, income) {
  const banner = $('#paceBanner');
  const rent = active.find(b => /rent|dues/i.test(b.name) && L.studentTarget(b) > 0 && b.filledCents < L.studentTarget(b));
  if (!rent) { banner.hidden = true; return; }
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
  } else banner.hidden = true; // on pace: glance headline already says so
}
const labelFor = t => (INCOME_TYPES.find(x => x[0] === t) || ['', t])[1];
const escapeHtml = s => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let toastTimer;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 3600); }
function confetti() {
  const box = $('#confetti'); box.innerHTML = '';
  const bits = ['🎉', '🫙', '💸', '⭐', '🎊'];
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
// Every screen starts at the top (Brandon): window + sheet container,
// on open, on close (back home), and on onboarding step changes.
// No mid-scroll landing, ever.
function scrollTop(sheetEl) {
  window.scrollTo(0, 0);
  if (document.documentElement) document.documentElement.scrollTop = 0;
  if (document.body) document.body.scrollTop = 0;
  document.querySelectorAll('.sheet-backdrop, .sheet').forEach(el => { el.scrollTop = 0; });
  if (sheetEl) sheetEl.scrollTop = 0;
}
function openSheet(id) {
  const backdrop = $(id);
  backdrop.hidden = false;
  scrollTop(backdrop.querySelector('.sheet'));
  const f = backdrop.querySelector('input,button:not(.sheet-x)');
  if (f) setTimeout(() => { try { f.focus({ preventScroll: true }); } catch (e) { f.focus(); } scrollTop(backdrop.querySelector('.sheet')); }, 60);
  requestAnimationFrame(() => scrollTop(backdrop.querySelector('.sheet')));
}
function closeSheets() {
  document.querySelectorAll('.sheet-backdrop').forEach(s => s.hidden = true);
  if (typeof cleanupReceiptPhoto === 'function') cleanupReceiptPhoto();
  scrollTop();
}
document.querySelectorAll('[data-close]').forEach(b => b.onclick = closeSheets);
document.querySelectorAll('.sheet-backdrop').forEach(s => s.addEventListener('click', e => { if (e.target === s) closeSheets(); }));
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeSheets(); });

/* ---------- Got paid ---------- */
let incomeType = 'pay';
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
  // '__extra' -> first open jar, or create Self on the fly at confirm time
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
  sel.innerHTML = '<option value="">🫙 Split like pay (all jars)</option>' +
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
$('#gotPaidBtn').onclick = () => { incomeType = state.incomeType || 'pay'; buildIncomeChips(); $('#paidAmount').value = ''; preview(); openSheet('#paidSheet'); };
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
  else toast(incomeType === 'family' ? `💛 Family help added — ${money(cents)}` : `Split ${money(cents)} into ${allocs.length} jars 🫙`);
};
$('#undoBtn').onclick = () => {
  const last = state.history.pop();
  if (!last) return;
  state.buckets = L.undoAllocations(state.buckets, last.allocations);
  save(); render(); toast(`Undid ${money(last.amountCents)}`);
};

/* ---------- I spent money ---------- */
let spendBucketId = null;
function spendableBuckets() {
  return state.buckets.filter(b => b.active !== false && !L.coverInfo(b).fullyCovered)
    .sort((a, b) => a.sortOrder - b.sortOrder);
}
function suggestedSpendBucket(list) {
  const last = list.find(b => b.id === state.lastSpendBucketId);
  if (last) return { bucket: last, tag: '↩ last used' };
  const everyday = list.filter(b => /eating|grocer|food|fun|self|coffee|gas/i.test(b.name) && b.filledCents > 0)
    .sort((a, b) => b.filledCents - a.filledCents)[0];
  if (everyday) return { bucket: everyday, tag: '⭐ suggested' };
  const richest = list.slice().sort((a, b) => b.filledCents - a.filledCents)[0];
  return richest ? { bucket: richest, tag: '⭐ suggested' } : { bucket: null, tag: '' };
}
function buildSpendBuckets() {
  const list = spendableBuckets();
  if (!list.some(b => b.id === spendBucketId)) {
    const s = suggestedSpendBucket(list);
    spendBucketId = s.bucket ? s.bucket.id : null;
    buildSpendBuckets.tagId = s.bucket ? s.bucket.id : null;
    buildSpendBuckets.tag = s.tag;
  }
  $('#spendBuckets').innerHTML = list.length ? list.map(b => {
    const mine = L.studentTarget(b);
    const left = b.filledCents < 0
      ? `<span class="left over">⚠️ over by ${money(-b.filledCents)}</span>`
      : `<span class="left">${money(b.filledCents)} left${mine != null ? ` of ${money(mine)}` : ' · no cap'}</span>`;
    const tag = b.id === buildSpendBuckets.tagId && buildSpendBuckets.tag
      ? `<span class="tag">${buildSpendBuckets.tag}</span>` : '';
    return `<button class="spend-chip" role="radio" aria-checked="${b.id === spendBucketId}" data-id="${b.id}">
      <b>${b.emoji} ${escapeHtml(b.name)}</b>${left}${tag}</button>`;
  }).join('') : '<p class="hint">Every jar is fully covered by family/loans — make a new jar below to spend from. 💛</p>';
  document.querySelectorAll('#spendBuckets .spend-chip').forEach(c => c.onclick = () => {
    spendBucketId = c.dataset.id; buildSpendBuckets(); spendPreview();
  });
}
function spendPaceText(b, afterCents) {
  const mine = L.studentTarget(b);
  if (afterCents < 0) return null;
  if (mine == null) return `${money(afterCents)} left in ${b.name} (no cap).`;
  const toGo = Math.max(0, mine - afterCents);
  if (toGo === 0) return `${money(afterCents)} in ${b.name} — target covered ✓`;
  let pace = '';
  if (b.dueDay) {
    const now = new Date();
    let due = new Date(now.getFullYear(), now.getMonth(), b.dueDay);
    if (due < now) due.setMonth(due.getMonth() + 1);
    const days = Math.max(1, Math.ceil((due - now) / 864e5));
    pace = ` · due in ${days} day${days > 1 ? 's' : ''}`;
  }
  return `${money(afterCents)} left in ${b.name} · ${money(toGo)} to go this cycle${pace}.`;
}
function spendPreview() {
  const cents = Math.round((parseFloat($('#spentAmount').value) || 0) * 100);
  const b = state.buckets.find(x => x.id === spendBucketId);
  const chosen = b && b.active !== false && !L.coverInfo(b).fullyCovered ? b : null;
  $('#confirmSpend').disabled = !L.canConfirmSpend(state.buckets, spendBucketId, cents);
  $('#confirmSpend').textContent = chosen
    ? `Take it out of ${chosen.emoji} ${chosen.name}`
    : 'Choose a jar first';
  if (!chosen) {
    $('#spendPreview').innerHTML = spendableBuckets().length
      ? '<p class="hint">Pick a jar above — or tap + New jar to make one. Every spend comes out of a jar.</p>'
      : '<p class="hint">Every jar is fully covered by family/loans — make a new jar above to spend from. 💛</p>';
    return;
  }
  if (cents <= 0) {
    $('#spendPreview').innerHTML = `<p class="hint">${b.emoji} ${escapeHtml(b.name)} has ${money(b.filledCents)}${b.filledCents < 0 ? ' (over — next pay refills it first)' : ''}. Type what you spent.</p>`;
    return;
  }
  const r = L.spendFromBucket(state.buckets, b.id, cents);
  $('#spendPreview').innerHTML = r.overByCents > 0
    ? `<div class="warn">⚠️ ${escapeHtml(b.name)} will be over by ${money(r.overByCents)}. That's OK — your next pay refills ${escapeHtml(b.name)} first, then splits the rest.</div>`
    : `<div class="ok">🧾 ${escapeHtml(spendPaceText(b, r.afterCents))}</div>`;
}
function recordSpend(bucketId, cents, note, meta) {
  const r = L.spendFromBucket(state.buckets, bucketId, cents);
  if (!r) return null;
  const before = state.buckets.find(b => b.id === bucketId);
  const beforeFilled = before.filledCents, gross = before.targetCents;
  const covered = L.coverInfo(before).coveredCents;
  state.buckets = r.buckets;
  state.spends = (state.spends || []).concat({
    id: uid(), date: new Date().toISOString(), bucketId,
    amountCents: cents, note: (note || '').trim().slice(0, 40),
    ...(meta || {}),
  }).slice(-50); // last few only — not a ledger
  state.lastSpendBucketId = bucketId;
  save(); closeSheets(); render();
  animateSpend(bucketId, cents, beforeFilled, gross, covered === Infinity ? 0 : covered);
  const b = state.buckets.find(x => x.id === bucketId);
  toast(r.overByCents > 0
    ? `⚠️ ${b.name} over by ${money(r.overByCents)} — next pay refills it first`
    : `🧾 ${money(cents)} out of ${b.name} · ${money(r.afterCents)} left`);
  return r;
}
function animateSpend(bucketId, cents, beforeFilled, gross, covered) {
  const el = document.querySelector(`.bucket[data-id="${bucketId}"]`);
  if (!el) return;
  el.classList.add('spent-flash');
  const pop = document.createElement('span');
  pop.className = 'spend-pop'; pop.textContent = '-' + money(cents);
  el.appendChild(pop);
  const fill = el.querySelector('.fill.mine');
  if (fill && gross) {
    const coverPct = Math.min(100, covered / gross * 100);
    const beforePct = Math.max(0, Math.min(100 - coverPct, beforeFilled / gross * 100));
    const afterPct = fill.style.height;
    fill.style.transition = 'none'; fill.style.height = beforePct + '%';
    void fill.offsetHeight; // reflow so the drain animates
    fill.style.transition = ''; fill.style.height = afterPct;
  }
  setTimeout(() => { pop.remove(); el.classList.remove('spent-flash'); }, 1700);
}
const NEW_BUCKET_EMOJIS = ['🫙', '🍔', '☕', '🛒', '🚗', '🎉', '📚', '💛'];
let newBucketEmoji = '🫙';
function buildNewBucketEmojis() {
  $('#newBucketEmojis').innerHTML = NEW_BUCKET_EMOJIS.map(e =>
    `<button class="chip emoji-chip" role="radio" aria-checked="${e === newBucketEmoji}" data-e="${e}" aria-label="Emoji ${e}">${e}</button>`).join('');
  document.querySelectorAll('#newBucketEmojis .emoji-chip').forEach(c => c.onclick = () => {
    newBucketEmoji = c.dataset.e; buildNewBucketEmojis();
  });
}
function resetNewBucketForm() {
  $('#newSpendBucketBox').hidden = true;
  $('#newSpendBucketBtn').setAttribute('aria-expanded', 'false');
  $('#newBucketName').value = ''; $('#newBucketTarget').value = '';
  $('#newBucketHint').textContent = '';
  newBucketEmoji = '🫙'; buildNewBucketEmojis();
}
$('#newSpendBucketBtn').onclick = () => {
  const box = $('#newSpendBucketBox');
  box.hidden = !box.hidden;
  $('#newSpendBucketBtn').setAttribute('aria-expanded', String(!box.hidden));
  if (!box.hidden) setTimeout(() => { try { $('#newBucketName').focus({ preventScroll: true }); } catch (e) {} box.scrollIntoView({ block: 'nearest' }); }, 60);
};
$('#createSpendBucketBtn').onclick = () => {
  const name = $('#newBucketName').value.trim();
  if (!name) { $('#newBucketHint').textContent = 'Give it a name first — anything short.'; $('#newBucketName').focus(); return; }
  const existing = state.buckets.find(b => b.active !== false && b.name.toLowerCase() === name.toLowerCase());
  if (existing && !L.coverInfo(existing).fullyCovered) {
    spendBucketId = existing.id;
    buildSpendBuckets.tagId = existing.id; buildSpendBuckets.tag = '✓ already had it';
    resetNewBucketForm(); buildSpendBuckets(); spendPreview();
    return;
  }
  const targetRaw = $('#newBucketTarget').value;
  const bucket = L.makeSpendBucket(state.buckets, {
    id: uid(), name, emoji: newBucketEmoji,
    targetCents: targetRaw === '' ? null : Math.round((parseFloat(targetRaw) || 0) * 100),
  });
  if (!bucket) return;
  state.buckets.push(bucket);
  spendBucketId = bucket.id;
  buildSpendBuckets.tagId = bucket.id; buildSpendBuckets.tag = '🆕 new jar';
  save(); render(); resetNewBucketForm(); buildSpendBuckets(); spendPreview();
};
/* ---------- 📍 I'm at… (consent first, coords never stored) ---------- */
let placeType = null;
function applyPlaceGuess(type, placeName, how) {
  placeType = type;
  buildPlaceTypes();
  const info = L.PLACE_TYPES[type];
  const bucketId = L.suggestBucketForPlaceType(type, state.buckets);
  if (bucketId) {
    spendBucketId = bucketId;
    buildSpendBuckets.tagId = bucketId;
    buildSpendBuckets.tag = `${info.emoji} ${how}`;
    buildSpendBuckets();
  }
  if (placeName && !$('#spentNote').value.trim()) $('#spentNote').value = placeName.slice(0, 40);
  const b = bucketId ? state.buckets.find(x => x.id === bucketId) : null;
  $('#imatStatus').textContent = b
    ? `${info.emoji} ${placeName ? placeName + ' — ' : ''}${info.label.toLowerCase()} → picked ${b.emoji} ${b.name}. Wrong jar? Tap another above.`
    : `${info.emoji} ${info.label} — no matching jar yet. Pick one above or make a new jar.`;
  spendPreview();
}
function buildPlaceTypes() {
  $('#placeTypes').innerHTML = Object.entries(L.PLACE_TYPES).map(([v, info]) =>
    `<button class="chip" aria-pressed="${v === placeType}" data-v="${v}">${info.emoji} ${info.label}</button>`).join('');
  document.querySelectorAll('#placeTypes .chip').forEach(c => c.onclick = () =>
    applyPlaceGuess(c.dataset.v, null, 'you tapped'));
}
function resetImat() {
  placeType = null;
  $('#imatBox').hidden = true;
  $('#imatBtn').setAttribute('aria-expanded', 'false');
  $('#imatYes').hidden = false; $('#imatNo').hidden = false;
  $('#imatYes').disabled = false;
  $('#imatStatus').textContent = '';
  buildPlaceTypes();
}
$('#imatBtn').onclick = () => {
  const box = $('#imatBox');
  box.hidden = !box.hidden;
  $('#imatBtn').setAttribute('aria-expanded', String(!box.hidden));
  if (!box.hidden) box.scrollIntoView({ block: 'nearest' });
};
$('#imatNo').onclick = () => {
  $('#imatYes').hidden = true; $('#imatNo').hidden = true;
  $('#imatStatus').textContent = 'No problem — no location used. Tap what kind of place it is:';
};
$('#imatYes').onclick = async () => {
  const status = $('#imatStatus'), btn = $('#imatYes');
  if (!navigator.geolocation) {
    status.textContent = 'Location is not available here — nothing shared. Tap what kind of place it is:';
    return;
  }
  btn.disabled = true;
  status.textContent = '📍 Guessing where you are… (used once, never stored)';
  const pos = await new Promise(resolve => {
    let done = false;
    const finish = v => { if (!done) { done = true; resolve(v); } };
    setTimeout(() => finish(null), 8000);
    navigator.geolocation.getCurrentPosition(p => finish(p), () => finish(null),
      { timeout: 7000, maximumAge: 60000 });
  });
  btn.disabled = false;
  if (!pos) {
    status.textContent = 'No location shared — no problem. Tap what kind of place it is:';
    return;
  }
  const { latitude, longitude } = pos.coords; // moment only, never stored
  let place = null;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 9000);
    const res = await fetch('https://overpass-api.de/api/interpreter', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: 'data=' + encodeURIComponent(L.nearbyPlacesQuery(latitude, longitude)),
      signal: ctrl.signal,
    });
    clearTimeout(timer);
    if (res.ok) place = L.parseNearbyPlaces(await res.json());
  } catch (e) { /* offline / blocked: manual chips below */ }
  if (place) applyPlaceGuess(place.type, place.name, 'location guess');
  else status.textContent = '📍 Couldn\'t tell what\'s here — tap what kind of place it is:';
};
$('#spentBtn').onclick = () => {
  spendBucketId = null; buildSpendBuckets.tagId = null;
  $('#spentAmount').value = ''; $('#spentNote').value = '';
  resetReceiptUI(); resetNewBucketForm(); resetImat();
  buildSpendBuckets(); spendPreview(); openSheet('#spentSheet');
};
$('#spentAmount').addEventListener('input', spendPreview);
$('#confirmSpend').onclick = () => {
  const cents = Math.round((parseFloat($('#spentAmount').value) || 0) * 100);
  if (L.canConfirmSpend(state.buckets, spendBucketId, cents)) {
    const meta = $('#receiptBox').hidden ? null : {
      receipt: true,
      merchant: $('#rMerchant').value.trim().slice(0, 40) || null,
      tipCents: $('#rTip').value === '' ? null : Math.round((parseFloat($('#rTip').value) || 0) * 100),
    };
    recordSpend(spendBucketId, cents, $('#spentNote').value, meta);
  }
};
$('#undoSpendBtn').onclick = () => {
  const last = (state.spends || []).pop();
  if (!last) return;
  state.buckets = L.undoSpend(state.buckets, last);
  save(); render();
  const b = state.buckets.find(x => x.id === last.bucketId);
  toast(`↩ Undid ${money(last.amountCents)} spend${b ? ' from ' + b.name : ''}`);
};

/* ---------- Receipt photo (on-device OCR, never auto-saves) ---------- */
let receiptObjectUrl = null;
let receiptBaseCents = null; // printed total before tip, for tip edits
function cleanupReceiptPhoto() {
  if (receiptObjectUrl) { URL.revokeObjectURL(receiptObjectUrl); receiptObjectUrl = null; }
  const img = $('#receiptImg'); if (img) { img.hidden = true; img.removeAttribute('src'); }
  const f = $('#receiptFile'); if (f) f.value = '';
}
function resetReceiptUI() {
  cleanupReceiptPhoto();
  $('#receiptBox').hidden = true;
  $('#receiptStatus').textContent = '';
  receiptBaseCents = null;
}
async function ocrReceipt(file) {
  // 1) Native TextDetector where available (some Android Chrome).
  if ('TextDetector' in window && 'createImageBitmap' in window) {
    try {
      const bitmap = await createImageBitmap(file);
      const blocks = await new window.TextDetector().detect(bitmap);
      const text = blocks.map(b => b.rawValue || '').join('\n');
      if (text.trim()) return text;
    } catch (e) { /* fall through to Tesseract */ }
  }
  // 2) Tesseract.js from CDN — recognition runs on-device in the
  //    browser; only the library downloads. Offline first time = fail.
  if (!window.Tesseract) {
    await new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
      s.onload = resolve; s.onerror = reject;
      document.head.appendChild(s);
    });
  }
  const { data } = await window.Tesseract.recognize(file, 'eng', {
    logger: m => {
      if (m.status === 'recognizing text')
        $('#receiptStatus').textContent = `📸 Reading receipt on your phone… ${Math.round((m.progress || 0) * 100)}% (photo stays on this device)`;
    },
  });
  return data.text || '';
}
function fillReceiptConfirm(parsed, rawText) {
  $('#receiptBox').hidden = false;
  $('#rMerchant').value = parsed.merchant || '';
  $('#rTip').value = parsed.tipCents == null ? '' : (parsed.tipCents / 100).toFixed(2);
  receiptBaseCents = parsed.printedTotalCents != null ? parsed.printedTotalCents
    : (parsed.subtotalCents != null ? parsed.subtotalCents + (parsed.taxCents || 0) : null);
  if (parsed.amountCents != null) $('#spentAmount').value = (parsed.amountCents / 100).toFixed(2);
  if (parsed.merchant) $('#spentNote').value = parsed.merchant;
  const suggested = L.suggestBucketForReceipt(parsed, rawText, state.buckets);
  if (suggested) {
    spendBucketId = suggested;
    buildSpendBuckets.tagId = suggested;
    buildSpendBuckets.tag = '📸 receipt guess';
    buildSpendBuckets();
  }
  $('#receiptNotes').textContent = (parsed.notes || []).join(' ') +
    (parsed.tipCents != null ? ` Tip ${money(parsed.tipCents)}${parsed.tipIncluded ? ' included in amount' : ''} — handwritten tips are easy to misread, double-check.` : '');
  spendPreview();
}
$('#receiptBtn').onclick = () => $('#receiptFile').click();
$('#receiptFile').addEventListener('change', async e => {
  const file = e.target.files && e.target.files[0];
  if (!file) return;
  cleanupReceiptPhoto();
  receiptObjectUrl = URL.createObjectURL(file);
  const img = $('#receiptImg'); img.src = receiptObjectUrl; img.hidden = false;
  $('#receiptStatus').textContent = '📸 Reading receipt on your phone… photo is not uploaded.';
  try {
    const text = await ocrReceipt(file);
    const parsed = L.parseReceiptText(text);
    fillReceiptConfirm(parsed, text);
    $('#receiptStatus').textContent = parsed.amountCents != null
      ? '📸 Read it — check the amount, tip, and jar below, fix anything, then check the jar and tap “Take it out”. Nothing is saved yet.'
      : '📸 Couldn\'t find a total on that one — just type the amount above.';
    if (parsed.amountCents == null) $('#spentAmount').focus();
  } catch (err) {
    // Offline / CDN blocked / OCR crash: manual entry, prefilled bucket.
    $('#receiptBox').hidden = false;
    $('#receiptStatus').textContent = '📸 Couldn\'t read the receipt (OCR needs a connection the first time to load). No problem — type the amount yourself; nothing was uploaded.';
    $('#receiptNotes').textContent = 'Manual entry: amount, jar, and note below are all you need.';
    $('#spentAmount').focus();
  } finally {
    e.target.value = ''; // discard the file reference; photo never stored
  }
});
// Editing the (often handwritten) tip recomputes the amount.
document.getElementById('rTip').addEventListener('input', () => {
  const tip = parseFloat($('#rTip').value) || 0;
  if (receiptBaseCents != null) $('#spentAmount').value = ((receiptBaseCents / 100) + tip).toFixed(2);
  spendPreview();
});
$('#rMerchant').addEventListener('input', () => { $('#spentNote').value = $('#rMerchant').value; });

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
  const name = $('#bName').value.trim() || 'This jar';
  if (type === 'me') $('#bCoverNote').textContent = gross ? `You cover all ${money(gross)}.` : 'You cover it — no cap.';
  else if (info.fullyCovered) $('#bCoverNote').textContent = info.type === 'loan'
    ? `🎓 Covered by loans — no cash needed from your pay. This jar sits out of splits.`
    : `${info.icon} ${info.sourceLabel} covers it all — your part is $0 and this jar sits out of splits.`;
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
    ? `Right now this jar would get about ${Math.round(w / (others + w) * 100)}% of your next payment (weights re-normalize as jars fill).` : '';
}
$('#bWeight').addEventListener('input', updateShareNote);
$('#addBucketBtn').onclick = () => {
  const ideas = [['Travel Home', '✈️', '#0984e3', 60, 6], ['Subscriptions', '🎧', '#6c5ce7', 30, 4],
    ['Giving', '💛', '#fdcb6e', 25, 4], ['Textbooks', '📖', '#e17055', 150, 8], ['Car / Repairs', '🚗', '#636e72', 80, 7],
    ['Emergency', '🛟', '#d63031', 100, 8], ['Coffee', '☕', '#a1887f', 40, 5], ['Insurance', '🛡️', '#0984e3', 120, 7]];
  const used = new Set(state.buckets.map(b => b.name));
  const idea = ideas.find(i => !used.has(i[0])) || ['New Jar', '🫙', '#7c4dff', 50, 5];
  const b = { id: uid(), name: idea[0], emoji: idea[1], color: idea[2], targetCents: idea[3] * 100, weight: idea[4], dueDay: null, rollover: true, filledCents: 0, active: true, sortOrder: state.buckets.length, cover: { type: 'me' } };
  state.buckets.push(b); save(); render(); openBucket(b.id);
};
$('#bSave').onclick = () => {
  const b = state.buckets.find(x => x.id === editingId);
  b.name = $('#bName').value.trim() || b.name;
  b.emoji = $('#bEmoji').value.trim() || '🫙';
  b.color = $('#bColor').value;
  b.targetCents = $('#bTarget').value === '' ? null : Math.max(0, Math.round(+$('#bTarget').value * 100));
  b.weight = Math.max(0, +$('#bWeight').value || 0);
  b.dueDay = $('#bDue').value ? Math.min(31, Math.max(1, +$('#bDue').value)) : null;
  b.rollover = $('#bRollover').checked; b.active = $('#bActive').checked;
  b.cover = readCoverFromForm();
  save(); closeSheets(); render(); toast(L.coverInfo(b).fullyCovered ? `${b.name} covered — your part is $0 💛` : 'Jar saved');
};
$('#bDelete').onclick = () => {
  const b = state.buckets.find(x => x.id === editingId);
  if (!confirm(`Delete ${b.name}? Money in it (${money(b.filledCents)}) moves to your open jar.`)) return;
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
  const cents = Math.round((parseFloat($('#spendAmount').value) || 0) * 100);
  if (cents > 0 && editingId) recordSpend(editingId, cents, '');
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
/* ---------- Sync to account balance ---------- */
let syncMethod = 'open';
function syncActualCents() {
  const v = $('#syncAmount').value;
  return v === '' || v == null ? null : Math.round((parseFloat(v) || 0) * 100);
}
function renderSync() {
  const open = L.openBucket(state.buckets);
  const openLabel = open ? `${open.emoji} Adjust ${escapeHtml(open.name)} only` : '🎉 Adjust Extra / Self (created)';
  $('#syncMethods').innerHTML = [['open', openLabel], ['resplit', '🫙 Re-split everything']]
    .map(([v, l]) => `<button class="chip ${syncMethod === v ? 'sel' : ''}" role="radio" aria-checked="${syncMethod === v}" data-v="${v}">${l}</button>`).join('');
  document.querySelectorAll('#syncMethods .chip').forEach(c => c.onclick = () => { syncMethod = c.dataset.v; renderSync(); });
  const total = L.bucketsTotal(state.buckets);
  const actual = syncActualCents();
  $('#undoSyncBtn').hidden = !state.lastSyncUndo;
  $('#syncLast').textContent = state.lastSync
    ? `Last synced at ${money(state.lastSync.actualCents)} (${state.lastSync.method === 'resplit' ? 're-split' : 'adjusted ' + (open ? open.name : 'Extra')}).`
    : '';
  if (actual == null) {
    $('#confirmSync').disabled = true;
    $('#syncPreview').innerHTML = `<p class="hint">Your jars add up to <b>${money(total)}</b>${state.bufferCents ? ` + 🛟 buffer ${money(state.bufferCents)} = <b>${money(total + state.bufferCents)}</b> expected in account` : ''}. Type your real balance to see the difference.</p>`;
    return;
  }
  const r = L.reconcile(state.buckets, actual, syncMethod, state.mode, state.bufferCents || 0);
  $('#confirmSync').disabled = r.diffCents === 0;
  if (r.diffCents === 0) {
    $('#syncPreview').innerHTML = `<div class="ok">🎉 Already matches — jars ${money(total)}${state.bufferCents ? ` + buffer ${money(state.bufferCents)}` : ''} = account ${money(actual)}.</div>`;
    return;
  }
  const diffText = r.diffCents > 0
    ? `Account has <b>${money(r.diffCents)} more</b> than jars${state.bufferCents ? ' + buffer' : ''}`
    : `Account has <b>${money(-r.diffCents)} less</b> than jars${state.bufferCents ? ' + buffer' : ''}`;
  let detail;
  if (syncMethod === 'open') {
    const name = open ? open.name : 'Extra / Self';
    const after = open ? open.filledCents + r.diffCents : r.diffCents;
    detail = `${r.diffCents > 0 ? 'Add' : 'Remove'} ${money(Math.abs(r.diffCents))} ${r.diffCents > 0 ? 'to' : 'from'} <b>${escapeHtml(name)}</b> → ${money(after)}${after < 0 ? ' ⚠️ (goes red; next pay refills it first)' : ''}. Every other jar stays put.`;
  } else {
    const byId = Object.fromEntries(state.buckets.map(b => [b.id, b]));
    const rows = r.buckets.filter(b => b.active !== false && b.filledCents !== 0)
      .sort((a, b) => b.filledCents - a.filledCents)
      .map(b => `${b.emoji} ${escapeHtml(b.name)} ${money(b.filledCents)}`).join(' · ');
    detail = `Re-split ${money(r.targetTotalCents)}${state.bufferCents ? ' (account minus buffer)' : ''} from zero with your percentages: ${rows || 'all jars $0'}. Overspend red clears; covered jars stay covered.`;
  }
  $('#syncPreview').innerHTML = `<div class="${r.diffCents > 0 ? 'ok' : 'warn'}">🏦 Jars ${money(total)}${state.bufferCents ? ` + 🛟 buffer ${money(state.bufferCents)}` : ''} vs account ${money(actual)} — ${diffText}.<br>${detail}</div>`;
}
$('#syncAmount').addEventListener('input', renderSync);
$('#confirmSync').onclick = () => {
  const actual = syncActualCents();
  if (actual == null) return;
  let r = L.reconcile(state.buckets, actual, syncMethod, state.mode, state.bufferCents || 0);
  if (r.diffCents === 0) return;
  state.lastSyncUndo = Object.fromEntries(state.buckets.map(b => [b.id, b.filledCents]));
  if (r.openBucketId === '__extra' && syncMethod === 'open') {
    const self = { id: uid(), name: 'Extra / Self', emoji: '🎉', color: '#fd79a8', targetCents: null, weight: 10, dueDay: null, rollover: true, filledCents: 0, active: true, sortOrder: state.buckets.length, cover: { type: 'me' } };
    state.buckets.push(self);
    r = L.reconcile(state.buckets, actual, syncMethod, state.mode, state.bufferCents || 0);
  }
  state.buckets = r.buckets;
  state.lastSync = { date: new Date().toISOString(), actualCents: actual, diffCents: r.diffCents, method: syncMethod };
  save(); render(); renderPlan();
  toast(`🏦 Synced — jars now add up to ${money(L.bucketsTotal(state.buckets))}`);
};
$('#undoSyncBtn').onclick = () => {
  if (!state.lastSyncUndo) return;
  state.buckets = state.buckets.map(b => b.id in state.lastSyncUndo
    ? { ...b, filledCents: state.lastSyncUndo[b.id] } : b);
  state.lastSyncUndo = null; state.lastSync = null;
  save(); render(); renderPlan(); toast('↩ Sync undone');
};
function renderPlan() {
  const lg = state.locationGuess;
  $('#planLocation').textContent = lg && lg.city
    ? `📍 Location guess: ${lg.city}${lg.state ? ', ' + lg.state : ''} (${(L.locationDefaults(lg.tier).label)}) — rent/food/gas started from there. Edit any jar to change it.`
    : '';
  renderSync();
  const lines = helpLines();
  const loan = L.loanCoveredCents(state.buckets);
  $('#helpSummary').innerHTML = lines.length
    ? lines.map(({ b, info }) => `<div class="help-row"><span>${info.icon} <b>${escapeHtml(b.name)}</b> — ${escapeHtml(info.sourceLabel)} covers ${info.fullyCovered && b.targetCents ? 'all ' + money(b.targetCents) : money(info.coveredCents === Infinity ? 0 : info.coveredCents) + '/mo'}</span><span>your part <b>${money(info.studentTargetCents || 0)}</b></span></div>`).join('')
      + (loan > 0 ? `<p class="hint">🎓 Loans cover ${money(loan)}/mo — about ${money(loan * 4)} this semester. Awareness only; future-you says thanks for knowing.</p>` : '')
    : '<p class="hint">No help set up yet. Tap a jar (Rent, Phone, Insurance…) and choose "Who covers this?" if family, loans, or a scholarship pay part of it.</p>';
  $('#modeChips').innerHTML = [['percentage', '⚖️ Percentage split'], ['priority', '🪜 Priority waterfall']]
    .map(([v, l]) => `<button class="chip ${state.mode === v ? 'sel' : ''}" data-v="${v}">${l}</button>`).join('');
  document.querySelectorAll('#modeChips .chip').forEach(c => c.onclick = () => { state.mode = c.dataset.v; save(); renderPlan(); render(); });
  $('#modeNote').textContent = state.mode === 'percentage'
    ? 'Every payment splits by weight. When a jar hits its target it drops out and the rest get bigger shares automatically.'
    : 'Jars fill one at a time in list order — rent completely first, then the next. Best if rent anxiety is the whole point.';
  $('#cycleType').value = state.cycleType;
  $('#resetDay').value = state.resetDay;
  presetCards($('#presetList'), k => {
    if (!confirm(`Switch to "${PRESETS[k].label}"? Money in matching jars is kept.`)) return;
    const old = Object.fromEntries(state.buckets.map(b => [b.name.toLowerCase(), b]));
    state.buckets = presetBuckets(k, {}).map(b => { const o = old[b.name.toLowerCase()];
      return o ? { ...b, filledCents: o.filledCents, cover: o.cover || b.cover } : b; });
    state.preset = k; save(); renderPlan(); render(); toast('Preset applied — tweak targets to your real numbers');
  }, state.preset);
}
$('#planBtn').onclick = () => { renderPlan(); openSheet('#planSheet'); };
$('#syncBtn').onclick = () => { renderPlan(); openSheet('#planSheet'); };
$('#applyBufferBtn').onclick = () => {
  const buffer = state.bufferCents || 0;
  if (!buffer) return;
  if (!confirm(`Apply your ${money(buffer)} buffer to jars? It splits with your percentages on top of what's already there, and the cushion goes away.`)) return;
  let r = L.applyBuffer(state.buckets, buffer, state.mode);
  if (r.allocations.some(a => a.bucketId === '__extra')) {
    const self = { id: uid(), name: 'Extra / Self', emoji: '🎉', color: '#fd79a8', targetCents: null, weight: 10, dueDay: null, rollover: true, filledCents: 0, active: true, sortOrder: state.buckets.length, cover: { type: 'me' } };
    state.buckets.push(self);
    r = L.applyBuffer(state.buckets, buffer, state.mode);
  }
  state.buckets = r.buckets;
  state.bufferCents = 0;
  save(); render(); toast(`🛟 Buffer applied — ${money(buffer)} split into jars`);
};
$('#removeBufferBtn').onclick = () => {
  if (!confirm(`Remove the ${money(state.bufferCents || 0)} buffer cushion? Jars don't change — JarSpend just stops remembering it.`)) return;
  state.bufferCents = 0; save(); render(); toast('Buffer removed');
};
$('#thankYouBtn').onclick = async () => {
  const lines = helpLines();
  const mine = state.buckets.filter(b => b.active !== false && L.studentTarget(b) > 0);
  const filledMine = mine.reduce((sum, b) => sum + Math.max(0, Math.min(b.filledCents, L.studentTarget(b))), 0);
  const targetMine = mine.reduce((sum, b) => sum + L.studentTarget(b), 0);
  const text = lines.length
    ? `Hi! Quick JarSpend update 💛\n` +
      lines.map(({ b, info }) => `${info.icon} ${b.name}: you cover ${info.fullyCovered && b.targetCents ? 'all ' + money(b.targetCents) : money(info.coveredCents === Infinity ? 0 : info.coveredCents)}, my part is ${money(info.studentTargetCents || 0)}.`).join('\n') +
      `\n🫙 My jars: ${money(filledMine)} of my ${money(targetMine)} part filled this cycle.` +
      `\nThank you for helping — it really does make school easier.`
    : `Hi! Quick JarSpend update 🫙 My jars: ${money(filledMine)} of ${money(targetMine)} filled this cycle. Thank you for cheering me on!`;
  try { await navigator.clipboard.writeText(text); toast('💌 Thank-you snapshot copied — paste it in a text'); }
  catch (e) { prompt('Copy your thank-you snapshot:', text); }
};
$('#cycleType').onchange = e => { state.cycleType = e.target.value; state.cycleStart = cycleStartFor(new Date(), state.cycleType, state.resetDay, state.semesterStart); save(); render(); };
$('#resetDay').onchange = e => { state.resetDay = Math.min(28, Math.max(1, +e.target.value || 1)); save(); render(); };
$('#rolloverNow').onclick = () => {
  if (!confirm('Start a new cycle now? Leftovers sweep/roll per each jar\'s setting.')) return;
  const r = L.rolloverCycle(state.buckets);
  state.buckets = r.buckets; state.cycleStart = new Date().toISOString().slice(0, 10); state.history = []; state.spends = [];
  save(); closeSheets(); render(); toast('New cycle 🎉');
};
$('#exportBtn').onclick = () => {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
  a.download = 'jarspend-backup.json'; a.click(); URL.revokeObjectURL(a.href);
};
$('#importFile').onchange = e => {
  const f = e.target.files[0]; if (!f) return;
  f.text().then(t => { const s = JSON.parse(t); if (!s.buckets) throw 0; state = ensureState(s); save(); closeSheets(); render(); toast('Backup imported'); })
    .catch(() => toast('That file did not look like a backup'));
};
$('#resetBtn').onclick = () => { if (confirm('Erase everything and start over?')) { localStorage.removeItem(KEY); location.reload(); } };

/* ---------- Onboarding: 2 taps (3 with location), then usable ----------
   Screen 1: Where are you? Optional 📍 location guess, then one tap:
   Dorm / Apartment / At home. Screen 2: balance choice, one tap, done.
   Family help, income, percentages: optional later in ⚙️ Make it yours. */
let obLiving = 'offcampus', obGuess = null;
function obShowStep(n) {
  $('#obStep1').hidden = n !== 1;
  $('#obStep2').hidden = n !== 2;
  scrollTop($('#onboardSheet .sheet'));
  if (n === 2) setTimeout(() => { try { $('#obBalance').focus({ preventScroll: true }); } catch (e) {} scrollTop($('#onboardSheet .sheet')); }, 60);
  requestAnimationFrame(() => scrollTop($('#onboardSheet .sheet')));
}
function obGuessText(g) {
  const d = g.defaults;
  const where = g.city ? `${g.city}${g.state ? ', ' + g.state : ''}${g.school ? ' (' + g.school + ')' : ''}` : 'your area';
  return `📍 Near ${where} — starting guesses: rent $${d.rent}, groceries $${d.groceries}, eating out $${d.eatingOut}, gas $${d.gas}. All editable later. Now pick how you live:`;
}
async function obUseLocation() {
  const status = $('#obLocationStatus'), btn = $('#obLocationYes');
  if (!navigator.geolocation) {
    status.textContent = 'Location is not available here — no problem, just pick how you live below. Nothing was shared.';
    return;
  }
  btn.disabled = true;
  status.textContent = '📍 Guessing your town… (you can just pick below instead)';
  const pos = await new Promise(resolve => {
    let done = false;
    const finish = v => { if (!done) { done = true; resolve(v); } };
    setTimeout(() => finish(null), 8000); // never block onboarding
    navigator.geolocation.getCurrentPosition(
      p => finish(p), () => finish(null),
      { timeout: 7000, maximumAge: 600000 });
  });
  btn.disabled = false;
  if (!pos) {
    status.textContent = 'No location shared — no problem. Pick how you live below and we\'ll use plain defaults.';
    return;
  }
  const { latitude, longitude } = pos.coords;
  // Nearest college town first (works offline, no key, coords never stored).
  let guess = L.guessFromCoords(latitude, longitude);
  // Best-effort reverse geocode for a real city name; failure is fine.
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 4000);
    const res = await fetch(
      `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${latitude}&longitude=${longitude}&localityLanguage=en`,
      { signal: ctrl.signal });
    clearTimeout(timer);
    if (res.ok) {
      const parsed = L.parseReverseGeocode(await res.json());
      if (parsed && parsed.city) {
        // Keep the college-town tier when it's a known town; city name wins for display.
        guess = { ...parsed, tier: guess && guess.city ? guess.tier : parsed.tier,
          school: guess ? guess.school : null, defaults: L.locationDefaults(guess && guess.city ? guess.tier : parsed.tier) };
      }
    }
  } catch (e) { /* offline / blocked: nearest-town guess already in hand */ }
  obGuess = guess;
  status.textContent = obGuessText(guess);
}
function finishOnboarding(balanceChoice) {
  const balRaw = $('#obBalance').value;
  const bal = balRaw === '' ? null : Math.round((parseFloat(balRaw) || 0) * 100);
  state = freshState(obLiving, {
    defaults: obGuess ? obGuess.defaults : null,
    locationGuess: obGuess ? { city: obGuess.city, state: obGuess.state, tier: obGuess.tier, school: obGuess.school || null } : null,
  });
  let msg = 'Jars ready! Tap "I got paid" after your next shift 💸';
  if (bal != null && bal !== 0 && balanceChoice === 'split') {
    const split = L.startingSplit(state.buckets, bal, state.mode);
    state.buckets = split.buckets;
    if (split.allocations.some(a => a.bucketId === '__extra')) {
      const self = { id: uid(), name: 'Extra / Self', emoji: '🎉', color: '#fd79a8', targetCents: null, weight: 10, dueDay: null, rollover: true, filledCents: bal, active: true, sortOrder: state.buckets.length, cover: { type: 'me' } };
      state.buckets.push(self);
    }
    state.startingBalanceCents = bal;
    msg = `🫙 ${money(bal)} split into jars — glance and go!`;
  } else if (bal != null && bal !== 0 && balanceChoice === 'buffer') {
    state.bufferCents = bal;
    msg = `🛟 ${money(bal)} kept as your buffer — jars start at $0.`;
  }
  save(); closeSheets(); render(); confetti();
  toast(msg);
}
function renderOnboard() { obShowStep(1); }
// Explicit consent first (Brandon): location is NEVER requested on load —
// only this Yes tap may call geolocation. No thanks = choices still work.
$('#obLocationYes').onclick = obUseLocation;
$('#obLocationNo').onclick = () => {
  $('#obLocationYes').hidden = true;
  $('#obLocationNo').hidden = true;
  $('#obLocationStatus').textContent = 'No problem — no location used. Just pick how you live below.';
};
document.querySelectorAll('[data-living]').forEach(b => b.onclick = () => {
  obLiving = b.dataset.living;
  document.querySelectorAll('[data-living]').forEach(x => x.classList.toggle('sel', x === b));
  obShowStep(2);
});
document.querySelectorAll('[data-balance]').forEach(b => b.onclick = () => finishOnboarding(b.dataset.balance));
$('#obBack').onclick = () => obShowStep(1);

/* ---------- Install / PWA ---------- */
let deferredPrompt = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); deferredPrompt = e; $('#installBtn').hidden = false; });
$('#installBtn').onclick = async () => { if (deferredPrompt) { deferredPrompt.prompt(); deferredPrompt = null; $('#installBtn').hidden = true; } };
if (/iphone|ipad/i.test(navigator.userAgent) && !navigator.standalone)
  $('#installHint').textContent = 'On iPhone: tap Share ⎙ → "Add to Home Screen" to install.';
if ('serviceWorker' in navigator && location.protocol.startsWith('http'))
  navigator.serviceWorker.register('sw.js').catch(() => {});

/* ---------- Boot ---------- */
if (!state) { renderOnboard(); openSheet('#onboardSheet'); state = freshState('offcampus', {}); render(); $('#paceBanner').hidden = true; $('#helpBanner').hidden = true; }
else { maybeRollover(); render(); scrollTop(); }
