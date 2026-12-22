// ===================== 럭키박스 관리 창 =====================
// 추첨·저장은 행사장 화면(event.html)이 맡고, 여기서는 상태를 받아 보여주고 명령만 보냄
(() => {
'use strict';
const $ = (id) => document.getElementById(id);
const { esc, pid, stats, mergePrizes } = LBCore;
const ch = new BroadcastChannel(LBCore.CHANNEL);
let S = null, imgs = {}, link = [0, 0], online = false, lastSeen = performance.now(), draft = null, dirty = false, pickFor = -1;

// ---------- 행사장 화면과 주고받기 ----------
const waiting = new Map();
function ask(t, data = {}, ms = 3000) {
  const rid = pid() + Date.now();
  return new Promise(res => {
    waiting.set(rid, res); ch.postMessage({ ...data, t, rid });
    setTimeout(() => { if (waiting.delete(rid)) res(null); }, ms);
  });
}
async function command(t, data) {
  const r = await ask(t, data);
  if (!r) toast('행사장 화면이 응답하지 않아요. 켜져 있는지 확인해 주세요.', true);
  else if (r.msg) toast(r.msg, !r.ok);
  return !!(r && r.ok);
}
ch.onmessage = ({ data: m }) => {
  if (!m || !['ack', 'state', 'img', 'note'].includes(m.t)) return;   // 다른 관리 창이 보낸 명령은 무시
  lastSeen = performance.now();
  if (m.t === 'ack') { const f = waiting.get(m.rid); if (f) { waiting.delete(m.rid); f(m); } }
  if (m.t === 'note') toast(m.msg, true);
  if (m.t === 'img') { imgs = m.img; if (S && !dirty) loadDraft(); }
  if (m.t === 'state') {
    const before = S && cfgKey(S);
    S = m.S; link = m.link;
    if (!draft || (!dirty && before !== cfgKey(S))) loadDraft();
    paint();
  }
  if (!online) { online = true; if (m.t !== 'state') ask('hello'); showLink(); }
};
const cfgKey = (s) => JSON.stringify([s.expected, s.autoExp, s.ratio, s.theme || '', s.prizes.map(p => [p.id, p.name, p.emoji, p.desc, p.total])]);
function tick() {
  if (online && performance.now() - lastSeen > 5000) online = false;
  ask(online ? 'ping' : 'hello');
  showLink();
}
setInterval(tick, 1500);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { lastSeen = Math.max(lastSeen, performance.now() - 3000); tick(); } });

function showLink() {
  const c = $('linkChip'), net = link[0] > 0;
  c.className = 'chip' + (online && net ? '' : ' bad');
  c.textContent = !online ? '행사장 화면 꺼짐' : !net ? '인터넷 연결 확인 중' : S && !S.open ? '참여 멈춤' : '정상 진행 중';
  $('offline').hidden = online || performance.now() < 1200;
  $('body').hidden = !S;
  $('openBtn').disabled = $('saveBtn').disabled = $('resetBtn').disabled = !online || !S;
  if (S) { $('openBtn').textContent = S.open ? '참여 잠시 멈추기' : '참여 다시 받기'; $('openBtn').classList.toggle('ghost', S.open); }
}

// ---------- 진행 ----------
let winHtml = '';
function paint() {
  showLink();
  const st = stats(S);
  const wins = Object.entries(S.players).filter(([, p]) => p.result && p.result.win).map(([id, p]) => ({ id, nick: p.nick, ...p.result })).sort((a, b) => b.at - a.at);
  const given = wins.filter(w => w.given).length;
  $('sJoined').textContent = st.joined; $('sPlayed').textContent = st.played; $('sWin').textContent = st.wins; $('sLeft').textContent = st.stockLeft;
  $('sGiven').textContent = `${given}/${wins.length}`;
  $('stock').innerHTML = S.prizes.map(p => `<div class="st ${p.left ? '' : 'out'}"><div><b>${esc(p.name)}</b><span>${p.left ? `${p.left}개 남음` : '모두 나감'} / ${p.total}</span></div><meter min="0" max="${p.total || 1}" value="${p.left}" aria-label="${esc(p.name)} 남은 수량"></meter></div>`).join('');
  const q = $('q').value.trim().toLowerCase();
  const rows = wins.map(w => ({ ...w, prize: (S.prizes.find(p => p.id === w.pid) || w).name }))
    .filter(w => (!q || (w.nick + ' ' + w.prize).toLowerCase().includes(q)) && (!$('onlyLeft').checked || !w.given));
  const html = rows.map(w => `<div class="w ${w.given ? 'given' : ''}"><b>${esc(w.nick)}</b><span class="pz">${esc(w.prize)}</span><span class="tm">${new Date(w.at).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false })}</span><button data-id="${esc(w.id)}" aria-pressed="${!!w.given}">${w.given ? '✓ 전달함' : '전달 완료'}</button></div>`).join('')
    || `<div class="empty">${!wins.length ? '아직 당첨자가 없어요.' : q ? '찾는 당첨자가 없어요.' : '모두 전달했어요.'}</div>`;
  if (html !== winHtml) {
    const f = document.activeElement && document.activeElement.dataset.id;
    $('winList').innerHTML = winHtml = html;
    if (f) { const b = $('winList').querySelector(`[data-id="${CSS.escape(f)}"]`); if (b) b.focus({ preventScroll: true }); }
  }
  if (draft) renderCalc();
}
$('q').oninput = $('onlyLeft').onchange = () => S && paint();
$('winList').onclick = (e) => { const b = e.target.closest('[data-id]'); if (b) command('give', { id: b.dataset.id, on: b.getAttribute('aria-pressed') !== 'true' }); };
$('openBtn').onclick = () => command('open', { on: !S.open });
$('openBoard').onclick = () => window.open('event.html', 'lbEventBoard', 'popup,width=1280,height=720');
for (const [t, p] of [['tabRun', 'paneRun'], ['tabSet', 'paneSet']]) $(t).onclick = () => {
  for (const [a, b] of [['tabRun', 'paneRun'], ['tabSet', 'paneSet']]) { $(a).setAttribute('aria-selected', a === t); $(b).hidden = b !== p; }
};
$('csvBtn').onclick = () => {
  const safe = (v) => /^[=+\-@\t\r]/.test(v) ? "'" + v : v;   // 엑셀에서 수식으로 실행되지 않게
  const rows = [['닉네임', '결과', '선물', '시간', '선물 전달']];
  Object.values(S.players).sort((a, b) => a.at - b.at).forEach(p => {
    const r = p.result;
    rows.push([p.nick, r ? (r.win ? '당첨' : '꽝') : '미참여', r && r.win ? r.name : '', r ? new Date(r.at).toLocaleString('ko-KR') : '', r && r.win ? (r.given ? '전달함' : '미전달') : '']);
  });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\ufeff' + rows.map(r => r.map(v => `"${safe(String(v)).replace(/"/g, '""')}"`).join(',')).join('\n')], { type: 'text/csv' }));
  a.download = `럭키박스_명단_${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
};

// ---------- 설정 ----------
function setDirty(v) { dirty = v; $('saveBar').hidden = !v; }
function loadDraft() {
  draft = { expected: S.expected, autoExp: S.autoExp, ratio: S.ratio, theme: S.theme || '', prizes: S.prizes.map(p => ({ ...p, img: imgs[p.id] || '' })) };
  $('expected').value = draft.expected; $('autoExp').checked = draft.autoExp; $('ratio').value = draft.ratio;
  document.querySelectorAll('[name=theme]').forEach(r => { r.checked = r.value === draft.theme; });
  setDirty(false); renderPList(); renderCalc();
}
function readForm() {
  draft.expected = Math.max(1, Math.min(9999, Number($('expected').value) || 1));
  draft.autoExp = $('autoExp').checked; draft.ratio = Number($('ratio').value);
  draft.theme = document.querySelector('[name=theme]:checked').value;
  setDirty(true); renderCalc();
}
function renderCalc() {
  const st = stats({ ...draft, players: S.players, prizes: mergePrizes(S.prizes, draft.prizes) }), need = Math.round(draft.expected * draft.ratio / 100);
  $('ratioVal').textContent = draft.ratio + '%';
  $('calc').innerHTML = `${st.base}명 중 <b>${st.target}명</b> 당첨 · 앞으로 <b>${st.slots}명</b> 더<br>다음 사람 당첨 확률 <b>${Math.round(st.p * 100)}%</b>`
    + (need > st.totalStock ? `<br><span class="no">선물이 ${need - st.totalStock}개 모자라요. 필요한 수량은 ${need}개, 등록된 수량은 ${st.totalStock}개예요.</span>` : '');
}
const givenOf = (id) => { const o = S.prizes.find(p => p.id === id); return o ? o.total - o.left : 0; };
function renderPList() {
  $('plist').innerHTML = draft.prizes.map((p, i) => `<div class="prow" data-i="${i}">
    <button class="thumb" data-act="pick" aria-label="${esc(p.name)} 사진 넣기">${p.img ? `<img src="${esc(p.img)}" alt="">` : esc(p.emoji || '🎁')}</button>
    <div class="info"><input type="text" data-k="name" value="${esc(p.name)}" placeholder="선물 이름" aria-label="선물 이름" maxlength="24">
      <input type="text" data-k="desc" value="${esc(p.desc)}" placeholder="설명 (당첨 화면에 표시)" aria-label="선물 설명" maxlength="80">
      <div class="rowf hint"><label>이모지 <input type="text" data-k="emoji" value="${esc(p.emoji)}" maxlength="4" style="width:60px"></label>${p.img ? '<button class="link" data-act="unpick">사진 빼기</button>' : ''}${givenOf(p.id) ? `<span>${givenOf(p.id)}개 당첨됨</span>` : ''}</div></div>
    <label class="qty" style="display:block">전체 수량<input type="number" data-k="total" min="${givenOf(p.id)}" max="999" value="${p.total}"></label>
    <button class="del" data-act="del" aria-label="${esc(p.name)} 삭제">✕</button></div>`).join('');
}
$('plist').oninput = (e) => {
  const k = e.target.dataset.k; if (!k) return;
  draft.prizes[e.target.closest('.prow').dataset.i][k] = k === 'total' ? Number(e.target.value) || 0 : e.target.value;
  setDirty(true); renderCalc();
};
$('plist').onclick = (e) => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const i = +b.closest('.prow').dataset.i, p = draft.prizes[i];
  if (b.dataset.act === 'pick') { pickFor = i; $('filePick').value = ''; $('filePick').click(); return; }
  if (b.dataset.act === 'unpick') p.img = '';
  if (b.dataset.act === 'del') {
    if (givenOf(p.id) && !confirm('이미 당첨자가 있는 선물이에요. 그래도 목록에서 뺄까요? (당첨 명단은 남아요)')) return;
    draft.prizes.splice(i, 1);
  }
  setDirty(true); renderPList(); renderCalc();
};
$('addP').onclick = () => { draft.prizes.push({ id: pid(), name: '새 선물', emoji: '🎁', img: '', desc: '', total: 1, left: 1 }); setDirty(true); renderPList(); renderCalc(); };
$('filePick').onchange = () => {
  const f = $('filePick').files[0], p = draft.prizes[pickFor]; if (!f || !p) return;
  const im = new Image(), url = URL.createObjectURL(f);
  im.onload = () => {
    const k = Math.min(1, 640 / Math.max(im.width, im.height)), c = document.createElement('canvas');
    c.width = Math.round(im.width * k); c.height = Math.round(im.height * k);
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = 'high'; g.drawImage(im, 0, 0, c.width, c.height);
    p.img = c.toDataURL('image/jpeg', 0.86); URL.revokeObjectURL(url);
    setDirty(true); renderPList();
  };
  im.onerror = () => { URL.revokeObjectURL(url); toast('이 사진은 열 수 없어요. JPG나 PNG로 넣어 주세요.', true); };
  im.src = url;
};
['expected', 'autoExp', 'ratio'].forEach(id => $(id).addEventListener('input', readForm));
document.querySelectorAll('[name=theme]').forEach(r => r.addEventListener('change', readForm));
$('undoBtn').onclick = loadDraft;
$('saveBtn').onclick = async () => {
  if (draft.prizes.some(p => !p.name.trim())) { toast('이름이 비어 있는 선물이 있어요.', true); return; }
  const sent = JSON.stringify(draft);
  $('saveBtn').disabled = true;
  const ok = await command('save', { cfg: draft });
  if (ok && JSON.stringify(draft) === sent) loadDraft();   // 저장하는 사이에 더 고친 내용은 남겨 둠
  showLink();
};
$('resetBtn').onclick = () => {
  if (!confirm(`참여자 ${Object.keys(S.players).length}명의 명단과 결과를 모두 지우고 새 행사를 시작할까요?\n되돌릴 수 없고 QR도 바뀌어요. 필요하면 먼저 명단을 내보내 주세요.`)) return;
  command('reset');
};
addEventListener('beforeunload', (e) => { if (dirty) e.preventDefault(); });

let toastT;
function toast(t, bad) { const el = $('toast'); el.textContent = t; el.className = 'show' + (bad ? ' bad' : ''); clearTimeout(toastT); toastT = setTimeout(() => { el.className = ''; }, bad ? 4500 : 2400); }

tick();
setTimeout(() => { if (!online) showLink(); }, 1200);
})();
