// 인터넷 중계(공개 MQTT 브로커)로 PC 화면과 폰을 연결합니다.
// 같은 와이파이가 아니어도, 폰이 LTE/5G여도 동작합니다.
// - PC(host)는 항상 모든 브로커에 붙습니다. 그래야 폰이 어느 브로커에 붙어도 만날 수 있습니다.
// - 팝업 버전의 폰도 모든 브로커에 붙습니다. 중복 수신은 _m 으로 거릅니다.
// - 단체 행사 폰(opts.id 지정)은 수백 대라서 한 곳에만 붙고, 대답이 없을 때만 다른 곳을 추가합니다.
//   대답도 자기 전용 주제(h2c/<id>)로만 받아서, 남의 결과가 모든 폰에 뿌려지지 않습니다.
window.ClawNet = (() => {
  const BROKERS = [
    'wss://broker.emqx.io:8084/mqtt',
    'wss://broker.hivemq.com:8884/mqtt',
    'wss://broker-cn.emqx.io:8084/mqtt',
  ];
  const PREFIX = 'clawgame-v1/';

  // role: 'host' | 'ctl'
  // handlers: onOpen(첫 연결) onClose(모두 끊김) onLink(브로커 하나 연결될 때마다) onLinks(연결 수, 전체) onMessage(m, reply)
  function open(room, role, handlers, opts = {}) {
    const solo = !!opts.id;
    const h2c = PREFIX + room + '/h2c', c2h = PREFIX + room + '/c2h';
    const inbox = role === 'host' ? c2h : solo ? `${h2c}/${opts.id}` : h2c;
    const outbox = role === 'host' ? h2c : c2h;
    const me = Math.random().toString(36).slice(2, 10);
    const live = new Set();          // 지금 연결된 브로커들
    const seen = new Set();          // 이미 처리한 메시지
    let seq = 0, heard = false, closed = false;

    function firstTime(id) {
      if (!id) return true;
      if (seen.has(id)) return false;
      seen.add(id);
      if (seen.size > 5000) seen.delete(seen.values().next().value);
      return true;
    }
    const pack = (obj) => JSON.stringify({ ...obj, _m: me + (++seq) });
    const pub = (c, topic, s) => { try { c.publish(topic, s, { qos: 0 }); } catch {} };
    const links = () => handlers.onLinks && handlers.onLinks(live.size, BROKERS.length);

    function link(url) {
      let wait = 1000;
      (function start() {
        if (closed) return;
        const client = mqtt.connect(url, {
          clientId: 'claw_' + role + '_' + Math.random().toString(36).slice(2, 12),
          clean: true, keepalive: 15, reconnectPeriod: 0, connectTimeout: 8000,
        });
        let dead = false;
        client.on('connect', () => {
          client.subscribe(inbox, { qos: 0 }, (err) => {
            if (closed) { try { client.end(true); } catch {} }
            if (dead || closed) return;
            if (err) { fail(); return; }
            wait = 1000;
            const first = live.size === 0;
            live.add(client);
            links();
            if (first && handlers.onOpen) handlers.onOpen();
            if (handlers.onLink) handlers.onLink();
          });
        });
        client.on('message', (topic, payload) => {
          let m;
          try { m = JSON.parse(payload.toString()); } catch { return; }
          if (!m || !firstTime(m._m)) return;
          heard = true;
          // 폰 한 대에게만, 그 폰이 말을 걸어온 브로커로 대답
          const reply = (id, obj) => {
            const s = pack({ ...obj, id }), t = `${h2c}/${id}`;
            if (live.has(client)) pub(client, t, s); else for (const c of live) pub(c, t, s);
          };
          try { handlers.onMessage(m, reply); } catch (e) { console.error(e); }
        });
        function fail() {
          if (dead) return;
          dead = true;
          const had = live.delete(client);
          try { client.end(true); } catch {}
          if (had) links();
          if (had && live.size === 0 && handlers.onClose) handlers.onClose();
          if (closed) return;
          if (solo && live.size === 0) widen();
          // 수백 대가 한꺼번에 다시 붙지 않게 시간을 흩뜨림
          setTimeout(start, wait * (0.6 + Math.random() * 0.8));
          wait = Math.min(wait * 2, 15000);
        }
        client.on('close', fail);
        client.on('error', fail);
      })();
    }

    let rest = [];
    function widen() { if (rest.length) link(rest.shift()); }
    if (solo) {
      // 앞의 두 곳 중 아무 데나에서 시작해 부하를 나눔
      const k = Math.random() < 0.5 ? 0 : 1;
      rest = [BROKERS[k], BROKERS[1 - k], ...BROKERS.slice(2)];
      widen();
      const iv = setInterval(() => { if (heard || closed || !rest.length) clearInterval(iv); else widen(); }, 3500);
    } else BROKERS.forEach(link);

    return {
      send(obj) { const s = pack(obj); for (const c of live) pub(c, outbox, s); },
      widen,
      close() { closed = true; for (const c of [...live]) { try { c.end(); } catch {} } },   // 볼일이 끝난 폰은 자리를 비움
      get online() { return live.size > 0; },
    };
  }

  // QR에 넣을 주소: PC에서 localhost로 열어도 폰이 접속할 수 있게 공개 주소를 씀
  function phoneBase() {
    if (location.protocol === 'file:' || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) return 'https://sayu-time.github.io/claw-machine/';
    return location.href.replace(/[?#].*$/, '').replace(/[^/]*$/, '');
  }

  return { open, phoneBase };
})();
