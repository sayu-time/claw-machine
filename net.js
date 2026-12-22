// 인터넷 중계(공개 MQTT 브로커)로 PC 화면과 폰을 연결합니다.
// 같은 와이파이가 아니어도, 폰이 LTE/5G여도 동작합니다.
// 양쪽이 모든 브로커에 동시에 접속합니다. 하나만 골라 붙으면 PC와 폰이
// 서로 다른 브로커에 붙어 영영 못 만날 수 있습니다. 중복 수신은 _m 으로 거릅니다.
window.ClawNet = (() => {
  const BROKERS = [
    'wss://broker.emqx.io:8084/mqtt',
    'wss://broker.hivemq.com:8884/mqtt',
    'wss://broker-cn.emqx.io:8084/mqtt',
  ];
  const PREFIX = 'clawgame-v1/';

  // role: 'host' | 'ctl'
  function open(room, role, handlers) {
    const inbox = PREFIX + room + (role === 'host' ? '/c2h' : '/h2c');
    const outbox = PREFIX + room + (role === 'host' ? '/h2c' : '/c2h');
    const me = Math.random().toString(36).slice(2, 10);
    const live = new Set();          // 지금 연결된 브로커들
    const seen = new Set();          // 이미 처리한 메시지
    let seq = 0;

    function firstTime(id) {
      if (!id) return true;
      if (seen.has(id)) return false;
      seen.add(id);
      if (seen.size > 2000) seen.delete(seen.values().next().value);
      return true;
    }

    function link(url) {
      let wait = 1000;
      (function start() {
        const client = mqtt.connect(url, {
          clientId: 'claw_' + role + '_' + Math.random().toString(36).slice(2, 10),
          clean: true, keepalive: 15, reconnectPeriod: 0, connectTimeout: 8000,
        });
        let dead = false;
        client.on('connect', () => {
          client.subscribe(inbox, { qos: 0 }, (err) => {
            if (dead) return;
            if (err) { fail(); return; }
            wait = 1000;
            const first = live.size === 0;
            live.add(client);
            if (first && handlers.onOpen) handlers.onOpen();
          });
        });
        client.on('message', (topic, payload) => {
          let m;
          try { m = JSON.parse(payload.toString()); } catch { return; }
          if (!m || !firstTime(m._m)) return;
          try { handlers.onMessage(m); } catch (e) { console.error(e); }
        });
        function fail() {
          if (dead) return;
          dead = true;
          const had = live.delete(client);
          try { client.end(true); } catch {}
          if (had && live.size === 0 && handlers.onClose) handlers.onClose();
          setTimeout(start, wait);
          wait = Math.min(wait * 2, 15000);
        }
        client.on('close', fail);
        client.on('error', fail);
      })();
    }
    BROKERS.forEach(link);

    return {
      send(obj) {
        const s = JSON.stringify({ ...obj, _m: me + (++seq) });
        for (const c of live) { try { c.publish(outbox, s, { qos: 0 }); } catch {} }
      },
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
