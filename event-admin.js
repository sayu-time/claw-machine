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
  let r = online ? await ask(t, data) : null;
  if (!r) r = await direct({ ...data, t });
  if (r.msg) toast(r.msg, !r.ok);
  return r.ok;
}
// 행사장 화면이 꺼져 있을 때는 저장된 내용을 여기서 직접 고침 (켜져 있으면 잠금이 걸려 있어 건드리지 않음)
const HOST_LOCK = 'lb.event.host';
let boardHeld = false;
function direct(m) {
  return navigator.locks.request(HOST_LOCK, { ifAvailable: true }, (lock) => {
    if (!lock) { boardHeld = true; showLink(); return { ok: false, msg: '행사장 화면이 응답하지 않아요. 그 화면에서 F5를 눌러 새로고침해 주세요.' }; }
    const s = LBCore.load(), msg = LBCore.apply(s, m), ok = LBCore.saveState(s) && (m.t !== 'save' || LBCore.saveImages(s));
    if (!ok) return { ok, msg: '저장 공간이 부족해요. 선물 사진을 줄여 주세요.' };
    takeLocal(s);
    return { ok, msg };
  });
}
function takeLocal(s) {
  const before = S && cfgKey(S);
  S = s; link = [0, 0]; imgs = Object.fromEntries(s.prizes.filter(p => p.img).map(p => [p.id, p.img]));
  if (!draft || (!dirty && before !== cfgKey(S))) loadDraft();
  paint();
}
async function checkLocal() {
  const q = await navigator.locks.query();
  if (online) return;
  boardHeld = q.held.some(l => l.name === HOST_LOCK);
  if (!boardHeld || !S) takeLocal(LBCore.load()); else showLink();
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
  if (!online && performance.now() > 1200) checkLocal();
  showLink();
}
setInterval(tick, 1500);
document.addEventListener('visibilitychange', () => { if (!document.hidden) { lastSeen = Math.max(lastSeen, performance.now() - 3000); tick(); } });

function showLink() {
  const c = $('linkChip'), net = link[0] > 0;
  c.className = 'chip' + (online && net ? '' : ' bad');
  c.textContent = !online ? (boardHeld ? '연결 안 됨' : '행사장 화면 꺼짐') : !net ? '인터넷 연결 확인 중' : S && !S.open ? '참여 멈춤' : '정상 진행 중';
  $('offline').hidden = online || performance.now() < 1200;
  $('body').hidden = !S;
  $('openBtn').disabled = $('saveBtn').disabled = $('resetBtn').disabled = !S;
  $('offTitle').textContent = boardHeld ? '행사장 화면이 응답하지 않아요' : '행사장 화면이 꺼져 있어요';
  $('offText').textContent = boardHeld ? '이미 열려 있는 행사장 화면에서 F5를 눌러 새로고침해 주세요. 그러면 바로 연결돼요.' : '설정과 새 게임은 지금도 할 수 있어요. 참여를 받으려면 행사장 화면을 열어 주세요.';
  $('openBoard').hidden = boardHeld;
  if (S) { $('openBtn').textContent = S.open ? '참여 잠시 멈추기' : '참여 다시 받기'; $('openBtn').classList.toggle('ghost', S.open); }
}

// ---------- 진행 ----------
let winHtml = '', opened = false;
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
  $('sum').innerHTML = `예상 참여 <b>${S.expected}명</b> · 당첨률 <b>${S.ratio}%</b><br>선물 <b>${S.prizes.length}종 ${st.totalStock}개</b> · 목표 당첨 <b>${st.target}명</b>`;
  if (draft) renderCalc();
  // 아직 아무도 안 들어왔으면 준비 단계이므로 설정부터 보여 줌
  if (!opened) { opened = true; if (!st.joined) $('tabSet').click(); }
}
$('goSet').onclick = () => { $('tabSet').click(); scrollTo(0, 0); };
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
$('plist').onclick = async (e) => {
  const b = e.target.closest('[data-act]'); if (!b) return;
  const i = +b.closest('.prow').dataset.i, p = draft.prizes[i];
  if (b.dataset.act === 'pick') { pickFor = i; $('filePick').value = ''; $('filePick').click(); return; }
  if (b.dataset.act === 'unpick') p.img = '';
  if (b.dataset.act === 'del') {
    if (givenOf(p.id) && !await confirmBox('이 선물을 뺄까요?', '이미 당첨자가 있는 선물이에요. 빼도 당첨 명단은 남아요.', '목록에서 빼기')) return;
    const at = draft.prizes.indexOf(p); if (at < 0) return;
    draft.prizes.splice(at, 1);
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
$('resetBtn').onclick = async () => {
  const n = Object.keys(S.players).length;
  if (!await confirmBox('새 게임을 시작할까요?', (n ? `참여자 ${n}명의 명단과 결과가 지워지고 되돌릴 수 없어요. 필요하면 먼저 명단을 내보내 주세요. ` : '') + '선물 종류·사진·당첨률은 그대로 남고, 남은 수량만 처음으로 돌아가요. QR도 그대로예요.', '새 게임 시작')) return;
  if (await command('reset')) { if (dirty) renderPList(); else loadDraft(); $('tabSet').click(); scrollTo(0, 0); }   // 이어서 선물과 당첨률을 확인
};
// 브라우저 기본 확인 창은 차단되면 아무 반응이 없어서 직접 만든 창을 씀
function confirmBox(title, text, yes) {
  const d = $('askBox');
  $('askTitle').textContent = title; $('askText').textContent = text; $('askYes').textContent = yes;
  d.showModal();
  return new Promise(res => {
    const end = (v) => (e) => { e.preventDefault(); if (d.open) d.close(); res(v); };
    $('askYes').onclick = end(true); $('askNo').onclick = end(false); d.oncancel = end(false);
  });
}
addEventListener('beforeunload', (e) => { if (dirty) e.preventDefault(); });

let toastT;
function toast(t, bad) { const el = $('toast'); el.textContent = t; el.className = 'show' + (bad ? ' bad' : ''); clearTimeout(toastT); toastT = setTimeout(() => { el.className = ''; }, bad ? 4500 : 2400); }

tick();
setTimeout(() => { if (!online) checkLocal(); }, 1250);
})();
