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
  try { const s = JSON.parse(localStorage.getItem(KEY)); if (s && s.buckets) return ensureState(s); } catch (e) {}
  return null;
}
// Older saves / backups predate spends — fill defaults in place.
function ensureState(s) {
  if (!Array.isArray(s.spends)) s.spends = [];
  if (!Array.isArray(s.history)) s.history = [];
  if (s.lastSpendBucketId === undefined) s.lastSpendBucketId = null;
  if (typeof s.bufferCents !== 'number') s.bufferCents = 0;
  return s;
}
function save() { localStorage.setItem(KEY, JSON.stringify(state)); }
function freshState(presetKey, opts) {
  return { version: 1, onboarded: true, preset: presetKey, mode: 'percentage',
    cycleType: 'monthly', resetDay: 1, semesterStart: '', cycleStart: cycleStartFor(new Date(), 'monthly', 1, ''),
    buckets: presetBuckets(presetKey, opts), history: [], spends: [], lastSpendBucketId: null,
    bufferCents: 0, incomeType: opts.incomeType || 'shift' };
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
  const buffer = state.bufferCents || 0;
  $('#bufferBox').hidden = !buffer;
  if (buffer) $('#bufferText').textContent =
    `🛟 Buffer cushion: ${money(buffer)} — in your account, not in buckets. It's your safety cushion; apply it to buckets anytime, or leave it alone.`;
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
    const gets = done ? '' : over ? ' · next pay fills this first'
      : anyOver ? ' · after the red bucket refills'
      : ` · gets ~${Math.round(shares[b.id] || 0)}% next`;
    let amt, coverLine = '', badge = '';
    if (info.fullyCovered) {
      amt = gross ? `${money(gross)} total · your part $0` : 'your part $0';
      coverLine = info.type === 'loan'
        ? `🎓 Covered by loans — no cash needed`
        : `${info.icon} ${escapeHtml(info.sourceLabel)} covers ${gross ? 'all ' + money(gross) : 'it all'}`;
      badge = `<span class="badge ${info.type === 'loan' ? 'loan' : 'help'}">${info.icon} Covered ✓</span>`;
    } else if (covered > 0 && gross) {
      amt = `your part ${money(b.filledCents)} / ${money(mine)}${gets}`;
      coverLine = `${info.icon} ${escapeHtml(b.name)} ${money(gross)} — ${escapeHtml(info.sourceLabel)} covers ${money(covered)}, your part ${money(mine)}`;
      if (done) badge = `<span class="badge">${reserve ? 'Reserved ahead ✓' : 'Your part DONE 🎉'}</span>`;
    } else {
      amt = `${money(b.filledCents)}${gross ? ' / ' + money(gross) : ' · no cap'}${gets}`;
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
  $('#history').innerHTML = state.history.slice().reverse().slice(0, 12).map(h =>
    `<li><span>${labelFor(h.type)}<div class="when">${new Date(h.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</div></span><b>+${money(h.amountCents)}</b></li>`).join('');
  $('#historyEmpty').hidden = state.history.length > 0;
  $('#undoBtn').disabled = !state.history.length;
  const spends = state.spends || [];
  $('#spendsSection').hidden = !spends.length;
  $('#spends').innerHTML = spends.slice().reverse().slice(0, 5).map(s => {
    const b = state.buckets.find(x => x.id === s.bucketId);
    const label = s.note ? escapeHtml(s.note) : escapeHtml(b ? b.name : 'Bucket');
    return `<li class="spend"><span>${b ? b.emoji : '🧾'} ${label}<div class="when">${escapeHtml(b ? b.name : '')} · ${new Date(s.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</div></span><b>-${money(s.amountCents)}</b></li>`;
  }).join('');
  $('#undoSpendBtn').disabled = !spends.length;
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
function closeSheets() {
  document.querySelectorAll('.sheet-backdrop').forEach(s => s.hidden = true);
  if (typeof cleanupReceiptPhoto === 'function') cleanupReceiptPhoto();
}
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
  }).join('') : '<p class="hint">Every bucket is fully covered by family/loans — nothing to spend from. Lucky! 💛</p>';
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
  $('#confirmSpend').disabled = !(cents > 0 && b);
  if (!b) { $('#spendPreview').innerHTML = ''; return; }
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
$('#spentBtn').onclick = () => {
  spendBucketId = null; buildSpendBuckets.tagId = null;
  $('#spentAmount').value = ''; $('#spentNote').value = '';
  resetReceiptUI();
  buildSpendBuckets(); spendPreview(); openSheet('#spentSheet');
};
$('#spentAmount').addEventListener('input', spendPreview);
$('#confirmSpend').onclick = () => {
  const cents = Math.round((parseFloat($('#spentAmount').value) || 0) * 100);
  if (cents > 0 && spendBucketId) {
    const meta = $('#receiptBox').hidden ? null : {
      receipt: true,
      merchant: $('#rMerchant').value.trim().slice(0, 40) || null,
      receiptDate: $('#rDate').value || null,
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
  $('#rDate').value = parsed.date || '';
  $('#rSubtotal').value = parsed.subtotalCents == null ? '' : (parsed.subtotalCents / 100).toFixed(2);
  $('#rTax').value = parsed.taxCents == null ? '' : (parsed.taxCents / 100).toFixed(2);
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
      ? '📸 Read it — check the amount, tip, and bucket below, fix anything, then tap “Take it out”. Nothing is saved yet.'
      : '📸 Couldn\'t find a total on that one — type the amount yourself below. Merchant/date may be filled in.';
    if (parsed.amountCents == null) $('#spentAmount').focus();
  } catch (err) {
    // Offline / CDN blocked / OCR crash: manual entry, prefilled bucket.
    $('#receiptBox').hidden = false;
    $('#receiptStatus').textContent = '📸 Couldn\'t read the receipt (OCR needs a connection the first time to load). No problem — type the amount yourself; nothing was uploaded.';
    $('#receiptNotes').textContent = 'Manual entry: amount, bucket, and note below are all you need.';
    $('#spentAmount').focus();
  } finally {
    e.target.value = ''; // discard the file reference; photo never stored
  }
});
// Editing tip/subtotal/tax recomputes the amount to take out.
['rTip', 'rSubtotal', 'rTax'].forEach(id => document.getElementById(id).addEventListener('input', () => {
  const sub = parseFloat($('#rSubtotal').value), tax = parseFloat($('#rTax').value) || 0;
  const tip = parseFloat($('#rTip').value) || 0;
  if (!Number.isNaN(sub)) $('#spentAmount').value = (sub + tax + tip).toFixed(2);
  else if (receiptBaseCents != null) $('#spentAmount').value = ((receiptBaseCents / 100) + tip).toFixed(2);
  spendPreview();
}));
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
  $('#syncMethods').innerHTML = [['open', openLabel], ['resplit', '🪣 Re-split everything']]
    .map(([v, l]) => `<button class="chip ${syncMethod === v ? 'sel' : ''}" role="radio" aria-checked="${syncMethod === v}" data-v="${v}">${l}</button>`).join('');
  document.querySelectorAll('#syncMethods .chip').forEach(c => c.onclick = () => { syncMethod = c.dataset.v; renderSync(); });
  const total = L.bucketsTotal(state.buckets);
  const actual = syncActualCents();
  $('#undoSyncBtn').hidden = !state.lastSyncUndo;
  $('#syncLast').textContent = state.lastSync
    ? `Last synced ${new Date(state.lastSync.date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} at ${money(state.lastSync.actualCents)} (${state.lastSync.method === 'resplit' ? 're-split' : 'adjusted ' + (open ? open.name : 'Extra')}).`
    : '';
  if (actual == null) {
    $('#confirmSync').disabled = true;
    $('#syncPreview').innerHTML = `<p class="hint">Your buckets add up to <b>${money(total)}</b>${state.bufferCents ? ` + 🛟 buffer ${money(state.bufferCents)} = <b>${money(total + state.bufferCents)}</b> expected in account` : ''}. Type your real balance to see the difference.</p>`;
    return;
  }
  const r = L.reconcile(state.buckets, actual, syncMethod, state.mode, state.bufferCents || 0);
  $('#confirmSync').disabled = r.diffCents === 0;
  if (r.diffCents === 0) {
    $('#syncPreview').innerHTML = `<div class="ok">🎉 Already matches — buckets ${money(total)}${state.bufferCents ? ` + buffer ${money(state.bufferCents)}` : ''} = account ${money(actual)}.</div>`;
    return;
  }
  const diffText = r.diffCents > 0
    ? `Account has <b>${money(r.diffCents)} more</b> than buckets${state.bufferCents ? ' + buffer' : ''}`
    : `Account has <b>${money(-r.diffCents)} less</b> than buckets${state.bufferCents ? ' + buffer' : ''}`;
  let detail;
  if (syncMethod === 'open') {
    const name = open ? open.name : 'Extra / Self';
    const after = open ? open.filledCents + r.diffCents : r.diffCents;
    detail = `${r.diffCents > 0 ? 'Add' : 'Remove'} ${money(Math.abs(r.diffCents))} ${r.diffCents > 0 ? 'to' : 'from'} <b>${escapeHtml(name)}</b> → ${money(after)}${after < 0 ? ' ⚠️ (goes red; next pay refills it first)' : ''}. Every other bucket stays put.`;
  } else {
    const byId = Object.fromEntries(state.buckets.map(b => [b.id, b]));
    const rows = r.buckets.filter(b => b.active !== false && b.filledCents !== 0)
      .sort((a, b) => b.filledCents - a.filledCents)
      .map(b => `${b.emoji} ${escapeHtml(b.name)} ${money(b.filledCents)}`).join(' · ');
    detail = `Re-split ${money(r.targetTotalCents)}${state.bufferCents ? ' (account minus buffer)' : ''} from zero with your percentages: ${rows || 'all buckets $0'}. Overspend red clears; covered buckets stay covered.`;
  }
  $('#syncPreview').innerHTML = `<div class="${r.diffCents > 0 ? 'ok' : 'warn'}">🏦 Buckets ${money(total)}${state.bufferCents ? ` + 🛟 buffer ${money(state.bufferCents)}` : ''} vs account ${money(actual)} — ${diffText}.<br>${detail}</div>`;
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
  toast(`🏦 Synced — buckets now add up to ${money(L.bucketsTotal(state.buckets))}`);
};
$('#undoSyncBtn').onclick = () => {
  if (!state.lastSyncUndo) return;
  state.buckets = state.buckets.map(b => b.id in state.lastSyncUndo
    ? { ...b, filledCents: state.lastSyncUndo[b.id] } : b);
  state.lastSyncUndo = null; state.lastSync = null;
  save(); render(); renderPlan(); toast('↩ Sync undone');
};
function renderPlan() {
  renderSync();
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
$('#syncBtn').onclick = () => { renderPlan(); openSheet('#planSheet'); };
$('#applyBufferBtn').onclick = () => {
  const buffer = state.bufferCents || 0;
  if (!buffer) return;
  if (!confirm(`Apply your ${money(buffer)} buffer to buckets? It splits with your percentages on top of what's already there, and the cushion goes away.`)) return;
  let r = L.applyBuffer(state.buckets, buffer, state.mode);
  if (r.allocations.some(a => a.bucketId === '__extra')) {
    const self = { id: uid(), name: 'Extra / Self', emoji: '🎉', color: '#fd79a8', targetCents: null, weight: 10, dueDay: null, rollover: true, filledCents: 0, active: true, sortOrder: state.buckets.length, cover: { type: 'me' } };
    state.buckets.push(self);
    r = L.applyBuffer(state.buckets, buffer, state.mode);
  }
  state.buckets = r.buckets;
  state.bufferCents = 0;
  save(); render(); toast(`🛟 Buffer applied — ${money(buffer)} split into buckets`);
};
$('#removeBufferBtn').onclick = () => {
  if (!confirm(`Remove the ${money(state.bufferCents || 0)} buffer cushion? Buckets don't change — BucketEasy just stops remembering it.`)) return;
  state.bufferCents = 0; save(); render(); toast('Buffer removed');
};
$('#thankYouBtn').onclick = async () => {
  const lines = helpLines();
  const mine = state.buckets.filter(b => b.active !== false && L.studentTarget(b) > 0);
  const filledMine = mine.reduce((sum, b) => sum + Math.max(0, Math.min(b.filledCents, L.studentTarget(b))), 0);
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
  state.buckets = r.buckets; state.cycleStart = new Date().toISOString().slice(0, 10); state.history = []; state.spends = [];
  save(); closeSheets(); render(); toast('New cycle 🎉');
};
$('#exportBtn').onclick = () => {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
  a.download = 'bucketeasy-backup.json'; a.click(); URL.revokeObjectURL(a.href);
};
$('#importFile').onchange = e => {
  const f = e.target.files[0]; if (!f) return;
  f.text().then(t => { const s = JSON.parse(t); if (!s.buckets) throw 0; state = ensureState(s); save(); closeSheets(); render(); toast('Backup imported'); })
    .catch(() => toast('That file did not look like a backup'));
};
$('#resetBtn').onclick = () => { if (confirm('Erase everything and start over?')) { localStorage.removeItem(KEY); location.reload(); } };

/* ---------- Onboarding ---------- */
let obPreset = 'offcampus', obIncome = 'shift', obMode = 'percentage', obBalanceChoice = 'split';
function obBalanceCents() {
  const v = $('#obBalance').value;
  return v === '' || v == null ? null : Math.round((parseFloat(v) || 0) * 100);
}
function buildOnboardingBuckets() {
  const buckets = presetBuckets(obPreset, { income: +$('#obIncomeAmt').value || 0, rent: +$('#obRent').value || 0 });
  return applyOnboardingHelp(buckets);
}
function renderOnboard() {
  presetCards($('#obPresets'), k => { obPreset = k; renderOnboard(); }, obPreset);
  $('#obIncome').innerHTML = INCOME_TYPES.filter(([v]) => v !== 'refund' && v !== 'family').map(([v, l]) =>
    `<button class="chip ${v === obIncome ? 'sel' : ''}" data-v="${v}">${l}</button>`).join('');
  document.querySelectorAll('#obIncome .chip').forEach(c => c.onclick = () => { obIncome = c.dataset.v; renderOnboard(); });
  $('#obRentWrap').style.display = PRESETS[obPreset].buckets.some(b => b[0] === 'Rent') ? '' : 'none';
  const bal = obBalanceCents();
  const balText = bal == null ? 'your balance' : money(bal);
  const choices = [
    ['split', '🪣 Split my current balance into buckets now',
      `Jars start with money in them — ${balText} split by your percentages, rent first. Adjust the amount or split style and watch it change.`],
    ['buffer', "🛟 Don't count it now — use it as a buffer",
      `Buckets start at $0. We remember ${balText} as your safety cushion, not allocated to any bucket. You can apply it to buckets later, or leave it alone.`],
    ['skip', '⏭️ Skip — start from zero, no buffer',
      'Ignore the balance. Jars start empty and fill from your next pay.'],
  ];
  $('#obBalanceChoices').innerHTML = choices.map(([v, label, desc]) =>
    `<button class="preset ${v === obBalanceChoice ? 'sel' : ''}" role="radio" aria-checked="${v === obBalanceChoice}" data-v="${v}"><b>${label}</b><p>${desc}</p></button>`).join('');
  document.querySelectorAll('#obBalanceChoices .preset').forEach(el => el.onclick = () => { obBalanceChoice = el.dataset.v; renderOnboard(); });
  $('#obMode').innerHTML = obBalanceChoice === 'skip' ? '' :
    [['percentage', '⚖️ Percentage split'], ['priority', '🪜 Priority waterfall']]
      .map(([v, l]) => `<button class="chip ${obMode === v ? 'sel' : ''}" role="radio" aria-checked="${obMode === v}" data-v="${v}">${l}</button>`).join('');
  document.querySelectorAll('#obMode .chip').forEach(c => c.onclick = () => { obMode = c.dataset.v; renderOnboard(); });
  renderObBalancePreview();
}
function renderObBalancePreview() {
  const bal = obBalanceCents();
  const box = $('#obBalancePreview');
  if (obBalanceChoice === 'skip') {
    box.innerHTML = '<div class="ok">⏭️ Starting from zero — jars fill from your next pay.</div>';
    return;
  }
  if (bal == null) {
    box.innerHTML = `<p class="hint">Type your current balance above, or pick “Skip” to start from zero.</p>`;
    return;
  }
  if (obBalanceChoice === 'buffer') {
    box.innerHTML = `<div class="ok">🛟 Buffer cushion: <b>${money(bal)}</b> remembered, not in buckets. Buckets start at $0 and fill from new pay. Apply the buffer anytime from the home screen.</div>`;
    return;
  }
  const split = L.startingSplit(buildOnboardingBuckets(), bal, obMode);
  const rows = split.buckets.filter(b => b.filledCents !== 0)
    .sort((a, b) => b.filledCents - a.filledCents)
    .map(b => `<div class="prow"><span>${b.emoji}</span><span style="min-width:96px"><b>${escapeHtml(b.name)}</b></span>
      <span class="bar"><i style="width:${bal > 0 ? Math.max(0, b.filledCents) / bal * 100 : 0}%;background:${b.color}"></i></span>
      <span class="pamt">${money(b.filledCents)}</span></div>`).join('');
  box.innerHTML = (bal < 0
    ? `<div class="warn">⚠️ Account is ${money(bal)} — that lands in your open bucket in red, and next pay refills it first.</div>`
    : `<p class="hint">Starting split of ${money(bal)} — change the amount, preset, help, or split style to adjust:</p>`) + rows;
}
['obBalance', 'obIncomeAmt', 'obRent'].forEach(id =>
  document.getElementById(id).addEventListener('input', renderOnboard));
document.querySelectorAll('[data-help], [data-help-amt]').forEach(el =>
  el.addEventListener('input', renderOnboard));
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
  state.mode = obMode;
  const bal = obBalanceCents();
  let msg = 'Buckets ready! Tap "I got paid" after your next shift 💸';
  if (bal != null && obBalanceChoice === 'split' && bal !== 0) {
    const split = L.startingSplit(state.buckets, bal, obMode);
    state.buckets = split.buckets;
    if (split.allocations.some(a => a.bucketId === '__extra')) {
      const self = { id: uid(), name: 'Extra / Self', emoji: '🎉', color: '#fd79a8', targetCents: null, weight: 10, dueDay: null, rollover: true, filledCents: bal, active: true, sortOrder: state.buckets.length, cover: { type: 'me' } };
      state.buckets.push(self);
    }
    state.startingBalanceCents = bal;
    msg = `🪣 ${money(bal)} split into your buckets — jars start realistic!`;
  } else if (bal != null && obBalanceChoice === 'buffer' && bal !== 0) {
    state.bufferCents = bal;
    msg = `🛟 ${money(bal)} saved as your buffer cushion — buckets start at $0.`;
  }
  save(); closeSheets(); render(); confetti();
  toast(msg);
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
